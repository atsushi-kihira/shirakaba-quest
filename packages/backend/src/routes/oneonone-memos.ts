// =============================================================
// 1to1メモ（書いた本人にだけ見える）
// GET /api/oneonone-memos          → 自分のメモの一覧
// PUT /api/oneonone-memos          → 保存（body を空にすると削除）
// GET /api/oneonone-memos/history  → ある相手との1to1の履歴（?contactId= | ?partnerId= | ?bookingId=）
// =============================================================
import { Hono } from "hono";
import { and, eq, isNull, or } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import type { Env, Variables } from "../types.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { resolveMemoRef, saveMemo } from "../services/oneonone-memos.ts";
import { findOwnContact, isEmailLike, loadContactLinker, normalizeEmail } from "../services/guest-contacts.ts";
import type { OneOnOneHistoryItem, OneOnOneMemo, OneOnOneMemoKind } from "@shared/oneonone-memo";

export const oneOnOneMemoRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
oneOnOneMemoRoutes.use("*", authMiddleware);

const NO_MEMBER = { error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } };
const KINDS: OneOnOneMemoKind[] = ["session", "booking", "invite"];

oneOnOneMemoRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ data: [] });
  const rows = await db.select().from(schema.oneOnOneMemos).where(eq(schema.oneOnOneMemos.memberId, meId)).all();
  const data: OneOnOneMemo[] = rows.map((r) => ({ kind: r.refKind as OneOnOneMemoKind, refId: r.refId, body: r.body, updatedAt: r.updatedAt }));
  return c.json({ data });
});

oneOnOneMemoRoutes.put("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ kind?: OneOnOneMemoKind; refId?: string; body?: string }>().catch(() => ({} as { kind?: OneOnOneMemoKind; refId?: string; body?: string }));
  if (!body.kind || !KINDS.includes(body.kind) || typeof body.refId !== "string" || typeof body.body !== "string") {
    return c.json({ error: { code: "bad_request", message: "メモの指定が正しくありません" } }, 400);
  }
  const ref = await resolveMemoRef(db, meId, body.kind, body.refId);
  if (!ref) return c.json({ error: { code: "not_found", message: "この1to1が見つかりません。画面を開き直してください" } }, 404);
  const saved = await saveMemo(db, meId, ref.kind, ref.refId, body.body);
  return c.json({ data: { ...ref, body: saved } });
});

const toSec = (iso: string): number => Math.floor(new Date(iso).getTime() / 1000);

type BookingRow = typeof schema.bookings.$inferSelect;

function bookingStatus(b: BookingRow): string {
  if (b.status === "cancelled") return "キャンセル";
  if (b.externalContactId || (b.guestFollowupDismissedAt && b.guestFollowupOutcome !== "not_held")) return "完了";
  if (b.guestFollowupOutcome === "not_held") return "実施せず";
  return new Date(b.endAtUtc).getTime() <= Date.now() ? "記録待ち" : "予定";
}

oneOnOneMemoRoutes.get("/history", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ data: [] });
  const { contactId, partnerId, bookingId } = c.req.query();

  const memos = await db.select({ kind: schema.oneOnOneMemos.refKind, refId: schema.oneOnOneMemos.refId })
    .from(schema.oneOnOneMemos).where(eq(schema.oneOnOneMemos.memberId, meId)).all();
  const hasMemo = new Set(memos.map((m) => `${m.kind}:${m.refId}`));
  const items: OneOnOneHistoryItem[] = [];
  /** 取りやめたものは、メモを書いていたときだけ残す */
  const push = (item: OneOnOneHistoryItem, cancelled = false) => {
    if (!cancelled || hasMemo.has(`${item.kind}:${item.refId}`)) items.push(item);
  };

  if (partnerId) {
    // ---- メンバー同士の1to1 ----
    const sessions = await db.select().from(schema.oneOnOneSessions).where(or(
      and(eq(schema.oneOnOneSessions.requesterId, meId), eq(schema.oneOnOneSessions.responderId, partnerId)),
      and(eq(schema.oneOnOneSessions.requesterId, partnerId), eq(schema.oneOnOneSessions.responderId, meId)),
    )).all();
    for (const s of sessions) {
      const at = s.scheduledFor ?? s.completedAt ?? s.requestedAt;
      const status = s.status === "completed" ? "完了" : s.status === "cancelled" ? "キャンセル" : s.status === "rejected" ? "辞退"
        : s.scheduledFor ? "予定" : "日程調整中";
      push({ kind: "session", refId: s.id, at, undated: !s.scheduledFor && !s.completedAt, status }, s.status === "cancelled" || s.status === "rejected");
    }
  } else if (contactId || bookingId) {
    // ---- 外部の方との1to1 ----
    const linkOf = await loadContactLinker(db, meId);
    let targetContactId: string | null = null;
    let targetEmail = "";
    if (contactId) {
      targetContactId = (await findOwnContact(db, meId, contactId))?.id ?? null;
    } else {
      const b = await db.select().from(schema.bookings)
        .where(and(eq(schema.bookings.id, bookingId!), eq(schema.bookings.hostMemberId, meId))).get();
      if (b) {
        targetContactId = linkOf(b).contactId;
        const email = normalizeEmail(b.guestEmail ?? "");
        if (isEmailLike(email)) targetEmail = email;
      }
    }
    if (targetContactId || targetEmail) {
      const matches = (link: string | null, email: string): boolean =>
        (!!targetContactId && link === targetContactId) || (!!targetEmail && normalizeEmail(email) === targetEmail);
      const bookings = await db.select().from(schema.bookings)
        .where(and(eq(schema.bookings.hostMemberId, meId), isNull(schema.bookings.oneOnOneSessionId))).all();
      for (const b of bookings) {
        if (!matches(linkOf(b).contactId, b.guestEmail ?? "")) continue;
        push({ kind: "booking", refId: b.id, at: toSec(b.startAtUtc), undated: false, status: bookingStatus(b) }, b.status === "cancelled");
      }
      // 日程が決まる前の招待
      const invites = await db.select().from(schema.oneOnOneGuestInvites)
        .where(and(eq(schema.oneOnOneGuestInvites.hostMemberId, meId), eq(schema.oneOnOneGuestInvites.status, "pending"))).all();
      const now = Math.floor(Date.now() / 1000);
      for (const i of invites) {
        if (!matches(linkOf({ contactId: i.contactId, guestEmail: i.guestEmail }).contactId, i.guestEmail ?? "")) continue;
        push({ kind: "invite", refId: i.id, at: i.createdAt, undated: true, status: "日程調整中" }, i.expiresAt < now);
      }
    }
  } else {
    return c.json({ error: { code: "bad_request", message: "相手の指定がありません" } }, 400);
  }

  return c.json({ data: items.sort((a, b) => b.at - a.at) });
});

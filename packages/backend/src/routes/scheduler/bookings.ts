// ホスト用予約管理ルート（認証必須）
// GET    /api/scheduler/bookings                    → 自分の予約一覧
// GET    /api/scheduler/bookings/guest-followups     → 人脈化を促すべき外部ゲスト予約
// GET    /api/scheduler/bookings/pending-count       → 未決着の外部ゲスト1to1件数（バッジ用。実施前後を問わない）
// PATCH  /api/scheduler/bookings/:id/dismiss-followup → 人脈化プロンプトを今回は表示しない
// GET    /api/scheduler/bookings/:id/contact-match → この1to1の相手にあたる、登録済みの外部人脈（なければ null）
// POST   /api/scheduler/bookings/:id/link-contact  → 登録済みの外部人脈の更新として、この1to1の完了を記録する
// GET    /api/scheduler/bookings/:id      → 予約詳細
// POST   /api/scheduler/bookings/:id/cancel → ホストからキャンセル
// POST   /api/scheduler/bookings/:id/link-to-member → ビジターがメンバーになっていた場合、メンバーとの1to1へ移動する
// DELETE /api/scheduler/bookings          → 記録の一括削除（body: { ids: string[] }）
// DELETE /api/scheduler/bookings/:id      → 記録の削除

import { Hono } from "hono";
import { eq, and, gte, lte, desc, or, inArray, isNull } from "drizzle-orm";
import { createDb, schema } from "../../db/index.ts";
import { resolveEffectiveMemberId } from "../../services/resolve-member.ts";
import { moveMemos } from "../../services/oneonone-memos.ts";
import { cancelConfirmedBooking } from "../../services/bookingCancellation.ts";
import { createConference, getAvailableConferenceTypes, cancelAutoConference, calendarDescription, updateHostCalendarEventFields } from "../../services/conferenceService.ts";
import { newId } from "../../services/auth.ts";
import { awardVisitorOneOnOnePoints } from "../../services/oneonone-event.ts";
import { findContactForBooking, findOwnContact, isEmailLike, loadContactLinker, normalizeEmail } from "../../services/guest-contacts.ts";
import { cleanRelationships, decodeRelationships, encodeRelationships } from "@shared/relationships";
import type { Env, Variables } from "../../types.ts";

export const schedulerBookingsRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

// ---- GET /api/scheduler/bookings/upcoming ----
// ホストとしてもゲストとしても参加する直近の確定済み予約を返す
schedulerBookingsRoutes.get("/upcoming", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const me = await db
    .select({ email: schema.members.email, name: schema.members.name })
    .from(schema.members)
    .where(eq(schema.members.id, memberId))
    .get();

  const nowStr = new Date().toISOString();

  // ホストとして入った予約 + ゲストとして入った予約（メールで照合）
  const bookings = await db
    .select()
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.status, "confirmed"),
        gte(schema.bookings.startAtUtc, nowStr),
        or(
          eq(schema.bookings.hostMemberId, memberId),
          ...(me?.email ? [eq(schema.bookings.guestEmail, me.email)] : []),
        )
      )
    )
    .orderBy(schema.bookings.startAtUtc)
    .limit(10)
    .all();

  // ホスト情報を付加
  const hostIds = [...new Set(bookings.map((b) => b.hostMemberId))];
  const hosts = hostIds.length > 0
    ? await db
        .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji })
        .from(schema.members)
        .where(or(...hostIds.map((id) => eq(schema.members.id, id))))
        .all()
    : [];
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  const result = bookings.map((b) => ({
    id: b.id,
    startAtUtc: b.startAtUtc,
    endAtUtc: b.endAtUtc,
    conferenceType: b.conferenceType,
    conferenceUrl: b.conferenceUrl,
    cancellationToken: b.cancellationToken,
    isHost: b.hostMemberId === memberId,
    guestName: b.guestName,
    host: hostMap.get(b.hostMemberId) ?? null,
    displayTitle: null as string | null,
    oneOnOneSessionId: b.oneOnOneSessionId,
  }));

  // スケジューラー設定からタイトル取得
  const settingsRows = hostIds.length > 0
    ? await db
        .select({ memberId: schema.memberSchedulingSettings.memberId, displayTitle: schema.memberSchedulingSettings.displayTitle })
        .from(schema.memberSchedulingSettings)
        .where(or(...hostIds.map((id) => eq(schema.memberSchedulingSettings.memberId, id))))
        .all()
    : [];
  const settingsMap = new Map(settingsRows.map((s) => [s.memberId, s.displayTitle]));
  for (const r of result) {
    r.displayTitle = settingsMap.get(bookings.find((b) => b.id === r.id)!.hostMemberId) ?? null;
  }

  // 1to1に紐づく予約のうち、自分がすでに完了を記録済みのものはここには出さない
  // （相手の完了待ちであっても、自分にとってはもうやることがないため）
  const sessionIds = [...new Set(result.filter((r) => r.oneOnOneSessionId).map((r) => r.oneOnOneSessionId as string))];
  const sessions = sessionIds.length > 0
    ? await db
        .select({
          id: schema.oneOnOneSessions.id,
          requesterId: schema.oneOnOneSessions.requesterId,
          requesterCompletedAt: schema.oneOnOneSessions.requesterCompletedAt,
          responderCompletedAt: schema.oneOnOneSessions.responderCompletedAt,
        })
        .from(schema.oneOnOneSessions)
        .where(inArray(schema.oneOnOneSessions.id, sessionIds))
        .all()
    : [];
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));
  const filteredResult = result.filter((r) => {
    if (!r.oneOnOneSessionId) return true;
    const session = sessionMap.get(r.oneOnOneSessionId);
    if (!session) return true;
    const myCompletedAt = session.requesterId === memberId ? session.requesterCompletedAt : session.responderCompletedAt;
    return !myCompletedAt;
  });

  return c.json({ data: filteredResult });
});

// メールアドレスが偶然どこかのメンバーと一致した場合、そのメンバーが退会・削除済みなら
// 実質的には外部ゲストとして扱う（在籍中のメンバーとの予約だけを「メンバー間のやり取り」として除外する）
async function filterEffectivelyExternal<T extends { guestMemberId: string | null }>(
  db: ReturnType<typeof createDb>,
  rows: T[]
): Promise<T[]> {
  const candidateIds = [...new Set(rows.map((r) => r.guestMemberId).filter((x): x is string => !!x))];
  if (candidateIds.length === 0) return rows;
  const activeIds = new Set(
    (await db.select({ id: schema.members.id }).from(schema.members)
      .where(and(inArray(schema.members.id, candidateIds), eq(schema.members.status, "active"))).all())
      .map((m) => m.id)
  );
  return rows.filter((r) => !r.guestMemberId || !activeIds.has(r.guestMemberId));
}

// ---- GET /api/scheduler/bookings/guest-followups ----
// 実施済みの外部ゲスト予約のうち、まだ外部人脈に追加も「今回は追加しない」もしていないものを返す
// （ホーム画面で「人脈に追加しませんか？」と促すため）
schedulerBookingsRoutes.get("/guest-followups", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  const nowStr = new Date().toISOString();

  const rows = await db
    .select({
      id: schema.bookings.id,
      guestName: schema.bookings.guestName,
      guestMessage: schema.bookings.guestMessage,
      guestCompany: schema.bookings.guestCompany,
      relationships: schema.bookings.relationships,
      guestEmail: schema.bookings.guestEmail,
      guestInviteId: schema.bookings.guestInviteId,
      linkedContactId: schema.bookings.linkedContactId,
      guestMemberId: schema.bookings.guestMemberId,
      startAtUtc: schema.bookings.startAtUtc,
      endAtUtc: schema.bookings.endAtUtc,
    })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.hostMemberId, memberId),
        eq(schema.bookings.status, "confirmed"),
        isNull(schema.bookings.oneOnOneSessionId), // 内部の1to1に紐づく場合はそちらで完了管理するため対象外
        isNull(schema.bookings.externalContactId),
        isNull(schema.bookings.guestFollowupDismissedAt),
        lte(schema.bookings.endAtUtc, nowStr), // 実施予定時刻を過ぎたもののみ
      )
    )
    .orderBy(desc(schema.bookings.endAtUtc))
    .limit(20)
    .all();

  const external = await filterEffectivelyExternal(db, rows);
  const linkOf = await loadContactLinker(db, memberId);
  return c.json({ data: external.map(({ guestMemberId: _omit, guestEmail, guestInviteId, linkedContactId, relationships, ...rest }) => ({
    ...rest, relationships: decodeRelationships(relationships), ...linkOf({ guestEmail, guestInviteId, linkedContactId }),
  })) });
});

// ---- GET /api/scheduler/bookings/pending-count ----
// バッジ用：まだ人脈登録も「今回は追加しない」等の決着もついていない外部ゲスト予約の件数。
// guest-followups と異なり実施予定時刻を過ぎているかどうかは問わない（実施前の「進行中（完了待ち）」も含む）。
// メンバー同士の1to1バッジが、承諾済み・未完了であれば実施日時に関わらず件数に含める考え方と揃えている。
schedulerBookingsRoutes.get("/pending-count", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: { count: 0 } });

  const rows = await db
    .select({ id: schema.bookings.id, guestMemberId: schema.bookings.guestMemberId })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.hostMemberId, memberId),
        eq(schema.bookings.status, "confirmed"),
        isNull(schema.bookings.oneOnOneSessionId),
        isNull(schema.bookings.externalContactId),
        isNull(schema.bookings.guestFollowupDismissedAt),
      )
    )
    .all();

  const external = await filterEffectivelyExternal(db, rows);
  return c.json({ data: { count: external.length } });
});

// ---- PATCH /api/scheduler/bookings/:id/dismiss-followup ----
// body: { outcome: "not_held" | "no_add" }
//   not_held → そもそも実施しなかった
//   no_add   → 実施はしたが、今回は人脈に追加しない
schedulerBookingsRoutes.patch("/:id/dismiss-followup", async (c) => {
  const bookingId = c.req.param("id");
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json().catch(() => ({}));
  const outcome = body?.outcome === "not_held" ? "not_held" : "no_add";

  const booking = await db
    .select({ id: schema.bookings.id })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.hostMemberId, memberId)))
    .get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);

  await db.update(schema.bookings)
    .set({ guestFollowupDismissedAt: new Date().toISOString(), guestFollowupOutcome: outcome })
    .where(eq(schema.bookings.id, bookingId));

  // 実施した（人脈には追加しない）場合、招待時に選んだ「ビジターとの1to1」イベントのポイントを付与する
  const pointsAwarded = outcome === "no_add" ? await awardVisitorOneOnOnePoints(db, bookingId, memberId) : 0;

  return c.json({ data: { dismissed: true, pointsAwarded } });
});

// ---- PATCH /api/scheduler/bookings/:id/relationships ----
// この1to1の相手との「関係性」を入力・修正する（主催者のみ）。招待から作られた予約は、招待の側もそろえる（取り直しのときに引き継ぐため）
schedulerBookingsRoutes.patch("/:id/relationships", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const body = await c.req.json<{ relationships?: string[] }>().catch(() => ({ relationships: undefined }));
  if (!Array.isArray(body.relationships)) return c.json({ error: { code: "bad_request", message: "関係性の指定が正しくありません" } }, 400);
  const booking = await db.select({ id: schema.bookings.id, guestInviteId: schema.bookings.guestInviteId })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, c.req.param("id")), eq(schema.bookings.hostMemberId, memberId))).get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  const value = encodeRelationships(body.relationships);
  await db.update(schema.bookings).set({ relationships: value }).where(eq(schema.bookings.id, booking.id));
  if (booking.guestInviteId) {
    await db.update(schema.oneOnOneGuestInvites).set({ relationships: value })
      .where(and(eq(schema.oneOnOneGuestInvites.id, booking.guestInviteId), eq(schema.oneOnOneGuestInvites.hostMemberId, memberId)));
  }
  return c.json({ data: { id: booking.id, relationships: cleanRelationships(body.relationships) } });
});

// ---- PATCH /api/scheduler/bookings/:id/contact ----
// 実施前の1to1を、外部人脈と結びつける（contactId: null で外す）。主催者のみ。招待から作られた予約は、招待の側もそろえる。
// 完了の記録（external_contact_id）とは別で、これを指定しても、1to1は完了にならない
schedulerBookingsRoutes.patch("/:id/contact", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const body = await c.req.json<{ contactId?: string | null }>().catch(() => ({ contactId: undefined }));
  if (body.contactId !== null && typeof body.contactId !== "string") return c.json({ error: { code: "bad_request", message: "人脈の指定が正しくありません" } }, 400);
  const booking = await db.select({ id: schema.bookings.id, guestInviteId: schema.bookings.guestInviteId })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, c.req.param("id")), eq(schema.bookings.hostMemberId, memberId))).get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  const contact = body.contactId ? await findOwnContact(db, memberId, body.contactId) : null;
  if (body.contactId && !contact) return c.json({ error: { code: "not_found", message: "選んだ外部人脈が見つかりません" } }, 404);
  // 人脈の関係性は、一覧を返すときに合わせて返す（ここでは写さない）
  await db.update(schema.bookings).set({ linkedContactId: contact?.id ?? null }).where(eq(schema.bookings.id, booking.id));
  if (booking.guestInviteId) {
    await db.update(schema.oneOnOneGuestInvites).set({ contactId: contact?.id ?? null })
      .where(and(eq(schema.oneOnOneGuestInvites.id, booking.guestInviteId), eq(schema.oneOnOneGuestInvites.hostMemberId, memberId)));
  }
  return c.json({ data: { id: booking.id, contactId: contact?.id ?? null } });
});

// ---- GET /api/scheduler/bookings/:id/contact-match ----
// 1to1を終えた外部ゲストが、すでに登録済みの外部人脈のどの方にあたるかを返す（人脈への追加の画面で、新しく作らず更新するため）。
// 招待のときに選んだ人脈を優先し、なければ、同じメールアドレスの人脈を探す。
schedulerBookingsRoutes.get("/:id/contact-match", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const booking = await db.select({ id: schema.bookings.id, guestInviteId: schema.bookings.guestInviteId, guestEmail: schema.bookings.guestEmail, relationships: schema.bookings.relationships, linkedContactId: schema.bookings.linkedContactId })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, c.req.param("id")), eq(schema.bookings.hostMemberId, memberId))).get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  const match = await findContactForBooking(db, memberId, booking);
  // この1to1の申し込みに入力した関係性も返す（人脈の登録画面で、引き継ぐ）
  return c.json({ data: { contactId: match?.id ?? null, via: match?.via ?? null, relationships: decodeRelationships(booking.relationships) } });
});

// ---- POST /api/scheduler/bookings/:id/link-contact ----
// body: { contactId }
// 登録済みの外部人脈（自分の人脈）に、この1to1を結びつけて、完了として記録する（新しい人脈は作らない）。
// 人脈の内容の更新は、画面側が先に PATCH /api/collab/contacts/:id で行う。
// ・人脈にメールアドレスがなければ、この予約のメールアドレスを補う（次回から、同じ方だと自動で分かるように）
// ・「ビジターとの1to1」イベントのポイントを、1回だけ付与する
schedulerBookingsRoutes.post("/:id/link-contact", async (c) => {
  const bookingId = c.req.param("id");
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const body = await c.req.json<{ contactId?: string }>().catch(() => ({} as { contactId?: string }));

  const booking = await db.select({ id: schema.bookings.id, guestEmail: schema.bookings.guestEmail, guestMemberId: schema.bookings.guestMemberId })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.hostMemberId, memberId))).get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  const contact = await findOwnContact(db, memberId, body.contactId);
  if (!contact) return c.json({ error: { code: "invalid_input", message: "選んだ外部人脈が見つかりません。選び直してください" } }, 400);

  await db.update(schema.bookings).set({ externalContactId: contact.id }).where(eq(schema.bookings.id, bookingId));
  const email = normalizeEmail(booking.guestEmail ?? "");
  if (!contact.email && isEmailLike(email)) {
    await db.update(schema.externalContacts).set({ email, updatedAt: Math.floor(Date.now() / 1000) }).where(eq(schema.externalContacts.id, contact.id));
  }
  const pointsAwarded = await awardVisitorOneOnOnePoints(db, bookingId, memberId);
  return c.json({ data: { contactId: contact.id, pointsAwarded } });
});

// ---- PATCH /api/scheduler/bookings/:id/reschedule ----
// 日時・会議URLを更新する。会議種別（Zoom/Google Meet）を指定した場合は新しい日時で会議を発行し直し、
// 手入力URLに切り替えた場合も含めて、古い自動発行済みの会議（カレンダー予定・Zoomミーティング）は
// 残さずキャンセルする（日時のみの変更で会議種別に触れない場合は既存の会議をそのまま残す）。
schedulerBookingsRoutes.patch("/:id/reschedule", async (c) => {
  const bookingId = c.req.param("id");
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{
    startUtc?: string; endUtc?: string; conferenceUrl?: string | null;
    conferenceType?: "zoom" | "google_meet" | "manual" | "none";
  }>().catch(() => ({}) as { startUtc?: string; endUtc?: string; conferenceUrl?: string | null; conferenceType?: "zoom" | "google_meet" | "manual" | "none" });
  if (body.startUtc && body.endUtc && new Date(body.endUtc).getTime() <= new Date(body.startUtc).getTime()) {
    return c.json({ error: { code: "bad_request", message: "終了日時は開始日時より後にしてください" } }, 400);
  }

  const booking = await db
    .select({
      id: schema.bookings.id, hostMemberId: schema.bookings.hostMemberId,
      startAtUtc: schema.bookings.startAtUtc, endAtUtc: schema.bookings.endAtUtc,
      guestName: schema.bookings.guestName, guestEmail: schema.bookings.guestEmail, guestMessage: schema.bookings.guestMessage,
      conferenceType: schema.bookings.conferenceType, conferenceMetaJson: schema.bookings.conferenceMetaJson,
      hostCalendarEventId: schema.bookings.hostCalendarEventId,
    })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.hostMemberId, memberId)))
    .get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);

  // 会議URLを発行し直す・手入力/URLなしに切り替える場合、古い会議（Zoom/Googleカレンダー）が残らないよう先にキャンセルしておく
  // （日時のみの変更で会議種別に触れないリクエストでは、既存の会議をそのまま残すため対象外）
  const isReplacingConference = body.conferenceType === "zoom" || body.conferenceType === "google_meet" || body.conferenceType === "none" || body.conferenceUrl !== undefined;
  if (isReplacingConference && (booking.conferenceType === "zoom" || booking.conferenceType === "google_meet")) {
    await cancelAutoConference(
      db, c.env, booking.hostMemberId,
      booking.conferenceType, booking.conferenceMetaJson, booking.hostCalendarEventId
    );
  }

  let generatedConferenceUrl: string | null | undefined;

  if (body.conferenceType === "zoom" || body.conferenceType === "google_meet") {
    const startAtUtc = body.startUtc ?? booking.startAtUtc;
    const endAtUtc = body.endUtc ?? booking.endAtUtc;
    if (!startAtUtc || !endAtUtc) {
      return c.json({ error: { code: "bad_request", message: "会議URLを生成するには開始・終了日時が必要です" } }, 400);
    }
    const available = await getAvailableConferenceTypes(db, memberId);
    if (!available.includes(body.conferenceType)) {
      const label = body.conferenceType === "zoom" ? "Zoom" : "Google Meet";
      return c.json({
        error: { code: "not_connected", message: `${label}との連携が完了していません。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。` },
      }, 400);
    }
    const host = await db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, memberId)).get();
    if (!host) return c.json({ error: { code: "not_found", message: "メンバー情報が見つかりません" } }, 404);

    const conferenceResult = await createConference({
      db,
      tokenKey: c.env.SCHEDULER_TOKEN_KEY,
      hostMemberId: memberId,
      bookingId,
      requestedType: body.conferenceType,
      summary: `${host.name}さんと${booking.guestName}さんの1to1`,
      description: "",
      startAtUtc,
      endAtUtc,
      hostEmail: host.email,
      guestEmail: booking.guestEmail ?? "",
      clientId: c.env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: c.env.GOOGLE_OAUTH_CLIENT_SECRET,
      zoomClientId: c.env.ZOOM_CLIENT_ID,
      zoomClientSecret: c.env.ZOOM_CLIENT_SECRET,
    });
    generatedConferenceUrl = conferenceResult.conferenceUrl;
    // 自動発行が失敗して manual にフォールバックした場合は "unresolved" として記録し、成功時はクリアする
    const conferenceUrlStatus = conferenceResult.urlStatus === "unresolved" ? "unresolved" : null;

    await db.update(schema.bookings)
      .set({
        startAtUtc,
        endAtUtc,
        conferenceType: conferenceResult.conferenceType,
        conferenceUrl: conferenceResult.conferenceUrl,
        conferenceMetaJson: conferenceResult.conferenceMetaJson,
        hostCalendarEventId: conferenceResult.calendarEventId,
        conferenceUrlStatus,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(schema.bookings.id, bookingId));
  } else {
    // "none": ホストが明示的に「会議URLなし」を選んだ。空の手入力URLも同じ意味として扱う
    const isNoneChoice = body.conferenceType === "none" || (body.conferenceUrl !== undefined && !body.conferenceUrl?.trim());
    const replacingUrl = body.conferenceType === "none" || body.conferenceUrl !== undefined;
    const newUrl = body.conferenceType === "none" ? null : (body.conferenceUrl?.trim() || null);
    // Googleカレンダーに通常の予定（Zoom用・URLなしの予定）がすでにあれば、消さずに残して説明の会議URLを差し替える
    // （Google Meetの予定は、上でMeetごと取り消されている）。手入力URLが予定に入らない・古いURLが残るのを防ぐ
    const keepEventId = replacingUrl && booking.conferenceType === "google_meet" ? null : booking.hostCalendarEventId;
    await db.update(schema.bookings)
      .set({
        ...(body.startUtc !== undefined && { startAtUtc: body.startUtc }),
        ...(body.endUtc !== undefined && { endAtUtc: body.endUtc }),
        ...(replacingUrl && {
          conferenceUrl: newUrl,
          conferenceType: "manual" as const,
          conferenceMetaJson: null,
          hostCalendarEventId: keepEventId,
          conferenceUrlStatus: isNoneChoice ? "none" : null,
        }),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(schema.bookings.id, bookingId));
    if (keepEventId && (replacingUrl || body.startUtc !== undefined || body.endUtc !== undefined)) {
      c.executionCtx.waitUntil(updateHostCalendarEventFields(db, c.env, booking.hostMemberId, keepEventId, {
        ...(replacingUrl && { description: calendarDescription(booking.guestMessage, newUrl) }),
        ...(body.startUtc !== undefined && { startAtUtc: body.startUtc }),
        ...(body.endUtc !== undefined && { endAtUtc: body.endUtc }),
      }));
    }
  }

  return c.json({ data: { updated: true, conferenceUrl: generatedConferenceUrl } });
});

// ---- GET /api/scheduler/bookings ----
schedulerBookingsRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { from, to, status } = c.req.query();

  const conditions = [eq(schema.bookings.hostMemberId, memberId)];
  if (from) conditions.push(gte(schema.bookings.startAtUtc, from));
  if (to) conditions.push(lte(schema.bookings.startAtUtc, to));
  if (status) conditions.push(eq(schema.bookings.status, status));

  const bookings = await db
    .select()
    .from(schema.bookings)
    .where(and(...conditions))
    .orderBy(desc(schema.bookings.startAtUtc))
    .all();

  // ゲストが在籍中のメンバーかどうか（真の外部ゲストかどうかの判定に使う。
  // 退会・削除済みメンバーとメールが偶然一致しただけの場合は外部ゲスト扱いにする）
  const candidateIds = [...new Set(bookings.map((b) => b.guestMemberId).filter((x): x is string => !!x))];
  const activeIds = candidateIds.length > 0
    ? new Set((await db.select({ id: schema.members.id }).from(schema.members)
        .where(and(inArray(schema.members.id, candidateIds), eq(schema.members.status, "active"))).all())
        .map((m) => m.id))
    : new Set<string>();

  const linkOf = await loadContactLinker(db, memberId);

  // ゲストメールアドレスをマスク
  const masked = bookings.map((b) => ({
    ...b,
    ...linkOf(b),
    relationships: decodeRelationships(b.relationships),
    guestEmail: maskEmail(b.guestEmail),
    isExternalGuest: !b.guestMemberId || !activeIds.has(b.guestMemberId),
  }));

  return c.json({ data: masked });
});

// ---- POST /api/scheduler/bookings/:id/link-to-member ----
// ビジター（外部ゲスト）として予約した相手が、実は（あるいはその後）メンバーだった場合に、
// この予約を「メンバーとの1to1」として扱えるよう one_on_one_sessions を新規作成して紐づける。
// 承認という操作は廃止済みのため、作成と同時に accepted（確定済み）として登録する。
schedulerBookingsRoutes.post("/:id/link-to-member", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const bookingId = c.req.param("id");
  const booking = await db.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId)).get();
  if (!booking) return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  if (booking.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  if (booking.oneOnOneSessionId) {
    return c.json({ error: { code: "already_linked", message: "既にメンバーとの1to1として登録されています" } }, 400);
  }
  if (booking.status !== "confirmed") {
    return c.json({ error: { code: "invalid_status", message: "確定済みの予約のみ移動できます" } }, 400);
  }
  if (!booking.guestMemberId) {
    return c.json({ error: { code: "not_a_member", message: "この相手はメンバーとして見つかりませんでした" } }, 400);
  }
  const guestMember = await db
    .select({ id: schema.members.id, status: schema.members.status })
    .from(schema.members)
    .where(eq(schema.members.id, booking.guestMemberId))
    .get();
  if (!guestMember || guestMember.status !== "active") {
    return c.json({ error: { code: "not_a_member", message: "この相手は現在メンバーではないため移動できません" } }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const sessionId = newId();
  const requestedAtMs = new Date(booking.createdAt).getTime();
  const requestedAt = Number.isFinite(requestedAtMs) ? Math.floor(requestedAtMs / 1000) : now;
  const scheduledFor = Math.floor(new Date(booking.startAtUtc).getTime() / 1000);

  await db.insert(schema.oneOnOneSessions).values({
    id: sessionId,
    requesterId: booking.hostMemberId,
    responderId: guestMember.id,
    status: "accepted",
    requestedAt,
    respondedAt: now,
    scheduledFor,
    arrangementMethod: "public_url",
    customNote: booking.guestMessage,
  });

  await db.update(schema.bookings)
    .set({ oneOnOneSessionId: sessionId, updatedAt: new Date().toISOString() })
    .where(eq(schema.bookings.id, bookingId));

  // connections（協働マップ等で使う関係レコード）が無ければ作成し、双方向とも申込・承諾済みとして記録する
  for (const [fromId, toId] of [
    [booking.hostMemberId, guestMember.id],
    [guestMember.id, booking.hostMemberId],
  ]) {
    const existing = await db.select({ id: schema.connections.id }).from(schema.connections)
      .where(and(eq(schema.connections.fromMemberId, fromId), eq(schema.connections.toMemberId, toId))).get();
    if (existing) {
      await db.update(schema.connections)
        .set({ oneOnOneRequestedAt: requestedAt, oneOnOneAcceptedAt: now })
        .where(eq(schema.connections.id, existing.id));
    } else {
      await db.insert(schema.connections).values({
        id: newId(), fromMemberId: fromId, toMemberId: toId, status: "none",
        oneOnOneRequestedAt: requestedAt, oneOnOneAcceptedAt: now,
      });
    }
  }

  // 外部の方としての予約につけていた1to1メモは、メンバーとの1to1の方へ移す
  await moveMemos(db, { kind: "booking", refIds: [bookingId] }, { kind: "session", refId: sessionId });

  return c.json({ data: { oneOnOneSessionId: sessionId } });
});

// ---- GET /api/scheduler/bookings/:id ----
schedulerBookingsRoutes.get("/:id", async (c) => {
  const bookingId = c.req.param("id");
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const booking = await db
    .select()
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.hostMemberId, memberId)))
    .get();

  if (!booking) {
    return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  }

  const events = await db
    .select()
    .from(schema.bookingEvents)
    .where(eq(schema.bookingEvents.bookingId, bookingId))
    .all();

  let isExternalGuest = !booking.guestMemberId;
  if (booking.guestMemberId) {
    const guestMember = await db.select({ status: schema.members.status }).from(schema.members)
      .where(eq(schema.members.id, booking.guestMemberId)).get();
    isExternalGuest = !guestMember || guestMember.status !== "active";
  }

  // メンバー同士の1to1に紐づく予約は、1to1の側で完了を記録するので、その状態も返す（完了後はキャンセルを出さないため）
  const session = booking.oneOnOneSessionId
    ? await db.select({ status: schema.oneOnOneSessions.status }).from(schema.oneOnOneSessions)
        .where(eq(schema.oneOnOneSessions.id, booking.oneOnOneSessionId)).get()
    : null;

  const linkOf = await loadContactLinker(db, memberId);
  return c.json({ data: { ...booking, ...linkOf(booking), relationships: decodeRelationships(booking.relationships), events, isExternalGuest, oneOnOneCompleted: session?.status === "completed" } });
});

// ---- POST /api/scheduler/bookings/:id/cancel ----
schedulerBookingsRoutes.post("/:id/cancel", async (c) => {
  const bookingId = c.req.param("id");
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const body: { reason?: string } = await c.req.json<{ reason?: string }>().catch(() => ({}));

  const booking = await db
    .select()
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.hostMemberId, memberId)))
    .get();

  if (!booking) {
    return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  }

  if (booking.status !== "confirmed") {
    return c.json({ error: { code: "already_cancelled", message: "この予約は既にキャンセル済みです" } }, 409);
  }

  await cancelConfirmedBooking(db, c.env, booking, { reason: body.reason ?? null, actorKind: "host", actorId: memberId });

  // 連携している1to1申込があれば、そちらも同期して取り消す（進行中の1to1申込一覧から消えるようにする）
  if (booking.oneOnOneSessionId) {
    const linkedSession = await db
      .select({ status: schema.oneOnOneSessions.status })
      .from(schema.oneOnOneSessions)
      .where(eq(schema.oneOnOneSessions.id, booking.oneOnOneSessionId))
      .get();
    if (linkedSession && (linkedSession.status === "pending" || linkedSession.status === "accepted")) {
      await db.delete(schema.oneOnOneSessions).where(eq(schema.oneOnOneSessions.id, booking.oneOnOneSessionId));
    }
  }

  return c.json({ data: { cancelled: true } });
});

// ---- DELETE /api/scheduler/bookings ---- 一括削除
schedulerBookingsRoutes.delete("/", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { ids } = await c.req.json<{ ids?: string[] }>().catch(() => ({ ids: [] }));

  if (!ids || ids.length === 0) {
    return c.json({ error: { code: "invalid_request", message: "削除する予約を選択してください" } }, 400);
  }

  const owned = await db
    .select()
    .from(schema.bookings)
    .where(and(inArray(schema.bookings.id, ids), eq(schema.bookings.hostMemberId, memberId)))
    .all();
  if (owned.length === 0) {
    return c.json({ data: { deletedCount: 0 } });
  }
  const ownedIds = owned.map((b) => b.id);

  // まだ確定中の予約をレコードごと削除する場合、Googleカレンダー予定・Zoomミーティングが
  // 残ったままにならないよう、削除前に自動発行済みの会議を後始末する
  await Promise.all(
    owned
      .filter((b) => b.status === "confirmed")
      .map((b) => cancelAutoConference(db, c.env, b.hostMemberId, b.conferenceType, b.conferenceMetaJson, b.hostCalendarEventId))
  );

  await db.delete(schema.bookingEvents).where(inArray(schema.bookingEvents.bookingId, ownedIds));
  await db.delete(schema.bookings).where(inArray(schema.bookings.id, ownedIds));

  return c.json({ data: { deletedCount: ownedIds.length } });
});

// ---- DELETE /api/scheduler/bookings/:id ----
schedulerBookingsRoutes.delete("/:id", async (c) => {
  const bookingId = c.req.param("id");
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const booking = await db
    .select()
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.hostMemberId, memberId)))
    .get();

  if (!booking) {
    return c.json({ error: { code: "not_found", message: "予約が見つかりません" } }, 404);
  }

  // まだ確定中の予約をレコードごと削除する場合、Googleカレンダー予定・Zoomミーティングが
  // 残ったままにならないよう、削除前に自動発行済みの会議を後始末する
  if (booking.status === "confirmed") {
    await cancelAutoConference(db, c.env, booking.hostMemberId, booking.conferenceType, booking.conferenceMetaJson, booking.hostCalendarEventId);
  }

  await db.delete(schema.bookingEvents).where(eq(schema.bookingEvents.bookingId, bookingId));
  await db.delete(schema.bookings).where(eq(schema.bookings.id, bookingId));

  return c.json({ data: { deleted: true } });
});

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const masked = local.length > 2
    ? `${local[0]}${"*".repeat(local.length - 2)}${local[local.length - 1]}`
    : `${local[0]}*`;
  return `${masked}@${domain}`;
}

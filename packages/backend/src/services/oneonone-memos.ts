// =============================================================
// 1to1メモの保存・引き継ぎ
// メモは書いた本人だけのもの。読み書きは必ず member_id で絞り込む
// =============================================================
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { newId } from "./auth.ts";
import { ONEONONE_MEMO_MAX, type OneOnOneMemoKind } from "@shared/oneonone-memo";

export function cleanMemo(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, ONEONONE_MEMO_MAX) : "";
}

/** 保存する（空にしたときは削除する）。相手の1to1に関われるかどうかは、呼び出し側で確かめておくこと */
export async function saveMemo(db: Db, memberId: string, kind: OneOnOneMemoKind, refId: string, value: unknown): Promise<string> {
  const body = cleanMemo(value);
  const where = and(
    eq(schema.oneOnOneMemos.memberId, memberId),
    eq(schema.oneOnOneMemos.refKind, kind),
    eq(schema.oneOnOneMemos.refId, refId),
  );
  if (!body) {
    await db.delete(schema.oneOnOneMemos).where(where);
    return "";
  }
  const now = Math.floor(Date.now() / 1000);
  await db.insert(schema.oneOnOneMemos)
    .values({ id: newId(), memberId, refKind: kind, refId, body, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [schema.oneOnOneMemos.memberId, schema.oneOnOneMemos.refKind, schema.oneOnOneMemos.refId],
      set: { body, updatedAt: now },
    });
  return body;
}

/**
 * メモを書く相手を確かめて、保存先をそろえる。自分が関わる1to1でなければ null。
 * ・日程が決まった招待は、その予約につける
 * ・メンバー同士の1to1の予約は、1to1（session）の方につける
 */
export async function resolveMemoRef(
  db: Db, memberId: string, kind: OneOnOneMemoKind, refId: string,
): Promise<{ kind: OneOnOneMemoKind; refId: string } | null> {
  if (kind === "invite") {
    const invite = await db.select({ hostMemberId: schema.oneOnOneGuestInvites.hostMemberId, bookingId: schema.oneOnOneGuestInvites.resultingBookingId })
      .from(schema.oneOnOneGuestInvites).where(eq(schema.oneOnOneGuestInvites.id, refId)).get();
    if (!invite || invite.hostMemberId !== memberId) return null;
    return invite.bookingId ? resolveMemoRef(db, memberId, "booking", invite.bookingId) : { kind, refId };
  }
  if (kind === "booking") {
    const booking = await db.select({
      hostMemberId: schema.bookings.hostMemberId, guestMemberId: schema.bookings.guestMemberId, sessionId: schema.bookings.oneOnOneSessionId,
    }).from(schema.bookings).where(eq(schema.bookings.id, refId)).get();
    if (!booking || (booking.hostMemberId !== memberId && booking.guestMemberId !== memberId)) return null;
    if (booking.sessionId) {
      const session = await resolveMemoRef(db, memberId, "session", booking.sessionId);
      if (session) return session;
    }
    return { kind, refId };
  }
  const session = await db.select({ requesterId: schema.oneOnOneSessions.requesterId, responderId: schema.oneOnOneSessions.responderId })
    .from(schema.oneOnOneSessions).where(eq(schema.oneOnOneSessions.id, refId)).get();
  if (!session || (session.requesterId !== memberId && session.responderId !== memberId)) return null;
  return { kind, refId };
}

/** 招待・予約につけたメモを、新しい予約や1to1へ付け替える（招待の日程が決まったとき、メンバーとの1to1に移したとき） */
export async function moveMemos(
  db: Db, from: { kind: OneOnOneMemoKind; refIds: string[] }, to: { kind: OneOnOneMemoKind; refId: string },
): Promise<void> {
  if (from.refIds.length === 0) return;
  const rows = await db.select().from(schema.oneOnOneMemos)
    .where(and(eq(schema.oneOnOneMemos.refKind, from.kind), inArray(schema.oneOnOneMemos.refId, from.refIds))).all();
  for (const row of rows) {
    await saveMemo(db, row.memberId, to.kind, to.refId, row.body);
    await db.delete(schema.oneOnOneMemos).where(eq(schema.oneOnOneMemos.id, row.id));
  }
}

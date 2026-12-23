// =============================================================
// 1to1 ルート
// GET    /api/oneonone                → 自分の1to1セッション一覧
// POST   /api/oneonone                → 申込
// PATCH  /api/oneonone/:id/reject     → 辞退（承認という操作は廃止済み。誰でもいつでも辞退できる）
// PATCH  /api/oneonone/:id/cancel     → キャンセル（申込者: pending/accepted、承諾者: accepted）
// PATCH  /api/oneonone/:id/complete   → 完了押下（どちらか一方の押下で確定）
// PATCH  /api/oneonone/:id/uncomplete → 完了取り消し
// PATCH  /api/oneonone/:id/reopen-schedule → 日程の再調整に戻す（申込者・相手のどちらからでも）
// POST   /api/oneonone/:id/fix-schedule    → 二人の空き時間から選んだ日時で確定する
// DELETE /api/oneonone/:id            → 記録削除（completed/rejected/cancelled）
// =============================================================
import { Hono } from "hono";
import { eq, or, and, sql, inArray, isNull, isNotNull } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { candidateEndSeconds } from "../services/candidate-length.ts";
import { listOneOnOneEvents, oneOnOneEventPoints, resolveOneOnOneEvent } from "../services/oneonone-event.ts";
import { queueOneOnOneCalendarSync } from "../services/memberCalendarSync.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId } from "../services/auth.ts";
import { MailService } from "../services/mailer.ts";
import { checkAndAwardBadges } from "../services/badge.ts";
import { getActiveSeasonPoints } from "../services/season-points.ts";
import { getFrontendUrl } from "../services/frontendUrl.ts";
import { getActiveShareLink, ensureActiveShareLink } from "../services/schedulerShareToken.ts";
import { resolveEffectiveMemberId, isMemberApproved } from "../services/resolve-member.ts";
import { saveMemo } from "../services/oneonone-memos.ts";
import { touchCollaborationLink } from "../services/collab-link.ts";
import { generateRawToken } from "../services/auth.ts";
import { createConference, getAvailableConferenceTypes, cancelAutoConference, isGoogleCalendarConnected, calendarDescription, updateHostCalendarEventFields } from "../services/conferenceService.ts";
import { createConferenceForOneOnOneSession } from "../services/oneOnOneConference.ts";
import { reopenOneOnOneSchedule } from "../services/oneOnOneReopen.ts";
import { fixOneOnOneSchedule, notifyScheduleFixed, notifyScheduleReopened } from "../services/oneOnOneSchedule.ts";
import { cancelConfirmedBooking } from "../services/bookingCancellation.ts";
import { normalizeComment } from "../services/response-comments.ts";
import { customOneOnOneTitle, oneOnOneTitle } from "../services/oneOnOneTitle.ts";
import type { Env, Variables } from "../types.ts";

export const oneOnOneRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
oneOnOneRoutes.use("*", authMiddleware);

const MIN_ONEONONE_CANDIDATES = 2;
const MAX_ONEONONE_CANDIDATES = 20;

type CandidateSlotInput = { startAtUtc: string; endAtUtc: string };

/** 候補日リストの共通バリデーション（2〜5件・時系列・未来日時） */
function validateCandidateSlots(candidateSlots: CandidateSlotInput[] | undefined, durationMinutes?: number): { error: string } | { slots: { startsAt: number; endsAt: number }[] } {
  if (!candidateSlots || candidateSlots.length < MIN_ONEONONE_CANDIDATES || candidateSlots.length > MAX_ONEONONE_CANDIDATES) {
    return { error: `候補日は${MIN_ONEONONE_CANDIDATES}〜${MAX_ONEONONE_CANDIDATES}件で指定してください` };
  }
  const slots: { startsAt: number; endsAt: number }[] = [];
  for (const slot of candidateSlots) {
    const startMs = new Date(slot.startAtUtc).getTime();
    const endMs = new Date(slot.endAtUtc).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      return { error: "候補日時の指定が正しくありません" };
    }
    if (startMs <= Date.now()) {
      return { error: "過去の日時は候補日にできません" };
    }
    // 終了時刻は、開始＋共通の所要時間にそろえる（極端に長い候補は作らせない）
    const startsAt = Math.floor(startMs / 1000);
    slots.push({ startsAt, endsAt: candidateEndSeconds(startsAt, Math.floor(endMs / 1000), durationMinutes) ?? startsAt + 3600 });
  }
  return { slots };
}

// ---- GET /api/oneonone ----
oneOnOneRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!userId) return c.json({ data: [] });

  // 放置された1to1（申込中1週間・承諾済みで実施日から1週間）を自動的に遷移させる
  await sweepStaleOneOnOneSessions(db);

  const sessions = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(
      or(
        eq(schema.oneOnOneSessions.requesterId, userId),
        eq(schema.oneOnOneSessions.responderId, userId)
      )
    )
    .all();

  // 相手メンバー情報を付与
  const memberIds = [
    ...new Set(sessions.flatMap((s) => [s.requesterId, s.responderId])),
  ].filter((id) => id !== userId);

  const members = memberIds.length > 0
    ? await db
        .select({
          id: schema.members.id,
          name: schema.members.name,
          emoji: schema.members.emoji,
          bgColor: schema.members.bgColor,
          category: schema.members.category,
        })
        .from(schema.members)
        .all()
    : [];

  const memberMap = new Map(members.map((m) => [m.id, m]));

  // pending/accepted セッションの申込者（requester）の公開スケジュールURL（期限内のものだけ）をまとめて取得。
  // 期限切れ・未発行の場合はリンクなし（＝日程調整ページ未設定の場合と同じ表示）になる。
  const requesterIds = [...new Set(
    sessions
      .filter((s) => s.status === "pending" || s.status === "accepted")
      .map((s) => s.requesterId)
  )];
  const schedulerLinks = await Promise.all(requesterIds.map((id) => getActiveShareLink(db, c.env, id)));
  const schedulerUrlMap = new Map(
    requesterIds
      .map((id, i) => [id, schedulerLinks[i]?.publicUrl] as const)
      .filter((entry): entry is [string, string] => !!entry[1])
  );

  // 予約確定済みの会議URLを1to1セッションに紐づけて取得
  const sessionIds = sessions.map((s) => s.id);
  const linkedBookings = sessionIds.length > 0
    ? await db
        .select({
          oneOnOneSessionId: schema.bookings.oneOnOneSessionId,
          conferenceType: schema.bookings.conferenceType,
          conferenceUrl: schema.bookings.conferenceUrl,
          startAtUtc: schema.bookings.startAtUtc,
          endAtUtc: schema.bookings.endAtUtc,
        })
        .from(schema.bookings)
        .where(
          and(
            inArray(schema.bookings.oneOnOneSessionId, sessionIds),
            eq(schema.bookings.status, "confirmed")
          )
        )
        .all()
    : [];
  const conferenceBySessionId = new Map(
    linkedBookings
      .filter((b) => b.oneOnOneSessionId)
      .map((b) => [b.oneOnOneSessionId as string, { conferenceType: b.conferenceType, conferenceUrl: b.conferenceUrl, startAtUtc: b.startAtUtc as string | null, endAtUtc: b.endAtUtc as string | null }])
  );

  // フォールバック: 1to1申込のURL（?oneOnOneId=...）経由ではなく、
  // 個人の汎用公開予約URL（マイページの「あなたの予約URL」等、期限付きだが
  // 特定の1to1に紐付かないリンク）経由で予約された場合、その予約には
  // one_on_one_session_id が設定されない。この場合でもゲストが登録メンバーで
  // あれば guest_member_id は正しく記録されるため、名前ではなく会員IDの一致で
  // 「本来この1to1に対応するはずの予約」を推測して補う。
  const participantIds = [...new Set(sessions.flatMap((s) => [s.requesterId, s.responderId]))];
  const unlinkedBookings = participantIds.length > 0
    ? await db
        .select({
          hostMemberId: schema.bookings.hostMemberId,
          guestMemberId: schema.bookings.guestMemberId,
          conferenceType: schema.bookings.conferenceType,
          conferenceUrl: schema.bookings.conferenceUrl,
          startAtUtc: schema.bookings.startAtUtc,
          endAtUtc: schema.bookings.endAtUtc,
          createdAt: schema.bookings.createdAt,
        })
        .from(schema.bookings)
        .where(
          and(
            isNull(schema.bookings.oneOnOneSessionId),
            eq(schema.bookings.status, "confirmed"),
            isNotNull(schema.bookings.guestMemberId),
            inArray(schema.bookings.hostMemberId, participantIds)
          )
        )
        .all()
    : [];
  const unlinkedByHost = new Map<string, typeof unlinkedBookings>();
  for (const b of unlinkedBookings) {
    const list = unlinkedByHost.get(b.hostMemberId) ?? [];
    list.push(b);
    unlinkedByHost.set(b.hostMemberId, list);
  }
  function findFallbackConference(session: typeof sessions[number]) {
    // 会員IDが一致するというだけで補うと、同じ2人の間で過去に行われた（今回とは
    // 無関係な）確定済み予約まで拾ってしまい、「新しく作った1to1申込に、何ヶ月も前の
    // 予約の会議URLが勝手に紐づいて表示される」不具合になる（実際にこの不具合が
    // 発生した）。このフォールバックは「今回の申込に対応するはずの予約」を拾う
    // ためのものなので、申込より前に作られた予約や、申込から大きく時間が経って
    // から作られた予約は対象外にする。
    const requestedAtMs = session.requestedAt * 1000;
    const BEFORE_BUFFER_MS = 60 * 60_000; // 1時間（申込直前の時刻ズレ対策）
    const AFTER_WINDOW_MS = 14 * 86400_000; // 2週間
    const tryHost = (hostId: string, otherId: string) => {
      const list = unlinkedByHost.get(hostId);
      if (!list) return null;
      return list.find((b) => {
        if (b.guestMemberId !== otherId) return false;
        const createdAtMs = new Date(b.createdAt).getTime();
        return createdAtMs >= requestedAtMs - BEFORE_BUFFER_MS && createdAtMs <= requestedAtMs + AFTER_WINDOW_MS;
      }) ?? null;
    };
    return tryHost(session.requesterId, session.responderId) ?? tryHost(session.responderId, session.requesterId);
  }

  // 「候補日提示」方式のセッションの候補日一覧をまとめて取得（相手がまだ選んでいない場合の選択UI用）
  const candidateSessionIds = sessions
    .filter((s) => s.arrangementMethod === "candidates" && !s.selectedCandidateSlotId && (s.status === "pending" || s.status === "accepted"))
    .map((s) => s.id);
  const candidateSlotRows = candidateSessionIds.length > 0
    ? await db
        .select()
        .from(schema.oneOnOneCandidateSlots)
        .where(inArray(schema.oneOnOneCandidateSlots.oneOnOneSessionId, candidateSessionIds))
        .orderBy(schema.oneOnOneCandidateSlots.sortOrder)
        .all()
    : [];
  const candidatesBySessionId = new Map<string, typeof candidateSlotRows>();
  for (const slot of candidateSlotRows) {
    const list = candidatesBySessionId.get(slot.oneOnOneSessionId) ?? [];
    list.push(slot);
    candidatesBySessionId.set(slot.oneOnOneSessionId, list);
  }

  // 候補日未選択のセッションについて、申込者（requester）が連携済みの会議ツールをまとめて取得
  // （相手が候補を選ぶと同時に、その場で会議ツールを選んで会議URLを発行できるようにするため）
  const candidateRequesterIds = [...new Set(
    sessions.filter((s) => candidatesBySessionId.has(s.id)).map((s) => s.requesterId)
  )];
  const availableConferenceTypesByRequesterId = new Map(
    await Promise.all(candidateRequesterIds.map(async (id) => [id, await getAvailableConferenceTypes(db, id, { forGuest: true })] as const))
  );

  // 日時が未定の1to1について、二人の空き時間から日時を決めるときに選べる会議ツール（申込者の連携分）。
  // 申込者本人には連携している全部を、相手には申込者の固定設定を反映して返す
  const unscheduledRequesterIds = [...new Set(
    sessions
      .filter((s) => (s.status === "pending" || s.status === "accepted") && !s.scheduledFor)
      .map((s) => s.requesterId)
  )];
  const fixTypesByRequesterId = new Map(
    await Promise.all(unscheduledRequesterIds.map(async (id) => [id, await getAvailableConferenceTypes(db, id, { forGuest: id !== userId })] as const))
  );

  const result = sessions.map((s) => {
    const partnerId = s.requesterId === userId ? s.responderId : s.requesterId;
    const baseSchedulerUrl = schedulerUrlMap.get(s.requesterId) ?? null;
    const conference = conferenceBySessionId.get(s.id) ?? findFallbackConference(s);
    // responseToken は未ログインでの候補日選択用の秘密情報のため、認証済みAPIレスポンスにそのまま含めない。
    // ただし、申込者自身が相手に送ったURLを見失った際に再取得できるよう、申込者本人にだけ
    // 完成済みのURL（responseUrl）を返す（相手や第三者には見せない）
    const { responseToken: _responseToken, manualConferenceUrl, ...sessionWithoutToken } = s;
    const isRequester = s.requesterId === userId;
    const responseUrl = isRequester && s.arrangementMethod === "candidates" && s.status === "pending" && _responseToken
      ? `${getFrontendUrl(c.env)}/oneonone/respond/${_responseToken}`
      : null;
    return {
      ...sessionWithoutToken,
      partner: memberMap.get(partnerId) ?? null,
      myRole: isRequester ? "requester" : "responder",
      responseUrl,
      // 予約ページにこの1to1申込のIDを持たせ、予約確定時に紐づけられるようにする
      requesterSchedulerUrl: baseSchedulerUrl ? `${baseSchedulerUrl}?oneOnOneId=${s.id}` : null,
      // scheduledFor が未設定でも、予約(booking)が見つかればその開始日時を使う
      scheduledFor: s.scheduledFor ?? (conference?.startAtUtc ? Math.floor(new Date(conference.startAtUtc).getTime() / 1000) : null),
      // 終了時刻は、予約(booking)が紐づいている場合のみ分かる（手動入力の日程には終了時刻の記録がないため）
      scheduledForEndUtc: conference?.endAtUtc ? Math.floor(new Date(conference.endAtUtc).getTime() / 1000) : null,
      // 予約が紐づいていればその会議URLを、なければ手動入力された会議URLを使う
      conferenceType: conference?.conferenceType ?? (manualConferenceUrl ? "manual_entry" : null),
      conferenceUrl: conference?.conferenceUrl ?? manualConferenceUrl ?? null,
      // startAt/endAt は unix秒（oneOnOneSessions.scheduledForと同じ単位。bookingsの*AtUtcとは異なりISO文字列ではない）
      candidates: (candidatesBySessionId.get(s.id) ?? []).map((slot) => ({
        id: slot.id,
        startAt: slot.startsAt,
        endAt: slot.endsAt,
      })),
      // 候補日提示方式・未選択のセッションのみ、申込者の連携済み会議ツール一覧を返す（相手が選ぶ際に使う）
      availableConferenceTypes: availableConferenceTypesByRequesterId.get(s.requesterId) ?? [],
      fixConferenceTypes: fixTypesByRequesterId.get(s.requesterId) ?? [],
    };
  });

  return c.json({ data: result });
});

// ---- GET /api/oneonone/conference-reminders ----
// ホーム画面向け: 日時は確定しているのに会議URLが「未解決」（自動発行の失敗等）のままの1to1・予約を返す。
// ホストが明示的に「URLなし」を選んだもの（conferenceUrlStatus="none"）は対象外にする。
oneOnOneRoutes.get("/conference-reminders", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!userId) return c.json({ data: [] });

  const sessions = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(
      and(
        or(eq(schema.oneOnOneSessions.requesterId, userId), eq(schema.oneOnOneSessions.responderId, userId)),
        or(eq(schema.oneOnOneSessions.status, "pending"), eq(schema.oneOnOneSessions.status, "accepted")),
        isNotNull(schema.oneOnOneSessions.scheduledFor)
      )
    )
    .all();

  const sessionIds = sessions.map((s) => s.id);
  const linkedBookings = sessionIds.length > 0
    ? await db
        .select({
          oneOnOneSessionId: schema.bookings.oneOnOneSessionId,
          conferenceUrl: schema.bookings.conferenceUrl,
          conferenceUrlStatus: schema.bookings.conferenceUrlStatus,
        })
        .from(schema.bookings)
        .where(and(inArray(schema.bookings.oneOnOneSessionId, sessionIds), eq(schema.bookings.status, "confirmed")))
        .all()
    : [];
  const bookingBySessionId = new Map(
    linkedBookings.filter((b) => b.oneOnOneSessionId).map((b) => [b.oneOnOneSessionId as string, b])
  );

  const memberIds = [...new Set(sessions.flatMap((s) => [s.requesterId, s.responderId]))].filter((id) => id !== userId);
  const members = memberIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name }).from(schema.members).where(inArray(schema.members.id, memberIds)).all()
    : [];
  const memberNameMap = new Map(members.map((m) => [m.id, m.name]));

  const sessionReminders = sessions
    .filter((s) => {
      const booking = bookingBySessionId.get(s.id);
      const effectiveUrl = booking?.conferenceUrl ?? s.manualConferenceUrl ?? null;
      const effectiveStatus = booking?.conferenceUrlStatus ?? s.conferenceUrlStatus ?? null;
      return !effectiveUrl && effectiveStatus !== "none";
    })
    .map((s) => ({
      id: s.id,
      kind: "one_on_one" as const,
      partnerName: memberNameMap.get(s.requesterId === userId ? s.responderId : s.requesterId) ?? "メンバー",
      scheduledFor: s.scheduledFor,
    }));

  // 1to1に紐づかない予約（公開予約URL・外部ゲスト招待経由）で、自分がホストのもの
  const hostBookings = await db
    .select({
      id: schema.bookings.id,
      guestName: schema.bookings.guestName,
      startAtUtc: schema.bookings.startAtUtc,
      conferenceType: schema.bookings.conferenceType,
      conferenceUrl: schema.bookings.conferenceUrl,
      conferenceUrlStatus: schema.bookings.conferenceUrlStatus,
    })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.hostMemberId, userId),
        eq(schema.bookings.status, "confirmed"),
        isNull(schema.bookings.oneOnOneSessionId),
        eq(schema.bookings.conferenceType, "manual"),
        isNull(schema.bookings.conferenceUrl)
      )
    )
    .all();

  const bookingReminders = hostBookings
    .filter((b) => b.conferenceUrlStatus !== "none")
    .map((b) => ({
      id: b.id,
      kind: "booking" as const,
      partnerName: b.guestName,
      scheduledFor: Math.floor(new Date(b.startAtUtc).getTime() / 1000),
    }));

  return c.json({ data: [...sessionReminders, ...bookingReminders] });
});

// ---- PATCH /api/oneonone/:id/schedule ----
// 別の手段（カレンダー・メール等）で日程調整した1to1について、日時・会議URLを手動で記録する
oneOnOneRoutes.patch("/:id/schedule", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }
  if (session.status !== "pending" && session.status !== "accepted") {
    return c.json({ error: { code: "invalid_status", message: "この1to1は編集できない状態です" } }, 400);
  }

  const body = await c.req.json<{
    scheduledForUtc?: string | null; endAtUtc?: string; conferenceUrl?: string | null;
    conferenceType?: "zoom" | "google_meet" | "manual" | "none";
  }>();

  const update: {
    scheduledFor?: number | null; manualConferenceUrl?: string | null; status?: "accepted"; respondedAt?: number;
    conferenceUrlStatus?: string | null;
  } = {};
  if (body.scheduledForUtc !== undefined) {
    if (body.scheduledForUtc === null) {
      update.scheduledFor = null;
    } else {
      const ts = new Date(body.scheduledForUtc).getTime();
      if (Number.isNaN(ts)) return c.json({ error: { code: "bad_request", message: "日時の指定が正しくありません" } }, 400);
      update.scheduledFor = Math.floor(ts / 1000);
    }
  }

  // 日時だけを変更する場合（会議URLを発行し直さない場合）、予約(booking)が紐づいていれば、その開始・終了も一緒にずらす。
  // 終了時刻は、もとの予約の長さ（例: 60分枠）を保ったまま、新しい開始時刻から計算する。
  // これをしないと、開始だけが動いて終了がそのままになり、「12:00〜12:00」のような枠ができてしまう。
  let shiftedTimes: { startAtUtc: string; endAtUtc: string; hostCalendarEventId: string | null } | null = null;
  if (typeof body.scheduledForUtc === "string" && body.conferenceType !== "zoom" && body.conferenceType !== "google_meet") {
    const newStartMs = new Date(body.scheduledForUtc).getTime();
    const linkedBooking = await db
      .select({ id: schema.bookings.id, startAtUtc: schema.bookings.startAtUtc, endAtUtc: schema.bookings.endAtUtc, hostCalendarEventId: schema.bookings.hostCalendarEventId })
      .from(schema.bookings)
      .where(and(eq(schema.bookings.oneOnOneSessionId, sessionId), eq(schema.bookings.status, "confirmed")))
      .get();
    if (linkedBooking && !Number.isNaN(newStartMs)) {
      const oldDurationMs = new Date(linkedBooking.endAtUtc).getTime() - new Date(linkedBooking.startAtUtc).getTime();
      const requestedEndMs = body.endAtUtc ? new Date(body.endAtUtc).getTime() : NaN;
      const sessionDurationMs = (session.customDurationMinutes ?? 30) * 60_000;
      const durationMs = !Number.isNaN(requestedEndMs) && requestedEndMs > newStartMs
        ? requestedEndMs - newStartMs
        : oldDurationMs > 0 ? oldDurationMs : sessionDurationMs;
      shiftedTimes = {
        startAtUtc: new Date(newStartMs).toISOString(),
        endAtUtc: new Date(newStartMs + durationMs).toISOString(),
        hostCalendarEventId: linkedBooking.hostCalendarEventId,
      };
      await db.update(schema.bookings).set({
        startAtUtc: shiftedTimes.startAtUtc,
        endAtUtc: shiftedTimes.endAtUtc,
        updatedAt: new Date().toISOString(),
      }).where(eq(schema.bookings.id, linkedBooking.id));
    }
  }

  let generatedConferenceUrl: string | null | undefined;

  if (body.conferenceType === "zoom" || body.conferenceType === "google_meet") {
    if (!body.scheduledForUtc || !body.endAtUtc) {
      return c.json({ error: { code: "bad_request", message: "会議URLを生成するには開始・終了日時が必要です" } }, 400);
    }
    const available = await getAvailableConferenceTypes(db, session.requesterId);
    if (!available.includes(body.conferenceType)) {
      const label = body.conferenceType === "zoom" ? "Zoom" : "Google Meet";
      return c.json({
        error: { code: "not_connected", message: `${label}との連携が完了していません。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。` },
      }, 400);
    }

    const [requester, responder] = await Promise.all([
      db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, session.requesterId)).get(),
      db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, session.responderId)).get(),
    ]);
    if (!requester || !responder) return c.json({ error: { code: "not_found", message: "メンバー情報が見つかりません" } }, 404);

    const existingBooking = await db
      .select({
        id: schema.bookings.id,
        conferenceType: schema.bookings.conferenceType,
        conferenceMetaJson: schema.bookings.conferenceMetaJson,
        hostCalendarEventId: schema.bookings.hostCalendarEventId,
      })
      .from(schema.bookings)
      .where(and(eq(schema.bookings.oneOnOneSessionId, sessionId), eq(schema.bookings.status, "confirmed")))
      .get();
    const bookingId = existingBooking?.id ?? newId();

    // 日程変更で会議URLを発行し直す前に、古い会議（Zoom/Googleカレンダー）が残らないようキャンセルしておく
    if (existingBooking && (existingBooking.conferenceType === "zoom" || existingBooking.conferenceType === "google_meet")) {
      await cancelAutoConference(
        db, c.env, session.requesterId,
        existingBooking.conferenceType, existingBooking.conferenceMetaJson, existingBooking.hostCalendarEventId
      );
    }

    const conferenceResult = await createConference({
      db,
      tokenKey: c.env.SCHEDULER_TOKEN_KEY,
      hostMemberId: session.requesterId,
      bookingId,
      requestedType: body.conferenceType,
      summary: `${requester.name}さんと${responder.name}さんの1to1`,
      description: "",
      startAtUtc: body.scheduledForUtc,
      endAtUtc: body.endAtUtc,
      hostEmail: requester.email,
      guestEmail: responder.email,
      clientId: c.env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: c.env.GOOGLE_OAUTH_CLIENT_SECRET,
      zoomClientId: c.env.ZOOM_CLIENT_ID,
      zoomClientSecret: c.env.ZOOM_CLIENT_SECRET,
    });
    generatedConferenceUrl = conferenceResult.conferenceUrl;
    // 自動発行が失敗して manual にフォールバックした場合は "unresolved"（未解決）として記録し、
    // ホーム画面のリマインダー対象にする。成功時はクリアする。
    update.conferenceUrlStatus = conferenceResult.urlStatus === "unresolved" ? "unresolved" : null;

    if (existingBooking) {
      await db.update(schema.bookings).set({
        startAtUtc: body.scheduledForUtc,
        endAtUtc: body.endAtUtc,
        conferenceType: conferenceResult.conferenceType,
        conferenceUrl: conferenceResult.conferenceUrl,
        conferenceMetaJson: conferenceResult.conferenceMetaJson,
        hostCalendarEventId: conferenceResult.calendarEventId,
        conferenceUrlStatus: update.conferenceUrlStatus,
        updatedAt: new Date().toISOString(),
      }).where(eq(schema.bookings.id, existingBooking.id));
    } else {
      await db.insert(schema.bookings).values({
        id: bookingId,
        hostMemberId: session.requesterId,
        guestMemberId: session.responderId,
        guestName: responder.name,
        guestEmail: responder.email,
        guestMessage: null,
        startAtUtc: body.scheduledForUtc,
        endAtUtc: body.endAtUtc,
        timezone: "Asia/Tokyo",
        status: "confirmed",
        cancellationReason: null,
        cancellationToken: generateRawToken(),
        rescheduleToken: generateRawToken(),
        hostCalendarEventId: conferenceResult.calendarEventId,
        conferenceType: conferenceResult.conferenceType,
        conferenceUrl: conferenceResult.conferenceUrl,
        conferenceMetaJson: conferenceResult.conferenceMetaJson,
        conferenceUrlStatus: update.conferenceUrlStatus,
        oneOnOneSessionId: sessionId,
        source: "prearranged",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    // 実URLは bookings 側で管理するため、手入力欄は空にしておく（GET /oneonone は bookings を優先表示する）
    update.manualConferenceUrl = null;
  } else if (body.conferenceType === "none" || body.conferenceUrl !== undefined) {
    // "none": ホストが明示的に「会議URLなし」を選んだ。空の手入力URLも同じ意味として扱う
    // （どちらも「あえてURLを設定しない」という同じ意図であり、区別する理由がないため）。
    const trimmed = body.conferenceType === "none" ? "" : (body.conferenceUrl?.trim() ?? "");
    update.manualConferenceUrl = trimmed || null;
    update.conferenceUrlStatus = trimmed ? null : "none";
    // 手入力/URLなしに切り替えた場合、既存の連携済み予約があれば表示上の会議URLも合わせておく
    const existingBooking = await db
      .select({
        id: schema.bookings.id,
        conferenceType: schema.bookings.conferenceType,
        conferenceMetaJson: schema.bookings.conferenceMetaJson,
        hostCalendarEventId: schema.bookings.hostCalendarEventId,
      })
      .from(schema.bookings)
      .where(and(eq(schema.bookings.oneOnOneSessionId, sessionId), eq(schema.bookings.status, "confirmed")))
      .get();
    if (existingBooking) {
      // 自動発行済みの会議（Zoom/Googleカレンダー）から手入力URL/URLなしに切り替える場合、古い会議を残さずキャンセルする
      if (existingBooking.conferenceType === "zoom" || existingBooking.conferenceType === "google_meet") {
        await cancelAutoConference(
          db, c.env, session.requesterId,
          existingBooking.conferenceType, existingBooking.conferenceMetaJson, existingBooking.hostCalendarEventId
        );
      }
      // Googleカレンダーに通常の予定（Zoom用・URLなしの予定）がすでにあれば、消さずに残して説明の会議URLを新しいものに差し替える
      // （Google Meetの予定は、上でMeetごと取り消されている）。手入力URLが予定に入らない・古いURLが残るのを防ぐ
      const keepEventId = existingBooking.conferenceType === "google_meet" ? null : existingBooking.hostCalendarEventId;
      await db.update(schema.bookings).set({
        conferenceType: "manual",
        conferenceUrl: update.manualConferenceUrl,
        conferenceMetaJson: null,
        hostCalendarEventId: keepEventId,
        conferenceUrlStatus: update.conferenceUrlStatus,
        updatedAt: new Date().toISOString(),
      }).where(eq(schema.bookings.id, existingBooking.id));
      if (keepEventId) {
        // 日時も変更されていれば、Googleカレンダーの予定の日時も新しい時刻にそろえる
        c.executionCtx.waitUntil(updateHostCalendarEventFields(db, c.env, session.requesterId, keepEventId, {
          description: calendarDescription(session.customNote, update.manualConferenceUrl),
          ...(shiftedTimes && { startAtUtc: shiftedTimes.startAtUtc, endAtUtc: shiftedTimes.endAtUtc }),
        }));
        shiftedTimes = null; // 反映済み
      }
    }
  }

  // 会議URLに触れずに日時だけ変更した場合も、主催者のGoogleカレンダーの予定（Meet・Zoom付きを含む）を新しい日時に更新する
  if (shiftedTimes?.hostCalendarEventId) {
    c.executionCtx.waitUntil(updateHostCalendarEventFields(db, c.env, session.requesterId, shiftedTimes.hostCalendarEventId, {
      startAtUtc: shiftedTimes.startAtUtc,
      endAtUtc: shiftedTimes.endAtUtc,
    }));
  }

  // 承諾側（responder）が自ら日時・会議URLを記録した場合、その行為自体が「承諾」を意味するため、
  // pendingのままだった場合はここで自動的に accepted へ遷移させる
  // （予約サービス経由の確定と同様の扱い。申込側が記録しただけでは承諾したことにはならない）
  if (session.status === "pending" && userId === session.responderId) {
    update.status = "accepted";
    update.respondedAt = Math.floor(Date.now() / 1000);
  }

  await db.update(schema.oneOnOneSessions).set(update).where(eq(schema.oneOnOneSessions.id, sessionId));

  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  return c.json({ data: { id: sessionId, scheduledFor: update.scheduledFor, conferenceUrl: generatedConferenceUrl ?? update.manualConferenceUrl } });
});

// ---- PATCH /api/oneonone/:id/select-candidate ----
// 「候補日提示」方式の1to1で、相手（responder）が申込者の提示した候補から1つを選んで日時を確定する。
// 日時を選んだこの瞬間に、申込者（requester）が連携済みの会議ツールから相手が選んだものを使って
// 会議URLもその場で発行する（連携ツールが1つだけ・0個の場合は選択不要、2つ以上の場合は指定が必要）。
oneOnOneRoutes.patch("/:id/select-candidate", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.responderId !== userId) return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  if (session.status !== "pending" && session.status !== "accepted") {
    return c.json({ error: { code: "invalid_status", message: "この1to1は日時を選べない状態です" } }, 400);
  }
  if (session.arrangementMethod !== "candidates") {
    return c.json({ error: { code: "bad_request", message: "この1to1は候補日提示方式ではありません" } }, 400);
  }
  if (session.selectedCandidateSlotId) {
    return c.json({ error: { code: "already_selected", message: "既に日時を選択済みです" } }, 400);
  }

  const body = await c.req.json<{ candidateSlotId?: string; conferenceType?: "google_meet" | "zoom"; comment?: string }>();
  if (!body.candidateSlotId) {
    return c.json({ error: { code: "bad_request", message: "候補日を指定してください" } }, 400);
  }

  const slot = await db
    .select()
    .from(schema.oneOnOneCandidateSlots)
    .where(and(eq(schema.oneOnOneCandidateSlots.id, body.candidateSlotId), eq(schema.oneOnOneCandidateSlots.oneOnOneSessionId, sessionId)))
    .get();
  if (!slot) return c.json({ error: { code: "not_found", message: "候補日が見つかりません" } }, 404);

  const availableTypes = await getAvailableConferenceTypes(db, session.requesterId, { forGuest: true });
  const resolvedConferenceType: "google_meet" | "zoom" | null = availableTypes.length === 0
    ? null
    : availableTypes.length === 1
      ? availableTypes[0]
      : (body.conferenceType && availableTypes.includes(body.conferenceType) ? body.conferenceType : null);
  if (availableTypes.length >= 2 && !resolvedConferenceType) {
    return c.json({ error: { code: "bad_request", message: "会議ツールを選択してください" } }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const update: { selectedCandidateSlotId: string; scheduledFor: number; status?: "accepted"; respondedAt?: number; conferenceUrlStatus?: string | null; selectedComment?: string | null } = {
    selectedCandidateSlotId: slot.id,
    scheduledFor: slot.startsAt,
    // 日時を選んだときに添えた一言コメント（申込者に表示する。空欄なら、なし）
    selectedComment: normalizeComment(body.comment) ?? null,
  };
  // 候補から選ぶ行為自体が「承諾」を意味する（公開予約URL経由の確定と同様の扱い）
  if (session.status === "pending") {
    update.status = "accepted";
    update.respondedAt = now;
  }

  let conferenceUrl: string | null = null;
  let resultConferenceType: string | null = null;
  if (resolvedConferenceType) {
    const [requester, responder] = await Promise.all([
      db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, session.requesterId)).get(),
      db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, session.responderId)).get(),
    ]);
    if (requester && responder) {
      try {
        const conferenceResult = await createConferenceForOneOnOneSession({
          db, env: c.env, sessionId,
          requesterId: session.requesterId, requesterName: requester.name, requesterEmail: requester.email,
          responderId: session.responderId, responderName: responder.name, responderEmail: responder.email,
          conferenceType: resolvedConferenceType,
          startAtUtc: new Date(slot.startsAt * 1000).toISOString(),
          endAtUtc: new Date(slot.endsAt * 1000).toISOString(),
        });
        conferenceUrl = conferenceResult.conferenceUrl;
        resultConferenceType = conferenceResult.conferenceType;
        update.conferenceUrlStatus = conferenceResult.conferenceUrlStatus;
      } catch (err) {
        // 会議URLの自動発行に失敗しても、日時の確定（承諾）自体は成立させる。
        // URLは「未解決」としてホーム画面のリマインダー対象にし、後から手動で入力できるようにする。
        console.error("[oneonone] select-candidate 会議URL発行失敗", err);
        update.conferenceUrlStatus = "unresolved";
      }
    }
  }

  await db.update(schema.oneOnOneSessions).set(update).where(eq(schema.oneOnOneSessions.id, sessionId));
  await db.update(schema.connections)
    .set({ oneOnOneAcceptedAt: now })
    .where(and(eq(schema.connections.fromMemberId, session.requesterId), eq(schema.connections.toMemberId, session.responderId)));

  // 選んだ日時を、双方のGoogleカレンダー（連携済みの方）に登録する
  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  return c.json({ data: { status: update.status ?? session.status, scheduledFor: slot.startsAt, conferenceType: resultConferenceType, conferenceUrl } });
});

// ---- PATCH /api/oneonone/:id/reopen-schedule ----
// 都合が悪くなった・選び間違えたときに、確定済みの日時・会議URLをいったん取り消して、
// 「日時がまだ決まっていない状態」に戻す（申込者・相手のどちらからでもできる）。戻したあとは、
// 二人の空き時間を探して決めるほか、候補日提示方式なら候補日から、公開予約URL方式なら予約ページから選び直せる。
oneOnOneRoutes.patch("/:id/reopen-schedule", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();
  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }

  // 取り消す前の日時（相手へのお知らせに使う）
  const booking = await db
    .select({ startAtUtc: schema.bookings.startAtUtc })
    .from(schema.bookings)
    .where(and(eq(schema.bookings.oneOnOneSessionId, sessionId), eq(schema.bookings.status, "confirmed")))
    .get();
  const previousStartAtUtc = session.scheduledFor ? new Date(session.scheduledFor * 1000).toISOString() : booking?.startAtUtc;

  const result = await reopenOneOnOneSchedule(db, c.env, session, userId, { canSearchCommonSlots: true });
  if (!result.ok) return c.json({ error: { code: result.code, message: result.message } }, result.status);

  // Googleカレンダーに登録済みの予定を、取り消した状態に合わせる
  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  if (previousStartAtUtc) {
    c.executionCtx.waitUntil(notifyScheduleReopened(db, c.env, {
      sessionId, actorId: userId,
      recipientId: userId === session.requesterId ? session.responderId : session.requesterId,
      previousStartAtUtc,
    }));
  }
  return c.json({ data: { id: sessionId, reopened: true } });
});

// ---- POST /api/oneonone/:id/fix-schedule ----
// 日時がまだ決まっていない1to1に、二人の空き時間から選んだ日時を入れて確定する（申込者・相手のどちらからでもできる）。
oneOnOneRoutes.post("/:id/fix-schedule", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();
  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }
  if (session.status !== "pending" && session.status !== "accepted") {
    return c.json({ error: { code: "invalid_status", message: "この1to1は日時を決められない状態です" } }, 400);
  }
  if (session.requesterCompletedAt || session.responderCompletedAt) {
    return c.json({ error: { code: "already_completed", message: "すでに1to1の完了が記録されているため、日時は変えられません" } }, 400);
  }

  const body = await c.req.json<{ startAtUtc?: string; endAtUtc?: string; conferenceType?: "zoom" | "google_meet" | "manual"; conferenceUrl?: string }>();
  const startMs = new Date(body.startAtUtc ?? "").getTime();
  const endMs = new Date(body.endAtUtc ?? "").getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs || endMs - startMs > 12 * 3600_000) {
    return c.json({ error: { code: "bad_request", message: "日時の指定が正しくありません" } }, 400);
  }
  if (startMs <= Date.now()) {
    return c.json({ error: { code: "past_datetime", message: "過去の日時は指定できません。空き時間を探し直してください。" } }, 400);
  }
  const conferenceType = body.conferenceType;
  if (conferenceType !== "zoom" && conferenceType !== "google_meet" && conferenceType !== "manual") {
    return c.json({ error: { code: "bad_request", message: "会議ツールの指定が正しくありません" } }, 400);
  }
  if (conferenceType !== "manual") {
    const available = await getAvailableConferenceTypes(db, session.requesterId, { forGuest: userId !== session.requesterId });
    if (!available.includes(conferenceType)) {
      const label = conferenceType === "zoom" ? "Zoom" : "Google Meet";
      return c.json({ error: { code: "not_connected", message: `この1to1では、${label}は使えません。別の会議ツールを選んでください。` } }, 400);
    }
  }

  const result = await fixOneOnOneSchedule(db, c.env, session, {
    startAtUtc: new Date(startMs).toISOString(),
    endAtUtc: new Date(endMs).toISOString(),
    conferenceType,
    conferenceUrl: body.conferenceUrl,
  });
  if (!result.ok) return c.json({ error: { code: result.code, message: result.message } }, result.status);

  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  c.executionCtx.waitUntil(notifyScheduleFixed(db, c.env, {
    sessionId, actorId: userId,
    recipientId: userId === session.requesterId ? session.responderId : session.requesterId,
    startAtUtc: new Date(startMs).toISOString(),
    conferenceUrl: result.conferenceUrl,
  }));
  return c.json({ data: { id: sessionId, conferenceUrl: result.conferenceUrl } });
});

// ---- POST /api/oneonone ----
oneOnOneRoutes.post("/", async (c) => {
  const db = createDb(c.env.DB);
  const requesterId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!requesterId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため1to1を申し込めません" } }, 403);
  }
  if (!(await isMemberApproved(db, requesterId))) {
    return c.json({ error: { code: "not_approved", message: "承認されるまではメンバーへの1to1申し込みはご利用いただけません" } }, 403);
  }
  const body = await c.req.json<{
    /** 1to1メモ（書いた本人だけに見える） */
    memo?: string;
    responderId: string;
    title?: string;
    durationMinutes?: number;
    note?: string;
    notifyByEmail?: boolean;
    arrangementMethod: "public_url" | "candidates";
    candidateSlots?: CandidateSlotInput[];
    /** 結びつける1to1イベント（メンバーとの1to1向け）。ポイントはイベントに設定されている */
    eventCampaignId?: string;
  }>();
  const { responderId, notifyByEmail } = body;

  if (requesterId === responderId) {
    return c.json({ error: { code: "self_request", message: "自分自身に1to1は申し込めません" } }, 400);
  }

  if (body.arrangementMethod !== "public_url" && body.arrangementMethod !== "candidates") {
    return c.json({ error: { code: "bad_request", message: "日程の決め方の指定が正しくありません" } }, 400);
  }
  if (body.arrangementMethod === "public_url" && !(await isGoogleCalendarConnected(db, requesterId))) {
    return c.json({
      error: { code: "not_connected", message: "公開予約URLを使うにはGoogleカレンダーとの連携が必要です。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。" },
    }, 400);
  }
  // GoogleかZoomのどちらも連携していないと、申込先の相手が会議ツール（Meet・Zoom）を選べない。
  // 画面側でも連携をご案内するが、画面を通さない申込でもここで止める
  if ((await getAvailableConferenceTypes(db, requesterId)).length === 0) {
    return c.json({
      error: { code: "integration_required", message: "1to1を申し込むには、GoogleかZoomのどちらかとの連携が必要です。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。" },
    }, 400);
  }
  let candidateSlotsToInsert: { startsAt: number; endsAt: number }[] = [];
  if (body.arrangementMethod === "candidates") {
    const validated = validateCandidateSlots(body.candidateSlots, body.durationMinutes);
    if ("error" in validated) return c.json({ error: { code: "bad_request", message: validated.error } }, 400);
    candidateSlotsToInsert = validated.slots;
  }
  // 「候補日提示」方式は、相手がメールをあまり確認しない場合でも申込者自身が
  // 直接URLを送れるよう、未ログインで候補を選べる公開ページ用のトークンを発行する
  // （公開予約URL方式は既に申込者のスケジューラー公開URLがこの役割を果たすため不要）
  const responseToken = body.arrangementMethod === "candidates" ? generateRawToken() : null;

  let customDurationMinutes: number | null = null;
  if (body.durationMinutes !== undefined) {
    if (!Number.isFinite(body.durationMinutes) || body.durationMinutes < 5 || body.durationMinutes > 720) {
      return c.json({ error: { code: "bad_request", message: "所要時間の指定が正しくありません" } }, 400);
    }
    customDurationMinutes = Math.round(body.durationMinutes);
  }
  // 初期値のままの「○○さんとの1to1」は保存しない（表示のたびに、両者の名前が入ったタイトルを作る）
  const customTitle = customOneOnOneTitle(body.title);
  const customNote = body.note?.trim() || null;

  // 相手が存在するか確認
  const responder = await db
    .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email, status: schema.members.status })
    .from(schema.members)
    .where(eq(schema.members.id, responderId))
    .get();

  if (!responder) {
    return c.json({ error: { code: "not_found", message: "相手が見つかりません" } }, 404);
  }
  // 1to1（ポイントの対象）は、承認済みのメンバー同士のみ。外部のゲスト（ビジター）とは
  // 「ゲスト招待」の流れで日程調整する
  if (responder.status !== "active") {
    return c.json({ error: { code: "not_member", message: "この方には1to1を申し込めません（承認済みのメンバーのみ対象です）。外部の方は「ゲストを招待する」からご案内ください。" } }, 400);
  }

  // 結びつける1to1イベント。選んだイベントが使えない場合はエラー。未指定なら、先頭のイベント（なければイベントなし＝従来のポイント）
  let eventCampaignId: string | null = null;
  if (body.eventCampaignId) {
    eventCampaignId = await resolveOneOnOneEvent(db, body.eventCampaignId, "member");
    if (!eventCampaignId) {
      return c.json({ error: { code: "invalid_input", message: "選んだイベントは、現在は使えません（終了または削除されています）。選び直してください" } }, 400);
    }
  } else {
    eventCampaignId = (await listOneOnOneEvents(db, "member"))[0]?.id ?? null;
  }

  const now = Math.floor(Date.now() / 1000);
  const id = newId();

  await db.insert(schema.oneOnOneSessions).values({
    id,
    requesterId,
    responderId,
    eventCampaignId,
    status: "pending",
    requestedAt: now,
    customTitle,
    customDurationMinutes,
    customNote,
    arrangementMethod: body.arrangementMethod,
    responseToken,
  });

  if (candidateSlotsToInsert.length > 0) {
    await db.insert(schema.oneOnOneCandidateSlots).values(
      candidateSlotsToInsert.map((slot, i) => ({
        id: newId(),
        oneOnOneSessionId: id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        sortOrder: i,
        createdAt: now,
      }))
    );
  }

  // 接続レコードを準備（なければ作成）
  await ensureConnection(db, requesterId, responderId, now);
  await ensureConnection(db, responderId, requesterId, now);

  // 接続の requested_at を更新
  await db
    .update(schema.connections)
    .set({ oneOnOneRequestedAt: now })
    .where(and(eq(schema.connections.fromMemberId, requesterId), eq(schema.connections.toMemberId, responderId)));

  // 通知（メールは申込者が希望した場合のみ。Web Pushはその選択に関わらず常に送る）
  if (responder.email) {
    try {
      const requester = await db
        .select({ name: schema.members.name })
        .from(schema.members)
        .where(eq(schema.members.id, requesterId))
        .get();

      const design = await db.select().from(schema.cardDesigns).get();

      // 「候補日提示」方式の場合、公開予約URLは使わず、ログイン不要の回答URL（候補日を選ぶだけ）を案内する
      let schedulerBlockText = "";
      if (body.arrangementMethod === "candidates") {
        const respondUrl = `${getFrontendUrl(c.env)}/oneonone/respond/${responseToken}`;
        schedulerBlockText = `📅 以下のリンクから、候補日時をお選びください（ログイン不要）\n${respondUrl}\n\n`;
      } else {
        // 申込者のスケジューラー公開URLを取得（設定済みの場合は候補日リンクをメールに含める。
        // 招待メールを送るこの時点で、期限内のリンクが無ければ新しく発行する）
        const schedulerLink = await ensureActiveShareLink(db, c.env, requesterId);
        const schedulerUrl = schedulerLink ? `${schedulerLink.publicUrl}?oneOnOneId=${id}` : null;
        schedulerBlockText = schedulerUrl ? `📅 日程を予約する\n${schedulerUrl}\n\n` : "";
      }
      const titleBlockText = customTitle ? `📌 タイトル：${customTitle}\n\n` : "";
      const noteBlockText = customNote ? `💬 メッセージ：${customNote}\n\n` : "";
      await new MailService(db, c.env).send("oneonone_request", responder.email, {
        appTitle: design?.appTitle ?? "白樺クエスト",
        responderName: responder.name,
        requesterName: requester?.name ?? "メンバー",
        titleBlock: titleBlockText,
        noteBlock: noteBlockText,
        schedulerBlock: schedulerBlockText,
      }, { skipEmailSend: !notifyByEmail });
    } catch (err) {
      console.error("[oneonone] 通知メール送信失敗", err);
    }
  }

  const responseUrl = responseToken ? `${getFrontendUrl(c.env)}/oneonone/respond/${responseToken}` : null;
  // 公開予約URL方式のとき、相手に送るURL（申込者の公開予約ページに、この1to1申込のIDを持たせたもの）。
  // メールを使わずDMで送る場合に、画面で案内メッセージとあわせて表示するため、申込のときに返す
  let schedulerUrl: string | null = null;
  if (body.arrangementMethod !== "candidates") {
    try {
      const link = await ensureActiveShareLink(db, c.env, requesterId);
      schedulerUrl = link ? `${link.publicUrl}?oneOnOneId=${id}` : null;
    } catch (err) {
      console.error("[oneonone] 公開予約URLの取得失敗", err);
    }
  }
  await saveMemo(db, requesterId, "session", id, body.memo);
  return c.json({ data: { id, status: "pending", arrangementMethod: body.arrangementMethod, responseUrl, schedulerUrl } }, 201);
});

// ---- POST /api/oneonone/prearranged ----
// 既に別の手段で日程調整済みの相手に対し、日時・会議ツールを指定して1to1を申し込む。
// 相手は「承諾する」か「断る」のみで回答する（日程調整は不要）。
oneOnOneRoutes.post("/prearranged", async (c) => {
  const db = createDb(c.env.DB);
  const requesterId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!requesterId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため1to1を申し込めません" } }, 403);
  }
  if (!(await isMemberApproved(db, requesterId))) {
    return c.json({ error: { code: "not_approved", message: "承認されるまではメンバーへの1to1申し込みはご利用いただけません" } }, 403);
  }

  const body = await c.req.json<{
    /** 1to1メモ（書いた本人だけに見える） */
    memo?: string;
    responderId: string;
    startAtUtc: string;
    endAtUtc: string;
    conferenceType: "zoom" | "google_meet" | "manual";
    conferenceUrl?: string;
    title?: string;
    note?: string;
    notifyByEmail?: boolean;
    /** 結びつける1to1イベント（メンバーとの1to1向け）。ポイントはイベントに設定されている */
    eventCampaignId?: string;
    /** 二人の空き時間を探して決めた申込（相手は、日程の再調整に戻れる） */
    viaCommonSlots?: boolean;
  }>();

  if (requesterId === body.responderId) {
    return c.json({ error: { code: "self_request", message: "自分自身に1to1は申し込めません" } }, 400);
  }
  if (!body.startAtUtc || !body.endAtUtc || new Date(body.endAtUtc).getTime() <= new Date(body.startAtUtc).getTime()) {
    return c.json({ error: { code: "bad_request", message: "日時の指定が正しくありません" } }, 400);
  }
  if (new Date(body.startAtUtc).getTime() <= Date.now()) {
    // 過去日時を指定できてしまうと、会議URLが自動発行された「もう終わったはずの1to1」が
    // 作られてしまう（実際にこの不具合が発生した）ため、必ず未来の日時のみ許可する。
    return c.json({ error: { code: "past_datetime", message: "過去の日時は指定できません。これから実施する1to1の日時を入力してください。" } }, 400);
  }
  if (!["zoom", "google_meet", "manual"].includes(body.conferenceType)) {
    return c.json({ error: { code: "bad_request", message: "会議ツールの指定が正しくありません" } }, 400);
  }

  const responder = await db
    .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email, status: schema.members.status })
    .from(schema.members)
    .where(eq(schema.members.id, body.responderId))
    .get();
  if (!responder) {
    return c.json({ error: { code: "not_found", message: "相手が見つかりません" } }, 404);
  }
  // 1to1（ポイントの対象）は、承認済みのメンバー同士のみ
  if (responder.status !== "active") {
    return c.json({ error: { code: "not_member", message: "この方には1to1を申し込めません（承認済みのメンバーのみ対象です）。外部の方は「ゲストを招待する」からご案内ください。" } }, 400);
  }

  // 結びつける1to1イベント。選んだイベントが使えない場合はエラー。未指定なら先頭のイベント（なければイベントなし＝従来のポイント）
  let prearrangedEventId: string | null;
  if (body.eventCampaignId) {
    prearrangedEventId = await resolveOneOnOneEvent(db, body.eventCampaignId, "member");
    if (!prearrangedEventId) {
      return c.json({ error: { code: "invalid_input", message: "選んだイベントは、現在は使えません（終了または削除されています）。選び直してください" } }, 400);
    }
  } else {
    prearrangedEventId = (await listOneOnOneEvents(db, "member"))[0]?.id ?? null;
  }

  const requester = await db
    .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
    .from(schema.members)
    .where(eq(schema.members.id, requesterId))
    .get();
  if (!requester) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため1to1を申し込めません" } }, 403);
  }

  if (body.conferenceType !== "manual") {
    const available = await getAvailableConferenceTypes(db, requesterId);
    if (!available.includes(body.conferenceType)) {
      const label = body.conferenceType === "zoom" ? "Zoom" : "Google Meet";
      return c.json({
        error: { code: "not_connected", message: `${label}との連携が完了していません。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。` },
      }, 400);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const sessionId = newId();
  const responseToken = generateRawToken();

  // 会議URL発行（申込者側の連携アカウントを使用）。
  // conferenceType が manual の場合は自動発行せず、手入力されたURL（任意）をそのまま使う。
  const bookingId = newId();
  const conferenceResult = body.conferenceType === "manual"
    ? { conferenceType: "manual" as const, conferenceUrl: body.conferenceUrl?.trim() || null, conferenceMetaJson: null, calendarEventId: null }
    : await createConference({
        db,
        tokenKey: c.env.SCHEDULER_TOKEN_KEY,
        hostMemberId: requesterId,
        bookingId,
        requestedType: body.conferenceType,
        summary: oneOnOneTitle(body.title, requester.name, responder.name),
        description: body.note ?? "",
        startAtUtc: body.startAtUtc,
        endAtUtc: body.endAtUtc,
        hostEmail: requester.email,
        guestEmail: responder.email,
        clientId: c.env.GOOGLE_OAUTH_CLIENT_ID,
        clientSecret: c.env.GOOGLE_OAUTH_CLIENT_SECRET,
        zoomClientId: c.env.ZOOM_CLIENT_ID,
        zoomClientSecret: c.env.ZOOM_CLIENT_SECRET,
      });

  // 承認という操作は廃止したため、日時指定申込は最初から確定（accepted）扱いとする。
  // 相手は都合が悪ければいつでも辞退（/reject）できる。
  await db.insert(schema.oneOnOneSessions).values({
    id: sessionId,
    requesterId,
    responderId: body.responderId,
    eventCampaignId: prearrangedEventId,
    status: "accepted",
    requestedAt: now,
    respondedAt: now,
    scheduledFor: Math.floor(new Date(body.startAtUtc).getTime() / 1000),
    responseToken,
    // 再調整しても、タイトル・メッセージ・所要時間を引き継げるように残しておく
    ...(body.viaCommonSlots && {
      arrangementMethod: "common_slots",
      customTitle: customOneOnOneTitle(body.title),
      customNote: body.note?.trim() || null,
      customDurationMinutes: Math.round((new Date(body.endAtUtc).getTime() - new Date(body.startAtUtc).getTime()) / 60_000),
    }),
  });

  // manual選択時、URLを空で申し込んだ場合は「あえてURLなし」の意図として扱う（zoom/google_meetの自動発行失敗はurlStatus="unresolved"）
  const prearrangedConferenceUrlStatus = body.conferenceType === "manual"
    ? (conferenceResult.conferenceUrl ? null : "none")
    : (conferenceResult.urlStatus === "unresolved" ? "unresolved" : null);

  await db.insert(schema.bookings).values({
    id: bookingId,
    hostMemberId: requesterId,
    guestMemberId: body.responderId,
    guestName: responder.name,
    guestEmail: responder.email,
    guestMessage: body.note ?? null,
    startAtUtc: body.startAtUtc,
    endAtUtc: body.endAtUtc,
    timezone: "Asia/Tokyo",
    status: "confirmed",
    cancellationReason: null,
    cancellationToken: generateRawToken(),
    rescheduleToken: generateRawToken(),
    hostCalendarEventId: conferenceResult.calendarEventId,
    conferenceType: conferenceResult.conferenceType,
    conferenceUrl: conferenceResult.conferenceUrl,
    conferenceMetaJson: conferenceResult.conferenceMetaJson,
    conferenceUrlStatus: prearrangedConferenceUrlStatus,
    oneOnOneSessionId: sessionId,
    source: "prearranged",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  await ensureConnection(db, requesterId, body.responderId, now);
  await ensureConnection(db, body.responderId, requesterId, now);
  await db
    .update(schema.connections)
    .set({ oneOnOneRequestedAt: now, oneOnOneAcceptedAt: now })
    .where(and(eq(schema.connections.fromMemberId, requesterId), eq(schema.connections.toMemberId, body.responderId)));

  // 通知（メールは申込者が希望した場合のみ。Web Pushはその選択に関わらず常に送る）
  if (body.viaCommonSlots) {
    await notifyScheduleFixed(db, c.env, {
      sessionId, actorId: requesterId, recipientId: body.responderId,
      startAtUtc: body.startAtUtc, conferenceUrl: conferenceResult.conferenceUrl,
      note: body.note?.trim() || null, skipEmail: body.notifyByEmail === false,
    });
  } else if (responder.email) {
    try {
      const design = await db.select().from(schema.cardDesigns).get();
      const frontendUrl = getFrontendUrl(c.env);
      const dateLabel = new Intl.DateTimeFormat("ja-JP", {
        timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit",
      }).format(new Date(body.startAtUtc));
      const conferenceLabel = conferenceResult.conferenceType === "zoom" ? "Zoom" : conferenceResult.conferenceType === "google_meet" ? "Google Meet" : "会議URL";
      const conferenceBlock = conferenceResult.conferenceUrl
        ? `🔗 ${conferenceLabel}: ${conferenceResult.conferenceUrl}\n\n`
        : "";
      const respondUrl = `${frontendUrl}/oneonone/respond/${responseToken}`;

      await new MailService(db, c.env).send("oneonone_prearranged_request", responder.email, {
        appTitle: design?.appTitle ?? "白樺クエスト",
        responderName: responder.name,
        requesterName: requester.name,
        dateLabel,
        conferenceBlock,
        noteBlock: body.note ? `💬 メッセージ：${body.note}\n\n` : "",
        respondUrl,
      }, { skipEmailSend: body.notifyByEmail === false });
    } catch (err) {
      console.error("[oneonone] prearranged 通知メール送信失敗", err);
    }
  }

  await saveMemo(db, requesterId, "session", sessionId, body.memo);
  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  return c.json({ data: { id: sessionId, status: "accepted", conferenceUrl: conferenceResult.conferenceUrl } }, 201);
});

// ---- PATCH /api/oneonone/:id/reject ----
// 承認という操作は廃止したため、これは「辞退する」の意味で使う。ステータスを問わず
// pending/accepted であればいつでも辞退できる（すでに完了・辞退・キャンセル済みのものは不可）。
oneOnOneRoutes.patch("/:id/reject", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.responderId !== userId) return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  if (session.status !== "pending" && session.status !== "accepted") {
    return c.json({ error: { code: "invalid_status", message: "この1to1はすでに処理されています" } }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await db.update(schema.oneOnOneSessions)
    .set({ status: "rejected", respondedAt: now })
    .where(eq(schema.oneOnOneSessions.id, sessionId));

  // 連携している確定済み予約があれば同期してキャンセルする
  await cancelLinkedBookingIfAny(db, c.env, sessionId, userId);

  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  return c.json({ data: { status: "rejected" } });
});

// ---- PATCH /api/oneonone/:id/complete ----
oneOnOneRoutes.patch("/:id/complete", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }
  if (session.status !== "accepted" && session.status !== "pending") {
    return c.json({ error: { code: "invalid_status", message: "完了できない状態です" } }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const isRequester = session.requesterId === userId;

  const alreadyCompleted = isRequester ? session.requesterCompletedAt : session.responderCompletedAt;
  if (alreadyCompleted) {
    return c.json({ error: { code: "already_completed", message: "既に完了済みです" } }, 400);
  }

  // どちらか一方が完了を記録した時点で1to1は完了したものとする（双方の押下を待たない）。
  // 表示上の整合性のため、完了を押した側だけでなく両者の completedAt をこの時刻で揃える。
  await db.update(schema.oneOnOneSessions)
    .set({ requesterCompletedAt: now, responderCompletedAt: now })
    .where(eq(schema.oneOnOneSessions.id, sessionId));

  await applyOneOnOneCompletion(db, session, now);
  return c.json({ data: { status: "completed", bothCompleted: true } });
});

// ---- PATCH /api/oneonone/:id/uncomplete ---- 完了を取り消す
oneOnOneRoutes.patch("/:id/uncomplete", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }

  const isRequester = session.requesterId === userId;
  const myCompletedAt = isRequester ? session.requesterCompletedAt : session.responderCompletedAt;

  if (!myCompletedAt) {
    return c.json({ error: { code: "not_completed", message: "まだ完了を記録していません" } }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const wasFullyCompleted = session.status === "completed";

  // どちらか一方の完了取り消しで、1to1全体を未完了に戻す（完了は元々どちらか一方の押下だけで
  // 成立しており、双方の completedAt を揃えて記録しているため、取り消し時も双方リセットする）
  await db.update(schema.oneOnOneSessions)
    .set({ requesterCompletedAt: null, responderCompletedAt: null, status: "accepted" })
    .where(eq(schema.oneOnOneSessions.id, sessionId));

  // 双方完了済み（completed）だった場合、両者のポイントを取り消す
  if (wasFullyCompleted) {
    // 実際にポイントを付与したメンバー分だけ取り消す（メンバー同士の1to1にしか付与しないため）
    const awarded = await db.select({ memberId: schema.pointTransactions.memberId, delta: schema.pointTransactions.delta })
      .from(schema.pointTransactions)
      .where(and(eq(schema.pointTransactions.reason, "one_on_one_completed"), eq(schema.pointTransactions.relatedId, sessionId)))
      .all();
    for (const a of awarded) {
      await db.insert(schema.pointTransactions).values({
        id: newId(),
        memberId: a.memberId,
        delta: -a.delta,
        reason: "one_on_one_cancelled",
        relatedId: sessionId,
        createdAt: now,
      });
    }
  }

  return c.json({ data: { status: "accepted", pointsReversed: wasFullyCompleted } });
});

// ---- PATCH /api/oneonone/:id/cancel ----
oneOnOneRoutes.patch("/:id/cancel", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }

  const isRequester = session.requesterId === userId;
  const canCancel = isRequester
    ? (session.status === "pending" || session.status === "accepted")
    : session.status === "accepted";

  if (!canCancel) {
    return c.json({ error: { code: "invalid_status", message: "キャンセルできない状態です" } }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await db.update(schema.oneOnOneSessions)
    .set({ status: "cancelled", respondedAt: now })
    .where(eq(schema.oneOnOneSessions.id, sessionId));

  // 連携している確定済み予約があれば同期してキャンセルする
  await cancelLinkedBookingIfAny(db, c.env, sessionId, userId);

  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  return c.json({ data: { status: "cancelled" } });
});

// ---- DELETE /api/oneonone/:id ----
oneOnOneRoutes.delete("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const userId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  const sessionId = c.req.param("id");
  if (!userId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const session = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId))
    .get();

  if (!session) return c.json({ error: { code: "not_found", message: "セッションが見つかりません" } }, 404);
  if (session.requesterId !== userId && session.responderId !== userId) {
    return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);
  }

  const deletable = ["completed", "rejected", "cancelled"];
  if (!deletable.includes(session.status)) {
    return c.json({ error: { code: "invalid_status", message: "削除できない状態です（進行中の1to1はキャンセルしてから削除してください）" } }, 400);
  }

  // 念のため、連携している確定済み予約が残っていれば同期してキャンセルする
  await cancelLinkedBookingIfAny(db, c.env, sessionId, userId);

  await db.delete(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.id, sessionId));

  queueOneOnOneCalendarSync(c.executionCtx, db, c.env, sessionId);
  return c.json({ data: { deleted: true } });
});

// ---- ユーティリティ ----

// 1to1完了時の副作用（ポイント付与・Connection更新・協働リンク更新・ボーナス・バッジ判定）
// 手動完了（双方ボタン押下）・自動完了（1週間放置スイープ）の両方から同じ内容で呼び出す
async function applyOneOnOneCompletion(
  db: ReturnType<typeof createDb>,
  session: { id: string; requesterId: string; responderId: string },
  now: number,
  opts?: { auto?: boolean }
) {
  const sessionId = session.id;

  await db.update(schema.oneOnOneSessions)
    .set({
      status: "completed",
      completedAt: now,
      ...(opts?.auto ? { autoTransitionReason: "date_passed" } : {}),
    })
    .where(eq(schema.oneOnOneSessions.id, sessionId));

  // 双方の Connection を digital に更新
  for (const [from, to] of [
    [session.requesterId, session.responderId],
    [session.responderId, session.requesterId],
  ]) {
    await db.update(schema.connections)
      .set({ status: "digital", oneOnOneCompletedAt: now })
      .where(and(eq(schema.connections.fromMemberId, from), eq(schema.connections.toMemberId, to)));
  }

  // 協働リンクを更新（失敗しても1to1完了フロー自体は絶対に壊さない）
  try {
    await touchCollaborationLink(db, session.requesterId, session.responderId, now);
  } catch (e) {
    console.error("[oneonone] 協働リンク更新失敗", e);
  }

  // ポイントは、承認済みのメンバー同士の1to1にだけ付与する（外部のゲスト・ビジターや、
  // 承認前・休会中・退会済みのアカウントとの1to1は、完了にはなってもポイントの対象外）
  const participants = await db
    .select({ id: schema.members.id, status: schema.members.status })
    .from(schema.members)
    .where(inArray(schema.members.id, [session.requesterId, session.responderId]))
    .all();
  const bothActiveMembers = participants.length === 2 && participants.every((m) => m.status === "active");
  if (!bothActiveMembers) {
    await checkAndAwardBadges(db, session.requesterId, schema);
    await checkAndAwardBadges(db, session.responderId, schema);
    return;
  }

  // 双方にポイント付与。結びついた1to1イベントの加算ポイントを使う（ポイントなしのイベントなら付与しない）。
  // イベントが結びついていない従来の1to1は、これまでどおりシーズン設定のポイント
  const seasonPts = await getActiveSeasonPoints(db);
  const sessionEvent = await db.select({ eventCampaignId: schema.oneOnOneSessions.eventCampaignId })
    .from(schema.oneOnOneSessions).where(eq(schema.oneOnOneSessions.id, sessionId)).get();
  const eventPoints = await oneOnOneEventPoints(db, sessionEvent?.eventCampaignId);
  const basePoints = eventPoints ?? seasonPts.oneOnOne;
  if (basePoints > 0) {
    for (const memberId of [session.requesterId, session.responderId]) {
      await db.insert(schema.pointTransactions).values({
        id: newId(),
        memberId,
        delta: basePoints,
        reason: "one_on_one_completed",
        relatedId: sessionId,
        createdAt: now,
      });
    }
  }

  // welcome_quest ボーナス（event_type_def_id 統一方式）
  try {
    const nowTs = now;
    const welcomeEvents = await db
      .select({
        id: schema.eventCampaigns.id,
        relatedMemberId: schema.eventCampaigns.relatedMemberId,
      })
      .from(schema.eventCampaigns)
      .innerJoin(
        schema.eventTypeDefinitions,
        eq(schema.eventCampaigns.eventTypeDefId, schema.eventTypeDefinitions.id)
      )
      .where(
        and(
          eq(schema.eventTypeDefinitions.triggerType, "one_on_one"),
          eq(schema.eventTypeDefinitions.rewardTarget, "partner_of_related"),
          eq(schema.eventCampaigns.status, "active"),
          sql`(${schema.eventCampaigns.endsAt} IS NULL OR ${schema.eventCampaigns.endsAt} >= ${nowTs})`
        )
      )
      .all();

    for (const ev of welcomeEvents) {
      const targetId = ev.relatedMemberId;
      if (!targetId) continue;
      // targetId が requesterId か responderId なら、相手にボーナス付与
      for (const [giver, receiver] of [
        [session.requesterId, session.responderId],
        [session.responderId, session.requesterId],
      ]) {
        if (receiver === targetId) {
          await db.insert(schema.pointTransactions).values({
            id: newId(),
            memberId: giver,
            delta: seasonPts.welcomeQuestBonus,
            reason: "welcome_quest_bonus",
            relatedId: ev.id,
            createdAt: now,
          });
        }
      }
    }
  } catch { /* ボーナスエラーは握り潰す */ }

  // チーム内1on1ボーナス: 同一チームなら双方に +50% の差分を付与（1to1自体にポイントがつかないイベントでは付与しない）
  try {
    const requesterTeam = await db
      .select({ teamId: schema.teamMembers.teamId })
      .from(schema.teamMembers)
      .where(eq(schema.teamMembers.memberId, session.requesterId))
      .get();

    if (basePoints > 0 && requesterTeam) {
      const responderTeam = await db
        .select({ teamId: schema.teamMembers.teamId })
        .from(schema.teamMembers)
        .where(
          and(
            eq(schema.teamMembers.memberId, session.responderId),
            eq(schema.teamMembers.teamId, requesterTeam.teamId)
          )
        )
        .get();

      if (responderTeam) {
        // 同じチーム → ベースポイント1ptの50%=0.5pt → floor = 0 だと意味がないので最低1
        const bonus = Math.max(1, Math.floor(1 * 0.5));
        for (const memberId of [session.requesterId, session.responderId]) {
          await db.insert(schema.pointTransactions).values({
            id: newId(),
            memberId,
            delta: bonus,
            reason: "1on1_team_bonus",
            relatedId: sessionId,
            createdAt: now,
          });
        }
      }
    }
  } catch { /* チームボーナスエラーは握り潰す */ }

  // バッジ判定（双方）
  await checkAndAwardBadges(db, session.requesterId, schema);
  await checkAndAwardBadges(db, session.responderId, schema);
}

const COMPLETED_GRACE_SECONDS = 7 * 24 * 60 * 60;

// 放置された1to1を自動的に遷移させる（候補日提示で誰も選ばないまま候補日が全て過ぎた→自動削除、
// 承諾済み+実施日から1週間→自動完了）。承認という操作自体は廃止したため、日時未定のまま
// 一定期間で自動キャンセルする、という仕組みはもう存在しない（申込者・相手はいつでも
// 自分の意思でキャンセル・辞退できる）。
// Cron等の定期実行基盤がないため、他の遅延更新（events.ts の /active）と同様、
// 一覧取得のたびに軽量なスイープを行う方式を採用する
async function sweepStaleOneOnOneSessions(db: ReturnType<typeof createDb>) {
  const now = Math.floor(Date.now() / 1000);

  // 1) 候補日提示方式で、まだ誰も候補を選んでおらず、提示した候補日がすべて過ぎてしまった
  //    申込み → 自動キャンセル（実施しようがなくなったものを一覧から消す。日時未定のまま
  //    経過日数だけで機械的にキャンセルする、ということはしない）
  const unselectedCandidateSessions = await db
    .select({ id: schema.oneOnOneSessions.id })
    .from(schema.oneOnOneSessions)
    .where(
      and(
        eq(schema.oneOnOneSessions.status, "pending"),
        eq(schema.oneOnOneSessions.arrangementMethod, "candidates"),
        isNull(schema.oneOnOneSessions.selectedCandidateSlotId)
      )
    )
    .all();
  if (unselectedCandidateSessions.length > 0) {
    const candidateSessionIds = unselectedCandidateSessions.map((s) => s.id);
    const lastSlotBySession = await db
      .select({
        sessionId: schema.oneOnOneCandidateSlots.oneOnOneSessionId,
        lastStartsAt: sql<number>`MAX(${schema.oneOnOneCandidateSlots.startsAt})`,
      })
      .from(schema.oneOnOneCandidateSlots)
      .where(inArray(schema.oneOnOneCandidateSlots.oneOnOneSessionId, candidateSessionIds))
      .groupBy(schema.oneOnOneCandidateSlots.oneOnOneSessionId)
      .all();
    const expiredSessionIds = lastSlotBySession
      .filter((r) => r.lastStartsAt < now)
      .map((r) => r.sessionId);
    if (expiredSessionIds.length > 0) {
      await db.update(schema.oneOnOneSessions)
        .set({ status: "cancelled", respondedAt: now, autoTransitionReason: "candidates_expired" })
        .where(inArray(schema.oneOnOneSessions.id, expiredSessionIds));
    }
  }

  // 2) 承諾済みで実施日から1週間経過 → 自動完了（双方の完了フラグも立てた上で通常完了と同じ副作用を適用）
  const acceptedSessions = await db
    .select()
    .from(schema.oneOnOneSessions)
    .where(eq(schema.oneOnOneSessions.status, "accepted"))
    .all();
  if (acceptedSessions.length === 0) return;

  const sessionIds = acceptedSessions.map((s) => s.id);
  const linkedBookings = await db
    .select({
      oneOnOneSessionId: schema.bookings.oneOnOneSessionId,
      startAtUtc: schema.bookings.startAtUtc,
    })
    .from(schema.bookings)
    .where(
      and(
        inArray(schema.bookings.oneOnOneSessionId, sessionIds),
        eq(schema.bookings.status, "confirmed")
      )
    )
    .all();
  const bookingDateBySessionId = new Map(
    linkedBookings
      .filter((b) => b.oneOnOneSessionId)
      .map((b) => [b.oneOnOneSessionId as string, b.startAtUtc])
  );

  for (const s of acceptedSessions) {
    const bookingDate = bookingDateBySessionId.get(s.id);
    const effectiveDateSec = s.scheduledFor ?? (bookingDate ? Math.floor(new Date(bookingDate).getTime() / 1000) : null);
    if (effectiveDateSec === null) continue; // 実施日が不明なものは安全側に倒して対象外とする
    if (effectiveDateSec >= now - COMPLETED_GRACE_SECONDS) continue; // まだ猶予期間内

    await db.update(schema.oneOnOneSessions)
      .set({
        requesterCompletedAt: s.requesterCompletedAt ?? now,
        responderCompletedAt: s.responderCompletedAt ?? now,
      })
      .where(eq(schema.oneOnOneSessions.id, s.id));

    await applyOneOnOneCompletion(db, s, now, { auto: true });
  }
}

// 1to1申込に紐づく確定済み予約があればキャンセルする（1to1側の変更をbookings側に同期させる）
async function cancelLinkedBookingIfAny(
  db: ReturnType<typeof createDb>,
  env: Env,
  sessionId: string,
  actorId: string
) {
  const booking = await db
    .select()
    .from(schema.bookings)
    .where(and(eq(schema.bookings.oneOnOneSessionId, sessionId), eq(schema.bookings.status, "confirmed")))
    .get();
  if (booking) {
    await cancelConfirmedBooking(db, env, booking, {
      reason: "1to1申込がキャンセルされたため",
      actorKind: "member",
      actorId,
    });
  }
}

async function ensureConnection(
  db: ReturnType<typeof createDb>,
  fromId: string,
  toId: string,
  now: number
) {
  const existing = await db
    .select({ id: schema.connections.id })
    .from(schema.connections)
    .where(and(eq(schema.connections.fromMemberId, fromId), eq(schema.connections.toMemberId, toId)))
    .get();

  if (!existing) {
    await db.insert(schema.connections).values({
      id: newId(),
      fromMemberId: fromId,
      toMemberId: toId,
      status: "none",
    });
  }
}

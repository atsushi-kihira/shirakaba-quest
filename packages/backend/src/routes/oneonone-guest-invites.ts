// =============================================================
// 外部ゲスト（未登録者）を名前・メールで指定して1to1を招待するルート（認証必須）
// POST   /api/oneonone/guest-invites     → 招待作成
// GET    /api/oneonone/guest-invites     → 自分が発行した招待の一覧（招待URLを後から確認するため）
// PATCH  /api/oneonone/guest-invites/:id/relationships → 招待の「関係性」を直す
// PATCH  /api/oneonone/guest-invites/:id/contact → 招待を外部人脈と結びつける（外す）
// DELETE /api/oneonone/guest-invites     → 未確定（pending）の招待をまとめて削除
// DELETE /api/oneonone/guest-invites/:id → 招待を1件削除
// =============================================================
import { Hono } from "hono";
import { eq, and, desc, inArray } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { candidateEndSeconds } from "../services/candidate-length.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId, generateUrlSafeToken } from "../services/auth.ts";
import { MailService } from "../services/mailer.ts";
import { getFrontendUrl } from "../services/frontendUrl.ts";
import { getSchedulerLinkValidityHours } from "../services/schedulerShareToken.ts";
import { isGoogleCalendarConnected, getAvailableConferenceTypes } from "../services/conferenceService.ts";
import { createBookingForConfirmedSlot } from "../services/bookingCreation.ts";
import { listOneOnOneEvents, resolveOneOnOneEvent } from "../services/oneonone-event.ts";
import { resolveEffectiveMemberId, isMemberApproved } from "../services/resolve-member.ts";
import { saveMemo } from "../services/oneonone-memos.ts";
import { findOwnContact, loadContactLinker } from "../services/guest-contacts.ts";
import { cleanRelationships, decodeRelationships, encodeRelationships } from "@shared/relationships";
import type { Env, Variables } from "../types.ts";

export const oneOnOneGuestInviteRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
oneOnOneGuestInviteRoutes.use("*", authMiddleware);

const MIN_ONEONONE_CANDIDATES = 2;
const MAX_ONEONONE_CANDIDATES = 20;

type CandidateSlotInput = { startAtUtc: string; endAtUtc: string };

export function validateCandidateSlots(candidateSlots: CandidateSlotInput[] | undefined, durationMinutes?: number): { error: string } | { slots: { startsAt: number; endsAt: number }[] } {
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

// ---- POST /api/oneonone/guest-invites ----
oneOnOneGuestInviteRoutes.post("/", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため1to1を招待できません" } }, 403);
  }
  if (!(await isMemberApproved(db, hostMemberId))) {
    return c.json({ error: { code: "not_approved", message: "承認されるまでは外部ゲストへの1to1招待はご利用いただけません" } }, 403);
  }

  const body = await c.req.json<{
    /** 1to1メモ（書いた本人だけに見える） */
    memo?: string;
    guestName?: string;
    guestEmail?: string;
    arrangementMethod: "public_url" | "candidates";
    candidateSlots?: CandidateSlotInput[];
    title?: string;
    durationMinutes?: number;
    note?: string;
    notifyByEmail?: boolean;
    /** 結びつける1to1イベント（ビジターとの1to1向け） */
    eventCampaignId?: string;
    /** 登録済みの外部人脈から選んだ場合の、その人脈のID（同じ方との1to1を、同じ人脈の更新として扱う） */
    contactId?: string;
    /** その方との関係性 */
    relationships?: string[];
  }>();

  if (body.arrangementMethod !== "public_url" && body.arrangementMethod !== "candidates") {
    return c.json({ error: { code: "bad_request", message: "日程の決め方の指定が正しくありません" } }, 400);
  }

  // メールで案内する場合は、宛先を特定するために名前・メールアドレスを必須にする。
  // 公開予約URL方式は、招待ごとに固定の専用URLを発行する（ローテーションしない）ため、
  // 誰宛のURLかを予約ページ側で示せるよう、メール案内の有無に関わらず名前は必須にする
  // （候補日提示方式は案内しない場合、相手自身がリンクを開いた際に名前を入力してもらう）。
  const notifyByEmail = body.notifyByEmail === true;
  // 登録済みの外部人脈から選んだ場合は、名前・メールアドレスの入力が空でも、その人脈の内容を使う
  const contact = body.contactId ? await findOwnContact(db, hostMemberId, body.contactId) : null;
  if (body.contactId && !contact) {
    return c.json({ error: { code: "bad_request", message: "選んだ外部人脈が見つかりません。選び直してください" } }, 400);
  }
  const inputName = body.guestName?.trim() || contact?.name || "";
  const inputEmail = body.guestEmail?.trim() || (notifyByEmail ? contact?.email ?? "" : "");
  const nameRequired = notifyByEmail || body.arrangementMethod === "public_url";
  if (nameRequired && !inputName) {
    return c.json({ error: { code: "bad_request", message: "招待する相手の名前を入力してください" } }, 400);
  }
  if (notifyByEmail && !inputEmail) {
    return c.json({ error: { code: "bad_request", message: "メールで案内する場合は、相手のメールアドレスを入力してください" } }, 400);
  }
  if (inputEmail) {
    // メール案内しない場合でも、メールアドレスを入力したなら形式だけは検証する
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(inputEmail)) {
      return c.json({ error: { code: "bad_request", message: "メールアドレスの形式が正しくありません" } }, 400);
    }
  }
  if (body.arrangementMethod === "public_url" && !(await isGoogleCalendarConnected(db, hostMemberId))) {
    return c.json({
      error: { code: "not_connected", message: "公開予約URLを使うにはGoogleカレンダーとの連携が必要です。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。" },
    }, 400);
  }
  // GoogleかZoomのどちらも連携していないと、招待された相手が会議ツールを選べない
  if ((await getAvailableConferenceTypes(db, hostMemberId)).length === 0) {
    return c.json({ error: { code: "integration_required", message: "1to1を設定するには、GoogleかZoomのどちらかとの連携が必要です。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。" } }, 400);
  }
  let candidateSlotsToInsert: { startsAt: number; endsAt: number }[] = [];
  if (body.arrangementMethod === "candidates") {
    const validated = validateCandidateSlots(body.candidateSlots, body.durationMinutes);
    if ("error" in validated) return c.json({ error: { code: "bad_request", message: validated.error } }, 400);
    candidateSlotsToInsert = validated.slots;
  }

  let customDurationMinutes: number | null = null;
  if (body.durationMinutes !== undefined) {
    if (!Number.isFinite(body.durationMinutes) || body.durationMinutes < 5 || body.durationMinutes > 720) {
      return c.json({ error: { code: "bad_request", message: "所要時間の指定が正しくありません" } }, 400);
    }
    customDurationMinutes = Math.round(body.durationMinutes);
  }

  // 結びつける1to1イベント（ビジターとの1to1向け）。未指定なら先頭のイベント（なければなし）
  let eventCampaignId: string | null = null;
  if (body.eventCampaignId) {
    eventCampaignId = await resolveOneOnOneEvent(db, body.eventCampaignId, "visitor");
    if (!eventCampaignId) {
      return c.json({ error: { code: "bad_request", message: "選んだイベントは、現在は使えません（終了または削除されています）。選び直してください" } }, 400);
    }
  } else {
    eventCampaignId = (await listOneOnOneEvents(db, "visitor"))[0]?.id ?? null;
  }

  const now = Math.floor(Date.now() / 1000);
  const id = newId();
  const token = generateUrlSafeToken();
  const validityHours = await getSchedulerLinkValidityHours(db);
  const expiresAt = now + validityHours * 3600;

  const guestName = inputName;
  const guestEmail = inputEmail;

  await db.insert(schema.oneOnOneGuestInvites).values({
    id,
    hostMemberId,
    guestName,
    guestEmail,
    token,
    arrangementMethod: body.arrangementMethod,
    status: "pending",
    expiresAt,
    customTitle: body.title?.trim() || null,
    customDurationMinutes,
    customNote: body.note?.trim() || null,
    eventCampaignId,
    contactId: contact?.id ?? null,
    relationships: encodeRelationships(body.relationships),
    createdAt: now,
  });

  if (candidateSlotsToInsert.length > 0) {
    await db.insert(schema.oneOnOneGuestInviteCandidateSlots).values(
      candidateSlotsToInsert.map((slot, i) => ({
        id: newId(),
        inviteId: id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        sortOrder: i,
        createdAt: now,
      }))
    );
  }

  // 公開予約URL方式は、招待の固定トークンをそのまま予約ページのURLとして使う
  // （汎用のマイページ公開URLとは異なる、この招待専用の固定URL。コピーしても切り替わらない）。
  const frontendUrl = getFrontendUrl(c.env);
  const inviteUrl = body.arrangementMethod === "public_url"
    ? `${frontendUrl}/book/${token}`
    : `${frontendUrl}/oneonone/guest/${token}`;

  if (notifyByEmail && guestEmail) {
    try {
      const host = await db.select({ name: schema.members.name }).from(schema.members).where(eq(schema.members.id, hostMemberId)).get();
      const design = await db.select().from(schema.cardDesigns).get();
      await new MailService(db, c.env).send("oneonone_guest_invite", guestEmail, {
        appTitle: design?.appTitle ?? "白樺クエスト",
        guestName: guestName || "ゲスト",
        hostName: host?.name ?? "メンバー",
        inviteUrl,
        noteBlock: body.note ? `💬 メッセージ：${body.note}\n\n` : "",
      });
    } catch (err) {
      console.error("[oneonone-guest-invites] 招待メール送信失敗", err);
    }
  }

  await saveMemo(db, hostMemberId, "invite", id, body.memo);

  return c.json({ data: { id, status: "pending", arrangementMethod: body.arrangementMethod, inviteUrl, expiresAt, guestName, emailSent: notifyByEmail && !!guestEmail } }, 201);
});

// ---- POST /api/oneonone/guest-invites/prearranged ----
// 「すでに日程調整済み」の外部ゲストとの1to1を、日時を指定して、その場で確定済みとして登録する
// （メンバー向けの POST /api/oneonone/prearranged に相当）。相手の回答（候補日の選択）は待たない。
//   ・メールで案内する場合は、確定のお知らせ（日時・会議URL・キャンセル用リンク）をゲストにメールする（名前・メールアドレスが必須）
//   ・案内しない場合は、メールアドレスは不要。メールは送らず、日時や会議URLをDM等で伝えてもらう
// 1to1イベントのポイントが、あとから付くように、確定済みの招待（status: selected）も記録する。
oneOnOneGuestInviteRoutes.post("/prearranged", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため1to1を登録できません" } }, 403);
  }
  if (!(await isMemberApproved(db, hostMemberId))) {
    return c.json({ error: { code: "not_approved", message: "承認されるまでは外部ゲストへの1to1はご利用いただけません" } }, 403);
  }

  const body = await c.req.json<{
    /** 1to1メモ（書いた本人だけに見える） */
    memo?: string;
    guestName?: string;
    guestEmail?: string;
    startAtUtc: string;
    endAtUtc: string;
    conferenceType: "zoom" | "google_meet" | "manual";
    conferenceUrl?: string;
    title?: string;
    note?: string;
    notifyByEmail?: boolean;
    eventCampaignId?: string;
    /** 登録済みの外部人脈から選んだ場合の、その人脈のID */
    contactId?: string;
    /** その方との関係性 */
    relationships?: string[];
  }>();

  const notifyByEmail = body.notifyByEmail === true;
  const contact = body.contactId ? await findOwnContact(db, hostMemberId, body.contactId) : null;
  if (body.contactId && !contact) {
    return c.json({ error: { code: "bad_request", message: "選んだ外部人脈が見つかりません。選び直してください" } }, 400);
  }
  const guestName = body.guestName?.trim() || contact?.name || "";
  const guestEmail = body.guestEmail?.trim() || (notifyByEmail ? contact?.email ?? "" : "");
  if (!guestName) {
    return c.json({ error: { code: "bad_request", message: "相手の名前を入力してください" } }, 400);
  }
  if (notifyByEmail && !guestEmail) {
    return c.json({ error: { code: "bad_request", message: "メールで案内する場合は、相手のメールアドレスを入力してください" } }, 400);
  }
  if (guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
    return c.json({ error: { code: "bad_request", message: "メールアドレスの形式が正しくありません" } }, 400);
  }
  const startMs = new Date(body.startAtUtc).getTime();
  const endMs = new Date(body.endAtUtc).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return c.json({ error: { code: "bad_request", message: "日時の指定が正しくありません" } }, 400);
  }
  if (startMs <= Date.now()) {
    return c.json({ error: { code: "past_datetime", message: "過去の日時は指定できません。これから実施する1to1の日時を入力してください。" } }, 400);
  }
  if (!["zoom", "google_meet", "manual"].includes(body.conferenceType)) {
    return c.json({ error: { code: "bad_request", message: "会議ツールの指定が正しくありません" } }, 400);
  }
  if (body.conferenceType !== "manual") {
    const available = await getAvailableConferenceTypes(db, hostMemberId);
    if (!available.includes(body.conferenceType)) {
      const label = body.conferenceType === "zoom" ? "Zoom" : "Google Meet";
      return c.json({
        error: { code: "not_connected", message: `${label}との連携が完了していません。先に「マイページ→カレンダー/会議ツール設定→外部サービス連携」で連携してください。` },
      }, 400);
    }
  }

  // 結びつける1to1イベント（ビジターとの1to1向け）。未指定なら先頭のイベント（なければなし）
  let eventCampaignId: string | null = null;
  if (body.eventCampaignId) {
    eventCampaignId = await resolveOneOnOneEvent(db, body.eventCampaignId, "visitor");
    if (!eventCampaignId) {
      return c.json({ error: { code: "bad_request", message: "選んだイベントは、現在は使えません（終了または削除されています）。選び直してください" } }, 400);
    }
  } else {
    eventCampaignId = (await listOneOnOneEvents(db, "visitor"))[0]?.id ?? null;
  }

  const host = await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
    .from(schema.members).where(eq(schema.members.id, hostMemberId)).get();
  if (!host) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため1to1を登録できません" } }, 403);

  const now = Math.floor(Date.now() / 1000);
  const inviteId = newId();
  const title = body.title?.trim() || "";
  const note = body.note?.trim() || "";

  const result = await createBookingForConfirmedSlot({
    db,
    env: c.env,
    hostMemberId,
    hostName: host.name,
    hostEmail: host.email,
    guestName,
    guestEmail,
    guestMessage: note || null,
    startAtUtc: new Date(startMs).toISOString(),
    endAtUtc: new Date(endMs).toISOString(),
    timezone: "Asia/Tokyo",
    requestedConferenceType: body.conferenceType,
    manualConferenceUrl: body.conferenceUrl,
    conferenceUrlNone: true,
    conferenceSummary: title || `${host.name}さんと${guestName}さんの1to1`,
    displayTitle: title || "1to1 ミーティング",
    guestInviteId: inviteId,
    relationships: cleanRelationships(body.relationships),
    source: "prearranged",
    notifyGuest: notifyByEmail,
    notifyHost: false,
    actor: "host",
  });

  // 確定済みの招待として記録する（1to1イベントとの結びつき用。招待URLは使わない）
  await db.insert(schema.oneOnOneGuestInvites).values({
    id: inviteId,
    hostMemberId,
    guestName,
    guestEmail,
    token: generateUrlSafeToken(),
    arrangementMethod: "candidates",
    status: "selected",
    expiresAt: now,
    customTitle: title || null,
    customDurationMinutes: Math.round((endMs - startMs) / 60_000),
    customNote: note || null,
    resultingBookingId: result.bookingId,
    eventCampaignId,
    contactId: contact?.id ?? null,
    relationships: encodeRelationships(body.relationships),
    createdAt: now,
  });
  await saveMemo(db, hostMemberId, "booking", result.bookingId, body.memo);

  return c.json({
    data: {
      bookingId: result.bookingId,
      startAtUtc: new Date(startMs).toISOString(),
      endAtUtc: new Date(endMs).toISOString(),
      conferenceType: result.conferenceType,
      conferenceUrl: result.conferenceUrl,
      emailSent: notifyByEmail && !!guestEmail,
      guestName,
    },
  }, 201);
});

// ---- GET /api/oneonone/guest-invites ----
// 自分が発行した招待の一覧を返す。招待作成直後の画面を閉じてしまっても、
// あとから招待URLを確認してDM等で改めて送れるようにするため。
oneOnOneGuestInviteRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため利用できません" } }, 403);
  }

  const invites = await db
    .select()
    .from(schema.oneOnOneGuestInvites)
    .where(eq(schema.oneOnOneGuestInvites.hostMemberId, hostMemberId))
    .orderBy(desc(schema.oneOnOneGuestInvites.createdAt))
    .limit(30)
    .all();

  const now = Math.floor(Date.now() / 1000);
  const frontendUrl = getFrontendUrl(c.env);
  const linkOf = await loadContactLinker(db, hostMemberId);

  const data = invites.map((invite) => {
    const effectiveStatus = invite.status === "pending" && invite.expiresAt <= now ? "expired" : invite.status;

    const inviteUrl = effectiveStatus === "pending"
      ? (invite.arrangementMethod === "public_url"
          ? `${frontendUrl}/book/${invite.token}`
          : `${frontendUrl}/oneonone/guest/${invite.token}`)
      : null;

    return {
      id: invite.id,
      guestName: invite.guestName,
      guestEmail: invite.guestEmail,
      arrangementMethod: invite.arrangementMethod,
      status: effectiveStatus,
      customTitle: invite.customTitle,
      customNote: invite.customNote,
      relationships: decodeRelationships(invite.relationships),
      ...linkOf({ contactId: invite.contactId, guestEmail: invite.guestEmail }),
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      inviteUrl,
    };
  });

  return c.json({ data });
});

// ---- PATCH /api/oneonone/guest-invites/:id/relationships ----
// 招待の「関係性」を直す（あとから入力・修正できるようにする）。自分の招待だけ
oneOnOneGuestInviteRoutes.patch("/:id/relationships", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため利用できません" } }, 403);
  }
  const body = await c.req.json<{ relationships?: string[] }>().catch(() => ({ relationships: undefined }));
  if (!Array.isArray(body.relationships)) {
    return c.json({ error: { code: "bad_request", message: "関係性の指定が正しくありません" } }, 400);
  }
  const invite = await db.select({ id: schema.oneOnOneGuestInvites.id }).from(schema.oneOnOneGuestInvites)
    .where(and(eq(schema.oneOnOneGuestInvites.id, c.req.param("id")), eq(schema.oneOnOneGuestInvites.hostMemberId, hostMemberId))).get();
  if (!invite) return c.json({ error: { code: "not_found", message: "招待が見つかりません" } }, 404);
  await db.update(schema.oneOnOneGuestInvites).set({ relationships: encodeRelationships(body.relationships) })
    .where(eq(schema.oneOnOneGuestInvites.id, invite.id));
  return c.json({ data: { id: invite.id, relationships: cleanRelationships(body.relationships) } });
});

// ---- PATCH /api/oneonone/guest-invites/:id/contact ----
// 招待と外部人脈を結びつける（contactId: null で外す）。招待も人脈も、自分のものだけ
oneOnOneGuestInviteRoutes.patch("/:id/contact", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため利用できません" } }, 403);
  }
  const body = await c.req.json<{ contactId?: string | null }>().catch(() => ({ contactId: undefined }));
  if (body.contactId !== null && typeof body.contactId !== "string") {
    return c.json({ error: { code: "bad_request", message: "人脈の指定が正しくありません" } }, 400);
  }
  const invite = await db.select({ id: schema.oneOnOneGuestInvites.id })
    .from(schema.oneOnOneGuestInvites)
    .where(and(eq(schema.oneOnOneGuestInvites.id, c.req.param("id")), eq(schema.oneOnOneGuestInvites.hostMemberId, hostMemberId))).get();
  if (!invite) return c.json({ error: { code: "not_found", message: "招待が見つかりません" } }, 404);
  const contact = body.contactId ? await findOwnContact(db, hostMemberId, body.contactId) : null;
  if (body.contactId && !contact) return c.json({ error: { code: "not_found", message: "選んだ外部人脈が見つかりません" } }, 404);
  // 人脈の関係性は、一覧を返すときに合わせて返す（ここでは写さない）
  await db.update(schema.oneOnOneGuestInvites).set({ contactId: contact?.id ?? null })
    .where(eq(schema.oneOnOneGuestInvites.id, invite.id));
  return c.json({ data: { id: invite.id, contactId: contact?.id ?? null } });
});

// ---- DELETE /api/oneonone/guest-invites ----
// 自分が発行した「未確定（pending）」の招待をまとめて削除する（一覧の「すべて削除」用）。
// 相手が既に候補を選んで確定した招待（selected）は履歴として残すため対象外。
// body.notify=true の場合、メールアドレスが分かっている招待については、
// 削除前にキャンセルの通知メールを送る。
oneOnOneGuestInviteRoutes.delete("/", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため利用できません" } }, 403);
  }
  const body = await c.req.json<{ notify?: boolean }>().catch(() => ({ notify: false }));

  const targets = await db
    .select({ id: schema.oneOnOneGuestInvites.id, guestName: schema.oneOnOneGuestInvites.guestName, guestEmail: schema.oneOnOneGuestInvites.guestEmail })
    .from(schema.oneOnOneGuestInvites)
    .where(and(eq(schema.oneOnOneGuestInvites.hostMemberId, hostMemberId), eq(schema.oneOnOneGuestInvites.status, "pending")))
    .all();
  if (targets.length === 0) return c.json({ data: { deletedCount: 0 } });

  if (body.notify) {
    await notifyGuestInvitesCancelled(db, c.env, hostMemberId, targets);
  }

  await db.delete(schema.oneOnOneGuestInviteCandidateSlots)
    .where(inArray(schema.oneOnOneGuestInviteCandidateSlots.inviteId, targets.map((t) => t.id)));
  await db.delete(schema.oneOnOneGuestInvites)
    .where(inArray(schema.oneOnOneGuestInvites.id, targets.map((t) => t.id)));

  return c.json({ data: { deletedCount: targets.length } });
});

// ---- DELETE /api/oneonone/guest-invites/:id ----
// 自分が発行した招待を1件削除する。相手が既に確定した予約自体（bookings）は削除しない
// （招待の管理レコードだけを消す。予約のキャンセルは既存の予約キャンセル機能を使う）。
// body.notify=true かつメールアドレスが分かっている場合、削除前にキャンセルの通知メールを送る。
oneOnOneGuestInviteRoutes.delete("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const hostMemberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostMemberId) {
    return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないため利用できません" } }, 403);
  }
  const id = c.req.param("id");
  const body = await c.req.json<{ notify?: boolean }>().catch(() => ({ notify: false }));

  const invite = await db
    .select({ id: schema.oneOnOneGuestInvites.id, hostMemberId: schema.oneOnOneGuestInvites.hostMemberId, guestName: schema.oneOnOneGuestInvites.guestName, guestEmail: schema.oneOnOneGuestInvites.guestEmail })
    .from(schema.oneOnOneGuestInvites)
    .where(eq(schema.oneOnOneGuestInvites.id, id))
    .get();
  if (!invite) return c.json({ error: { code: "not_found", message: "招待が見つかりません" } }, 404);
  if (invite.hostMemberId !== hostMemberId) return c.json({ error: { code: "forbidden", message: "権限がありません" } }, 403);

  if (body.notify) {
    await notifyGuestInvitesCancelled(db, c.env, hostMemberId, [invite]);
  }

  await db.delete(schema.oneOnOneGuestInviteCandidateSlots).where(eq(schema.oneOnOneGuestInviteCandidateSlots.inviteId, id));
  await db.delete(schema.oneOnOneGuestInvites).where(eq(schema.oneOnOneGuestInvites.id, id));

  return c.json({ data: { id, deleted: true } });
});

// メールアドレスが分かっている招待について、キャンセルの通知メールをまとめて送る
async function notifyGuestInvitesCancelled(
  db: ReturnType<typeof createDb>,
  env: Env,
  hostMemberId: string,
  invites: { guestName: string; guestEmail: string }[]
): Promise<void> {
  const targets = invites.filter((i) => i.guestEmail);
  if (targets.length === 0) return;

  const [host, design] = await Promise.all([
    db.select({ name: schema.members.name }).from(schema.members).where(eq(schema.members.id, hostMemberId)).get(),
    db.select().from(schema.cardDesigns).get(),
  ]);
  const mailer = new MailService(db, env);
  await Promise.all(targets.map((invite) =>
    mailer.send("oneonone_guest_invite_cancelled", invite.guestEmail, {
      appTitle: design?.appTitle ?? "白樺クエスト",
      guestName: invite.guestName || "ゲスト",
      hostName: host?.name ?? "メンバー",
    }).catch((err) => console.error("[oneonone-guest-invites] キャンセル通知メール送信失敗", err))
  ));
}

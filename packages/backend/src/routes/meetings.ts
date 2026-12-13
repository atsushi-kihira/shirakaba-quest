// =============================================================
// ミーティング（日程調整）ルート（認証必要）
// POST   /api/meetings                      — 作成
// POST   /api/meetings/suggest-slots        — AIによる日程候補の抽出（作成前・複数人ミーティング専用）
// GET    /api/meetings                      — 自分が関係する会の一覧
// GET    /api/meetings/upcoming             — 確定済み近日ミーティング（ホーム用）
// GET    /api/meetings/hosting-open-summary — 自分が主催する未確定ミーティング一覧（ホーム用）
// GET    /api/meetings/notifications        — 未読通知一覧
// POST   /api/meetings/notifications/read-all — 全通知既読
// GET    /api/meetings/notifications/history — 既読通知履歴
// GET    /api/meetings/:id                  — 詳細（グリッドデータ含む）
// POST   /api/meetings/:id/respond          — 自分の回答を投稿・更新
// POST   /api/meetings/:id/candidates       — 候補日を追加／都合が悪い旨を主催者へ連絡
// PATCH  /api/meetings/:id/candidates/:candidateId — 候補日の日時を編集
// DELETE /api/meetings/:id/candidates/:candidateId — 候補日を削除
// PATCH  /api/meetings/:id/confirm          — 日程確定（主催者のみ）＋メール通知
// PATCH  /api/meetings/:id/description      — 詳細情報更新（主催者のみ）＋メール通知
// POST   /api/meetings/:id/decline          — このミーティングを辞退する
// DELETE /api/meetings/:id/decline          — 辞退を取り消す（やっぱり参加する）
// POST   /api/meetings/:id/remind           — 未回答者へリマインダーを送る（主催者のみ）
// POST   /api/meetings/:id/read-notifications — このミーティングの通知を既読にする
// DELETE /api/meetings/:id                  — キャンセル（主催者のみ）
// POST   /api/meetings/:id/external         — 外部招待URLを生成
// POST   /api/meetings/:id/invite-member    — メンバーを追加招待（ステータス不問）
// DELETE /api/meetings/:id/invitees/:memberId    — メンバー招待を削除
// DELETE /api/meetings/:id/external/:externalId  — 外部ゲスト招待を削除
// =============================================================
import { listSupportTeamsForPicker, loadSupportTeamsMemberIds } from "../services/support-teams.ts";
import { Hono } from "hono";
import { eq, inArray, and, or, sql, isNull, isNotNull, desc } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { attendancePointsFor, listPlainMeetingTypes, resolveEventCampaign } from "../services/meeting-event.ts";
import { candidateEndSeconds } from "../services/candidate-length.ts";
import { queueMeetingCalendarSync, queueMemberCalendarSync, queueSelfCalendarSync } from "../services/memberCalendarSync.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId, generateRawToken } from "../services/auth.ts";
import {
  deleteExternalComments, deleteMemberComments, deleteResponseCommentsForTargets,
  loadResponseComments, normalizeComment, saveResponseComment,
} from "../services/response-comments.ts";
import { resolveEffectiveMemberId, isMemberApproved } from "../services/resolve-member.ts";
import { MailService } from "../services/mailer.ts";
import {
  getAvailableConferenceTypes,
  getValidGoogleAccessToken,
  getValidZoomAccessToken,
  createZoomMeeting,
  autoCreateConferenceForOccurrence,
  cancelAutoConference,
  blockHostCalendarForDate,
  deleteHostCalendarEvent,
  createSharedSeriesConference,
  pickConferenceUrl,
  calendarDescription,
  refreshHostMeetingCalendarEvents,
} from "../services/conferenceService.ts";
import { formatScheduleBlock } from "../services/schedule-text.ts";
import { insertCalendarEvent } from "../services/googleClient.ts";
import { getFrontendUrl } from "../services/frontendUrl.ts";
import { runScheduleChange, type ScheduleChangeInput } from "../services/meeting-schedule-change.ts";
import { parseMeetingOptions, withFeeLine, feeLine, type MeetingOptionsInput } from "../services/meeting-options.ts";
import { consumeReservation } from "../services/invite-reservations.ts";
import { deleteOwnerAttachments, listAttachments, pruneInlineAttachments, syncOwnerAttachments } from "../services/meeting-attachments.ts";
import { parseStoredDoc, resolveDescriptionInput } from "../services/rich-doc.ts";
import { loadTypeStyles, typeStyleOf, typeStyleOfType } from "../services/meeting-event.ts";
import { parseCustomFields, parseStoredCustomFields, withCustomFieldLines } from "../services/custom-fields.ts";
import { resolveGuests, type GuestInput } from "../services/meeting-guests.ts";
import { loadGroupForCreate, mergeGuestInputs } from "../services/meeting-groups.ts";
import { searchCommonFreeSlots } from "../services/meetingSlotSearch.ts";
import { utcMsToLocalDateStr } from "../services/slotCalculator.ts";
import type { Env, Variables } from "../types.ts";

type Availability = "yes" | "maybe" | "no";

type DateCandidateRow = typeof schema.meetingDateCandidates.$inferSelect;

/**
 * 一覧・ホームに出す「代表の確定日」を決める。複数の日程を確定したミーティング（セミナー等の複数回開催）では、
 * まだ終わっていない最も近い確定日を使い、すべて終わっていれば最後の確定日を使う。
 * （meetings.confirmed_candidate_id は確定した日のうち最も早い日を指すため、そのまま使うと、
 *  1回目が終わった時点で、後の回が残っていても「実施済み」として扱われてしまう）
 * 確定日のフラグ（is_confirmed）が付いていない旧形式のミーティングは、confirmed_candidate_id の日を使う。
 */
async function loadRepresentativeConfirmedDates(
  db: ReturnType<typeof createDb>,
  meetingList: { id: string; confirmedCandidateId: string | null }[],
  nowSec: number
): Promise<Map<string, DateCandidateRow>> {
  const result = new Map<string, DateCandidateRow>();
  if (meetingList.length === 0) return result;
  const ids = meetingList.map((m) => m.id);
  const flagged = await db.select().from(schema.meetingDateCandidates)
    .where(and(inArray(schema.meetingDateCandidates.meetingId, ids), eq(schema.meetingDateCandidates.isConfirmed, 1)))
    .orderBy(schema.meetingDateCandidates.startsAt).all();
  const byMeeting = new Map<string, DateCandidateRow[]>();
  for (const cd of flagged) {
    const list = byMeeting.get(cd.meetingId) ?? [];
    list.push(cd);
    byMeeting.set(cd.meetingId, list);
  }
  for (const [meetingId, list] of byMeeting) {
    result.set(meetingId, list.find((cd) => (cd.endsAt ?? cd.startsAt + 3600) >= nowSec) ?? list[list.length - 1]);
  }
  // 旧形式（確定日のフラグなし）は confirmed_candidate_id の日を使う
  const legacyIds = meetingList.filter((m) => !result.has(m.id) && m.confirmedCandidateId).map((m) => m.confirmedCandidateId as string);
  if (legacyIds.length > 0) {
    const legacy = await db.select().from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, legacyIds)).all();
    const legacyById = new Map(legacy.map((cd) => [cd.id, cd]));
    for (const m of meetingList) {
      if (result.has(m.id) || !m.confirmedCandidateId) continue;
      const cd = legacyById.get(m.confirmedCandidateId);
      if (cd) result.set(m.id, cd);
    }
  }
  return result;
}


/** 各回のタイトルに「第N回」の連番をつけていない定例会のID（画面で「第N回」を出さないために使う） */
async function loadUnnumberedSeriesIds(db: ReturnType<typeof createDb>, seriesIds: Array<string | null>): Promise<Set<string>> {
  const ids = [...new Set(seriesIds.filter((x): x is string => !!x))];
  if (ids.length === 0) return new Set();
  const rows = await db.select({ id: schema.meetingSeries.id }).from(schema.meetingSeries)
    .where(and(inArray(schema.meetingSeries.id, ids), eq(schema.meetingSeries.numberedTitles, 0))).all();
  return new Set(rows.map((r) => r.id));
}

const MAX_CANDIDATES = 20;
const REMINDER_COOLDOWN_SECONDS = 6 * 60 * 60; // 6時間
// AIの空き時間検索で指定できる所要時間は、ほかの所要時間の設定と同じ 5分〜12時間

export const meetingRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
meetingRoutes.use("*", authMiddleware);

// ----------------------------------------------------------------
// POST /api/meetings — 作成
// ----------------------------------------------------------------
meetingRoutes.post("/", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  if (!(await isMemberApproved(db, memberId))) {
    return c.json({ error: { code: "not_approved", message: "承認されるまでは複数人でのミーティングの主催はご利用いただけません" } }, 403);
  }
  const now = Math.floor(Date.now() / 1000);

  const body = await c.req.json<{
    title: string;
    description?: string;
    /** 書式つきの説明（見たまま編集の内容。JSON） */
    descriptionDoc?: unknown;
    /** 主催者が追加した入力項目（最大10個。テキスト・数値・日付） */
    customFields?: unknown;
    /** 説明に添付する画像・ファイル（アップロード済みの添付ID） */
    attachmentIds?: string[];
    scope: "all" | "team" | "collab_team" | "support_team" | "selected" | "group";
    teamId?: string;
    collabTeamId?: string;
    /** scope=support_team 用。サポートチームのID（複数可。作成時のメンバーを、招待メンバーにする） */
    supportTeamIds?: string[];
    inviteeIds?: string[];   // scope=selected 用
    /** scope=group 用。主催者本人が作ったグループのID */
    groupId?: string;
    deadline?: number;
    eventCampaignId?: string;
    eventTypeDefId?: string;
    registrationDeadline?: number;
    candidates: Array<{ startsAt: number; endsAt?: number; note?: string }>;
    /** すべての候補日時に共通の所要時間（分）。終了時刻は「開始＋所要時間」にそろえる */
    durationMinutes?: number;
    confirmNow?: boolean;
    conferenceType?: "manual" | "zoom" | "google_meet" | "none";
    conferenceUrl?: string;
    /** 作成前に発行した、外部ゲスト用の共有URLの予約トークン（作成後も、同じURLがそのまま使える） */
    inviteReservationToken?: string;
    /** 外部ゲスト（人脈から選んだ人、名前・メールアドレスを入力した人）。メールアドレスのある人には、作成と同時に招待メールを送る */
    guests?: GuestInput[];
  } & MeetingOptionsInput>();

  if (!body.title?.trim()) {
    return c.json({ error: { code: "invalid_input", message: "タイトルを入力してください" } }, 400);
  }
  // 説明：書式つき（descriptionDoc）なら、安全な形に整えて、文章だけの版（メール・通知・カレンダー用）も作る
  const descResolved = resolveDescriptionInput(body);
  if (!descResolved.ok) return c.json({ error: { code: "invalid_input", message: descResolved.message } }, 400);
  body.description = descResolved.plain ?? undefined;
  const fieldsResolved = parseCustomFields(body.customFields);
  if (!fieldsResolved.ok) return c.json({ error: { code: "invalid_input", message: fieldsResolved.message } }, 400);
  if (!body.candidates || body.candidates.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "候補日を1つ以上設定してください" } }, 400);
  }
  if (body.candidates.length > MAX_CANDIDATES) {
    return c.json({ error: { code: "too_many_candidates", message: `候補日は${MAX_CANDIDATES}個までです` } }, 400);
  }
  if (body.candidates.some((cd) => cd.startsAt < now)) {
    return c.json({ error: { code: "past_date", message: "過去の日時は候補日に設定できません" } }, 400);
  }
  // 候補日時の長さは共通の所要時間にそろえる（極端に長い候補は作らせない）
  body.candidates = body.candidates.map((cd) => ({ ...cd, endsAt: candidateEndSeconds(cd.startsAt, cd.endsAt, body.durationMinutes) ?? undefined }));
  if (body.scope === "team" && !body.teamId) {
    return c.json({ error: { code: "invalid_input", message: "ギルドを指定してください" } }, 400);
  }
  if (body.scope === "collab_team" && !body.collabTeamId) {
    return c.json({ error: { code: "invalid_input", message: "対象チームを指定してください" } }, 400);
  }

  // 対象者を「サポートチーム」で指定した場合は、作成時のチームのメンバーを招待メンバー（scope=selected）にする
  if (body.scope === "support_team") {
    const team = await loadSupportTeamsMemberIds(db, body.supportTeamIds);
    if (!team) return c.json({ error: { code: "invalid_input", message: "サポートチームを選び直してください" } }, 400);
    if (team.memberIds.filter((id) => id !== memberId).length === 0 && !(body.guests?.length)) {
      return c.json({ error: { code: "invalid_input", message: `選んだサポートチーム（${team.names.join("・")}）に、あなた以外のメンバーがいません` } }, 400);
    }
    body.scope = "selected";
    body.inviteeIds = team.memberIds;
  }

  // 対象者を「グループ」で指定した場合は、グループのメンバーを招待メンバー（scope=selected）に、外部ゲストをゲストにする。
  // 作成した会にグループIDを残し、グループに後から人が加わったときに、この会にも招待できるようにする
  let groupId: string | null = null;
  if (body.scope === "group") {
    const loaded = await loadGroupForCreate(db, memberId, body.groupId);
    if (!loaded.ok) return c.json({ error: { code: "invalid_input", message: loaded.message } }, 400);
    groupId = loaded.group.id;
    body.scope = "selected";
    body.inviteeIds = loaded.group.memberIds;
    body.guests = mergeGuestInputs(loaded.group.guests, body.guests);
  }

  const confirmNow = body.confirmNow === true;
  // 開催のしかた（出欠を確認しない・有料）
  const optionsResult = parseMeetingOptions(body, confirmNow);
  if (!optionsResult.ok) return c.json({ error: { code: "invalid_input", message: optionsResult.message } }, 400);
  const meetingOptions = optionsResult.value;
  let manualConferenceUrl: string | undefined;
  if (confirmNow) {
    if (body.conferenceType === "manual") {
      manualConferenceUrl = pickConferenceUrl(body.conferenceUrl) ?? undefined;
      if (!manualConferenceUrl) {
        return c.json({ error: { code: "invalid_input", message: "会議URLは http:// または https:// で始めて入力してください" } }, 400);
      }
    } else if (body.conferenceType === "zoom" || body.conferenceType === "google_meet") {
      const available = await getAvailableConferenceTypes(db, memberId);
      if (!available.includes(body.conferenceType)) {
        return c.json({ error: { code: "not_connected", message: "指定した会議ツールと連携されていません" } }, 400);
      }
    }
  }

  // 紐づけるイベント（インスタンス）。選ばれていれば、その種別もあわせて記録する（旧クライアントは種別のみ）
  let eventLink: { eventCampaignId: string | null; eventTypeDefId: string | null } = {
    eventCampaignId: null, eventTypeDefId: body.eventTypeDefId ?? null,
  };
  if (body.eventCampaignId) {
    const resolved = await resolveEventCampaign(db, body.eventCampaignId);
    if (!resolved) {
      return c.json({ error: { code: "invalid_input", message: "選んだイベントは、現在は使えません（終了または削除されています）。選び直してください" } }, 400);
    }
    eventLink = resolved;
  }
  // 指定がなければ、ポイントなしの「ミーティング」（先頭の種別）にする
  if (!eventLink.eventCampaignId && !eventLink.eventTypeDefId) {
    eventLink.eventTypeDefId = (await listPlainMeetingTypes(db))[0]?.id ?? null;
  }

  // 外部ゲストと、ゲスト用の共有URLの予約。ここまでに問題があれば、何も作らずに戻す
  const guestResult = await resolveGuests(db, memberId, body.guests, { allowNoEmail: true });
  if (!guestResult.ok) return c.json({ error: { code: "invalid_input", message: guestResult.message } }, 400);
  let reservedInviteToken: string | null = null;
  if (body.inviteReservationToken) {
    reservedInviteToken = await consumeReservation(db, body.inviteReservationToken, memberId, "meeting", now);
    if (!reservedInviteToken) {
      return c.json({ error: { code: "reservation_invalid", message: "ゲスト用のURLの有効期限が切れています。もう一度、URLを発行してください" } }, 400);
    }
  }

  const meetingId = newId();

  await db.insert(schema.meetings).values({
    id: meetingId,
    inviteToken: reservedInviteToken,
    title: body.title.trim(),
    description: body.description?.trim() || null,
    descriptionDoc: descResolved.docJson,
    customFieldsJson: fieldsResolved.json,
    hostMemberId: memberId,
    scope: body.scope ?? "all",
    teamId: body.scope === "team" ? body.teamId ?? null : null,
    collabTeamId: body.scope === "collab_team" ? body.collabTeamId ?? null : null,
    groupId,
    status: confirmNow ? "confirmed" : "open",
    confirmedCandidateId: null,
    deadline: body.deadline ?? null,
    eventCampaignId: eventLink.eventCampaignId,
    eventTypeDefId: eventLink.eventTypeDefId,
    registrationDeadline: body.registrationDeadline ?? null,
    noAttendanceCheck: meetingOptions.noAttendanceCheck,
    isPaid: meetingOptions.isPaid,
    feeAmount: meetingOptions.feeAmount,
    feeNote: meetingOptions.feeNote,
    createdAt: now,
    updatedAt: now,
  });
  await syncOwnerAttachments(db, c.env.R2, "meeting", meetingId, memberId, body.attachmentIds, descResolved.imageIds);

  // 候補日を挿入（確定日として作成する場合は、すべての候補日を最初から確定済みとして登録する）
  const candidateIds: string[] = [];
  for (let i = 0; i < body.candidates.length; i++) {
    const c2 = body.candidates[i];
    const candidateId = newId();
    candidateIds.push(candidateId);
    await db.insert(schema.meetingDateCandidates).values({
      id: candidateId,
      meetingId,
      startsAt: c2.startsAt,
      endsAt: c2.endsAt ?? null,
      note: c2.note ?? null,
      sortOrder: i,
      isConfirmed: confirmNow ? 1 : 0,
      addedByMemberId: memberId,
    });
  }
  if (confirmNow) {
    await db.update(schema.meetings).set({ confirmedCandidateId: candidateIds[0] }).where(eq(schema.meetings.id, meetingId));
  }

  // scope=selected の場合は招待メンバーを挿入
  if (body.scope === "selected" && body.inviteeIds?.length) {
    for (const mid of body.inviteeIds) {
      await db.insert(schema.meetingInvitees).values({
        id: newId(),
        meetingId,
        memberId: mid,
      });
    }
  }

  // 外部ゲスト（個別URL）を作成する。メールアドレスのある人には、下で招待メールを送る
  const createdGuests: Array<{ id: string; name: string; email: string | null; token: string; invited: boolean }> = [];
  for (const g of guestResult.guests) {
    const guestId = newId();
    const guestToken = generateRawToken();
    await db.insert(schema.meetingExternalInvitees).values({
      id: guestId, meetingId, name: g.name, email: g.email, token: guestToken, contactId: g.contactId, createdAt: now,
    });
    createdGuests.push({ id: guestId, name: g.name, email: g.email, token: guestToken, invited: false });
  }

  const appUrl = getFrontendUrl(c.env);
  const appTitleDesign = await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get();
  const appTitle = appTitleDesign?.appTitle ?? "白樺クエスト";
  const mailer = new MailService(db, c.env);
  const host = await db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members)
    .where(eq(schema.members.id, memberId)).get();
  const hostName = host?.name ?? "主催者";
  const tempMeeting = { id: meetingId, scope: body.scope ?? "all", teamId: body.teamId ?? null, collabTeamId: body.collabTeamId ?? null, hostMemberId: memberId };
  const inviteTargets = await getTargetMembers(db, tempMeeting);
  const mailPromises: Promise<void>[] = [];

  if (!confirmNow) {
    // 招待メール送信（候補日を提案し、投票をお願いする通常フロー）
    const systemTzForInvite = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    for (const m of inviteTargets) {
      if (m.id === memberId || !m.email) continue;
      await db.insert(schema.meetingNotifications).values({
        id: newId(),
        meetingId,
        memberId: m.id,
        type: "invited",
        message: `「${body.title.trim()}」に招待されました`,
        readAt: null,
        createdAt: now,
      });
      const deadlineStr = body.deadline
        ? `（回答期限: ${new Intl.DateTimeFormat("ja-JP", { timeZone: systemTzForInvite, year: "numeric", month: "numeric", day: "numeric" }).format(new Date(body.deadline * 1000))}）`
        : "";
      mailPromises.push(
        mailer.send("meeting_invitation", m.email, {
          appTitle,
          memberName: m.name,
          hostName,
          meetingTitle: body.title.trim(),
          meetingDescription: withFeeLine(withCustomFieldLines(body.description, fieldsResolved.value), meetingOptions),
          deadlineStr,
          meetingUrl: `${appUrl}/meetings/${meetingId}`,
        }).catch(console.error)
      );
    }
  } else {
    // 確定日として作成する場合：会議URLを発行してから、招待と確定通知を1通にまとめて送る
    const confirmedCandidates = await db.select().from(schema.meetingDateCandidates)
      .where(eq(schema.meetingDateCandidates.meetingId, meetingId)).orderBy(schema.meetingDateCandidates.startsAt).all();
    let finalConferenceUrl: string | null = null;
    let finalConferenceType: "manual" | "zoom" | "google_meet" | null = null;
    let finalConferenceMetaJson: string | null = null;
    let finalCalendarEventId: string | null = null;

    if (body.conferenceType === "manual" && manualConferenceUrl) {
      finalConferenceUrl = manualConferenceUrl;
      finalConferenceType = "manual";
      for (const cd of confirmedCandidates) {
        await db.update(schema.meetingDateCandidates).set({ conferenceUrl: manualConferenceUrl }).where(eq(schema.meetingDateCandidates.id, cd.id));
      }
    } else if (body.conferenceType === "zoom") {
      const first = confirmedCandidates[0];
      const conf = await autoCreateConferenceForOccurrence(
        db, c.env, memberId, "zoom", body.title.trim(), body.description?.trim() ?? "",
        first.startsAt, first.endsAt ?? first.startsAt + 3600
      );
      if (conf?.conferenceUrl) {
        finalConferenceUrl = conf.conferenceUrl;
        finalConferenceType = "zoom";
        finalConferenceMetaJson = conf.conferenceMetaJson;
        for (const cd of confirmedCandidates) {
          await db.update(schema.meetingDateCandidates).set({ conferenceUrl: conf.conferenceUrl }).where(eq(schema.meetingDateCandidates.id, cd.id));
        }
      }
    } else if (body.conferenceType === "google_meet") {
      for (const cd of confirmedCandidates) {
        const conf = await autoCreateConferenceForOccurrence(
          db, c.env, memberId, "google_meet", body.title.trim(), body.description?.trim() ?? "",
          cd.startsAt, cd.endsAt ?? cd.startsAt + 3600
        );
        if (conf?.conferenceUrl) {
          // 日ごとに作ったMeet付きの予定は、後で日程を変えたり消したりできるよう、日程ごとにも記録しておく
          await db.update(schema.meetingDateCandidates).set({ conferenceUrl: conf.conferenceUrl, calendarEventId: conf.calendarEventId ?? null }).where(eq(schema.meetingDateCandidates.id, cd.id));
          if (!finalConferenceUrl) {
            finalConferenceUrl = conf.conferenceUrl;
            finalConferenceType = "google_meet";
            finalCalendarEventId = conf.calendarEventId;
          }
        }
      }
    }

    if (finalConferenceType) {
      await db.update(schema.meetings).set({
        conferenceType: finalConferenceType, conferenceUrl: finalConferenceUrl,
        conferenceMetaJson: finalConferenceMetaJson, calendarEventId: finalCalendarEventId, updatedAt: now,
      }).where(eq(schema.meetings.id, meetingId));
    }
    // 主催者のGoogleカレンダーにも、確定した日の予定を会議URL付きで入れる（Meetを自動発行した日は、すでに予定がある）
    c.executionCtx.waitUntil(refreshHostMeetingCalendarEvents(db, c.env, meetingId));

    const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    const confirmedDateText = confirmedCandidates.length > 0
      ? formatCandidateDateText(confirmedCandidates[0].startsAt, confirmedCandidates[0].endsAt, systemTz)
      : "";
    const typeLabel = finalConferenceType === "google_meet" ? "Google Meet" : finalConferenceType === "zoom" ? "Zoom" : "オンライン会議";
    const announceOnly = meetingOptions.noAttendanceCheck === 1;
    const feeText = feeLine(meetingOptions);
    const subjectAction = announceOnly ? "ミーティングのお知らせ — " : "ミーティングが確定しました — ";
    const confirmHeading = announceOnly ? "ミーティングのお知らせ" : "確定済みミーティングへのご案内";
    const confirmIntro = announceOnly
      ? `「${body.title.trim()}」を開催します。出欠のご返事は不要です。当日をお楽しみに！`
      : `「${body.title.trim()}」の日程が確定しました。ご参加をお願いします！${feeText ? `\n\n${feeText}` : ""}`;
    const notifyMsg = announceOnly
      ? `「${body.title.trim()}」が${confirmedDateText}に開催されます（お知らせ）`
      : `「${body.title.trim()}」が${confirmedDateText}に確定し、招待されました`;

    for (const m of inviteTargets) {
      if (m.id === memberId) continue;
      await db.insert(schema.meetingNotifications).values({
        id: newId(), meetingId, memberId: m.id, type: "confirmed", message: notifyMsg, readAt: null, createdAt: now,
      });
      if (!m.email) continue;
      if (finalConferenceUrl) {
        mailPromises.push(
          mailer.send("meeting_conference_member", m.email, {
            appTitle, memberName: m.name, meetingTitle: body.title.trim(),
            hostName, confirmedDate: confirmedDateText, conferenceUrl: finalConferenceUrl, conferenceType: typeLabel,
            subjectAction, confirmHeading, confirmIntro,
            meetingUrl: `${appUrl}/meetings/${meetingId}`,
          }).catch(console.error)
        );
      } else {
        mailPromises.push(
          mailer.send("meeting_confirmed_member", m.email, {
            appTitle, memberName: m.name, meetingTitle: body.title.trim(),
            hostName, confirmedDate: confirmedDateText, urlPendingNote: feeText,
            meetingUrl: `${appUrl}/meetings/${meetingId}`,
          }).catch(console.error)
        );
      }
    }
    // 主催者本人にも確認用メールを送信
    if (host?.email) {
      if (finalConferenceUrl) {
        mailPromises.push(
          mailer.send("meeting_conference_member", host.email, {
            appTitle, memberName: hostName, meetingTitle: body.title.trim(),
            hostName, confirmedDate: confirmedDateText, conferenceUrl: finalConferenceUrl, conferenceType: typeLabel,
            subjectAction, confirmHeading, confirmIntro,
            meetingUrl: `${appUrl}/meetings/${meetingId}`,
          }).catch(console.error)
        );
      } else {
        mailPromises.push(
          mailer.send("meeting_confirmed_member", host.email, {
            appTitle, memberName: hostName, meetingTitle: body.title.trim(),
            hostName, confirmedDate: confirmedDateText, urlPendingNote: feeText,
            meetingUrl: `${appUrl}/meetings/${meetingId}`,
          }).catch(console.error)
        );
      }
    }
  }

  // 外部ゲストへの招待メール（メールアドレスが分かっている人のみ）。日程調整の招待、または確定済みの案内
  const guestMailTargets = createdGuests.filter((g) => !!g.email);
  if (guestMailTargets.length > 0) {
    const guestTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    const guestCandidates = await db.select().from(schema.meetingDateCandidates)
      .where(eq(schema.meetingDateCandidates.meetingId, meetingId)).orderBy(schema.meetingDateCandidates.startsAt).all();
    const confirmedConfUrl = guestCandidates.find((cd) => cd.conferenceUrl)?.conferenceUrl ?? null;
    for (const g of guestMailTargets) {
      const scheduleUrl = `${appUrl}/schedule/${g.token}`;
      const send = confirmNow
        ? mailer.send("meeting_confirmed_guest", g.email as string, {
            appTitle, guestName: g.name, hostName, meetingTitle: body.title.trim(),
            confirmedDate: guestCandidates.length > 0 ? formatCandidateDateText(guestCandidates[0].startsAt, guestCandidates[0].endsAt, guestTz) : "",
            urlPendingNote: `${confirmedConfUrl ? `📹 会議URL\n${confirmedConfUrl}` : "📹 会議URLは別途お知らせします"}${feeLine(meetingOptions) ? `\n\n${feeLine(meetingOptions)}` : ""}`,
            scheduleUrl,
          })
        : mailer.send("meeting_invitation_guest", g.email as string, {
            appTitle, guestName: g.name, hostName, meetingTitle: body.title.trim(),
            meetingDescription: withFeeLine(withCustomFieldLines(body.description, fieldsResolved.value), meetingOptions),
            deadlineStr: body.deadline
              ? `（回答期限: ${new Intl.DateTimeFormat("ja-JP", { timeZone: guestTz, year: "numeric", month: "numeric", day: "numeric" }).format(new Date(body.deadline * 1000))}）`
              : "",
            scheduleUrl,
          });
      mailPromises.push(send.catch(console.error));
      g.invited = true;
    }
    await db.update(schema.meetingExternalInvitees).set({ invitedAt: now })
      .where(inArray(schema.meetingExternalInvitees.id, guestMailTargets.map((g) => g.id)));
  }

  // waitUntil でレスポンス後もメール送信を完走させる
  c.executionCtx.waitUntil(Promise.all(mailPromises));

  // 日程を確定して作成した場合は、招待された人（連携済み）のGoogleカレンダーにも予定を登録する
  if (confirmNow) queueMeetingCalendarSync(c.executionCtx, db, c.env, meetingId);
  return c.json({
    data: {
      id: meetingId,
      guests: createdGuests.map((g) => ({ id: g.id, name: g.name, email: g.email, url: `${appUrl}/schedule/${g.token}`, invited: g.invited })),
    },
  }, 201);
});

// ----------------------------------------------------------------
// POST /api/meetings/suggest-slots — AIによる日程候補の抽出（作成前）
// 招待予定メンバーのうちGoogleカレンダー連携済みの人の空き時間を確認し、
// 指定した曜日・時間帯・所要時間の条件で全員が空いている候補日時を抽出する。
// 自由記述が指定された場合のみ、確定的に導いた候補の中からAIに絞り込ませる。
// ----------------------------------------------------------------
// 対象者に選べるサポートチームの一覧（名前と人数だけ）
meetingRoutes.get("/support-teams", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  return c.json({ data: await listSupportTeamsForPicker(db) });
});

meetingRoutes.post("/suggest-slots", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{
    scope: "all" | "team" | "collab_team" | "support_team" | "selected";
    teamId?: string;
    collabTeamId?: string;
    supportTeamIds?: string[];
    inviteeIds?: string[];
    priorityMemberIds?: string[]; // scope=all の場合に、確認を優先したいメンバー（最大10人）
    daysOfWeek: number[];
    timeStartLocal: string;
    timeEndLocal: string;
    durationMinutes: number;
    searchFromLocal?: string;
    searchToLocal?: string;
    maxMembersToCheck?: number;
    maxCandidates?: number;
    freeText?: string;
  }>();

  if (!body.daysOfWeek || body.daysOfWeek.length === 0 || body.daysOfWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
    return c.json({ error: { code: "invalid_input", message: "曜日を1つ以上指定してください" } }, 400);
  }
  if (!/^\d{2}:\d{2}$/.test(body.timeStartLocal ?? "") || !/^\d{2}:\d{2}$/.test(body.timeEndLocal ?? "")) {
    return c.json({ error: { code: "invalid_input", message: "時間帯の指定が正しくありません" } }, 400);
  }
  if (body.timeStartLocal >= body.timeEndLocal) {
    return c.json({ error: { code: "invalid_input", message: "終了時刻は開始時刻より後にしてください" } }, 400);
  }
  if (!Number.isInteger(body.durationMinutes) || body.durationMinutes < 5 || body.durationMinutes > 720) {
    return c.json({ error: { code: "invalid_input", message: "ミーティング時間の指定が正しくありません" } }, 400);
  }
  if (body.scope === "team" && !body.teamId) {
    return c.json({ error: { code: "invalid_input", message: "ギルドを指定してください" } }, 400);
  }
  if (body.scope === "collab_team" && !body.collabTeamId) {
    return c.json({ error: { code: "invalid_input", message: "対象チームを指定してください" } }, 400);
  }
  if (body.priorityMemberIds && body.priorityMemberIds.length > 10) {
    return c.json({ error: { code: "invalid_input", message: "優先メンバーは10人までです" } }, 400);
  }
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  if (!body.searchFromLocal || !body.searchToLocal || !DATE_RE.test(body.searchFromLocal) || !DATE_RE.test(body.searchToLocal)) {
    return c.json({ error: { code: "invalid_input", message: "検索期間を指定してください" } }, 400);
  }
  if (body.searchToLocal < body.searchFromLocal) {
    return c.json({ error: { code: "invalid_input", message: "検索期間の終了日は開始日以降にしてください" } }, 400);
  }
  const rangeDays = Math.round((new Date(`${body.searchToLocal}T00:00:00Z`).getTime() - new Date(`${body.searchFromLocal}T00:00:00Z`).getTime()) / 86400_000) + 1;
  if (rangeDays > 56) {
    return c.json({ error: { code: "invalid_input", message: "検索期間は最大8週間（56日）までです" } }, 400);
  }

  const maxMembersToCheck = Math.min(Math.max(Math.floor(body.maxMembersToCheck ?? 10), 1), 20);
  const maxCandidates = Math.min(Math.max(Math.floor(body.maxCandidates ?? 5), 1), 15);

  // 作成前のため meetings 行はまだ無い。scope に応じて対象メンバーを直接解決する
  let candidateMemberIds: string[] = [];
  if (body.scope === "all") {
    const rows = await db.select({ id: schema.members.id }).from(schema.members).where(eq(schema.members.status, "active")).all();
    candidateMemberIds = rows.map((r) => r.id);
  } else if (body.scope === "team" && body.teamId) {
    const rows = await db.select({ memberId: schema.teamMembers.memberId }).from(schema.teamMembers).where(eq(schema.teamMembers.teamId, body.teamId)).all();
    candidateMemberIds = rows.map((r) => r.memberId);
  } else if (body.scope === "collab_team" && body.collabTeamId) {
    const rows = await db.select({ memberId: schema.collabTeamMembers.memberId }).from(schema.collabTeamMembers)
      .where(and(eq(schema.collabTeamMembers.teamId, body.collabTeamId), eq(schema.collabTeamMembers.status, "active"))).all();
    candidateMemberIds = rows.map((r) => r.memberId);
  } else if (body.scope === "support_team") {
    const team = await loadSupportTeamsMemberIds(db, body.supportTeamIds);
    if (!team) return c.json({ error: { code: "invalid_input", message: "サポートチームを選び直してください" } }, 400);
    candidateMemberIds = team.memberIds;
  } else if (body.scope === "selected") {
    candidateMemberIds = body.inviteeIds ?? [];
  }

  try {
    const result = await searchCommonFreeSlots({
      db, env: c.env, hostMemberId: memberId, candidateMemberIds, scope: body.scope === "support_team" ? "selected" : body.scope,
      daysOfWeek: body.daysOfWeek, timeStartLocal: body.timeStartLocal, timeEndLocal: body.timeEndLocal,
      durationMinutes: body.durationMinutes, searchFromLocal: body.searchFromLocal, searchToLocal: body.searchToLocal,
      maxMembersToCheck, maxCandidates,
      priorityMemberIds: body.scope === "all" ? body.priorityMemberIds : undefined,
      freeText: body.freeText, isDev: c.env.ENVIRONMENT === "development",
    });
    return c.json({ data: result });
  } catch (e) {
    console.error("[meetings/suggest-slots] 候補抽出に失敗しました:", e);
    return c.json({ error: { code: "search_failed", message: "候補日の抽出に失敗しました。時間をおいて再度お試しください。" } }, 503);
  }
});

// ----------------------------------------------------------------
// GET /api/meetings/upcoming — ホーム画面用の近日確定ミーティング
// ----------------------------------------------------------------
meetingRoutes.get("/upcoming", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });
  // ゲストユーザー（承認されていないメンバー）には、メンバー向けのミーティングは見せない
  if (!(await isMemberApproved(db, memberId))) return c.json({ data: [] });
  const now = Math.floor(Date.now() / 1000);
  const weekLater = now + 7 * 86400;

  // 確定済みミーティング一覧
  const confirmed = await db
    .select()
    .from(schema.meetings)
    .where(eq(schema.meetings.status, "confirmed"))
    .all();

  if (confirmed.length === 0) return c.json({ data: [] });

  // 各ミーティングの代表の確定日（複数日確定なら、まだ終わっていない最も近い日）
  const repMap = await loadRepresentativeConfirmedDates(db, confirmed, now);

  // 近日（7日以内）のもの
  const upcoming = confirmed.filter((m) => {
    const cand = repMap.get(m.id);
    if (!cand) return false;
    // 開催中（開始済みでまだ終わっていない）の回も「近日」に含める
    return (cand.endsAt ?? cand.startsAt + 3600) >= now && cand.startsAt <= weekLater;
  });

  if (upcoming.length === 0) return c.json({ data: [] });

  // 私が関わっているかチェック
  const upcomingIds = upcoming.map((m) => m.id);

  // 自分が "yes" で回答したミーティング
  const yesResponses = await db
    .select({ meetingId: schema.meetingResponses.meetingId })
    .from(schema.meetingResponses)
    .where(
      and(
        inArray(schema.meetingResponses.meetingId, upcomingIds),
        eq(schema.meetingResponses.memberId, memberId),
        eq(schema.meetingResponses.availability, "yes")
      )
    )
    .all();
  const yesSet = new Set(yesResponses.map((r) => r.meetingId));

  // チームメンバーシップ確認
  const teamIds = upcoming.filter((m) => m.scope === "team" && m.teamId).map((m) => m.teamId!) ;
  const myTeamIds = teamIds.length > 0
    ? (await db
        .select({ teamId: schema.teamMembers.teamId })
        .from(schema.teamMembers)
        .where(eq(schema.teamMembers.memberId, memberId))
        .all()
      ).map((r) => r.teamId)
    : [];

  // コラボチーム（パワーチーム/ゆるいチーム）メンバーシップ確認
  const collabTeamIds = upcoming.filter((m) => m.scope === "collab_team" && m.collabTeamId).map((m) => m.collabTeamId!);
  const myCollabTeamIds = collabTeamIds.length > 0
    ? (await db
        .select({ teamId: schema.collabTeamMembers.teamId })
        .from(schema.collabTeamMembers)
        .where(and(eq(schema.collabTeamMembers.memberId, memberId), eq(schema.collabTeamMembers.status, "active")))
        .all()
      ).map((r) => r.teamId)
    : [];

  // scope=selected の招待確認
  const selectedMeetingIds = upcoming.filter((m) => m.scope === "selected").map((m) => m.id);
  const invitedIds = selectedMeetingIds.length > 0
    ? (await db
        .select({ meetingId: schema.meetingInvitees.meetingId })
        .from(schema.meetingInvitees)
        .where(
          and(
            inArray(schema.meetingInvitees.meetingId, selectedMeetingIds),
            eq(schema.meetingInvitees.memberId, memberId)
          )
        )
        .all()
      ).map((r) => r.meetingId)
    : [];
  const invitedSet = new Set(invitedIds);

  const relevant = upcoming.filter((m) => {
    if (m.hostMemberId === memberId) return true;
    if (m.scope === "all") return yesSet.has(m.id) || true; // all = 全員
    if (m.scope === "team") return myTeamIds.includes(m.teamId ?? "");
    if (m.scope === "collab_team") return myCollabTeamIds.includes(m.collabTeamId ?? "");
    if (m.scope === "selected") return invitedSet.has(m.id);
    return false;
  });

  // 主催者情報を付与
  const hostIds = [...new Set(relevant.map((m) => m.hostMemberId))];
  const hosts = hostIds.length > 0
    ? await db
        .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji })
        .from(schema.members)
        .where(inArray(schema.members.id, hostIds))
        .all()
    : [];
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  const titleColors = await loadTypeStyles(db, relevant.map((m) => m.eventTypeDefId));
  return c.json({
    data: relevant.map((m) => {
      const cand = repMap.get(m.id);
      return {
        id: m.id,
        title: m.title,
        ...typeStyleOf(titleColors, m.eventTypeDefId),
        description: m.description,
        host: hostMap.get(m.hostMemberId) ?? null,
        isHost: m.hostMemberId === memberId,
        confirmedDate: cand ? { startsAt: cand.startsAt, endsAt: cand.endsAt } : null,
        createdAt: m.createdAt,
      };
    }),
  });
});

// ----------------------------------------------------------------
// GET /api/meetings/hosting-open-summary — 自分が主催していて、まだ日程未確定（open）のミーティング一覧（ホーム用）
// 主催者が「まだ日程調整中であること」を忘れないよう、候補日数・回答状況（メンバー＋外部ゲスト）を返す。
// ----------------------------------------------------------------
meetingRoutes.get("/hosting-open-summary", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  const hosting = await db
    .select()
    .from(schema.meetings)
    .where(and(eq(schema.meetings.hostMemberId, memberId), eq(schema.meetings.status, "open")))
    .all();
  if (hosting.length === 0) return c.json({ data: [] });

  const meetingIds = hosting.map((m) => m.id);

  const candidateCounts = await db
    .select({ meetingId: schema.meetingDateCandidates.meetingId, count: sql<number>`count(*)`.as("count") })
    .from(schema.meetingDateCandidates)
    .where(inArray(schema.meetingDateCandidates.meetingId, meetingIds))
    .groupBy(schema.meetingDateCandidates.meetingId)
    .all();
  const candidateCountMap = new Map(candidateCounts.map((r) => [r.meetingId, Number(r.count)]));

  const respondedMemberRows = await db
    .select({ meetingId: schema.meetingResponses.meetingId, memberId: schema.meetingResponses.memberId })
    .from(schema.meetingResponses)
    .where(and(inArray(schema.meetingResponses.meetingId, meetingIds), isNotNull(schema.meetingResponses.memberId)))
    .all();
  const respondedExternalRows = await db
    .select({ meetingId: schema.meetingResponses.meetingId, externalInviteeId: schema.meetingResponses.externalInviteeId })
    .from(schema.meetingResponses)
    .where(and(inArray(schema.meetingResponses.meetingId, meetingIds), isNotNull(schema.meetingResponses.externalInviteeId)))
    .all();
  const externalInvitees = await db
    .select({ id: schema.meetingExternalInvitees.id, meetingId: schema.meetingExternalInvitees.meetingId })
    .from(schema.meetingExternalInvitees)
    .where(inArray(schema.meetingExternalInvitees.meetingId, meetingIds))
    .all();

  const respondedMemberIdsByMeeting = new Map<string, Set<string>>();
  for (const r of respondedMemberRows) {
    if (!r.memberId) continue;
    const set = respondedMemberIdsByMeeting.get(r.meetingId) ?? new Set();
    set.add(r.memberId);
    respondedMemberIdsByMeeting.set(r.meetingId, set);
  }
  const respondedExternalIdsByMeeting = new Map<string, Set<string>>();
  for (const r of respondedExternalRows) {
    if (!r.externalInviteeId) continue;
    const set = respondedExternalIdsByMeeting.get(r.meetingId) ?? new Set();
    set.add(r.externalInviteeId);
    respondedExternalIdsByMeeting.set(r.meetingId, set);
  }
  const externalByMeeting = new Map<string, string[]>();
  for (const e of externalInvitees) {
    const list = externalByMeeting.get(e.meetingId) ?? [];
    list.push(e.id);
    externalByMeeting.set(e.meetingId, list);
  }

  const hostingTitleColors = await loadTypeStyles(db, hosting.map((m) => m.eventTypeDefId));
  const data = await Promise.all(hosting.map(async (m) => {
    // 主催者自身は回答対象から除く（対象者リストを取得するのはここでは候補日提示方式の集計のためだけ）
    const targetMembers = (await getTargetMembers(db, m)).filter((tm) => tm.id !== memberId);
    const respondedMemberIds = respondedMemberIdsByMeeting.get(m.id) ?? new Set<string>();
    const respondedMemberCount = targetMembers.filter((tm) => respondedMemberIds.has(tm.id)).length;

    const externalIds = externalByMeeting.get(m.id) ?? [];
    const respondedExternalIds = respondedExternalIdsByMeeting.get(m.id) ?? new Set<string>();
    const respondedExternalCount = externalIds.filter((eid) => respondedExternalIds.has(eid)).length;

    return {
      id: m.id,
      title: m.title,
      ...typeStyleOf(hostingTitleColors, m.eventTypeDefId),
      candidateCount: candidateCountMap.get(m.id) ?? 0,
      targetCount: targetMembers.length + externalIds.length,
      respondedCount: respondedMemberCount + respondedExternalCount,
      deadline: m.deadline,
      createdAt: m.createdAt,
    };
  }));

  return c.json({ data });
});

// ----------------------------------------------------------------
// GET /api/meetings — 自分が関係する会の一覧
// ----------------------------------------------------------------
meetingRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  // 主催ミーティング
  const hosted = await db
    .select()
    .from(schema.meetings)
    .where(eq(schema.meetings.hostMemberId, memberId))
    .all();

  // scope=all の全員対象ミーティング（主催除く）。「全員」は承認されたメンバーのことなので、ゲストユーザーには出さない
  const approved = await isMemberApproved(db, memberId);
  const allScope = approved
    ? await db
        .select()
        .from(schema.meetings)
        .where(and(eq(schema.meetings.scope, "all"), sql`${schema.meetings.hostMemberId} != ${memberId}`))
        .all()
    : [];

  // 自分が招待されている selected ミーティング
  const inviteRows = await db
    .select({ meetingId: schema.meetingInvitees.meetingId })
    .from(schema.meetingInvitees)
    .where(eq(schema.meetingInvitees.memberId, memberId))
    .all();
  const invitedMeetingIds = inviteRows.map((r) => r.meetingId);

  const selectedInvited = invitedMeetingIds.length > 0
    ? await db
        .select()
        .from(schema.meetings)
        .where(inArray(schema.meetings.id, invitedMeetingIds))
        .all()
    : [];

  // チームミーティング
  const myTeams = await db
    .select({ teamId: schema.teamMembers.teamId })
    .from(schema.teamMembers)
    .where(eq(schema.teamMembers.memberId, memberId))
    .all();
  const myTeamIds = myTeams.map((r) => r.teamId);

  const teamMeetings = myTeamIds.length > 0
    ? await db
        .select()
        .from(schema.meetings)
        .where(
          and(
            eq(schema.meetings.scope, "team"),
            inArray(schema.meetings.teamId, myTeamIds),
            sql`${schema.meetings.hostMemberId} != ${memberId}`
          )
        )
        .all()
    : [];

  // コラボチーム（パワーチーム/ゆるいチーム）ミーティング
  const myCollabTeams = await db
    .select({ teamId: schema.collabTeamMembers.teamId })
    .from(schema.collabTeamMembers)
    .where(and(eq(schema.collabTeamMembers.memberId, memberId), eq(schema.collabTeamMembers.status, "active")))
    .all();
  const myCollabTeamIds = myCollabTeams.map((r) => r.teamId);

  const collabTeamMeetings = myCollabTeamIds.length > 0
    ? await db
        .select()
        .from(schema.meetings)
        .where(
          and(
            eq(schema.meetings.scope, "collab_team"),
            inArray(schema.meetings.collabTeamId, myCollabTeamIds),
            sql`${schema.meetings.hostMemberId} != ${memberId}`
          )
        )
        .all()
    : [];

  // 重複排除して統合。定例会から自動生成された開催回は、すべてを一覧に並べると数が多くなるため、
  // 定例会ごとに「直近の開催回」（まだ終わっていない最も近い回）だけを通常のミーティングと同様に表示し、
  // それ以外の回は定例会詳細画面にまとめる
  const pool = [...hosted, ...allScope, ...selectedInvited, ...teamMeetings, ...collabTeamMeetings];
  const nowSec = Math.floor(Date.now() / 1000);
  const seriesCandidateIds = [...new Set(pool.filter((m) => m.seriesId && m.status === "confirmed" && m.confirmedCandidateId).map((m) => m.confirmedCandidateId as string))];
  const seriesCandidates = seriesCandidateIds.length > 0
    ? await db.select().from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, seriesCandidateIds)).all()
    : [];
  const seriesCandMap = new Map(seriesCandidates.map((cd) => [cd.id, cd]));
  const nearestBySeries = new Map<string, { id: string; startsAt: number }>();
  for (const m of pool) {
    if (!m.seriesId || m.status !== "confirmed" || !m.confirmedCandidateId) continue;
    const cd = seriesCandMap.get(m.confirmedCandidateId);
    if (!cd) continue;
    if ((cd.endsAt ?? cd.startsAt + 3600) < nowSec) continue; // 終わった回は対象外
    const cur = nearestBySeries.get(m.seriesId);
    if (!cur || cd.startsAt < cur.startsAt) nearestBySeries.set(m.seriesId, { id: m.id, startsAt: cd.startsAt });
  }
  const nearestOccurrenceIds = new Set([...nearestBySeries.values()].map((v) => v.id));

  const seen = new Set<string>();
  const all: typeof hosted = [];
  for (const m of pool) {
    if (!seen.has(m.id) && (!m.seriesId || nearestOccurrenceIds.has(m.id))) {
      seen.add(m.id);
      all.push(m);
    }
  }

  // 確定日の情報を取得（複数日確定なら、まだ終わっていない最も近い日。一覧の「実施済み」判定にも使われる）
  const confCandMap = await loadRepresentativeConfirmedDates(db, all, nowSec);

  // 候補日数取得
  const meetingIds = all.map((m) => m.id);
  const candidateCounts = meetingIds.length > 0
    ? await db
        .select({
          meetingId: schema.meetingDateCandidates.meetingId,
          count: sql<number>`count(*)`.as("count"),
        })
        .from(schema.meetingDateCandidates)
        .where(inArray(schema.meetingDateCandidates.meetingId, meetingIds))
        .groupBy(schema.meetingDateCandidates.meetingId)
        .all()
    : [];
  const countMap = new Map(candidateCounts.map((r) => [r.meetingId, Number(r.count)]));

  // 主催者情報
  const hostIds = [...new Set(all.map((m) => m.hostMemberId))];
  const hosts = hostIds.length > 0
    ? await db
        .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor })
        .from(schema.members)
        .where(inArray(schema.members.id, hostIds))
        .all()
    : [];
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  // 自分の回答有無（日程確定前の候補日回答 + 確定後の出欠回答の両方を見る）
  const myResponses = meetingIds.length > 0
    ? await db
        .select({ meetingId: schema.meetingResponses.meetingId })
        .from(schema.meetingResponses)
        .where(
          and(
            inArray(schema.meetingResponses.meetingId, meetingIds),
            eq(schema.meetingResponses.memberId, memberId)
          )
        )
        .all()
    : [];
  const myAttendances = meetingIds.length > 0
    ? await db
        .select({ meetingId: schema.meetingAttendances.meetingId })
        .from(schema.meetingAttendances)
        .where(
          and(
            inArray(schema.meetingAttendances.meetingId, meetingIds),
            eq(schema.meetingAttendances.memberId, memberId)
          )
        )
        .all()
    : [];
  const respondedSet = new Set([
    ...myResponses.map((r) => r.meetingId),
    ...myAttendances.map((a) => a.meetingId),
  ]);

  const unnumberedSeriesIds = await loadUnnumberedSeriesIds(db, all.map((m) => m.seriesId));
  const listTitleColors = await loadTypeStyles(db, all.map((m) => m.eventTypeDefId));
  const result = all
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((m) => {
      const confCand = confCandMap.get(m.id) ?? null;
      return {
        id: m.id,
        title: m.title,
        ...typeStyleOf(listTitleColors, m.eventTypeDefId),
        description: m.description,
        host: hostMap.get(m.hostMemberId) ?? null,
        isHost: m.hostMemberId === memberId,
        scope: m.scope,
        status: m.status,
        candidateCount: countMap.get(m.id) ?? 0,
        deadline: m.deadline,
        registrationDeadline: m.registrationDeadline,
        confirmedDate: confCand ? { startsAt: confCand.startsAt, endsAt: confCand.endsAt } : null,
        hasResponded: respondedSet.has(m.id),
        seriesId: m.seriesId,
        seriesOccurrenceIndex: m.seriesId && unnumberedSeriesIds.has(m.seriesId) ? null : m.seriesOccurrenceIndex,
        noAttendanceCheck: m.noAttendanceCheck === 1,
        isPaid: m.isPaid === 1,
        feeAmount: m.isPaid === 1 ? m.feeAmount : null,
        createdAt: m.createdAt,
      };
    });

  // アプリを開いたときに、自分のGoogleカレンダーの登録状況を補正する（5分に1回まで）
  queueSelfCalendarSync(c.executionCtx, db, c.env, memberId);
  return c.json({ data: result });
});

// ----------------------------------------------------------------
// GET /api/meetings/notifications — 未読通知一覧（ホーム画面用）
// ----------------------------------------------------------------
/**
 * 定例会の開催回に付いたお知らせは、開催回ごとに並べず、定例会ごとに（種類ごとに）いちばん新しい1件にまとめる。
 * 確定した日ごとに、同じ内容のお知らせが何件も並ばないようにするため。
 */
async function collapseSeriesNotifications<T extends { meetingId: string; type: string; createdAt: number }>(
  db: ReturnType<typeof createDb>, rows: T[],
): Promise<T[]> {
  if (rows.length < 2) return rows;
  const ids = [...new Set(rows.map((r) => r.meetingId))];
  const seriesByMeeting = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const ms = await db.select({ id: schema.meetings.id, seriesId: schema.meetings.seriesId }).from(schema.meetings)
      .where(inArray(schema.meetings.id, ids.slice(i, i + 50))).all();
    for (const m of ms) if (m.seriesId) seriesByMeeting.set(m.id, m.seriesId);
  }
  const plain: T[] = [];
  const latest = new Map<string, T>();
  for (const r of rows) {
    const sid = seriesByMeeting.get(r.meetingId);
    if (!sid) { plain.push(r); continue; }
    const key = `${sid}|${r.type}`;
    const cur = latest.get(key);
    if (!cur || r.createdAt > cur.createdAt) latest.set(key, r);
  }
  return [...plain, ...latest.values()].sort((a, b) => b.createdAt - a.createdAt);
}

meetingRoutes.get("/notifications", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  const rows = await db
    .select()
    .from(schema.meetingNotifications)
    .where(
      and(
        eq(schema.meetingNotifications.memberId, memberId),
        isNull(schema.meetingNotifications.readAt)
      )
    )
    .all();

  return c.json({ data: await collapseSeriesNotifications(db, rows) });
});

// ----------------------------------------------------------------
// POST /api/meetings/notifications/read-all — 全通知既読
// ----------------------------------------------------------------
meetingRoutes.post("/notifications/read-all", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const now = Math.floor(Date.now() / 1000);

  await db
    .update(schema.meetingNotifications)
    .set({ readAt: now })
    .where(
      and(
        eq(schema.meetingNotifications.memberId, memberId),
        isNull(schema.meetingNotifications.readAt)
      )
    );

  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// GET /api/meetings/notifications/history — 既読通知履歴
// ----------------------------------------------------------------
meetingRoutes.get("/notifications/history", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  const rows = await db
    .select()
    .from(schema.meetingNotifications)
    .where(
      and(
        eq(schema.meetingNotifications.memberId, memberId),
        isNotNull(schema.meetingNotifications.readAt)
      )
    )
    .orderBy(desc(schema.meetingNotifications.createdAt))
    .limit(100)
    .all();

  return c.json({ data: await collapseSeriesNotifications(db, rows) });
});

// ----------------------------------------------------------------
// GET /api/meetings/pending-attendance — 出席確認が必要なミーティング（ホーム画面用）
// ----------------------------------------------------------------
meetingRoutes.get("/pending-attendance", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });
  // 出席の記録は、承認されたメンバーだけが対象（ゲストユーザーには出さない）
  if (!(await isMemberApproved(db, memberId))) return c.json({ data: [] });
  const now = Math.floor(Date.now() / 1000);
  // 開催日の翌日までは表示し、翌々日になったら自動で消す（その人のタイムゾーンの日付で数える）
  const tz = (await db.select({ timezone: schema.members.timezone }).from(schema.members).where(eq(schema.members.id, memberId)).get())?.timezone
    ?? (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone
    ?? "Asia/Tokyo";
  const today = utcMsToLocalDateStr(now * 1000, tz);

  // 確定済みで時間が過ぎたミーティングを取得
  const confirmedMeetings = await db.select().from(schema.meetings)
    .where(eq(schema.meetings.status, "confirmed"))
    .all();

  // すでに自分の出席記録があるミーティングID
  const attendedIds = new Set(
    (await db.select({ meetingId: schema.meetingAttendances.meetingId })
      .from(schema.meetingAttendances)
      .where(eq(schema.meetingAttendances.memberId, memberId))
      .all()).map((a) => a.meetingId)
  );

  // 本人が「表示を消す」を押したミーティングID
  const dismissedIds = new Set(
    (await db.select({ meetingId: schema.meetingAttendanceDismissals.meetingId })
      .from(schema.meetingAttendanceDismissals)
      .where(eq(schema.meetingAttendanceDismissals.memberId, memberId))
      .all()).map((a) => a.meetingId)
  );

  const result = [];
  for (const meeting of confirmedMeetings) {
    if (attendedIds.has(meeting.id) || dismissedIds.has(meeting.id)) continue;
    // 出欠を確認しない（お知らせのみの）会は、出席の記録を求めない
    if (meeting.noAttendanceCheck === 1) continue;

    // 確定済み候補日のうち最も早い日時が過去か確認
    const confirmedCands = await db
      .select({ startsAt: schema.meetingDateCandidates.startsAt })
      .from(schema.meetingDateCandidates)
      .where(and(
        eq(schema.meetingDateCandidates.meetingId, meeting.id),
        eq(schema.meetingDateCandidates.isConfirmed, 1)
      ))
      .orderBy(schema.meetingDateCandidates.startsAt)
      .all();
    const earliest = confirmedCands[0];
    if (!earliest || earliest.startsAt >= now) continue;
    // 開催日の翌日を過ぎたら、出席確認の表示は出さない
    if (today > utcMsToLocalDateStr((earliest.startsAt + 86400) * 1000, tz)) continue;

    // 自分がこのミーティングの対象か確認
    const targets = await getTargetMembers(db, meeting);
    const isTarget = targets.some((m) => m.id === memberId) || meeting.hostMemberId === memberId;
    if (!isTarget) continue;

    result.push({ id: meeting.id, title: meeting.title, ...(await typeStyleOfType(db, meeting.eventTypeDefId)), confirmedStartsAt: earliest.startsAt });
  }

  return c.json({ data: result });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/dismiss-attendance — 「出席確認をしてください」の表示を消す（出席・欠席は記録しない）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/dismiss-attendance", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const meeting = await db.select({ id: schema.meetings.id }).from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  await db.insert(schema.meetingAttendanceDismissals)
    .values({ meetingId: id, memberId, createdAt: Math.floor(Date.now() / 1000) })
    .onConflictDoNothing();
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// GET /api/meetings/:id — 詳細（グリッドデータ含む）
// ----------------------------------------------------------------
meetingRoutes.get("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);

  // 候補日
  const candidates = await db
    .select()
    .from(schema.meetingDateCandidates)
    .where(eq(schema.meetingDateCandidates.meetingId, id))
    .orderBy(schema.meetingDateCandidates.sortOrder)
    .all();

  // 辞退者一覧
  const declines = await db.select({ memberId: schema.meetingDeclines.memberId })
    .from(schema.meetingDeclines).where(eq(schema.meetingDeclines.meetingId, id)).all();
  const declinedMemberIds = declines.map((d) => d.memberId);

  // 全回答
  const allResponses = await db
    .select()
    .from(schema.meetingResponses)
    .where(eq(schema.meetingResponses.meetingId, id))
    .all();

  // 回答に添えられた一言コメント（メンバー・外部ゲストごと）
  const commentByPerson = await loadResponseComments(db, "meeting", id);

  // 回答したメンバーのID一覧
  const respondingMemberIds = [...new Set(allResponses.map((r) => r.memberId).filter(Boolean) as string[])];

  // 対象メンバー一覧（scope によって異なる）
  let targetMembers: Array<{ id: string; name: string; emoji: string; bgColor: string; furigana: string }> = [];
  if (meeting.scope === "all") {
    targetMembers = await db
      .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, furigana: schema.members.furigana })
      .from(schema.members)
      .where(eq(schema.members.status, "active"))
      .all();
  } else if (meeting.scope === "team" && meeting.teamId) {
    const teamMemberRows = await db
      .select({ memberId: schema.teamMembers.memberId })
      .from(schema.teamMembers)
      .where(eq(schema.teamMembers.teamId, meeting.teamId))
      .all();
    const tmIds = teamMemberRows.map((r) => r.memberId);
    if (tmIds.length > 0) {
      targetMembers = await db
        .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, furigana: schema.members.furigana })
        .from(schema.members)
        .where(and(inArray(schema.members.id, tmIds), eq(schema.members.status, "active")))
        .all();
    }
  } else if (meeting.scope === "collab_team" && meeting.collabTeamId) {
    const collabMemberRows = await db
      .select({ memberId: schema.collabTeamMembers.memberId })
      .from(schema.collabTeamMembers)
      .where(and(eq(schema.collabTeamMembers.teamId, meeting.collabTeamId), eq(schema.collabTeamMembers.status, "active")))
      .all();
    const ctmIds = collabMemberRows.map((r) => r.memberId);
    if (ctmIds.length > 0) {
      targetMembers = await db
        .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, furigana: schema.members.furigana })
        .from(schema.members)
        .where(and(inArray(schema.members.id, ctmIds), eq(schema.members.status, "active")))
        .all();
    }
  } else if (meeting.scope === "selected") {
    const invitees = await db
      .select({ memberId: schema.meetingInvitees.memberId })
      .from(schema.meetingInvitees)
      .where(eq(schema.meetingInvitees.meetingId, id))
      .all();
    const inviteeIds = invitees.map((r) => r.memberId);
    // ホストも含める
    const allIds = [...new Set([meeting.hostMemberId, ...inviteeIds])];
    targetMembers = await db
      .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, furigana: schema.members.furigana })
      .from(schema.members)
      .where(inArray(schema.members.id, allIds))
      .all();
  }

  // scope=all/team でも実際に回答したメンバーを追加で補完
  const targetMemberIds = new Set(targetMembers.map((m) => m.id));
  const extraIds = respondingMemberIds.filter((mid) => !targetMemberIds.has(mid));
  let extraMembers: Array<{ id: string; name: string; emoji: string; bgColor: string; furigana: string }> = [];
  if (extraIds.length > 0) {
    extraMembers = await db
      .select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, furigana: schema.members.furigana })
      .from(schema.members)
      .where(inArray(schema.members.id, extraIds))
      .all();
  }
  const allTargetMembers = [...targetMembers, ...extraMembers];

  // 候補日の追加者名解決（対象メンバー一覧にいない場合は追加取得）
  const addedByIds = [...new Set(candidates.map((c) => c.addedByMemberId).filter(Boolean) as string[])];
  const knownIds = new Set(allTargetMembers.map((m) => m.id));
  const unknownAddedByIds = addedByIds.filter((aid) => !knownIds.has(aid));
  let extraAdders: Array<{ id: string; name: string }> = [];
  if (unknownAddedByIds.length > 0) {
    extraAdders = await db
      .select({ id: schema.members.id, name: schema.members.name })
      .from(schema.members)
      .where(inArray(schema.members.id, unknownAddedByIds))
      .all();
  }
  const adderNameById = new Map<string, string>([
    ...allTargetMembers.map((m) => [m.id, m.name] as const),
    ...extraAdders.map((m) => [m.id, m.name] as const),
  ]);

  // ホスト情報
  const host = allTargetMembers.find((m) => m.id === meeting.hostMemberId)
    ?? (await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor })
        .from(schema.members).where(eq(schema.members.id, meeting.hostMemberId)).get());

  // 外部招待者
  const externalInvitees = await db
    .select()
    .from(schema.meetingExternalInvitees)
    .where(eq(schema.meetingExternalInvitees.meetingId, id))
    .all();

  // 回答をグリッド構造に変換
  const responseByCandidateAndMember = new Map<string, Map<string, Availability>>();
  const responseByCandidateAndExternal = new Map<string, Map<string, Availability>>();
  for (const r of allResponses) {
    if (r.memberId) {
      if (!responseByCandidateAndMember.has(r.candidateId)) {
        responseByCandidateAndMember.set(r.candidateId, new Map());
      }
      responseByCandidateAndMember.get(r.candidateId)!.set(r.memberId, r.availability as Availability);
    } else if (r.externalInviteeId) {
      if (!responseByCandidateAndExternal.has(r.candidateId)) {
        responseByCandidateAndExternal.set(r.candidateId, new Map());
      }
      responseByCandidateAndExternal.get(r.candidateId)!.set(r.externalInviteeId, r.availability as Availability);
    }
  }

  // 各メンバーの回答マップ
  const memberRespondents = allTargetMembers.map((m) => {
    const answers: Record<string, Availability> = {};
    for (const cand of candidates) {
      const a = responseByCandidateAndMember.get(cand.id)?.get(m.id);
      if (a) answers[cand.id] = a;
    }
    return {
      type: "member" as const,
      id: m.id,
      name: m.name,
      emoji: m.emoji,
      bgColor: m.bgColor,
      furigana: m.furigana,
      answers,
      comment: commentByPerson.get(m.id) ?? null,
      hasResponded: Object.keys(answers).length > 0,
    };
  });

  // 各外部招待者の回答マップ
  const externalRespondents = externalInvitees.map((ext) => {
    const answers: Record<string, Availability> = {};
    for (const cand of candidates) {
      const a = responseByCandidateAndExternal.get(cand.id)?.get(ext.id);
      if (a) answers[cand.id] = a;
    }
    return {
      type: "external" as const,
      id: ext.id,
      name: ext.name || "（未回答）",
      emoji: "👤",
      bgColor: "bg-gray-100",
      answers,
      comment: commentByPerson.get(ext.id) ?? null,
      hasResponded: Object.keys(answers).length > 0,
    };
  });

  // 自分の回答
  const myAnswers: Record<string, Availability> = {};
  for (const r of allResponses) {
    if (r.memberId === memberId) myAnswers[r.candidateId] = r.availability as Availability;
  }

  // 紐付きイベント
  let linkedEvent: { id: string; title: string; multiplier: number | null } | null = null;
  if (meeting.eventCampaignId) {
    const ev = await db.select({ id: schema.eventCampaigns.id, title: schema.eventCampaigns.title, multiplier: schema.eventCampaigns.multiplier })
      .from(schema.eventCampaigns)
      .where(eq(schema.eventCampaigns.id, meeting.eventCampaignId))
      .get();
    linkedEvent = ev ?? null;
  }

  // 出席記録（確定日が複数ある場合、候補日ごとに個別の記録を持てる）
  const attendanceRows = await db.select()
    .from(schema.meetingAttendances)
    .where(eq(schema.meetingAttendances.meetingId, id))
    .all();
  const myAttendances = attendanceRows.filter((a) => a.memberId === memberId);

  // 各人が最後に回答した時刻（日程の回答・出欠の回答のうち、いちばん新しいもの）。回答表を「回答した順」に並べるのに使う
  const lastAnsweredAt = new Map<string, number>();
  const bumpAnswered = (key: string | null, t: number) => {
    if (key && t > (lastAnsweredAt.get(key) ?? 0)) lastAnsweredAt.set(key, t);
  };
  for (const r of allResponses) bumpAnswered(r.memberId ?? r.externalInviteeId, r.respondedAt);
  for (const a of attendanceRows) bumpAnswered(a.memberId, a.recordedAt);

  // 確定済み候補日（複数対応）— 最も早い日時を confirmedStartsAt として返す
  // 旧形式（isConfirmed が未設定）の確定済みミーティングは confirmedCandidateId を参照してフォールバック
  let confirmedCandidates = candidates
    .filter((c) => c.isConfirmed === 1)
    .sort((a, b) => a.startsAt - b.startsAt);
  if (confirmedCandidates.length === 0 && meeting.confirmedCandidateId) {
    const legacy = candidates.find((c) => c.id === meeting.confirmedCandidateId);
    if (legacy) confirmedCandidates = [legacy];
  }
  const confirmedStartsAt = confirmedCandidates[0]?.startsAt ?? null;

  const isHost = meeting.hostMemberId === memberId;
  const availableConferenceTypes = isHost
    ? await getAvailableConferenceTypes(db, meeting.hostMemberId)
    : [];

  // パワーチーム・ゆるいチームのミーティングなら、そのチームの未完了アクションを一緒に返す
  // （前回までの「次回までのアクション」を、ミーティング画面でも思い出せるようにするため）
  let collabTeamName: string | null = null;
  let collabTeamType: string | null = null;
  let pendingTeamActionItems: { id: string; task: string; assigneeName: string | null; dueDate: string | null }[] = [];
  if (meeting.collabTeamId) {
    const team = await db.select({ name: schema.collabTeams.name, type: schema.collabTeams.type }).from(schema.collabTeams)
      .where(eq(schema.collabTeams.id, meeting.collabTeamId)).get();
    collabTeamName = team?.name ?? null;
    collabTeamType = team?.type ?? null;
    const pending = await db.select().from(schema.collabTeamActionItems)
      .where(and(eq(schema.collabTeamActionItems.teamId, meeting.collabTeamId), eq(schema.collabTeamActionItems.completed, 0)))
      .orderBy(schema.collabTeamActionItems.createdAt)
      .all();
    const assigneeIds = [...new Set(pending.map((i) => i.assigneeMemberId).filter((x): x is string => !!x))];
    const assignees = assigneeIds.length > 0
      ? await db.select({ id: schema.members.id, name: schema.members.name }).from(schema.members).where(inArray(schema.members.id, assigneeIds)).all()
      : [];
    const assigneeNameById = new Map(assignees.map((a) => [a.id, a.name]));
    pendingTeamActionItems = pending.map((i) => ({
      id: i.id,
      task: i.task,
      assigneeName: i.assigneeMemberId ? assigneeNameById.get(i.assigneeMemberId) ?? null : null,
      dueDate: i.dueDate,
    }));
  }

  // 添付ファイル：この回に添付したもの（この回の主催者が変更できる）と、定例会全体に添付したもの（定例会のページで変更する）
  const meetingAttachments = await listAttachments(db, "meeting", meeting.id);
  const seriesAttachments = meeting.seriesId ? await listAttachments(db, "series", meeting.seriesId) : [];

  // グループで作成したミーティングは、主催者にだけ、グループ名を返す（グループは本人だけのもの）
  const detailUnnumbered = await loadUnnumberedSeriesIds(db, [meeting.seriesId]);
  const groupName = isHost && meeting.groupId
    ? (await db.select({ name: schema.meetingGroups.name }).from(schema.meetingGroups).where(eq(schema.meetingGroups.id, meeting.groupId)).get())?.name ?? null
    : null;

  return c.json({
    data: {
      meeting: {
        id: meeting.id,
        title: meeting.title,
        ...(await typeStyleOfType(db, meeting.eventTypeDefId)),
        description: meeting.description,
        descriptionDoc: parseStoredDoc(meeting.descriptionDoc),
        customFields: parseStoredCustomFields(meeting.customFieldsJson),
        // 説明に添付したファイル（この回のものと、定例会全体のもの）
        attachments: meetingAttachments,
        seriesAttachments,
        host: host ?? null,
        hostMemberId: meeting.hostMemberId,
        scope: meeting.scope,
        teamId: meeting.teamId,
        collabTeamId: meeting.collabTeamId,
        status: meeting.status,
        confirmedCandidateId: meeting.confirmedCandidateId,
        confirmedStartsAt,
        deadline: meeting.deadline,
        registrationDeadline: meeting.registrationDeadline,
        eventCampaignId: meeting.eventCampaignId,
        eventTypeDefId: meeting.eventTypeDefId,
        conferenceType: meeting.conferenceType,
        conferenceUrl: meeting.conferenceUrl,
        seriesId: meeting.seriesId,
        seriesOccurrenceIndex: meeting.seriesId && detailUnnumbered.has(meeting.seriesId) ? null : meeting.seriesOccurrenceIndex,
        noAttendanceCheck: meeting.noAttendanceCheck === 1,
        isPaid: meeting.isPaid === 1,
        feeAmount: meeting.isPaid === 1 ? meeting.feeAmount : null,
        feeNote: meeting.isPaid === 1 ? meeting.feeNote : null,
        inviteToken: isHost ? (meeting.inviteToken ?? null) : null,
        groupName,
        createdAt: meeting.createdAt,
        updatedAt: meeting.updatedAt,
      },
      availableConferenceTypes,
      candidates: candidates.map((c) => ({
        id: c.id, startsAt: c.startsAt, endsAt: c.endsAt, note: c.note, sortOrder: c.sortOrder,
        // 旧形式確定ミーティングの候補は isConfirmed が 0 でも confirmedCandidateId が指す場合は 1 として返す
        isConfirmed: c.isConfirmed === 1 || c.id === meeting.confirmedCandidateId ? 1 : 0,
        conferenceUrl: c.conferenceUrl ?? null,
        // 主催者自身が追加した候補日（作成時含む）は addedByName を返さない（タグ表示不要のため）
        addedByMemberId: c.addedByMemberId,
        addedByName: c.addedByMemberId && c.addedByMemberId !== meeting.hostMemberId
          ? (adderNameById.get(c.addedByMemberId) ?? null)
          : null,
      })),
      respondents: [...memberRespondents, ...externalRespondents].map((r) => ({ ...r, respondedAt: lastAnsweredAt.get(r.id) ?? null })),
      // 外部ゲストのメールアドレス・専用URLは、主催者だけに返す（他のメンバーには名前のみ）
      externalInvitees: externalInvitees.map((e) => ({
        id: e.id, name: e.name, email: isHost ? e.email : null, token: isHost ? e.token : "", createdAt: e.createdAt,
        invitedAt: isHost ? e.invitedAt ?? null : null, company: isHost ? e.company ?? null : null,
      })),
      myAnswers,
      myComment: commentByPerson.get(memberId) ?? "",
      isHost,
      declinedMemberIds,
      myDeclined: declinedMemberIds.includes(memberId),
      maxCandidates: MAX_CANDIDATES,
      lastReminderSentAt: meeting.lastReminderSentAt,
      linkedEvent,
      myAttendances: myAttendances.map((a) => ({ status: a.status, candidateId: a.candidateId ?? null, pointsAwarded: a.pointsAwarded })),
      attendances: attendanceRows.map((a) => ({ memberId: a.memberId, status: a.status, candidateId: a.candidateId ?? null, pointsAwarded: a.pointsAwarded })),
      collabTeamName,
      collabTeamType,
      pendingTeamActionItems,
    },
  });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/respond — 回答を投稿（upsert）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/respond", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.status !== "open") {
    return c.json({ error: { code: "meeting_closed", message: "このミーティングは既に締め切られています" } }, 400);
  }
  if (meeting.deadline != null && meeting.deadline < now) {
    return c.json({ error: { code: "deadline_passed", message: "回答受付は終了しています" } }, 400);
  }

  const body = await c.req.json<{ answers: Record<string, Availability>; comment?: string }>();

  for (const [candidateId, availability] of Object.entries(body.answers)) {
    // 既存の回答を削除して再挿入（upsert代わり）
    await db
      .delete(schema.meetingResponses)
      .where(
        and(
          eq(schema.meetingResponses.candidateId, candidateId),
          eq(schema.meetingResponses.memberId, memberId)
        )
      );
    await db.insert(schema.meetingResponses).values({
      id: newId(),
      meetingId: id,
      candidateId,
      memberId,
      externalInviteeId: null,
      availability,
      comment: null,
      respondedAt: now,
    });
  }
  // 一言コメント（送られてきたときだけ更新。空欄なら消す）
  await saveResponseComment(db, "meeting", id, { memberId }, normalizeComment(body.comment), now);

  // 回答確認メールを送信
  const respondingMember = await db.select({ name: schema.members.name, email: schema.members.email })
    .from(schema.members).where(eq(schema.members.id, memberId)).get();
  const appUrl2 = getFrontendUrl(c.env);
  const appTitleRes = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const mailerRes = new MailService(db, c.env);
  const respondMailPromises: Promise<void>[] = [];
  if (respondingMember?.email) {
    respondMailPromises.push(
      mailerRes.send("meeting_response_member", respondingMember.email, {
        appTitle: appTitleRes,
        memberName: respondingMember.name,
        meetingTitle: meeting.title,
        meetingUrl: `${appUrl2}/meetings/${id}`,
      }).catch(console.error)
    );
  }

  // 主催者が自分でない場合、主催者にも通知
  if (meeting.hostMemberId !== memberId) {
    const host = await db.select({ name: schema.members.name, email: schema.members.email })
      .from(schema.members).where(eq(schema.members.id, meeting.hostMemberId)).get();
    if (host?.email) {
      respondMailPromises.push(
        mailerRes.send("meeting_response_host", host.email, {
          appTitle: appTitleRes,
          hostName: host.name,
          respondentName: respondingMember?.name ?? "メンバー",
          meetingTitle: meeting.title,
          meetingUrl: `${appUrl2}/meetings/${id}`,
        }).catch(console.error)
      );
    }
  }
  // waitUntil でレスポンス後もメール送信を完走させる
  c.executionCtx.waitUntil(Promise.all(respondMailPromises));

  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/candidates — 候補日を追加（主催者・招待対象メンバー）
//   ・候補日の追加（自分/主催者どちらも可）
//   ・都合が悪い旨のメッセージを主催者へ送る（任意）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/candidates", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.status !== "open") {
    return c.json({ error: { code: "meeting_closed", message: "このミーティングは既に締め切られています" } }, 400);
  }

  const body = await c.req.json<{
    candidates?: Array<{ startsAt: number; endsAt?: number; note?: string }>;
    message?: string;
  }>();
  const newCandidates = body.candidates ?? [];
  const message = body.message?.trim() || null;

  if (newCandidates.length === 0 && !message) {
    return c.json({ error: { code: "invalid_input", message: "候補日またはメッセージを入力してください" } }, 400);
  }
  if (newCandidates.some((nc) => nc.startsAt < now)) {
    return c.json({ error: { code: "past_date", message: "過去の日時は候補日に設定できません" } }, 400);
  }

  const isHost = meeting.hostMemberId === memberId;
  const targetMembers = await getTargetMembers(db, meeting);
  const isTarget = isHost || targetMembers.some((m) => m.id === memberId);
  if (!isTarget) {
    return c.json({ error: { code: "forbidden", message: "このミーティングの対象者のみ操作できます" } }, 403);
  }

  const requester = await db.select({ name: schema.members.name })
    .from(schema.members).where(eq(schema.members.id, memberId)).get();
  const hostMember = targetMembers.find((m) => m.id === meeting.hostMemberId)
    ?? await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
        .from(schema.members).where(eq(schema.members.id, meeting.hostMemberId)).get();

  const appUrl = getFrontendUrl(c.env);
  const appTitle = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
  const mailer = new MailService(db, c.env);
  const mailPromises: Promise<void>[] = [];

  const createdCandidates: Array<{ id: string; startsAt: number; endsAt: number | null; note: string | null; sortOrder: number }> = [];

  if (newCandidates.length > 0) {
    const existingSortOrders = await db
      .select({ sortOrder: schema.meetingDateCandidates.sortOrder })
      .from(schema.meetingDateCandidates)
      .where(eq(schema.meetingDateCandidates.meetingId, id))
      .all();
    if (existingSortOrders.length + newCandidates.length > MAX_CANDIDATES) {
      return c.json({
        error: {
          code: "too_many_candidates",
          message: `候補日は最大${MAX_CANDIDATES}個までです（現在${existingSortOrders.length}個）。不要な候補日を削除してから追加してください`,
        },
      }, 400);
    }
    let nextSortOrder = existingSortOrders.length > 0
      ? Math.max(...existingSortOrders.map((r) => r.sortOrder)) + 1
      : 0;

    for (const nc of newCandidates) {
      const candId = newId();
      const sortOrder = nextSortOrder++;
      await db.insert(schema.meetingDateCandidates).values({
        id: candId,
        meetingId: id,
        startsAt: nc.startsAt,
        endsAt: candidateEndSeconds(nc.startsAt, nc.endsAt),
        note: nc.note ?? null,
        sortOrder,
        addedByMemberId: memberId,
      });
      createdCandidates.push({ id: candId, startsAt: nc.startsAt, endsAt: candidateEndSeconds(nc.startsAt, nc.endsAt), note: nc.note ?? null, sortOrder });
    }

    // 追加者本人以外の対象メンバー・外部ゲストへ「再度ご都合をお知らせください」通知
    const candidatesText = createdCandidates
      .map((cc) => `・${formatCandidateDateText(cc.startsAt, cc.endsAt, systemTz)}`)
      .join("\n");

    for (const m of targetMembers) {
      if (m.id === memberId) continue;
      await db.insert(schema.meetingNotifications).values({
        id: newId(),
        meetingId: id,
        memberId: m.id,
        type: "candidates_added",
        message: `「${meeting.title}」に新しい候補日が追加されました。ご都合をもう一度お知らせください。`,
        readAt: null,
        createdAt: now,
      });
      if (m.email) {
        mailPromises.push(
          mailer.send("meeting_candidates_added_member", m.email, {
            appTitle,
            memberName: m.name,
            hostName: hostMember?.name ?? "主催者",
            meetingTitle: meeting.title,
            addedByName: requester?.name ?? "参加者",
            candidatesText,
            meetingUrl: `${appUrl}/meetings/${id}`,
          }).catch(console.error)
        );
      }
    }

    const externalInvitees = await db.select().from(schema.meetingExternalInvitees)
      .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
    for (const ext of externalInvitees) {
      if (!ext.email) continue;
      mailPromises.push(
        mailer.send("meeting_candidates_added_guest", ext.email, {
          appTitle,
          guestName: ext.name || "ゲスト",
          hostName: hostMember?.name ?? "主催者",
          meetingTitle: meeting.title,
          addedByName: requester?.name ?? "参加者",
          candidatesText,
          scheduleUrl: `${appUrl}/schedule/${ext.token}`,
        }).catch(console.error)
      );
    }
  }

  // 都合が悪い旨のメッセージを主催者へ（主催者自身の操作の場合は送らない）
  if (message && !isHost && hostMember) {
    await db.insert(schema.meetingNotifications).values({
      id: newId(),
      meetingId: id,
      memberId: hostMember.id,
      type: "unavailable_contact",
      message: `${requester?.name ?? "メンバー"}さんより: ${message}`,
      readAt: null,
      createdAt: now,
    });
    if (hostMember.email) {
      mailPromises.push(
        mailer.send("meeting_unavailable_contact_host", hostMember.email, {
          appTitle,
          hostName: hostMember.name,
          respondentName: requester?.name ?? "メンバー",
          meetingTitle: meeting.title,
          message,
          meetingUrl: `${appUrl}/meetings/${id}`,
        }).catch(console.error)
      );
    }
  }

  c.executionCtx.waitUntil(Promise.all(mailPromises));

  return c.json({ data: { candidates: createdCandidates } }, 201);
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/candidates/:candidateId — 候補日の日時を編集
//   （主催者は全ての候補日、参加者は自分が追加した候補日のみ編集可）
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/candidates/:candidateId", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id, candidateId } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.status !== "open") {
    return c.json({ error: { code: "meeting_closed", message: "このミーティングは既に締め切られています" } }, 400);
  }

  const candidate = await db.select().from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.id, candidateId), eq(schema.meetingDateCandidates.meetingId, id)))
    .get();
  if (!candidate) return c.json({ error: { code: "not_found", message: "候補日が見つかりません" } }, 404);

  const isHost = meeting.hostMemberId === memberId;
  const isOwnCandidate = candidate.addedByMemberId === memberId;
  if (!isHost && !isOwnCandidate) {
    return c.json({ error: { code: "forbidden", message: "主催者、または自分が追加した候補日のみ編集できます" } }, 403);
  }
  if (candidate.isConfirmed === 1 || candidate.id === meeting.confirmedCandidateId) {
    return c.json({ error: { code: "confirmed_candidate", message: "確定済みの候補日は編集できません。先に確定を解除してください" } }, 400);
  }

  const body = await c.req.json<{ startsAt: number; endsAt?: number; note?: string }>();
  if (body.startsAt) body.endsAt = candidateEndSeconds(body.startsAt, body.endsAt) ?? undefined; // 極端に長い候補は60分にする
  if (!body.startsAt) {
    return c.json({ error: { code: "invalid_input", message: "日時を入力してください" } }, 400);
  }
  if (body.startsAt < now) {
    return c.json({ error: { code: "past_date", message: "過去の日時は設定できません" } }, 400);
  }

  // 日時が変わる場合、この候補日への既存の回答は意味が変わるためリセットする
  const dateChanged = body.startsAt !== candidate.startsAt || (body.endsAt ?? null) !== candidate.endsAt;
  if (dateChanged) {
    await db.delete(schema.meetingResponses).where(eq(schema.meetingResponses.candidateId, candidateId));
  }

  await db.update(schema.meetingDateCandidates)
    .set({ startsAt: body.startsAt, endsAt: body.endsAt ?? null, note: body.note ?? candidate.note })
    .where(eq(schema.meetingDateCandidates.id, candidateId));

  if (dateChanged) {
    // 変更者本人以外の対象メンバー・外部ゲストへ「再度ご都合をお知らせください」通知
    const requester = await db.select({ name: schema.members.name })
      .from(schema.members).where(eq(schema.members.id, memberId)).get();
    const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    const appTitle = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
    const appUrl = getFrontendUrl(c.env);
    const dateText = formatCandidateDateText(body.startsAt, body.endsAt ?? null, systemTz);
    const targetMembers = await getTargetMembers(db, meeting);
    const mailer = new MailService(db, c.env);
    const mailPromises: Promise<void>[] = [];

    for (const m of targetMembers) {
      if (m.id === memberId) continue;
      await db.insert(schema.meetingNotifications).values({
        id: newId(),
        meetingId: id,
        memberId: m.id,
        type: "candidate_updated",
        message: `「${meeting.title}」の候補日が変更されました。ご都合をもう一度お知らせください。`,
        readAt: null,
        createdAt: now,
      });
      if (m.email) {
        mailPromises.push(
          mailer.send("meeting_candidate_updated_member", m.email, {
            appTitle,
            memberName: m.name,
            hostName: targetMembers.find((h) => h.id === meeting.hostMemberId)?.name ?? "主催者",
            updatedByName: requester?.name ?? "参加者",
            meetingTitle: meeting.title,
            updatedDateText: dateText,
            meetingUrl: `${appUrl}/meetings/${id}`,
          }).catch(console.error)
        );
      }
    }

    const externalInvitees = await db.select().from(schema.meetingExternalInvitees)
      .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
    for (const ext of externalInvitees) {
      if (!ext.email) continue;
      mailPromises.push(
        mailer.send("meeting_candidate_updated_guest", ext.email, {
          appTitle,
          guestName: ext.name || "ゲスト",
          hostName: targetMembers.find((h) => h.id === meeting.hostMemberId)?.name ?? "主催者",
          updatedByName: requester?.name ?? "参加者",
          meetingTitle: meeting.title,
          updatedDateText: dateText,
          scheduleUrl: `${appUrl}/schedule/${ext.token}`,
        }).catch(console.error)
      );
    }

    c.executionCtx.waitUntil(Promise.all(mailPromises));
  }

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// DELETE /api/meetings/:id/candidates/:candidateId — 候補日を削除
//   （主催者は全ての候補日、参加者は自分が追加した候補日のみ削除可）
// ----------------------------------------------------------------
meetingRoutes.delete("/:id/candidates/:candidateId", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id, candidateId } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.status === "cancelled") {
    return c.json({ error: { code: "meeting_closed", message: "このミーティングは既にキャンセルされています" } }, 400);
  }

  const candidate = await db.select().from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.id, candidateId), eq(schema.meetingDateCandidates.meetingId, id)))
    .get();
  if (!candidate) return c.json({ error: { code: "not_found", message: "候補日が見つかりません" } }, 404);

  const isHost = meeting.hostMemberId === memberId;
  const isOwnCandidate = candidate.addedByMemberId === memberId;
  if (!isHost && !isOwnCandidate) {
    return c.json({ error: { code: "forbidden", message: "主催者、または自分が追加した候補日のみ削除できます" } }, 403);
  }
  // 複数日程確定に対応：この候補日自体が確定済みの場合のみブロックする（他の候補日が確定済みでもブロックしない）
  if (candidate.isConfirmed === 1 || candidate.id === meeting.confirmedCandidateId) {
    return c.json({ error: { code: "confirmed_candidate", message: "確定済みの候補日は削除できません。先に確定を解除してください" } }, 400);
  }

  const remainingCandidates = await db.select({ id: schema.meetingDateCandidates.id })
    .from(schema.meetingDateCandidates)
    .where(eq(schema.meetingDateCandidates.meetingId, id))
    .all();
  if (remainingCandidates.length <= 1) {
    return c.json({ error: { code: "last_candidate", message: "候補日は1つ以上必要です" } }, 400);
  }

  await db.delete(schema.meetingResponses).where(eq(schema.meetingResponses.candidateId, candidateId));
  await db.delete(schema.meetingAttendances).where(eq(schema.meetingAttendances.candidateId, candidateId));
  await db.delete(schema.meetingDateCandidates).where(eq(schema.meetingDateCandidates.id, candidateId));

  // 削除者本人以外の対象メンバー・外部ゲストへ通知
  const requester = await db.select({ name: schema.members.name })
    .from(schema.members).where(eq(schema.members.id, memberId)).get();
  const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
  const appTitle = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const appUrl = getFrontendUrl(c.env);
  const dateText = formatCandidateDateText(candidate.startsAt, candidate.endsAt, systemTz);
  const targetMembers = await getTargetMembers(db, meeting);
  const mailer = new MailService(db, c.env);
  const mailPromises: Promise<void>[] = [];

  for (const m of targetMembers) {
    if (m.id === memberId) continue;
    await db.insert(schema.meetingNotifications).values({
      id: newId(),
      meetingId: id,
      memberId: m.id,
      type: "candidate_removed",
      message: `「${meeting.title}」の候補日（${dateText}）が削除されました`,
      readAt: null,
      createdAt: now,
    });
    if (m.email) {
      mailPromises.push(
        mailer.send("meeting_candidate_removed_member", m.email, {
          appTitle,
          memberName: m.name,
          hostName: targetMembers.find((h) => h.id === meeting.hostMemberId)?.name ?? "主催者",
          removedByName: requester?.name ?? "参加者",
          meetingTitle: meeting.title,
          removedDateText: dateText,
          meetingUrl: `${appUrl}/meetings/${id}`,
        }).catch(console.error)
      );
    }
  }

  const externalInvitees = await db.select().from(schema.meetingExternalInvitees)
    .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
  for (const ext of externalInvitees) {
    if (!ext.email) continue;
    mailPromises.push(
      mailer.send("meeting_candidate_removed_guest", ext.email, {
        appTitle,
        guestName: ext.name || "ゲスト",
        hostName: targetMembers.find((h) => h.id === meeting.hostMemberId)?.name ?? "主催者",
        removedByName: requester?.name ?? "参加者",
        meetingTitle: meeting.title,
        removedDateText: dateText,
        scheduleUrl: `${appUrl}/schedule/${ext.token}`,
      }).catch(console.error)
    );
  }

  c.executionCtx.waitUntil(Promise.all(mailPromises));

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/decline — このミーティングを辞退する
// ----------------------------------------------------------------
meetingRoutes.post("/:id/decline", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId === memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者はこのミーティングを辞退できません" } }, 403);
  }

  const existing = await db.select({ id: schema.meetingDeclines.id }).from(schema.meetingDeclines)
    .where(and(eq(schema.meetingDeclines.meetingId, id), eq(schema.meetingDeclines.memberId, memberId))).get();
  if (!existing) {
    await db.insert(schema.meetingDeclines).values({ id: newId(), meetingId: id, memberId, declinedAt: now });
  }
  // 既存の回答は辞退により意味を持たなくなるため削除（添えていた一言コメントも）
  await db.delete(schema.meetingResponses)
    .where(and(eq(schema.meetingResponses.meetingId, id), eq(schema.meetingResponses.memberId, memberId)));
  await deleteMemberComments(db, "meeting", id, [memberId]);

  const requester = await db.select({ name: schema.members.name }).from(schema.members)
    .where(eq(schema.members.id, memberId)).get();
  const host = await db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members)
    .where(eq(schema.members.id, meeting.hostMemberId)).get();
  await db.insert(schema.meetingNotifications).values({
    id: newId(),
    meetingId: id,
    memberId: meeting.hostMemberId,
    type: "declined",
    message: `${requester?.name ?? "メンバー"}さんが「${meeting.title}」を辞退しました`,
    readAt: null,
    createdAt: now,
  });
  if (host?.email) {
    const appTitle = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
    const appUrl = getFrontendUrl(c.env);
    c.executionCtx.waitUntil(
      new MailService(db, c.env).send("meeting_declined_host", host.email, {
        appTitle,
        hostName: host.name,
        declinedByName: requester?.name ?? "メンバー",
        meetingTitle: meeting.title,
        meetingUrl: `${appUrl}/meetings/${id}`,
      }).catch(console.error)
    );
  }

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// DELETE /api/meetings/:id/decline — 辞退を取り消す（やっぱり参加する）
// ----------------------------------------------------------------
meetingRoutes.delete("/:id/decline", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();

  const meeting = await db.select({ id: schema.meetings.id }).from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);

  await db.delete(schema.meetingDeclines)
    .where(and(eq(schema.meetingDeclines.meetingId, id), eq(schema.meetingDeclines.memberId, memberId)));

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/remind — 未回答者へリマインダーを送る（主催者のみ）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/remind", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみリマインダーを送信できます" } }, 403);
  }
  if (meeting.status !== "open") {
    return c.json({ error: { code: "meeting_closed", message: "このミーティングは既に締め切られています" } }, 400);
  }
  if (meeting.deadline != null && meeting.deadline < now) {
    return c.json({ error: { code: "deadline_passed", message: "回答受付は終了しています" } }, 400);
  }
  if (meeting.lastReminderSentAt != null && now - meeting.lastReminderSentAt < REMINDER_COOLDOWN_SECONDS) {
    const waitMinutes = Math.ceil((REMINDER_COOLDOWN_SECONDS - (now - meeting.lastReminderSentAt)) / 60);
    return c.json({
      error: {
        code: "reminder_cooldown",
        message: `リマインダーは前回送信から${Math.ceil(REMINDER_COOLDOWN_SECONDS / 3600)}時間は再送できません（あと約${waitMinutes}分）`,
      },
    }, 400);
  }

  const targetMembers = await getTargetMembers(db, meeting);
  const responses = await db.select({ memberId: schema.meetingResponses.memberId })
    .from(schema.meetingResponses)
    .where(and(eq(schema.meetingResponses.meetingId, id), isNotNull(schema.meetingResponses.memberId)))
    .all();
  const respondedIds = new Set(responses.map((r) => r.memberId).filter(Boolean) as string[]);
  const nonRespondents = targetMembers.filter((m) => m.id !== meeting.hostMemberId && !respondedIds.has(m.id));

  const externalInvitees = await db.select().from(schema.meetingExternalInvitees)
    .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
  const extResponses = await db.select({ externalInviteeId: schema.meetingResponses.externalInviteeId })
    .from(schema.meetingResponses)
    .where(and(eq(schema.meetingResponses.meetingId, id), isNotNull(schema.meetingResponses.externalInviteeId)))
    .all();
  const respondedExtIds = new Set(extResponses.map((r) => r.externalInviteeId).filter(Boolean) as string[]);
  const nonRespondentGuests = externalInvitees.filter((ext) => !respondedExtIds.has(ext.id));

  if (nonRespondents.length === 0 && nonRespondentGuests.length === 0) {
    return c.json({ data: { remindedCount: 0 }, message: "全員回答済みです" });
  }

  const host = await db.select({ name: schema.members.name }).from(schema.members)
    .where(eq(schema.members.id, meeting.hostMemberId)).get();
  const appTitle = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const appUrl = getFrontendUrl(c.env);
  const mailer = new MailService(db, c.env);
  const mailPromises: Promise<void>[] = [];

  for (const m of nonRespondents) {
    await db.insert(schema.meetingNotifications).values({
      id: newId(),
      meetingId: id,
      memberId: m.id,
      type: "reminder",
      message: `「${meeting.title}」の日程調整にまだご回答いただいていません。ご都合をお知らせください。`,
      readAt: null,
      createdAt: now,
    });
    if (m.email) {
      mailPromises.push(
        mailer.send("meeting_reminder_member", m.email, {
          appTitle,
          memberName: m.name,
          hostName: host?.name ?? "主催者",
          meetingTitle: meeting.title,
          meetingUrl: `${appUrl}/meetings/${id}`,
        }).catch(console.error)
      );
    }
  }

  for (const ext of nonRespondentGuests) {
    if (!ext.email) continue;
    mailPromises.push(
      mailer.send("meeting_reminder_guest", ext.email, {
        appTitle,
        guestName: ext.name || "ゲスト",
        hostName: host?.name ?? "主催者",
        meetingTitle: meeting.title,
        scheduleUrl: `${appUrl}/schedule/${ext.token}`,
      }).catch(console.error)
    );
  }

  await db.update(schema.meetings).set({ lastReminderSentAt: now }).where(eq(schema.meetings.id, id));

  c.executionCtx.waitUntil(Promise.all(mailPromises));

  return c.json({ data: { remindedCount: nonRespondents.length + nonRespondentGuests.length } });
});

// ----------------------------------------------------------------
// 共通：日程テキスト生成
// ----------------------------------------------------------------
function formatCandidateDateText(startsAt: number, endsAt: number | null, tz = "Asia/Tokyo"): string {
  const fmt = (ts: number) => new Intl.DateTimeFormat("ja-JP", {
    timeZone: tz,
    year: "numeric", month: "numeric", day: "numeric",
    weekday: "narrow", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(ts * 1000));

  const parts = fmt(startsAt);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const date = `${get("year")}年${get("month")}月${get("day")}日(${get("weekday")})`;
  const startT = `${get("hour")}:${get("minute")}`;

  if (endsAt) {
    const ep = fmt(endsAt);
    const eGet = (type: string) => ep.find((p) => p.type === type)?.value ?? "";
    return `${date} ${startT}〜${eGet("hour")}:${eGet("minute")}`;
  }
  return startT === "00:00" ? date : `${date} ${startT}`;
}

// 共通：ミーティングの対象メンバーをscope別に取得
async function getTargetMembers(db: ReturnType<typeof import("../db/index.ts").createDb>, meeting: { id: string; scope: string; teamId: string | null; collabTeamId?: string | null; hostMemberId: string }) {
  let result: Array<{ id: string; name: string; email: string | null }> = [];
  if (meeting.scope === "all") {
    result = await db
      .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
      .from(schema.members).where(eq(schema.members.status, "active")).all();
  } else if (meeting.scope === "team" && meeting.teamId) {
    const tms = await db.select({ memberId: schema.teamMembers.memberId }).from(schema.teamMembers)
      .where(eq(schema.teamMembers.teamId, meeting.teamId)).all();
    const ids = tms.map((r) => r.memberId);
    if (ids.length > 0) {
      result = await db
        .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
        .from(schema.members).where(and(inArray(schema.members.id, ids), eq(schema.members.status, "active"))).all();
    }
  } else if (meeting.scope === "collab_team" && meeting.collabTeamId) {
    const tms = await db.select({ memberId: schema.collabTeamMembers.memberId }).from(schema.collabTeamMembers)
      .where(and(eq(schema.collabTeamMembers.teamId, meeting.collabTeamId), eq(schema.collabTeamMembers.status, "active"))).all();
    const ids = tms.map((r) => r.memberId);
    if (ids.length > 0) {
      result = await db
        .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
        .from(schema.members).where(and(inArray(schema.members.id, ids), eq(schema.members.status, "active"))).all();
    }
  } else if (meeting.scope === "selected") {
    const inv = await db.select({ memberId: schema.meetingInvitees.memberId }).from(schema.meetingInvitees)
      .where(eq(schema.meetingInvitees.meetingId, meeting.id)).all();
    const ids = [...new Set([meeting.hostMemberId, ...inv.map((r) => r.memberId)])];
    result = await db
      .select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
      .from(schema.members).where(inArray(schema.members.id, ids)).all();
  }

  // 辞退済みメンバーは通知・回答対象から除外する（主催者は辞退できないため常に含まれる）
  const declines = await db.select({ memberId: schema.meetingDeclines.memberId })
    .from(schema.meetingDeclines).where(eq(schema.meetingDeclines.meetingId, meeting.id)).all();
  if (declines.length === 0) return result;
  const declinedIds = new Set(declines.map((d) => d.memberId));
  return result.filter((m) => !declinedIds.has(m.id));
}

// ----------------------------------------------------------------
// POST /api/meetings/:id/confirm-bulk — 複数の候補日をまとめて確定し、会議URLもまとめて設定する（主催者のみ）
//  body: {
//    candidateIds: string[],
//    conference?: {
//      mode: "none" | "same" | "per_day",       // none=URLなし／same=全日程で同じURL／per_day=日ごとに別のURL
//      type?: "manual" | "zoom" | "google_meet", // same: 手入力・Zoom・Google Meet ／ per_day: 手入力・Google Meet
//      url?: string,                             // same + manual
//      urls?: Record<candidateId, string>        // per_day + manual
//    }
//  }
//  通知は、確定した全日程と会議URLを1通にまとめて送る（日程・URLごとにメールは送らない）。
//  外部サービス（Zoom・Googleカレンダー）での会議URLの発行を先に行い、失敗した場合は何も確定しない。
// ----------------------------------------------------------------
type BulkConference = {
  mode: "none" | "same" | "per_day";
  type?: "manual" | "zoom" | "google_meet";
  url?: string;
  urls?: Record<string, string>;
};

meetingRoutes.post("/:id/confirm-bulk", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ日程を確定できます" } }, 403);
  if (meeting.status === "cancelled") return c.json({ error: { code: "invalid_status", message: "キャンセル済みのミーティングは変更できません" } }, 400);

  const body = await c.req.json<{ candidateIds?: string[]; conference?: BulkConference }>().catch(() => ({} as { candidateIds?: string[]; conference?: BulkConference }));
  const candidateIds = [...new Set(body.candidateIds ?? [])];
  if (candidateIds.length === 0) return c.json({ error: { code: "invalid_input", message: "確定する日程を選んでください" } }, 400);

  const allCandidates = await db.select().from(schema.meetingDateCandidates).where(eq(schema.meetingDateCandidates.meetingId, id)).all();
  const targets = candidateIds.map((cid) => allCandidates.find((cd) => cd.id === cid));
  if (targets.some((t) => !t)) return c.json({ error: { code: "invalid_input", message: "候補日が見つかりません" } }, 400);
  const selected = (targets as typeof allCandidates).sort((a, b) => a.startsAt - b.startsAt);
  const endOf = (cd: typeof allCandidates[number]) => cd.endsAt ?? cd.startsAt + 3600;

  // ---- 会議URLの検証と、外部サービスでの発行（DBを変える前に行う） ----
  const conf: BulkConference = body.conference ?? { mode: "none" };
  const urlByCandidate = new Map<string, string>();
  let sharedMeta: { conferenceUrl: string; conferenceMetaJson: string | null; calendarEventId: string | null } | null = null;
  // 招待文ごと貼り付けられても、URLの部分だけを使う
  const cleanUrl = (u: string | undefined): string | null => pickConferenceUrl(u);

  if (conf.mode === "same") {
    if (conf.type === "manual") {
      const sharedUrl = cleanUrl(conf.url);
      if (!sharedUrl) return c.json({ error: { code: "invalid_input", message: "会議URLは http:// または https:// で始めて入力してください" } }, 400);
      for (const cd of selected) urlByCandidate.set(cd.id, sharedUrl);
    } else if (conf.type === "zoom" || conf.type === "google_meet") {
      const available = await getAvailableConferenceTypes(db, memberId);
      if (!available.includes(conf.type)) return c.json({ error: { code: "not_connected", message: conf.type === "zoom" ? "Zoomと連携してください" : "Googleカレンダーと連携してください" } }, 400);
      sharedMeta = await createSharedSeriesConference(db, c.env, meeting.hostMemberId, conf.type, meeting.title, meeting.description ?? "", selected[0].startsAt, endOf(selected[0]));
      if (!sharedMeta) return c.json({ error: { code: "conference_error", message: "会議URLの発行に失敗しました。時間をおいて、もう一度お試しください" } }, 502);
      for (const cd of selected) urlByCandidate.set(cd.id, sharedMeta.conferenceUrl);
    } else {
      return c.json({ error: { code: "invalid_input", message: "会議URLの種類を選んでください" } }, 400);
    }
  } else if (conf.mode === "per_day") {
    if (conf.type === "manual") {
      for (const cd of selected) {
        const u = cleanUrl(conf.urls?.[cd.id]);
        if (!u) return c.json({ error: { code: "invalid_input", message: "すべての日程の会議URLを、http:// または https:// で始めて入力してください" } }, 400);
        urlByCandidate.set(cd.id, u);
      }
    } else if (conf.type === "google_meet") {
      const googleCred = await getValidGoogleAccessToken(db, memberId, c.env.SCHEDULER_TOKEN_KEY, c.env.GOOGLE_OAUTH_CLIENT_ID, c.env.GOOGLE_OAUTH_CLIENT_SECRET);
      if (googleCred.status === "not_connected") return c.json({ error: { code: "not_connected", message: "Googleカレンダーと連携してください" } }, 400);
      if (googleCred.status === "refresh_failed") return c.json({ error: { code: "calendar_unavailable", message: "Googleとの連携情報を一時的に取得できませんでした。少し時間をおいてから、もう一度お試しください。" } }, 503);
      const host = await db.select({ email: schema.members.email }).from(schema.members).where(eq(schema.members.id, memberId)).get();
      for (const cd of selected) {
        // この日用のブロック予定が既にあれば、Meet付きの予定に差し替える
        if (cd.calendarEventId) await deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, cd.calendarEventId);
        const r = await insertCalendarEvent({
          accessToken: googleCred.accessToken, calendarId: googleCred.calendarId,
          summary: meeting.title, description: meeting.description ?? "",
          startAtUtc: new Date(cd.startsAt * 1000).toISOString(), endAtUtc: new Date(endOf(cd) * 1000).toISOString(),
          attendeeEmails: host?.email ? [host.email] : [], requestId: `${id}-${cd.id}`, withMeet: true,
        });
        if (!r.meetUrl) return c.json({ error: { code: "google_error", message: "Google Meet URLの発行に失敗しました" } }, 502);
        urlByCandidate.set(cd.id, r.meetUrl);
        await db.update(schema.meetingDateCandidates).set({ calendarEventId: r.eventId ?? null }).where(eq(schema.meetingDateCandidates.id, cd.id));
        cd.calendarEventId = r.eventId ?? null;
      }
    } else {
      return c.json({ error: { code: "invalid_input", message: "日ごとに別のURLにする場合は、Google Meetの自動発行か、URLの手入力を選んでください" } }, 400);
    }
  }

  // 以前の会議ツール（Zoom／Meet用の予定）が残らないよう後始末する
  if (conf.mode !== "none" && meeting.conferenceType && meeting.conferenceType !== "manual") {
    const sameKind = (conf.mode === "same" && conf.type === meeting.conferenceType) || (conf.mode === "per_day" && conf.type === meeting.conferenceType && meeting.conferenceType === "google_meet");
    if (!sameKind) await cancelAutoConference(db, c.env, meeting.hostMemberId, meeting.conferenceType, meeting.conferenceMetaJson, meeting.calendarEventId).catch(console.error);
  }

  // ---- 確定の反映 ----
  const newlyConfirmed = selected.filter((cd) => cd.isConfirmed !== 1);
  await db.update(schema.meetingDateCandidates).set({ isConfirmed: 1 }).where(inArray(schema.meetingDateCandidates.id, selected.map((cd) => cd.id)));
  for (const cd of selected) {
    const url = urlByCandidate.get(cd.id);
    if (url) await db.update(schema.meetingDateCandidates).set({ conferenceUrl: url }).where(eq(schema.meetingDateCandidates.id, cd.id));
  }

  // 主催者のGoogleカレンダーに、確定した日をブロック予定として入れる（Meet付きで作成済みの日は除く）
  for (const cd of newlyConfirmed) {
    if (cd.calendarEventId) continue;
    const blocked = await blockHostCalendarForDate({
      db, env: c.env, hostMemberId: meeting.hostMemberId, summary: meeting.title,
      // 会議URLが決まっていれば、カレンダーの予定にも入れる（今回の設定 → 日程ごとの既存URL → ミーティングの会議URL の順）
      description: calendarDescription(meeting.description, urlByCandidate.get(cd.id) ?? cd.conferenceUrl ?? meeting.conferenceUrl),
      startAtUtc: new Date(cd.startsAt * 1000).toISOString(), endAtUtc: new Date(endOf(cd) * 1000).toISOString(),
      requestId: `${id}-${cd.id}`,
    });
    if (blocked.eventId) await db.update(schema.meetingDateCandidates).set({ calendarEventId: blocked.eventId }).where(eq(schema.meetingDateCandidates.id, cd.id));
  }

  const confirmedAll = (await db.select().from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.meetingId, id), eq(schema.meetingDateCandidates.isConfirmed, 1)))
    .orderBy(schema.meetingDateCandidates.startsAt).all());
  const firstUrl = urlByCandidate.get(selected[0].id) ?? meeting.conferenceUrl ?? null;
  const meetingUpdate: Partial<typeof schema.meetings.$inferInsert> = {
    status: "confirmed", confirmedCandidateId: confirmedAll[0]?.id ?? null, updatedAt: now,
  };
  if (conf.mode !== "none") {
    meetingUpdate.conferenceType = conf.type === "manual" ? "manual" : (conf.type as "zoom" | "google_meet");
    meetingUpdate.conferenceUrl = firstUrl;
    meetingUpdate.conferenceMetaJson = sharedMeta?.conferenceMetaJson ?? null;
    meetingUpdate.calendarEventId = sharedMeta?.calendarEventId ?? (conf.mode === "per_day" && conf.type === "google_meet" ? selected[0].calendarEventId ?? null : null);
  }
  await db.update(schema.meetings).set(meetingUpdate).where(eq(schema.meetings.id, id));
  // すでに確定済みだった日（カレンダーに予定がある日）にも、今回設定した会議URLを反映する
  if (conf.mode !== "none") c.executionCtx.waitUntil(refreshHostMeetingCalendarEvents(db, c.env, id));

  // ---- 通知：確定した全日程と会議URLを1通にまとめる ----
  const wasAlreadyConfirmed = meeting.status === "confirmed";
  const host = await db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, meeting.hostMemberId)).get();
  const hostName = host?.name ?? "主催者";
  const design = await db.select({ timezone: schema.cardDesigns.timezone, appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get();
  const tz = design?.timezone ?? "Asia/Tokyo";
  const appTitle = design?.appTitle ?? "白樺クエスト";
  const appUrl = getFrontendUrl(c.env);
  const block = formatScheduleBlock(
    selected.map((cd) => ({ startsAt: cd.startsAt, endsAt: cd.endsAt, url: urlByCandidate.get(cd.id) ?? cd.conferenceUrl })),
    tz, meeting.conferenceUrl
  );
  const firstText = block.count === 1 ? block.dateText : `${block.dateText.split("\n")[1]?.replace(/^・/, "") ?? ""}ほか`;
  const notifyMsg = block.count === 1
    ? (wasAlreadyConfirmed ? `「${meeting.title}」に${block.dateText}が追加されました` : `「${meeting.title}」の日程が${block.dateText}に確定しました`)
    : `「${meeting.title}」の日程が${block.count}日程に確定しました（${firstText}）${urlByCandidate.size > 0 ? "。会議URLも届いています" : ""}`;

  const targetMembers = await getTargetMembers(db, meeting);
  const mailer = new MailService(db, c.env);
  const mails: Promise<void>[] = [];
  for (const m of targetMembers.filter((x) => x.id !== meeting.hostMemberId)) {
    await db.insert(schema.meetingNotifications).values({ id: newId(), meetingId: id, memberId: m.id, type: "confirmed", message: notifyMsg, readAt: null, createdAt: now });
    if (m.email) {
      mails.push(mailer.send("meeting_confirmed_member", m.email, {
        appTitle, memberName: m.name, meetingTitle: meeting.title, hostName,
        confirmedDate: block.dateText, urlPendingNote: block.urlText, meetingUrl: `${appUrl}/meetings/${id}`,
      }).catch(console.error));
    }
  }
  if (host?.email) {
    mails.push(mailer.send("meeting_confirmed_member", host.email, {
      appTitle, memberName: hostName, meetingTitle: meeting.title, hostName,
      confirmedDate: block.dateText, urlPendingNote: block.urlText, meetingUrl: `${appUrl}/meetings/${id}`,
    }).catch(console.error));
  }
  const extInvitees = await db.select().from(schema.meetingExternalInvitees).where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
  for (const ext of extInvitees) {
    if (ext.email && ext.name) {
      mails.push(mailer.send("meeting_confirmed_guest", ext.email, {
        appTitle, guestName: ext.name, meetingTitle: meeting.title, hostName,
        confirmedDate: block.dateText, urlPendingNote: block.urlText, scheduleUrl: `${appUrl}/schedule/${ext.token}`,
      }).catch(console.error));
    }
  }
  c.executionCtx.waitUntil(Promise.all(mails));

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true, confirmedCount: selected.length, mailCount: mails.length });
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/confirm — 日程確定トグル（主催者のみ）複数日程対応
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/confirm", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ日程を確定できます" } }, 403);
  }
  if (meeting.status === "cancelled") {
    return c.json({ error: { code: "invalid_status", message: "キャンセル済みのミーティングは変更できません" } }, 400);
  }

  const { candidateId, deferNotification } = await c.req.json<{ candidateId: string; deferNotification?: boolean }>();
  const candidate = await db
    .select().from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.id, candidateId), eq(schema.meetingDateCandidates.meetingId, id)))
    .get();
  if (!candidate) {
    return c.json({ error: { code: "invalid_input", message: "候補日が見つかりません" } }, 400);
  }

  // is_confirmed をトグル
  const wasConfirmed = candidate.isConfirmed === 1;
  const newValue = wasConfirmed ? 0 : 1;
  await db.update(schema.meetingDateCandidates)
    .set({ isConfirmed: newValue })
    .where(eq(schema.meetingDateCandidates.id, candidateId));

  // 日程確定時は、会議ツールの種類（手入力・Zoom・Google Meet）に関わらず、主催者のGoogleカレンダーに
  // 予定をブロックしておく（連携していなければ何もしない）。これまで日程確定だけではカレンダーに
  // 何も記録されず、他の予定とのダブルブッキングに気づけない危険があったため。
  if (newValue === 1 && !candidate.calendarEventId) {
    const blocked = await blockHostCalendarForDate({
      db, env: c.env, hostMemberId: meeting.hostMemberId,
      summary: meeting.title, description: calendarDescription(meeting.description, candidate.conferenceUrl ?? meeting.conferenceUrl),
      startAtUtc: new Date(candidate.startsAt * 1000).toISOString(),
      endAtUtc: new Date((candidate.endsAt ?? candidate.startsAt + 3600) * 1000).toISOString(),
      requestId: `${id}-${candidateId}`,
    });
    if (blocked.eventId) {
      await db.update(schema.meetingDateCandidates)
        .set({ calendarEventId: blocked.eventId })
        .where(eq(schema.meetingDateCandidates.id, candidateId));
    }
  } else if (newValue === 0 && candidate.calendarEventId) {
    await deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, candidate.calendarEventId);
    await db.update(schema.meetingDateCandidates)
      .set({ calendarEventId: null })
      .where(eq(schema.meetingDateCandidates.id, candidateId));
  }

  // 確定済み候補日を最新取得（最も早い日時順）
  const confirmedCandidates = await db
    .select()
    .from(schema.meetingDateCandidates)
    .where(and(
      eq(schema.meetingDateCandidates.meetingId, id),
      eq(schema.meetingDateCandidates.isConfirmed, 1)
    ))
    .orderBy(schema.meetingDateCandidates.startsAt)
    .all();

  const newStatus = confirmedCandidates.length > 0 ? "confirmed" : "open";
  const newConfirmedCandidateId = confirmedCandidates[0]?.id ?? null;

  await db.update(schema.meetings)
    .set({ status: newStatus, confirmedCandidateId: newConfirmedCandidateId, updatedAt: now })
    .where(eq(schema.meetings.id, id));

  // 確定に追加した場合のみ通知（deferNotification=true の場合は通知を後回し）
  if (newValue === 1 && !deferNotification) {
    const wasAlreadyConfirmed = meeting.status === "confirmed";
    const host = await db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members)
      .where(eq(schema.members.id, meeting.hostMemberId)).get();
    const hostName = host?.name ?? "主催者";
    const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    const confirmedDateText = formatCandidateDateText(candidate.startsAt, candidate.endsAt, systemTz);
    const appUrl = getFrontendUrl(c.env);
    const appTitleConf = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
    const mailerConf = new MailService(db, c.env);
    // すでに会議URLが設定済み（手動入力・自動発行いずれも）の場合は「別途お知らせします」を出さない
    const urlPendingNote = meeting.conferenceUrl ? "" : "📹 会議URLは別途お知らせします";
    // パワーチーム・ゆるいチームのミーティングなら、前回までの未完了アクションがあることを
    // 通知に一言添える（詳細はミーティング画面で確認できる）
    let teamActionNote = "";
    if (meeting.collabTeamId) {
      const pendingCount = await db.select({ id: schema.collabTeamActionItems.id }).from(schema.collabTeamActionItems)
        .where(and(eq(schema.collabTeamActionItems.teamId, meeting.collabTeamId), eq(schema.collabTeamActionItems.completed, 0)))
        .all().then((rows) => rows.length);
      if (pendingCount > 0) teamActionNote = `\n📋 前回までの未完了アクションが${pendingCount}件あります`;
    }

    const notifyMsg = (wasAlreadyConfirmed
      ? `「${meeting.title}」に${confirmedDateText}が追加されました`
      : `「${meeting.title}」の日程が${confirmedDateText}に確定しました`) + teamActionNote;

    const targetMembers = await getTargetMembers(db, meeting);
    const notifyMembers = targetMembers.filter((m) => m.id !== meeting.hostMemberId);
    const confirmMailPromises: Promise<void>[] = [];

    for (const m of notifyMembers) {
      await db.insert(schema.meetingNotifications).values({
        id: newId(),
        meetingId: id,
        memberId: m.id,
        type: "confirmed",
        message: notifyMsg,
        readAt: null,
        createdAt: now,
      });
      if (m.email) {
        confirmMailPromises.push(
          mailerConf.send("meeting_confirmed_member", m.email, {
            appTitle: appTitleConf, memberName: m.name, meetingTitle: meeting.title,
            hostName, confirmedDate: confirmedDateText, urlPendingNote,
            meetingUrl: `${appUrl}/meetings/${id}`,
          }).catch(console.error)
        );
      }
    }

    // 主催者本人にも確定メールを送信（操作確認のため）
    if (host?.email) {
      confirmMailPromises.push(
        mailerConf.send("meeting_confirmed_member", host.email, {
          appTitle: appTitleConf, memberName: hostName, meetingTitle: meeting.title,
          hostName, confirmedDate: confirmedDateText, urlPendingNote,
          meetingUrl: `${appUrl}/meetings/${id}`,
        }).catch(console.error)
      );
    }

    const extInvitees = await db.select().from(schema.meetingExternalInvitees)
      .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
    for (const ext of extInvitees) {
      if (ext.email && ext.name) {
        confirmMailPromises.push(
          mailerConf.send("meeting_confirmed_guest", ext.email, {
            appTitle: appTitleConf, guestName: ext.name, meetingTitle: meeting.title,
            hostName, confirmedDate: confirmedDateText, urlPendingNote,
            scheduleUrl: `${appUrl}/schedule/${ext.token}`,
          }).catch(console.error)
        );
      }
    }
    // waitUntil でレスポンス後もメール送信を完走させる
    c.executionCtx.waitUntil(Promise.all(confirmMailPromises));
  }

  // 招待された人（連携済み）のGoogleカレンダーにも予定を登録・更新・削除する
  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true, confirmed: newValue === 1 });
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/reschedule — 確定済み日時（候補1件のみ）を変更する（主催者のみ）
// 定例会（meeting_series）から生成された1回だけの日時変更・シリーズ全体には影響しない用途を想定。
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/reschedule", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ日時を変更できます" } }, 403);
  }
  if (meeting.status !== "confirmed" || !meeting.confirmedCandidateId) {
    return c.json({ error: { code: "invalid_status", message: "確定済みのミーティングのみ日時を変更できます" } }, 400);
  }

  const body = await c.req.json<{ startsAt: number; endsAt?: number }>();
  if (body.startsAt) body.endsAt = candidateEndSeconds(body.startsAt, body.endsAt) ?? undefined; // 極端に長い候補は60分にする
  if (!body.startsAt || body.startsAt < now) {
    return c.json({ error: { code: "invalid_input", message: "未来の日時を指定してください" } }, 400);
  }

  const confirmedCandidateBefore = await db.select().from(schema.meetingDateCandidates)
    .where(eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId)).get();

  await db.update(schema.meetingDateCandidates)
    .set({ startsAt: body.startsAt, endsAt: body.endsAt ?? null })
    .where(eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId));

  // カレンダーのブロック予定を新しい日時に合わせて作り直す（Google Meetの場合は下の会議URL再発行処理が
  // 会議イベントとして作り直すため、ここでは対象外にする＝二重に予定が入るのを防ぐ）
  if (confirmedCandidateBefore?.calendarEventId) {
    await deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, confirmedCandidateBefore.calendarEventId);
    await db.update(schema.meetingDateCandidates)
      .set({ calendarEventId: null })
      .where(eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId));
  }
  // 会議URLが自動発行済みだった場合、古いURLをキャンセルして新しい日時で発行し直す
  let regeneratedConferenceUrl: string | null = null;
  if (meeting.conferenceType === "zoom" || meeting.conferenceType === "google_meet") {
    await cancelAutoConference(db, c.env, meeting.hostMemberId, meeting.conferenceType, meeting.conferenceMetaJson, meeting.calendarEventId);
    const conf = await autoCreateConferenceForOccurrence(
      db, c.env, meeting.hostMemberId, meeting.conferenceType,
      meeting.title, meeting.description ?? "", body.startsAt, body.endsAt ?? null
    );
    await db.update(schema.meetings).set({
      conferenceType: conf?.conferenceType ?? "manual",
      conferenceUrl: conf?.conferenceUrl ?? null,
      conferenceMetaJson: conf?.conferenceMetaJson ?? null,
      calendarEventId: conf?.calendarEventId ?? null,
      updatedAt: now,
    }).where(eq(schema.meetings.id, id));
    await db.update(schema.meetingDateCandidates)
      .set({ conferenceUrl: conf?.conferenceUrl ?? null })
      .where(eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId));
    regeneratedConferenceUrl = conf?.conferenceUrl ?? null;
  } else {
    await db.update(schema.meetings).set({ updatedAt: now }).where(eq(schema.meetings.id, id));
  }

  // カレンダーのブロック予定を、新しい日時で作り直す。会議URL（手入力・再発行したZoom）も予定に入れるため、URLが決まった後に作る
  // （Google Meetの場合は、上の再発行処理が会議の予定として作り直しているので対象外＝二重に予定が入るのを防ぐ）
  if (meeting.conferenceType !== "google_meet") {
    // Zoomは再発行した新しいURLだけを使う（発行に失敗したときに、取り消した古いURLを予定へ入れない）
    const urlForBlock = meeting.conferenceType === "zoom"
      ? regeneratedConferenceUrl
      : (confirmedCandidateBefore?.conferenceUrl ?? meeting.conferenceUrl);
    const rescheduledBlock = await blockHostCalendarForDate({
      db, env: c.env, hostMemberId: meeting.hostMemberId,
      summary: meeting.title, description: calendarDescription(meeting.description, urlForBlock),
      startAtUtc: new Date(body.startsAt * 1000).toISOString(),
      endAtUtc: new Date((body.endsAt ?? body.startsAt + 3600) * 1000).toISOString(),
      requestId: `${id}-${meeting.confirmedCandidateId}-${now}`,
    });
    if (rescheduledBlock.eventId) {
      await db.update(schema.meetingDateCandidates)
        .set({ calendarEventId: rescheduledBlock.eventId })
        .where(eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId));
    }
  }

  // 日時変更を通知
  const host = await db.select({ name: schema.members.name }).from(schema.members).where(eq(schema.members.id, meeting.hostMemberId)).get();
  const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
  const newDateText = formatCandidateDateText(body.startsAt, body.endsAt ?? null, systemTz);
  const appUrl = getFrontendUrl(c.env);
  const appTitleResched = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const mailerResched = new MailService(db, c.env);
  const targetMembers = await getTargetMembers(db, meeting);
  const notifyMembers = targetMembers.filter((m) => m.id !== meeting.hostMemberId);
  const notifyMsg = `「${meeting.title}」の日時が${newDateText}に変更されました${regeneratedConferenceUrl ? "（会議URLも新しく発行されました）" : ""}`;
  const reschedMailPromises: Promise<void>[] = [];
  for (const m of notifyMembers) {
    await db.insert(schema.meetingNotifications).values({
      id: newId(), meetingId: id, memberId: m.id, type: "details_updated", message: notifyMsg, readAt: null, createdAt: now,
    });
    if (m.email) {
      reschedMailPromises.push(
        mailerResched.send("meeting_confirmed_member", m.email, {
          appTitle: appTitleResched, memberName: m.name, meetingTitle: meeting.title,
          hostName: host?.name ?? "主催者", confirmedDate: newDateText, urlPendingNote: "",
          meetingUrl: `${appUrl}/meetings/${id}`,
        }).catch(console.error)
      );
    }
  }
  c.executionCtx.waitUntil(Promise.all(reschedMailPromises));

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/schedule-changes — 確定後の日程変更（中止・日時変更・追加）をまとめて行う（主催者のみ）
//  body: { cancel?: string[], reschedule?: [{ candidateId, startsAt, endsAt? }], add?: [{ startsAt, endsAt? }], preview?: boolean }
//  preview=true のときは、何も変えずに、連絡する人数だけを返す。
//  連絡メールは、1人に1通にまとめて送る（services/meeting-schedule-change.ts）。
// ----------------------------------------------------------------
meetingRoutes.post("/:id/schedule-changes", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ日程を変更できます" } }, 403);

  const body = await c.req.json<ScheduleChangeInput & { preview?: boolean }>().catch(() => ({} as ScheduleChangeInput & { preview?: boolean }));
  const design = await db.select({ timezone: schema.cardDesigns.timezone, appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get();
  const result = await runScheduleChange({
    db, env: c.env, ctx: c.executionCtx, meeting,
    input: { cancel: body.cancel, reschedule: body.reschedule, add: body.add },
    targets: await getTargetMembers(db, meeting),
    preview: body.preview === true,
    tz: design?.timezone ?? "Asia/Tokyo",
    appTitle: design?.appTitle ?? "白樺クエスト",
    appUrl: getFrontendUrl(c.env),
    formatRange: formatCandidateDateText,
  });
  if (!result.ok) return c.json({ error: { code: result.code, message: result.message } }, result.status);
  return c.json({ ok: true, preview: body.preview === true, summary: result.summary });
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/conference — 会議URL設定（主催者のみ）
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/conference", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ会議URLを設定できます" } }, 403);
  }
  if (meeting.status === "cancelled") {
    return c.json({ error: { code: "invalid_status", message: "キャンセル済みのミーティングは変更できません" } }, 400);
  }

  const body = await c.req.json<{ type: "manual" | "google_meet" | "zoom"; url?: string; justConfirmed?: boolean }>();
  const justConfirmed = body.justConfirmed ?? false;

  // 会議ツールを切り替える場合、以前の会議（Zoomミーティング／Googleカレンダー予定）が
  // 残ったままにならないよう、新しい設定を行う前に必ず後始末する
  if (meeting.conferenceType && meeting.conferenceType !== "manual" && meeting.conferenceType !== body.type) {
    await cancelAutoConference(db, c.env, meeting.hostMemberId, meeting.conferenceType, meeting.conferenceMetaJson, meeting.calendarEventId);
    if (meeting.conferenceType === "google_meet") {
      // meetings.calendarEventId は先頭の確定候補分のみを指すため、複数日を同時確定している
      // 場合に備えて候補ごとの calendarEventId も個別に後始末する
      const priorBlockedCandidates = await db
        .select({ id: schema.meetingDateCandidates.id, calendarEventId: schema.meetingDateCandidates.calendarEventId })
        .from(schema.meetingDateCandidates)
        .where(and(eq(schema.meetingDateCandidates.meetingId, id), isNotNull(schema.meetingDateCandidates.calendarEventId)))
        .all();
      await Promise.all(priorBlockedCandidates.map((cd) => deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, cd.calendarEventId!)));
      if (priorBlockedCandidates.length > 0) {
        await db.update(schema.meetingDateCandidates)
          .set({ calendarEventId: null })
          .where(eq(schema.meetingDateCandidates.meetingId, id));
      }
    }
  }

  const appUrl = getFrontendUrl(c.env);
  const appTitleConf2 = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const mailerConf2 = new MailService(db, c.env);

  // 会議URL設定後に通知を送るヘルパー
  const sendConferenceNotifications = async (conferenceUrl: string, conferenceType: string) => {
    if (meeting.status !== "confirmed") return;
    const systemTz = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    const allCands = await db.select().from(schema.meetingDateCandidates)
      .where(eq(schema.meetingDateCandidates.meetingId, id)).all();
    let confCands = allCands.filter((cd) => cd.isConfirmed === 1).sort((a, b) => a.startsAt - b.startsAt);
    if (confCands.length === 0 && meeting.confirmedCandidateId) {
      const legacy = allCands.find((cd) => cd.id === meeting.confirmedCandidateId);
      if (legacy) confCands = [legacy];
    }
    const dateText = confCands.length > 0
      ? formatCandidateDateText(confCands[0].startsAt, confCands[0].endsAt, systemTz)
      : "（日程未定）";
    const hostMember = await db.select({ name: schema.members.name, email: schema.members.email })
      .from(schema.members).where(eq(schema.members.id, meeting.hostMemberId)).get();
    const hostName = hostMember?.name ?? "主催者";
    const notifyMsg = justConfirmed
      ? `「${meeting.title}」の日程が${dateText}に確定しました。会議URLも届いています`
      : `「${meeting.title}」の会議URLが設定されました（${dateText}）`;
    const typeLabel = conferenceType === "google_meet" ? "Google Meet" : conferenceType === "zoom" ? "Zoom" : "オンライン会議";
    const subjectAction = justConfirmed ? "日程が確定し、会議URLが届きました — " : "会議URLが届きました — ";
    const confirmHeading = justConfirmed ? "日程確定 ＆ 会議URL" : "会議URLのお知らせ";
    const confirmIntro = justConfirmed
      ? `「${meeting.title}」の日程が確定し、会議URLが発行されました！`
      : `「${meeting.title}」の会議URLが設定されました。`;

    const targetMembers = await getTargetMembers(db, meeting);
    const targetMemberIdSet = new Set(targetMembers.map((m) => m.id));
    const conferenceMailPromises: Promise<void>[] = [];
    for (const m of targetMembers) {
      await db.insert(schema.meetingNotifications).values({
        id: newId(),
        meetingId: id,
        memberId: m.id,
        type: "conference_url_set",
        message: notifyMsg,
        readAt: null,
        createdAt: now,
      });
      if (m.email) {
        conferenceMailPromises.push(
          mailerConf2.send("meeting_conference_member", m.email, {
            appTitle: appTitleConf2, memberName: m.name, meetingTitle: meeting.title,
            hostName, confirmedDate: dateText, conferenceUrl, conferenceType: typeLabel,
            subjectAction, confirmHeading, confirmIntro,
            meetingUrl: `${appUrl}/meetings/${id}`,
          }).catch(console.error)
        );
      }
    }
    // チームスコープ等でホストがtargetMembersに含まれない場合でも必ずメール送信
    if (!targetMemberIdSet.has(meeting.hostMemberId) && hostMember?.email) {
      conferenceMailPromises.push(
        mailerConf2.send("meeting_conference_member", hostMember.email, {
          appTitle: appTitleConf2, memberName: hostName, meetingTitle: meeting.title,
          hostName, confirmedDate: dateText, conferenceUrl, conferenceType: typeLabel,
          subjectAction, confirmHeading, confirmIntro,
          meetingUrl: `${appUrl}/meetings/${id}`,
        }).catch(console.error)
      );
    }

    const extInvitees = await db.select().from(schema.meetingExternalInvitees)
      .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();
    for (const ext of extInvitees) {
      if (ext.email && ext.name) {
        conferenceMailPromises.push(
          mailerConf2.send("meeting_conference_guest", ext.email, {
            appTitle: appTitleConf2, guestName: ext.name, meetingTitle: meeting.title,
            hostName, confirmedDate: dateText, conferenceUrl, conferenceType: typeLabel,
            subjectAction, confirmHeading, confirmIntro,
            scheduleUrl: `${appUrl}/schedule/${ext.token}`,
          }).catch(console.error)
        );
      }
    }
    // ここで待つことで、呼び出し側の waitUntil がメール送信の完了を正しく待てるようにする
    await Promise.all(conferenceMailPromises);
  };

  if (body.type === "manual") {
    if (!body.url?.trim()) {
      return c.json({ error: { code: "invalid_input", message: "会議URLを入力してください" } }, 400);
    }
    // 招待文ごと貼り付けられても、URLの部分だけを使う
    const url = pickConferenceUrl(body.url);
    if (!url) {
      return c.json({ error: { code: "invalid_input", message: "URLは http:// または https:// で始めてください" } }, 400);
    }
    await db.update(schema.meetings)
      .set({ conferenceType: "manual", conferenceUrl: url, conferenceMetaJson: null, calendarEventId: null, updatedAt: now })
      .where(eq(schema.meetings.id, id));
    // 画面には、確定した日程ごとの会議URLが表示される。meetings だけに保存すると、メールには届くのに画面に出なくなる
    const confirmedForUrl = await db.select({ id: schema.meetingDateCandidates.id }).from(schema.meetingDateCandidates)
      .where(and(
        eq(schema.meetingDateCandidates.meetingId, id),
        or(eq(schema.meetingDateCandidates.isConfirmed, 1), eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId ?? "")),
      )).all();
    if (confirmedForUrl.length > 0) {
      await db.update(schema.meetingDateCandidates).set({ conferenceUrl: url })
        .where(inArray(schema.meetingDateCandidates.id, confirmedForUrl.map((cd) => cd.id)));
    }
    c.executionCtx.waitUntil(sendConferenceNotifications(url, "manual").catch(console.error));
    // 主催者のカレンダーにある予定と、招待された人のカレンダーの予定にも、会議URLを入れる
    c.executionCtx.waitUntil(refreshHostMeetingCalendarEvents(db, c.env, id));
    queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
    return c.json({ data: { conferenceType: "manual", conferenceUrl: url } });
  }

  // 確定済み日程の時間を会議作成の開始・終了時刻として使う
  const candidates = await db.select().from(schema.meetingDateCandidates)
    .where(eq(schema.meetingDateCandidates.meetingId, id)).all();
  let confirmedCandidates = candidates.filter((cd) => cd.isConfirmed === 1).sort((a, b) => a.startsAt - b.startsAt);
  if (confirmedCandidates.length === 0 && meeting.confirmedCandidateId) {
    const legacy = candidates.find((cd) => cd.id === meeting.confirmedCandidateId);
    if (legacy) confirmedCandidates = [legacy];
  }
  const candidate = confirmedCandidates[0];
  if (!candidate) {
    return c.json({ error: { code: "not_confirmed", message: "先に日程を確定してください" } }, 400);
  }
  const startAtUtc = new Date(candidate.startsAt * 1000).toISOString();
  const endAtUtc = new Date((candidate.endsAt ?? candidate.startsAt + 3600) * 1000).toISOString();

  if (body.type === "zoom") {
    const zoomCred = await getValidZoomAccessToken(db, memberId, c.env.SCHEDULER_TOKEN_KEY, c.env.ZOOM_CLIENT_ID, c.env.ZOOM_CLIENT_SECRET);
    if (!zoomCred) {
      return c.json({ error: { code: "not_connected", message: "Zoomと連携してください" } }, 400);
    }
    const durationMin = Math.max(15, Math.round((new Date(endAtUtc).getTime() - new Date(startAtUtc).getTime()) / 60_000));
    const result = await createZoomMeeting(zoomCred.accessToken, meeting.title, startAtUtc, durationMin, meeting.description ?? "");
    if (!result) {
      return c.json({ error: { code: "zoom_error", message: "Zoomミーティングの作成に失敗しました" } }, 502);
    }
    // 全確定日程に同じ Zoom URL を設定
    for (const cd of confirmedCandidates) {
      await db.update(schema.meetingDateCandidates)
        .set({ conferenceUrl: result.joinUrl })
        .where(eq(schema.meetingDateCandidates.id, cd.id));
    }
    await db.update(schema.meetings)
      .set({
        conferenceType: "zoom",
        conferenceUrl: result.joinUrl,
        conferenceMetaJson: JSON.stringify({ meetingId: result.meetingId }),
        calendarEventId: null,
        updatedAt: now,
      })
      .where(eq(schema.meetings.id, id));
    c.executionCtx.waitUntil(sendConferenceNotifications(result.joinUrl, "zoom").catch(console.error));
    c.executionCtx.waitUntil(refreshHostMeetingCalendarEvents(db, c.env, id));
    queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
    return c.json({ data: { conferenceType: "zoom", conferenceUrl: result.joinUrl } });
  }

  if (body.type === "google_meet") {
    const googleCred = await getValidGoogleAccessToken(db, memberId, c.env.SCHEDULER_TOKEN_KEY, c.env.GOOGLE_OAUTH_CLIENT_ID, c.env.GOOGLE_OAUTH_CLIENT_SECRET);
    if (googleCred.status === "not_connected") {
      return c.json({ error: { code: "not_connected", message: "Googleカレンダーと連携してください" } }, 400);
    }
    if (googleCred.status === "refresh_failed") {
      return c.json({ error: { code: "calendar_unavailable", message: "Googleとの連携情報を一時的に取得できませんでした。少し時間をおいてから、もう一度お試しください。" } }, 503);
    }
    const host = await db.select({ email: schema.members.email }).from(schema.members)
      .where(eq(schema.members.id, memberId)).get();

    // 確定日程ごとに別々のカレンダーイベント（Meet URL）を作成
    let firstMeetUrl: string | null = null;
    let firstCalendarEventId: string | null = null;
    for (const cd of confirmedCandidates) {
      // 既にこの候補日用のブロック予定（手入力・Zoom確定時などに作成した分）があれば、
      // Meet付きの予定に差し替えるので先に削除しておく（同じ枠に予定が二重に入るのを防ぐ）
      if (cd.calendarEventId) {
        await deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, cd.calendarEventId);
      }
      const cdStartUtc = new Date(cd.startsAt * 1000).toISOString();
      const cdEndUtc = new Date((cd.endsAt ?? cd.startsAt + 3600) * 1000).toISOString();
      const result = await insertCalendarEvent({
        accessToken: googleCred.accessToken,
        calendarId: googleCred.calendarId,
        summary: meeting.title,
        description: meeting.description ?? "",
        startAtUtc: cdStartUtc,
        endAtUtc: cdEndUtc,
        attendeeEmails: host?.email ? [host.email] : [],
        requestId: `${id}-${cd.id}`,
        withMeet: true,
      });
      await db.update(schema.meetingDateCandidates)
        .set({ conferenceUrl: result.meetUrl ?? cd.conferenceUrl, calendarEventId: result.eventId ?? null })
        .where(eq(schema.meetingDateCandidates.id, cd.id));
      if (result.meetUrl && !firstMeetUrl) {
        firstMeetUrl = result.meetUrl;
        firstCalendarEventId = result.eventId ?? null;
      }
    }

    if (!firstMeetUrl) {
      return c.json({ error: { code: "google_error", message: "Google Meet URLの発行に失敗しました" } }, 502);
    }
    await db.update(schema.meetings)
      .set({
        conferenceType: "google_meet",
        conferenceUrl: firstMeetUrl,
        conferenceMetaJson: null,
        calendarEventId: firstCalendarEventId,
        updatedAt: now,
      })
      .where(eq(schema.meetings.id, id));
    c.executionCtx.waitUntil(sendConferenceNotifications(firstMeetUrl, "google_meet").catch(console.error));
    queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
    return c.json({ data: { conferenceType: "google_meet", conferenceUrl: firstMeetUrl } });
  }

  return c.json({ error: { code: "invalid_input", message: "不正な会議ツール種別です" } }, 400);
});

// ----------------------------------------------------------------
// DELETE /api/meetings/:id — キャンセル（主催者のみ）
// ----------------------------------------------------------------
meetingRoutes.delete("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみキャンセルできます" } }, 403);
  }

  await db
    .update(schema.meetings)
    .set({ status: "cancelled", updatedAt: now })
    .where(eq(schema.meetings.id, id));

  if (meeting.conferenceType === "zoom" || meeting.conferenceType === "google_meet") {
    c.executionCtx.waitUntil(
      cancelAutoConference(db, c.env, meeting.hostMemberId, meeting.conferenceType, meeting.conferenceMetaJson, meeting.calendarEventId)
    );
  }

  // 確定していた日程のカレンダーブロック予定も削除する
  const blockedCandidates = await db.select({ id: schema.meetingDateCandidates.id, calendarEventId: schema.meetingDateCandidates.calendarEventId })
    .from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.meetingId, id), isNotNull(schema.meetingDateCandidates.calendarEventId)))
    .all();
  if (blockedCandidates.length > 0) {
    c.executionCtx.waitUntil(Promise.all(blockedCandidates.map((cd) =>
      deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, cd.calendarEventId!)
    )));
    await db.update(schema.meetingDateCandidates)
      .set({ calendarEventId: null })
      .where(inArray(schema.meetingDateCandidates.id, blockedCandidates.map((cd) => cd.id)));
  }

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// DELETE /api/meetings/:id/delete — 完全削除（主催者のみ）
// ----------------------------------------------------------------
meetingRoutes.delete("/:id/delete", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();

  const meeting = await db.select({
    hostMemberId: schema.meetings.hostMemberId,
    conferenceType: schema.meetings.conferenceType,
    conferenceMetaJson: schema.meetings.conferenceMetaJson,
    calendarEventId: schema.meetings.calendarEventId,
  }).from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ削除できます" } }, 403);
  }

  // 会議（Zoomミーティング／Googleカレンダー予定）・カレンダーブロック予定を
  // 削除してから、関連レコードをカスケード削除する
  c.executionCtx.waitUntil(
    cancelAutoConference(db, c.env, meeting.hostMemberId, meeting.conferenceType, meeting.conferenceMetaJson, meeting.calendarEventId)
  );
  const blockedCandidatesForDelete = await db.select({ calendarEventId: schema.meetingDateCandidates.calendarEventId })
    .from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.meetingId, id), isNotNull(schema.meetingDateCandidates.calendarEventId)))
    .all();
  if (blockedCandidatesForDelete.length > 0) {
    c.executionCtx.waitUntil(Promise.all(blockedCandidatesForDelete.map((cd) =>
      deleteHostCalendarEvent(db, c.env, meeting.hostMemberId, cd.calendarEventId!)
    )));
  }

  await db.delete(schema.meetingResponses).where(eq(schema.meetingResponses.meetingId, id));
  await deleteResponseCommentsForTargets(db, "meeting", [id]);
  await db.delete(schema.meetingAttendances).where(eq(schema.meetingAttendances.meetingId, id));
  await db.delete(schema.meetingNotifications).where(eq(schema.meetingNotifications.meetingId, id));
  await db.delete(schema.meetingDateCandidates).where(eq(schema.meetingDateCandidates.meetingId, id));
  await db.delete(schema.meetingInvitees).where(eq(schema.meetingInvitees.meetingId, id));
  await db.delete(schema.meetingExternalInvitees).where(eq(schema.meetingExternalInvitees.meetingId, id));
  await deleteOwnerAttachments(db, c.env.R2, "meeting", id);
  await db.delete(schema.meetings).where(eq(schema.meetings.id, id));

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/invite — 共有招待URL発行（同一トークンを冪等に返す）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/invite", async (c) => {
  const db = createDb(c.env.DB);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db
    .select({ id: schema.meetings.id, inviteToken: schema.meetings.inviteToken })
    .from(schema.meetings)
    .where(eq(schema.meetings.id, id))
    .get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);

  // 既存トークンがあれば再利用（冪等）
  if (meeting.inviteToken) {
    return c.json({ data: { inviteToken: meeting.inviteToken } });
  }

  const inviteToken = generateRawToken();
  await db.update(schema.meetings)
    .set({ inviteToken, updatedAt: now })
    .where(eq(schema.meetings.id, id));

  return c.json({ data: { inviteToken } }, 201);
});

// POST /api/meetings/:id/external — 外部招待URLを生成（後方互換で残す）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/external", async (c) => {
  const db = createDb(c.env.DB);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);

  const token = generateRawToken();
  const inviteeId = newId();

  await db.insert(schema.meetingExternalInvitees).values({
    id: inviteeId,
    meetingId: id,
    name: "",
    email: null,
    token,
    createdAt: now,
  });

  return c.json({ data: { id: inviteeId, token } }, 201);
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/description — 詳細情報更新（主催者のみ）
//   notify=true のときだけ、対象メンバー・外部ゲストへアプリ内通知とメールを送る（既定は通知しない）
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/description", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ詳細を更新できます" } }, 403);
  }

  const patchBody = await c.req.json<{ description?: string; descriptionDoc?: unknown; notify?: boolean }>();
  const shouldNotify = patchBody.notify === true;
  const resolvedDesc = resolveDescriptionInput(patchBody);
  if (!resolvedDesc.ok) return c.json({ error: { code: "invalid_input", message: resolvedDesc.message } }, 400);
  // これまでの文章だけの版を空にする保存（書式つき説明を消した場合）は、空文字で保存する
  const description = resolvedDesc.plain ?? "";

  await db.update(schema.meetings)
    .set({ description, descriptionDoc: resolvedDesc.docJson, updatedAt: now })
    .where(eq(schema.meetings.id, id));
  // 説明から消した画像を片づける（文章の中に差し込んだ画像は、いまの説明に入っているものだけを残す）
  await pruneInlineAttachments(db, c.env.R2, "meeting", id, resolvedDesc.imageIds);

  // 通知しない場合は、説明を保存して、カレンダーの予定の説明だけ更新する
  if (!shouldNotify) {
    c.executionCtx.waitUntil(refreshHostMeetingCalendarEvents(db, c.env, id));
    queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
    return c.json({ ok: true, notified: false });
  }

  const host = await db.select({ name: schema.members.name }).from(schema.members)
    .where(eq(schema.members.id, meeting.hostMemberId)).get();
  const hostName = host?.name ?? "主催者";
  const appUrl = getFrontendUrl(c.env);
  const appTitleDesc = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
  const mailerDesc = new MailService(db, c.env);

  // 通知対象：確定済み → 回答者全員、募集中 → 全対象メンバー
  let notifyMemberIds: string[] = [];
  if (meeting.status === "confirmed") {
    const responses = await db.select({ memberId: schema.meetingResponses.memberId })
      .from(schema.meetingResponses)
      .where(and(eq(schema.meetingResponses.meetingId, id), isNull(schema.meetingResponses.externalInviteeId)))
      .all();
    notifyMemberIds = responses.map((r) => r.memberId).filter((mid): mid is string => mid !== null);
  } else {
    const members = await getTargetMembers(db, meeting);
    notifyMemberIds = members.map((m) => m.id);
  }
  // 主催者を除く
  notifyMemberIds = notifyMemberIds.filter((mid) => mid !== meeting.hostMemberId);

  const descMailPromises: Promise<void>[] = [];

  if (notifyMemberIds.length > 0) {
    const memberRows = await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
      .from(schema.members)
      .where(inArray(schema.members.id, notifyMemberIds))
      .all();

    for (const m of memberRows) {
      await db.insert(schema.meetingNotifications).values({
        id: newId(),
        meetingId: id,
        memberId: m.id,
        type: "details_updated",
        message: `「${meeting.title}」に詳細情報が追加されました`,
        readAt: null,
        createdAt: now,
      });
      if (m.email) {
        descMailPromises.push(
          mailerDesc.send("meeting_details_member", m.email, {
            appTitle: appTitleDesc, memberName: m.name, meetingTitle: meeting.title,
            hostName, details: description,
            meetingUrl: `${appUrl}/meetings/${id}`,
          }).catch(console.error)
        );
      }
    }
  }

  // 外部ゲスト通知（確定済みなら回答者のみ、募集中なら全ゲスト）
  let extRows = await db.select().from(schema.meetingExternalInvitees)
    .where(eq(schema.meetingExternalInvitees.meetingId, id)).all();

  if (meeting.status === "confirmed") {
    const extResponses = await db.select({ externalInviteeId: schema.meetingResponses.externalInviteeId })
      .from(schema.meetingResponses)
      .where(and(eq(schema.meetingResponses.meetingId, id), isNull(schema.meetingResponses.memberId)))
      .all();
    const respondedExtIds = new Set(extResponses.map((r) => r.externalInviteeId).filter(Boolean));
    extRows = extRows.filter((ext) => respondedExtIds.has(ext.id));
  }

  for (const ext of extRows) {
    if (ext.email && ext.name) {
      descMailPromises.push(
        mailerDesc.send("meeting_details_guest", ext.email, {
          appTitle: appTitleDesc, guestName: ext.name, meetingTitle: meeting.title,
          hostName, details: description,
          scheduleUrl: `${appUrl}/schedule/${ext.token}`,
        }).catch(console.error)
      );
    }
  }
  // waitUntil でレスポンス後もメール送信を完走させる
  c.executionCtx.waitUntil(Promise.all(descMailPromises));

  // カレンダーの予定の説明にも、更新した詳細を反映する（主催者・招待された人）
  c.executionCtx.waitUntil(refreshHostMeetingCalendarEvents(db, c.env, id));
  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);

  return c.json({ ok: true, notified: true });
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/custom-fields — 追加した入力項目の変更（主催者のみ。お知らせ（メール・通知）は送らない）
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/custom-fields", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const meeting = await db.select({ hostMemberId: schema.meetings.hostMemberId }).from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ変更できます" } }, 403);
  const body = await c.req.json<{ customFields?: unknown }>().catch(() => ({} as { customFields?: unknown }));
  const parsed = parseCustomFields(body.customFields);
  if (!parsed.ok) return c.json({ error: { code: "invalid_input", message: parsed.message } }, 400);
  await db.update(schema.meetings).set({ customFieldsJson: parsed.json, updatedAt: Math.floor(Date.now() / 1000) }).where(eq(schema.meetings.id, id));
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/invite-member — メンバーを追加招待（ステータス不問）
// ----------------------------------------------------------------
meetingRoutes.post("/:id/invite-member", async (c) => {
  const db = createDb(c.env.DB);
  const hostId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== hostId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみメンバーを招待できます" } }, 403);
  }

  const { memberId } = await c.req.json<{ memberId: string }>();

  // 対象メンバーを確認
  const targetMember = await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
    .from(schema.members)
    .where(and(eq(schema.members.id, memberId), eq(schema.members.status, "active")))
    .get();
  if (!targetMember) return c.json({ error: { code: "not_found", message: "メンバーが見つかりません" } }, 404);

  // 重複チェック（同じミーティングにすでに招待済みか）
  const existing = await db.select().from(schema.meetingInvitees)
    .where(and(eq(schema.meetingInvitees.meetingId, id), eq(schema.meetingInvitees.memberId, memberId)))
    .get();
  if (!existing) {
    await db.insert(schema.meetingInvitees).values({ id: newId(), meetingId: id, memberId });
  }

  // 招待メールを送信
  const host = await db.select({ name: schema.members.name }).from(schema.members)
    .where(eq(schema.members.id, hostId)).get();
  const hostName = host?.name ?? "主催者";
  const appUrl = getFrontendUrl(c.env);

  if (targetMember.email) {
    const systemTzForSingleInvite = (await db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get())?.timezone ?? "Asia/Tokyo";
    const appTitleInv = (await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get())?.appTitle ?? "白樺クエスト";
    const deadlineStrInv = meeting.deadline
      ? `（回答期限: ${new Intl.DateTimeFormat("ja-JP", { timeZone: systemTzForSingleInvite, year: "numeric", month: "numeric", day: "numeric" }).format(new Date(meeting.deadline * 1000))}）`
      : "";
    c.executionCtx.waitUntil(
      new MailService(db, c.env).send("meeting_invitation", targetMember.email, {
        appTitle: appTitleInv, memberName: targetMember.name, meetingTitle: meeting.title,
        hostName, meetingDescription: meeting.description ?? "", deadlineStr: deadlineStrInv,
        meetingUrl: `${appUrl}/meetings/${id}`,
      }).catch(console.error)
    );
  }

  // DB通知
  await db.insert(schema.meetingNotifications).values({
    id: newId(), meetingId: id, memberId,
    type: "invited",
    message: `「${meeting.title}」に招待されました`,
    readAt: null, createdAt: now,
  });

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// DELETE /api/meetings/:id/invitees/:memberId — メンバー招待を削除
// ----------------------------------------------------------------
meetingRoutes.delete("/:id/invitees/:memberId", async (c) => {
  const db = createDb(c.env.DB);
  const hostId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id, memberId } = c.req.param();

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== hostId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ招待を削除できます" } }, 403);
  }

  // meetingInvitees から削除
  await db.delete(schema.meetingInvitees)
    .where(and(eq(schema.meetingInvitees.meetingId, id), eq(schema.meetingInvitees.memberId, memberId)));

  // 回答も削除（一言コメントも）
  await db.delete(schema.meetingResponses)
    .where(and(eq(schema.meetingResponses.meetingId, id), eq(schema.meetingResponses.memberId, memberId)));
  await deleteMemberComments(db, "meeting", id, [memberId]);

  queueMeetingCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// DELETE /api/meetings/:id/external/:externalId — 外部ゲスト招待を削除
// ----------------------------------------------------------------
meetingRoutes.delete("/:id/external/:externalId", async (c) => {
  const db = createDb(c.env.DB);
  const hostId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id, externalId } = c.req.param();

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== hostId) {
    return c.json({ error: { code: "forbidden", message: "主催者のみ招待を削除できます" } }, 403);
  }

  // 回答を先に削除（一言コメントも）
  await db.delete(schema.meetingResponses)
    .where(and(eq(schema.meetingResponses.meetingId, id), eq(schema.meetingResponses.externalInviteeId, externalId)));
  await deleteExternalComments(db, "meeting", id, [externalId]);

  // 外部招待者を削除
  await db.delete(schema.meetingExternalInvitees)
    .where(and(eq(schema.meetingExternalInvitees.meetingId, id), eq(schema.meetingExternalInvitees.id, externalId)));

  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// PATCH /api/meetings/:id/event — イベント紐付け（確定前のみ）
// ----------------------------------------------------------------
meetingRoutes.patch("/:id/event", async (c) => {
  const db = createDb(c.env.DB);
  const hostId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!hostId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.hostMemberId !== hostId) return c.json({ error: { code: "forbidden", message: "主催者のみ操作できます" } }, 403);
  if (meeting.status === "confirmed") {
    return c.json({ error: { code: "already_confirmed", message: "確定後はイベントを変更できません" } }, 400);
  }

  const { eventCampaignId } = await c.req.json<{ eventCampaignId: string | null }>();

  // イベントを選んだ場合は、そのイベントの種別もあわせて記録する（外す場合は種別はそのまま）
  let linkedTypeId: string | null | undefined;
  if (eventCampaignId) {
    const ev = await db.select({ eventTypeDefId: schema.eventCampaigns.eventTypeDefId }).from(schema.eventCampaigns)
      .where(eq(schema.eventCampaigns.id, eventCampaignId)).get();
    if (!ev) return c.json({ error: { code: "not_found", message: "イベントが見つかりません" } }, 404);
    linkedTypeId = ev.eventTypeDefId ?? null;
  }
  await db.update(schema.meetings)
    .set({ eventCampaignId: eventCampaignId ?? null, ...(linkedTypeId !== undefined && { eventTypeDefId: linkedTypeId }), updatedAt: now })
    .where(eq(schema.meetings.id, id));

  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/attendance — 出席記録（確定済みミーティングのみ。開催前はRSVP、開催後はポイント付与）
// 確定日程が複数ある場合は候補日ごとに個別の記録を持てる（両方に参加する、片方だけ参加する、等に対応）。
// 参加すると回答したら、候補日への回答（yes/no/maybe）が未回答でも自動的に「○」を補完する。
// ----------------------------------------------------------------
meetingRoutes.post("/:id/attendance", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select().from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.status !== "confirmed") {
    return c.json({ error: { code: "not_confirmed", message: "確定済みミーティングのみ回答できます" } }, 400);
  }
  if (meeting.noAttendanceCheck === 1) {
    return c.json({ error: { code: "no_attendance_check", message: "このミーティングは、出欠のご返事は不要です（お知らせのみ）" } }, 400);
  }

  const { status, candidateId, comment } = await c.req.json<{ status: "attended" | "absent"; candidateId?: string | null; comment?: string }>();

  // 確定済み候補日を取得
  let confirmedCandidates = await db.select().from(schema.meetingDateCandidates)
    .where(and(eq(schema.meetingDateCandidates.meetingId, id), eq(schema.meetingDateCandidates.isConfirmed, 1)))
    .all();
  if (confirmedCandidates.length === 0 && meeting.confirmedCandidateId) {
    const legacy = await db.select().from(schema.meetingDateCandidates)
      .where(eq(schema.meetingDateCandidates.id, meeting.confirmedCandidateId)).get();
    if (legacy) confirmedCandidates = [legacy];
  }

  // 対象の候補日を決定する。指定がなければ、確定日が1つだけの場合に限りそれを対象にする
  // （欠席のみ、候補日未指定＝「全日程を欠席する」として全確定日を対象にする）
  let targetCandidateIds: string[];
  if (candidateId) {
    targetCandidateIds = [candidateId];
  } else if (status === "absent") {
    targetCandidateIds = confirmedCandidates.map((cnd) => cnd.id);
  } else if (confirmedCandidates.length === 1) {
    targetCandidateIds = [confirmedCandidates[0].id];
  } else {
    return c.json({ error: { code: "invalid_input", message: "確定日が複数あるため、参加する日程を指定してください" } }, 400);
  }
  if (targetCandidateIds.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "対象の候補日が見つかりません" } }, 400);
  }

  let totalPointsAwarded = 0;
  for (const targetCandidateId of targetCandidateIds) {
    const confirmedCandidate = confirmedCandidates.find((cnd) => cnd.id === targetCandidateId);
    const meetingStarted = !!confirmedCandidate && confirmedCandidate.startsAt < now;

    const existing = await db.select().from(schema.meetingAttendances)
      .where(and(
        eq(schema.meetingAttendances.meetingId, id),
        eq(schema.meetingAttendances.memberId, memberId),
        eq(schema.meetingAttendances.candidateId, targetCandidateId)
      ))
      .get();

    // ポイント付与：開催後かつ出席に変更かつまだポイント未付与の場合のみ
    let pointsToAward = 0;
    if (meetingStarted && status === "attended" && (!existing || existing.status === "absent") && !existing?.pointsAwarded) {
      // 紐づけたイベントの加算ポイント（なければ種別の標準ポイント）
      pointsToAward = await attendancePointsFor(db, meeting);
    }

    if (existing) {
      await db.update(schema.meetingAttendances)
        .set({ status, candidateId: targetCandidateId, recordedAt: now, ...(pointsToAward > 0 && { pointsAwarded: pointsToAward }) })
        .where(eq(schema.meetingAttendances.id, existing.id));
    } else {
      await db.insert(schema.meetingAttendances).values({
        id: newId(), meetingId: id, memberId, candidateId: targetCandidateId, status, recordedAt: now,
        pointsAwarded: pointsToAward > 0 ? pointsToAward : null,
      });
    }

    if (pointsToAward > 0) {
      await db.insert(schema.pointTransactions).values({
        id: newId(), memberId, delta: pointsToAward,
        reason: "meeting_attendance", relatedId: id, createdAt: now,
      });
      totalPointsAwarded += pointsToAward;
    }

    // 候補日への回答（yes/no/maybe）が未回答、または食い違っている場合に自動で補完する
    // （「参加予定の確認」で先に回答した場合、候補日の回答状況にも○/×が反映されるようにするため）
    const desiredAvailability: Availability = status === "attended" ? "yes" : "no";
    const existingResponse = await db.select().from(schema.meetingResponses)
      .where(and(
        eq(schema.meetingResponses.candidateId, targetCandidateId),
        eq(schema.meetingResponses.memberId, memberId)
      ))
      .get();
    if (!existingResponse || existingResponse.availability !== desiredAvailability) {
      await db.delete(schema.meetingResponses)
        .where(and(
          eq(schema.meetingResponses.candidateId, targetCandidateId),
          eq(schema.meetingResponses.memberId, memberId)
        ));
      await db.insert(schema.meetingResponses).values({
        id: newId(), meetingId: id, candidateId: targetCandidateId, memberId,
        externalInviteeId: null, availability: desiredAvailability, comment: null, respondedAt: now,
      });
    }
  }

  // 出欠に添えた一言コメント（送られてきたときだけ更新。空欄なら消す）
  await saveResponseComment(db, "meeting", id, { memberId }, normalizeComment(comment), now);

  // 不参加の回答はカレンダーから外し、参加に変えたら登録し直す（回答した本人の分）
  queueMemberCalendarSync(c.executionCtx, db, c.env, memberId);
  return c.json({ ok: true, pointsAwarded: totalPointsAwarded });
});

// ----------------------------------------------------------------
// PUT /api/meetings/:id/comment — 回答に添える一言コメントだけを更新する（出欠は変えない）
//   確定後の「参加予定の確認」で、あとからコメントだけ書き足す・直すときに使う。空欄で送ると消える。
// ----------------------------------------------------------------
meetingRoutes.put("/:id/comment", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const meeting = await db.select({ id: schema.meetings.id, status: schema.meetings.status }).from(schema.meetings)
    .where(eq(schema.meetings.id, id)).get();
  if (!meeting) return c.json({ error: { code: "not_found", message: "ミーティングが見つかりません" } }, 404);
  if (meeting.status === "cancelled") {
    return c.json({ error: { code: "meeting_closed", message: "このミーティングは中止されました" } }, 400);
  }

  const body = await c.req.json<{ comment?: string }>().catch(() => ({} as { comment?: string }));
  const normalized = normalizeComment(body.comment ?? "");
  await saveResponseComment(db, "meeting", id, { memberId }, normalized, now);
  return c.json({ ok: true, data: { comment: normalized ?? "" } });
});

// ----------------------------------------------------------------
// POST /api/meetings/:id/read-notifications — このミーティングの通知を既読に
// ----------------------------------------------------------------
meetingRoutes.post("/:id/read-notifications", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  await db
    .update(schema.meetingNotifications)
    .set({ readAt: now })
    .where(
      and(
        eq(schema.meetingNotifications.meetingId, id),
        eq(schema.meetingNotifications.memberId, memberId),
        isNull(schema.meetingNotifications.readAt)
      )
    );

  // 定例会の開催回なら、同じ定例会の「確定」「招待」のお知らせ（一覧では1件にまとめて表示している）も、あわせて既読にする
  const target = await db.select({ seriesId: schema.meetings.seriesId }).from(schema.meetings).where(eq(schema.meetings.id, id)).get();
  if (target?.seriesId) {
    const siblings = (await db.select({ id: schema.meetings.id }).from(schema.meetings).where(eq(schema.meetings.seriesId, target.seriesId)).all()).map((m) => m.id);
    for (let i = 0; i < siblings.length; i += 50) {
      await db
        .update(schema.meetingNotifications)
        .set({ readAt: now })
        .where(
          and(
            inArray(schema.meetingNotifications.meetingId, siblings.slice(i, i + 50)),
            eq(schema.meetingNotifications.memberId, memberId),
            inArray(schema.meetingNotifications.type, ["confirmed", "invited"]),
            isNull(schema.meetingNotifications.readAt)
          )
        );
    }
  }

  return c.json({ ok: true });
});

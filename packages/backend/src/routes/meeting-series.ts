// =============================================================
// 定例会（繰り返しミーティング）ルート（認証必要）
// POST   /api/meeting-series              — 作成（候補パターン付き・投票開始）
// GET    /api/meeting-series              — 自分が関係する定例会一覧
// GET    /api/meeting-series/hosting-voting-summary — 自分が主催する投票中の定例会一覧（ホーム用）
// GET    /api/meeting-series/:id          — 詳細（候補パターン・投票状況・確定後は開催回一覧）
// POST   /api/meeting-series/:id/respond  — 候補パターンへの投票
// PATCH  /api/meeting-series/:id/confirm  — 1つのパターンを確定し、終了条件までの開催回を一括生成
// DELETE /api/meeting-series/:id          — 定例会をキャンセル（未来の開催回もあわせてキャンセル）
// POST   /api/meeting-series/:id/occurrences/change — 確定済みの開催回の日時変更・日程の追加
// =============================================================
import { loadSupportTeamsMemberIds } from "../services/support-teams.ts";
import { Hono } from "hono";
import { eq, and, or, ne, inArray, gte, isNotNull } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId } from "../services/auth.ts";
import { candidateEndSeconds } from "../services/candidate-length.ts";
import { formatRange, formatScheduleBlock } from "../services/schedule-text.ts";
import { queueSeriesCalendarSync, membersAffectedBySeries, reconcileMembersCalendar } from "../services/memberCalendarSync.ts";
import { attendancePointsFor, listPlainMeetingTypes, resolveEventCampaign } from "../services/meeting-event.ts";
import { resolveEffectiveMemberId, isMemberApproved } from "../services/resolve-member.ts";
import { MailService } from "../services/mailer.ts";
import { getFrontendUrl } from "../services/frontendUrl.ts";
import { parseMeetingOptions, withFeeLine, feeLine, type MeetingOptionsInput } from "../services/meeting-options.ts";
import { consumeReservation } from "../services/invite-reservations.ts";
import { resolveGuests, withEmail, type GuestInput } from "../services/meeting-guests.ts";
import { loadGroupForCreate, mergeGuestInputs } from "../services/meeting-groups.ts";
import { resolveSeriesMemberIds, addMembersToSeries, addGuestsToSeries, removeMembersFromSeries, seriesIsOpenForAdditions } from "../services/meeting-participants.ts";
import { generateRawToken } from "../services/auth.ts";
import { deleteExternalComments, deleteResponseCommentsForTargets, loadResponseComments, normalizeComment, saveResponseComment } from "../services/response-comments.ts";
import { computeOccurrences, computeOccurrencesWithRules, parseExcludedDates, isValidDateKey, isValidSlot, parseExtraSlots, MAX_MONTHLY_SLOTS, MULTI_SLOT_TYPES, RECURRENCE_TYPES, type MonthlySlot, type RecurrencePattern, type RecurrenceType } from "../services/recurrence.ts";
import { getAvailableConferenceTypes, createSharedSeriesConference, cancelAutoConference, blockHostCalendarForDate, deleteHostCalendarEvent, renameHostCalendarEvent, refreshHostMeetingCalendarEvents, pickConferenceUrl } from "../services/conferenceService.ts";
import { deleteOwnersAttachments, listAttachments, pruneInlineAttachments, syncOwnerAttachments } from "../services/meeting-attachments.ts";
import { parseStoredDoc, resolveDescriptionInput } from "../services/rich-doc.ts";
import { loadTypeStyles, typeStyleOf, typeStyleOfType } from "../services/meeting-event.ts";
import { parseCustomFields, parseStoredCustomFields, withCustomFieldLines } from "../services/custom-fields.ts";
import type { Env, Variables } from "../types.ts";

type Availability = "yes" | "maybe" | "no";
const MAX_CANDIDATES = 20;

function chunkOf<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** 主催者が外せるメンバー（「指定」「グループ」の定例会は全員。それ以外は、あとから個別に追加した人。主催者本人は除く） */
async function removableSeriesMemberIds(db: ReturnType<typeof createDb>, series: typeof schema.meetingSeries.$inferSelect): Promise<string[]> {
  const rows = await db.select({ memberId: schema.meetingSeriesInvitees.memberId }).from(schema.meetingSeriesInvitees)
    .where(eq(schema.meetingSeriesInvitees.seriesId, series.id)).all();
  const individual = rows.map((r) => r.memberId);
  const ids = series.scope === "selected" ? [...new Set([...individual, ...(await resolveSeriesMemberIds(db, series))])] : individual;
  return ids.filter((id) => id !== series.hostMemberId);
}

export const meetingSeriesRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
meetingSeriesRoutes.use("*", authMiddleware);

const RECURRENCE_LABEL: Record<"weekly" | "biweekly", string> = { weekly: "毎週", biweekly: "隔週" };
const DOW_LABEL = ["日", "月", "火", "水", "木", "金", "土"];
const WEEK_LABEL: Record<number, string> = { 1: "第1", 2: "第2", 3: "第3", 4: "第4", 5: "第5", [-1]: "最終" };

export function patternLabel(p: { recurrenceType: string; dayOfWeek: number; weekOfMonth: number | null; startTimeLocal: string; endTimeLocal: string; extraSlots?: MonthlySlot[] }): string {
  const time = `${p.startTimeLocal}〜${p.endTimeLocal}`;
  if (p.recurrenceType === "monthly_day") return `毎月${p.weekOfMonth ?? 1}日 ${time}`;
  if (p.recurrenceType === "monthly_end") return `毎月末（土日祝を含む） ${time}`;
  if (p.recurrenceType === "monthly_end_weekday") return `毎月末（土日祝の場合は直前の平日） ${time}`;

  // 毎月（第N曜日）・毎週・隔週。複数の日を指定しているときは、「毎月第1火曜・第3水曜」「毎週火曜・木曜」のように並べる。
  // 日ごとに時刻が違うときは、「毎週火曜 19:00〜20:00・木曜 07:30〜08:30」のように、それぞれの時刻も添える
  const monthly = p.recurrenceType === "monthly";
  const lead = monthly ? "毎月" : RECURRENCE_LABEL[p.recurrenceType as "weekly" | "biweekly"] ?? "";
  const dayText = (s: { weekOfMonth?: number | null; dayOfWeek: number }) => `${monthly ? WEEK_LABEL[s.weekOfMonth ?? 1] ?? "" : ""}${DOW_LABEL[s.dayOfWeek] ?? "?"}曜`;
  const extras = p.extraSlots ?? [];
  const slots = [{ weekOfMonth: p.weekOfMonth, dayOfWeek: p.dayOfWeek, startTimeLocal: p.startTimeLocal, endTimeLocal: p.endTimeLocal },
    ...extras.map((s) => ({ ...s, startTimeLocal: s.startTimeLocal ?? p.startTimeLocal, endTimeLocal: s.endTimeLocal ?? p.endTimeLocal }))];
  if (extras.some((s) => s.startTimeLocal && (s.startTimeLocal !== p.startTimeLocal || s.endTimeLocal !== p.endTimeLocal))) {
    return `${lead}${slots.map((s) => `${dayText(s)} ${s.startTimeLocal}〜${s.endTimeLocal}`).join("・")}`;
  }
  return `${lead}${slots.map(dayText).join("・")} ${time}`;
}

// 候補パターンの入力を、保存する形（曜日・第N週・日付の使い分け）にそろえる。
// 月ごとの「固定日」は日付を weekOfMonth 列に、曜日を使わない指定は dayOfWeek を 0 にして保存する。
type CandidateInput = { recurrenceType: RecurrenceType; dayOfWeek: number; weekOfMonth?: number | null; dayOfMonth?: number | null; extraSlots?: MonthlySlot[] };
function normalizeCandidatePattern(cand: CandidateInput): { recurrenceType: RecurrenceType; dayOfWeek: number; weekOfMonth: number | null } {
  switch (cand.recurrenceType) {
    case "monthly": return { recurrenceType: "monthly", dayOfWeek: cand.dayOfWeek, weekOfMonth: cand.weekOfMonth ?? 1 };
    case "monthly_day": return { recurrenceType: "monthly_day", dayOfWeek: 0, weekOfMonth: cand.dayOfMonth ?? cand.weekOfMonth ?? 1 };
    case "monthly_end":
    case "monthly_end_weekday": return { recurrenceType: cand.recurrenceType, dayOfWeek: 0, weekOfMonth: null };
    default: return { recurrenceType: cand.recurrenceType, dayOfWeek: cand.dayOfWeek, weekOfMonth: null };
  }
}
/** 複数の日の追加分（2つ目以降）を、保存する形（JSON文字列）にする。毎月（第N曜日）・毎週・隔週以外では持たない */
function extraSlotsJsonFor(cand: CandidateInput): string | null {
  if (!MULTI_SLOT_TYPES.includes(cand.recurrenceType) || !cand.extraSlots?.length) return null;
  return JSON.stringify(cand.extraSlots.map((s) => ({
    ...(cand.recurrenceType === "monthly" ? { weekOfMonth: s.weekOfMonth } : {}), dayOfWeek: s.dayOfWeek,
    ...(s.startTimeLocal && s.endTimeLocal ? { startTimeLocal: s.startTimeLocal, endTimeLocal: s.endTimeLocal } : {}),
  })));
}

const UPCOMING_PREVIEW_COUNT = 8;
export function upcomingDatesFor(
  cand: { recurrenceType: string; dayOfWeek: number; weekOfMonth: number | null; startTimeLocal: string; endTimeLocal: string; extraSlotsJson?: string | null },
  series: { endCondition: string | null; endDate: number | null; skipHolidays?: number | null; excludedDatesJson?: string | null },
  now: number
): Array<{ startsAt: number; endsAt: number }> {
  const pattern: RecurrencePattern = {
    recurrenceType: cand.recurrenceType as RecurrenceType, dayOfWeek: cand.dayOfWeek, weekOfMonth: cand.weekOfMonth,
    startTimeLocal: cand.startTimeLocal, endTimeLocal: cand.endTimeLocal, extraSlots: parseExtraSlots(cand.extraSlotsJson),
  };
  const end = series.endCondition === "date" && series.endDate
    ? { type: "date" as const, endDate: series.endDate }
    : { type: "count" as const, count: UPCOMING_PREVIEW_COUNT };
  // 祝日・開催しない日にあたる日は、候補に表示しない（実際に作られる開催日と同じにする）
  const rules = { skipHolidays: series.skipHolidays === 1, excludedDates: parseExcludedDates(series.excludedDatesJson) };
  return computeOccurrencesWithRules(pattern, now, end, rules).slice(0, UPCOMING_PREVIEW_COUNT);
}

function usesDayOfWeek(t: RecurrenceType): boolean {
  return t === "weekly" || t === "biweekly" || t === "monthly";
}

// ----------------------------------------------------------------
// POST /api/meeting-series — 作成
// ----------------------------------------------------------------
const MAX_FIXED_DATES = 50;

/** ミーティング連携できるイベント種別を解決する（未指定なら先頭の種別。無効・対象外の種別ならnull） */
async function resolveMeetingEventType(db: ReturnType<typeof createDb>, eventTypeDefId: string | null | undefined) {
  const candidates = await db.select().from(schema.eventTypeDefinitions)
    .where(and(eq(schema.eventTypeDefinitions.linksToMeeting, 1), eq(schema.eventTypeDefinitions.isActive, 1)))
    .orderBy(schema.eventTypeDefinitions.sortOrder).all();
  if (!eventTypeDefId) return candidates[0] ?? null;
  return candidates.find((t) => t.id === eventTypeDefId) ?? null;
}

meetingSeriesRoutes.post("/", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  if (!(await isMemberApproved(db, memberId))) {
    return c.json({ error: { code: "not_approved", message: "承認されるまでは定例会の主催はご利用いただけません" } }, 403);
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
    inviteeIds?: string[];
    /** scope=group 用。主催者本人が作ったグループのID */
    groupId?: string;
    deadline?: number;
    eventTypeDefId?: string;
    /** 紐づけるイベント（インスタンス）。ポイントはここに設定されている */
    eventCampaignId?: string;
    mode?: "vote" | "confirmed";
    dateMode?: "recurring" | "fixed";
    endCondition?: "date" | "count";
    endDate?: number;
    occurrenceCount?: number;
    conferenceType?: "manual" | "google_meet" | "zoom";
    conferenceUrl?: string;
    candidates?: Array<{
      recurrenceType: RecurrenceType;
      dayOfWeek: number;
      weekOfMonth?: number;
      dayOfMonth?: number; // recurrenceType === "monthly_day" のとき（1〜31）
      /** 毎月（第N曜日）・毎週・隔週のとき：同じ月・週の2つ目以降の日（最大2件。1つ目と合わせて3つまで。日ごとに時刻を指定できる） */
      extraSlots?: MonthlySlot[];
      startTimeLocal: string;
      endTimeLocal: string;
      note?: string;
    }>;
    fixedDates?: Array<{ startsAt: number; endsAt: number }>;
    /** 開催ルール（繰り返しパターンのときのみ）：祝日と重なる日は開催しない／開催しない日（"YYYY-MM-DD"） */
    skipHolidays?: boolean;
    excludedDates?: string[];
    /** 各回のタイトルに「第N回」をつけるか（省略時はつける） */
    numberedTitles?: boolean;
    /** 作成前に発行した、外部ゲスト用の共有URLの予約トークン */
    inviteReservationToken?: string;
    /** 外部ゲスト。メールアドレスのある人には、作成と同時に招待メールを送る */
    guests?: GuestInput[];
  } & MeetingOptionsInput>();

  const mode: "vote" | "confirmed" = body.mode === "confirmed" ? "confirmed" : "vote";
  const dateMode: "recurring" | "fixed" = mode === "confirmed" && body.dateMode === "fixed" ? "fixed" : "recurring";

  if (!body.title?.trim()) return c.json({ error: { code: "invalid_input", message: "タイトルを入力してください" } }, 400);
  // 説明：書式つき（descriptionDoc）なら、安全な形に整えて、文章だけの版（メール・通知・カレンダー用）も作る
  const descResolved = resolveDescriptionInput(body);
  if (!descResolved.ok) return c.json({ error: { code: "invalid_input", message: descResolved.message } }, 400);
  body.description = descResolved.plain ?? undefined;
  const fieldsResolved = parseCustomFields(body.customFields);
  if (!fieldsResolved.ok) return c.json({ error: { code: "invalid_input", message: fieldsResolved.message } }, 400);
  // 開催のしかた（出欠を確認しない・有料）。出欠を確認しない定例会は、日程が決まっている作り方（確定日）のときだけ
  const optionsResult = parseMeetingOptions(body, mode === "confirmed");
  if (!optionsResult.ok) return c.json({ error: { code: "invalid_input", message: optionsResult.message } }, 400);
  const meetingOptions = optionsResult.value;
  // 開催ルール（祝日は開催しない・開催しない日）。繰り返しパターンのときだけ使う（個別に日を指定する場合は不要）
  const excludedDates = [...new Set((dateMode === "recurring" ? body.excludedDates ?? [] : []).map((x) => String(x).trim()))].sort();
  if (excludedDates.some((x) => !isValidDateKey(x))) {
    return c.json({ error: { code: "invalid_input", message: "開催しない日の日付が正しくありません" } }, 400);
  }
  if (excludedDates.length > 100) {
    return c.json({ error: { code: "invalid_input", message: "開催しない日は100日までです" } }, 400);
  }
  const skipHolidays = dateMode === "recurring" && body.skipHolidays === true;
  const numberedTitles = body.numberedTitles !== false;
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
  // 作成した定例会にグループIDを残し、グループに後から人が加わったときに、この定例会にも招待できるようにする
  let groupId: string | null = null;
  if (body.scope === "group") {
    const loaded = await loadGroupForCreate(db, memberId, body.groupId);
    if (!loaded.ok) return c.json({ error: { code: "invalid_input", message: loaded.message } }, 400);
    groupId = loaded.group.id;
    body.scope = "selected";
    body.inviteeIds = loaded.group.memberIds;
    body.guests = mergeGuestInputs(loaded.group.guests, body.guests);
  }
  if (body.scope === "team" && !body.teamId) {
    return c.json({ error: { code: "invalid_input", message: "ギルドを指定してください" } }, 400);
  }
  if (body.scope === "collab_team" && !body.collabTeamId) {
    return c.json({ error: { code: "invalid_input", message: "対象チームを指定してください" } }, 400);
  }
  if (body.scope === "selected" && (!body.inviteeIds || body.inviteeIds.length === 0) && !(body.guests?.length)) {
    return c.json({ error: { code: "invalid_input", message: "招待するメンバー、または外部ゲストを1人以上選んでください" } }, 400);
  }

  // 紐づけるイベント（インスタンス）。選ばれていれば、定例会の各回の参加ごとにそのイベントのポイントが付く。
  // 未指定は「イベントなし」（旧クライアントが種別だけを送ってきた場合は、種別のみ記録する）
  let eventLink: { eventCampaignId: string | null; eventTypeDefId: string | null } = { eventCampaignId: null, eventTypeDefId: null };
  if (body.eventCampaignId) {
    const resolved = await resolveEventCampaign(db, body.eventCampaignId);
    if (!resolved) {
      return c.json({ error: { code: "invalid_input", message: "選んだイベントは、現在は使えません（終了または削除されています）。選び直してください" } }, 400);
    }
    eventLink = resolved;
  } else if (body.eventTypeDefId) {
    const typeDef = await resolveMeetingEventType(db, body.eventTypeDefId);
    if (!typeDef) return c.json({ error: { code: "invalid_input", message: "選んだイベント種別は使えません" } }, 400);
    eventLink = { eventCampaignId: null, eventTypeDefId: typeDef.id };
  }
  // 指定がなければ、ポイントなしの「ミーティング」（先頭の種別）にする
  if (!eventLink.eventCampaignId && !eventLink.eventTypeDefId) {
    eventLink.eventTypeDefId = (await listPlainMeetingTypes(db))[0]?.id ?? null;
  }

  let manualConferenceUrl: string | undefined;
  if (body.conferenceType === "manual") {
    manualConferenceUrl = pickConferenceUrl(body.conferenceUrl) ?? undefined; // 招待文ごと貼り付けられても、URLの部分だけを使う
    if (!manualConferenceUrl) {
      return c.json({ error: { code: "invalid_input", message: "会議URLは http:// または https:// で始めて入力してください" } }, 400);
    }
  } else if (body.conferenceType === "google_meet" || body.conferenceType === "zoom") {
    const available = await getAvailableConferenceTypes(db, memberId);
    if (!available.includes(body.conferenceType)) {
      return c.json({ error: { code: "not_connected", message: "指定した会議ツールと連携されていません" } }, 400);
    }
  }

  // 開催回の元データを検証・確定する（dateMode で分岐）。DB書き込みより先にすべて検証し、
  // 部分的に書き込まれた不整合な定例会が残らないようにする。
  let occurrences: Array<{ startsAt: number; endsAt: number }> = [];
  let scheduleLabel = "";
  let singleCandidate: {
    recurrenceType: RecurrenceType; dayOfWeek: number; weekOfMonth: number | null;
    startTimeLocal: string; endTimeLocal: string; note?: string; extraSlots: MonthlySlot[];
  } | null = null;
  let sortedFixedDates: Array<{ startsAt: number; endsAt: number }> = [];

  if (dateMode === "fixed") {
    if (!body.fixedDates || body.fixedDates.length === 0) {
      return c.json({ error: { code: "invalid_input", message: "確定日を1つ以上設定してください" } }, 400);
    }
    if (body.fixedDates.length > MAX_FIXED_DATES) {
      return c.json({ error: { code: "too_many_candidates", message: `確定日は${MAX_FIXED_DATES}件までです` } }, 400);
    }
    for (const d of body.fixedDates) {
      if (!d.startsAt || !d.endsAt || d.endsAt <= d.startsAt) {
        return c.json({ error: { code: "invalid_input", message: "確定日の日時指定が正しくありません" } }, 400);
      }
      if (d.startsAt < now) {
        return c.json({ error: { code: "past_date", message: "過去の日時は確定日に設定できません" } }, 400);
      }
    }
    // 極端に長い確定日（8:00〜18:00など）は60分にそろえる
    sortedFixedDates = body.fixedDates
      .map((d) => ({ startsAt: d.startsAt, endsAt: candidateEndSeconds(d.startsAt, d.endsAt) ?? d.startsAt + 3600 }))
      .sort((a, b) => a.startsAt - b.startsAt);
    occurrences = sortedFixedDates;
    scheduleLabel = `個別日程（全${sortedFixedDates.length}回）`;
  } else {
    if (!body.candidates || body.candidates.length === 0) {
      return c.json({ error: { code: "invalid_input", message: "候補パターンを1つ以上設定してください" } }, 400);
    }
    if (mode === "confirmed" && body.candidates.length !== 1) {
      return c.json({ error: { code: "invalid_input", message: "確定日として作成する場合、パターンは1つだけ指定してください" } }, 400);
    }
    if (mode === "vote" && body.candidates.length > MAX_CANDIDATES) {
      return c.json({ error: { code: "too_many_candidates", message: `候補パターンは${MAX_CANDIDATES}個までです` } }, 400);
    }
    for (const cand of body.candidates) {
      if (!RECURRENCE_TYPES.includes(cand.recurrenceType)) {
        return c.json({ error: { code: "invalid_input", message: "繰り返しの種類が正しくありません" } }, 400);
      }
      if (usesDayOfWeek(cand.recurrenceType) && (!Number.isInteger(cand.dayOfWeek) || cand.dayOfWeek < 0 || cand.dayOfWeek > 6)) {
        return c.json({ error: { code: "invalid_input", message: "曜日の指定が正しくありません" } }, 400);
      }
      if (cand.extraSlots?.length) {
        if (!MULTI_SLOT_TYPES.includes(cand.recurrenceType)) {
          return c.json({ error: { code: "invalid_input", message: "複数の日を設定できるのは、毎週・隔週・毎月の「第◯ ◯曜日」のときだけです" } }, 400);
        }
        const monthly = cand.recurrenceType === "monthly";
        const unit = monthly ? "月" : "週";
        if (cand.extraSlots.length > MAX_MONTHLY_SLOTS - 1 || !cand.extraSlots.every((s) => isValidSlot(s, monthly))) {
          return c.json({ error: { code: "invalid_input", message: `同じ${unit}に設定できる日は、最大${MAX_MONTHLY_SLOTS}つまでです（曜日${monthly ? "・第◯週" : ""}・時刻の指定を確認してください）` } }, 400);
        }
        // 同じ曜日（毎月は同じ第◯ ◯曜日）でも、開始時刻が違えば別の日として使える
        const keys = [{ weekOfMonth: cand.weekOfMonth ?? 1, dayOfWeek: cand.dayOfWeek, startTimeLocal: cand.startTimeLocal }, ...cand.extraSlots]
          .map((s) => `${monthly ? s.weekOfMonth : ""}:${s.dayOfWeek}:${s.startTimeLocal ?? cand.startTimeLocal}`);
        if (new Set(keys).size !== keys.length) {
          return c.json({ error: { code: "invalid_input", message: `同じ${unit}に、同じ日・同じ時刻が重複しています` } }, 400);
        }
      }
      if (cand.recurrenceType === "monthly_day") {
        const dom = cand.dayOfMonth ?? cand.weekOfMonth;
        if (!Number.isInteger(dom) || dom! < 1 || dom! > 31) {
          return c.json({ error: { code: "invalid_input", message: "毎月の日にちは1〜31で指定してください" } }, 400);
        }
      }
      if (!/^\d{2}:\d{2}$/.test(cand.startTimeLocal) || !/^\d{2}:\d{2}$/.test(cand.endTimeLocal)) {
        return c.json({ error: { code: "invalid_input", message: "時刻の指定が正しくありません" } }, 400);
      }
      if (cand.startTimeLocal >= cand.endTimeLocal) {
        return c.json({ error: { code: "invalid_input", message: "終了時刻は開始時刻より後にしてください" } }, 400);
      }
    }
    if (body.endCondition === "date") {
      if (!body.endDate || body.endDate <= now) {
        return c.json({ error: { code: "invalid_input", message: "終了日は未来の日付を指定してください" } }, 400);
      }
    } else if (body.endCondition === "count") {
      if (!body.occurrenceCount || body.occurrenceCount < 1 || body.occurrenceCount > 200) {
        return c.json({ error: { code: "invalid_input", message: "開催回数は1〜200回で指定してください" } }, 400);
      }
    } else {
      return c.json({ error: { code: "invalid_input", message: "終了条件（日付 または 回数）を指定してください" } }, 400);
    }

    if (mode === "confirmed") {
      const cand = body.candidates[0];
      singleCandidate = {
        ...normalizeCandidatePattern(cand),
        startTimeLocal: cand.startTimeLocal, endTimeLocal: cand.endTimeLocal, note: cand.note?.trim() || undefined,
        extraSlots: MULTI_SLOT_TYPES.includes(cand.recurrenceType) ? cand.extraSlots ?? [] : [],
      };
      const pattern: RecurrencePattern = {
        recurrenceType: singleCandidate.recurrenceType, dayOfWeek: singleCandidate.dayOfWeek,
        weekOfMonth: singleCandidate.weekOfMonth, startTimeLocal: singleCandidate.startTimeLocal, endTimeLocal: singleCandidate.endTimeLocal,
        extraSlots: singleCandidate.extraSlots,
      };
      occurrences = computeOccurrencesWithRules(
        pattern, now,
        body.endCondition === "date" ? { type: "date", endDate: body.endDate! } : { type: "count", count: body.occurrenceCount! },
        { skipHolidays, excludedDates },
      );
      if (occurrences.length === 0) {
        return c.json({ error: { code: "invalid_input", message: "指定した条件では開催回が1つも作成できません" } }, 400);
      }
      scheduleLabel = patternLabel(singleCandidate);
    }
  }

  // 外部ゲストと、ゲスト用の共有URLの予約（ここまでに問題があれば、何も作らずに戻す）
  const guestResult = await resolveGuests(db, memberId, body.guests, { allowNoEmail: true });
  if (!guestResult.ok) return c.json({ error: { code: "invalid_input", message: guestResult.message } }, 400);
  let reservedInviteToken: string | null = null;
  if (body.inviteReservationToken) {
    reservedInviteToken = await consumeReservation(db, body.inviteReservationToken, memberId, "series", now);
    if (!reservedInviteToken) {
      return c.json({ error: { code: "reservation_invalid", message: "ゲスト用のURLの有効期限が切れています。もう一度、URLを発行してください" } }, 400);
    }
  }

  const seriesId = newId();
  await db.insert(schema.meetingSeries).values({
    id: seriesId,
    inviteToken: reservedInviteToken,
    title: body.title.trim(),
    description: body.description?.trim() || null,
    descriptionDoc: descResolved.docJson,
    customFieldsJson: fieldsResolved.json,
    hostMemberId: memberId,
    scope: body.scope,
    teamId: body.scope === "team" ? body.teamId ?? null : null,
    collabTeamId: body.scope === "collab_team" ? body.collabTeamId ?? null : null,
    groupId,
    status: mode === "confirmed" ? "confirmed" : "voting",
    deadline: body.deadline ?? null,
    endCondition: dateMode === "fixed" ? null : body.endCondition ?? null,
    endDate: dateMode === "recurring" && body.endCondition === "date" ? body.endDate ?? null : null,
    occurrenceCount: dateMode === "recurring" && body.endCondition === "count" ? body.occurrenceCount ?? null : null,
    conferenceType: body.conferenceType ?? null,
    conferenceUrl: manualConferenceUrl ?? null,
    dateMode,
    eventTypeDefId: eventLink.eventTypeDefId,
    eventCampaignId: eventLink.eventCampaignId,
    noAttendanceCheck: meetingOptions.noAttendanceCheck,
    isPaid: meetingOptions.isPaid,
    feeAmount: meetingOptions.feeAmount,
    feeNote: meetingOptions.feeNote,
    skipHolidays: skipHolidays ? 1 : 0,
    excludedDatesJson: excludedDates.length > 0 ? JSON.stringify(excludedDates) : null,
    numberedTitles: numberedTitles ? 1 : 0,
    createdAt: now,
    updatedAt: now,
  });
  await syncOwnerAttachments(db, c.env.R2, "series", seriesId, memberId, body.attachmentIds, descResolved.imageIds);

  if (body.scope === "selected" && body.inviteeIds?.length) {
    for (const mid of body.inviteeIds) {
      await db.insert(schema.meetingSeriesInvitees).values({ id: newId(), seriesId, memberId: mid });
    }
  }

  // 外部ゲスト（個別URL）。メールアドレスのある人には、投票の招待（確定して作成した場合は、確定の案内）を送る
  const createdGuests: Array<{ id: string; name: string; email: string | null; token: string; invited: boolean }> = [];
  for (const g of guestResult.guests) {
    const guestId = newId();
    const guestToken = generateRawToken();
    await db.insert(schema.meetingSeriesExternalInvitees).values({
      id: guestId, seriesId, name: g.name, email: g.email, token: guestToken, contactId: g.contactId, createdAt: now,
    });
    createdGuests.push({ id: guestId, name: g.name, email: g.email, token: guestToken, invited: false });
  }
  const guestResponseData = () => ({
    guests: createdGuests.map((g) => ({ id: g.id, name: g.name, email: g.email, url: `${getFrontendUrl(c.env)}/schedule/series/${g.token}`, invited: g.invited })),
  });

  if (mode === "vote") {
    for (let i = 0; i < body.candidates!.length; i++) {
      const cand = body.candidates![i];
      await db.insert(schema.meetingSeriesPatternCandidates).values({
        id: newId(),
        seriesId,
        ...normalizeCandidatePattern(cand),
        extraSlotsJson: extraSlotsJsonFor(cand),
        startTimeLocal: cand.startTimeLocal,
        endTimeLocal: cand.endTimeLocal,
        note: cand.note?.trim() || null,
        sortOrder: i,
      });
    }

    // 投票招待通知（既存ミーティングの招待メールテンプレートを流用する）
    const targetIds = await resolveSeriesMemberIds(db, { id: seriesId, hostMemberId: memberId, scope: body.scope, teamId: body.teamId ?? null, collabTeamId: body.collabTeamId ?? null });
    const targets = targetIds.length > 0
      ? await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
          .from(schema.members).where(inArray(schema.members.id, targetIds)).all()
      : [];
    const host = await db.select({ name: schema.members.name }).from(schema.members).where(eq(schema.members.id, memberId)).get();
    const appUrl = getFrontendUrl(c.env);
    const design = await db.select({ appTitle: schema.cardDesigns.appTitle }).from(schema.cardDesigns).get();
    const mailer = new MailService(db, c.env);
    const mailPromises: Promise<void>[] = [];
    for (const m of targets) {
      if (m.id === memberId || !m.email) continue;
      mailPromises.push(
        mailer.send("meeting_invitation", m.email, {
          appTitle: design?.appTitle ?? "白樺クエスト",
          memberName: m.name,
          hostName: host?.name ?? "主催者",
          meetingTitle: `【定例会】${body.title.trim()}`,
          meetingDescription: withFeeLine(withCustomFieldLines(body.description, fieldsResolved.value), meetingOptions),
          deadlineStr: "",
          meetingUrl: `${appUrl}/meetings/series/${seriesId}`,
        }).catch(console.error)
      );
    }
    for (const g of createdGuests.filter((x) => !!x.email)) {
      mailPromises.push(
        mailer.send("meeting_invitation_guest", g.email as string, {
          appTitle: design?.appTitle ?? "白樺クエスト",
          guestName: g.name,
          hostName: host?.name ?? "主催者",
          meetingTitle: `【定例会】${body.title.trim()}`,
          meetingDescription: withFeeLine(withCustomFieldLines(body.description, fieldsResolved.value), meetingOptions),
          deadlineStr: "",
          scheduleUrl: `${appUrl}/schedule/series/${g.token}`,
        }).catch(console.error)
      );
      g.invited = true;
    }
    const invitedGuestIds = createdGuests.filter((g) => g.invited).map((g) => g.id);
    if (invitedGuestIds.length > 0) {
      await db.update(schema.meetingSeriesExternalInvitees).set({ invitedAt: now }).where(inArray(schema.meetingSeriesExternalInvitees.id, invitedGuestIds));
    }
    c.executionCtx.waitUntil(Promise.all(mailPromises));

    return c.json({ data: { id: seriesId, ...guestResponseData() } }, 201);
  }

  // mode === "confirmed": 投票を経ずに、作成と同時に開催回を一括生成する
  if (dateMode === "fixed") {
    for (let i = 0; i < sortedFixedDates.length; i++) {
      await db.insert(schema.meetingSeriesFixedDates).values({
        id: newId(), seriesId, startsAt: sortedFixedDates[i].startsAt, endsAt: sortedFixedDates[i].endsAt, sortOrder: i,
      });
    }
  } else if (singleCandidate) {
    const candidateId = newId();
    await db.insert(schema.meetingSeriesPatternCandidates).values({
      id: candidateId, seriesId,
      recurrenceType: singleCandidate.recurrenceType, dayOfWeek: singleCandidate.dayOfWeek, weekOfMonth: singleCandidate.weekOfMonth,
      startTimeLocal: singleCandidate.startTimeLocal, endTimeLocal: singleCandidate.endTimeLocal,
      extraSlotsJson: extraSlotsJsonFor({ ...singleCandidate, extraSlots: singleCandidate.extraSlots }),
      note: singleCandidate.note ?? null, sortOrder: 0, isConfirmed: 1,
    });
    await db.update(schema.meetingSeries).set({ confirmedPatternId: candidateId }).where(eq(schema.meetingSeries.id, seriesId));
  }

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, seriesId)).get();
  const result = await generateSeriesOccurrences(
    db, c.env, (p) => c.executionCtx.waitUntil(p),
    series!, occurrences, scheduleLabel, manualConferenceUrl,
  );

  // 日程を確定して作成した場合は、招待された人（連携済み）のGoogleカレンダーにも予定を登録する（直近の開催回から順に）
  if (mode === "confirmed") queueSeriesCalendarSync(c.executionCtx, db, c.env, seriesId);
  // 確定して作成した場合のゲストへの案内メールは、generateSeriesOccurrences の中で送られる（invited は、メールアドレスのある人）
  for (const g of createdGuests) g.invited = !!g.email;
  return c.json({ data: { id: seriesId, occurrenceCount: result.occurrenceCount, ...guestResponseData() } }, 201);
});

// ----------------------------------------------------------------
// GET /api/meeting-series/conference-types — 自分が連携済みの会議ツール一覧（定例会作成フォーム用）
// ----------------------------------------------------------------
meetingSeriesRoutes.get("/conference-types", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });
  const types = await getAvailableConferenceTypes(db, memberId);
  return c.json({ data: types });
});

// ----------------------------------------------------------------
// GET /api/meeting-series/hosting-voting-summary — 自分が主催していて、まだ投票中（voting）の定例会一覧（ホーム用）
// ----------------------------------------------------------------
meetingSeriesRoutes.get("/hosting-voting-summary", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  const hosting = await db
    .select()
    .from(schema.meetingSeries)
    .where(and(eq(schema.meetingSeries.hostMemberId, memberId), eq(schema.meetingSeries.status, "voting")))
    .all();
  if (hosting.length === 0) return c.json({ data: [] });

  const seriesIds = hosting.map((s) => s.id);
  const candidates = await db.select({ id: schema.meetingSeriesPatternCandidates.id, seriesId: schema.meetingSeriesPatternCandidates.seriesId })
    .from(schema.meetingSeriesPatternCandidates).where(inArray(schema.meetingSeriesPatternCandidates.seriesId, seriesIds)).all();
  const candidateCountBySeriesId = new Map<string, number>();
  for (const cand of candidates) {
    candidateCountBySeriesId.set(cand.seriesId, (candidateCountBySeriesId.get(cand.seriesId) ?? 0) + 1);
  }

  const responses = await db.select({ seriesId: schema.meetingSeriesResponses.seriesId, memberId: schema.meetingSeriesResponses.memberId })
    .from(schema.meetingSeriesResponses).where(inArray(schema.meetingSeriesResponses.seriesId, seriesIds)).all();
  const respondedMemberIdsBySeriesId = new Map<string, Set<string>>();
  for (const r of responses) {
    const set = respondedMemberIdsBySeriesId.get(r.seriesId) ?? new Set();
    set.add(r.memberId);
    respondedMemberIdsBySeriesId.set(r.seriesId, set);
  }

  const hostingTitleColors = await loadTypeStyles(db, hosting.map((s) => s.eventTypeDefId));
  const data = await Promise.all(hosting.map(async (s) => {
    const targetIds = (await resolveSeriesMemberIds(db, s)).filter((tid) => tid !== memberId);
    const respondedIds = respondedMemberIdsBySeriesId.get(s.id) ?? new Set<string>();
    const respondedCount = targetIds.filter((tid) => respondedIds.has(tid)).length;
    return {
      id: s.id,
      title: s.title,
      ...typeStyleOf(hostingTitleColors, s.eventTypeDefId),
      candidateCount: candidateCountBySeriesId.get(s.id) ?? 0,
      targetCount: targetIds.length,
      respondedCount,
      deadline: s.deadline,
      createdAt: s.createdAt,
    };
  }));

  return c.json({ data });
});

// ----------------------------------------------------------------
// GET /api/meeting-series — 自分が関係する定例会一覧
// ----------------------------------------------------------------
meetingSeriesRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ data: [] });

  const all = await db.select().from(schema.meetingSeries).all();
  // 「全員」対象の定例会は、承認されたメンバーのためのもの（ゲストユーザーには出さない）
  const approved = await isMemberApproved(db, memberId);
  const myTeamIds = new Set(
    (await db.select({ teamId: schema.teamMembers.teamId }).from(schema.teamMembers)
      .where(eq(schema.teamMembers.memberId, memberId)).all())
      .map((r) => r.teamId)
  );
  const myCollabTeamIds = new Set(
    (await db.select({ teamId: schema.collabTeamMembers.teamId }).from(schema.collabTeamMembers)
      .where(and(eq(schema.collabTeamMembers.memberId, memberId), eq(schema.collabTeamMembers.status, "active"))).all())
      .map((r) => r.teamId)
  );
  const myInviteSeriesIds = new Set(
    (await db.select({ seriesId: schema.meetingSeriesInvitees.seriesId }).from(schema.meetingSeriesInvitees)
      .where(eq(schema.meetingSeriesInvitees.memberId, memberId)).all())
      .map((r) => r.seriesId)
  );

  const mine = all.filter((s) =>
    s.hostMemberId === memberId ||
    (s.scope === "all" && approved) ||
    (s.scope === "team" && s.teamId && myTeamIds.has(s.teamId)) ||
    (s.scope === "collab_team" && s.collabTeamId && myCollabTeamIds.has(s.collabTeamId)) ||
    // 「指定」「グループ」、およびあとから個別に追加されたメンバー
    myInviteSeriesIds.has(s.id)
  );

  const hostIds = [...new Set(mine.map((s) => s.hostMemberId))];
  const hosts = hostIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji })
        .from(schema.members).where(inArray(schema.members.id, hostIds)).all()
    : [];
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  // 投票中の定例会について、自分が既に何かに回答済みかどうか（通常ミーティングの hasResponded と同じ考え方）
  const votingSeriesIds = mine.filter((s) => s.status === "voting").map((s) => s.id);
  const myRespondedSeriesIds = votingSeriesIds.length > 0
    ? new Set(
        (await db.select({ seriesId: schema.meetingSeriesResponses.seriesId }).from(schema.meetingSeriesResponses)
          .where(and(inArray(schema.meetingSeriesResponses.seriesId, votingSeriesIds), eq(schema.meetingSeriesResponses.memberId, memberId))).all())
          .map((r) => r.seriesId)
      )
    : new Set<string>();

  // 過去の定例会（終了・キャンセル済み）の期間フィルター用に、最終開催日（生成済みの開催回のうち最も遅い日程）を取得する。
  // 生成済みの開催回は meetings.series_id で紐づき、実際の日時は confirmed_candidate_id 経由で
  // meeting_date_candidates にある（辞退・変更・個別キャンセルも反映された実態を使うため、
  // パターンからの理論上の最終回ではなく、実際に生成された開催回から求める）。
  const pastSeriesIds = mine.filter((s) => s.status === "ended" || s.status === "cancelled").map((s) => s.id);
  const lastOccurrenceAtBySeriesId = new Map<string, number>();
  if (pastSeriesIds.length > 0) {
    const occurrenceMeetings = await db
      .select({ id: schema.meetings.id, seriesId: schema.meetings.seriesId, confirmedCandidateId: schema.meetings.confirmedCandidateId })
      .from(schema.meetings)
      .where(inArray(schema.meetings.seriesId, pastSeriesIds))
      .all();
    const candidateIds = occurrenceMeetings.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
    const dateCandidates = candidateIds.length > 0
      ? await db.select({ id: schema.meetingDateCandidates.id, startsAt: schema.meetingDateCandidates.startsAt })
          .from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, candidateIds)).all()
      : [];
    const startsAtByCandidateId = new Map(dateCandidates.map((d) => [d.id, d.startsAt]));
    for (const m of occurrenceMeetings) {
      if (!m.seriesId || !m.confirmedCandidateId) continue;
      const startsAt = startsAtByCandidateId.get(m.confirmedCandidateId);
      if (startsAt == null) continue;
      const current = lastOccurrenceAtBySeriesId.get(m.seriesId);
      if (current == null || startsAt > current) lastOccurrenceAtBySeriesId.set(m.seriesId, startsAt);
    }
  }

  const listTitleColors = await loadTypeStyles(db, mine.map((s) => s.eventTypeDefId));
  const data = mine
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      id: s.id, title: s.title, status: s.status,
      ...typeStyleOf(listTitleColors, s.eventTypeDefId),
      noAttendanceCheck: s.noAttendanceCheck === 1,
      isPaid: s.isPaid === 1,
      feeAmount: s.isPaid === 1 ? s.feeAmount : null,
      isHost: s.hostMemberId === memberId,
      hasResponded: myRespondedSeriesIds.has(s.id),
      host: hostMap.get(s.hostMemberId) ?? null,
      lastOccurrenceAt: lastOccurrenceAtBySeriesId.get(s.id) ?? null,
      createdAt: s.createdAt,
    }));

  return c.json({ data });
});

// ----------------------------------------------------------------
// GET /api/meeting-series/:id — 詳細
// ----------------------------------------------------------------
meetingSeriesRoutes.get("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);

  const candidates = await db.select().from(schema.meetingSeriesPatternCandidates)
    .where(eq(schema.meetingSeriesPatternCandidates.seriesId, id))
    .orderBy(schema.meetingSeriesPatternCandidates.sortOrder).all();

  const responses = await db.select().from(schema.meetingSeriesResponses)
    .where(eq(schema.meetingSeriesResponses.seriesId, id)).all();

  const targetIds = await resolveSeriesMemberIds(db, series);
  const targets = targetIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, furigana: schema.members.furigana })
        .from(schema.members).where(inArray(schema.members.id, targetIds)).all()
    : [];

  const respondentsByCandidate: Record<string, Array<{ memberId: string; name: string; emoji: string; availability: Availability }>> = {};
  for (const cand of candidates) respondentsByCandidate[cand.id] = [];
  const memberMap = new Map(targets.map((m) => [m.id, m]));
  for (const r of responses) {
    const m = memberMap.get(r.memberId);
    if (!m) continue;
    (respondentsByCandidate[r.candidateId] ??= []).push({ memberId: r.memberId, name: m.name, emoji: m.emoji, availability: r.availability as Availability });
  }

  // 外部ゲストも、投票の一覧（回答表）に並べる。メールアドレス・専用URLは、主催者にだけ返す
  const isHost = series.hostMemberId === memberId;
  const externalRows = await db.select().from(schema.meetingSeriesExternalInvitees)
    .where(eq(schema.meetingSeriesExternalInvitees.seriesId, id)).orderBy(schema.meetingSeriesExternalInvitees.createdAt).all();
  const externalResponseRows = await db.select().from(schema.meetingSeriesExternalResponses)
    .where(eq(schema.meetingSeriesExternalResponses.seriesId, id)).all();
  const externalTargets = externalRows.map((e) => ({
    id: `ext:${e.id}`, name: e.name || "ゲスト", emoji: "🌐", bgColor: "", isExternal: true as const,
  }));
  const externalById = new Map(externalRows.map((e) => [e.id, e]));
  for (const r of externalResponseRows) {
    const e = externalById.get(r.externalInviteeId);
    if (!e) continue;
    (respondentsByCandidate[r.candidateId] ??= []).push({ memberId: `ext:${e.id}`, name: e.name || "ゲスト", emoji: "🌐", availability: r.availability as Availability });
  }
  const respondedExternalIds = new Set(externalResponseRows.map((r) => r.externalInviteeId));

  // 各人が最後に回答した時刻。回答表を「回答した順」に並べるのに使う（メンバーはID、外部ゲストは "ext:ゲストID"）
  const lastAnsweredAt = new Map<string, number>();
  const bumpAnswered = (key: string, t: number) => { if (t > (lastAnsweredAt.get(key) ?? 0)) lastAnsweredAt.set(key, t); };
  for (const r of responses) bumpAnswered(r.memberId, r.respondedAt);
  for (const r of externalResponseRows) bumpAnswered(`ext:${r.externalInviteeId}`, r.respondedAt);

  // 回答に添えられた一言コメント。{ メンバーID（外部ゲストは "ext:ゲストID"）→ コメント }
  const commentByPerson = await loadResponseComments(db, "series", id);
  const comments: Record<string, string> = {};
  for (const [personId, text] of commentByPerson) {
    comments[externalById.has(personId) ? `ext:${personId}` : personId] = text;
  }

  const myResponses: Record<string, Availability> = {};
  for (const r of responses) if (r.memberId === memberId) myResponses[r.candidateId] = r.availability as Availability;

  let occurrences: Array<{ id: string; startsAt: number; endsAt: number | null; status: string; seriesOccurrenceIndex: number | null; conferenceUrl: string | null }> = [];
  if (series.status === "confirmed" || series.status === "ended" || series.status === "cancelled") {
    const meetingsRows = await db.select().from(schema.meetings).where(eq(schema.meetings.seriesId, id)).all();
    const candidateIds = meetingsRows.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
    // 開催回が多い定例会でも、D1のバインド変数の上限に収まるよう分割して取得する
    const dateCandidates = (await Promise.all(chunkOf(candidateIds, 50).map((chunk) =>
      db.select().from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, chunk)).all()
    ))).flat();
    const dateCandidateMap = new Map(dateCandidates.map((d) => [d.id, d]));
    occurrences = meetingsRows
      .map((m) => {
        const dc = m.confirmedCandidateId ? dateCandidateMap.get(m.confirmedCandidateId) : null;
        return {
          id: m.id, startsAt: dc?.startsAt ?? 0, endsAt: dc?.endsAt ?? null,
          status: m.status, seriesOccurrenceIndex: m.seriesOccurrenceIndex,
          conferenceUrl: dc?.conferenceUrl ?? m.conferenceUrl ?? null,
        };
      })
      .sort((a, b) => a.startsAt - b.startsAt);
  }

  const eventType = series.eventTypeDefId
    ? await db.select({
        id: schema.eventTypeDefinitions.id, name: schema.eventTypeDefinitions.name,
        emoji: schema.eventTypeDefinitions.emoji, pointValue: schema.eventTypeDefinitions.pointValue,
      }).from(schema.eventTypeDefinitions).where(eq(schema.eventTypeDefinitions.id, series.eventTypeDefId)).get()
    : null;

  // 紐づけたイベント（インスタンス）と、出席1回あたりのポイント
  const linkedEvent = series.eventCampaignId
    ? await db.select({ id: schema.eventCampaigns.id, title: schema.eventCampaigns.title, status: schema.eventCampaigns.status })
        .from(schema.eventCampaigns).where(eq(schema.eventCampaigns.id, series.eventCampaignId)).get()
    : null;
  const eventPoints = await attendancePointsFor(db, { eventCampaignId: series.eventCampaignId, eventTypeDefId: series.eventTypeDefId });

  // グループで作成した定例会は、主催者にだけ、グループ名を返す（グループは本人だけのもの）
  const removableMemberIds = isHost ? await removableSeriesMemberIds(db, series) : [];
  const groupName = isHost && series.groupId
    ? (await db.select({ name: schema.meetingGroups.name }).from(schema.meetingGroups).where(eq(schema.meetingGroups.id, series.groupId)).get())?.name ?? null
    : null;

  return c.json({
    data: {
      id: series.id, title: series.title, description: series.description,
      ...(await typeStyleOfType(db, series.eventTypeDefId)),
      descriptionDoc: parseStoredDoc(series.descriptionDoc),
      customFields: parseStoredCustomFields(series.customFieldsJson),
      attachments: await listAttachments(db, "series", series.id),
      event: linkedEvent ? { id: linkedEvent.id, title: linkedEvent.title, ended: linkedEvent.status !== "active", points: eventPoints } : null,
      eventType: eventType ?? null,
      hostMemberId: series.hostMemberId, isHost: series.hostMemberId === memberId,
      hostName: targets.find((t) => t.id === series.hostMemberId)?.name ?? null,
      scope: series.scope, teamId: series.teamId, collabTeamId: series.collabTeamId,
      status: series.status, deadline: series.deadline,
      noAttendanceCheck: series.noAttendanceCheck === 1,
      isPaid: series.isPaid === 1,
      feeAmount: series.isPaid === 1 ? series.feeAmount : null,
      feeNote: series.isPaid === 1 ? series.feeNote : null,
      skipHolidays: series.skipHolidays === 1,
      excludedDates: parseExcludedDates(series.excludedDatesJson),
      numberedTitles: series.numberedTitles === 1,
      endCondition: series.endCondition, endDate: series.endDate, occurrenceCount: series.occurrenceCount,
      conferenceType: series.conferenceType,
      conferenceUrl: series.conferenceUrl,
      candidates: candidates.map((cand) => ({
        id: cand.id, recurrenceType: cand.recurrenceType, dayOfWeek: cand.dayOfWeek, weekOfMonth: cand.weekOfMonth,
        extraSlots: parseExtraSlots(cand.extraSlotsJson),
        startTimeLocal: cand.startTimeLocal, endTimeLocal: cand.endTimeLocal, note: cand.note,
        label: patternLabel({ ...cand, extraSlots: parseExtraSlots(cand.extraSlotsJson) }), isConfirmed: cand.isConfirmed === 1,
        // 投票中は、この候補パターンで開催されたときの直近の開催日（自分のカレンダーと重ねて確認するため）
        upcomingDates: series.status === "voting" ? upcomingDatesFor(cand, series, Math.floor(Date.now() / 1000)) : [],
        respondents: respondentsByCandidate[cand.id] ?? [],
      })),
      myResponses,
      myComment: commentByPerson.get(memberId) ?? "",
      comments,
      targetMembers: [
        ...targets.map((t) => ({ ...t, respondedAt: lastAnsweredAt.get(t.id) ?? null })),
        ...externalTargets.map((t) => ({ ...t, furigana: "", respondedAt: lastAnsweredAt.get(t.id) ?? null })),
      ],
      externalInvitees: externalRows.map((e) => ({
        id: e.id, name: e.name || "ゲスト",
        email: isHost ? e.email : null, url: isHost ? `${getFrontendUrl(c.env)}/schedule/series/${e.token}` : null,
        invitedAt: isHost ? e.invitedAt ?? null : null, company: isHost ? e.company ?? null : null, responded: respondedExternalIds.has(e.id),
      })),
      inviteToken: isHost ? series.inviteToken ?? null : null,
      groupName,
      removableMemberIds,
      occurrences,
    },
  });
});

// ----------------------------------------------------------------
// POST /api/meeting-series/:id/invite — 外部ゲスト用の共有URLを発行（主催者のみ。すでにあれば同じものを返す）
// ----------------------------------------------------------------
meetingSeriesRoutes.post("/:id/invite", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, c.req.param("id"))).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ発行できます" } }, 403);
  if (series.status !== "voting") return c.json({ error: { code: "invalid_status", message: "投票中の定例会だけ、共有URLを発行できます" } }, 400);
  if (series.inviteToken) return c.json({ data: { inviteToken: series.inviteToken } });
  const inviteToken = generateRawToken();
  await db.update(schema.meetingSeries).set({ inviteToken, updatedAt: Math.floor(Date.now() / 1000) }).where(eq(schema.meetingSeries.id, series.id));
  return c.json({ data: { inviteToken } }, 201);
});

// ----------------------------------------------------------------
// POST /api/meeting-series/:id/members — メンバーを追加（主催者のみ）
// 確定済みの定例会では、これから開催されるすべての回にも入れ、日程をお知らせする
// ----------------------------------------------------------------
meetingSeriesRoutes.post("/:id/members", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, c.req.param("id"))).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ追加できます" } }, 403);
  if (!(await seriesIsOpenForAdditions(db, series))) {
    return c.json({ error: { code: "invalid_status", message: "終了した、または中止された定例会には、追加できません" } }, 400);
  }
  if (series.scope === "all") {
    return c.json({ error: { code: "invalid_input", message: "全員が対象の定例会なので、メンバーを追加する必要はありません" } }, 400);
  }
  const body = await c.req.json<{ memberIds?: string[] }>();
  if (!body.memberIds?.length) return c.json({ error: { code: "invalid_input", message: "追加するメンバーを選んでください" } }, 400);
  const added = await addMembersToSeries({ db, env: c.env, waitUntil: (p) => c.executionCtx.waitUntil(p) }, series, body.memberIds);
  return c.json({ data: { added } });
});

// ----------------------------------------------------------------
// DELETE /api/meeting-series/:id/members/:memberId — メンバーを外す（主催者のみ）
// 投票と、これから開催される各回の招待を消す。終わった回は、そのまま
// 「指定」「グループ」の定例会のメンバーと、あとから個別に追加したメンバーが対象（全員・ギルド・チームの所属は、ここでは外せない）
// ----------------------------------------------------------------
meetingSeriesRoutes.delete("/:id/members/:memberId", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id, memberId: targetId } = c.req.param();
  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ外せます" } }, 403);
  if (targetId === series.hostMemberId) return c.json({ error: { code: "invalid_input", message: "主催者本人は外せません" } }, 400);
  if (!(await seriesIsOpenForAdditions(db, series))) {
    return c.json({ error: { code: "invalid_status", message: "終了した、または中止された定例会からは、外せません" } }, 400);
  }
  if (!(await resolveSeriesMemberIds(db, series)).includes(targetId)) {
    return c.json({ error: { code: "not_found", message: "このメンバーは、すでにこの定例会の対象に入っていません" } }, 404);
  }
  if (!(await removableSeriesMemberIds(db, series)).includes(targetId)) {
    return c.json({ error: { code: "invalid_input", message: "このメンバーは、ここから外せません（全員・ギルド・チームの所属で対象になっています）" } }, 400);
  }
  await removeMembersFromSeries({ db, env: c.env, waitUntil: (p) => c.executionCtx.waitUntil(p) }, series, [targetId]);
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meeting-series/:id/guests — 外部ゲストを追加（主催者のみ）
// 確定済みの定例会では、ゲスト用ページに、これからの全開催日が並ぶ。メールアドレスのある人には案内メールを送る
// ----------------------------------------------------------------
meetingSeriesRoutes.post("/:id/guests", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, c.req.param("id"))).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ追加できます" } }, 403);
  if (!(await seriesIsOpenForAdditions(db, series))) {
    return c.json({ error: { code: "invalid_status", message: "終了した、または中止された定例会には、追加できません" } }, 400);
  }
  const body = await c.req.json<{ guests?: GuestInput[] }>();
  if (!body.guests?.length) return c.json({ error: { code: "invalid_input", message: "追加するゲストを入力してください" } }, 400);
  const resolved = await resolveGuests(db, memberId, body.guests);
  if (!resolved.ok) return c.json({ error: { code: "invalid_input", message: resolved.message } }, 400);
  const added = await addGuestsToSeries({ db, env: c.env, waitUntil: (p) => c.executionCtx.waitUntil(p) }, series, withEmail(resolved.guests));
  return c.json({ data: { added, skipped: resolved.guests.length - added } });
});

// ----------------------------------------------------------------
// DELETE /api/meeting-series/:id/external/:externalId — 外部ゲストを外す（主催者のみ。そのゲストの投票も削除）
// ----------------------------------------------------------------
meetingSeriesRoutes.delete("/:id/external/:externalId", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id, externalId } = c.req.param();
  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ削除できます" } }, 403);
  await db.delete(schema.meetingSeriesExternalResponses).where(and(
    eq(schema.meetingSeriesExternalResponses.seriesId, id), eq(schema.meetingSeriesExternalResponses.externalInviteeId, externalId)));
  await deleteExternalComments(db, "series", id, [externalId]);
  await db.delete(schema.meetingSeriesExternalInvitees).where(and(
    eq(schema.meetingSeriesExternalInvitees.seriesId, id), eq(schema.meetingSeriesExternalInvitees.id, externalId)));
  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// POST /api/meeting-series/:id/respond — 候補パターンへの投票
// ----------------------------------------------------------------
meetingSeriesRoutes.post("/:id/respond", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.status !== "voting") {
    return c.json({ error: { code: "invalid_status", message: "投票を受け付けていません" } }, 400);
  }

  const { responses, comment } = await c.req.json<{ responses: Record<string, Availability>; comment?: string }>();
  for (const [candidateId, availability] of Object.entries(responses ?? {})) {
    await db.delete(schema.meetingSeriesResponses)
      .where(and(eq(schema.meetingSeriesResponses.candidateId, candidateId), eq(schema.meetingSeriesResponses.memberId, memberId)));
    await db.insert(schema.meetingSeriesResponses).values({
      id: newId(), seriesId: id, candidateId, memberId, availability, comment: null, respondedAt: now,
    });
  }
  // 一言コメント（送られてきたときだけ更新。空欄なら消す）
  await saveResponseComment(db, "series", id, { memberId }, normalizeComment(comment), now);

  return c.json({ ok: true });
});

// ----------------------------------------------------------------
// 開催回の一括生成＋会議URL発行＋招待＋確定通知（投票後の確定・作成時点での即時確定の両方から呼ばれる）
// ----------------------------------------------------------------
type SeriesRow = typeof schema.meetingSeries.$inferSelect;
/** 各回のタイトル。連番ありは「定例会（第3回・2026/11/17）」、連番なしは「定例会（2026/11/17）」 */
function occurrenceTitle(series: { title: string; numberedTitles: number }, index: number, dateLabel: string): string {
  return series.numberedTitles === 1 ? `${series.title}（第${index + 1}回・${dateLabel}）` : `${series.title}（${dateLabel}）`;
}
type OccurrenceConference = { conferenceType: "manual" | "google_meet" | "zoom"; conferenceUrl: string | null; conferenceMetaJson: string | null; calendarEventId: string | null };

async function generateSeriesOccurrences(
  db: ReturnType<typeof createDb>,
  env: Env,
  waitUntil: (p: Promise<unknown>) => void,
  series: SeriesRow,
  occurrences: Array<{ startsAt: number; endsAt: number }>,
  scheduleLabel: string,
  manualConferenceUrl?: string,
): Promise<{ occurrenceCount: number; createdMeetingIds: string[] }> {
  const now = Math.floor(Date.now() / 1000);
  const memberIds = await resolveSeriesMemberIds(db, series);
  const inviteeIds = memberIds.filter((mid) => mid !== series.hostMemberId);

  // 会議ツール（Google Meet / Zoom）が指定されていれば、全開催回で共通して使う会議URLをここで1回だけ発行する
  // （毎回ログインしてURLを確認しなくても済むよう、各回ごとには発行しない）。発行に失敗しても開催回自体は作成する。
  let sharedUrl: string | null = manualConferenceUrl ?? null;
  if (!manualConferenceUrl && (series.conferenceType === "google_meet" || series.conferenceType === "zoom") && occurrences.length > 0) {
    const shared = await createSharedSeriesConference(
      db, env, series.hostMemberId, series.conferenceType,
      series.title, series.description ?? "",
      occurrences[0].startsAt, occurrences[0].endsAt
    );
    if (shared) {
      sharedUrl = shared.conferenceUrl;
      await db.update(schema.meetingSeries).set({
        conferenceUrl: shared.conferenceUrl,
        conferenceMetaJson: shared.conferenceMetaJson,
        conferenceCalendarEventId: shared.calendarEventId,
        updatedAt: now,
      }).where(eq(schema.meetingSeries.id, series.id));
    }
  }

  const createdMeetingIds: string[] = [];
  const inviteRows: Array<{ id: string; meetingId: string; memberId: string }> = [];
  for (let i = 0; i < occurrences.length; i++) {
    const occ = occurrences[i];
    const meetingId = newId();
    const dateLabel = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" }).format(new Date(occ.startsAt * 1000));

    // 全開催回で共通のURL（手入力・自動発行のどちらでも同じ扱い）。各回は「手入力URL」と同じ形で保持するため、
    // 個別回の日程変更・キャンセルで共通URLが作り直されたり削除されたりすることはない。
    let conf: OccurrenceConference | null = sharedUrl
      ? { conferenceType: "manual", conferenceUrl: sharedUrl, conferenceMetaJson: null, calendarEventId: null }
      : null;

    // 会議ツールの種類（手入力・Zoom）ではGoogleカレンダーに何も記録されないため、この回の日程を
    // 主催者のカレンダーにブロック予定として登録しておく（google_meetの場合は上で既にMeet付きの
    // 予定を作成済みなので対象外＝二重に予定が入るのを防ぐ）。1to1と異なり、これまで定例会の各回は
    // 確定してもカレンダーに何も記録されず、ダブルブッキングに気づけない危険があった。
    if (!conf?.calendarEventId) {
      const blocked = await blockHostCalendarForDate({
        db, env, hostMemberId: series.hostMemberId,
        summary: occurrenceTitle(series, i, dateLabel),
        description: [series.description ?? "", sharedUrl ? `会議URL（全回共通）: ${sharedUrl}` : ""].filter(Boolean).join("\n\n"),
        startAtUtc: new Date(occ.startsAt * 1000).toISOString(),
        endAtUtc: new Date(occ.endsAt * 1000).toISOString(),
        requestId: `series-block-${series.id}-${i + 1}`,
        // 開催回ごとに、Googleからの招待メールが何通も届かないようにする（主催者のカレンダーに予定を入れるだけ）
        notify: false,
      });
      if (blocked.eventId) {
        conf = conf ? { ...conf, calendarEventId: blocked.eventId } : { conferenceType: "manual", conferenceUrl: null, conferenceMetaJson: null, calendarEventId: blocked.eventId };
      }
    }

    const candidateId = newId();
    await db.insert(schema.meetings).values({
      id: meetingId,
      confirmedCandidateId: candidateId,
      title: occurrenceTitle(series, i, dateLabel),
      description: series.description,
      descriptionDoc: series.descriptionDoc,
      customFieldsJson: series.customFieldsJson,
      hostMemberId: series.hostMemberId,
      scope: "selected",
      status: "confirmed",
      eventTypeDefId: series.eventTypeDefId,
      eventCampaignId: series.eventCampaignId,
      noAttendanceCheck: series.noAttendanceCheck,
      isPaid: series.isPaid,
      feeAmount: series.feeAmount,
      feeNote: series.feeNote,
      seriesId: series.id,
      seriesOccurrenceIndex: i + 1,
      conferenceType: conf?.conferenceType ?? "manual",
      conferenceUrl: conf?.conferenceUrl ?? null,
      conferenceMetaJson: conf?.conferenceMetaJson ?? null,
      calendarEventId: conf?.calendarEventId ?? null,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.meetingDateCandidates).values({
      id: candidateId, meetingId, startsAt: occ.startsAt, endsAt: occ.endsAt,
      sortOrder: 0, isConfirmed: 1, addedByMemberId: series.hostMemberId,
      conferenceUrl: conf?.conferenceUrl ?? null,
      calendarEventId: conf?.calendarEventId ?? null,
    });
    for (const mid of inviteeIds) inviteRows.push({ id: newId(), meetingId, memberId: mid });
    createdMeetingIds.push(meetingId);
  }
  // 招待メンバーは、開催回ぶんをまとめて登録する（1件ずつだと、回数×人数の数だけデータベースを呼び出し、
  // 6か月の毎週開催のような長い定例会で、1回の処理の上限を超えてしまうため）。D1は1回の命令に渡せる値が100個までなので、33行ずつ
  for (const rows of chunkOf(inviteRows, 33)) await db.insert(schema.meetingInvitees).values(rows);

  // 確定通知（開催回ごとにメールは送らず、シリーズ確定として1通にまとめる）
  const targets = inviteeIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
        .from(schema.members).where(inArray(schema.members.id, inviteeIds)).all()
    : [];
  const host = await db.select({ name: schema.members.name, email: schema.members.email }).from(schema.members).where(eq(schema.members.id, series.hostMemberId)).get();
  const appUrl = getFrontendUrl(env);
  const design = await db.select({ appTitle: schema.cardDesigns.appTitle, timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get();
  const mailer = new MailService(db, env);
  const firstDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" }).format(new Date(occurrences[0].startsAt * 1000));
  const confNote = sharedUrl ? "会議URLは毎回同じURLをご利用ください。" : "";
  // メール本文には、全日程の一覧と会議URL（毎回共通なら1つだけ）を載せる
  const block = formatScheduleBlock(
    occurrences.map((o) => ({ startsAt: o.startsAt, endsAt: o.endsAt, url: sharedUrl })),
    design?.timezone ?? "Asia/Tokyo"
  );
  const urlNote = sharedUrl ? `\n${block.urlText}\n` : "";
  const notifyMsg = `「${series.title}」が「${scheduleLabel}」で確定しました（全${occurrences.length}回、初回：${firstDate}〜）${confNote}`;
  const seriesFeeText = feeLine(series);
  const confirmedDateText = `${scheduleLabel}\n${block.dateText}${seriesFeeText ? `\n\n${seriesFeeText}` : ""}`;
  const mailPromises: Promise<void>[] = [];
  // アプリ内のお知らせは、開催回ごとではなく、定例会として1人に1件だけ（まとめて登録する。1回の命令に渡せる値は100個まで）
  for (const rows of chunkOf(targets, 14)) {
    await db.insert(schema.meetingNotifications).values(rows.map((m) => ({
      id: newId(), meetingId: createdMeetingIds[0], memberId: m.id, type: "confirmed", message: notifyMsg, readAt: null, createdAt: now,
    })));
  }
  for (const m of targets) {
    if (m.email) {
      mailPromises.push(
        mailer.send("meeting_confirmed_member", m.email, {
          appTitle: design?.appTitle ?? "白樺クエスト", memberName: m.name, meetingTitle: `【定例会】${series.title}`,
          hostName: host?.name ?? "主催者", confirmedDate: confirmedDateText,
          urlPendingNote: urlNote, meetingUrl: `${appUrl}/meetings/series/${series.id}`,
        }).catch(console.error)
      );
    }
  }
  if (host?.email) {
    mailPromises.push(
      mailer.send("meeting_confirmed_member", host.email, {
        appTitle: design?.appTitle ?? "白樺クエスト", memberName: host.name, meetingTitle: `【定例会】${series.title}`,
        hostName: host.name, confirmedDate: confirmedDateText,
        urlPendingNote: urlNote, meetingUrl: `${appUrl}/meetings/series/${series.id}`,
      }).catch(console.error)
    );
  }
  // 外部ゲストへの確定の案内（メールアドレスがある人のみ）。ゲストは、専用ページで開催日の一覧を確認できる
  const guestRows = await db.select().from(schema.meetingSeriesExternalInvitees)
    .where(eq(schema.meetingSeriesExternalInvitees.seriesId, series.id)).all();
  const guestMailRows = guestRows.filter((g) => !!g.email);
  for (const g of guestMailRows) {
    mailPromises.push(
      mailer.send("meeting_confirmed_guest", g.email as string, {
        appTitle: design?.appTitle ?? "白樺クエスト", guestName: g.name || "ゲスト", meetingTitle: `【定例会】${series.title}`,
        hostName: host?.name ?? "主催者", confirmedDate: confirmedDateText, urlPendingNote: urlNote,
        scheduleUrl: `${appUrl}/schedule/series/${g.token}`,
      }).catch(console.error)
    );
  }
  if (guestMailRows.length > 0) {
    await db.update(schema.meetingSeriesExternalInvitees).set({ invitedAt: now })
      .where(inArray(schema.meetingSeriesExternalInvitees.id, guestMailRows.map((g) => g.id)));
  }
  waitUntil(Promise.all(mailPromises));

  return { occurrenceCount: occurrences.length, createdMeetingIds };
}

// ----------------------------------------------------------------
// PATCH /api/meeting-series/:id/confirm — パターン確定＋全開催回を一括生成
// ----------------------------------------------------------------
meetingSeriesRoutes.patch("/:id/confirm", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ確定できます" } }, 403);
  if (series.status !== "voting") return c.json({ error: { code: "invalid_status", message: "すでに確定またはキャンセル済みです" } }, 400);

  const body = await c.req.json<{ candidateId: string }>();
  const candidate = await db.select().from(schema.meetingSeriesPatternCandidates)
    .where(and(eq(schema.meetingSeriesPatternCandidates.id, body.candidateId), eq(schema.meetingSeriesPatternCandidates.seriesId, id)))
    .get();
  if (!candidate) return c.json({ error: { code: "invalid_input", message: "候補パターンが見つかりません" } }, 400);

  // 終了条件は作成時に必須指定済み。念のため再検証する（終了日が既に過ぎている等）。
  if (series.endCondition === "date") {
    if (!series.endDate || series.endDate <= now) {
      return c.json({ error: { code: "invalid_input", message: "終了日を過ぎています。定例会を作り直してください" } }, 400);
    }
  } else if (series.endCondition === "count") {
    if (!series.occurrenceCount || series.occurrenceCount < 1 || series.occurrenceCount > 200) {
      return c.json({ error: { code: "invalid_input", message: "開催回数の指定が不正です" } }, 400);
    }
  } else {
    return c.json({ error: { code: "invalid_input", message: "終了条件が設定されていません" } }, 400);
  }

  const pattern: RecurrencePattern = {
    recurrenceType: candidate.recurrenceType as RecurrenceType,
    dayOfWeek: candidate.dayOfWeek,
    weekOfMonth: candidate.weekOfMonth,
    startTimeLocal: candidate.startTimeLocal,
    endTimeLocal: candidate.endTimeLocal,
    extraSlots: parseExtraSlots(candidate.extraSlotsJson),
  };
  const occurrences = computeOccurrencesWithRules(
    pattern, now,
    series.endCondition === "date" ? { type: "date", endDate: series.endDate! } : { type: "count", count: series.occurrenceCount! },
    { skipHolidays: series.skipHolidays === 1, excludedDates: parseExcludedDates(series.excludedDatesJson) },
  );
  if (occurrences.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "指定した条件では開催回が1つも作成できません" } }, 400);
  }

  await db.update(schema.meetingSeriesPatternCandidates).set({ isConfirmed: 1 }).where(eq(schema.meetingSeriesPatternCandidates.id, candidate.id));
  await db.update(schema.meetingSeries).set({
    status: "confirmed",
    confirmedPatternId: candidate.id,
    updatedAt: now,
  }).where(eq(schema.meetingSeries.id, id));

  const result = await generateSeriesOccurrences(
    db, c.env, (p) => c.executionCtx.waitUntil(p),
    series, occurrences, patternLabel({ ...candidate, extraSlots: parseExtraSlots(candidate.extraSlotsJson) }),
    series.conferenceType === "manual" ? (series.conferenceUrl ?? undefined) : undefined,
  );

  queueSeriesCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ data: { occurrenceCount: result.occurrenceCount } });
});

// ----------------------------------------------------------------
// DELETE /api/meeting-series/:id — 定例会をキャンセル
// ----------------------------------------------------------------
// ----------------------------------------------------------------
// PATCH /api/meeting-series/:id/event — 定例会に紐づけるイベント（インスタンス）を設定・解除（主催者のみ）
// 各回（すでに生成済みのミーティング）にも反映する。すでに付与したポイントは変わらない。
// ----------------------------------------------------------------
meetingSeriesRoutes.patch("/:id/event", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ変更できます" } }, 403);

  // イベント（インスタンス）か、ポイントなしの種別（「ミーティング」など）のどちらかを必ず選ぶ
  const body = await c.req.json<{ eventCampaignId?: string | null; eventTypeDefId?: string | null }>()
    .catch(() => ({} as { eventCampaignId?: string | null; eventTypeDefId?: string | null }));
  let link: { eventCampaignId: string | null; eventTypeDefId: string | null };
  if (body.eventCampaignId) {
    const resolved = await resolveEventCampaign(db, body.eventCampaignId);
    if (!resolved) return c.json({ error: { code: "invalid_input", message: "選んだイベントは、現在は使えません（終了または削除されています）" } }, 400);
    link = resolved;
  } else if (body.eventTypeDefId) {
    const typeDef = await resolveMeetingEventType(db, body.eventTypeDefId);
    if (!typeDef) return c.json({ error: { code: "invalid_input", message: "選んだ種別は使えません" } }, 400);
    link = { eventCampaignId: null, eventTypeDefId: typeDef.id };
  } else {
    return c.json({ error: { code: "invalid_input", message: "イベントを選んでください" } }, 400);
  }

  await db.update(schema.meetingSeries).set({ ...link, updatedAt: now }).where(eq(schema.meetingSeries.id, id));
  await db.update(schema.meetings).set({ ...link, updatedAt: now }).where(eq(schema.meetings.seriesId, id));

  return c.json({ data: link });
});

// ----------------------------------------------------------------
// PATCH /api/meeting-series/:id/description — 定例会の説明（書式つき）を変更（主催者のみ）
//   propagate=true のとき、これから開催する各回のうち、説明を個別に直していない回（定例会の説明のままの回）にも反映する。
//   個別に直した回は、そのまま残す。お知らせ（メール・通知）は送らない。
// ----------------------------------------------------------------
meetingSeriesRoutes.patch("/:id/description", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ説明を変更できます" } }, 403);

  const body = await c.req.json<{ description?: string; descriptionDoc?: unknown; propagate?: boolean }>()
    .catch(() => ({} as { description?: string; descriptionDoc?: unknown; propagate?: boolean }));
  const resolved = resolveDescriptionInput(body);
  if (!resolved.ok) return c.json({ error: { code: "invalid_input", message: resolved.message } }, 400);

  const oldPlain = series.description ?? null;
  const oldDoc = series.descriptionDoc ?? null;
  await db.update(schema.meetingSeries)
    .set({ description: resolved.plain, descriptionDoc: resolved.docJson, updatedAt: now })
    .where(eq(schema.meetingSeries.id, id));
  await pruneInlineAttachments(db, c.env.R2, "series", id, resolved.imageIds);

  // これから開催する各回のうち、説明が定例会のままの回にも反映する
  let updated = 0;
  if (body.propagate === true) {
    const occurrences = await db.select().from(schema.meetings)
      .where(and(eq(schema.meetings.seriesId, id), ne(schema.meetings.status, "cancelled"))).all();
    const candIds = occurrences.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
    const startsById = new Map<string, number>();
    for (const chunk of chunkOf(candIds, DELETE_CHUNK)) {
      const rows = await db.select({ id: schema.meetingDateCandidates.id, startsAt: schema.meetingDateCandidates.startsAt })
        .from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, chunk)).all();
      for (const r of rows) startsById.set(r.id, r.startsAt);
    }
    const targets = occurrences.filter((m) => {
      const startsAt = m.confirmedCandidateId ? startsById.get(m.confirmedCandidateId) : undefined;
      const upcoming = startsAt === undefined || startsAt >= now;
      return upcoming && (m.description ?? null) === oldPlain && (m.descriptionDoc ?? null) === oldDoc;
    });
    for (const chunk of chunkOf(targets.map((m) => m.id), DELETE_CHUNK)) {
      await db.update(schema.meetings)
        .set({ description: resolved.plain, descriptionDoc: resolved.docJson, updatedAt: now })
        .where(inArray(schema.meetings.id, chunk));
    }
    updated = targets.length;
    if (targets.length > 0) {
      // カレンダーの予定の説明も、更新する（時間がかかるので、返事を返したあとに行う）
      c.executionCtx.waitUntil((async () => {
        for (const m of targets) await refreshHostMeetingCalendarEvents(db, c.env, m.id).catch(() => {});
      })());
      queueSeriesCalendarSync(c.executionCtx, db, c.env, id);
    }
  }

  return c.json({ ok: true, updatedOccurrences: updated });
});

// ----------------------------------------------------------------
// PATCH /api/meeting-series/:id/custom-fields — 定例会の追加項目の変更（主催者のみ）
//   これから開催する各回のうち、追加項目が定例会のままの回にも反映する（個別に直した回は、そのまま残す）。
// ----------------------------------------------------------------
meetingSeriesRoutes.patch("/:id/custom-fields", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);
  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ変更できます" } }, 403);
  const body = await c.req.json<{ customFields?: unknown }>().catch(() => ({} as { customFields?: unknown }));
  const parsed = parseCustomFields(body.customFields);
  if (!parsed.ok) return c.json({ error: { code: "invalid_input", message: parsed.message } }, 400);

  const oldJson = series.customFieldsJson ?? null;
  await db.update(schema.meetingSeries).set({ customFieldsJson: parsed.json, updatedAt: now }).where(eq(schema.meetingSeries.id, id));
  const occurrences = await db.select({ id: schema.meetings.id, json: schema.meetings.customFieldsJson, cand: schema.meetings.confirmedCandidateId })
    .from(schema.meetings).where(and(eq(schema.meetings.seriesId, id), ne(schema.meetings.status, "cancelled"))).all();
  const same = occurrences.filter((m) => (m.json ?? null) === oldJson);
  const startsById = new Map<string, number>();
  for (const chunk of chunkOf(same.map((m) => m.cand).filter((x): x is string => !!x), DELETE_CHUNK)) {
    for (const r of await db.select({ id: schema.meetingDateCandidates.id, startsAt: schema.meetingDateCandidates.startsAt })
      .from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, chunk)).all()) startsById.set(r.id, r.startsAt);
  }
  const targets = same.filter((m) => { const t = m.cand ? startsById.get(m.cand) : undefined; return t === undefined || t >= now; });
  for (const chunk of chunkOf(targets.map((m) => m.id), DELETE_CHUNK)) {
    await db.update(schema.meetings).set({ customFieldsJson: parsed.json, updatedAt: now }).where(inArray(schema.meetings.id, chunk));
  }
  return c.json({ ok: true, updatedOccurrences: targets.length });
});

// ----------------------------------------------------------------
// PATCH /api/meeting-series/:id/event-type — 定例会のイベント種別を設定・変更（主催者のみ）
// 各回（すでに生成済みのミーティング）にも反映する。すでに付与したポイントは変わらない。
// ----------------------------------------------------------------
meetingSeriesRoutes.patch("/:id/event-type", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ変更できます" } }, 403);

  const body = await c.req.json<{ eventTypeDefId?: string }>().catch(() => ({} as { eventTypeDefId?: string }));
  if (!body.eventTypeDefId) return c.json({ error: { code: "invalid_input", message: "イベント種別を選んでください" } }, 400);
  const typeDef = await resolveMeetingEventType(db, body.eventTypeDefId);
  if (!typeDef) return c.json({ error: { code: "invalid_input", message: "選んだイベント種別は使えません" } }, 400);

  await db.update(schema.meetingSeries).set({ eventTypeDefId: typeDef.id, updatedAt: now }).where(eq(schema.meetingSeries.id, id));
  await db.update(schema.meetings).set({ eventTypeDefId: typeDef.id, updatedAt: now }).where(eq(schema.meetings.seriesId, id));

  return c.json({ data: { eventTypeDefId: typeDef.id } });
});

// ----------------------------------------------------------------
// PATCH /api/meeting-series/:id/conference-urls — 各回の会議URLをまとめて設定（主催者のみ・手入力のURL）
//  body: { mode: "same", url } 今後の全開催回を同じURLにする
//        { mode: "per_day", urls: { [meetingId]: url } } 日ごとに別のURLを設定する（指定した回だけ変更）
//  変更した回は、1通のメールにまとめて知らせる（URLを変えるたびにメールは送らない）。
// ----------------------------------------------------------------
meetingSeriesRoutes.patch("/:id/conference-urls", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ設定できます" } }, 403);
  if (series.status !== "confirmed") return c.json({ error: { code: "invalid_status", message: "開催日が確定している定例会でのみ設定できます" } }, 400);

  const body = await c.req.json<{ mode?: "same" | "per_day"; url?: string; urls?: Record<string, string> }>().catch(() => ({} as { mode?: "same" | "per_day"; url?: string; urls?: Record<string, string> }));
  // 招待文ごと貼り付けられても、URLの部分だけを使う（http:// または https:// で始まらなければ null）
  const cleanUrl = (u: string | undefined): string | null => pickConferenceUrl(u);

  const meetingsRows = await db.select().from(schema.meetings).where(eq(schema.meetings.seriesId, id)).all();
  const candidateIds = meetingsRows.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
  const dateRows = (await Promise.all(chunkOf(candidateIds, 50).map((chunk) =>
    db.select().from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, chunk)).all()
  ))).flat();
  const dateById = new Map(dateRows.map((d) => [d.id, d]));
  // 開始前で、キャンセルされていない回だけが対象
  const upcoming = meetingsRows
    .filter((m) => m.status !== "cancelled")
    .map((m) => ({ m, d: m.confirmedCandidateId ? dateById.get(m.confirmedCandidateId) : undefined }))
    .filter((x): x is { m: typeof meetingsRows[number]; d: typeof dateRows[number] } => !!x.d && x.d.startsAt >= now)
    .sort((a, b) => a.d.startsAt - b.d.startsAt);
  if (upcoming.length === 0) return c.json({ error: { code: "invalid_input", message: "会議URLを設定できる今後の開催回がありません" } }, 400);

  const changes = new Map<string, string>(); // meetingId -> url
  if (body.mode === "same") {
    const sharedUrl = cleanUrl(body.url);
    if (!sharedUrl) return c.json({ error: { code: "invalid_input", message: "会議URLは http:// または https:// で始めて入力してください" } }, 400);
    for (const x of upcoming) changes.set(x.m.id, sharedUrl);
  } else if (body.mode === "per_day") {
    for (const [mid, url] of Object.entries(body.urls ?? {})) {
      if (!url?.trim()) continue;
      if (!upcoming.some((x) => x.m.id === mid)) return c.json({ error: { code: "invalid_input", message: "この定例会の今後の開催回ではないものが含まれています" } }, 400);
      const picked = cleanUrl(url);
      if (!picked) return c.json({ error: { code: "invalid_input", message: "会議URLは http:// または https:// で始めて入力してください" } }, 400);
      changes.set(mid, picked);
    }
    if (changes.size === 0) return c.json({ error: { code: "invalid_input", message: "設定する会議URLを入力してください" } }, 400);
  } else {
    return c.json({ error: { code: "invalid_input", message: "設定方法を選んでください" } }, 400);
  }

  // 全回共通で自動発行していた会議URL（Zoom／Meet用の予定）を、手入力のURLに置き換える場合は後始末する
  if (body.mode === "same" && (series.conferenceType === "zoom" || series.conferenceType === "google_meet") && (series.conferenceMetaJson || series.conferenceCalendarEventId)) {
    c.executionCtx.waitUntil(cancelAutoConference(db, c.env, series.hostMemberId, series.conferenceType, series.conferenceMetaJson, series.conferenceCalendarEventId));
  }
  if (body.mode === "same") {
    await db.update(schema.meetingSeries).set({
      conferenceType: "manual", conferenceUrl: cleanUrl(body.url), conferenceMetaJson: null, conferenceCalendarEventId: null, updatedAt: now,
    }).where(eq(schema.meetingSeries.id, id));
  }
  for (const x of upcoming) {
    const url = changes.get(x.m.id);
    if (!url) continue;
    await db.update(schema.meetings).set({ conferenceType: "manual", conferenceUrl: url, conferenceMetaJson: null, updatedAt: now }).where(eq(schema.meetings.id, x.m.id));
    await db.update(schema.meetingDateCandidates).set({ conferenceUrl: url }).where(eq(schema.meetingDateCandidates.id, x.d.id));
  }

  // ---- 1通にまとめて通知 ----
  const design = await db.select({ appTitle: schema.cardDesigns.appTitle, timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get();
  const tz = design?.timezone ?? "Asia/Tokyo";
  const changed = upcoming.filter((x) => changes.has(x.m.id));
  const block = formatScheduleBlock(changed.map((x) => ({ startsAt: x.d.startsAt, endsAt: x.d.endsAt, url: changes.get(x.m.id) })), tz);
  // 「▼ オンライン会議参加URL」の下に入る文面（共通なら1つ、違うなら日ごと）
  const urlBody = block.urlText.replace(/^📹[^\n]*\n?/, "");
  const memberIds = await resolveSeriesMemberIds(db, series);
  const targets = memberIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email }).from(schema.members).where(inArray(schema.members.id, memberIds)).all()
    : [];
  const host = targets.find((t) => t.id === series.hostMemberId);
  const appUrl = getFrontendUrl(c.env);
  const mailer = new MailService(db, c.env);
  const notifyMsg = `「${series.title}」の会議URLが設定されました（${changed.length}回分）`;
  const mails: Promise<void>[] = [];
  for (const m of targets) {
    if (m.id !== series.hostMemberId) {
      await db.insert(schema.meetingNotifications).values({ id: newId(), meetingId: changed[0].m.id, memberId: m.id, type: "conference_url_set", message: notifyMsg, readAt: null, createdAt: now });
    }
    if (m.email) {
      mails.push(mailer.send("meeting_conference_member", m.email, {
        appTitle: design?.appTitle ?? "白樺クエスト", memberName: m.name, meetingTitle: `【定例会】${series.title}`,
        hostName: host?.name ?? "主催者", confirmedDate: block.dateText, conferenceUrl: urlBody, conferenceType: "オンライン会議",
        subjectAction: "会議URLが届きました — ", confirmHeading: "会議URLのお知らせ",
        confirmIntro: `「${series.title}」の会議URLが設定されました（${changed.length}回分）。`,
        meetingUrl: `${appUrl}/meetings/series/${id}`,
      }).catch(console.error));
    }
  }
  c.executionCtx.waitUntil(Promise.all(mails));

  // 主催者のカレンダーにある各回の予定にも、設定した会議URLを入れる
  c.executionCtx.waitUntil((async () => {
    for (const x of changed) await refreshHostMeetingCalendarEvents(db, c.env, x.m.id);
  })());
  queueSeriesCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true, updated: changed.length });
});

const DELETE_CHUNK = 50; // D1のバインド変数の上限に収まるよう、IN句は分割して発行する

// ----------------------------------------------------------------
// POST /api/meeting-series/:id/occurrences/change — 確定済みの定例会の開催回の「日時変更」と「日程の追加」（主催者のみ）
//   ・日時変更：まだ始まっていない回の日時を変える（「第N回」の番号と、タイトルの日付も直す）
//   ・追加：新しい開催回を、同じ参加者・同じ設定で作る
//   ・変更した人は、日付順に「第N回」を振り直す
//   ・参加者（メンバー・メールのある外部ゲスト）には、内容を1通にまとめたお知らせを送る（1人1通）
//   ・preview: true のときは、何も変えずに、送り先の人数だけを返す
// （開催回の削除は、別のルート（occurrences/delete）で行う）
// ----------------------------------------------------------------
const MAX_SERIES_OCCURRENCES = 200;

meetingSeriesRoutes.post("/:id/occurrences/change", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ変更できます" } }, 403);
  if (series.status !== "confirmed") return c.json({ error: { code: "invalid_status", message: "開催日が確定している定例会でのみ変更できます" } }, 400);

  const body = await c.req.json<{
    reschedule?: { meetingId: string; startsAt: number; endsAt?: number }[];
    add?: { startsAt: number; endsAt?: number }[];
    preview?: boolean;
  }>().catch(() => ({} as { reschedule?: never[]; add?: never[]; preview?: boolean }));
  const rescheduleInput = Array.isArray(body.reschedule) ? body.reschedule : [];
  const addInput = Array.isArray(body.add) ? body.add : [];
  const bad = (message: string) => c.json({ error: { code: "invalid_input", message } }, 400);
  if (rescheduleInput.length + addInput.length === 0) return bad("変更する内容がありません");
  const isTs = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;
  for (const r of rescheduleInput) if (!r || typeof r.meetingId !== "string" || !isTs(r.startsAt) || (r.endsAt !== undefined && !isTs(r.endsAt))) return bad("日時の指定が正しくありません");
  for (const a of addInput) if (!a || !isTs(a.startsAt) || (a.endsAt !== undefined && !isTs(a.endsAt))) return bad("日時の指定が正しくありません");
  if (new Set(rescheduleInput.map((r) => r.meetingId)).size !== rescheduleInput.length) return bad("同じ開催回が重複しています");

  const allMeetings = await db.select().from(schema.meetings).where(eq(schema.meetings.seriesId, id)).all();
  const candidateIds = allMeetings.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
  const dateRows = (await Promise.all(chunkOf(candidateIds, DELETE_CHUNK).map((chunk) =>
    db.select().from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, chunk)).all()
  ))).flat();
  const dateById = new Map(dateRows.map((d) => [d.id, d]));
  const meetingById = new Map(allMeetings.map((m) => [m.id, m]));
  const dateOf = (m: typeof allMeetings[number]) => (m.confirmedCandidateId ? dateById.get(m.confirmedCandidateId) : undefined);

  // ---- 検証 ----
  type Resched = { m: typeof allMeetings[number]; cand: NonNullable<ReturnType<typeof dateOf>>; startsAt: number; endsAt: number; oldStart: number; oldEnd: number };
  const reschedules: Resched[] = [];
  for (const r of rescheduleInput) {
    const m = meetingById.get(r.meetingId);
    const cand = m ? dateOf(m) : undefined;
    if (!m || !cand) return bad("この定例会の開催回ではないものが含まれています");
    if (m.status === "cancelled") return bad("キャンセル済みの回は変更できません");
    if (cand.startsAt < now) return bad("すでに始まっている（開催済みの）回は変更できません");
    if (r.startsAt <= now) return bad("変更後の日時は、これから先の日時にしてください");
    const oldEnd = cand.endsAt ?? cand.startsAt + 3600;
    const endsAt = r.endsAt ?? r.startsAt + (oldEnd - cand.startsAt);
    if (endsAt <= r.startsAt) return bad("終了時刻は、開始時刻より後にしてください");
    if (r.startsAt === cand.startsAt && endsAt === oldEnd) return bad("いまと同じ日時の回が含まれています。変えるか、そのままにしてください");
    reschedules.push({ m, cand, startsAt: r.startsAt, endsAt, oldStart: cand.startsAt, oldEnd });
  }
  const adds = addInput.map((a) => {
    const endsAt = a.endsAt ?? a.startsAt + 3600;
    return { startsAt: a.startsAt, endsAt };
  });
  for (const a of adds) {
    if (a.startsAt <= now) return bad("追加する日程は、これから先の日時にしてください");
    if (a.endsAt <= a.startsAt) return bad("終了時刻は、開始時刻より後にしてください");
  }

  // 変更後の開催回の一覧（キャンセル済みを除く）。同じ開始時刻の回ができないようにする
  const reschedById = new Map(reschedules.map((r) => [r.m.id, r]));
  const finalStarts: number[] = [];
  for (const m of allMeetings) {
    if (m.status === "cancelled") continue;
    finalStarts.push(reschedById.get(m.id)?.startsAt ?? dateOf(m)?.startsAt ?? 0);
  }
  for (const a of adds) finalStarts.push(a.startsAt);
  if (new Set(finalStarts).size !== finalStarts.length) return bad("同じ日時の開催回ができてしまいます。日時を見直してください");
  if (finalStarts.length > MAX_SERIES_OCCURRENCES) return bad(`開催回は、全部で${MAX_SERIES_OCCURRENCES}回までです`);

  // ---- 知らせる相手（メンバー・メールのあるゲスト） ----
  const memberIds = (await resolveSeriesMemberIds(db, series)).filter((mid) => mid !== series.hostMemberId);
  const memberRows = memberIds.length > 0
    ? (await Promise.all(chunkOf(memberIds, DELETE_CHUNK).map((chunk) =>
        db.select({ id: schema.members.id, name: schema.members.name, email: schema.members.email })
          .from(schema.members).where(inArray(schema.members.id, chunk)).all()))).flat()
    : [];
  const guestRows = (await db.select().from(schema.meetingSeriesExternalInvitees)
    .where(eq(schema.meetingSeriesExternalInvitees.seriesId, id)).all()).filter((g) => !!g.email);
  const summary = {
    rescheduleCount: reschedules.length,
    addCount: adds.length,
    memberCount: memberRows.length,
    guestCount: guestRows.length,
    mailCount: memberRows.filter((m) => !!m.email).length + guestRows.length,
  };
  if (body.preview) return c.json({ ok: true, preview: true, summary });

  // ---- 適用 ----
  const affectedMemberIds = await membersAffectedBySeries(db, id).catch((e) => {
    console.error("[member calendar] affected members lookup failed", e);
    return [] as string[];
  });
  const host = await db.select({ name: schema.members.name }).from(schema.members).where(eq(schema.members.id, series.hostMemberId)).get();
  const design = await db.select({ appTitle: schema.cardDesigns.appTitle, timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get();
  const tz = design?.timezone ?? "Asia/Tokyo";
  const dateLabelOf = (ts: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric" }).format(new Date(ts * 1000));

  // 日時を変更する
  for (const r of reschedules) {
    await db.update(schema.meetingDateCandidates).set({ startsAt: r.startsAt, endsAt: r.endsAt }).where(eq(schema.meetingDateCandidates.id, r.cand.id));
  }

  // 追加する回を作る（設定・参加者は、ほかの回と同じ）
  const sharedUrl = series.conferenceUrl ?? null;
  const inviteRows: Array<{ id: string; meetingId: string; memberId: string }> = [];
  const addedMeetings: Array<{ id: string; candId: string; startsAt: number; endsAt: number; calendarEventId: string | null }> = [];
  for (const a of adds) {
    const meetingId = newId();
    const candidateId = newId();
    const blocked = await blockHostCalendarForDate({
      db, env: c.env, hostMemberId: series.hostMemberId,
      summary: occurrenceTitle(series, 0, dateLabelOf(a.startsAt)), // 番号とタイトルは、あとで日付順に振り直す
      description: [series.description ?? "", sharedUrl ? `会議URL（全回共通）: ${sharedUrl}` : ""].filter(Boolean).join("\n\n"),
      startAtUtc: new Date(a.startsAt * 1000).toISOString(),
      endAtUtc: new Date(a.endsAt * 1000).toISOString(),
      requestId: `series-block-${series.id}-add-${meetingId}`,
      notify: false,
    }).catch(() => ({ eventId: null as string | null }));
    const calendarEventId = blocked.eventId ?? null;
    await db.insert(schema.meetings).values({
      id: meetingId, confirmedCandidateId: candidateId,
      title: occurrenceTitle(series, 0, dateLabelOf(a.startsAt)),
      description: series.description, descriptionDoc: series.descriptionDoc, customFieldsJson: series.customFieldsJson,
      hostMemberId: series.hostMemberId, scope: "selected", status: "confirmed",
      eventTypeDefId: series.eventTypeDefId, eventCampaignId: series.eventCampaignId,
      noAttendanceCheck: series.noAttendanceCheck, isPaid: series.isPaid, feeAmount: series.feeAmount, feeNote: series.feeNote,
      seriesId: series.id, seriesOccurrenceIndex: 0,
      conferenceType: "manual", conferenceUrl: sharedUrl, conferenceMetaJson: null, calendarEventId,
      createdAt: now, updatedAt: now,
    });
    await db.insert(schema.meetingDateCandidates).values({
      id: candidateId, meetingId, startsAt: a.startsAt, endsAt: a.endsAt,
      sortOrder: 0, isConfirmed: 1, addedByMemberId: series.hostMemberId,
      conferenceUrl: sharedUrl, calendarEventId,
    });
    for (const mid of memberIds) inviteRows.push({ id: newId(), meetingId, memberId: mid });
    addedMeetings.push({ id: meetingId, candId: candidateId, startsAt: a.startsAt, endsAt: a.endsAt, calendarEventId });
  }
  for (const rows of chunkOf(inviteRows, 33)) await db.insert(schema.meetingInvitees).values(rows);

  // 日付順に「第N回」とタイトルの日付を振り直す（キャンセル済みの回は、そのまま）
  type Slot = { meetingId: string; title: string; startsAt: number; endsAt: number; calendarEventId: string | null; index: number; isNew: boolean };
  const slots: Slot[] = [
    ...allMeetings.filter((m) => m.status !== "cancelled").map((m) => {
      const cand = dateOf(m);
      const rs = reschedById.get(m.id);
      return {
        meetingId: m.id, title: m.title, isNew: false, index: m.seriesOccurrenceIndex ?? 0,
        startsAt: rs?.startsAt ?? cand?.startsAt ?? 0, endsAt: rs?.endsAt ?? cand?.endsAt ?? (cand?.startsAt ?? 0) + 3600,
        calendarEventId: cand?.calendarEventId ?? null,
      };
    }),
    ...addedMeetings.map((a) => ({ meetingId: a.id, title: "", isNew: true, index: 0, startsAt: a.startsAt, endsAt: a.endsAt, calendarEventId: a.calendarEventId })),
  ].sort((x, y) => x.startsAt - y.startsAt);
  const titlePrefix = `${series.title}（`;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const newIndex = i + 1;
    const rebuilt = occurrenceTitle(series, i, dateLabelOf(s.startsAt));
    // 主催者が書き換えたタイトルは、そのまま残す（新しい回と、もとの形式のタイトルだけを作り直す）
    const newTitle = s.isNew || s.title.startsWith(titlePrefix) ? rebuilt : s.title;
    const moved = reschedById.has(s.meetingId);
    if (s.isNew || moved || s.index !== newIndex || newTitle !== s.title) {
      await db.update(schema.meetings).set({ seriesOccurrenceIndex: newIndex, title: newTitle, updatedAt: now }).where(eq(schema.meetings.id, s.meetingId));
    }
    // 主催者のGoogleカレンダーの予定も、日時とタイトルを合わせる
    if (s.calendarEventId && (s.isNew || moved || newTitle !== s.title)) {
      c.executionCtx.waitUntil(renameHostCalendarEvent(db, c.env, series.hostMemberId, s.calendarEventId, newTitle, s.startsAt, s.endsAt));
    }
  }

  // ---- お知らせ（1人に1通にまとめる） ----
  const sections: string[] = [];
  if (reschedules.length > 0) {
    sections.push(`▼ 日時が変わった回\n${reschedules.map((r) => `・${formatRange(r.oldStart, r.oldEnd, tz)}\n　→ ${formatRange(r.startsAt, r.endsAt, tz)}`).join("\n")}`);
  }
  if (adds.length > 0) {
    sections.push(`▼ 追加された回\n${adds.map((a) => `・${formatRange(a.startsAt, a.endsAt, tz)}`).join("\n")}`);
  }
  const upcoming = slots.filter((s) => s.endsAt >= now);
  sections.push(`▼ 今後の開催日程（全${upcoming.length}回）\n${formatScheduleBlock(upcoming.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, url: null })), tz).dateText}`);
  const changesText = sections.join("\n\n");
  const actionNote = "ご都合が合わなくなった回がある場合は、下のURLから定例会のページを開き、各回の出欠をお知らせください。";
  const appUrl = getFrontendUrl(c.env);
  const appTitle = design?.appTitle ?? "白樺クエスト";
  const meetingTitle = `【定例会】${series.title}`;
  const hostName = host?.name ?? "主催者";
  const repMeetingId = reschedules[0]?.m.id ?? addedMeetings[0]?.id;
  const inAppMessage = `「${series.title}」の日程が変わりました（${[
    reschedules.length > 0 ? `日時変更${reschedules.length}回` : "", adds.length > 0 ? `追加${adds.length}回` : "",
  ].filter(Boolean).join("・")}）`;
  if (repMeetingId) {
    for (const rows of chunkOf(memberRows, 14)) {
      await db.insert(schema.meetingNotifications).values(rows.map((m) => ({
        id: newId(), meetingId: repMeetingId, memberId: m.id, type: "schedule_changed", message: inAppMessage, readAt: null, createdAt: now,
      })));
    }
  }
  const mailer = new MailService(db, c.env);
  const mails: Promise<void>[] = [];
  for (const m of memberRows) {
    if (!m.email) continue;
    mails.push(mailer.send("meeting_schedule_changed_member", m.email, {
      appTitle, memberName: m.name, hostName, meetingTitle, changesText, actionNote, meetingUrl: `${appUrl}/meetings/series/${series.id}`,
    }).catch(console.error));
  }
  for (const g of guestRows) {
    mails.push(mailer.send("meeting_schedule_changed_guest", g.email as string, {
      appTitle, guestName: g.name || "ゲスト", hostName, meetingTitle, changesText, actionNote, scheduleUrl: `${appUrl}/schedule/series/${g.token}`,
    }).catch(console.error));
  }
  c.executionCtx.waitUntil(Promise.all(mails));

  queueSeriesCalendarSync(c.executionCtx, db, c.env, id);
  c.executionCtx.waitUntil(
    reconcileMembersCalendar(db, c.env, affectedMemberIds).catch((e) => console.error("[member calendar] series occurrence change failed", e))
  );
  return c.json({ ok: true, preview: false, summary });
});


// ----------------------------------------------------------------
// POST /api/meeting-series/:id/occurrences/delete — 今後の開催回をまとめて削除（主催者のみ）
// 開始前の回だけが対象。削除後は、残った回の「第N回」を日付順に詰め直す。
// ----------------------------------------------------------------
meetingSeriesRoutes.post("/:id/occurrences/delete", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみ削除できます" } }, 403);
  if (series.status !== "confirmed") return c.json({ error: { code: "invalid_status", message: "開催日が確定している定例会でのみ削除できます" } }, 400);

  const body = await c.req.json<{ meetingIds?: string[] }>().catch(() => ({} as { meetingIds?: string[] }));
  const targetIds = [...new Set(body.meetingIds ?? [])];
  if (targetIds.length === 0) return c.json({ error: { code: "invalid_input", message: "削除する開催日を選んでください" } }, 400);

  const allMeetings = await db.select().from(schema.meetings).where(eq(schema.meetings.seriesId, id)).all();
  const candidateIds = allMeetings.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
  const dateRows = (await Promise.all(chunkOf(candidateIds, DELETE_CHUNK).map((chunk) =>
    db.select().from(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.id, chunk)).all()
  ))).flat();
  const dateById = new Map(dateRows.map((d) => [d.id, d]));
  const startOf = (m: typeof allMeetings[number]): number => (m.confirmedCandidateId ? dateById.get(m.confirmedCandidateId)?.startsAt : undefined) ?? 0;

  const meetingById = new Map(allMeetings.map((m) => [m.id, m]));
  const targets = targetIds.map((tid) => meetingById.get(tid));
  if (targets.some((m) => !m)) {
    return c.json({ error: { code: "invalid_input", message: "この定例会の開催日ではないものが含まれています" } }, 400);
  }
  const targetMeetings = targets as typeof allMeetings;
  if (targetMeetings.some((m) => startOf(m) < now)) {
    return c.json({ error: { code: "invalid_input", message: "すでに始まっている（開催済みの）回は削除できません" } }, 400);
  }

  // 削除でいなくなる前に、カレンダーの更新が必要な人を控えておく
  // （カレンダー連携の補助処理なので、失敗しても削除自体は続ける）
  const affectedMemberIds = await membersAffectedBySeries(db, id).catch((e) => {
    console.error("[member calendar] affected members lookup failed", e);
    return [] as string[];
  });

  // 会議URL・カレンダーのブロック予定の後始末
  const deletedCandidates = dateRows.filter((d) => targetIds.includes(d.meetingId));
  c.executionCtx.waitUntil(Promise.all([
    ...targetMeetings
      .filter((m) => m.conferenceType === "zoom" || m.conferenceType === "google_meet")
      .map((m) => cancelAutoConference(db, c.env, series.hostMemberId, m.conferenceType, m.conferenceMetaJson, m.calendarEventId)),
    ...deletedCandidates
      .filter((d) => d.calendarEventId)
      .map((d) => deleteHostCalendarEvent(db, c.env, series.hostMemberId, d.calendarEventId!)),
  ]));

  for (const chunk of chunkOf(targetIds, DELETE_CHUNK)) {
    await db.delete(schema.meetingResponses).where(inArray(schema.meetingResponses.meetingId, chunk));
    await deleteResponseCommentsForTargets(db, "meeting", chunk);
    await db.delete(schema.meetingDeclines).where(inArray(schema.meetingDeclines.meetingId, chunk));
    await db.delete(schema.meetingAttendances).where(inArray(schema.meetingAttendances.meetingId, chunk));
    await db.delete(schema.meetingNotifications).where(inArray(schema.meetingNotifications.meetingId, chunk));
    await db.delete(schema.meetingDateCandidates).where(inArray(schema.meetingDateCandidates.meetingId, chunk));
    await db.delete(schema.meetingInvitees).where(inArray(schema.meetingInvitees.meetingId, chunk));
    await db.delete(schema.meetingExternalInvitees).where(inArray(schema.meetingExternalInvitees.meetingId, chunk));
    await db.delete(schema.meetings).where(inArray(schema.meetings.id, chunk));
  }
  await deleteOwnersAttachments(db, c.env.R2, "meeting", targetIds);

  // 残った回（キャンセル済みを除く）の「第N回」を日付順に詰め直す
  const deletedSet = new Set(targetIds);
  const remaining = allMeetings
    .filter((m) => !deletedSet.has(m.id) && m.status !== "cancelled")
    .sort((a, b) => startOf(a) - startOf(b));
  const titlePrefix = `${series.title}（第`;
  let renumbered = 0;
  for (let i = 0; i < remaining.length; i++) {
    const m = remaining[i];
    const newIndex = i + 1;
    if (m.seriesOccurrenceIndex === newIndex) continue;
    const newTitle = m.title.startsWith(titlePrefix) ? m.title.replace(/（第\d+回/, `（第${newIndex}回`) : m.title;
    await db.update(schema.meetings).set({ seriesOccurrenceIndex: newIndex, title: newTitle, updatedAt: now }).where(eq(schema.meetings.id, m.id));
    renumbered++;
    // 主催者のカレンダーに入れているブロック予定のタイトルも合わせる
    const cand = m.confirmedCandidateId ? dateById.get(m.confirmedCandidateId) : undefined;
    if (cand?.calendarEventId && newTitle !== m.title) {
      c.executionCtx.waitUntil(renameHostCalendarEvent(
        db, c.env, series.hostMemberId, cand.calendarEventId, newTitle, cand.startsAt, cand.endsAt ?? cand.startsAt + 3600
      ));
    }
  }

  c.executionCtx.waitUntil(
    reconcileMembersCalendar(db, c.env, affectedMemberIds).catch((e) => console.error("[member calendar] series occurrence delete failed", e))
  );
  return c.json({ ok: true, deleted: targetIds.length, renumbered });
});

meetingSeriesRoutes.delete("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const memberId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!memberId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const { id } = c.req.param();
  const now = Math.floor(Date.now() / 1000);

  const series = await db.select().from(schema.meetingSeries).where(eq(schema.meetingSeries.id, id)).get();
  if (!series) return c.json({ error: { code: "not_found", message: "定例会が見つかりません" } }, 404);
  if (series.hostMemberId !== memberId) return c.json({ error: { code: "forbidden", message: "主催者のみキャンセルできます" } }, 403);

  await db.update(schema.meetingSeries).set({ status: "cancelled", updatedAt: now }).where(eq(schema.meetingSeries.id, id));

  // 全回共通で自動発行した会議URL（Zoom会議／Meet発行用の予定）は、シリーズ中止時に1回だけ後始末する。
  // 旧方式（各回ごとにURL発行）の定例会は下の各回キャンセルで処理されるため、ここでは何も起きない。
  if ((series.conferenceType === "zoom" || series.conferenceType === "google_meet") && (series.conferenceMetaJson || series.conferenceCalendarEventId)) {
    c.executionCtx.waitUntil(
      cancelAutoConference(db, c.env, series.hostMemberId, series.conferenceType, series.conferenceMetaJson, series.conferenceCalendarEventId)
    );
  }

  // まだ開催されていない（開始前の）回だけキャンセルする。過去の回は履歴として残す。
  const futureMeetings = await db.select().from(schema.meetings)
    .where(and(eq(schema.meetings.seriesId, id), or(eq(schema.meetings.status, "confirmed"), eq(schema.meetings.status, "open"))))
    .all();
  const candidateIds = futureMeetings.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
  const dateCandidates = candidateIds.length > 0
    ? await db.select({ id: schema.meetingDateCandidates.id, startsAt: schema.meetingDateCandidates.startsAt }).from(schema.meetingDateCandidates)
        .where(inArray(schema.meetingDateCandidates.id, candidateIds)).all()
    : [];
  const startsAtMap = new Map(dateCandidates.map((d) => [d.id, d.startsAt]));
  const toCancel = futureMeetings.filter((m) => {
    const startsAt = m.confirmedCandidateId ? startsAtMap.get(m.confirmedCandidateId) : undefined;
    return !startsAt || startsAt >= now;
  });
  if (toCancel.length > 0) {
    await db.update(schema.meetings).set({ status: "cancelled", updatedAt: now })
      .where(inArray(schema.meetings.id, toCancel.map((m) => m.id)));
    // 自動発行済みの会議URLもあわせてキャンセル（失敗しても致命的ではない）
    c.executionCtx.waitUntil(Promise.all(
      toCancel
        .filter((m) => m.conferenceType === "zoom" || m.conferenceType === "google_meet")
        .map((m) => cancelAutoConference(db, c.env, series.hostMemberId, m.conferenceType, m.conferenceMetaJson, m.calendarEventId))
    ));
    // カレンダーブロック予定も削除する
    const toCancelCandidateIds = toCancel.map((m) => m.confirmedCandidateId).filter((x): x is string => !!x);
    if (toCancelCandidateIds.length > 0) {
      const blockedCandidates = await db.select({ id: schema.meetingDateCandidates.id, calendarEventId: schema.meetingDateCandidates.calendarEventId })
        .from(schema.meetingDateCandidates)
        .where(and(inArray(schema.meetingDateCandidates.id, toCancelCandidateIds), isNotNull(schema.meetingDateCandidates.calendarEventId)))
        .all();
      if (blockedCandidates.length > 0) {
        c.executionCtx.waitUntil(Promise.all(blockedCandidates.map((cd) =>
          deleteHostCalendarEvent(db, c.env, series.hostMemberId, cd.calendarEventId!)
        )));
        await db.update(schema.meetingDateCandidates)
          .set({ calendarEventId: null })
          .where(inArray(schema.meetingDateCandidates.id, blockedCandidates.map((cd) => cd.id)));
      }
    }
  }

  queueSeriesCalendarSync(c.executionCtx, db, c.env, id);
  return c.json({ ok: true, cancelledOccurrences: toCancel.length });
});

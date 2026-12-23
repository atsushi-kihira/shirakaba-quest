// =============================================================
// 確定済みの予定（1to1・ミーティング・定例会）のリマインド通知
//
// 届ける相手が自分で決める設定（主催者が相手に一方的に送るものではない）
//   ・初期設定: マイページで決める（行がなければ「1日前・ホーム画面とメールの両方」）
//   ・予定ごとの設定: その予定だけ違う設定にしたいとき（定例会は、全回まとめて設定できる）
//   ・「当日」のリマインドは、リマインドを受け取るなら、かならず入る（初期値は当日の9時。時刻は変えられるが、外せない）。
//     これに加えて、1〜14日前から最大2つ、それぞれに時刻（0〜23時。分は指定しない）を足せる（初期値は、1日前の9時。外してもよい）／届け方: ホーム画面・メール・両方
//
// 届く時刻と届ける相手
//   ・「N日前のH時」は、予定の日のN日前のH時（その人のタイムゾーン。初期値は8時）。毎時の定期実行で、その時刻を過ぎたものを届ける
//   ・時刻を24時間以上過ぎてから設定が追いついたもの（設定の変更直後など）は、届けない
//   ・同じ予定で、2つの設定がどちらも時刻を過ぎているときは、近いほう（日数が少ないほう）だけ届ける
//   ・文面は「明日」「3日後」など、届けた時点の本当の残り日数で書く
//   ・相手は、承認済みメンバーで、その予定に参加するはずの人（主催者・招待されたメンバーから、不参加の人を除く）
//
// 日付だけの「予定日」にも、同じ設定で届ける（予定ごとの設定はなく、マイページの初期設定だけが使われる。登録した本人だけに届く）
//   ・リファーラル予定の「紹介予定日」（まだ追いかけている予定だけ。完了・辞退・保留になったら届けない）
//   ・ビジター招待候補の「ビジター登録予定日」（まだ登録前の候補だけ。登録済み・参加・保留・取りやめは届けない）
//   ・日付だけなので、その日の終わり（23:59:59、その人のタイムゾーン）を「予定の時刻」とみなす。「当日のH時」は、その日のH時
// =============================================================
import { and, desc, eq, gte, inArray, lte, or } from "drizzle-orm";
import { isReferralPlanStatus, isReferralPlanStatusEnded } from "@shared/referral-plan-status";
import { isVisitorStatus, isVisitorStatusEnded, type VisitorCandidateStatus } from "@shared/visitor-candidates";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { newId } from "./auth.ts";
import { getFrontendUrl } from "./frontendUrl.ts";
import { MailService } from "./mailer.ts";
import { oneOnOneTitle } from "./oneOnOneTitle.ts";
import { sendPushToMember } from "./push.ts";
import { formatRange } from "./schedule-text.ts";
import type { Env } from "../types.ts";

export type ReminderChannel = "home" | "email" | "both";
export type ReminderItem = { days: number; hour: number };
export type ReminderSetting = { items: ReminderItem[]; channel: ReminderChannel };
export type ReminderTargetKind = "oneonone" | "meeting" | "series" | "booking";

/** 初期の通知時刻（9時）。「当日」と「1日前」の、初期値 */
export const DEFAULT_HOUR = 9;
/** 以前の設定（時刻の指定がなく、朝8時固定だったもの）の通知時刻 */
const LEGACY_HOUR = 8;
/** 初期設定: 当日の9時と、1日前の9時（ホーム画面とメールの両方） */
export const DEFAULT_REMINDER: ReminderSetting = { items: [{ days: 1, hour: DEFAULT_HOUR }, { days: 0, hour: DEFAULT_HOUR }], channel: "both" };
export const MAX_REMIND_DAYS = 14;
const GRACE_SECONDS = 24 * 3600;
const HORIZON_DAYS = MAX_REMIND_DAYS + 2;
const MAIL_CONCURRENCY = 5;

export const TARGET_KINDS: ReminderTargetKind[] = ["oneonone", "meeting", "series", "booking"];

/**
 * 入力された設定を検証して整える（不正なら null）。items は {days: 何日前か（0=当日）, hour: 何時か}。
 * リマインドを受け取る（items が空でない）ときは、「当日」の項目がかならず入る（入っていなければ、当日の9時を足す）。
 * 当日のほかに、何日前かが重ならない最大2つまで足せる
 */
export function normalizeSetting(raw: { items?: unknown; channel?: unknown }): ReminderSetting | null {
  if (!Array.isArray(raw.items) || raw.items.length > 3) return null;
  const items: ReminderItem[] = [];
  for (const x of raw.items as Array<{ days?: unknown; hour?: unknown }>) {
    const days = Number(x?.days);
    const hour = Number(x?.hour);
    if (!Number.isInteger(days) || days < 0 || days > MAX_REMIND_DAYS) return null;
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
    if (items.some((i) => i.days === days)) return null;
    items.push({ days, hour });
  }
  if (raw.channel !== "home" && raw.channel !== "email" && raw.channel !== "both") return null;
  if (items.length > 0 && !items.some((i) => i.days === 0)) items.push({ days: 0, hour: DEFAULT_HOUR });
  if (items.filter((i) => i.days > 0).length > 2) return null;
  return { items: items.sort((a, b) => b.days - a.days), channel: raw.channel };
}

/** DBの値から設定を作る。以前の形式（何日前かの数字だけの配列）は、朝8時として読む。「当日」の項目がない設定には、当日の9時を足す */
export function parseSetting(itemsJson: string | null | undefined, channel: string | null | undefined): ReminderSetting {
  try {
    const raw = JSON.parse(itemsJson ?? "[1]") as unknown;
    const items = Array.isArray(raw) ? raw.map((x) => (typeof x === "number" ? { days: x, hour: LEGACY_HOUR } : x)) : null;
    const parsed = normalizeSetting({ items, channel });
    if (parsed) return parsed;
  } catch { /* 既定に戻す */ }
  return { ...DEFAULT_REMINDER, items: DEFAULT_REMINDER.items.map((i) => ({ ...i })) };
}

// ---- タイムゾーン計算 ----
type Parts = { y: number; m: number; d: number; h: number; mi: number };
function tzParts(ts: number, tz: string): Parts {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
  }).formatToParts(new Date(ts * 1000));
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute") };
}
/** その地域の「y年m月d日 h:mi」の瞬間（UNIX秒） */
function zonedEpoch(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const wanted = Date.UTC(y, m - 1, d, h, mi) / 1000;
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = tzParts(guess, tz);
    guess += wanted - Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) / 1000;
  }
  return guess;
}
const dayNumber = (p: { y: number; m: number; d: number }): number => Date.UTC(p.y, p.m - 1, p.d) / 86400000;

/** N日前のH時（その人のタイムゾーン）の瞬間 */
export function reminderTime(startsAt: number, daysBefore: number, hour: number, tz: string): number {
  const s = tzParts(startsAt, tz);
  const day = new Date(Date.UTC(s.y, s.m - 1, s.d - daysBefore));
  return zonedEpoch(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, 0, tz);
}
function whenWord(startsAt: number, now: number, tz: string): string {
  const diff = dayNumber(tzParts(startsAt, tz)) - dayNumber(tzParts(now, tz));
  return diff <= 0 ? "今日" : diff === 1 ? "明日" : `${diff}日後`;
}

/** 保存してある文面の「7日後」などを、いま見たときの本当の残り日数に直す（届いた日から日がたっても、文面と実際の日数がずれないように） */
export function refreshNoticeTitle(title: string, startsAt: number, now: number, tz: string): string {
  return title.replace(/^(⏰\s*)(今日|明日|\d+日後)(は)/, (_m, head: string, _old: string, tail: string) => `${head}${whenWord(startsAt, now, tz)}${tail}`);
}

// ---- 予定の洗い出し ----
type Occurrence = {
  kind: "oneonone" | "meeting" | "booking" | "referral_plan" | "visitor_candidate";
  refId: string;
  seriesId: string | null;
  startsAt: number;
  endsAt: number | null;
  title: string;
  kindLabel: string;
  participants: Set<string>;
  conferenceUrl: string | null;
  hostId: string | null;
  hostName: string | null;
  path: string;
  /** 通知の見出しを、「明日」などの言葉から作る（なければ「⏰ 明日は「予定名」です」） */
  noticeTitle?: (word: string) => string;
  /** 日付だけの予定の、日付の表示（なければ、日時の表示を使う） */
  dateOnlyText?: string;
};

type MemberRow = { id: string; name: string; email: string; timezone: string | null };

/** 日付（"2026-12-20"）の、その人のタイムゾーンでの終わり（23:59:59）の瞬間 */
export function endOfDateEpoch(date: string, tz: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  return zonedEpoch(Number(m[1]), Number(m[2]), Number(m[3]) + 1, 0, 0, tz) - 1;
}
const WEEKDAY = ["日", "月", "火", "水", "木", "金", "土"];
function dateOnlyLabel(startsAt: number, tz: string): string {
  const p = tzParts(startsAt, tz);
  return `${p.y}年${p.m}月${p.d}日(${WEEKDAY[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()]})`;
}

const REFERRAL_PATH = "/enishi/candidates";
const VISITOR_PATH = "/visitor-candidates";

/** リファーラル予定・ビジター招待候補の「日付だけの予定」を洗い出す（登録した本人だけが相手） */
async function loadDatedPlans(db: Db, now: number, to: number, activeIds: Set<string>, nameById: Map<string, string>, tzOf: (memberId: string) => string): Promise<Occurrence[]> {
  const out: Occurrence[] = [];

  const plans = await db.select().from(schema.referralPlans)
    .where(and(gte(schema.referralPlans.dueAt, now), lte(schema.referralPlans.dueAt, to))).all();
  const livePlans = plans.filter((r) => activeIds.has(r.ownerMemberId) && activeIds.has(r.memberId)
    && !(isReferralPlanStatus(r.status) && isReferralPlanStatusEnded(r.status)) && r.completedAt === null);
  if (livePlans.length > 0) {
    const contacts = await db.select({ id: schema.externalContacts.id, name: schema.externalContacts.name }).from(schema.externalContacts)
      .where(inArray(schema.externalContacts.id, [...new Set(livePlans.map((r) => r.contactId))])).all();
    const contactName = new Map(contacts.map((c) => [c.id, c.name]));
    for (const r of livePlans) {
      const contact = contactName.get(r.contactId);
      if (!contact) continue;
      const member = nameById.get(r.memberId) ?? "メンバー";
      out.push({
        kind: "referral_plan", refId: r.id, seriesId: null, startsAt: r.dueAt, endsAt: null,
        title: `${contact}さんを${member}さんへ紹介`, kindLabel: "リファーラル紹介",
        participants: new Set([r.ownerMemberId]), conferenceUrl: null, hostId: null, hostName: null, path: REFERRAL_PATH,
        noticeTitle: (word) => `⏰ ${word}は、${contact}さんを${member}さんへ紹介する予定日です`,
        dateOnlyText: dateOnlyLabel(r.dueAt, tzOf(r.ownerMemberId)),
      });
    }
  }

  const visitors = await db.select().from(schema.visitorCandidates).all();
  const liveVisitors = visitors.filter((v) => v.registerDate && activeIds.has(v.ownerMemberId) && isVisitorPending(v.status));
  if (liveVisitors.length > 0) {
    const contacts = await db.select({ id: schema.externalContacts.id, name: schema.externalContacts.name }).from(schema.externalContacts)
      .where(inArray(schema.externalContacts.id, [...new Set(liveVisitors.map((v) => v.contactId))])).all();
    const contactName = new Map(contacts.map((c) => [c.id, c.name]));
    for (const v of liveVisitors) {
      const contact = contactName.get(v.contactId);
      const startsAt = endOfDateEpoch(v.registerDate as string, tzOf(v.ownerMemberId));
      if (!contact || startsAt === null || startsAt < now || startsAt > to) continue;
      out.push({
        kind: "visitor_candidate", refId: v.id, seriesId: null, startsAt, endsAt: null,
        title: `${contact}さんのビジター登録`, kindLabel: "ビジター登録",
        participants: new Set([v.ownerMemberId]), conferenceUrl: null, hostId: null, hostName: null, path: VISITOR_PATH,
        noticeTitle: (word) => `⏰ ${word}は、${contact}さんのビジター登録予定日です`,
        dateOnlyText: dateOnlyLabel(startsAt, tzOf(v.ownerMemberId)),
      });
    }
  }
  return out;
}

/** ビジター登録予定日のリマインドを届けるのは、まだ登録前の候補だけ（登録済み・参加・保留・取りやめは、追いかけなくてよい） */
function isVisitorPending(status: string): boolean {
  if (!isVisitorStatus(status)) return true;
  const s: VisitorCandidateStatus = status;
  return s !== "registered" && !isVisitorStatusEnded(s);
}

async function loadOccurrences(db: Db, now: number, activeIds: Set<string>, nameById: Map<string, string>, tzOf: (memberId: string) => string): Promise<Occurrence[]> {
  const to = now + HORIZON_DAYS * 86400;
  const out: Occurrence[] = [];

  // ---- ミーティング・定例会の開催回 ----
  const rows = await db
    .select({ m: schema.meetings, cand: schema.meetingDateCandidates })
    .from(schema.meetingDateCandidates)
    .innerJoin(schema.meetings, eq(schema.meetings.id, schema.meetingDateCandidates.meetingId))
    .where(and(
      eq(schema.meetings.status, "confirmed"),
      or(eq(schema.meetingDateCandidates.isConfirmed, 1), eq(schema.meetings.confirmedCandidateId, schema.meetingDateCandidates.id)),
      gte(schema.meetingDateCandidates.startsAt, now),
      lte(schema.meetingDateCandidates.startsAt, to),
    ))
    .all();
  if (rows.length > 0) {
    const meetingIds = [...new Set(rows.map((r) => r.m.id))];
    const teamIds = [...new Set(rows.filter((r) => r.m.scope === "team" && r.m.teamId).map((r) => r.m.teamId as string))];
    const collabIds = [...new Set(rows.filter((r) => r.m.scope === "collab_team" && r.m.collabTeamId).map((r) => r.m.collabTeamId as string))];
    const [invitees, declines, absences, noResponses, teamRows, collabRows] = await Promise.all([
      db.select().from(schema.meetingInvitees).where(inArray(schema.meetingInvitees.meetingId, meetingIds)).all(),
      db.select().from(schema.meetingDeclines).where(inArray(schema.meetingDeclines.meetingId, meetingIds)).all(),
      db.select().from(schema.meetingAttendances)
        .where(and(inArray(schema.meetingAttendances.meetingId, meetingIds), eq(schema.meetingAttendances.status, "absent"))).all(),
      db.select().from(schema.meetingResponses)
        .where(and(inArray(schema.meetingResponses.meetingId, meetingIds), eq(schema.meetingResponses.availability, "no"))).all(),
      teamIds.length > 0 ? db.select().from(schema.teamMembers).where(inArray(schema.teamMembers.teamId, teamIds)).all() : Promise.resolve([]),
      collabIds.length > 0
        ? db.select().from(schema.collabTeamMembers)
            .where(and(inArray(schema.collabTeamMembers.teamId, collabIds), eq(schema.collabTeamMembers.status, "active"))).all()
        : Promise.resolve([]),
    ]);
    const group = <T,>(list: T[], key: (x: T) => string, val: (x: T) => string) => {
      const map = new Map<string, Set<string>>();
      for (const x of list) { const k = key(x); (map.get(k) ?? map.set(k, new Set()).get(k)!).add(val(x)); }
      return map;
    };
    const inviteesBy = group(invitees, (x) => x.meetingId, (x) => x.memberId);
    const declinesBy = group(declines, (x) => x.meetingId, (x) => x.memberId);
    const teamBy = group(teamRows, (x) => x.teamId, (x) => x.memberId);
    const collabBy = group(collabRows, (x) => x.teamId, (x) => x.memberId);
    const absentBy = new Set(absences.map((a) => `${a.meetingId}|${a.candidateId ?? ""}|${a.memberId}`));
    const noBy = new Set(noResponses.filter((r) => r.memberId).map((r) => `${r.meetingId}|${r.candidateId}|${r.memberId}`));

    for (const { m, cand } of rows) {
      const base: Iterable<string> =
        m.scope === "all" ? activeIds
        : m.scope === "team" ? (teamBy.get(m.teamId ?? "") ?? [])
        : m.scope === "collab_team" ? (collabBy.get(m.collabTeamId ?? "") ?? [])
        : (inviteesBy.get(m.id) ?? []);
      const participants = new Set<string>();
      for (const id of [...base, m.hostMemberId]) {
        if (!activeIds.has(id)) continue;
        if (id !== m.hostMemberId) {
          if (declinesBy.get(m.id)?.has(id)) continue;
          if (absentBy.has(`${m.id}|${cand.id}|${id}`) || absentBy.has(`${m.id}||${id}`)) continue;
          if (noBy.has(`${m.id}|${cand.id}|${id}`)) continue;
        }
        participants.add(id);
      }
      out.push({
        kind: "meeting", refId: m.id, seriesId: m.seriesId ?? null,
        startsAt: cand.startsAt, endsAt: cand.endsAt,
        title: m.title, kindLabel: m.seriesId ? "定例会" : "ミーティング",
        participants, conferenceUrl: cand.conferenceUrl ?? m.conferenceUrl ?? null,
        hostId: m.hostMemberId, hostName: nameById.get(m.hostMemberId) ?? null, path: `/meetings/${m.id}`,
      });
    }
  }

  // ---- 1to1（メンバー同士。日時が決まっているもの） ----
  const sessions = await db.select().from(schema.oneOnOneSessions)
    .where(and(
      eq(schema.oneOnOneSessions.status, "accepted"),
      gte(schema.oneOnOneSessions.scheduledFor, now - 86400),
      lte(schema.oneOnOneSessions.scheduledFor, to + 86400),
    )).all();
  const sessionIds = sessions.map((s) => s.id);
  const sessionBookings = sessionIds.length > 0
    ? await db.select().from(schema.bookings)
        .where(and(inArray(schema.bookings.oneOnOneSessionId, sessionIds), eq(schema.bookings.status, "confirmed"))).all()
    : [];
  const bookingBySession = new Map(sessionBookings.map((b) => [b.oneOnOneSessionId as string, b]));
  for (const s of sessions) {
    const booking = bookingBySession.get(s.id);
    const startsAt = booking ? Math.floor(new Date(booking.startAtUtc).getTime() / 1000) : (s.scheduledFor as number);
    if (!(startsAt >= now && startsAt <= to)) continue;
    const endsAt = booking ? Math.floor(new Date(booking.endAtUtc).getTime() / 1000) : startsAt + (s.customDurationMinutes ?? 30) * 60;
    for (const [me, partner] of [[s.requesterId, s.responderId], [s.responderId, s.requesterId]] as const) {
      if (!activeIds.has(me)) continue;
      out.push({
        kind: "oneonone", refId: s.id, seriesId: null, startsAt, endsAt,
        title: oneOnOneTitle(s.customTitle, nameById.get(s.requesterId), nameById.get(s.responderId)),
        kindLabel: "1to1", participants: new Set([me]),
        conferenceUrl: booking?.conferenceUrl ?? s.manualConferenceUrl ?? null,
        hostId: null, hostName: null, path: `/oneonone/${s.id}`,
      });
    }
  }

  // ---- 外部ゲストとの1to1（メンバー同士の1to1に結びついていない予約）。予約を受けた側のメンバーに届ける ----
  const nowIso = new Date(now * 1000).toISOString();
  const bookingRows = await db.select().from(schema.bookings)
    .where(and(
      eq(schema.bookings.status, "confirmed"),
      gte(schema.bookings.startAtUtc, nowIso),
      lte(schema.bookings.startAtUtc, new Date(to * 1000).toISOString()),
    )).all();
  for (const b of bookingRows) {
    if (b.oneOnOneSessionId) continue;
    const participants = new Set([b.hostMemberId, ...(b.guestMemberId ? [b.guestMemberId] : [])].filter((id) => activeIds.has(id)));
    if (participants.size === 0) continue;
    const startsAt = Math.floor(new Date(b.startAtUtc).getTime() / 1000);
    out.push({
      kind: "booking", refId: b.id, seriesId: null, startsAt, endsAt: Math.floor(new Date(b.endAtUtc).getTime() / 1000),
      title: `${b.guestName}さんとの1to1`, kindLabel: "1to1", participants,
      conferenceUrl: b.conferenceUrl ?? null, hostId: null, hostName: null, path: "/meetings",
    });
  }

  // ---- 日付だけの予定（リファーラル予定の紹介予定日・ビジター登録予定日） ----
  out.push(...await loadDatedPlans(db, now, to, activeIds, nameById, tzOf));
  return out;
}

// ---- 実行 ----
export type ReminderRunResult = { occurrences: number; sent: number; skipped: number };

export async function runEventReminders(db: Db, env: Env, now: number = Math.floor(Date.now() / 1000)): Promise<ReminderRunResult> {
  const design = await db.select({ appTitle: schema.cardDesigns.appTitle, timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get();
  const appTitle = design?.appTitle ?? "白樺クエスト";
  const systemTz = design?.timezone ?? "Asia/Tokyo";
  const appUrl = getFrontendUrl(env);

  const members: MemberRow[] = await db.select({
    id: schema.members.id, name: schema.members.name, email: schema.members.email, timezone: schema.members.timezone,
  }).from(schema.members).where(eq(schema.members.status, "active")).all();
  const memberById = new Map(members.map((m) => [m.id, m]));
  const activeIds = new Set(members.map((m) => m.id));
  const nameById = new Map(members.map((m) => [m.id, m.name]));

  const tzOf = (memberId: string): string => memberById.get(memberId)?.timezone ?? systemTz;
  const occurrences = await loadOccurrences(db, now, activeIds, nameById, tzOf);
  if (occurrences.length === 0) return { occurrences: 0, sent: 0, skipped: 0 };

  const [defaultRows, overrideRows, noticeRows] = await Promise.all([
    db.select().from(schema.memberReminderSettings).all(),
    db.select().from(schema.reminderOverrides).all(),
    db.select({
      memberId: schema.reminderNotices.memberId, kind: schema.reminderNotices.kind, refId: schema.reminderNotices.refId,
      startsAt: schema.reminderNotices.startsAt, daysBefore: schema.reminderNotices.daysBefore,
    }).from(schema.reminderNotices).where(gte(schema.reminderNotices.startsAt, now)).all(),
  ]);
  const defaults = new Map(defaultRows.map((r) => [r.memberId, parseSetting(r.daysJson, r.channel)]));
  const overrides = new Map(overrideRows.map((r) => [`${r.memberId}|${r.targetKind}|${r.targetId}`, parseSetting(r.daysJson, r.channel)]));
  const done = new Set(noticeRows.map((r) => `${r.memberId}|${r.kind}|${r.refId}|${r.startsAt}|${r.daysBefore}`));

  const mailer = new MailService(db, env);
  const mailJobs: Array<() => Promise<void>> = [];
  let sent = 0;
  let skipped = 0;

  for (const occ of occurrences) {
    for (const memberId of occ.participants) {
      const member = memberById.get(memberId);
      if (!member) continue;
      const setting =
        overrides.get(`${memberId}|${occ.kind}|${occ.refId}`)
        ?? (occ.seriesId ? overrides.get(`${memberId}|series|${occ.seriesId}`) : undefined)
        ?? defaults.get(memberId) ?? DEFAULT_REMINDER;
      if (setting.items.length === 0) continue;

      const tz = member.timezone ?? systemTz;
      // 時刻を過ぎていて、まだ記録のないものを、日数の少ない順に並べる
      const due = [...setting.items].sort((a, b) => a.days - b.days)
        .filter((it) => reminderTime(occ.startsAt, it.days, it.hour, tz) <= now && !done.has(`${memberId}|${occ.kind}|${occ.refId}|${occ.startsAt}|${it.days}`));
      if (due.length === 0) continue;

      const [nearest, ...older] = due;
      const fresh = now - reminderTime(occ.startsAt, nearest.days, nearest.hour, tz) <= GRACE_SECONDS;
      for (const it of fresh ? older : due) {
        await db.insert(schema.reminderNotices).values({
          id: newId(), memberId, kind: occ.kind, refId: occ.refId, startsAt: occ.startsAt, daysBefore: it.days, status: "skipped",
          channel: setting.channel, title: occ.title, body: "", linkPath: occ.path, readAt: now, createdAt: now,
        }).onConflictDoNothing();
        skipped++;
      }
      if (!fresh) continue;

      const word = whenWord(occ.startsAt, now, tz);
      const dateText = occ.dateOnlyText ?? formatRange(occ.startsAt, occ.endsAt, tz);
      const title = occ.noticeTitle ? occ.noticeTitle(word) : `⏰ ${word}は「${occ.title}」です`;
      const body = `${dateText}${occ.conferenceUrl ? `\n📹 ${occ.conferenceUrl}` : ""}`;
      await db.insert(schema.reminderNotices).values({
        id: newId(), memberId, kind: occ.kind, refId: occ.refId, startsAt: occ.startsAt, daysBefore: nearest.days, status: "sent",
        channel: setting.channel, title, body, linkPath: occ.path, readAt: null, createdAt: now,
      }).onConflictDoNothing();
      sent++;

      // ホーム画面だけの設定でも、プッシュ通知を購読している端末には、すぐに届ける（メールもある設定では、メールと同じ内容のプッシュ通知が、メールの送信とあわせて届く）
      if (setting.channel === "home") {
        mailJobs.push(() => sendPushToMember(db, env, memberId, { title, body: dateText, url: occ.path })
          .catch((e) => console.error("[reminder push] failed", memberId, occ.kind, occ.refId, e)));
      }
      if ((setting.channel === "email" || setting.channel === "both") && member.email) {
        const detailLines = [
          occ.hostName && occ.hostId !== memberId ? `👤 主催：${occ.hostName}` : "",
          occ.conferenceUrl ? `📹 会議URL\n${occ.conferenceUrl}` : "",
        ].filter(Boolean);
        mailJobs.push(() => mailer.send("event_reminder", member.email, {
          appTitle, memberName: member.name, whenWord: word, kindLabel: occ.kindLabel, title: occ.title, dateText,
          detailBlock: detailLines.length > 0 ? `${detailLines.join("\n")}\n\n` : "",
          pageUrl: `${appUrl}${occ.path}`, settingsUrl: `${appUrl}/me`,
        }).catch((e) => console.error("[reminder mail] failed", memberId, occ.kind, occ.refId, e)));
      }
    }
  }

  for (let i = 0; i < mailJobs.length; i += MAIL_CONCURRENCY) {
    await Promise.all(mailJobs.slice(i, i + MAIL_CONCURRENCY).map((job) => job()));
  }
  return { occurrences: occurrences.length, sent, skipped };
}

// ---- ホーム画面に出すリマインド ----
export type ReminderNoticeView = { id: string; kind: string; refId: string; title: string; body: string; linkPath: string | null; startsAt: number; createdAt: number };

/** 自分宛てのホーム画面のリマインド（まだ始まっていない予定で、いまも有効なもの）。中止・日程変更で無効になったものは出さない */
export async function listHomeNotices(db: Db, memberId: string, now: number = Math.floor(Date.now() / 1000)): Promise<ReminderNoticeView[]> {
  const rows = await db.select().from(schema.reminderNotices)
    .where(and(
      eq(schema.reminderNotices.memberId, memberId), eq(schema.reminderNotices.status, "sent"),
      gte(schema.reminderNotices.startsAt, now),
    )).all();
  const shown = rows.filter((r) => r.readAt === null && (r.channel === "home" || r.channel === "both"));
  if (shown.length === 0) return [];

  const meetingIds = shown.filter((r) => r.kind === "meeting").map((r) => r.refId);
  const sessionIds = shown.filter((r) => r.kind === "oneonone").map((r) => r.refId);
  const bookingIds = shown.filter((r) => r.kind === "booking").map((r) => r.refId);
  const planIds = shown.filter((r) => r.kind === "referral_plan").map((r) => r.refId);
  const visitorIds = shown.filter((r) => r.kind === "visitor_candidate").map((r) => r.refId);
  const [meetingRows, sessionRows, bookingRows, planRows, visitorRows, ownerRow, designRow] = await Promise.all([
    meetingIds.length > 0
      ? db.select({ id: schema.meetings.id, status: schema.meetings.status, startsAt: schema.meetingDateCandidates.startsAt })
          .from(schema.meetingDateCandidates)
          .innerJoin(schema.meetings, eq(schema.meetings.id, schema.meetingDateCandidates.meetingId))
          .where(and(inArray(schema.meetings.id, meetingIds),
            or(eq(schema.meetingDateCandidates.isConfirmed, 1), eq(schema.meetings.confirmedCandidateId, schema.meetingDateCandidates.id)))).all()
      : Promise.resolve([]),
    sessionIds.length > 0 ? db.select().from(schema.oneOnOneSessions).where(inArray(schema.oneOnOneSessions.id, sessionIds)).all() : Promise.resolve([]),
    bookingIds.length > 0 ? db.select().from(schema.bookings).where(inArray(schema.bookings.id, bookingIds)).all() : Promise.resolve([]),
    planIds.length > 0 ? db.select().from(schema.referralPlans).where(inArray(schema.referralPlans.id, planIds)).all() : Promise.resolve([]),
    visitorIds.length > 0 ? db.select().from(schema.visitorCandidates).where(inArray(schema.visitorCandidates.id, visitorIds)).all() : Promise.resolve([]),
    db.select({ timezone: schema.members.timezone }).from(schema.members).where(eq(schema.members.id, memberId)).get(),
    db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get(),
  ]);
  const ownerTz = ownerRow?.timezone ?? designRow?.timezone ?? "Asia/Tokyo";
  // 日付が変わった・終了した（完了・辞退・保留、登録済みなど）ものは、出さない
  const planStart = new Map(planRows
    .filter((p) => p.ownerMemberId === memberId && p.completedAt === null && !(isReferralPlanStatus(p.status) && isReferralPlanStatusEnded(p.status)))
    .map((p) => [p.id, p.dueAt]));
  const visitorStart = new Map(visitorRows
    .filter((v) => v.ownerMemberId === memberId && v.registerDate && isVisitorPending(v.status))
    .map((v) => [v.id, endOfDateEpoch(v.registerDate as string, ownerTz)]));
  const meetingStarts = new Map<string, Set<number>>();
  for (const m of meetingRows) {
    if (m.status !== "confirmed") continue;
    (meetingStarts.get(m.id) ?? meetingStarts.set(m.id, new Set()).get(m.id)!).add(m.startsAt);
  }
  const sessionStart = new Map<string, number>();
  const sessionBookings = sessionIds.length > 0
    ? await db.select().from(schema.bookings)
        .where(and(inArray(schema.bookings.oneOnOneSessionId, sessionIds), eq(schema.bookings.status, "confirmed"))).all()
    : [];
  const bookingOfSession = new Map(sessionBookings.map((b) => [b.oneOnOneSessionId as string, b]));
  for (const s of sessionRows) {
    if (s.status !== "accepted") continue;
    const b = bookingOfSession.get(s.id);
    sessionStart.set(s.id, b ? Math.floor(new Date(b.startAtUtc).getTime() / 1000) : (s.scheduledFor ?? 0));
  }
  const bookingStart = new Map(bookingRows.filter((b) => b.status === "confirmed").map((b) => [b.id, Math.floor(new Date(b.startAtUtc).getTime() / 1000)]));

  const valid = shown.filter((r) =>
    r.kind === "meeting" ? meetingStarts.get(r.refId)?.has(r.startsAt)
    : r.kind === "oneonone" ? sessionStart.get(r.refId) === r.startsAt
    : r.kind === "referral_plan" ? planStart.get(r.refId) === r.startsAt
    : r.kind === "visitor_candidate" ? visitorStart.get(r.refId) === r.startsAt
    : bookingStart.get(r.refId) === r.startsAt);
  // 同じ予定に複数のリマインドが届いている（例：昨日の「明日は〜です」と、今朝の「今日は〜です」）ときは、いちばん新しい1件だけを出す。
  // 古いほうは、予定が日付のうえで近づいているのに「明日」などと出てしまい、重なって紛らわしいため
  const latest = new Map<string, (typeof valid)[number]>();
  for (const r of valid) {
    const key = `${r.kind}|${r.refId}|${r.startsAt}`;
    const cur = latest.get(key);
    if (!cur || r.createdAt > cur.createdAt || (r.createdAt === cur.createdAt && r.daysBefore < cur.daysBefore)) latest.set(key, r);
  }
  return [...latest.values()]
    .sort((a, b) => a.startsAt - b.startsAt)
    .map((r) => ({ id: r.id, kind: r.kind, refId: r.refId, title: refreshNoticeTitle(r.title, r.startsAt, now, ownerTz), body: r.body, linkPath: r.linkPath, startsAt: r.startsAt, createdAt: r.createdAt }));
}

export type ReminderHistoryView = ReminderNoticeView & { readAt: number | null };
const HISTORY_LIMIT = 30;

/** 「通知」画面の履歴: 確認済みのもの、または予定が始まって、もう確認できなくなったもの（新しい順） */
export async function listNoticeHistory(db: Db, memberId: string, now: number = Math.floor(Date.now() / 1000)): Promise<ReminderHistoryView[]> {
  const rows = await db.select().from(schema.reminderNotices)
    .where(and(eq(schema.reminderNotices.memberId, memberId), eq(schema.reminderNotices.status, "sent")))
    .orderBy(desc(schema.reminderNotices.createdAt)).all();
  const [ownerRow, designRow] = await Promise.all([
    db.select({ timezone: schema.members.timezone }).from(schema.members).where(eq(schema.members.id, memberId)).get(),
    db.select({ timezone: schema.cardDesigns.timezone }).from(schema.cardDesigns).get(),
  ]);
  const ownerTz = ownerRow?.timezone ?? designRow?.timezone ?? "Asia/Tokyo";
  return rows
    .filter((r) => (r.channel === "home" || r.channel === "both") && (r.readAt !== null || r.startsAt < now))
    .slice(0, HISTORY_LIMIT)
    // まだ始まっていない予定は、いまの残り日数で表す。始まった予定は、届いたときの文面のまま
    .map((r) => ({ id: r.id, kind: r.kind, refId: r.refId, title: r.startsAt >= now ? refreshNoticeTitle(r.title, r.startsAt, now, ownerTz) : r.title, body: r.body, linkPath: r.linkPath, startsAt: r.startsAt, createdAt: r.createdAt, readAt: r.readAt }));
}

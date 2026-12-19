// Google Calendar API / OAuth トークンリフレッシュのラッパー
import type { EventAttendee, EventReminders, EventTransparency, EventVisibility } from "@shared/google-calendar-event";

export type BusyBlock = { start: string; end: string };

export type CalendarEventResult = {
  eventId: string;
  meetUrl: string | null;
};

export type CalendarListEntry = {
  id: string;
  summary: string;
  primary: boolean;
  /** Googleのカレンダー画面で、左のチェックボックスが付いている（表示中）かどうか */
  selected: boolean;
  /** owner: 自分のカレンダー（Googleの「マイカレンダー」）／それ以外: 共有・購読しているカレンダー（「他のカレンダー」） */
  accessRole: string;
  /** 祝日・誕生日などの自動カレンダー。予定が多く「埋まっている時間」として扱うと困るため、初期選択から外す */
  kind: "normal" | "holiday" | "birthday";
};

function calendarKind(id: string): CalendarListEntry["kind"] {
  if (id.endsWith("#holiday@group.v.calendar.google.com")) return "holiday";
  if (id.endsWith("#contacts@group.v.calendar.google.com")) return "birthday";
  return "normal";
}

/** 連携アカウントが参照可能なカレンダー一覧（空き状況判定の選択肢用） */
export async function fetchCalendarList(accessToken: string): Promise<CalendarListEntry[]> {
  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=freeBusyReader&maxResults=250",
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Google calendarList failed: ${res.status} ${body}`);
  }
  const json = (await res.json()) as {
    items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean; selected?: boolean; accessRole?: string }[];
  };
  return (json.items ?? []).map((it) => ({
    id: it.id,
    summary: it.summaryOverride ?? it.summary ?? it.id,
    primary: !!it.primary,
    selected: !!it.selected,
    accessRole: it.accessRole ?? "reader",
    kind: calendarKind(it.id),
  }));
}

/**
 * 空き状況の確認対象の初期値。Googleでチェックが付いているカレンダー（祝日・誕生日は除く）。
 * メインカレンダーは必ず含める。
 */
export function suggestBusyCalendars(calendars: CalendarListEntry[]): { id: string; summary: string }[] {
  const picked = calendars.filter((cal) => cal.primary || (cal.selected && cal.kind === "normal"));
  return picked.map((cal) => ({ id: cal.id, summary: cal.summary }));
}

/**
 * 予定の「くわしい項目」（通知・ゲスト・色・公開設定・予定の状態・くり返し）。
 * 指定しなかった項目は、作成のときは既定のまま、更新のときは今の値のまま残す。
 * colorId に null を渡すと、色を「カレンダーの色」に戻す。
 */
export type EventExtras = {
  colorId?: string | null;
  visibility?: EventVisibility;
  transparency?: EventTransparency;
  reminders?: EventReminders;
  attendees?: EventAttendee[];
  guestsCanModify?: boolean;
  guestsCanInviteOthers?: boolean;
  guestsCanSeeOtherGuests?: boolean;
  /** Googleの RRULE（作成のときだけ） */
  recurrence?: string[];
  /** ゲストへのメール通知（既定は送る） */
  sendUpdates?: "all" | "none";
};

function extrasToBody(x: EventExtras | undefined): Record<string, unknown> {
  if (!x) return {};
  const out: Record<string, unknown> = {};
  if (x.colorId !== undefined) out.colorId = x.colorId; // null は「色をもとに戻す」
  if (x.visibility !== undefined) out.visibility = x.visibility;
  if (x.transparency !== undefined) out.transparency = x.transparency;
  if (x.reminders !== undefined) out.reminders = { useDefault: x.reminders.useDefault, overrides: x.reminders.useDefault ? [] : x.reminders.overrides };
  if (x.attendees !== undefined) {
    out.attendees = x.attendees.map((a) => ({
      email: a.email,
      ...(a.displayName ? { displayName: a.displayName } : {}),
      ...(a.responseStatus ? { responseStatus: a.responseStatus } : {}),
    }));
  }
  if (x.guestsCanModify !== undefined) out.guestsCanModify = x.guestsCanModify;
  if (x.guestsCanInviteOthers !== undefined) out.guestsCanInviteOthers = x.guestsCanInviteOthers;
  if (x.guestsCanSeeOtherGuests !== undefined) out.guestsCanSeeOtherGuests = x.guestsCanSeeOtherGuests;
  if (x.recurrence !== undefined) out.recurrence = x.recurrence;
  return out;
}

/** 日本時間（+9時間）の「日時の文字列」（"2026-12-20T09:00:00"）にする。くり返しの予定は、日本時間で指定しないと曜日がずれる */
function toJstLocal(utcIso: string): string {
  return new Date(new Date(utcIso).getTime() + 9 * 3600_000).toISOString().slice(0, 19);
}

export type InsertEventArgs = {
  accessToken: string;
  calendarId: string;
  summary: string;
  description: string;
  location?: string;
  startAtUtc: string;
  endAtUtc: string;
  attendeeEmails: string[];
  requestId: string;
  withMeet: boolean;
  /** false のとき、参加者への招待・通知（Googleからのメール）を送らない（既定は送る） */
  notify?: boolean;
  /** 終日の予定として作る（startDate・endDate は "YYYY-MM-DD"。終わりの日は含まない） */
  allDayDates?: { startDate: string; endDate: string };
  /** 通知・ゲスト・色・公開設定・くり返しなど。指定すると、reminders と attendeeEmails より優先する */
  extras?: EventExtras;
};

/** Calendar イベントを作成。withMeet=true のとき Google Meet URL を同時発行 */
export async function insertCalendarEvent(args: InsertEventArgs): Promise<CalendarEventResult> {
  const { accessToken, calendarId, summary, description, location, startAtUtc, endAtUtc,
    attendeeEmails, requestId, withMeet } = args;

  const extras = args.extras;
  // くり返しの予定は日本時間で指定する（UTCのままだと、朝の予定の曜日が前の日にずれる）
  const jst = !!extras?.recurrence?.length && !args.allDayDates;
  const body: Record<string, unknown> = {
    summary,
    description,
    ...(location !== undefined && { location }),
    ...(args.allDayDates
      ? { start: { date: args.allDayDates.startDate }, end: { date: args.allDayDates.endDate } }
      : jst
      ? { start: { dateTime: toJstLocal(startAtUtc), timeZone: "Asia/Tokyo" }, end: { dateTime: toJstLocal(endAtUtc), timeZone: "Asia/Tokyo" } }
      : { start: { dateTime: startAtUtc, timeZone: "UTC" }, end: { dateTime: endAtUtc, timeZone: "UTC" } }),
    attendees: args.notify === false ? [] : attendeeEmails.map((email) => ({ email })),
    reminders: { useDefault: false },
    ...extrasToBody(extras),
  };

  if (withMeet) {
    body.conferenceData = {
      createRequest: {
        requestId,
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  }

  const sendUpdates = extras?.sendUpdates ?? (args.notify === false ? "none" : "all");
  const qs = withMeet ? `?conferenceDataVersion=1&sendUpdates=${sendUpdates}` : `?sendUpdates=${sendUpdates}`;
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events${qs}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Google Calendar insertEvent failed: ${res.status} ${errBody}`);
  }

  const json = (await res.json()) as {
    id: string;
    conferenceData?: { entryPoints?: { uri: string; entryPointType: string }[] };
  };

  const meetUrl = json.conferenceData?.entryPoints?.find(
    (ep) => ep.entryPointType === "video"
  )?.uri ?? null;

  return { eventId: json.id, meetUrl };
}

/** Calendar イベントを削除 */
export async function deleteCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${eventId}?sendUpdates=all`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Google Calendar deleteEvent failed: ${res.status}`);
  }
}

export type CalendarEventItem = {
  id: string;
  calendarId: string;
  summary: string;
  startUtc: string;
  endUtc: string;
  allDay: boolean;
  /** Googleの「予定あり/予定なし」設定。未設定時は "opaque"（予定あり）扱い */
  transparency: "opaque" | "transparent";
  location: string | null;
  description: string | null;
  /** 会議のURL（Google Meet・Zoom・Teams など）。なければ null */
  meetUrl: string | null;
  /** Googleカレンダーで、その予定を開くリンク。なければ null */
  htmlLink: string | null;
  // ---- 編集画面で、今の設定を見せるための項目 ----
  colorId: string | null;
  visibility: EventVisibility;
  /** 通知の設定（自分のカレンダーでの設定）。Googleが返さないときは「標準の通知」 */
  reminders: EventReminders;
  attendees: EventAttendee[];
  guestsCanModify: boolean;
  guestsCanInviteOthers: boolean;
  guestsCanSeeOtherGuests: boolean;
  /** くり返しの予定の1回分のとき、もとの予定のID */
  recurringEventId: string | null;
  /** 自分が主催者か（主催者でないと、ゲストの追加などができないことがある） */
  isOrganizer: boolean;
};

/** 予定の場所・説明から、オンライン会議のURLを探す（Google Meet 以外の会議URLを、手で書いている場合のため） */
const MEETING_URL_RE = /https?:\/\/[^\s<>"')]*(?:zoom\.us|zoom\.com|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com|whereby\.com|around\.co|chime\.aws)[^\s<>"')]*/i;

export function findMeetingUrl(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) {
    const m = t ? MEETING_URL_RE.exec(t) : null;
    if (m) return m[0];
  }
  return null;
}

/** 指定カレンダーの予定一覧（タイトル付き）を取得する。終日予定は allDay:true として日付を00:00起点で返す */
export async function listEvents(
  accessToken: string,
  calendarId: string,
  timeMinUtc: string,
  timeMaxUtc: string
): Promise<CalendarEventItem[]> {
  const params = new URLSearchParams({
    timeMin: timeMinUtc,
    timeMax: timeMaxUtc,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Google Calendar listEvents failed: ${res.status} ${body}`);
  }
  const json = (await res.json()) as {
    items?: {
      id: string;
      summary?: string;
      status?: string;
      transparency?: "opaque" | "transparent";
      colorId?: string;
      visibility?: string;
      reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes?: number }[] };
      attendees?: { email?: string; displayName?: string; responseStatus?: string; organizer?: boolean; self?: boolean; resource?: boolean }[];
      guestsCanModify?: boolean;
      guestsCanInviteOthers?: boolean;
      guestsCanSeeOtherGuests?: boolean;
      recurringEventId?: string;
      organizer?: { self?: boolean };
      location?: string;
      description?: string;
      htmlLink?: string;
      hangoutLink?: string;
      conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }[];
  };
  return (json.items ?? [])
    .filter((it) => it.status !== "cancelled" && (it.start?.dateTime || it.start?.date))
    .map((it) => {
      const allDay = !it.start?.dateTime;
      return {
        id: it.id,
        calendarId,
        summary: it.summary ?? "(タイトルなし)",
        startUtc: it.start?.dateTime ?? `${it.start?.date}T00:00:00.000Z`,
        endUtc: it.end?.dateTime ?? `${it.end?.date}T00:00:00.000Z`,
        allDay,
        transparency: it.transparency ?? "opaque",
        location: it.location ?? null,
        description: it.description ?? null,
        meetUrl: it.hangoutLink
          ?? it.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video" && e.uri)?.uri
          ?? findMeetingUrl(it.location, it.description),
        htmlLink: it.htmlLink ?? null,
        colorId: it.colorId ?? null,
        visibility: it.visibility === "public" || it.visibility === "private" ? it.visibility : "default",
        reminders: {
          useDefault: it.reminders?.useDefault ?? true,
          overrides: (it.reminders?.overrides ?? [])
            .filter((r): r is { method: "popup" | "email"; minutes: number } => (r.method === "popup" || r.method === "email") && typeof r.minutes === "number"),
        },
        attendees: (it.attendees ?? []).filter((a) => a.email && !a.resource).map((a) => ({
          email: a.email as string,
          displayName: a.displayName ?? null,
          responseStatus: (["accepted", "declined", "tentative", "needsAction"] as const).find((v) => v === a.responseStatus),
          organizer: !!a.organizer,
          self: !!a.self,
        })),
        guestsCanModify: it.guestsCanModify ?? false,
        guestsCanInviteOthers: it.guestsCanInviteOthers ?? true,
        guestsCanSeeOtherGuests: it.guestsCanSeeOtherGuests ?? true,
        recurringEventId: it.recurringEventId ?? null,
        isOrganizer: it.organizer?.self ?? true,
      };
    });
}

export type UpdateEventArgs = {
  accessToken: string;
  calendarId: string;
  eventId: string;
  summary: string;
  location?: string;
  description?: string;
  /** 通知・ゲスト・色・公開設定など。指定した項目だけを変える */
  extras?: EventExtras;
  /** 終日⇔時間指定を切り替えるときに true（もう片方の形を消すため） */
  convertAllDay?: boolean;
  /** Google Meet のビデオ会議を、あとから追加する */
  addMeet?: boolean;
} & (
  // 終日予定は date（時刻・タイムゾーンなし）で指定する必要がある。dateTime を送ると
  // Google側が "Invalid start time" で拒否するため、時間指定の予定とは別の形にする。
  | { allDay: true; startDate: string; endDate: string }
  | { allDay?: false; startAtUtc: string; endAtUtc: string }
);

/**
 * Calendar イベントを更新する。Google Calendar API の PATCH は部分更新のため、
 * ここで指定したフィールドのみが上書きされ、参加者など未指定の項目はそのまま保持される。
 */
export async function updateCalendarEvent(args: UpdateEventArgs): Promise<void> {
  const { accessToken, calendarId, eventId, summary, location, description, extras } = args;
  // 終日⇔時間指定を切り替えるときは、もう片方（date か dateTime）を null で消す
  const timeFields = args.allDay
    ? { start: { date: args.startDate, ...(args.convertAllDay && { dateTime: null, timeZone: null }) }, end: { date: args.endDate, ...(args.convertAllDay && { dateTime: null, timeZone: null }) } }
    : { start: { dateTime: args.startAtUtc, timeZone: "UTC", ...(args.convertAllDay && { date: null }) }, end: { dateTime: args.endAtUtc, timeZone: "UTC", ...(args.convertAllDay && { date: null }) } };
  const meet = args.addMeet
    ? { conferenceData: { createRequest: { requestId: `manual-${Date.now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
    : {};
  const qs = `?sendUpdates=${extras?.sendUpdates ?? "all"}${args.addMeet ? "&conferenceDataVersion=1" : ""}`;
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}${qs}`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        summary,
        ...timeFields,
        ...(location !== undefined && { location }),
        ...(description !== undefined && { description }),
        ...extrasToBody(extras ? { ...extras, recurrence: undefined } : undefined),
        ...meet,
      }),
    }
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Google Calendar updateEvent failed: ${res.status} ${body}`);
  }
}

/**
 * 予定の説明（会議URLなど）・件名・日時のうち、指定したものだけを更新する。
 * 参加者などの未指定の項目はそのまま保持される（PATCH の部分更新）。
 * 会議URLを後から設定・変更したときに、すでにカレンダーにある予定へ反映するために使う。
 */
export async function patchCalendarEventFields(args: {
  accessToken: string;
  calendarId: string;
  eventId: string;
  summary?: string;
  description?: string;
  startAtUtc?: string;
  endAtUtc?: string;
}): Promise<void> {
  const { accessToken, calendarId, eventId, summary, description, startAtUtc, endAtUtc } = args;
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(summary !== undefined && { summary }),
        ...(description !== undefined && { description }),
        ...(startAtUtc !== undefined && { start: { dateTime: startAtUtc, timeZone: "UTC" } }),
        ...(endAtUtc !== undefined && { end: { dateTime: endAtUtc, timeZone: "UTC" } }),
      }),
    }
  );
  // 予定が（Google側で）すでに消されているときは、何もしない
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    const body = await res.text();
    throw new Error(`Google Calendar patchEvent failed: ${res.status} ${body}`);
  }
}

export type TokenResponse = {
  access_token: string;
  expires_in: number;
  token_type: string;
};

/** トークンリフレッシュ失敗時、呼び出し元が恒久的な失敗（再連携が必要）かどうかを判断できるよう HTTP ステータスを保持する */
export class TokenRefreshError extends Error {
  status: number;
  constructor(status: number, body: string) {
    super(`Google token refresh failed: ${status} ${body}`);
    this.status = status;
  }
}

/** refresh_token で新しい access_token を取得 */
export async function refreshGoogleToken(
  refreshToken: string,
  clientId: string,
  clientSecret: string
): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new TokenRefreshError(res.status, body);
  }
  return res.json() as Promise<TokenResponse>;
}

/** Google プロフィール情報取得 */
export async function fetchGoogleUserInfo(accessToken: string): Promise<{
  email: string;
  sub: string;
}> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Google userinfo failed: ${res.status}`);
  return res.json() as Promise<{ email: string; sub: string }>;
}

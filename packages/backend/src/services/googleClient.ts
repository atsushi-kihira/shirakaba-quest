// Google Calendar API / OAuth トークンリフレッシュのラッパー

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
};

/** Calendar イベントを作成。withMeet=true のとき Google Meet URL を同時発行 */
export async function insertCalendarEvent(args: InsertEventArgs): Promise<CalendarEventResult> {
  const { accessToken, calendarId, summary, description, location, startAtUtc, endAtUtc,
    attendeeEmails, requestId, withMeet } = args;

  const body: Record<string, unknown> = {
    summary,
    description,
    ...(location !== undefined && { location }),
    start: { dateTime: startAtUtc, timeZone: "UTC" },
    end:   { dateTime: endAtUtc,   timeZone: "UTC" },
    attendees: args.notify === false ? [] : attendeeEmails.map((email) => ({ email })),
    reminders: { useDefault: false },
  };

  if (withMeet) {
    body.conferenceData = {
      createRequest: {
        requestId,
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  }

  const sendUpdates = args.notify === false ? "none" : "all";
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
  const { accessToken, calendarId, eventId, summary, location, description } = args;
  const timeFields = args.allDay
    ? { start: { date: args.startDate }, end: { date: args.endDate } }
    : { start: { dateTime: args.startAtUtc, timeZone: "UTC" }, end: { dateTime: args.endAtUtc, timeZone: "UTC" } };
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=all`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        summary,
        ...timeFields,
        ...(location !== undefined && { location }),
        ...(description !== undefined && { description }),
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

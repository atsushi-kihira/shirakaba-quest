// =============================================================
// 自分のGoogleカレンダーの予定を、アプリから作る・直すときの「入力項目」の共通定義
//   （画面とサーバーの両方で使う：通知・ゲスト・色・公開設定・予定の状態・くり返し など）
// =============================================================

/** 通知の方法：ポップアップ（スマホ・パソコンの通知）／メール */
export type EventReminderMethod = "popup" | "email";
export type EventReminder = { method: EventReminderMethod; minutes: number };

/** 通知の設定。useDefault=true のときは、そのカレンダーの標準の通知を使う */
export type EventReminders = { useDefault: boolean; overrides: EventReminder[] };

/** 通知は、Googleの仕様で最大5件・最大4週間前まで */
export const MAX_REMINDERS = 5;
export const MAX_REMINDER_MINUTES = 40320;

export type EventVisibility = "default" | "public" | "private";
/** opaque＝予定あり（その時間は埋まる）／transparent＝空き時間（予定が入っていても、予約は受け付ける） */
export type EventTransparency = "opaque" | "transparent";

/** ゲスト（招待する人）。メールアドレスで指定する */
export type EventAttendee = {
  email: string;
  displayName?: string | null;
  /** accepted=参加／declined=不参加／tentative=未定／needsAction=未回答 */
  responseStatus?: "accepted" | "declined" | "tentative" | "needsAction";
  /** 主催者、自分自身、リソース（会議室）。これらは画面から外せない */
  organizer?: boolean;
  self?: boolean;
};

/** Googleの「予定の色」（colorId 1〜11）。名前と色の見本（Googleの標準の色） */
export const EVENT_COLORS: { id: string; name: string; hex: string }[] = [
  { id: "1", name: "ラベンダー", hex: "#7986cb" },
  { id: "2", name: "セージ", hex: "#33b679" },
  { id: "3", name: "ブドウ", hex: "#8e24aa" },
  { id: "4", name: "フラミンゴ", hex: "#e67c73" },
  { id: "5", name: "バナナ", hex: "#f6bf26" },
  { id: "6", name: "ミカン", hex: "#f4511e" },
  { id: "7", name: "ピーコック", hex: "#039be5" },
  { id: "8", name: "グラファイト", hex: "#616161" },
  { id: "9", name: "ブルーベリー", hex: "#3f51b5" },
  { id: "10", name: "バジル", hex: "#0b8043" },
  { id: "11", name: "トマト", hex: "#d50000" },
];

export function isEventColorId(v: unknown): v is string {
  return typeof v === "string" && EVENT_COLORS.some((c) => c.id === v);
}

// ---- くり返し ----

export type RecurrenceFreq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export const WEEKDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];

/** くり返しの指定（画面で選んだ内容）。サーバーが、Googleの RRULE に変換する */
export type RecurrenceSpec = {
  freq: RecurrenceFreq;
  /** 何日・何週間・何か月・何年ごとか（省略すると1） */
  interval?: number;
  /** 毎週のとき：くり返す曜日 */
  byDay?: WeekdayCode[];
  /** 毎月のとき：date＝同じ日付（毎月15日）／nth＝第○曜日（第2火曜日） */
  monthly?: "date" | "nth";
  /** 終わりの日（"YYYY-MM-DD"）か、回数。どちらも無ければ、ずっとくり返す */
  until?: string;
  count?: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * くり返しの指定を、Googleの RRULE（例："RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10"）に変換する。
 * startDate は予定の開始日（日本時間の "YYYY-MM-DD"）。毎月の「第○曜日」の計算に使う。
 * 形が正しくないときは null。
 */
export function buildRecurrenceRule(spec: RecurrenceSpec, startDate: string, allDay: boolean): string | null {
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(spec.freq)) return null;
  if (!DATE_RE.test(startDate)) return null;
  const interval = spec.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 99) return null;
  const parts = [`FREQ=${spec.freq}`];
  if (interval > 1) parts.push(`INTERVAL=${interval}`);

  const [y, m, d] = startDate.split("-").map(Number);
  const startDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (spec.freq === "WEEKLY") {
    const days = (spec.byDay ?? []).filter((c): c is WeekdayCode => (WEEKDAY_CODES as readonly string[]).includes(c));
    parts.push(`BYDAY=${(days.length > 0 ? days : [WEEKDAY_CODES[startDow]]).join(",")}`);
  }
  if (spec.freq === "MONTHLY" && spec.monthly === "nth") {
    const nth = Math.ceil(d / 7);
    parts.push(`BYDAY=${nth > 4 ? -1 : nth}${WEEKDAY_CODES[startDow]}`);
  }

  if (spec.until !== undefined && spec.count !== undefined) return null;
  if (spec.until !== undefined) {
    if (!DATE_RE.test(spec.until) || spec.until < startDate) return null;
    // 時間のある予定の終わりは「UTCの日時」で指定する。日本時間のその日の終わり（23:59:59）＝UTC 14:59:59
    parts.push(`UNTIL=${spec.until.replaceAll("-", "")}${allDay ? "" : "T145959Z"}`);
  } else if (spec.count !== undefined) {
    if (!Number.isInteger(spec.count) || spec.count < 1 || spec.count > 999) return null;
    parts.push(`COUNT=${spec.count}`);
  }
  return `RRULE:${parts.join(";")}`;
}

/** メールアドレスの形かどうか（ゆるい確認。最終的な確認はGoogle側） */
export function isEmailLike(v: string): boolean {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v);
}

export const MAX_ATTENDEES = 50;

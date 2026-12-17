// =============================================================
// タイムゾーン対応 日付フォーマットユーティリティ
// =============================================================

const DEFAULT_TZ = "Asia/Tokyo";

function parts(ts: number, tz: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: tz, ...opts }).formatToParts(
    new Date(ts * 1000)
  );
}

function get(arr: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) {
  return arr.find((p) => p.type === type)?.value ?? "";
}

/** "3/15(金)" */
export function fmtDateShort(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, { month: "numeric", day: "numeric", weekday: "narrow" });
  return `${get(p, "month")}/${get(p, "day")}(${get(p, "weekday")})`;
}

/** "3月15日(金)" */
export function fmtDateJP(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, { month: "numeric", day: "numeric", weekday: "narrow" });
  return `${get(p, "month")}月${get(p, "day")}日(${get(p, "weekday")})`;
}

/** "2024/3/15" */
export function fmtDateISO(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, { year: "numeric", month: "numeric", day: "numeric" });
  return `${get(p, "year")}/${get(p, "month")}/${get(p, "day")}`;
}

/** "2024/3/15(金)" */
export function fmtDateFull(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, { year: "numeric", month: "numeric", day: "numeric", weekday: "narrow" });
  return `${get(p, "year")}/${get(p, "month")}/${get(p, "day")}(${get(p, "weekday")})`;
}

/** "09:30" */
export function fmtTime(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${get(p, "hour")}:${get(p, "minute")}`;
}

/** "3/15(金) 09:30" */
export function fmtDateTime(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, {
    month: "numeric", day: "numeric", weekday: "narrow",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  return `${get(p, "month")}/${get(p, "day")}(${get(p, "weekday")}) ${get(p, "hour")}:${get(p, "minute")}`;
}

/** "2024/3/15(金) 09:30" */
export function fmtDateTimeFull(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, {
    year: "numeric", month: "numeric", day: "numeric", weekday: "narrow",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  return `${get(p, "year")}/${get(p, "month")}/${get(p, "day")}(${get(p, "weekday")}) ${get(p, "hour")}:${get(p, "minute")}`;
}

/** 今日かどうか（タイムゾーン考慮） */
export function isToday(ts: number, tz = DEFAULT_TZ): boolean {
  const nowStr = new Intl.DateTimeFormat("ja-JP", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).format(Date.now());
  const tsStr  = new Intl.DateTimeFormat("ja-JP", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).format(new Date(ts * 1000));
  return nowStr === tsStr;
}

/** Unix秒 → "YYYY-MM-DD" (date input value 用) */
export function tsToDateInput(ts: number, tz = DEFAULT_TZ): string {
  const p = parts(ts, tz, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${get(p, "year")}-${get(p, "month")}-${get(p, "day")}`;
}

/**
 * "YYYY-MM-DD"（date input の値）→ Unix秒。指定タイムゾーンのその日の始まり（00:00:00）、
 * endOfDay=true なら、その日の終わり（23:59:59）を返す。
 */
export function dateInputToTs(date: string, tz = DEFAULT_TZ, endOfDay = false): number {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0);
  // そのタイムゾーンの、その時刻での UTC とのずれを求めて、引く（夏時間の切り替え日でも、ずれを再計算して合わせる）
  const offsetAt = (utcMs: number): number => {
    const p = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    }).formatToParts(new Date(utcMs));
    const n = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
    return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - utcMs;
  };
  let utc = wall - offsetAt(wall);
  utc = wall - offsetAt(utc);
  return Math.floor(utc / 1000);
}

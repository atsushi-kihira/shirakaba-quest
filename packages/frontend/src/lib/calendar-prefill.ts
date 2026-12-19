// =============================================================
// ホームのカレンダーから「予定を追加」するときに、選んだ日時を、各作成画面へ渡すための道具
//   ・渡し方：URL の ?prefillDate=2026-12-15&prefillTime=09:00（その人のタイムゾーンの日付・時刻）
//   ・受け取った画面は、これを「候補日の1つ」として、あらかじめ入力しておく
// =============================================================
import { parseKey, weekdayOf } from "@/lib/calendar-grid";

export type PrefillDateTime = {
  date: string;
  time: string;
  /** カレンダーで枠の長さを広げて選んだときの、所要時間（分）。選んでいなければ未指定 */
  durationMin?: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 画面のアドレスに足す、日時の部分（"prefillDate=…&prefillTime=…"） */
export function prefillQuery(p: PrefillDateTime): string {
  const base = `prefillDate=${encodeURIComponent(p.date)}&prefillTime=${encodeURIComponent(p.time)}`;
  return p.durationMin ? `${base}&prefillDuration=${p.durationMin}` : base;
}

/** アドレスから、渡された日時を取り出す（形が正しくなければ null） */
export function readPrefill(params: URLSearchParams): PrefillDateTime | null {
  const date = params.get("prefillDate") ?? "";
  const time = params.get("prefillTime") ?? "";
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) return null;
  const dur = Number(params.get("prefillDuration"));
  const durationMin = Number.isInteger(dur) && dur >= 15 && dur <= 24 * 60 ? dur : undefined;
  return { date, time, ...(durationMin ? { durationMin } : {}) };
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** 「12月15日（火）9:00」のような表示 */
export function prefillLabel(p: PrefillDateTime): string {
  const { m, d } = parseKey(p.date);
  return `${m}月${d}日（${WEEKDAYS[weekdayOf(p.date)]}）${Number(p.time.slice(0, 2))}:${p.time.slice(3)}`;
}

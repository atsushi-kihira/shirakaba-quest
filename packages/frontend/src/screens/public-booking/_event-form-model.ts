// =============================================================
// 予定の入力画面（_event-form-sections.tsx・_my-calendar-event-modal.tsx）で使う、入力の型と計算
// =============================================================
import type { CSSProperties } from "react";
import {
  MAX_REMINDERS, MAX_REMINDER_MINUTES, WEEKDAY_CODES,
  type EventReminder, type EventReminderMethod, type RecurrenceSpec, type WeekdayCode,
} from "@shared/google-calendar-event";

export const inputStyle: CSSProperties = { background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" };
export const inputClass = "w-full px-3 py-2.5 rounded-xl text-sm outline-none border";
export const labelClass = "block text-xs font-medium mb-1";
export const labelStyle: CSSProperties = { color: "var(--color-ink-600)" };

export type ReminderUnit = "minutes" | "hours" | "days" | "weeks";
export type ReminderRow = { id: string; method: EventReminderMethod; value: number; unit: ReminderUnit };

export const UNIT_MINUTES: Record<ReminderUnit, number> = { minutes: 1, hours: 60, days: 1440, weeks: 10080 };
export const UNIT_LABEL: Record<ReminderUnit, string> = { minutes: "分", hours: "時間", days: "日", weeks: "週間" };

export function newRowId(): string {
  return crypto.randomUUID();
}

/** 「何分前」を、ちょうど割り切れる、いちばん大きい単位（週・日・時間・分）の行にする */
export function reminderToRow(r: EventReminder): ReminderRow {
  const unit: ReminderUnit = r.minutes > 0 && r.minutes % 10080 === 0 ? "weeks" : r.minutes > 0 && r.minutes % 1440 === 0 ? "days" : r.minutes > 0 && r.minutes % 60 === 0 ? "hours" : "minutes";
  return { id: newRowId(), method: r.method, value: r.minutes / UNIT_MINUTES[unit], unit };
}

export function rowToReminder(r: ReminderRow): EventReminder {
  return { method: r.method, minutes: Math.round(r.value * UNIT_MINUTES[r.unit]) };
}

/** 通知の入力を確かめる。問題があれば、そのメッセージ */
export function validateReminderRows(rows: ReminderRow[]): string | null {
  if (rows.length > MAX_REMINDERS) return `通知は、${MAX_REMINDERS}件までです`;
  for (const r of rows) {
    const m = rowToReminder(r).minutes;
    if (!Number.isFinite(r.value) || r.value < 0 || !Number.isInteger(m)) return "通知の時間は、0以上の整数で入力してください";
    if (m > MAX_REMINDER_MINUTES) return "通知は、予定の4週間前まで設定できます";
  }
  return null;
}

export type RecurrencePreset = "none" | "daily" | "weekdays" | "weekly" | "monthly-date" | "monthly-nth" | "yearly";
export type RecurrenceForm = {
  preset: RecurrencePreset;
  interval: number;
  byDay: WeekdayCode[];
  endMode: "never" | "until" | "count";
  until: string;
  count: number;
};

export const DEFAULT_RECURRENCE: RecurrenceForm = { preset: "none", interval: 1, byDay: [], endMode: "never", until: "", count: 10 };

/** 画面の入力を、サーバーに送る「くり返しの指定」にする（くり返さないときは null） */
export function recurrenceToSpec(f: RecurrenceForm): RecurrenceSpec | null {
  if (f.preset === "none") return null;
  const end = f.endMode === "until" ? { until: f.until } : f.endMode === "count" ? { count: f.count } : {};
  const interval = f.preset === "weekdays" ? 1 : f.interval;
  switch (f.preset) {
    case "daily": return { freq: "DAILY", interval, ...end };
    case "weekdays": return { freq: "WEEKLY", interval, byDay: ["MO", "TU", "WE", "TH", "FR"], ...end };
    case "weekly": return { freq: "WEEKLY", interval, byDay: f.byDay, ...end };
    case "monthly-date": return { freq: "MONTHLY", interval, monthly: "date", ...end };
    case "monthly-nth": return { freq: "MONTHLY", interval, monthly: "nth", ...end };
    case "yearly": return { freq: "YEARLY", interval, ...end };
  }
}

export function validateRecurrence(f: RecurrenceForm, startDate: string): string | null {
  if (f.preset === "none") return null;
  if (!Number.isInteger(f.interval) || f.interval < 1 || f.interval > 99) return "くり返しの間隔は、1〜99で入力してください";
  if (f.preset === "weekly" && f.byDay.length === 0) return "くり返す曜日を、1つ以上選んでください";
  if (f.endMode === "until" && (!f.until || f.until < startDate)) return "くり返しの終わりの日は、開始日以降にしてください";
  if (f.endMode === "count" && (!Number.isInteger(f.count) || f.count < 1 || f.count > 999)) return "くり返しの回数は、1〜999で入力してください";
  return null;
}

/** 開始日（YYYY-MM-DD）の曜日の記号（"MO" など） */
export function weekdayCodeOf(dateStr: string): WeekdayCode {
  const [y, m, d] = dateStr.split("-").map(Number);
  return WEEKDAY_CODES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}


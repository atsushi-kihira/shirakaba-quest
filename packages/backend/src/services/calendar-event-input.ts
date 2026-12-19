// =============================================================
// 自分のGoogleカレンダーの予定の、「くわしい項目」（通知・ゲスト・色・公開設定・予定の状態・くり返し）の入力チェック
//   画面から届いた内容を確かめて、Googleへ送る形（EventExtras）にする。
//   指定のない項目は、そのまま（作成のときは既定、更新のときは今の値）にする。
// =============================================================
import {
  EVENT_COLORS, MAX_ATTENDEES, MAX_REMINDERS, MAX_REMINDER_MINUTES, buildRecurrenceRule, isEmailLike, isEventColorId,
  type EventAttendee, type EventReminders, type RecurrenceSpec,
} from "@shared/google-calendar-event";
import type { EventExtras } from "./googleClient.ts";

export type EventExtrasInput = {
  colorId?: string | null;
  visibility?: string;
  transparency?: string;
  reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes?: number }[] };
  attendees?: { email?: string; displayName?: string | null; responseStatus?: string }[];
  guestsCanModify?: boolean;
  guestsCanInviteOthers?: boolean;
  guestsCanSeeOtherGuests?: boolean;
  sendUpdates?: string;
  recurrence?: RecurrenceSpec | null;
};

type Parsed = { ok: true; extras: EventExtras } | { ok: false; message: string };

/**
 * startDate：予定の開始日（日本時間の "YYYY-MM-DD"。くり返しのルールの計算に使う）
 * allDay：終日の予定か
 */
export function parseEventExtras(input: EventExtrasInput, startDate: string, allDay: boolean): Parsed {
  const extras: EventExtras = {};

  if (input.colorId !== undefined) {
    if (input.colorId !== null && !isEventColorId(input.colorId)) {
      return { ok: false, message: `色は、${EVENT_COLORS.length}種類の中から選んでください` };
    }
    extras.colorId = input.colorId;
  }
  if (input.visibility !== undefined) {
    if (!["default", "public", "private"].includes(input.visibility)) return { ok: false, message: "公開設定の指定が正しくありません" };
    extras.visibility = input.visibility as EventExtras["visibility"];
  }
  if (input.transparency !== undefined) {
    if (!["opaque", "transparent"].includes(input.transparency)) return { ok: false, message: "予定の状態（予定あり・空き時間）の指定が正しくありません" };
    extras.transparency = input.transparency as EventExtras["transparency"];
  }

  if (input.reminders !== undefined) {
    const useDefault = input.reminders.useDefault !== false;
    const overrides: EventReminders["overrides"] = [];
    if (!useDefault) {
      const list = input.reminders.overrides ?? [];
      if (list.length > MAX_REMINDERS) return { ok: false, message: `通知は、${MAX_REMINDERS}件までです` };
      for (const r of list) {
        if (r.method !== "popup" && r.method !== "email") return { ok: false, message: "通知の方法は、ポップアップかメールから選んでください" };
        if (!Number.isInteger(r.minutes) || (r.minutes as number) < 0 || (r.minutes as number) > MAX_REMINDER_MINUTES) {
          return { ok: false, message: "通知は、予定の4週間前まで設定できます" };
        }
        overrides.push({ method: r.method, minutes: r.minutes as number });
      }
    }
    extras.reminders = { useDefault, overrides };
  }

  if (input.attendees !== undefined) {
    if (input.attendees.length > MAX_ATTENDEES) return { ok: false, message: `ゲストは、${MAX_ATTENDEES}人までです` };
    const seen = new Set<string>();
    const attendees: EventAttendee[] = [];
    for (const a of input.attendees) {
      const email = (a.email ?? "").trim().toLowerCase();
      if (!isEmailLike(email)) return { ok: false, message: `「${a.email ?? ""}」は、メールアドレスの形ではありません` };
      if (seen.has(email)) continue;
      seen.add(email);
      attendees.push({
        email,
        ...(a.displayName ? { displayName: a.displayName } : {}),
        ...(a.responseStatus && ["accepted", "declined", "tentative", "needsAction"].includes(a.responseStatus)
          ? { responseStatus: a.responseStatus as EventAttendee["responseStatus"] } : {}),
      });
    }
    extras.attendees = attendees;
  }
  for (const k of ["guestsCanModify", "guestsCanInviteOthers", "guestsCanSeeOtherGuests"] as const) {
    if (input[k] !== undefined) extras[k] = !!input[k];
  }
  if (input.sendUpdates !== undefined) {
    if (input.sendUpdates !== "all" && input.sendUpdates !== "none") return { ok: false, message: "ゲストへの通知の指定が正しくありません" };
    extras.sendUpdates = input.sendUpdates;
  }

  if (input.recurrence) {
    const rule = buildRecurrenceRule(input.recurrence, startDate, allDay);
    if (!rule) return { ok: false, message: "くり返しの設定が正しくありません（終わりの日は、開始日以降にしてください）" };
    extras.recurrence = [rule];
  }
  return { ok: true, extras };
}

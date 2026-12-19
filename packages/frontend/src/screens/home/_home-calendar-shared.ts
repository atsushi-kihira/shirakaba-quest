// ホームのカレンダー（月表示・週表示）で共通して使うもの
import type { CalendarEvent, CalendarEventKind, CalendarEventMyStatus } from "@shared/types";
import type { MyEvent } from "@/components/unified-calendar-grid";

export const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

/** 予定の種類ごとのアイコンと名前 */
export const KIND_INFO: Record<CalendarEventKind, { icon: string; label: string }> = {
  oneonone: { icon: "🤝", label: "1to1" },
  meeting: { icon: "📅", label: "ミーティング" },
  series: { icon: "🔁", label: "定例会" },
};

/** 週表示の枠の色（種類ごと） */
export const KIND_COLOR: Record<CalendarEventKind, string> = {
  oneonone: "var(--color-success)",
  meeting: "var(--color-brand)",
  series: "var(--color-accent-dk)",
};

export function isMuted(ev: CalendarEvent): boolean {
  return ev.myStatus === "absent" || ev.myStatus === "declined";
}

/**
 * 自分が参加する予定か（1to1・自分が主催の会・○と答えた／出席予定で「参加」にした会）。
 * △は「たぶん参加」、無回答は日程が確定しているだけの「参考」の表示（欠席・辞退は、薄く表示する）
 */
export function isParticipating(ev: CalendarEvent): boolean {
  return ev.kind === "oneonone" || ev.isHost || ev.myStatus === "attending";
}

/** △（たぶん参加）と答えた予定（自分が主催の会は、含まない） */
export function isMaybe(ev: CalendarEvent): boolean {
  return !isParticipating(ev) && ev.myStatus === "maybe";
}

/** 無回答で、日程が確定しているだけの予定（△・欠席・辞退は、含まない） */
export function isReference(ev: CalendarEvent): boolean {
  return !isParticipating(ev) && ev.myStatus === "none";
}

/** 重ねて表示する、自分のGoogleカレンダーの予定 */
export type GoogleEvent = {
  id: string;
  title: string;
  allDay: boolean;
  /** 時間のある予定：開始・終了（unix秒） */
  startsAt: number;
  endsAt: number;
  /** 終日の予定：開始日・終了日（"YYYY-MM-DD"。終了日は含まない） */
  startDate: string | null;
  endDate: string | null;
  /** 会議のURL（Google Meet・Zoom・Teams など）。なければ null */
  meetUrl: string | null;
  /** Googleカレンダーでその予定を開くリンク */
  htmlLink: string | null;
  location: string | null;
  description: string | null;
  /** 編集・削除の画面に渡す、もとのデータ（日時はGoogleから届いたまま） */
  my: MyEvent;
};

/** 自分の出欠を表すバッジ（参加する予定か、日程が確定しているだけの参考の表示かを、はっきり区別する） */
export function statusBadge(ev: CalendarEvent): { text: string; bg: string; color: string } | null {
  if (ev.kind === "oneonone") return null;
  const map: Record<CalendarEventMyStatus, { text: string; bg: string; color: string } | null> = {
    attending: { text: "✅ 参加予定", bg: "rgba(90,140,92,0.14)", color: "var(--color-success-dk)" },
    maybe: ev.isHost ? null : { text: "△ たぶん参加", bg: "rgba(212,160,59,0.22)", color: "var(--color-accent-dk)" },
    absent: { text: "欠席", bg: "var(--color-paper-200)", color: "var(--color-ink-600)" },
    declined: { text: "辞退", bg: "var(--color-paper-200)", color: "var(--color-ink-600)" },
    none: ev.isHost ? null : { text: "未回答（参考表示）", bg: "var(--color-paper-200)", color: "var(--color-ink-600)" },
  };
  return map[ev.myStatus];
}

/** 予定の色（種類ごとの色。種別に色が決まっているものは、その色） */
export function eventColor(ev: CalendarEvent): string {
  return ev.titleColor ?? KIND_COLOR[ev.kind];
}

/** Googleカレンダーの予定の色（土曜の青を、うすくして使う） */
export function googleTint(percent: number): string {
  return `color-mix(in srgb, var(--color-saturday) ${Math.round(percent)}%, transparent)`;
}

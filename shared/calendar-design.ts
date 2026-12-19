// =============================================================
// ホームのカレンダーの「見た目」（6種類）の共通定義
//   フロントとバックで共有する。デザインテーマ（配色）とは別に、その人だけが選べる。
// =============================================================

/** スタンダード / ドット / 手帳 / ヒートマップ / シール帳 / リスト */
export type CalendarDesign = "standard" | "dots" | "notebook" | "heat" | "sticker" | "list";

/** 画面に並べる順 */
export const CALENDAR_DESIGNS: CalendarDesign[] = ["standard", "dots", "notebook", "heat", "sticker", "list"];

export const DEFAULT_CALENDAR_DESIGN: CalendarDesign = "standard";

export const CALENDAR_DESIGN_LABEL: Record<CalendarDesign, string> = {
  standard: "スタンダード",
  dots: "ドット",
  notebook: "手帳",
  heat: "ヒートマップ",
  sticker: "シール帳",
  list: "リスト",
};

export const CALENDAR_DESIGN_DESCRIPTION: Record<CalendarDesign, string> = {
  standard: "日付の下に予定の名前が読めます（今までの見た目）",
  dots: "日付を大きく、予定は色つきの点で。すっきり",
  notebook: "罫線の手帳のような見た目。予定はラベルで貼ります",
  heat: "予定が多い日ほど濃い色。空いている日がひと目で分かります",
  sticker: "予定の絵文字を大きく。文字が苦手でも見分けやすい",
  list: "小さなカレンダーと、日付ごとの予定のリスト",
};

export function isCalendarDesign(v: unknown): v is CalendarDesign {
  return typeof v === "string" && (CALENDAR_DESIGNS as string[]).includes(v);
}

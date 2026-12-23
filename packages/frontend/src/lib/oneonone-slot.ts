// =============================================================
// 1to1の日時を「二人の空いている時間」から決めるときの判定
// =============================================================
import type { SuggestedSlot } from "@/screens/meetings/_meeting-candidate-picker";

export type ConferenceChoice = "google_meet" | "zoom" | "manual" | "none";

/** 会議ツールをまだ選んでいないときの初期値 */
export function defaultConferenceChoice(google: boolean, zoom: boolean): ConferenceChoice {
  return google ? "google_meet" : zoom ? "zoom" : "none";
}

/** 選んだ枠が、いまの所要時間・現在時刻でも使えるか */
export function isUsableSlot(slot: SuggestedSlot | null, duration: number): slot is SuggestedSlot {
  if (!slot) return false;
  const start = new Date(slot.startUtc).getTime();
  return start > Date.now() && new Date(slot.endUtc).getTime() - start === duration * 60_000;
}

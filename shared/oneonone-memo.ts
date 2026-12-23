// =============================================================
// 1to1メモ（書いた本人にだけ見える、1to1ごとのメモ）
// =============================================================

export const ONEONONE_MEMO_MAX = 2000;

export type OneOnOneMemoKind = "session" | "booking" | "invite";

export type OneOnOneMemo = { kind: OneOnOneMemoKind; refId: string; body: string; updatedAt: number };

/** ある相手との1to1の1件分（新しい順に並べて返す） */
export type OneOnOneHistoryItem = {
  kind: OneOnOneMemoKind;
  refId: string;
  /** 日時（unix秒）。日程が未定のものは、申し込んだ日時 */
  at: number;
  /** 日程が決まっていない（at は申し込んだ日） */
  undated: boolean;
  status: string;
};

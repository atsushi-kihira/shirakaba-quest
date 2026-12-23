// =============================================================
// 「関係性」（その方と、どういうつながりか）の共通定義。
// 外部ゲストとの1to1の申し込み（招待・予約）と、外部人脈の「関係性」で、同じ言葉を使う。
// 1to1の申し込みで入力した関係性は、1to1のあとの外部人脈の登録に引き継ぐ。
// =============================================================

/** 選びやすいように、はじめから出しておく候補（この中にないものは、自由に入力できる） */
export const RELATIONSHIP_PRESETS = [
  "BNIメンバー",
  "BNIメンバーからの紹介",
  "LinkedInのつながり",
  "フォーラム",
  "他のコミュニティ",
] as const;

/** お繋ぎ（メンバーの紹介）から作った招待に、自動で付ける関係性 */
export const RELATIONSHIP_INTRODUCED: string = "BNIメンバーからの紹介";

export const RELATIONSHIP_MAX_COUNT = 10;
export const RELATIONSHIP_MAX_LENGTH = 40;

/** 入力された関係性を、空欄・重複を除いて整える */
export function cleanRelationships(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const result: string[] = [];
  for (const v of input) {
    if (typeof v !== "string") continue;
    const s = v.trim().slice(0, RELATIONSHIP_MAX_LENGTH);
    if (s && !result.includes(s)) result.push(s);
    if (result.length >= RELATIONSHIP_MAX_COUNT) break;
  }
  return result;
}

/** データベースに保存する形（JSON文字列。何もなければ null） */
export function encodeRelationships(input: unknown): string | null {
  const list = cleanRelationships(input);
  return list.length > 0 ? JSON.stringify(list) : null;
}

/** データベースの値を、配列に戻す */
export function decodeRelationships(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    return cleanRelationships(JSON.parse(value));
  } catch {
    return [];
  }
}

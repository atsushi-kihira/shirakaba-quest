// =============================================================
// 人脈検索の専門分野のカテゴリー分け：管理者が手動で直した結果の読み込み
//   自動の分類（キーワード）は shared/specialty-categories.ts。ここにあるものは、それより優先する
// =============================================================
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { isSpecialtyCategoryKey, type SpecialtyOverrides } from "@shared/specialty-categories";

/** 手動の分類をすべて読む（専門分野の文字列 → カテゴリーのkey。いまは無いカテゴリーのkeyは除く） */
export async function loadSpecialtyOverrides(db: Db): Promise<SpecialtyOverrides> {
  const rows = await db.select().from(schema.specialtyCategoryOverrides).all();
  const out: SpecialtyOverrides = {};
  for (const r of rows) if (isSpecialtyCategoryKey(r.categoryKey)) out[r.specialty] = r.categoryKey;
  return out;
}

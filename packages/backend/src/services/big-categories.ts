// =============================================================
// 大カテゴリー（メンバーの大きな分類）
//   ・名前と並び順は、管理者（メンバー管理の権限がある人）が決める
//   ・1人に1つ。未設定の人は null
//   ・職種（members.category）は、これとは別に、そのまま残す
// =============================================================
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import type { MemberBigCategory } from "@shared/types";

/** 大カテゴリーの一覧（表示順）。order は、0から順に振る */
export async function listBigCategories(db: Db): Promise<MemberBigCategory[]> {
  const rows = await db.select().from(schema.memberBigCategories).all();
  return rows
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
    .map((r, i) => ({ id: r.id, name: r.name, order: i }));
}

/** ID から引ける形にする */
export async function loadBigCategoryMap(db: Db): Promise<Map<string, MemberBigCategory>> {
  return new Map((await listBigCategories(db)).map((c) => [c.id, c]));
}

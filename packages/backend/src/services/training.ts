// =============================================================
// トレーニングレポート — 取り込みの下ごしらえ
// ・取り込む行の確認（講座のマスがそろっているか、同じ名前の重複）
// ・まだメンバーと結びついていない行を、いまのメンバー一覧と照らして結びつけ直す
// 名前の当てはめ（resolvePeople）は、メンバートラフィックライトレポートと同じ仕組みを使う（手でひも付けた結果も共通）
// =============================================================
import { eq, isNull } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { resolvePeople } from "./mtlr.ts";
import { mtlrPersonKey } from "@shared/mtlr";
import { TRAINING_KEYS, isValidCell, type TrainingCells } from "@shared/training";

export type TrainingImportRow = { rawName: string; cells: TrainingCells; printedCount: number | null };

/** 取り込む行を確認して、使える形にそろえる。問題があれば、やさしい日本語のメッセージを返す */
export function validateTrainingRows(input: unknown): { rows: TrainingImportRow[] } | { error: string } {
  if (!Array.isArray(input) || input.length === 0) return { error: "取り込む行がありません。表が読み取れているか確認してください。" };
  if (input.length > 300) return { error: "行が多すぎます（300人まで）。" };
  const rows: TrainingImportRow[] = [];
  const seen = new Map<string, string>();
  for (let i = 0; i < input.length; i++) {
    const item = input[i] as { rawName?: unknown; cells?: Record<string, unknown>; printedCount?: unknown } | null;
    const rawName = typeof item?.rawName === "string" ? item.rawName.trim() : "";
    if (!rawName || rawName.length > 120) return { error: `${i + 1}行目の名前が読み取れません。` };
    const cells = {} as TrainingCells;
    for (const key of TRAINING_KEYS) {
      const v = item?.cells?.[key];
      if (!isValidCell(v)) return { error: `${rawName}さんの「${key}」の受講状況が読み取れません。` };
      cells[key] = v;
    }
    const pc = item?.printedCount;
    const printedCount = typeof pc === "number" && Number.isInteger(pc) && pc >= 0 && pc <= TRAINING_KEYS.length ? pc : null;
    const key = mtlrPersonKey(rawName);
    if (!key) return { error: `${i + 1}行目の名前が読み取れません。` };
    const dup = seen.get(key);
    if (dup) return { error: `「${dup}」と「${rawName}」が同じ名前として扱われます。表に同じ人が2回入っていないか確認してください。` };
    seen.set(key, rawName);
    rows.push({ rawName, cells, printedCount });
  }
  return { rows };
}

/**
 * まだメンバーと結びついていない行を、いまのメンバー一覧と照らして、結びつけ直す。
 * レポートに載っているが、アカウント登録はこれからの人が、あとで登録・承認されたときに、名前が同じなら自動で結びつく。
 * （手で「メンバーではない」と決めた人は、そのまま）画面でデータを読み込むたびに呼ぶ。
 */
export async function autoLinkTrainingRows(db: Db): Promise<number> {
  const rows = await db.select({ personKey: schema.trainingRows.personKey, rawName: schema.trainingRows.rawName })
    .from(schema.trainingRows).where(isNull(schema.trainingRows.memberId)).all();
  if (rows.length === 0) return 0;
  const byKey = new Map<string, string>();
  for (const r of rows) if (!byKey.has(r.personKey)) byKey.set(r.personKey, r.rawName);
  const keys = [...byKey.keys()];
  const matches = await resolvePeople(db, keys.map((k) => byKey.get(k) as string));
  const updates = matches
    .map((m, i) => ({ key: keys[i], memberId: m.memberId }))
    .filter((u): u is { key: string; memberId: string } => u.memberId !== null);
  for (let i = 0; i < updates.length; i += 25) {
    const chunk = updates.slice(i, i + 25).map((u) =>
      db.update(schema.trainingRows).set({ memberId: u.memberId }).where(eq(schema.trainingRows.personKey, u.key)));
    await db.batch(chunk as [typeof chunk[number], ...typeof chunk]);
  }
  return updates.length;
}

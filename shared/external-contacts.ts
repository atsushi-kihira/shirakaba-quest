// =============================================================
// 外部人脈の共通定義（フロントとバックで共有）
// =============================================================

/** 1人のメンバーが登録できる外部人脈の上限（非公開を除く） */
export const EXTERNAL_CONTACTS_LIMIT = 500;

/**
 * 一覧表（CSV・Excel）からまとめて登録するときの、登録のしかた
 *  add_skip    … 新しく追加する。すでに登録されている人は、そのままにして飛ばす
 *  add_update  … 新しく追加する。すでに登録されている人は、追加の情報があれば足す
 *  update_only … すでに登録されている人の情報だけを更新（追加の情報があれば足す）。登録されていない人は、追加せずに飛ばす
 */
export type ContactImportMode = "add_skip" | "add_update" | "update_only";

export const CONTACT_IMPORT_MODES: ReadonlyArray<{ value: ContactImportMode; label: string; description: string }> = [
  { value: "add_skip", label: "新しく追加する（すでにいる人は飛ばす）", description: "登録されていない人だけを追加します。すでに登録されている人は、そのままにします。" },
  { value: "add_update", label: "新しく追加する（すでにいる人は、情報を足す）", description: "登録されていない人は追加し、すでに登録されている人は、追加の情報があれば足します。" },
  { value: "update_only", label: "すでにいる人の情報だけを更新する（新しい人は追加しない）", description: "すでに登録されている人に、追加の情報があれば足します。登録されていない人は、追加せずに飛ばします。" },
];

export function isContactImportMode(v: unknown): v is ContactImportMode {
  return v === "add_skip" || v === "add_update" || v === "update_only";
}

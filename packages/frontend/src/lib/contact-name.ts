// =============================================================
// 外部の方の名前を、同姓同名かどうか比べるための整え方
// =============================================================

/** 空白（全角・半角）と敬称、大文字小文字の違いを除いた形にする */
export function normalizeContactName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, "").replace(/(さん|様)$/, "").toLowerCase();
}

// =============================================================
// 管理者のタイプ（admins.role）と、タイプごとに使える機能
//   super_admin / admin … 管理ダッシュボードのすべての機能
//   stats（メンバートラフィックライトレポート）… メンバートラフィックライトレポート・トレーニングレポートの「参照」と「レポートの取り込み」だけ
// =============================================================

export type AdminRole = "super_admin" | "admin" | "stats";

export const ADMIN_ROLES: AdminRole[] = ["super_admin", "admin", "stats"];

/** 画面から送られてきたタイプを確認する。知らない値は、ふつうの管理者にする */
export function normalizeAdminRole(value: unknown): AdminRole {
  return ADMIN_ROLES.find((r) => r === value) ?? "admin";
}

/**
 * 「メンバートラフィックライトレポート」タイプの管理者が呼べるAPI（これ以外は、すべて使えない）。
 * レポートの削除や、名前とメンバーのひも付けの変更は、取り込みには含めていない。
 */
const STATS_ADMIN_ALLOWED: { method: string; path: string }[] = [
  { method: "GET", path: "/api/admin/mtlr/all" },
  { method: "POST", path: "/api/admin/mtlr/preview" },
  { method: "POST", path: "/api/admin/mtlr/import" },
  { method: "GET", path: "/api/admin/training/all" },
  // アドバイス観点は「見る」だけ（追加・変更・削除はできない）
  { method: "GET", path: "/api/admin/mtlr/advice-viewpoints" },
  { method: "GET", path: "/api/admin/training/advice-viewpoints" },
  { method: "POST", path: "/api/admin/training/preview" },
  { method: "POST", path: "/api/admin/training/import" },
];

export function isAllowedForStatsAdmin(method: string, path: string): boolean {
  const p = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return STATS_ADMIN_ALLOWED.some((a) => a.method === method && a.path === p);
}

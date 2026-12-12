// =============================================================
// サポートチーム（チャプターの運営を支える役割）の、権限の共通定義
//   ・特別な権限（SUPPORT_SPECIAL_PERMISSIONS）… 今後ここに足していく
//   ・管理ダッシュボードの機能へのアクセス権（ADMIN_FEATURES）… 各役割・リーダーに付けられる
//   フロントとバックで共有する。
// =============================================================

/** 特別な権限（今後、権限が増えたらここへ足す） */
export const SUPPORT_SPECIAL_PERMISSIONS = [
  {
    key: "support_team_manage",
    label: "サポートチームメンバーの追加・変更・削除",
    description: "どの役割にも、メンバーを追加したり、リーダーを変えたり、外したりできます（役割そのものの作成と、権限の設定は、管理者だけです）。",
  },
  {
    key: "report_view_all",
    label: "全員のレポートの分析結果を見る",
    description: "チャプターメンバー全員のメンバートラフィックライトレポート・トレーニングレポートの分析結果を、見ることができます（取り込みはできません）。",
  },
  {
    key: "collab_team_create_for_others",
    label: "自分が入らない協働チームを作る",
    description: "協働チームを作るとき、自分を含めずに、ほかのメンバーだけのチームとして作成できます。",
  },
] as const;

export type SupportSpecialPermission = (typeof SUPPORT_SPECIAL_PERMISSIONS)[number]["key"];

/** 管理ダッシュボードの機能（メニュー）。key はアクセス権の名前 */
export const ADMIN_FEATURES = [
  { key: "members",         label: "メンバー管理",                       path: "/admin/members" },
  { key: "usps",            label: "USP管理",                            path: "/admin/usps" },
  { key: "quests",          label: "お題管理",                           path: "/admin/quests" },
  { key: "seasons",         label: "シーズン",                           path: "/admin/seasons" },
  { key: "event-types",     label: "イベント",                           path: "/admin/event-types" },
  { key: "teams",           label: "ギルド",                             path: "/admin/teams" },
  { key: "meetings",        label: "ミーティング",                       path: "/admin/meetings" },
  { key: "collab",          label: "協働",                               path: "/admin/collab" },
  { key: "card",            label: "カード作成",                         path: "/admin/card" },
  { key: "points",          label: "ポイント管理",                       path: "/admin/points" },
  { key: "oneonone-history", label: "1to1履歴管理",                      path: "/admin/oneonone-history" },
  { key: "usage-report",    label: "利用状況",                           path: "/admin/usage-report" },
  { key: "stats",           label: "メンバートラフィックライトレポート", path: "/admin/stats" },
  { key: "training",        label: "トレーニングレポート",               path: "/admin/training" },
  { key: "broadcasts",      label: "通知配信",                           path: "/admin/broadcasts" },
  { key: "email-templates", label: "メール配信",                         path: "/admin/email-templates" },
  { key: "settings",        label: "アプリ設定",                         path: "/admin/settings" },
  { key: "support-teams",   label: "サポートチーム管理",                 path: "/admin/support-teams" },
] as const;

export type AdminFeatureKey = (typeof ADMIN_FEATURES)[number]["key"];

/** 権限の名前。管理ダッシュボードの機能は "admin:◯◯" で表す */
export const ADMIN_FEATURE_PERMISSION_PREFIX = "admin:";

export function adminFeaturePermission(key: AdminFeatureKey): string {
  return `${ADMIN_FEATURE_PERMISSION_PREFIX}${key}`;
}

/** 付けられる権限の名前の一覧（これ以外は保存させない） */
export const ALL_SUPPORT_PERMISSION_KEYS: string[] = [
  ...SUPPORT_SPECIAL_PERMISSIONS.map((p) => p.key),
  ...ADMIN_FEATURES.map((f) => adminFeaturePermission(f.key)),
];

/** その人に付いている権限から、使える管理ダッシュボードの機能を取り出す */
export function featuresFromPermissions(perms: Iterable<string>): AdminFeatureKey[] {
  const set = new Set(perms);
  return ADMIN_FEATURES.filter((f) => set.has(adminFeaturePermission(f.key))).map((f) => f.key);
}

/** 管理画面のAPIの先頭（/api/admin/◯◯）と、必要な機能の対応 */
export const ADMIN_API_FEATURE: Record<string, AdminFeatureKey> = {
  "members": "members",
  "usps": "usps",
  "quests": "quests",
  "seasons": "seasons",
  "events": "event-types",
  "event-type-definitions": "event-types",
  "teams": "teams",
  "meetings": "meetings",
  "collab": "collab",
  "card-print": "card",
  "points": "points",
  "oneonone": "oneonone-history",
  "usage-report": "usage-report",
  "mtlr": "stats",
  "training": "training",
  "broadcasts": "broadcasts",
  "email-templates": "email-templates",
  "app-settings": "settings",
  "support-teams": "support-teams",
};

/** 役割の権限の付け方：none=付けない / all=役割のメンバー全員 / leader=リーダーだけ */
export type SupportPermissionScope = "all" | "leader";

-- 人脈検索の「専門分野」の、カテゴリー分け（shared/specialty-categories.ts のキーワードによる自動の分類）を、
-- 管理者が手動で直した結果。専門分野の文字列ごとに1行。ここにあるものは、自動の分類より優先する
CREATE TABLE IF NOT EXISTS specialty_category_overrides (
  specialty    TEXT PRIMARY KEY,
  category_key TEXT NOT NULL,
  updated_at   INTEGER NOT NULL
);

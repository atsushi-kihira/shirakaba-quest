-- 大カテゴリー（チャプターで分けているメンバーの大きな分類。例：士業／不動産・建築／IT・Web・デザイン）。
-- 1人に1つ。名前と並び順は、管理者が決める。members.category（職種）は、そのまま残す
CREATE TABLE IF NOT EXISTS member_big_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_member_big_categories_name ON member_big_categories (name);
ALTER TABLE members ADD COLUMN big_category_id TEXT;
-- 本人からの「大カテゴリーを変えたい」という希望（管理者が見て、割り当てを変える。1人1件）
ALTER TABLE members ADD COLUMN big_category_request_id TEXT;
ALTER TABLE members ADD COLUMN big_category_request_note TEXT;

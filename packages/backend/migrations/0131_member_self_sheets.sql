-- 自分の略歴シート・GAINSシート・1to1シート（マイページで読み込んだ、自分自身の紹介シート）。1人に1件。
-- visibility: 'private' = 自分だけが見られる（初期値） / 'members' = ほかのメンバーも、自分の詳細画面で見られる
CREATE TABLE IF NOT EXISTS member_self_sheets (
  member_id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  furigana TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  expertise TEXT NOT NULL DEFAULT '',
  wanted_referrals TEXT NOT NULL DEFAULT '',
  personality TEXT NOT NULL DEFAULT '',
  contact_info TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  supplement TEXT NOT NULL DEFAULT '',
  company_url TEXT NOT NULL DEFAULT '',
  company_description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

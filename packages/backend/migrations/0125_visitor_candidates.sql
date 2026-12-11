-- 「ビジター招待候補」：外部人脈のうち、定例会にビジターとして招待したい人。登録した本人にだけ見える。
-- invite_date = 招待予定の定例会の日、register_date = ビジター登録予定日（どちらも "YYYY-MM-DD"・未定なら NULL）。
-- status は not_started / approached / guided / registered / attended / on_hold / cancelled。
CREATE TABLE IF NOT EXISTS visitor_candidates (
  id TEXT PRIMARY KEY,
  owner_member_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  invite_date TEXT,
  register_date TEXT,
  status TEXT NOT NULL DEFAULT 'not_started',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_visitor_candidate ON visitor_candidates (owner_member_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_visitor_candidate_owner ON visitor_candidates (owner_member_id, status, invite_date);

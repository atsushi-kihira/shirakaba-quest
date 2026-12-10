-- 保存した「紹介する予定」（外部人脈 → メンバーの組み合わせ）。登録した本人にだけ見える。
-- 期限（due_at）を決めて保存し、Googleタスクにも保存したときは、そのタスクのIDを持つ。紹介が済んだら completed_at を入れる。
CREATE TABLE IF NOT EXISTS referral_plans (
  id TEXT PRIMARY KEY,
  owner_member_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  due_at INTEGER NOT NULL,
  google_task_id TEXT,
  google_account_id TEXT,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_referral_plan ON referral_plans (owner_member_id, contact_id, member_id);
CREATE INDEX IF NOT EXISTS idx_referral_plan_owner ON referral_plans (owner_member_id, completed_at, due_at);

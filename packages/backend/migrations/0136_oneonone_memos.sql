-- 1to1メモ（書いた本人にだけ見える）。1to1ごとに、1人1件。
-- ref_kind: 'session'（メンバー同士の1to1）| 'booking'（外部の方との予約）| 'invite'（日程が決まる前の招待）
CREATE TABLE one_on_one_memos (
  id         TEXT PRIMARY KEY,
  member_id  TEXT NOT NULL,
  ref_kind   TEXT NOT NULL,
  ref_id     TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_one_on_one_memos_ref ON one_on_one_memos (member_id, ref_kind, ref_id);
CREATE INDEX idx_one_on_one_memos_target ON one_on_one_memos (ref_kind, ref_id);

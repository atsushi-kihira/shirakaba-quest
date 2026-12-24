-- 「私の羅針盤」のAI分析の保存（1人1件。本人だけが読む）
CREATE TABLE compass_analyses (
  member_id    TEXT PRIMARY KEY,
  status       TEXT NOT NULL DEFAULT 'none',   -- 'none' | 'running' | 'done' | 'error'
  result_json  TEXT,                           -- 最後に成功した分析
  use_memos    INTEGER NOT NULL DEFAULT 1,     -- 1to1メモと取り込んだ資料を使うか
  requested_at INTEGER NOT NULL DEFAULT 0,
  generated_at INTEGER,
  run_day      TEXT NOT NULL DEFAULT '',       -- 回数を数えている日（日本時間の YYYY-MM-DD）
  run_count    INTEGER NOT NULL DEFAULT 0
);

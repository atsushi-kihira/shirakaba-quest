-- トレーニングレポート（BNIの年間の受講状況レポート）。毎月取り込んで保存する。
-- 管理ダッシュボード「トレーニングレポート」専用（当面は管理者だけが見られる）。
-- members など既存のテーブルは変更しない（新しいテーブルを追加するだけ）。

-- 取り込んだレポート（1か月に1件。期間の終わりの日の年月で区別する）
CREATE TABLE IF NOT EXISTS training_reports (
  id                 TEXT PRIMARY KEY,
  ym                 TEXT NOT NULL,             -- 'YYYY-MM'（期間の終わりの年月）
  period_from        TEXT NOT NULL,             -- 'YYYY-MM-DD'
  period_to          TEXT NOT NULL,             -- 'YYYY-MM-DD'
  source_filename    TEXT NOT NULL DEFAULT '',
  printed_headcount  INTEGER NOT NULL DEFAULT 0, -- レポート末尾の「人数」（読み取れなければ0）
  printed_total      INTEGER NOT NULL DEFAULT 0, -- レポート末尾の「受講件数合計」
  printed_rate       REAL NOT NULL DEFAULT 0,    -- レポート末尾の「受講率(%)」
  imported_by        TEXT NOT NULL DEFAULT '',
  imported_at        INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_training_reports_ym ON training_reports (ym);

-- レポートの1行（メンバー1人ぶん）。cells は講座ごとの状態のJSON
--   {"msp":"done","accelerator":"2026-01-30","networking":"none", ...}
--   "none"=未受講 / "done"=受講済（日付なし） / "YYYY-MM-DD"=受講日
CREATE TABLE IF NOT EXISTS training_rows (
  id            TEXT PRIMARY KEY,
  report_id     TEXT NOT NULL,
  sort_index    INTEGER NOT NULL DEFAULT 0,
  person_key    TEXT NOT NULL,              -- 同じ人を月をまたいで見分けるキー（統計レポートと同じ作り方）
  display_name  TEXT NOT NULL,
  raw_name      TEXT NOT NULL,
  member_id     TEXT,                       -- ひも付いたメンバー（ひも付いていなければ NULL）
  printed_count INTEGER,                    -- レポートに印刷されていた「受講済数」
  cells         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_training_rows_report ON training_rows (report_id);
CREATE INDEX IF NOT EXISTS idx_training_rows_person ON training_rows (person_key);

-- 「運営・リーダー志向」の人（ディレクター・志望・アンバサダーなど）。つけた人にだけ、運営・リーダー向けの講座をおすすめに出す
CREATE TABLE IF NOT EXISTS training_person_flags (
  person_key   TEXT PRIMARY KEY,
  leader_track INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);

-- 講座の説明ページのリンク（管理者が設定。講座の説明文はアプリ側に持つ）
CREATE TABLE IF NOT EXISTS training_settings (
  training_key TEXT PRIMARY KEY,
  url          TEXT NOT NULL DEFAULT '',
  updated_at   INTEGER NOT NULL
);

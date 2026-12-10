-- 「出席確認をしてください」の表示を、本人が消した記録（出席・欠席は記録しない）
CREATE TABLE IF NOT EXISTS meeting_attendance_dismissals (
  meeting_id TEXT NOT NULL,
  member_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (meeting_id, member_id)
);

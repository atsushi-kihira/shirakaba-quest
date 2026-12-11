-- リファーラル予定にステータス（未着手/打診中/ご紹介/完了/辞退/保留）を持たせる。
-- 完了・辞退・保留は「終了」として、これまで通り completed_at に終了した日時を入れる（NULL のものが、ふだん見える予定）。
ALTER TABLE referral_plans ADD COLUMN status TEXT NOT NULL DEFAULT 'not_started';
-- すでに「紹介済み」にしてあったものは「完了」にする
UPDATE referral_plans SET status = 'completed' WHERE completed_at IS NOT NULL;

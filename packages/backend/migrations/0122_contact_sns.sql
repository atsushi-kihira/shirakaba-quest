-- 外部人脈の「SNSのつながり」。Facebookメッセンジャー・LinkedIn・LINEで、その人を見分けられるURLまたはID。
-- メールアドレスと同じく、登録した本人にだけ見える（他のメンバー・AIには渡さない）。すべて任意。
ALTER TABLE external_contacts ADD COLUMN sns_messenger TEXT;
ALTER TABLE external_contacts ADD COLUMN sns_linkedin TEXT;
ALTER TABLE external_contacts ADD COLUMN sns_line TEXT;

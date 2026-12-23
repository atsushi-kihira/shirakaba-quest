-- 外部ゲストとの1to1の申し込み（招待・予約）に、その方との「関係性」（BNIメンバーからの紹介・LinkedInのつながり 等）を持たせる。
-- 値は文字列の配列をJSONにしたもの。1to1のあとで外部人脈に登録するときに、人脈の「関係性」へ引き継ぐ
ALTER TABLE one_on_one_guest_invites ADD COLUMN relationships TEXT;
ALTER TABLE bookings ADD COLUMN relationships TEXT;

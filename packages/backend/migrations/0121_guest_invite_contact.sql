-- 外部ゲスト（ビジター）との1to1の招待に、「登録済みの外部人脈のどの方か」を結びつける。
-- 同じ外部の方と繰り返し1to1をするときに、新しい人として登録し直さず、登録済みの人脈の情報を更新していくため。
ALTER TABLE one_on_one_guest_invites ADD COLUMN contact_id TEXT;

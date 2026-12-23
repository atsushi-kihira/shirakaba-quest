-- 外部ゲストとの1to1の予約と、主催者の外部人脈の結びつき（1to1を実施する前に「外部人脈と結びつける」で指定したもの）。
-- 実施後の「完了・人脈に追加」は、これまでどおり external_contact_id に記録する（こちらは、完了の判定には使わない）
ALTER TABLE bookings ADD COLUMN linked_contact_id TEXT;

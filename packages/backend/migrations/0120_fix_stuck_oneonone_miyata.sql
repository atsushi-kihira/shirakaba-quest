-- データ修正（1件のみ）: 通常の予約ページから日程を取ったため、予約と紐づかず「承諾待ち」のまま
-- 残っていた1to1申込を、承諾済み・予約済みの日程に直す。
-- 条件付きのUPDATEなので、すでに直っている場合や該当がない環境では何も起きない。
UPDATE one_on_one_sessions
SET status = 'accepted',
    responded_at = CAST(strftime('%s','now') AS INTEGER),
    scheduled_for = CAST(strftime('%s', (SELECT start_at_utc FROM bookings WHERE id = 'e02002ff-6302-46fe-aa96-880df97acc15')) AS INTEGER)
WHERE id = '22c9f65c-24a2-4e1e-843e-df979bd9125a'
  AND status = 'pending'
  AND scheduled_for IS NULL
  AND EXISTS (SELECT 1 FROM bookings WHERE id = 'e02002ff-6302-46fe-aa96-880df97acc15' AND status = 'confirmed');

UPDATE bookings
SET one_on_one_session_id = '22c9f65c-24a2-4e1e-843e-df979bd9125a'
WHERE id = 'e02002ff-6302-46fe-aa96-880df97acc15'
  AND one_on_one_session_id IS NULL
  AND status = 'confirmed'
  AND EXISTS (SELECT 1 FROM one_on_one_sessions WHERE id = '22c9f65c-24a2-4e1e-843e-df979bd9125a');

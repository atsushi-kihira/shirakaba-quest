-- Google連携・Zoom連携を「使わない」と選んだ記録。記録があるあいだは、アプリ側から自動で連携の案内を出さない
-- （マイページからいつでも自分で連携できる）。値は選んだ日時（ISO文字列）、未選択 = NULL
ALTER TABLE members ADD COLUMN google_setup_skipped_at text;
ALTER TABLE members ADD COLUMN zoom_setup_skipped_at text;

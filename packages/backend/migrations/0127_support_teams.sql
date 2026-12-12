-- サポートチーム（チャプターの運営を支える役割）。1人が複数の役割を兼務でき、役割ごとにリーダーを置く。
CREATE TABLE IF NOT EXISTS support_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_role_members (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  is_leader INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_support_role_member ON support_role_members (role_id, member_id);
CREATE INDEX IF NOT EXISTS idx_support_role_members_member ON support_role_members (member_id);

-- 役割ごとの権限。leader_only=1 は、その役割のリーダーだけに付く権限
CREATE TABLE IF NOT EXISTS support_role_permissions (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  leader_only INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_support_role_permission ON support_role_permissions (role_id, permission);

-- これまで「メンバー管理」で付けていた PTC / MTC / PM / TM を、サポートチームの役割に引き継ぐ
INSERT INTO support_roles (id, name, description, sort_order, created_at)
  SELECT lower(hex(randomblob(16))), 'パワーチームコーディネーター（PTC）', '', 1, strftime('%s','now')
  WHERE EXISTS (SELECT 1 FROM member_roles WHERE role = 'power_team_coordinator' AND revoked_at IS NULL);
INSERT INTO support_roles (id, name, description, sort_order, created_at)
  SELECT lower(hex(randomblob(16))), 'メンターコーディネーター（MTC）', '', 2, strftime('%s','now')
  WHERE EXISTS (SELECT 1 FROM member_roles WHERE role = 'mentor_coordinator' AND revoked_at IS NULL);
INSERT INTO support_roles (id, name, description, sort_order, created_at)
  SELECT lower(hex(randomblob(16))), 'パーソナルメンター（PM）', '', 3, strftime('%s','now')
  WHERE EXISTS (SELECT 1 FROM member_roles WHERE role = 'personal_mentor' AND revoked_at IS NULL);
INSERT INTO support_roles (id, name, description, sort_order, created_at)
  SELECT lower(hex(randomblob(16))), 'トピックメンター（TM）', '', 4, strftime('%s','now')
  WHERE EXISTS (SELECT 1 FROM member_roles WHERE role = 'topic_mentor' AND revoked_at IS NULL);

INSERT INTO support_role_members (id, role_id, member_id, is_leader, created_at)
  SELECT lower(hex(randomblob(16))), sr.id, mr.member_id, 0, strftime('%s','now')
  FROM member_roles mr
  JOIN support_roles sr ON sr.name = CASE mr.role
    WHEN 'power_team_coordinator' THEN 'パワーチームコーディネーター（PTC）'
    WHEN 'mentor_coordinator' THEN 'メンターコーディネーター（MTC）'
    WHEN 'personal_mentor' THEN 'パーソナルメンター（PM）'
    WHEN 'topic_mentor' THEN 'トピックメンター（TM）' END
  WHERE mr.revoked_at IS NULL
    AND mr.role IN ('power_team_coordinator','mentor_coordinator','personal_mentor','topic_mentor');

-- 引き継ぎが済んだので、旧ロールの付与は消す
DELETE FROM member_roles WHERE role IN ('power_team_coordinator','mentor_coordinator','personal_mentor','topic_mentor');

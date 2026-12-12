// =============================================================
// サポートチーム：メンバーが持つ権限の取得と、管理ダッシュボードへのアクセス判定
// =============================================================
import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import {
  ADMIN_API_FEATURE,
  featuresFromPermissions,
  type AdminFeatureKey,
} from "@shared/support-teams";

export type MemberAccess = {
  permissions: Set<string>;
  features: AdminFeatureKey[];
};

const EMPTY: MemberAccess = { permissions: new Set(), features: [] };

/**
 * メンバーが、サポートチームの役割から受け取っている権限をまとめる。
 * 役割のメンバー全員に付く権限と、そのメンバーがリーダーを務める役割の「リーダーだけ」の権限を合わせる。
 * 在籍中（active / on_leave）でないメンバーには、権限を付けない。
 */
export async function getMemberAccess(db: Db, memberId: string): Promise<MemberAccess> {
  const member = await db.select({ status: schema.members.status }).from(schema.members)
    .where(eq(schema.members.id, memberId)).get();
  if (!member || (member.status !== "active" && member.status !== "on_leave")) return EMPTY;

  const mine = await db.select({ roleId: schema.supportRoleMembers.roleId, isLeader: schema.supportRoleMembers.isLeader })
    .from(schema.supportRoleMembers).where(eq(schema.supportRoleMembers.memberId, memberId)).all();
  if (mine.length === 0) return EMPTY;

  const leaderOf = new Set(mine.filter((r) => r.isLeader === 1).map((r) => r.roleId));
  const perms = await db.select().from(schema.supportRolePermissions)
    .where(inArray(schema.supportRolePermissions.roleId, mine.map((r) => r.roleId))).all();

  const permissions = new Set<string>();
  for (const p of perms) {
    if (p.leaderOnly === 0 || leaderOf.has(p.roleId)) permissions.add(p.permission);
  }
  return { permissions, features: featuresFromPermissions(permissions) };
}

/** 管理ダッシュボードへ入れるか（機能のアクセス権・サポートチーム管理・レポート閲覧のどれかがあれば入れる） */
export function hasAnyAdminAccess(a: MemberAccess): boolean {
  return a.features.length > 0 || a.permissions.has("support_team_manage") || a.permissions.has("report_view_all");
}

/** 画面のメニューに出す機能の一覧（レポート閲覧の権限だけの人は、2つのレポートが出る） */
export function visibleFeatures(a: MemberAccess): AdminFeatureKey[] {
  const set = new Set<AdminFeatureKey>(a.features);
  if (a.permissions.has("support_team_manage")) set.add("support-teams");
  if (a.permissions.has("report_view_all")) { set.add("stats"); set.add("training"); }
  return [...set];
}

/**
 * メンバーとしてログインしている人が、この管理画面のAPIを呼んでよいか。
 *  - 機能のアクセス権がある機能は、読み書きとも使える
 *  - 「サポートチーム管理」は、アクセス権か「サポートチームメンバーの追加・変更・削除」の権限があれば使える
 *  - 2つのレポートは、「全員のレポートを見る」権限があれば、見る（GET）だけ使える
 */
export function isAllowedForMember(access: MemberAccess, method: string, path: string): boolean {
  const seg = path.replace(/^\/api\/admin\/?/, "").split("/")[0] ?? "";
  if (seg === "me-access") return method === "GET" && hasAnyAdminAccess(access);
  const feature = ADMIN_API_FEATURE[seg];
  if (!feature) return false;
  if (access.features.includes(feature)) return true;
  if (feature === "support-teams") return access.permissions.has("support_team_manage");
  if ((feature === "stats" || feature === "training") && access.permissions.has("report_view_all")) return method === "GET";
  return false;
}

export async function memberHasPermission(db: Db, memberId: string, permission: string): Promise<boolean> {
  return (await getMemberAccess(db, memberId)).permissions.has(permission);
}

/** 役割と、そのメンバー・権限をまとめて取得（管理画面の一覧用） */
export async function listSupportRoles(db: Db) {
  const [roles, members, perms, people] = await Promise.all([
    db.select().from(schema.supportRoles).all(),
    db.select().from(schema.supportRoleMembers).all(),
    db.select().from(schema.supportRolePermissions).all(),
    db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, status: schema.members.status }).from(schema.members).all(),
  ]);
  const byId = new Map(people.map((p) => [p.id, p]));
  return roles
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
    .map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      members: members
        .filter((m) => m.roleId === r.id && byId.has(m.memberId))
        .map((m) => ({ memberId: m.memberId, isLeader: m.isLeader === 1, name: byId.get(m.memberId)!.name, emoji: byId.get(m.memberId)!.emoji, bgColor: byId.get(m.memberId)!.bgColor, status: byId.get(m.memberId)!.status }))
        .sort((a, b) => Number(b.isLeader) - Number(a.isLeader)),
      permissions: perms.filter((p) => p.roleId === r.id).map((p) => ({ permission: p.permission, scope: p.leaderOnly === 1 ? "leader" as const : "all" as const })),
    }));
}


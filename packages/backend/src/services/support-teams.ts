// =============================================================
// サポートチーム：メンバーが持つ権限の取得と、管理ダッシュボードへのアクセス判定
// =============================================================
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import {
  ADMIN_API_FEATURE,
  ADMIN_FEATURES,
  ALL_SUPPORT_PERMISSION_KEYS,
  featuresFromPermissions,
  type AdminFeatureKey,
} from "@shared/support-teams";
import type { MemberSupportTeam } from "@shared/types";

export type MemberAccess = {
  permissions: Set<string>;
  features: AdminFeatureKey[];
  /** 管理者アカウント（管理ダッシュボードで設定された管理者）でもある人。サポートチームの設定にかかわらず、すべての機能・権限を持つ */
  full: boolean;
};

const EMPTY: MemberAccess = { permissions: new Set(), features: [], full: false };

/**
 * このメンバーと同じメールアドレスの、ふつうの管理者（super_admin / admin）を探す。
 * 管理ダッシュボードで設定された管理者の権限は、サポートチームの権限より強い（優先される）。
 * 「メンバートラフィックライトレポート」タイプの管理者は、限られた機能だけなので、ここでは対象にしない。
 */
export async function findLinkedFullAdmin(db: Db, memberId: string): Promise<{ id: string; role: string } | null> {
  const member = await db.select({ email: schema.members.email }).from(schema.members).where(eq(schema.members.id, memberId)).get();
  if (!member) return null;
  const admin = await db.select({ id: schema.admins.id, role: schema.admins.role }).from(schema.admins)
    .where(and(eq(schema.admins.email, member.email), inArray(schema.admins.role, ["super_admin", "admin"]))).get();
  return admin ?? null;
}

/**
 * メンバーが、サポートチームの役割から受け取っている権限をまとめる。
 * 役割のメンバー全員に付く権限と、そのメンバーがリーダーを務める役割の「リーダーだけ」の権限を合わせる。
 * 在籍中（active / on_leave）でないメンバーには、権限を付けない。
 */
export async function getMemberAccess(db: Db, memberId: string): Promise<MemberAccess> {
  const member = await db.select({ status: schema.members.status }).from(schema.members)
    .where(eq(schema.members.id, memberId)).get();
  if (!member || (member.status !== "active" && member.status !== "on_leave")) return EMPTY;

  // 管理者でもある人は、サポートチームの設定より、管理者の権限が優先される（すべての機能・権限を持つ）
  if (await findLinkedFullAdmin(db, memberId)) {
    return { permissions: new Set(ALL_SUPPORT_PERMISSION_KEYS), features: ADMIN_FEATURES.map((f) => f.key), full: true };
  }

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
  return { permissions, features: featuresFromPermissions(permissions), full: false };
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
  if (access.full) return true;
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


export type SupportTeamPickerMember = { id: string; name: string; emoji: string; bgColor: string };
export type SupportTeamPickerItem = { id: string; name: string; memberCount: number; members: SupportTeamPickerMember[] };

/**
 * ミーティング・定例会の対象者に選べるサポートチームの一覧（利用中のメンバーが1人以上いる役割だけ）。
 * 「誰が入っているか」を確認できるよう、メンバーの名前とアイコンだけを返す（会社名・連絡先などは返さない）。
 */
export async function listSupportTeamsForPicker(db: Db): Promise<SupportTeamPickerItem[]> {
  const [roles, rows] = await Promise.all([
    db.select().from(schema.supportRoles).all(),
    db.select({
      roleId: schema.supportRoleMembers.roleId,
      id: schema.members.id, name: schema.members.name, furigana: schema.members.furigana,
      emoji: schema.members.emoji, bgColor: schema.members.bgColor,
    })
      .from(schema.supportRoleMembers)
      .innerJoin(schema.members, eq(schema.members.id, schema.supportRoleMembers.memberId))
      .where(eq(schema.members.status, "active")).all(),
  ]);
  const byRole = new Map<string, Array<SupportTeamPickerMember & { furigana: string }>>();
  for (const r of rows) {
    const list = byRole.get(r.roleId) ?? [];
    if (!list.some((m) => m.id === r.id)) list.push({ id: r.id, name: r.name, furigana: r.furigana, emoji: r.emoji, bgColor: r.bgColor });
    byRole.set(r.roleId, list);
  }
  return roles
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
    .filter((r) => (byRole.get(r.id)?.length ?? 0) > 0)
    .map((r) => {
      const members = (byRole.get(r.id) ?? [])
        .sort((a, b) => a.furigana.localeCompare(b.furigana, "ja") || a.name.localeCompare(b.name, "ja"))
        .map(({ id, name, emoji, bgColor }) => ({ id, name, emoji, bgColor }));
      return { id: r.id, name: r.name, memberCount: members.length, members };
    });
}

/**
 * 選んだサポートチーム（複数可）の、利用中のメンバーのID（重なる人は1人にまとめる）。
 * ミーティング・定例会の招待メンバーにする。1つもチームが見つからなければ null。
 * names は、見つかったチームの名前（エラー文などに使う）。
 */
export async function loadSupportTeamsMemberIds(
  db: Db,
  supportTeamIds: Array<string | undefined | null> | undefined | null,
): Promise<{ names: string[]; memberIds: string[] } | null> {
  const ids = [...new Set((supportTeamIds ?? []).filter((x): x is string => typeof x === "string" && x.length > 0))];
  if (ids.length === 0 || ids.length > 50) return null;
  const roles = await db.select().from(schema.supportRoles).where(inArray(schema.supportRoles.id, ids)).all();
  // 選ばれたチームが1つでも見つからないときは、選び直してもらう
  if (roles.length !== ids.length) return null;
  const rows = await db.select({ memberId: schema.supportRoleMembers.memberId }).from(schema.supportRoleMembers)
    .innerJoin(schema.members, eq(schema.members.id, schema.supportRoleMembers.memberId))
    .where(and(inArray(schema.supportRoleMembers.roleId, ids), eq(schema.members.status, "active"))).all();
  return { names: roles.map((r) => r.name), memberIds: [...new Set(rows.map((r) => r.memberId))] };
}

/**
 * メンバーごとの、所属しているサポートチーム（なかま一覧・メンバー詳細に出す）。
 * 役割の並び順どおりに返す。リーダーを務めている役割は isLeader: true。
 * memberIds を渡すと、その人たちの分だけ返す（渡さなければ全員）。
 */
export async function loadSupportTeamsByMember(db: Db, memberIds?: string[]): Promise<Map<string, MemberSupportTeam[]>> {
  const [roles, rows] = await Promise.all([
    db.select().from(schema.supportRoles).all(),
    memberIds && memberIds.length > 0 && memberIds.length <= 50
      ? db.select().from(schema.supportRoleMembers).where(inArray(schema.supportRoleMembers.memberId, memberIds)).all()
      : db.select().from(schema.supportRoleMembers).all(),
  ]);
  const roleOrder = new Map(roles.map((r, i) => [r.id, { r, i }]));
  const sorted = [...roles].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
  const rank = new Map(sorted.map((r, i) => [r.id, i]));
  const out = new Map<string, MemberSupportTeam[]>();
  for (const row of rows) {
    const role = roleOrder.get(row.roleId)?.r;
    if (!role) continue;
    const list = out.get(row.memberId) ?? [];
    list.push({ id: role.id, name: role.name, isLeader: row.isLeader === 1, order: rank.get(role.id) ?? 0 });
    out.set(row.memberId, list);
  }
  for (const list of out.values()) list.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return out;
}

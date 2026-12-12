// =============================================================
// サポートチーム管理（チャプターの運営を支える役割と、その担当メンバー・権限）
// GET    /api/admin/support-teams                  — 役割の一覧（メンバー・権限つき）
// GET    /api/admin/support-teams/candidates       — 担当にできるメンバーの一覧
// POST   /api/admin/support-teams                  — 役割をつくる            （管理者のみ）
// PATCH  /api/admin/support-teams/:id              — 名前・説明を変える      （管理者のみ）
// DELETE /api/admin/support-teams/:id              — 役割を消す              （管理者のみ）
// PUT    /api/admin/support-teams/reorder          — 並び順を一括で変える    （管理者のみ）
// PUT    /api/admin/support-teams/:id/permissions  — 権限を設定する          （管理者のみ）
// PUT    /api/admin/support-teams/:id/members      — 担当メンバーとリーダーを設定する
//                                                   （管理者、または「サポートチームメンバーの追加・変更・削除」の権限を持つ人）
// =============================================================
import { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { createDb, schema } from "../../db/index.ts";
import { newId } from "../../services/auth.ts";
import { listSupportRoles } from "../../services/support-teams.ts";
import { ALL_SUPPORT_PERMISSION_KEYS } from "@shared/support-teams";
import type { Env, Variables } from "../../types.ts";

export const adminSupportTeamRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

const err = (code: string, message: string) => ({ error: { code, message } });
const nowSec = () => Math.floor(Date.now() / 1000);

/** 役割の作成・権限の設定ができるのは、管理者アカウント（メンバーとしてログインした人は、メンバーの追加・変更・削除だけ） */
function isFullAdmin(c: { get: (k: "userType" | "adminRole") => string | undefined }): boolean {
  const role = c.get("adminRole");
  return c.get("userType") === "admin" && (role === "super_admin" || role === "admin");
}
const ONLY_ADMIN = "役割の作成や権限の設定は、管理者だけができます";

adminSupportTeamRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  return c.json({ data: { roles: await listSupportRoles(db), canEditRoles: isFullAdmin(c) } });
});

adminSupportTeamRoutes.get("/candidates", async (c) => {
  const db = createDb(c.env.DB);
  const rows = await db.select({ id: schema.members.id, name: schema.members.name, furigana: schema.members.furigana, emoji: schema.members.emoji, bgColor: schema.members.bgColor, status: schema.members.status })
    .from(schema.members).all();
  return c.json({ data: rows.filter((m) => m.status === "active" || m.status === "on_leave").sort((a, b) => (a.furigana || a.name).localeCompare(b.furigana || b.name, "ja")) });
});

adminSupportTeamRoutes.post("/", async (c) => {
  if (!isFullAdmin(c)) return c.json(err("forbidden", ONLY_ADMIN), 403);
  const db = createDb(c.env.DB);
  const body = await c.req.json<{ name?: string; description?: string }>().catch(() => ({} as { name?: string; description?: string }));
  const name = (body.name ?? "").trim();
  if (!name) return c.json(err("invalid_input", "役割の名前を入力してください"), 400);
  if (name.length > 50) return c.json(err("invalid_input", "役割の名前は50文字以内にしてください"), 400);
  const existing = await db.select({ id: schema.supportRoles.id, sortOrder: schema.supportRoles.sortOrder, name: schema.supportRoles.name }).from(schema.supportRoles).all();
  if (existing.some((r) => r.name === name)) return c.json(err("invalid_input", "同じ名前の役割がすでにあります"), 400);
  const id = newId();
  await db.insert(schema.supportRoles).values({ id, name, description: (body.description ?? "").trim().slice(0, 500), sortOrder: existing.reduce((m, r) => Math.max(m, r.sortOrder), 0) + 1, createdAt: nowSec() });
  return c.json({ data: { id } }, 201);
});

adminSupportTeamRoutes.patch("/:id", async (c) => {
  if (!isFullAdmin(c)) return c.json(err("forbidden", ONLY_ADMIN), 403);
  const db = createDb(c.env.DB);
  const id = c.req.param("id");
  const role = await db.select().from(schema.supportRoles).where(eq(schema.supportRoles.id, id)).get();
  if (!role) return c.json(err("not_found", "役割が見つかりません"), 404);
  const body = await c.req.json<{ name?: string; description?: string }>().catch(() => ({} as { name?: string; description?: string }));
  const patch: { name?: string; description?: string } = {};
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) return c.json(err("invalid_input", "役割の名前を入力してください"), 400);
    if (name.length > 50) return c.json(err("invalid_input", "役割の名前は50文字以内にしてください"), 400);
    const dup = await db.select({ id: schema.supportRoles.id }).from(schema.supportRoles).where(eq(schema.supportRoles.name, name)).get();
    if (dup && dup.id !== id) return c.json(err("invalid_input", "同じ名前の役割がすでにあります"), 400);
    patch.name = name;
  }
  if (body.description !== undefined) patch.description = body.description.trim().slice(0, 500);
  if (Object.keys(patch).length > 0) await db.update(schema.supportRoles).set(patch).where(eq(schema.supportRoles.id, id));
  return c.json({ ok: true });
});

adminSupportTeamRoutes.delete("/:id", async (c) => {
  if (!isFullAdmin(c)) return c.json(err("forbidden", ONLY_ADMIN), 403);
  const db = createDb(c.env.DB);
  const id = c.req.param("id");
  await db.delete(schema.supportRoleMembers).where(eq(schema.supportRoleMembers.roleId, id));
  await db.delete(schema.supportRolePermissions).where(eq(schema.supportRolePermissions.roleId, id));
  await db.delete(schema.supportRoles).where(eq(schema.supportRoles.id, id));
  return c.json({ ok: true });
});

// body: { order: string[] }  — 役割のIDを、並べたい順に送る
adminSupportTeamRoutes.put("/reorder", async (c) => {
  if (!isFullAdmin(c)) return c.json(err("forbidden", ONLY_ADMIN), 403);
  const db = createDb(c.env.DB);
  const body = await c.req.json<{ order?: unknown }>().catch(() => ({} as { order?: unknown }));
  const order = Array.isArray(body.order) ? body.order.filter((x): x is string => typeof x === "string") : [];
  if (order.length === 0 || new Set(order).size !== order.length) return c.json(err("invalid_input", "並び順が正しくありません。画面を開き直してください"), 400);
  const existing = new Set((await db.select({ id: schema.supportRoles.id }).from(schema.supportRoles).all()).map((r) => r.id));
  if (order.some((id) => !existing.has(id))) return c.json(err("invalid_input", "並び順が正しくありません。画面を開き直してください"), 400);
  await Promise.all(order.map((id, idx) => db.update(schema.supportRoles).set({ sortOrder: idx + 1 }).where(eq(schema.supportRoles.id, id))));
  return c.json({ ok: true });
});

// body: { permissions: { permission: string; scope: "all" | "leader" }[] }  — 送った内容に置き換える
adminSupportTeamRoutes.put("/:id/permissions", async (c) => {
  if (!isFullAdmin(c)) return c.json(err("forbidden", ONLY_ADMIN), 403);
  const db = createDb(c.env.DB);
  const id = c.req.param("id");
  const role = await db.select({ id: schema.supportRoles.id }).from(schema.supportRoles).where(eq(schema.supportRoles.id, id)).get();
  if (!role) return c.json(err("not_found", "役割が見つかりません"), 404);
  const body = await c.req.json<{ permissions?: { permission?: string; scope?: string }[] }>().catch(() => ({} as { permissions?: { permission?: string; scope?: string }[] }));
  const seen = new Map<string, 0 | 1>();
  for (const p of body.permissions ?? []) {
    if (!p.permission || !ALL_SUPPORT_PERMISSION_KEYS.includes(p.permission)) return c.json(err("invalid_input", "知らない権限が含まれています。画面を開き直してください"), 400);
    seen.set(p.permission, p.scope === "leader" ? 1 : 0);
  }
  const now = nowSec();
  await db.delete(schema.supportRolePermissions).where(eq(schema.supportRolePermissions.roleId, id));
  if (seen.size > 0) {
    await db.insert(schema.supportRolePermissions).values([...seen].map(([permission, leaderOnly]) => ({ id: newId(), roleId: id, permission, leaderOnly, createdAt: now })));
  }
  return c.json({ ok: true });
});

// body: { members: { memberId: string; isLeader?: boolean }[] }  — 送った内容に置き換える（リーダーは1人まで）
adminSupportTeamRoutes.put("/:id/members", async (c) => {
  const db = createDb(c.env.DB);
  const id = c.req.param("id");
  const role = await db.select({ id: schema.supportRoles.id }).from(schema.supportRoles).where(eq(schema.supportRoles.id, id)).get();
  if (!role) return c.json(err("not_found", "役割が見つかりません"), 404);
  const body = await c.req.json<{ members?: { memberId?: string; isLeader?: boolean }[] }>().catch(() => ({} as { members?: { memberId?: string; isLeader?: boolean }[] }));
  const list = new Map<string, boolean>();
  for (const m of body.members ?? []) {
    if (m.memberId) list.set(m.memberId, !!m.isLeader);
  }
  if ([...list.values()].filter(Boolean).length > 1) return c.json(err("invalid_input", "リーダーは1人だけ選べます"), 400);
  const ids = [...list.keys()];
  if (ids.length > 0) {
    const ok = await db.select({ id: schema.members.id }).from(schema.members).where(inArray(schema.members.id, ids)).all();
    if (ok.length !== ids.length) return c.json(err("invalid_input", "選べないメンバーが含まれています。画面を開き直して、選び直してください"), 400);
  }
  const now = nowSec();
  await db.delete(schema.supportRoleMembers).where(eq(schema.supportRoleMembers.roleId, id));
  if (ids.length > 0) {
    await db.insert(schema.supportRoleMembers).values(ids.map((memberId) => ({ id: newId(), roleId: id, memberId, isLeader: list.get(memberId) ? 1 : 0, createdAt: now })));
  }
  return c.json({ ok: true });
});

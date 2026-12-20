// =============================================================
// 大カテゴリー（メンバー本人向け。認証必要）
// GET    /api/big-categories          — 大カテゴリーの一覧（表示順）と、自分の大カテゴリー・変更希望
// PUT    /api/big-categories/request  — 「この大カテゴリーに変えたい」という希望を出す（管理者が見て、割り当てを変える）
// DELETE /api/big-categories/request  — 希望を取り下げる
// 大カテゴリーの割り当て自体は、管理者だけが変えられる
// =============================================================
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { listBigCategories } from "../services/big-categories.ts";
import type { Env, Variables } from "../types.ts";

export const bigCategoryRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
bigCategoryRoutes.use("*", authMiddleware);

const NO_MEMBER = { error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } } as const;

bigCategoryRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const [cats, me] = await Promise.all([
    listBigCategories(db),
    db.select().from(schema.members).where(eq(schema.members.id, meId)).get(),
  ]);
  const byId = new Map(cats.map((x) => [x.id, x]));
  const current = (me?.bigCategoryId && byId.get(me.bigCategoryId)) || null;
  const requested = me?.bigCategoryRequestId ? byId.get(me.bigCategoryRequestId) ?? null : null;
  return c.json({
    data: {
      categories: cats,
      current,
      request: requested ? { categoryId: requested.id, categoryName: requested.name, note: me?.bigCategoryRequestNote ?? "" } : null,
    },
  });
});

bigCategoryRoutes.put("/request", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ categoryId?: unknown; note?: unknown }>().catch(() => ({} as { categoryId?: unknown; note?: unknown }));
  const cats = await listBigCategories(db);
  const categoryId = typeof body.categoryId === "string" ? body.categoryId : "";
  if (!cats.some((x) => x.id === categoryId)) {
    return c.json({ error: { code: "invalid_input", message: "大カテゴリーを選んでください" } }, 400);
  }
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  await db.update(schema.members).set({ bigCategoryRequestId: categoryId, bigCategoryRequestNote: note || null }).where(eq(schema.members.id, meId));
  return c.json({ ok: true });
});

bigCategoryRoutes.delete("/request", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  await db.update(schema.members).set({ bigCategoryRequestId: null, bigCategoryRequestNote: null }).where(eq(schema.members.id, meId));
  return c.json({ ok: true });
});

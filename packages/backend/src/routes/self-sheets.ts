// =============================================================
// 自分自身の略歴シート・GAINSシート・1to1シート（認証必要）
// GET    /api/self-sheet              — 自分のシート（なければ null）
// PUT    /api/self-sheet              — 保存（上書き）。公開範囲は変えない
// PATCH  /api/self-sheet/visibility   — 公開範囲を変える（private | members）
// DELETE /api/self-sheet              — 削除
// GET    /api/self-sheet/of/:memberId — ほかのメンバーのシート（相手が「メンバーに公開」にしているときだけ）
// 資料の読み取りは、相手用と同じ POST /api/profile-sheets/extract（hintName つき）を使う
// =============================================================
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import {
  deleteSelfSheet, getPublicSelfSheet, getSelfSheet, hasSelfContent, normalizeSelfFields, parseVisibility, saveSelfSheet, setSelfSheetVisibility,
} from "../services/self-sheet.ts";
import type { Env, Variables } from "../types.ts";

export const selfSheetRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
selfSheetRoutes.use("*", authMiddleware);

const NO_MEMBER = { error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } } as const;
const now = () => Math.floor(Date.now() / 1000);

selfSheetRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  return c.json({ data: await getSelfSheet(db, meId) });
});

selfSheetRoutes.put("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ fields?: unknown }>().catch(() => null);
  const fields = normalizeSelfFields(body?.fields);
  if (!hasSelfContent(fields)) {
    return c.json({ error: { code: "invalid_input", message: "入力された内容がありません。どれか1つ以上の項目を入力してください" } }, 400);
  }
  return c.json({ data: await saveSelfSheet(db, meId, fields, now()) });
});

selfSheetRoutes.patch("/visibility", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ visibility?: unknown }>().catch(() => null);
  const v = parseVisibility(body?.visibility);
  if (!v) return c.json({ error: { code: "bad_request", message: "公開するかどうかを選んでください" } }, 400);
  if (!(await setSelfSheetVisibility(db, meId, v, now()))) {
    return c.json({ error: { code: "no_sheet", message: "先に、シートを読み込んでから、公開の設定をしてください" } }, 400);
  }
  return c.json({ data: await getSelfSheet(db, meId) });
});

selfSheetRoutes.delete("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  await deleteSelfSheet(db, meId);
  return c.json({ ok: true });
});

selfSheetRoutes.get("/of/:memberId", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const targetId = c.req.param("memberId");
  const target = await db.select({ status: schema.members.status }).from(schema.members).where(eq(schema.members.id, targetId)).get();
  if (!target || target.status !== "active") return c.json({ data: null });
  // 連絡手段は、1to1をした相手（なかま一覧と同じ「1to1済み」の判定）だけに見せる。本人は、自分のものを見る（設定の確認用）
  let canSeeContact = targetId === meId;
  if (!canSeeContact) {
    const conn = await db.select({ status: schema.connections.status }).from(schema.connections)
      .where(and(eq(schema.connections.fromMemberId, meId), eq(schema.connections.toMemberId, targetId))).get();
    canSeeContact = !!conn && conn.status !== "none";
  }
  return c.json({ data: await getPublicSelfSheet(db, targetId, canSeeContact) });
});

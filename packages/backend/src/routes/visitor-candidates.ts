// =============================================================
// 「ビジター招待候補」（外部人脈のうち、定例会にビジターとして招待したい人）
//   GET    /api/visitor-candidates       — 自分の候補の一覧（終了したものも含む。並べ替え・分けるのは画面側）
//   PUT    /api/visitor-candidates       — 人脈を候補にする／内容を直す（1人の人脈に1件。同じ人脈は上書き）
//   PATCH  /api/visitor-candidates/:id   — ステータスや日付だけを直す
//   DELETE /api/visitor-candidates/:id   — 候補から外す
// 登録した本人だけが見られる（ほかのメンバーには見えない）。
// =============================================================
import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId } from "../services/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { isVisitorStatus, isVisitorStatusEnded, type VisitorCandidate } from "@shared/visitor-candidates";
import type { Env, Variables } from "../types.ts";

export const visitorCandidateRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
visitorCandidateRoutes.use("*", authMiddleware);

const NO_MEMBER = { error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } } as const;
const NOT_FOUND = { error: { code: "not_found", message: "見つかりません。画面を開き直して、もう一度お試しください" } } as const;
const BAD_DATE = { error: { code: "bad_request", message: "日付の形式が正しくありません。もう一度選び直してください" } } as const;
const BAD_STATUS = { error: { code: "bad_request", message: "ステータスを選び直してください" } } as const;

type Db = ReturnType<typeof createDb>;
type Row = typeof schema.visitorCandidates.$inferSelect;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NOTE_MAX = 500;

/** 日付の入力を整える。空なら null（未定）、形式が正しくなければ "invalid" */
function parseDate(v: unknown): string | null | "invalid" {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !DATE_RE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) return "invalid";
  return v;
}

async function toCandidates(db: Db, rows: Row[]): Promise<VisitorCandidate[]> {
  if (rows.length === 0) return [];
  const contacts = await db.select({ id: schema.externalContacts.id, name: schema.externalContacts.name, company: schema.externalContacts.company, specialty: schema.externalContacts.specialty })
    .from(schema.externalContacts).where(inArray(schema.externalContacts.id, [...new Set(rows.map((r) => r.contactId))])).all();
  const cMap = new Map(contacts.map((c) => [c.id, c]));
  const out: VisitorCandidate[] = [];
  for (const r of rows) {
    const c = cMap.get(r.contactId);
    if (!c) continue; // 削除された人脈は出さない
    const status = isVisitorStatus(r.status) ? r.status : "not_started";
    out.push({
      id: r.id, contactId: r.contactId, contactName: c.name, contactCompany: c.company ?? "", contactSpecialty: c.specialty ?? "",
      inviteDate: r.inviteDate ?? null, registerDate: r.registerDate ?? null, status, note: r.note,
      ended: isVisitorStatusEnded(status), updatedAt: r.updatedAt,
    });
  }
  return out;
}

visitorCandidateRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const rows = await db.select().from(schema.visitorCandidates).where(eq(schema.visitorCandidates.ownerMemberId, meId)).all();
  return c.json({ data: await toCandidates(db, rows) });
});

visitorCandidateRoutes.put("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ contactId?: string; inviteDate?: string | null; registerDate?: string | null; status?: string; note?: string }>().catch(() => null);
  if (!body?.contactId) return c.json({ error: { code: "bad_request", message: "候補にする人を選んでください" } }, 400);
  const inviteDate = parseDate(body.inviteDate);
  const registerDate = parseDate(body.registerDate);
  if (inviteDate === "invalid" || registerDate === "invalid") return c.json(BAD_DATE, 400);
  const status = body.status ?? "not_started";
  if (!isVisitorStatus(status)) return c.json(BAD_STATUS, 400);
  const note = (body.note ?? "").trim().slice(0, NOTE_MAX);

  // 自分の外部人脈だけを候補にできる
  const contact = await db.select({ id: schema.externalContacts.id }).from(schema.externalContacts)
    .where(and(eq(schema.externalContacts.id, body.contactId), eq(schema.externalContacts.ownerMemberId, meId))).get();
  if (!contact) return c.json(NOT_FOUND, 404);

  const now = Math.floor(Date.now() / 1000);
  const existing = await db.select().from(schema.visitorCandidates)
    .where(and(eq(schema.visitorCandidates.ownerMemberId, meId), eq(schema.visitorCandidates.contactId, contact.id))).get();
  let id = existing?.id;
  if (existing) {
    await db.update(schema.visitorCandidates).set({ inviteDate, registerDate, status, note, updatedAt: now }).where(eq(schema.visitorCandidates.id, existing.id));
  } else {
    id = newId();
    await db.insert(schema.visitorCandidates).values({ id, ownerMemberId: meId, contactId: contact.id, inviteDate, registerDate, status, note, createdAt: now, updatedAt: now });
  }
  const saved = await db.select().from(schema.visitorCandidates).where(eq(schema.visitorCandidates.id, id as string)).get();
  return c.json({ data: (await toCandidates(db, saved ? [saved] : []))[0] ?? null });
});

visitorCandidateRoutes.patch("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ inviteDate?: string | null; registerDate?: string | null; status?: string; note?: string }>().catch(() => null);
  if (!body) return c.json({ error: { code: "bad_request", message: "変更する内容を指定してください" } }, 400);
  const row = await db.select().from(schema.visitorCandidates)
    .where(and(eq(schema.visitorCandidates.id, c.req.param("id")), eq(schema.visitorCandidates.ownerMemberId, meId))).get();
  if (!row) return c.json(NOT_FOUND, 404);

  const patch: Partial<Row> = { updatedAt: Math.floor(Date.now() / 1000) };
  if ("inviteDate" in body) {
    const d = parseDate(body.inviteDate);
    if (d === "invalid") return c.json(BAD_DATE, 400);
    patch.inviteDate = d;
  }
  if ("registerDate" in body) {
    const d = parseDate(body.registerDate);
    if (d === "invalid") return c.json(BAD_DATE, 400);
    patch.registerDate = d;
  }
  if (body.status !== undefined) {
    if (!isVisitorStatus(body.status)) return c.json(BAD_STATUS, 400);
    patch.status = body.status;
  }
  if (typeof body.note === "string") patch.note = body.note.trim().slice(0, NOTE_MAX);
  await db.update(schema.visitorCandidates).set(patch).where(eq(schema.visitorCandidates.id, row.id));
  return c.json({ ok: true });
});

visitorCandidateRoutes.delete("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const row = await db.select({ id: schema.visitorCandidates.id }).from(schema.visitorCandidates)
    .where(and(eq(schema.visitorCandidates.id, c.req.param("id")), eq(schema.visitorCandidates.ownerMemberId, meId))).get();
  if (!row) return c.json(NOT_FOUND, 404);
  await db.delete(schema.visitorCandidates).where(eq(schema.visitorCandidates.id, row.id));
  return c.json({ ok: true });
});

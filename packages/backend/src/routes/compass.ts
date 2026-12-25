// =============================================================
// 「私の羅針盤」
// GET  /api/compass          — 記録を数えた結果と、保存してあるAIの分析（本人の分だけ）
// POST /api/compass/analyze  — AIの分析を作り直す（1日の回数に上限あり）
// =============================================================
import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import { createDb, schema, type Db } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { collectCompass } from "../services/compass.ts";
import { isStaleJob } from "../services/compass-job.ts";
import { COMPASS_DAILY_LIMIT, type CompassAnalysis, type CompassFacts, type CompassState } from "@shared/compass";
import type { Env, Variables } from "../types.ts";

export const compassRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
compassRoutes.use("*", authMiddleware);

const nowSec = () => Math.floor(Date.now() / 1000);
const jstDay = (sec: number) => new Date((sec + 9 * 3600) * 1000).toISOString().slice(0, 10);
const err = (code: string, message: string) => ({ error: { code, message } });

/** 本人（承認済み・在籍中のメンバー）のID。メンバーでなければ null（管理者は、同じメールのメンバーとして扱う） */
async function findMeId(db: Db, c: Context<{ Bindings: Env; Variables: Variables }>): Promise<string | null> {
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return null;
  const m = await db.select({ status: schema.members.status }).from(schema.members).where(eq(schema.members.id, meId)).get();
  return m && (m.status === "active" || m.status === "on_leave") ? meId : null;
}

type Row = typeof schema.compassAnalyses.$inferSelect;

/** きょう使った回数。途中で止まった依頼は、数えない */
function usedToday(row: Row | undefined, now: number): number {
  if (!row || row.runDay !== jstDay(now)) return 0;
  return Math.max(0, row.runCount - (isStaleJob(row, now) ? 1 : 0));
}

function toState(facts: CompassFacts, row: Row | undefined, now: number): CompassState {
  let analysis: CompassAnalysis | null = null;
  if (row?.resultJson) {
    try { analysis = JSON.parse(row.resultJson) as CompassAnalysis; } catch { analysis = null; }
  }
  // 画面では、順番待ち（queued）も「分析中」として扱う
  const status = !row ? "none" : isStaleJob(row, now) ? "error" : row.status === "queued" ? "running" : (row.status as CompassState["status"]);
  return {
    facts,
    analysis,
    generatedAt: row?.generatedAt ?? null,
    status,
    remainingToday: Math.max(0, COMPASS_DAILY_LIMIT - usedToday(row, now)),
    useMemos: row ? row.useMemos === 1 : true,
  };
}

const findRow = (db: Db, meId: string) => db.select().from(schema.compassAnalyses).where(eq(schema.compassAnalyses.memberId, meId)).get();

compassRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await findMeId(db, c);
  if (!meId) return c.json(err("forbidden", "メンバーとしての承認後にご利用いただけます"), 403);
  const now = nowSec();
  const source = await collectCompass(db, meId, now);
  return c.json({ data: toState(source.facts, await findRow(db, meId), now) });
});

// 分析の依頼を保存して、すぐに返す。分析そのものは、定期実行が裏で行う（services/compass-job.ts）
compassRoutes.post("/analyze", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await findMeId(db, c);
  if (!meId) return c.json(err("forbidden", "メンバーとしての承認後にご利用いただけます"), 403);
  const body = await c.req.json<{ useMemos?: unknown }>().catch(() => ({} as { useMemos?: unknown }));
  const useMemos = body.useMemos !== false;

  const now = nowSec();
  const row = await findRow(db, meId);
  if (row && (row.status === "queued" || row.status === "running") && !isStaleJob(row, now)) {
    return c.json(err("running", "いま分析しています。できあがったら通知でお知らせします"), 409);
  }
  const used = usedToday(row, now);
  if (used >= COMPASS_DAILY_LIMIT) {
    return c.json(err("limit", `分析は1日${COMPASS_DAILY_LIMIT}回までです。あしたまた試してください`), 429);
  }

  const queued = { status: "queued", useMemos: useMemos ? 1 : 0, requestedAt: now, runDay: jstDay(now), runCount: used + 1 };
  await db.insert(schema.compassAnalyses).values({ memberId: meId, ...queued })
    .onConflictDoUpdate({ target: schema.compassAnalyses.memberId, set: queued });

  const source = await collectCompass(db, meId, now);
  return c.json({ data: toState(source.facts, await findRow(db, meId), now) }, 202);
});

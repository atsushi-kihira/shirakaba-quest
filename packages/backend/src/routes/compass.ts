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
import { analyzeCompass } from "../services/compass-ai.ts";
import { COMPASS_DAILY_LIMIT, type CompassAnalysis, type CompassFacts, type CompassState } from "@shared/compass";
import type { Env, Variables } from "../types.ts";

export const compassRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
compassRoutes.use("*", authMiddleware);

/** この時間を過ぎても「分析中」のままなら、途中で止まったとみなす（秒） */
const STALE_SECONDS = 5 * 60;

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

function toState(facts: CompassFacts, row: Row | undefined, now: number): CompassState {
  let analysis: CompassAnalysis | null = null;
  if (row?.resultJson) {
    try { analysis = JSON.parse(row.resultJson) as CompassAnalysis; } catch { analysis = null; }
  }
  const stale = row?.status === "running" && now - row.requestedAt > STALE_SECONDS;
  return {
    facts,
    analysis,
    generatedAt: row?.generatedAt ?? null,
    status: stale ? "error" : ((row?.status ?? "none") as CompassState["status"]),
    remainingToday: Math.max(0, COMPASS_DAILY_LIMIT - (row && row.runDay === jstDay(now) ? row.runCount : 0)),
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

compassRoutes.post("/analyze", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await findMeId(db, c);
  if (!meId) return c.json(err("forbidden", "メンバーとしての承認後にご利用いただけます"), 403);
  const body = await c.req.json<{ useMemos?: unknown }>().catch(() => ({} as { useMemos?: unknown }));
  const useMemos = body.useMemos !== false;

  const now = nowSec();
  const row = await findRow(db, meId);
  if (row?.status === "running" && now - row.requestedAt <= STALE_SECONDS) {
    return c.json(err("running", "いま分析しています。少し待ってから、画面を開き直してください"), 409);
  }
  const day = jstDay(now);
  const used = row && row.runDay === day ? row.runCount : 0;
  if (used >= COMPASS_DAILY_LIMIT) {
    return c.json(err("limit", `分析は1日${COMPASS_DAILY_LIMIT}回までです。あしたまた試してください`), 429);
  }

  const started = { status: "running", useMemos: useMemos ? 1 : 0, requestedAt: now, runDay: day, runCount: used + 1 };
  await db.insert(schema.compassAnalyses).values({ memberId: meId, ...started })
    .onConflictDoUpdate({ target: schema.compassAnalyses.memberId, set: started });

  const run = (async (): Promise<boolean> => {
    try {
      const source = await collectCompass(db, meId, now);
      const analysis = await analyzeCompass(c.env, source, useMemos);
      await db.update(schema.compassAnalyses).set({ status: "done", resultJson: JSON.stringify(analysis), generatedAt: nowSec() })
        .where(eq(schema.compassAnalyses.memberId, meId));
      return true;
    } catch (e) {
      console.error("[compass] 分析に失敗しました", e);
      // 失敗した分は、回数に数えない
      await db.update(schema.compassAnalyses).set({ status: "error", runCount: used }).where(eq(schema.compassAnalyses.memberId, meId));
      return false;
    }
  })();
  // 画面を閉じても、できるところまで続ける
  c.executionCtx.waitUntil(run);
  if (!(await run)) return c.json(err("ai_failed", "分析できませんでした。少し時間をおいて、もう一度お試しください"), 502);

  const source = await collectCompass(db, meId, nowSec());
  return c.json({ data: toState(source.facts, await findRow(db, meId), nowSec()) });
});

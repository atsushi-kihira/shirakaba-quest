// =============================================================
// 「私の羅針盤」のAI分析を、裏で実行する
//
// ボタンを押すと「依頼（queued）」を保存するだけで、すぐに返事をする。
// 実際の分析は、毎分動く定期実行 Worker（packages/reminder-worker）が内部用APIを呼んで行う。
// こうすると、画面を移ったりアプリを閉じたりしても、分析は止まらない。
// （画面からの呼び出しの中で行うと、接続が切れたあと約30秒で打ち切られる）
// =============================================================
import { and, asc, eq, lt } from "drizzle-orm";
import { schema, type Db } from "../db/index.ts";
import { collectCompass } from "./compass.ts";
import { analyzeCompass } from "./compass-ai.ts";
import { newId } from "./auth.ts";
import { sendPushToMember } from "./push.ts";
import { getFrontendUrl } from "./frontendUrl.ts";
import type { Env } from "../types.ts";

/** この時間を過ぎても順番が来なければ、失敗とみなす（秒）。定期実行が動いていないときに、待ち続けないため */
const QUEUED_STALE_SECONDS = 10 * 60;
/** この時間を過ぎても「分析中」のままなら、途中で止まったとみなす（秒） */
const RUNNING_STALE_SECONDS = 5 * 60;
/** 1回の定期実行で、同時に分析する人数 */
const JOBS_PER_RUN = 3;
/** アプリ内通知に使う、お知らせ配信とは別の分類 */
const NOTICE_GROUP_ID = "compass";

const nowSec = () => Math.floor(Date.now() / 1000);

type Row = typeof schema.compassAnalyses.$inferSelect;

/** 依頼中か分析中のまま、時間が経ちすぎている */
export function isStaleJob(row: Row, now: number): boolean {
  if (row.status === "queued") return now - row.requestedAt > QUEUED_STALE_SECONDS;
  if (row.status === "running") return now - row.requestedAt > RUNNING_STALE_SECONDS;
  return false;
}

/** 分析ができた／できなかったことを、アプリ内の通知とプッシュ通知で知らせる。失敗しても、分析の結果には影響させない */
async function notify(db: Db, env: Env, memberId: string, ok: boolean): Promise<void> {
  const title = ok ? "🧭 私の羅針盤の分析ができました" : "🧭 私の羅針盤の分析ができませんでした";
  const message = ok
    ? "提案ができあがりました。画面を開いて確認してください。"
    : "時間をおいて、もう一度お試しください。今回の分は、1日の回数に数えていません。";
  try {
    await db.insert(schema.memberNotifications).values({
      id: newId(), broadcastId: NOTICE_GROUP_ID, memberId,
      title, body: `${message}\n${getFrontendUrl(env)}/compass`, readAt: null, createdAt: nowSec(),
    });
    await sendPushToMember(db, env, memberId, { title, body: message, url: "/compass" });
  } catch (e) {
    console.error("[compass] 通知に失敗しました", e);
  }
}

/** 依頼を1件引き受けて分析する。ほかの実行が先に引き受けていたら何もしない（false ではなく null） */
async function runJob(db: Db, env: Env, row: Row): Promise<boolean | null> {
  const startedAt = nowSec();
  const claimed = await db.update(schema.compassAnalyses).set({ status: "running", requestedAt: startedAt })
    .where(and(eq(schema.compassAnalyses.memberId, row.memberId), eq(schema.compassAnalyses.status, "queued")))
    .returning({ memberId: schema.compassAnalyses.memberId });
  if (claimed.length === 0) return null;

  // あとから出し直された依頼の結果を、上書きしないための条件
  const mine = and(
    eq(schema.compassAnalyses.memberId, row.memberId),
    eq(schema.compassAnalyses.status, "running"),
    eq(schema.compassAnalyses.requestedAt, startedAt),
  );
  let ok = false;
  try {
    const source = await collectCompass(db, row.memberId, startedAt);
    const analysis = await analyzeCompass(env, source, row.useMemos === 1);
    await db.update(schema.compassAnalyses).set({ status: "done", resultJson: JSON.stringify(analysis), generatedAt: nowSec() }).where(mine);
    ok = true;
  } catch (e) {
    console.error("[compass] 分析に失敗しました", e);
    // 失敗した分は、回数に数えない
    await db.update(schema.compassAnalyses).set({ status: "error", runCount: Math.max(0, row.runCount - 1) }).where(mine);
  }
  await notify(db, env, row.memberId, ok);
  return ok;
}

export async function runQueuedCompassJobs(db: Db, env: Env): Promise<{ done: number; failed: number }> {
  // 途中で止まったままの分析は、失敗にして知らせる
  const stopped = await db.select().from(schema.compassAnalyses).where(and(
    eq(schema.compassAnalyses.status, "running"),
    lt(schema.compassAnalyses.requestedAt, nowSec() - RUNNING_STALE_SECONDS),
  ));
  for (const row of stopped) {
    await db.update(schema.compassAnalyses).set({ status: "error", runCount: Math.max(0, row.runCount - 1) })
      .where(and(eq(schema.compassAnalyses.memberId, row.memberId), eq(schema.compassAnalyses.status, "running"), eq(schema.compassAnalyses.requestedAt, row.requestedAt)));
    await notify(db, env, row.memberId, false);
  }

  const queued = await db.select().from(schema.compassAnalyses).where(eq(schema.compassAnalyses.status, "queued"))
    .orderBy(asc(schema.compassAnalyses.requestedAt)).limit(JOBS_PER_RUN);
  const results = await Promise.all(queued.map((row) => runJob(db, env, row)));
  return { done: results.filter((r) => r === true).length, failed: results.filter((r) => r === false).length + stopped.length };
}

// =============================================================
// メンバー本人向け：メンバートラフィックライトレポート（MTLR）・トレーニングレポートの、自分のデータ
// GET /api/me/reports/stats     — 自分の月ごとのメンバートラフィックライトレポートの数字と、チャプター全体の平均
// GET /api/me/reports/training  — 自分の月ごとのトレーニング受講状況と、チャプター全体の受講率
// GET /api/me/reports/advice-viewpoints/:domain — アドバイス観点（有効で「本人にも見せる」ものだけ。運営用のメモは返さない）
//
// 【プライバシー】ここで返すのは、ログインしている本人の行だけ。ほかの人の名前・数字・順位は一切返さない。
// チャプター全体の数字は、人数・平均・受講率などの集計値だけ（個人は特定できない）。
// 順位は、本人の順位と人数（「◯人中◯位」）だけを返す。他の人の名前・数字は返さない。
// 管理者向けの /api/admin/mtlr/all, /api/admin/training/all は全員ぶんを返すので、メンバーには使わせない。
// =============================================================
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { autoLinkUnmatchedRows } from "../services/mtlr.ts";
import { isAdviceDomain, listViewpointsForMember } from "../services/advice-viewpoints.ts";
import { autoLinkTrainingRows, latestMtlrScores, pickLeaderTrack } from "../services/training.ts";
import { summarizeChapter } from "@shared/mtlr";
import { COUNTED_KEYS, JOURNEY_KEYS, TRAINING_KEYS, countTaken, perTrainingRate, summarizeRate, type TrainingCells, type TrainingKey } from "@shared/training";
import type { Env, Variables } from "../types.ts";

export const meReportsRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

meReportsRoutes.use("*", authMiddleware);

type Db = ReturnType<typeof createDb>;

/** 本人（承認済み・在籍中のメンバー）の情報。メンバーでなければ null */
async function findMe(db: Db, userId: string, userType: string | undefined) {
  if (userType !== "member") return null;
  const m = await db.select({
    id: schema.members.id,
    status: schema.members.status,
    joinedDate: schema.members.businessCommunityJoinedDate,
  }).from(schema.members).where(eq(schema.members.id, userId)).get();
  if (!m || (m.status !== "active" && m.status !== "on_leave")) return null;
  return m;
}

function parseCells(json: string): TrainingCells {
  const cells = {} as TrainingCells;
  let v: Record<string, unknown> = {};
  try { v = JSON.parse(json) as Record<string, unknown>; } catch { /* 空のまま */ }
  for (const k of TRAINING_KEYS) cells[k] = typeof v[k] === "string" ? (v[k] as string) : "none";
  return cells;
}

// ---- GET /stats ----
meReportsRoutes.get("/stats", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json({ data: { linked: false, displayName: "", reports: [] } });

  await autoLinkUnmatchedRows(db).catch(() => 0);
  const [reports, rows] = await Promise.all([
    db.select().from(schema.mtlrReports).all(),
    db.select().from(schema.mtlrRows).all(),
  ]);
  const byReport = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byReport.get(r.reportId) ?? [];
    list.push(r);
    byReport.set(r.reportId, list);
  }

  let displayName = "";
  const data = reports
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .flatMap((rep) => {
      const all = byReport.get(rep.id) ?? [];
      const mine = all.find((r) => r.memberId === me.id);
      if (!mine) return [];
      displayName = mine.displayName;
      const chapter = summarizeChapter(all.map((r) => ({
        attended: r.attended, absent: r.absent, late: r.late, medical: r.medical, substitute: r.substitute,
        refInGiven: r.refInGiven, refOutGiven: r.refOutGiven, refOutRate: r.refOutRate,
        refInReceived: r.refInReceived, refOutReceived: r.refOutReceived,
        visitors: r.visitors, oneToOne: r.oneToOne, tyfcb: r.tyfcb, ceu: r.ceu,
        recommend: r.recommend, sponsor: r.sponsor, score: r.score,
      })));
      return [{
        ym: rep.ym,
        periodFrom: rep.periodFrom,
        periodTo: rep.periodTo,
        raw: {
          attended: mine.attended, absent: mine.absent, late: mine.late, medical: mine.medical, substitute: mine.substitute,
          refInGiven: mine.refInGiven, refOutGiven: mine.refOutGiven, refOutRate: mine.refOutRate,
          refInReceived: mine.refInReceived, refOutReceived: mine.refOutReceived,
          visitors: mine.visitors, oneToOne: mine.oneToOne, tyfcb: mine.tyfcb, ceu: mine.ceu,
          recommend: mine.recommend, sponsor: mine.sponsor, score: mine.score,
        },
        // チャプター全体の集計だけ（個人の数字は含まない）
        // 順位は本人のものだけ（同点は同じ順位）
        chapter: {
          count: chapter.count, averageScore: chapter.averageScore, maxMeetings: chapter.maxMeetings,
          rank: all.filter((r) => r.score > mine.score).length + 1,
        },
      }];
    });

  return c.json({ data: { linked: data.length > 0, displayName, reports: data } });
});

// ---- GET /training ----
meReportsRoutes.get("/training", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json({ data: { linked: false, displayName: "", joinedDate: null, leaderTrack: false, urls: {}, reports: [] } });

  await autoLinkTrainingRows(db).catch(() => 0);
  const [reports, rows, settings] = await Promise.all([
    db.select().from(schema.trainingReports).all(),
    db.select().from(schema.trainingRows).all(),
    db.select().from(schema.trainingSettings).all(),
  ]);
  const byReport = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byReport.get(r.reportId) ?? [];
    list.push(r);
    byReport.set(r.reportId, list);
  }

  let displayName = "";
  let personKey = "";
  const data = reports
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .flatMap((rep) => {
      const all = byReport.get(rep.id) ?? [];
      const mine = all.find((r) => r.memberId === me.id);
      if (!mine) return [];
      displayName = mine.displayName;
      personKey = mine.personKey;
      const cellsAll = all.map((r) => parseCells(r.cells));
      const myCount = countTaken(parseCells(mine.cells));
      const perTraining = {} as Record<TrainingKey, number>;
      for (const k of TRAINING_KEYS) perTraining[k] = perTrainingRate(cellsAll, k).rate;
      return [{
        ym: rep.ym,
        periodFrom: rep.periodFrom,
        periodTo: rep.periodTo,
        cells: parseCells(mine.cells),
        // チャプター全体の集計だけ（個人の数字は含まない）
        chapter: {
          count: all.length,
          // 順位は本人のものだけ（受講済みの講座の数が多い順。同数は同じ順位）
          rank: cellsAll.filter((c) => countTaken(c) > myCount).length + 1,
          rateAll: summarizeRate(cellsAll, COUNTED_KEYS).rate,
          rateJourney: summarizeRate(cellsAll, JOURNEY_KEYS).rate,
          perTraining,
        },
      }];
    });

  // 運営・リーダー向けの講座をおすすめするか：BNI経験2年以上で、最新のメンバートラフィックライトレポートがグリーン（自動で決める）
  let leaderTrack = false;
  const latestPeriodTo = reports.length > 0 ? reports.reduce((a, b) => (a.ym > b.ym ? a : b)).periodTo : null;
  if (personKey && latestPeriodTo) {
    const scores = await latestMtlrScores(db);
    leaderTrack = pickLeaderTrack([{ personKey, memberId: me.id, joinedDate: me.joinedDate }], scores, latestPeriodTo).has(personKey);
  }
  const urls: Record<string, string> = {};
  for (const s of settings) if (s.url) urls[s.trainingKey] = s.url;

  return c.json({ data: { linked: data.length > 0, displayName, joinedDate: me.joinedDate, leaderTrack, urls, reports: data } });
});

// ---- GET /advice-viewpoints/:domain ----
// 自分の画面で、アドバイスを出すための「観点」。本人に見せてよいものだけ（運営だけの観点・運営用のメモは、ここでは返さない）
meReportsRoutes.get("/advice-viewpoints/:domain", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json({ data: [] });
  const domain = c.req.param("domain");
  if (!isAdviceDomain(domain)) return c.json({ error: { code: "not_found", message: "見つかりませんでした" } }, 404);
  return c.json({ data: await listViewpointsForMember(db, domain) });
});

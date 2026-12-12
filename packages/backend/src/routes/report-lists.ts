// =============================================================
// メンバー（一般）向け：メンバートラフィックライトレポート（MTLR）・トレーニングレポートの「一覧」
// GET /api/report-lists/mtlr?ym=YYYY-MM      — その月のMTLRの一覧（全員ぶんの表）
// GET /api/report-lists/training?ym=YYYY-MM  — その月のトレーニングレポートの一覧（全員ぶんの表）
// GET /api/report-lists/mtlr/all             — 「チャプターの分析」用：全部の月の一覧（月ごとの人数の分布・平均などを計算するため）
// GET /api/report-lists/training/all         — 「推移」用：全部の月の受講状況（名前は付けない。自分の行だけ名前を付ける）
//
// 【見せるもの】メンバーなら誰でも、「その月の一覧」（名前と、表に載っている数字）を見られる。
// 【見せないもの】
//   ・各人の詳細（月ごとの推移・アドバイス・おすすめ）は、本人の分だけ（/api/me/reports/* で、本人の行だけを返す）。
//     この一覧のAPIは、1か月ぶんの表しか返さない（ほかの人の、月をまたいだ推移は返さない）。
//   ・取り込み・削除・メンバーとのひも付けなど、データの管理に関するものは一切返さない（管理画面だけ）。
//   ・ほかの人の personKey・読み取った元の名前・メンバーID・入会日・「運営・リーダー志向」の判定は返さない。
//     行の識別は、本人の行を "me"、ほかの人を "p1","p2"… という、意味のない番号にしてある。
// =============================================================
import { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { autoLinkUnmatchedRows } from "../services/mtlr.ts";
import { autoLinkTrainingRows } from "../services/training.ts";
import { TRAINING_KEYS, cellStatus, tenureMonths, type CellStatus, type TrainingCells, type TrainingKey } from "@shared/training";
import type { Env, Variables } from "../types.ts";

export const reportListRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
reportListRoutes.use("*", authMiddleware);

type Db = ReturnType<typeof createDb>;

const FORBIDDEN = { error: { code: "forbidden", message: "メンバーとして承認されたあとに、ご利用いただけます" } } as const;

/** ログインしている本人（承認済み・在籍中のメンバー）。メンバーでなければ null */
async function findMe(db: Db, userId: string, userType: string | undefined): Promise<{ id: string } | null> {
  if (userType !== "member") return null;
  const m = await db.select({ id: schema.members.id, status: schema.members.status }).from(schema.members).where(eq(schema.members.id, userId)).get();
  if (!m || (m.status !== "active" && m.status !== "on_leave")) return null;
  return { id: m.id };
}

function parseCells(json: string): TrainingCells {
  const cells = {} as TrainingCells;
  let v: Record<string, unknown> = {};
  try { v = JSON.parse(json) as Record<string, unknown>; } catch { /* 空のまま */ }
  for (const k of TRAINING_KEYS) cells[k] = typeof v[k] === "string" ? (v[k] as string) : "none";
  return cells;
}

/** 月をまたいで「同じ人」と推測できないように、ほかの人の行は並び順を混ぜ、識別の番号も月ごとに別にする（本人の行だけ "me"） */
function anonymizeOthers<T extends { personKey: string }>(ym: string, rows: T[]): T[] {
  const mine = rows.filter((r) => r.personKey === "me");
  const others = rows.filter((r) => r.personKey !== "me");
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [...mine, ...others.map((r, i) => ({ ...r, personKey: `x-${ym}-${i + 1}` }))];
}

type MtlrRowDb = typeof schema.mtlrRows.$inferSelect;

function mtlrRaw(r: MtlrRowDb) {
  return {
    attended: r.attended, absent: r.absent, late: r.late, medical: r.medical, substitute: r.substitute,
    refInGiven: r.refInGiven, refOutGiven: r.refOutGiven, refOutRate: r.refOutRate,
    refInReceived: r.refInReceived, refOutReceived: r.refOutReceived,
    visitors: r.visitors, oneToOne: r.oneToOne, tyfcb: r.tyfcb, ceu: r.ceu,
    recommend: r.recommend, sponsor: r.sponsor, score: r.score,
  };
}

// ---- GET /mtlr/all ----
// 「チャプターの分析」用。月をまたいで同じ人だと分かる情報（personKey・元の名前・メンバーID）は付けない
// （行の識別は、月ごとの意味のない番号。本人の行だけ "me"）。
reportListRoutes.get("/mtlr/all", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json(FORBIDDEN, 403);

  await autoLinkUnmatchedRows(db).catch(() => 0);
  const [reports, rows] = await Promise.all([
    db.select().from(schema.mtlrReports).all(),
    db.select().from(schema.mtlrRows).all(),
  ]);
  const byReport = new Map<string, MtlrRowDb[]>();
  for (const r of rows) byReport.set(r.reportId, [...(byReport.get(r.reportId) ?? []), r]);
  return c.json({
    data: {
      reports: reports.sort((a, b) => a.ym.localeCompare(b.ym)).map((rep) => ({
        ym: rep.ym, periodFrom: rep.periodFrom, periodTo: rep.periodTo, createdOn: rep.createdOn, standard: rep.standard,
        rows: anonymizeOthers(rep.ym, (byReport.get(rep.id) ?? []).map((r) => ({
          personKey: r.memberId === me.id ? "me" : "other", displayName: r.displayName, isMe: r.memberId === me.id, raw: mtlrRaw(r),
        }))),
      })),
    },
  });
});

// ---- GET /mtlr ----
reportListRoutes.get("/mtlr", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json(FORBIDDEN, 403);

  await autoLinkUnmatchedRows(db).catch(() => 0);
  const reports = (await db.select().from(schema.mtlrReports).all()).sort((a, b) => a.ym.localeCompare(b.ym));
  const yms = reports.map((r) => r.ym);
  const requested = c.req.query("ym");
  const rep = reports.find((r) => r.ym === requested) ?? reports[reports.length - 1];
  if (!rep) return c.json({ data: { yms, report: null } });

  const rows = (await db.select().from(schema.mtlrRows).where(eq(schema.mtlrRows.reportId, rep.id)).all()).sort((a, b) => a.sortIndex - b.sortIndex);
  return c.json({
    data: {
      yms,
      report: {
        ym: rep.ym, periodFrom: rep.periodFrom, periodTo: rep.periodTo, createdOn: rep.createdOn, standard: rep.standard,
        rows: rows.map((r, i) => ({
          personKey: r.memberId === me.id ? "me" : `p${i + 1}`,
          displayName: r.displayName,
          isMe: r.memberId === me.id,
          raw: mtlrRaw(r),
        })),
      },
    },
  });
});

// ---- GET /training/all ----
// 「推移」用。ほかの人の名前・メンバーIDは付けない（受講率・件数の集計に使う、受講の記録だけ）。本人の行だけ名前を付け、"me" で識別する。
reportListRoutes.get("/training/all", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json(FORBIDDEN, 403);

  await autoLinkTrainingRows(db).catch(() => 0);
  const [reports, rows, settings] = await Promise.all([
    db.select().from(schema.trainingReports).all(),
    db.select().from(schema.trainingRows).all(),
    db.select().from(schema.trainingSettings).all(),
  ]);
  const byReport = new Map<string, (typeof rows)>();
  for (const r of rows) byReport.set(r.reportId, [...(byReport.get(r.reportId) ?? []), r]);
  const urls: Record<string, string> = {};
  for (const s of settings) if (s.url) urls[s.trainingKey] = s.url;
  return c.json({
    data: {
      urls,
      reports: reports.sort((a, b) => a.ym.localeCompare(b.ym)).map((rep) => ({
        ym: rep.ym, periodFrom: rep.periodFrom, periodTo: rep.periodTo,
        rows: anonymizeOthers(rep.ym, (byReport.get(rep.id) ?? []).map((r) => {
          const isMe = r.memberId === me.id;
          return { personKey: isMe ? "me" : "other", displayName: isMe ? r.displayName : "", isMe, cells: parseCells(r.cells) };
        })),
      })),
    },
  });
});

// ---- GET /training ----
reportListRoutes.get("/training", async (c) => {
  const db = createDb(c.env.DB);
  const me = await findMe(db, c.get("userId"), c.get("userType"));
  if (!me) return c.json(FORBIDDEN, 403);

  await autoLinkTrainingRows(db).catch(() => 0);
  const reports = (await db.select().from(schema.trainingReports).all()).sort((a, b) => a.ym.localeCompare(b.ym));
  const yms = reports.map((r) => r.ym);
  const requested = c.req.query("ym");
  const rep = reports.find((r) => r.ym === requested) ?? reports[reports.length - 1];
  if (!rep) return c.json({ data: { yms, report: null, urls: {} } });

  const repIdx = reports.findIndex((r) => r.id === rep.id);
  const earlierIds = reports.slice(0, repIdx).map((r) => r.id);
  const [rows, earlierRows, members, settings] = await Promise.all([
    db.select().from(schema.trainingRows).where(eq(schema.trainingRows.reportId, rep.id)).all(),
    earlierIds.length > 0 ? db.select().from(schema.trainingRows).where(inArray(schema.trainingRows.reportId, earlierIds)).all() : Promise.resolve([]),
    db.select({ id: schema.members.id, joinedDate: schema.members.businessCommunityJoinedDate }).from(schema.members)
      .where(inArray(schema.members.status, ["active", "on_leave"])).all(),
    db.select().from(schema.trainingSettings).all(),
  ]);
  const joinedById = new Map(members.map((m) => [m.id, m.joinedDate]));
  // 「期限切れ？」の判定に使う、同じ人の、前の月までの記録（サーバーの中だけで使い、返さない）
  const earlierByPerson = new Map<string, Map<TrainingKey, string[]>>();
  const orderOf = new Map(reports.map((r, i) => [r.id, i]));
  for (const r of [...earlierRows].sort((a, b) => (orderOf.get(a.reportId) ?? 0) - (orderOf.get(b.reportId) ?? 0))) {
    const cells = parseCells(r.cells);
    const per = earlierByPerson.get(r.personKey) ?? new Map<TrainingKey, string[]>();
    for (const k of TRAINING_KEYS) per.set(k, [...(per.get(k) ?? []), cells[k]]);
    earlierByPerson.set(r.personKey, per);
  }

  const urls: Record<string, string> = {};
  for (const s of settings) if (s.url) urls[s.trainingKey] = s.url;

  return c.json({
    data: {
      yms,
      urls,
      report: {
        ym: rep.ym, periodFrom: rep.periodFrom, periodTo: rep.periodTo,
        rows: rows.sort((a, b) => a.sortIndex - b.sortIndex).map((r, i) => {
          const cells = parseCells(r.cells);
          const months = tenureMonths(r.memberId ? joinedById.get(r.memberId) ?? null : null, rep.periodTo);
          const statuses = {} as Record<TrainingKey, CellStatus>;
          for (const k of TRAINING_KEYS) statuses[k] = cellStatus(cells[k], months, earlierByPerson.get(r.personKey)?.get(k) ?? []);
          return { personKey: r.memberId === me.id ? "me" : `p${i + 1}`, displayName: r.displayName, isMe: r.memberId === me.id, cells, statuses };
        }),
      },
    },
  });
});

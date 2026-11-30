// =============================================================
// 管理者向け トレーニングレポート（BNIの年間の受講状況レポート）
// GET    /api/admin/training/all                 — 取り込み済みのレポート（月ごと）・メンバー一覧・設定
// POST   /api/admin/training/preview             — 取り込む前の確認（メンバーへの当てはめ・同じ月のレポートがすでにあるか）
// POST   /api/admin/training/import              — 取り込み（同じ月がすでにあるときは overwrite: true で置き換え）
// DELETE /api/admin/training/reports/:ym         — その月のレポートを削除
// PUT    /api/admin/training/links               — 名前とメンバーを手でひも付ける（メンバートラフィックライトレポートと共通。memberId: null は「メンバーではない」）
// DELETE /api/admin/training/links/:personKey    — 手でのひも付けを取り消す
// PUT    /api/admin/training/flags               — 「運営・リーダー志向」のチェック
// PUT    /api/admin/training/settings/:key       — 講座の説明ページのリンク
//
// 当面は管理者だけの機能。一般メンバー向けに開くときは、本人の行だけを返す専用のAPIを別に作ること
// （ここの /all は全員の受講状況を返すので、そのまま開放しない）。
// =============================================================
import { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { createDb, schema } from "../../db/index.ts";
import { newId } from "../../services/auth.ts";
import { resolvePeople } from "../../services/mtlr.ts";
import { autoLinkTrainingRows, validateTrainingRows } from "../../services/training.ts";
import { mtlrDisplayName, mtlrPersonKey, mtlrYmOf } from "@shared/mtlr";
import { TRAINING_KEYS, type TrainingCells } from "@shared/training";
import type { Env, Variables } from "../../types.ts";

export const adminTrainingRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

const err = (code: string, message: string) => ({ error: { code, message } });
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BATCH_SIZE = 25;

function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

function parseCells(json: string): TrainingCells {
  try {
    const v = JSON.parse(json) as Record<string, string>;
    const cells = {} as TrainingCells;
    for (const k of TRAINING_KEYS) cells[k] = typeof v[k] === "string" ? v[k] : "none";
    return cells;
  } catch {
    const cells = {} as TrainingCells;
    for (const k of TRAINING_KEYS) cells[k] = "none";
    return cells;
  }
}

// ---- GET /all ----
adminTrainingRoutes.get("/all", async (c) => {
  const db = createDb(c.env.DB);
  // 取り込み後に登録・承認されたメンバーがいれば、名前が同じ行を自動で結びつける
  await autoLinkTrainingRows(db).catch(() => 0);
  const [reports, rows, links, flags, settings, members] = await Promise.all([
    db.select().from(schema.trainingReports).all(),
    db.select().from(schema.trainingRows).all(),
    db.select({ personKey: schema.mtlrPersonLinks.personKey, memberId: schema.mtlrPersonLinks.memberId }).from(schema.mtlrPersonLinks).all(),
    db.select().from(schema.trainingPersonFlags).all(),
    db.select().from(schema.trainingSettings).all(),
    db.select({
      id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor,
      status: schema.members.status, joinedDate: schema.members.businessCommunityJoinedDate,
    }).from(schema.members).where(inArray(schema.members.status, ["active", "on_leave"])).all(),
  ]);
  const byReport = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byReport.get(r.reportId) ?? [];
    list.push(r);
    byReport.set(r.reportId, list);
  }
  const data = reports
    .sort((a, b) => a.ym.localeCompare(b.ym))
    .map((rep) => ({
      id: rep.id,
      ym: rep.ym,
      periodFrom: rep.periodFrom,
      periodTo: rep.periodTo,
      sourceFilename: rep.sourceFilename,
      importedAt: rep.importedAt,
      printed: rep.printedHeadcount > 0 ? { headcount: rep.printedHeadcount, total: rep.printedTotal, rate: rep.printedRate } : null,
      rows: (byReport.get(rep.id) ?? [])
        .sort((a, b) => a.sortIndex - b.sortIndex)
        .map((r) => ({
          personKey: r.personKey,
          displayName: r.displayName,
          rawName: r.rawName,
          memberId: r.memberId,
          printedCount: r.printedCount,
          cells: parseCells(r.cells),
        })),
    }));
  return c.json({
    data: {
      reports: data,
      members,
      links,
      flags: flags.map((f) => ({ personKey: f.personKey, leaderTrack: f.leaderTrack === 1 })),
      settings: settings.map((s) => ({ key: s.trainingKey, url: s.url })),
    },
  });
});

// ---- POST /preview ----
adminTrainingRoutes.post("/preview", async (c) => {
  const db = createDb(c.env.DB);
  const body = await c.req.json<{ rows?: unknown; periodTo?: unknown }>().catch(() => ({} as { rows?: unknown; periodTo?: unknown }));
  const checked = validateTrainingRows(body.rows);
  if ("error" in checked) return c.json(err("invalid_rows", checked.error), 400);
  const people = await resolvePeople(db, checked.rows.map((r) => r.rawName));
  let existing: { ym: string; rowCount: number; importedAt: number } | null = null;
  if (validDate(body.periodTo)) {
    const ym = mtlrYmOf(body.periodTo);
    const rep = await db.select().from(schema.trainingReports).where(eq(schema.trainingReports.ym, ym)).get();
    if (rep) {
      const old = await db.select({ id: schema.trainingRows.id }).from(schema.trainingRows).where(eq(schema.trainingRows.reportId, rep.id)).all();
      existing = { ym, rowCount: old.length, importedAt: rep.importedAt };
    }
  }
  return c.json({ data: { people, existing } });
});

// ---- POST /import ----
adminTrainingRoutes.post("/import", async (c) => {
  const db = createDb(c.env.DB);
  const body = await c.req.json<{
    periodFrom?: unknown; periodTo?: unknown; sourceFilename?: unknown; overwrite?: unknown; rows?: unknown;
    footer?: unknown;
  }>().catch(() => ({} as Record<string, unknown>));

  if (!validDate(body.periodFrom) || !validDate(body.periodTo)) {
    return c.json(err("invalid_period", "レポートの期間（From と To の日付）を入力してください。"), 400);
  }
  if (body.periodFrom > body.periodTo) return c.json(err("invalid_period", "期間の始まりが、終わりより後になっています。"), 400);
  const checked = validateTrainingRows(body.rows);
  if ("error" in checked) return c.json(err("invalid_rows", checked.error), 400);

  const ym = mtlrYmOf(body.periodTo);
  const existing = await db.select().from(schema.trainingReports).where(eq(schema.trainingReports.ym, ym)).get();
  if (existing && body.overwrite !== true) {
    return c.json(err("already_exists", `${ym.replace("-", "年")}月のレポートは、すでに取り込まれています。置き換える場合は、確認のうえもう一度お試しください。`), 409);
  }

  const people = await resolvePeople(db, checked.rows.map((r) => r.rawName));
  const now = Math.floor(Date.now() / 1000);
  const reportId = newId();
  const num = (v: unknown, max: number): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
  const footer = (body.footer && typeof body.footer === "object" ? body.footer : {}) as { headcount?: unknown; total?: unknown; rate?: unknown };

  if (existing) {
    await db.batch([
      db.delete(schema.trainingRows).where(eq(schema.trainingRows.reportId, existing.id)),
      db.delete(schema.trainingReports).where(eq(schema.trainingReports.id, existing.id)),
    ]);
  }
  await db.insert(schema.trainingReports).values({
    id: reportId,
    ym,
    periodFrom: body.periodFrom,
    periodTo: body.periodTo,
    sourceFilename: typeof body.sourceFilename === "string" ? body.sourceFilename.slice(0, 200) : "",
    printedHeadcount: Math.round(num(footer.headcount, 1000)),
    printedTotal: Math.round(num(footer.total, 100000)),
    printedRate: num(footer.rate, 100),
    importedBy: c.get("userId") ?? "",
    importedAt: now,
  });

  const inserts = checked.rows.map((r, i) =>
    db.insert(schema.trainingRows).values({
      id: newId(),
      reportId,
      sortIndex: i,
      personKey: mtlrPersonKey(r.rawName),
      displayName: mtlrDisplayName(r.rawName),
      rawName: r.rawName,
      memberId: people[i].memberId,
      printedCount: r.printedCount,
      cells: JSON.stringify(r.cells),
    }),
  );
  for (let i = 0; i < inserts.length; i += BATCH_SIZE) {
    const chunk = inserts.slice(i, i + BATCH_SIZE);
    await db.batch(chunk as [typeof chunk[number], ...typeof chunk]);
  }

  return c.json({
    data: {
      ym,
      rowCount: inserts.length,
      replaced: Boolean(existing),
      unmatched: people.filter((p) => p.via === "none").map((p) => p.displayName),
    },
  });
});

// ---- DELETE /reports/:ym ----
adminTrainingRoutes.delete("/reports/:ym", async (c) => {
  const db = createDb(c.env.DB);
  const ym = c.req.param("ym");
  const rep = await db.select().from(schema.trainingReports).where(eq(schema.trainingReports.ym, ym)).get();
  if (!rep) return c.json(err("not_found", "そのレポートは見つかりません。"), 404);
  await db.batch([
    db.delete(schema.trainingRows).where(eq(schema.trainingRows.reportId, rep.id)),
    db.delete(schema.trainingReports).where(eq(schema.trainingReports.id, rep.id)),
  ]);
  return c.json({ data: { ok: true } });
});

// ---- PUT /links（メンバートラフィックライトレポートと共通のひも付け。両方のレポートの行に反映する） ----
adminTrainingRoutes.put("/links", async (c) => {
  const db = createDb(c.env.DB);
  const body = await c.req.json<{ personKey?: unknown; memberId?: unknown }>().catch(() => ({} as { personKey?: unknown; memberId?: unknown }));
  const personKey = typeof body.personKey === "string" ? body.personKey : "";
  if (!personKey) return c.json(err("invalid_request", "対象の名前が指定されていません。"), 400);
  let memberId: string | null = null;
  if (body.memberId !== null && body.memberId !== undefined) {
    if (typeof body.memberId !== "string") return c.json(err("invalid_request", "メンバーの指定が正しくありません。"), 400);
    const m = await db.select({ id: schema.members.id }).from(schema.members).where(eq(schema.members.id, body.memberId)).get();
    if (!m) return c.json(err("member_not_found", "そのメンバーは見つかりません。"), 404);
    memberId = m.id;
  }
  const now = Math.floor(Date.now() / 1000);
  await db.batch([
    db.insert(schema.mtlrPersonLinks).values({ personKey, memberId, updatedAt: now })
      .onConflictDoUpdate({ target: schema.mtlrPersonLinks.personKey, set: { memberId, updatedAt: now } }),
    db.update(schema.mtlrRows).set({ memberId }).where(eq(schema.mtlrRows.personKey, personKey)),
    db.update(schema.trainingRows).set({ memberId }).where(eq(schema.trainingRows.personKey, personKey)),
  ]);
  return c.json({ data: { ok: true } });
});

// ---- DELETE /links/:personKey ----
adminTrainingRoutes.delete("/links/:personKey", async (c) => {
  const db = createDb(c.env.DB);
  const personKey = c.req.param("personKey");
  await db.delete(schema.mtlrPersonLinks).where(eq(schema.mtlrPersonLinks.personKey, personKey));
  // 自動の当てはめをやり直す
  const rows = await db.select({ rawName: schema.trainingRows.rawName }).from(schema.trainingRows)
    .where(eq(schema.trainingRows.personKey, personKey)).all();
  const mtlr = rows.length > 0 ? [] : await db.select({ rawName: schema.mtlrRows.rawName }).from(schema.mtlrRows)
    .where(eq(schema.mtlrRows.personKey, personKey)).all();
  const sample = rows[0] ?? mtlr[0];
  if (sample) {
    const [match] = await resolvePeople(db, [sample.rawName]);
    await db.batch([
      db.update(schema.trainingRows).set({ memberId: match.memberId }).where(eq(schema.trainingRows.personKey, personKey)),
      db.update(schema.mtlrRows).set({ memberId: match.memberId }).where(eq(schema.mtlrRows.personKey, personKey)),
    ]);
  }
  return c.json({ data: { ok: true } });
});

// ---- PUT /flags ----
adminTrainingRoutes.put("/flags", async (c) => {
  const db = createDb(c.env.DB);
  const body = await c.req.json<{ personKey?: unknown; leaderTrack?: unknown }>().catch(() => ({} as { personKey?: unknown; leaderTrack?: unknown }));
  const personKey = typeof body.personKey === "string" ? body.personKey : "";
  if (!personKey || typeof body.leaderTrack !== "boolean") return c.json(err("invalid_request", "対象の人とチェックの状態を指定してください。"), 400);
  const now = Math.floor(Date.now() / 1000);
  const leaderTrack = body.leaderTrack ? 1 : 0;
  await db.insert(schema.trainingPersonFlags).values({ personKey, leaderTrack, updatedAt: now })
    .onConflictDoUpdate({ target: schema.trainingPersonFlags.personKey, set: { leaderTrack, updatedAt: now } });
  return c.json({ data: { ok: true } });
});

// ---- PUT /settings/:key（講座の説明ページのリンク。空にすると、リンクなし） ----
adminTrainingRoutes.put("/settings/:key", async (c) => {
  const db = createDb(c.env.DB);
  const key = c.req.param("key");
  if (!(TRAINING_KEYS as string[]).includes(key)) return c.json(err("not_found", "その講座は見つかりません。"), 404);
  const body = await c.req.json<{ url?: unknown }>().catch(() => ({} as { url?: unknown }));
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (url !== "" && !/^https?:\/\/\S+$/i.test(url)) return c.json(err("invalid_url", "リンクは「https://」から始まるアドレスを入力してください。"), 400);
  if (url.length > 500) return c.json(err("invalid_url", "リンクが長すぎます。"), 400);
  const now = Math.floor(Date.now() / 1000);
  await db.insert(schema.trainingSettings).values({ trainingKey: key, url, updatedAt: now })
    .onConflictDoUpdate({ target: schema.trainingSettings.trainingKey, set: { url, updatedAt: now } });
  return c.json({ data: { ok: true } });
});

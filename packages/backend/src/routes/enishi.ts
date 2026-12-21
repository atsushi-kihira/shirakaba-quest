// =============================================================
// ご縁さがし ルート
// GET/POST/PATCH/DELETE /api/enishi/eggs   → 金の卵（狙いたい案件・紹介先）CRUD
// GET/POST/PATCH/DELETE /api/enishi/geese  → 金のガチョウ（運んでくれそうな立場）CRUD
// GET  /api/enishi/member/:memberId → 指定メンバーの金の卵・ガチョウ概要（閲覧のみ）
// GET  /api/enishi/contributors   → 金の卵・ガチョウを登録しているメンバー一覧（貢献のご縁の対象選択用）
// POST /api/enishi/search/for-me  → 私のご縁（自分の卵/ガチョウ × なかまの人脈）
// POST /api/enishi/search/giver   → 貢献のご縁（自分の人脈 × 指定したメンバーの卵/ガチョウ）。裏で実行し、jobId を返す
// GET  /api/enishi/contacts/specialties → 人脈検索の専門分野フィルタ候補（全メンバーの外部人脈から集計）
// POST /api/enishi/search/contacts → 人脈検索（紹介の道筋ではなく、条件に合う人物の横断検索）
// =============================================================
import { loadSpecialtyOverrides } from "../services/specialty-categories.ts";
import { Hono, type Context } from "hono";
import { and, eq, desc, gt, inArray, ne, or } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId } from "../services/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { suggestSplit } from "../services/split-suggest.ts";
import { generateCollabIdeas } from "../services/member-collab.ts";
import { runMemberSearch } from "../services/member-search.ts";
import { sweepPendingCompanySummaries } from "./collab.ts";
import { buildPartialJobView, createSearchJob, runSearchJobStep, jobLabel, STALE_JOB_SECONDS } from "../services/enishi-search-job.ts";
import { sweepPendingPrefectures } from "../services/prefecture.ts";
import {
  augmentResultWithCards, formatHistoryDate, countResults, buildForMeTitle, buildContactSearchTitle, saveSearchHistory,
  type HistoryCard, type HistoryResult,
} from "../services/enishi-history.ts";
import { deleteSharesFor } from "../services/content-share.ts";
import { CONTACT_SEARCH_SCOPES, type JobParams } from "../services/enishi-search.ts";
import { buildMemberCards } from "../services/enishi-search.ts";
import type { ContactSearchScope, EnishiResultCard, EnishiSearchResult, EnishiTarget, Hop } from "../services/enishi-search.ts";
import type { Env, Variables } from "../types.ts";

const MAX_EGGS = 15;
const MAX_GEESE = 15;
// 貢献のご縁で一度に指定できる貢献先メンバー数（登録者が増えてもAI消費量が際限なく増えないようにする上限）
const MAX_GIVER_TARGET_MEMBERS = 5;
/** 逆向き（外部人脈が、メンバーの誰に貢献できるか）で、いちどに選べる外部人脈の数 */
const MAX_GIVER_REVERSE_CONTACTS = 20;
// 検索履歴の一覧表示件数の上限
const HISTORY_LIST_LIMIT = 100;
// 「良いご縁だった」の過去実績をプロンプトに含める際、遡って調べる履歴件数・実際に含める件数の上限
const GOOD_MATCH_HISTORY_SCAN_LIMIT = 50;
const GOOD_MATCH_CONTEXT_LIMIT = 15;
// 「AIの判断ミス」として削除された過去の誤りをプロンプトに含める際、遡って調べる履歴件数・実際に含める件数の上限
const BAD_MATCH_HISTORY_SCAN_LIMIT = 50;
const BAD_MATCH_CONTEXT_LIMIT = 15;
// 検索で実際にAIへ依頼する件数の上限（常にこの上限まで検索し、履歴にはすべて保存する。
// 画面側の「表示件数」はこの結果を何件ずつページ分割して見せるかだけを制御する表示設定であり、
// 表示件数を変えるたびに再検索が走らないようにするため、検索自体は常にこの固定値で行う）。
const MAX_RESULTS = 30;

// 「削除済み（removed: true）」のカードを画面表示・PDF出力から取り除く（履歴データそのものからは
// 削除しない。AIの判断ミス学習のため、後から buildBadMatchContext が過去の履歴を読み返せるように残す）。
function stripRemovedCards(result: HistoryResult): HistoryResult {
  return { ...result, groups: result.groups.map((g) => ({ ...g, results: g.results.filter((r) => !r.removed) })) };
}

async function fetchTransactedContactIds(db: ReturnType<typeof createDb>, meId: string): Promise<Set<string>> {
  const rows = await db.select({ contactId: schema.enishiTransactedContacts.contactId })
    .from(schema.enishiTransactedContacts)
    .where(eq(schema.enishiTransactedContacts.memberId, meId))
    .all();
  return new Set(rows.map((r) => r.contactId));
}

async function fetchIntroducedKeys(db: ReturnType<typeof createDb>, meId: string): Promise<Set<string>> {
  const rows = await db.select({
    myContactId: schema.enishiIntroducedContacts.myContactId,
    candidateId: schema.enishiIntroducedContacts.candidateId,
  }).from(schema.enishiIntroducedContacts).where(eq(schema.enishiIntroducedContacts.memberId, meId)).all();
  return new Set(rows.map((r) => `${r.myContactId}|${r.candidateId}`));
}

/** メンバーのUSPからの検索の履歴タイトル（人脈検索の専門分野での検索と区別できるようにする） */
function buildMemberUspSearchTitle(usps: string[], freeText: string, createdAt: number, resultCount: number): string {
  const short = freeText.length > 20 ? `${freeText.slice(0, 20)}…` : freeText;
  const uspPart = usps.length > 0 ? `［${usps.slice(0, 2).join("・")}${usps.length > 2 ? `ほか${usps.length - 2}件` : ""}］` : "";
  return `${formatHistoryDate(createdAt)} 人脈検索（メンバーのUSP）${uspPart}：${short}（${resultCount}件ヒット）`;
}

/**
 * 会社の説明（AI生成）や所在地の調べ待ちが残っていれば、バックグラウンドで再開する。
 * 説明がまだない人脈は検索で見つけにくいため、検索を使う人がきっかけで、止まっていた処理を進める。
 */
function resumePendingContactSweeps(c: Context<{ Bindings: Env; Variables: Variables }>, db: ReturnType<typeof createDb>): void {
  const origin = new URL(c.req.url).origin;
  c.executionCtx.waitUntil((async () => {
    const pending = await db.select({ id: schema.externalContacts.id }).from(schema.externalContacts)
      .where(and(eq(schema.externalContacts.businessSummaryStatus, "pending"), ne(schema.externalContacts.visibility, "private")))
      .limit(1).get();
    if (pending) await sweepPendingCompanySummaries(db, c.env, origin, 0);
  })().catch((err) => console.error("[enishi] 会社の説明の生成の再開に失敗", err)));
  c.executionCtx.waitUntil((async () => {
    const pending = await db.select({ id: schema.externalContacts.id }).from(schema.externalContacts)
      .where(eq(schema.externalContacts.prefectureStatus, "pending")).limit(1).get();
    if (pending) await sweepPendingPrefectures(db, c.env, origin, 0);
  })().catch((err) => console.error("[enishi] 所在地の調べの再開に失敗", err)));
}


// 自分の過去の検索履歴から「良いご縁だった」とチェック済みのカードを集め、プロンプトに追記する
// 参考情報を組み立てる（本人の履歴のみを対象にするため、他のユーザーには影響しない）。
async function buildGoodMatchContext(
  db: ReturnType<typeof createDb>, meId: string, mode: "for-me" | "giver" | "contact-search"
): Promise<string | undefined> {
  const rows = await db.select({ resultJson: schema.enishiSearchHistory.resultJson })
    .from(schema.enishiSearchHistory)
    .where(and(eq(schema.enishiSearchHistory.memberId, meId), eq(schema.enishiSearchHistory.mode, mode)))
    .orderBy(desc(schema.enishiSearchHistory.createdAt))
    .limit(GOOD_MATCH_HISTORY_SCAN_LIMIT)
    .all();

  const goodCards: { counterpartName: string; matchedTargetLabel: string; dealDescription: string }[] = [];
  for (const row of rows) {
    if (goodCards.length >= GOOD_MATCH_CONTEXT_LIMIT) break;
    try {
      const parsed = JSON.parse(row.resultJson) as HistoryResult;
      for (const g of parsed.groups ?? []) {
        for (const r of g.results ?? []) {
          if (r.goodMatch && r.counterpart?.name && r.matchedTargetLabel && r.dealDescription) {
            goodCards.push({ counterpartName: r.counterpart.name, matchedTargetLabel: r.matchedTargetLabel, dealDescription: r.dealDescription });
          }
        }
      }
    } catch {
      // 壊れたJSON（想定外）は無視して次の履歴へ
    }
  }
  if (goodCards.length === 0) return undefined;
  const lines = goodCards.slice(0, GOOD_MATCH_CONTEXT_LIMIT)
    .map((c) => `- ${c.counterpartName}さん / ${c.matchedTargetLabel} / ${c.dealDescription}`);
  return `

# 参考：あなたが過去に「良いご縁だった」と評価した組み合わせ（同じ組み合わせが再度候補に挙がる場合は積極的に採用し、似た傾向のパターンも参考にしてください）
${lines.join("\n")}`;
}

// 自分の過去の検索履歴から「AIの判断ミスだった」として削除済みのカードを集め、プロンプトに追記する
// 反面教師の情報を組み立てる（本人の履歴のみを対象にするため、他のユーザーには影響しない）。
async function buildBadMatchContext(
  db: ReturnType<typeof createDb>, meId: string, mode: "for-me" | "giver" | "contact-search"
): Promise<string | undefined> {
  const rows = await db.select({ resultJson: schema.enishiSearchHistory.resultJson })
    .from(schema.enishiSearchHistory)
    .where(and(eq(schema.enishiSearchHistory.memberId, meId), eq(schema.enishiSearchHistory.mode, mode)))
    .orderBy(desc(schema.enishiSearchHistory.createdAt))
    .limit(BAD_MATCH_HISTORY_SCAN_LIMIT)
    .all();

  const badCards: { counterpartName: string; matchedTargetLabel: string; why: string; reason: string }[] = [];
  for (const row of rows) {
    if (badCards.length >= BAD_MATCH_CONTEXT_LIMIT) break;
    try {
      const parsed = JSON.parse(row.resultJson) as HistoryResult;
      for (const g of parsed.groups ?? []) {
        for (const r of g.results ?? []) {
          if (r.removedAsAiMistake && r.counterpart?.name && r.matchedTargetLabel) {
            badCards.push({ counterpartName: r.counterpart.name, matchedTargetLabel: r.matchedTargetLabel, why: r.why ?? "", reason: r.removedReason?.trim() || "（詳細未記入）" });
          }
        }
      }
    } catch {
      // 壊れたJSON（想定外）は無視して次の履歴へ
    }
  }
  if (badCards.length === 0) return undefined;
  const lines = badCards.slice(0, BAD_MATCH_CONTEXT_LIMIT)
    .map((c) => `- ${c.counterpartName}さん / ${c.matchedTargetLabel} / AIが挙げた根拠「${c.why}」→ 利用者が誤りと判断して削除。理由: ${c.reason}`);
  return `

# 参考：あなたが過去に「AIの判断ミス」として削除した組み合わせ（同じ理由で誤った判定を繰り返さないよう注意してください）
${lines.join("\n")}`;
}

// D1のバインド変数上限（100）に収まるよう、IN句に渡すIDを分割する
function chunkIds(ids: string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 90) chunks.push(ids.slice(i, i + 90));
  return chunks;
}

export const enishiRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
enishiRoutes.use("*", authMiddleware);

// ---- GET /api/enishi/eggs ----
enishiRoutes.get("/eggs", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select().from(schema.goldenEggs)
    .where(eq(schema.goldenEggs.memberId, meId))
    .orderBy(schema.goldenEggs.createdAt)
    .all();
  return c.json({ data: rows });
});

/** 登録する内容を1件ずつの配列にそろえる（空・重複は除く）。descriptions がなければ description を1件として扱う */
function normalizeDescriptions(descriptions: string[] | undefined, description: string | undefined): string[] {
  const list = Array.isArray(descriptions) && descriptions.some((d) => d?.trim()) ? descriptions : [description ?? ""];
  return [...new Set(list.map((d) => (typeof d === "string" ? d.trim() : "")).filter(Boolean))];
}

// ---- POST /api/enishi/split-suggestion ----
// 金の卵・金のガチョウの入力欄に複数の相手がまとめて書かれていそうなとき、1件ずつに分けた案を返す（登録はしない）。
// 保存の直前に画面から呼び、ユーザーが分割案を確認・修正してから登録する。
enishiRoutes.post("/split-suggestion", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const body = await c.req.json<{ kind?: string; description?: string }>().catch(() => ({} as { kind?: string; description?: string }));
  const text = (body.description ?? "").trim();
  if (!text) return c.json({ error: { code: "invalid_input", message: "内容を入力してください" } }, 400);
  if (text.length > 2000) return c.json({ data: { items: [text], source: "rules" } });
  const result = await suggestSplit(c.env, body.kind === "goose" ? "goose" : "egg", text);
  return c.json({ data: result });
});

// ---- POST /api/enishi/eggs ----
enishiRoutes.post("/eggs", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{ description: string; descriptions?: string[]; issue?: string; priceRange?: string; region?: string }>();
  if (!body.description?.trim() && !(body.descriptions ?? []).some((d) => d?.trim())) return c.json({ error: { code: "invalid_input", message: "「どんな企業か」を入力してください" } }, 400);

  const existing = await db.select({ id: schema.goldenEggs.id }).from(schema.goldenEggs)
    .where(eq(schema.goldenEggs.memberId, meId)).all();
  if (existing.length >= MAX_EGGS) {
    return c.json({ error: { code: "egg_limit_exceeded", message: `金の卵は最大${MAX_EGGS}件まで登録できます。すでに上限に達しています。` } }, 400);
  }

  // 画面で分割案を確認した場合は descriptions（1件ずつの内容）が届く。なければ、入力されたとおり1件で登録する
  const parts = normalizeDescriptions(body.descriptions, body.description);
  const accepted = parts.slice(0, Math.max(MAX_EGGS - existing.length, 0));
  const now = Math.floor(Date.now() / 1000);
  const ids: string[] = [];
  for (const description of accepted) {
    const id = newId();
    ids.push(id);
    await db.insert(schema.goldenEggs).values({
      id, memberId: meId,
      description,
      issue: body.issue?.trim() || null,
      priceRange: body.priceRange?.trim() || null,
      region: body.region?.trim() || null,
      createdAt: now, updatedAt: now,
    });
  }
  return c.json({ data: { id: ids[0], ids, count: ids.length, skippedCount: parts.length - accepted.length } }, 201);
});

// ---- PATCH /api/enishi/eggs/:id ----
enishiRoutes.patch("/eggs/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const id = c.req.param("id");

  const egg = await db.select().from(schema.goldenEggs).where(eq(schema.goldenEggs.id, id)).get();
  if (!egg || egg.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された金の卵が見つかりません" } }, 404);

  const body = await c.req.json<{ description?: string; issue?: string; priceRange?: string; region?: string }>();
  if (body.description !== undefined && !body.description.trim()) {
    return c.json({ error: { code: "invalid_input", message: "「どんな企業か」を入力してください" } }, 400);
  }

  await db.update(schema.goldenEggs).set({
    ...(body.description !== undefined ? { description: body.description.trim() } : {}),
    ...(body.issue !== undefined ? { issue: body.issue.trim() || null } : {}),
    ...(body.priceRange !== undefined ? { priceRange: body.priceRange.trim() || null } : {}),
    ...(body.region !== undefined ? { region: body.region.trim() || null } : {}),
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(schema.goldenEggs.id, id));
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/eggs/:id ----
enishiRoutes.delete("/eggs/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const id = c.req.param("id");

  const egg = await db.select().from(schema.goldenEggs).where(eq(schema.goldenEggs.id, id)).get();
  if (!egg || egg.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された金の卵が見つかりません" } }, 404);

  await db.delete(schema.goldenEggs).where(eq(schema.goldenEggs.id, id));
  return c.json({ ok: true });
});

// ---- GET /api/enishi/geese ----
enishiRoutes.get("/geese", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select().from(schema.goldenGeese)
    .where(eq(schema.goldenGeese.memberId, meId))
    .orderBy(schema.goldenGeese.createdAt)
    .all();
  return c.json({ data: rows });
});

// ---- POST /api/enishi/geese ----
enishiRoutes.post("/geese", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{ description: string; descriptions?: string[]; contactHypothesis?: string; priority?: string }>();
  if (!body.description?.trim() && !(body.descriptions ?? []).some((d) => d?.trim())) return c.json({ error: { code: "invalid_input", message: "「どんな立場の人か」を入力してください" } }, 400);

  const existing = await db.select({ id: schema.goldenGeese.id }).from(schema.goldenGeese)
    .where(eq(schema.goldenGeese.memberId, meId)).all();
  if (existing.length >= MAX_GEESE) {
    return c.json({ error: { code: "goose_limit_exceeded", message: `金のガチョウは最大${MAX_GEESE}件まで登録できます。すでに上限に達しています。` } }, 400);
  }

  const priority = ["高", "中", "低"].includes(body.priority ?? "") ? body.priority : null;
  // 画面で分割案を確認した場合は descriptions（1件ずつの内容）が届く。なければ、入力されたとおり1件で登録する
  const parts = normalizeDescriptions(body.descriptions, body.description);
  const accepted = parts.slice(0, Math.max(MAX_GEESE - existing.length, 0));
  const now = Math.floor(Date.now() / 1000);
  const ids: string[] = [];
  for (const description of accepted) {
    const id = newId();
    ids.push(id);
    await db.insert(schema.goldenGeese).values({
      id, memberId: meId,
      description,
      contactHypothesis: body.contactHypothesis?.trim() || null,
      priority,
      createdAt: now, updatedAt: now,
    });
  }
  return c.json({ data: { id: ids[0], ids, count: ids.length, skippedCount: parts.length - accepted.length } }, 201);
});

// ---- PATCH /api/enishi/geese/:id ----
enishiRoutes.patch("/geese/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const id = c.req.param("id");

  const goose = await db.select().from(schema.goldenGeese).where(eq(schema.goldenGeese.id, id)).get();
  if (!goose || goose.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された金のガチョウが見つかりません" } }, 404);

  const body = await c.req.json<{ description?: string; contactHypothesis?: string; priority?: string }>();
  if (body.description !== undefined && !body.description.trim()) {
    return c.json({ error: { code: "invalid_input", message: "「どんな立場の人か」を入力してください" } }, 400);
  }
  const priority = body.priority !== undefined
    ? (["高", "中", "低"].includes(body.priority) ? body.priority : null)
    : undefined;

  await db.update(schema.goldenGeese).set({
    ...(body.description !== undefined ? { description: body.description.trim() } : {}),
    ...(body.contactHypothesis !== undefined ? { contactHypothesis: body.contactHypothesis.trim() || null } : {}),
    ...(priority !== undefined ? { priority } : {}),
    updatedAt: Math.floor(Date.now() / 1000),
  }).where(eq(schema.goldenGeese.id, id));
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/geese/:id ----
enishiRoutes.delete("/geese/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const id = c.req.param("id");

  const goose = await db.select().from(schema.goldenGeese).where(eq(schema.goldenGeese.id, id)).get();
  if (!goose || goose.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された金のガチョウが見つかりません" } }, 404);

  await db.delete(schema.goldenGeese).where(eq(schema.goldenGeese.id, id));
  return c.json({ ok: true });
});

// ---- GET /api/enishi/member/:memberId ---- 指定メンバーの金の卵・ガチョウ概要
enishiRoutes.get("/member/:memberId", async (c) => {
  const db = createDb(c.env.DB);
  const targetId = c.req.param("memberId");

  const eggs = await db.select().from(schema.goldenEggs)
    .where(eq(schema.goldenEggs.memberId, targetId))
    .orderBy(schema.goldenEggs.createdAt)
    .all();
  const geese = await db.select().from(schema.goldenGeese)
    .where(eq(schema.goldenGeese.memberId, targetId))
    .orderBy(schema.goldenGeese.createdAt)
    .all();

  return c.json({ data: { eggs, geese } });
});

// ---- GET /api/enishi/contributors ---- 金の卵・ガチョウを登録しているメンバー一覧（自分以外・貢献のご縁の対象選択用）
enishiRoutes.get("/contributors", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const [eggRows, gooseRows] = await Promise.all([
    db.select({ memberId: schema.goldenEggs.memberId }).from(schema.goldenEggs).where(ne(schema.goldenEggs.memberId, meId)).all(),
    db.select({ memberId: schema.goldenGeese.memberId }).from(schema.goldenGeese).where(ne(schema.goldenGeese.memberId, meId)).all(),
  ]);
  const eggCountMap = new Map<string, number>();
  for (const r of eggRows) eggCountMap.set(r.memberId, (eggCountMap.get(r.memberId) ?? 0) + 1);
  const gooseCountMap = new Map<string, number>();
  for (const r of gooseRows) gooseCountMap.set(r.memberId, (gooseCountMap.get(r.memberId) ?? 0) + 1);

  const memberIds = [...new Set([...eggCountMap.keys(), ...gooseCountMap.keys()])];
  if (memberIds.length === 0) return c.json({ data: [] });

  const members = await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor })
    .from(schema.members).where(inArray(schema.members.id, memberIds)).all();
  const memberMap = new Map(members.map((m) => [m.id, m]));

  const data = memberIds
    .map((id) => {
      const m = memberMap.get(id);
      if (!m) return null;
      return { id: m.id, name: m.name, emoji: m.emoji, bgColor: m.bgColor, eggCount: eggCountMap.get(id) ?? 0, gooseCount: gooseCountMap.get(id) ?? 0 };
    })
    .filter((m): m is { id: string; name: string; emoji: string; bgColor: string; eggCount: number; gooseCount: number } => !!m)
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));

  return c.json({ data });
});

// 同時に裏で動かせる検索の数（1人あたり）。AIの使いすぎを防ぐ
const MAX_RUNNING_JOBS_PER_MEMBER = 3;

/** 検索を裏で始める。すぐに jobId を返し、結果は履歴に保存され、終わったら通知する */
async function startSearchJob(
  c: Context<{ Bindings: Env; Variables: Variables }>, db: ReturnType<typeof createDb>, meId: string, params: JobParams,
): Promise<Response> {
  const running = await db.select({ id: schema.enishiSearchJobs.id }).from(schema.enishiSearchJobs)
    .where(and(eq(schema.enishiSearchJobs.memberId, meId), eq(schema.enishiSearchJobs.status, "running"),
      gt(schema.enishiSearchJobs.createdAt, Math.floor(Date.now() / 1000) - 60 * 60))).all();
  if (running.length >= MAX_RUNNING_JOBS_PER_MEMBER) {
    return c.json({ error: { code: "too_many_searches", message: `いま${running.length}件の検索を実行中です。どれかが終わってから、もう一度お試しください。` } }, 429);
  }
  const jobId = await createSearchJob(db, meId, params);
  c.executionCtx.waitUntil(runSearchJobStep(db, c.env, jobId, new URL(c.req.url).origin, 0));
  return c.json({ data: { jobId } }, 202);
}

// ---- GET /api/enishi/search-jobs/active ---- 実行中の検索と、最近終わった検索（画面の「検索中」表示用）
// 実行中のまま進みが止まっている検索は、ここで再開する（裏の処理が途切れても、画面を開けば進む）
const RECENT_JOB_SECONDS = 30 * 60;
enishiRoutes.get("/search-jobs/active", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ data: [] });
  const now = Math.floor(Date.now() / 1000);
  const rows = await db.select().from(schema.enishiSearchJobs)
    .where(and(eq(schema.enishiSearchJobs.memberId, meId), or(
      eq(schema.enishiSearchJobs.status, "running"),
      gt(schema.enishiSearchJobs.updatedAt, now - RECENT_JOB_SECONDS),
    )))
    .orderBy(desc(schema.enishiSearchJobs.createdAt)).limit(10).all();
  const origin = new URL(c.req.url).origin;
  for (const j of rows) {
    if (j.status === "running" && j.updatedAt < now - STALE_JOB_SECONDS) {
      c.executionCtx.waitUntil(runSearchJobStep(db, c.env, j.id, origin, 0));
    }
  }
  // 資料メモの「紹介できそうな人」のためのさがし方は、ここには出さない（資料メモの表に出る）
  const visible = rows.filter((j) => !j.paramsJson.includes('"sheetTarget"'));
  return c.json({
    data: visible.map((j) => ({
      id: j.id, mode: j.mode, label: jobLabel(JSON.parse(j.paramsJson) as JobParams),
      status: j.status, stage: j.stage, totalBatches: j.totalBatches, doneBatches: j.doneBatches + j.failedBatches,
      historyId: j.historyId, resultCount: j.resultCount, errorMessage: j.errorMessage, createdAt: j.createdAt,
    })),
  });
});

// ---- GET /api/enishi/search-jobs/:id/partial ---- 実行中の検索の「途中の結果」（照合が終わった束の分だけ。終わっていれば、履歴のIDを返す）
enishiRoutes.get("/search-jobs/:id/partial", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const job = await db.select().from(schema.enishiSearchJobs)
    .where(and(eq(schema.enishiSearchJobs.id, c.req.param("id")), eq(schema.enishiSearchJobs.memberId, meId))).get();
  if (!job) return c.json({ error: { code: "not_found", message: "指定された検索が見つかりません" } }, 404);
  const now = Math.floor(Date.now() / 1000);
  // この画面を見ているあいだに、止まっていたら再開する（アクティブな検索の一覧と同じ）
  if (job.status === "running" && job.updatedAt < now - STALE_JOB_SECONDS) {
    c.executionCtx.waitUntil(runSearchJobStep(db, c.env, job.id, new URL(c.req.url).origin, 0));
  }
  return c.json({ data: await buildPartialJobView(db, job) });
});

// ---- POST /api/enishi/search/for-me ---- 私のご縁：自分の卵/ガチョウ × なかまの人脈
enishiRoutes.post("/search/for-me", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{ targetIds: string[]; maxHop: "direct" | "2hop" | "3hop"; includeOwnContacts?: boolean }>();
  if (!Array.isArray(body.targetIds) || body.targetIds.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "さがす対象の金の卵・金のガチョウを1つ以上選んでください" } }, 400);
  }
  if (!["direct", "2hop", "3hop"].includes(body.maxHop)) {
    return c.json({ error: { code: "invalid_input", message: "到達方法の指定が正しくありません" } }, 400);
  }
  const count = MAX_RESULTS;
  const includeOwnContacts = body.includeOwnContacts ?? false; // いつもは、自分自身の人脈を検索対象に含めない

  const [myEggs, myGeese] = await Promise.all([
    db.select().from(schema.goldenEggs).where(eq(schema.goldenEggs.memberId, meId)).all(),
    db.select().from(schema.goldenGeese).where(eq(schema.goldenGeese.memberId, meId)).all(),
  ]);
  const targets = [
    ...myEggs.filter((e) => body.targetIds.includes(e.id)).map((e) => ({ kind: "egg" as const, id: e.id, description: e.description })),
    ...myGeese.filter((g) => body.targetIds.includes(g.id)).map((g) => ({ kind: "goose" as const, id: g.id, description: g.description })),
  ];
  if (targets.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "指定された金の卵・金のガチョウが見つかりません" } }, 400);
  }

  resumePendingContactSweeps(c, db);
  const goodMatchContext = await buildGoodMatchContext(db, meId, "for-me");
  return startSearchJob(c, db, meId, { mode: "for-me", targets, targetIds: body.targetIds, maxHop: body.maxHop, includeOwnContacts, count, goodMatchContext });
});

// ---- POST /api/enishi/search/giver ---- 貢献のご縁：自分の人脈 × なかまの卵/ガチョウ
enishiRoutes.post("/search/giver", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{
    targetMemberIds?: string[];
    contactIds?: string[]; // 逆向き：選んだ外部人脈が、メンバーの誰に貢献できるかをさがす（指定したときは、貢献先は全メンバー）
    specialties?: string[]; relationships?: string[]; freeText?: string;
    maxHop: "direct" | "2hop" | "3hop";
  }>();
  if (!["direct", "2hop", "3hop"].includes(body.maxHop)) {
    return c.json({ error: { code: "invalid_input", message: "到達方法の指定が正しくありません" } }, 400);
  }
  const contactIds = [...new Set((body.contactIds ?? []).filter((id) => typeof id === "string" && id))];
  const reverse = contactIds.length > 0;
  if (reverse && contactIds.length > MAX_GIVER_REVERSE_CONTACTS) {
    return c.json({ error: { code: "invalid_input", message: `外部人脈は最大${MAX_GIVER_REVERSE_CONTACTS}人まで選べます` } }, 400);
  }
  const targetMemberIds = reverse ? [] : [...new Set(body.targetMemberIds ?? [])].filter((id) => id !== meId);
  if (!reverse && targetMemberIds.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "貢献先のメンバーを1人以上選んでください" } }, 400);
  }
  if (targetMemberIds.length > MAX_GIVER_TARGET_MEMBERS) {
    return c.json({ error: { code: "invalid_input", message: `貢献先のメンバーは最大${MAX_GIVER_TARGET_MEMBERS}名まで選べます` } }, 400);
  }
  const count = MAX_RESULTS;

  const myContacts = await db.select().from(schema.externalContacts)
    .where(and(eq(schema.externalContacts.ownerMemberId, meId), ne(schema.externalContacts.visibility, "private")))
    .all();
  if (myContacts.length === 0) {
    return c.json({ error: { code: "no_contacts", message: "貢献のご縁をさがすには、まず外部人脈を登録してください" } }, 400);
  }

  // 逆向き：選んだ人脈が、自分の（非公開でない）人脈であることを確かめ、名前を控える
  const selectedContacts = reverse ? myContacts.filter((ct) => contactIds.includes(ct.id)) : [];
  if (reverse && selectedContacts.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "選んだ外部人脈が見つかりません。もう一度、選び直してください" } }, 400);
  }

  const targetMembers = targetMemberIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name }).from(schema.members).where(inArray(schema.members.id, targetMemberIds)).all()
    : [];
  const targetMemberNames = targetMemberIds
    .map((id) => targetMembers.find((m) => m.id === id)?.name)
    .filter((n): n is string => !!n);

  // 検索は裏で実行する。自分の人脈が多くても、一部を抜粋せず、小さな束に分けてすべてを照合する。
  // 始めたらすぐに戻り、進み具合は画面上部の「検索中」に出る。終わったら通知とメールが届く
  const [goodMatchContext, badMatchContext] = await Promise.all([
    buildGoodMatchContext(db, meId, "giver"),
    buildBadMatchContext(db, meId, "giver"),
  ]);
  return startSearchJob(c, db, meId, {
    mode: "giver", targetMemberIds, targetMemberNames,
    contactIds: selectedContacts.map((ct) => ct.id), contactNames: selectedContacts.map((ct) => ct.name),
    specialties: body.specialties ?? [], relationships: body.relationships ?? [], freeText: body.freeText?.trim() ?? "",
    maxHop: body.maxHop, count, goodMatchContext: [goodMatchContext, badMatchContext].filter(Boolean).join(""),
  });
});

// ---- GET /api/enishi/contacts/specialties ---- 人脈検索の専門分野フィルタ候補（検索対象になり得る全メンバーの外部人脈から集計）
enishiRoutes.get("/contacts/specialties", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select({ specialty: schema.externalContacts.specialty })
    .from(schema.externalContacts)
    .where(or(
      and(ne(schema.externalContacts.ownerMemberId, meId), ne(schema.externalContacts.visibility, "private")),
      eq(schema.externalContacts.ownerMemberId, meId)
    ))
    .all();
  const specialties = [...new Set(rows.map((r) => r.specialty?.trim()).filter((s): s is string => !!s))]
    .sort((a, b) => a.localeCompare(b, "ja"));
  // 管理者が手動で直したカテゴリー分け（ここに出す専門分野のぶんだけ返す）
  const allOverrides = await loadSpecialtyOverrides(db);
  const overrides: Record<string, string> = {};
  for (const s of specialties) if (allOverrides[s]) overrides[s] = allOverrides[s];
  return c.json({ data: specialties, overrides });
});

// ---- GET /api/enishi/contacts/owners ---- 人脈検索で「特定のメンバーの外部人脈」を選ぶための、人脈を公開しているメンバー一覧
enishiRoutes.get("/contacts/owners", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select({ ownerMemberId: schema.externalContacts.ownerMemberId })
    .from(schema.externalContacts)
    .where(and(ne(schema.externalContacts.ownerMemberId, meId), ne(schema.externalContacts.visibility, "private")))
    .all();
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.ownerMemberId, (counts.get(r.ownerMemberId) ?? 0) + 1);
  const ownerIds = [...counts.keys()];
  if (ownerIds.length === 0) return c.json({ data: [] });

  const members = (await Promise.all(chunkIds(ownerIds).map((chunk) =>
    db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, furigana: schema.members.furigana })
      .from(schema.members)
      .where(and(inArray(schema.members.id, chunk), eq(schema.members.status, "active")))
      .all()
  ))).flat();
  const data = members
    .map((m) => ({ id: m.id, name: m.name, emoji: m.emoji, contactCount: counts.get(m.id) ?? 0, furigana: m.furigana }))
    .sort((a, b) => (a.furigana || a.name).localeCompare(b.furigana || b.name, "ja"))
    .map(({ furigana: _f, ...rest }) => rest);
  return c.json({ data });
});

// ---- POST /api/enishi/search/contacts ---- 人脈検索：条件に合う人物を全メンバーの外部人脈から横断検索（紹介の道筋ではなく単純な検索）
enishiRoutes.post("/search/contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{
    specialties?: string[]; freeText?: string; scope?: string; memberIds?: string[];
    includeOwnContacts?: boolean; // 旧クライアント互換（scopeが無い場合のみ参照）
  }>();
  const freeText = body.freeText?.trim() ?? "";
  if (!freeText) {
    return c.json({ error: { code: "invalid_input", message: "検索条件を入力してください" } }, 400);
  }
  const specialties = [...new Set(body.specialties ?? [])];
  const scope: ContactSearchScope = body.scope === undefined
    ? ((body.includeOwnContacts ?? true) ? "mine_and_members" : "others_only")
    : (CONTACT_SEARCH_SCOPES as string[]).includes(body.scope) ? (body.scope as ContactSearchScope) : "mine_and_members";
  const memberIds = scope === "specific_members" ? [...new Set((body.memberIds ?? []).filter((id) => id && id !== meId))] : [];
  if (scope === "specific_members" && memberIds.length === 0) {
    return c.json({ error: { code: "invalid_input", message: "検索対象にするメンバーを選んでください" } }, 400);
  }
  const count = MAX_RESULTS;

  resumePendingContactSweeps(c, db);
  const [goodMatchContext, badMatchContext] = await Promise.all([
    buildGoodMatchContext(db, meId, "contact-search"),
    buildBadMatchContext(db, meId, "contact-search"),
  ]);
  return startSearchJob(c, db, meId, {
    mode: "contact-search", specialties, freeText, scope, memberIds, count,
    goodMatchContext: [goodMatchContext, badMatchContext].filter(Boolean).join(""),
  });
});

// ---- POST /api/enishi/search/members ---- 人脈検索（メンバーのUSPから絞り込む）：条件に近いメンバーをAIでさがす
// body: { freeText: string, usps?: string[] }  usps を指定した場合は、そのUSPを持つメンバーの中からさがす
enishiRoutes.post("/search/members", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);
  const body = await c.req.json<{ freeText?: string; usps?: string[] }>().catch(() => ({} as { freeText?: string; usps?: string[] }));
  const freeText = body.freeText?.trim() ?? "";
  if (!freeText) return c.json({ error: { code: "invalid_input", message: "さがしたい人の条件を入力してください" } }, 400);
  if (freeText.length > 1000) return c.json({ error: { code: "invalid_input", message: "条件は1000文字以内で入力してください" } }, 400);
  const usps = [...new Set((body.usps ?? []).filter((u) => typeof u === "string" && u.trim()))].slice(0, 50);
  const isDev = c.env.ENVIRONMENT === "development";
  const result = await runMemberSearch({ db, apiKey: c.env.ANTHROPIC_API_KEY, isDev, meId, usps, freeText });
  // 合致度の高い上位メンバー（最大10名）の力を合わせた協業イメージ。2名以上ヒットしたときだけ作る
  const collab = result.results.length >= 2
    ? await generateCollabIdeas({ db, apiKey: c.env.ANTHROPIC_API_KEY, isDev, freeText, rankedMemberIds: result.results.map((r) => r.memberId) })
    : null;

  // 検索履歴に残す（人脈検索の履歴の一覧から、結果と協業イメージを開き直せる）。履歴の保存に失敗しても、検索結果は返す
  let historyId: string | null = null;
  try {
    const cards = await buildMemberCards(db, result.results, freeText);
    const historyResult: EnishiSearchResult = {
      groups: [{ hop: "direct", label: "検索結果", results: cards }],
      truncated: false, aiCallFailed: result.aiCallFailed, memberCollab: collab,
    };
    const now = Math.floor(Date.now() / 1000);
    const saved = await saveSearchHistory(
      db, meId, "contact-search", buildMemberUspSearchTitle(usps, freeText, now, cards.length),
      { kind: "member-usp", usps, freeText }, historyResult, now
    );
    historyId = saved.historyId;
  } catch (e) {
    console.error("[enishi] メンバーのUSPからの検索の履歴保存に失敗", e);
  }
  return c.json({ data: { ...result, collab }, historyId });
});

// ---- GET /api/enishi/history ---- 検索履歴一覧（新しい順・自分の分のみ）
enishiRoutes.get("/history", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select({
    id: schema.enishiSearchHistory.id,
    mode: schema.enishiSearchHistory.mode,
    title: schema.enishiSearchHistory.title,
    resultJson: schema.enishiSearchHistory.resultJson,
    createdAt: schema.enishiSearchHistory.createdAt,
  }).from(schema.enishiSearchHistory)
    .where(eq(schema.enishiSearchHistory.memberId, meId))
    .orderBy(desc(schema.enishiSearchHistory.createdAt))
    .limit(HISTORY_LIST_LIMIT)
    .all();

  const data = rows.map((r) => {
    let hasGoodMatch = false;
    try {
      const parsed = JSON.parse(r.resultJson) as HistoryResult;
      hasGoodMatch = parsed.groups?.some((g) => g.results?.some((res) => res.goodMatch)) ?? false;
    } catch {
      // 壊れたJSON（想定外）は無視
    }
    return { id: r.id, mode: r.mode as "for-me" | "giver" | "contact-search", title: r.title, createdAt: r.createdAt, hasGoodMatch };
  });

  return c.json({ data });
});

// ---- GET /api/enishi/history/:id ---- 保存済みの検索結果をそのまま表示する（再検索しない）
enishiRoutes.get("/history/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const row = await db.select().from(schema.enishiSearchHistory).where(eq(schema.enishiSearchHistory.id, c.req.param("id"))).get();
  if (!row || row.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された検索履歴が見つかりません" } }, 404);

  let result: HistoryResult;
  try {
    result = JSON.parse(row.resultJson);
  } catch {
    return c.json({ error: { code: "internal_error", message: "検索結果の読み込みに失敗しました" } }, 500);
  }

  // 「このご縁で繋がりました」「紹介しました」は履歴保存時ではなく、表示のたびに最新の状態で計算し直す
  // （履歴保存後に別の検索・別の操作でチェックされた分も、この画面で正しく反映されるように）
  const [transactedIds, introducedKeys] = await Promise.all([
    fetchTransactedContactIds(db, meId),
    fetchIntroducedKeys(db, meId),
  ]);
  result = {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      results: g.results.map((r) => ({
        ...r,
        transacted: transactedIds.has(r.candidateId),
        introduced: r.myContactId ? introducedKeys.has(`${r.myContactId}|${r.candidateId}`) : false,
      })),
    })),
  };
  result = stripRemovedCards(result);

  return c.json({ data: { id: row.id, mode: row.mode, title: row.title, createdAt: row.createdAt, result } });
});

// ---- GET /api/enishi/transacted-contacts ---- 「このご縁で繋がりました」済みの人脈一覧（私のご縁タブ直下の「既に繋がった方」表示用）
enishiRoutes.get("/transacted-contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select().from(schema.enishiTransactedContacts)
    .where(eq(schema.enishiTransactedContacts.memberId, meId))
    .orderBy(desc(schema.enishiTransactedContacts.createdAt))
    .all();
  if (rows.length === 0) return c.json({ data: [] });

  const contacts = await db.select().from(schema.externalContacts)
    .where(inArray(schema.externalContacts.id, rows.map((r) => r.contactId))).all();
  const contactMap = new Map(contacts.map((ct) => [ct.id, ct]));

  // 誰の人脈（なかまの人脈か、自分自身の人脈か）かがわかるよう、登録者のメンバー情報も付加する
  const ownerIds = [...new Set(contacts.map((ct) => ct.ownerMemberId).filter((id) => id !== meId))];
  const owners = ownerIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor })
        .from(schema.members).where(inArray(schema.members.id, ownerIds)).all()
    : [];
  const ownerMap = new Map(owners.map((m) => [m.id, m]));

  const data = rows.map((r) => {
    const contact = contactMap.get(r.contactId);
    const isOwn = contact?.ownerMemberId === meId;
    const owner = contact && !isOwn ? ownerMap.get(contact.ownerMemberId) : null;
    return {
      contactId: r.contactId,
      name: contact?.name ?? "削除された人脈",
      company: contact?.company ?? null,
      specialty: contact?.specialty ?? null,
      markedAt: r.createdAt,
      ownerName: contact ? (isOwn ? "あなた自身" : (owner?.name ?? "不明なメンバー")) : null,
      ownerEmoji: contact ? (isOwn ? "👤" : (owner?.emoji ?? "❓")) : null,
      ownerBgColor: contact ? (isOwn ? "bg-stone-100" : (owner?.bgColor ?? "bg-stone-100")) : null,
    };
  });
  return c.json({ data });
});

// ---- POST /api/enishi/transacted-contacts ---- 「このご縁で繋がりました」を登録（本人のみ有効・私のご縁の検索から除外される）
enishiRoutes.post("/transacted-contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const { contactId } = await c.req.json<{ contactId?: string }>();
  if (!contactId) return c.json({ error: { code: "invalid_input", message: "対象の人脈を指定してください" } }, 400);

  const existing = await db.select({ id: schema.enishiTransactedContacts.id }).from(schema.enishiTransactedContacts)
    .where(and(eq(schema.enishiTransactedContacts.memberId, meId), eq(schema.enishiTransactedContacts.contactId, contactId)))
    .get();
  if (!existing) {
    await db.insert(schema.enishiTransactedContacts).values({
      id: newId(), memberId: meId, contactId, createdAt: Math.floor(Date.now() / 1000),
    });
  }
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/transacted-contacts/bulk ---- 選択した「既に繋がった方」をまとめて解除（:contactId より先に登録し、"bulk" が:contactIdに食われないようにする）
enishiRoutes.delete("/transacted-contacts/bulk", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const { contactIds } = await c.req.json<{ contactIds?: string[] }>();
  const ids = [...new Set(contactIds ?? [])];
  if (ids.length === 0) return c.json({ error: { code: "invalid_input", message: "対象を選択してください" } }, 400);

  await db.delete(schema.enishiTransactedContacts).where(and(
    eq(schema.enishiTransactedContacts.memberId, meId),
    inArray(schema.enishiTransactedContacts.contactId, ids)
  ));
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/transacted-contacts/:contactId ---- 「このご縁で繋がりました」の解除
enishiRoutes.delete("/transacted-contacts/:contactId", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  await db.delete(schema.enishiTransactedContacts).where(and(
    eq(schema.enishiTransactedContacts.memberId, meId),
    eq(schema.enishiTransactedContacts.contactId, c.req.param("contactId"))
  ));
  return c.json({ ok: true });
});

// ---- GET /api/enishi/hidden-contacts ---- 「今後の表示は不要です」済みの人脈一覧（私のご縁タブ直下の「今後表示しない方」表示用）
enishiRoutes.get("/hidden-contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select().from(schema.enishiHiddenContacts)
    .where(eq(schema.enishiHiddenContacts.memberId, meId))
    .orderBy(desc(schema.enishiHiddenContacts.createdAt))
    .all();
  if (rows.length === 0) return c.json({ data: [] });

  const contacts = await db.select().from(schema.externalContacts)
    .where(inArray(schema.externalContacts.id, rows.map((r) => r.contactId))).all();
  const contactMap = new Map(contacts.map((ct) => [ct.id, ct]));

  const data = rows.map((r) => {
    const contact = contactMap.get(r.contactId);
    return {
      contactId: r.contactId,
      name: contact?.name ?? "削除された人脈",
      company: contact?.company ?? null,
      specialty: contact?.specialty ?? null,
      markedAt: r.createdAt,
    };
  });
  return c.json({ data });
});

// ---- POST /api/enishi/hidden-contacts ---- 「今後の表示は不要です」を登録（本人のみ有効・私のご縁の検索から除外される）
enishiRoutes.post("/hidden-contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const { contactId } = await c.req.json<{ contactId?: string }>();
  if (!contactId) return c.json({ error: { code: "invalid_input", message: "対象の人脈を指定してください" } }, 400);

  const existing = await db.select({ id: schema.enishiHiddenContacts.id }).from(schema.enishiHiddenContacts)
    .where(and(eq(schema.enishiHiddenContacts.memberId, meId), eq(schema.enishiHiddenContacts.contactId, contactId)))
    .get();
  if (!existing) {
    await db.insert(schema.enishiHiddenContacts).values({
      id: newId(), memberId: meId, contactId, createdAt: Math.floor(Date.now() / 1000),
    });
  }
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/hidden-contacts/bulk ---- 選択した「今後表示しない方」をまとめて解除（:contactId より先に登録し、"bulk" が:contactIdに食われないようにする）
enishiRoutes.delete("/hidden-contacts/bulk", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const { contactIds } = await c.req.json<{ contactIds?: string[] }>();
  const ids = [...new Set(contactIds ?? [])];
  if (ids.length === 0) return c.json({ error: { code: "invalid_input", message: "対象を選択してください" } }, 400);

  await db.delete(schema.enishiHiddenContacts).where(and(
    eq(schema.enishiHiddenContacts.memberId, meId),
    inArray(schema.enishiHiddenContacts.contactId, ids)
  ));
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/hidden-contacts/:contactId ---- 「今後の表示は不要です」の解除
enishiRoutes.delete("/hidden-contacts/:contactId", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  await db.delete(schema.enishiHiddenContacts).where(and(
    eq(schema.enishiHiddenContacts.memberId, meId),
    eq(schema.enishiHiddenContacts.contactId, c.req.param("contactId"))
  ));
  return c.json({ ok: true });
});

// ---- GET /api/enishi/introduced-contacts ---- 「紹介しました」済みの組み合わせ一覧（貢献のご縁タブ直下の「既に紹介した方」表示用）
enishiRoutes.get("/introduced-contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const rows = await db.select().from(schema.enishiIntroducedContacts)
    .where(eq(schema.enishiIntroducedContacts.memberId, meId))
    .orderBy(desc(schema.enishiIntroducedContacts.createdAt))
    .all();
  if (rows.length === 0) return c.json({ data: [] });

  const myContactIds = [...new Set(rows.map((r) => r.myContactId))];
  const myContacts = await db.select().from(schema.externalContacts).where(inArray(schema.externalContacts.id, myContactIds)).all();
  const myContactMap = new Map(myContacts.map((ct) => [ct.id, ct]));

  const candidateIds = [...new Set(rows.map((r) => r.candidateId))];
  const [eggs, geese] = await Promise.all([
    db.select().from(schema.goldenEggs).where(inArray(schema.goldenEggs.id, candidateIds)).all(),
    db.select().from(schema.goldenGeese).where(inArray(schema.goldenGeese.id, candidateIds)).all(),
  ]);
  const eggMap = new Map(eggs.map((e) => [e.id, e]));
  const gooseMap = new Map(geese.map((g) => [g.id, g]));
  const targetMemberIds = [...new Set([...eggs.map((e) => e.memberId), ...geese.map((g) => g.memberId)])];
  const targetMembers = targetMemberIds.length > 0
    ? await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor })
        .from(schema.members).where(inArray(schema.members.id, targetMemberIds)).all()
    : [];
  const targetMemberMap = new Map(targetMembers.map((m) => [m.id, m]));

  const data = rows.map((r) => {
    const myContact = myContactMap.get(r.myContactId);
    const egg = eggMap.get(r.candidateId);
    const goose = egg ? undefined : gooseMap.get(r.candidateId);
    const targetMemberId = egg?.memberId ?? goose?.memberId ?? null;
    const targetMember = targetMemberId ? targetMemberMap.get(targetMemberId) : undefined;
    return {
      myContactId: r.myContactId,
      myContactName: myContact?.name ?? "削除された人脈",
      candidateId: r.candidateId,
      kind: egg ? "egg" as const : "goose" as const,
      targetMemberName: targetMember?.name ?? "不明なメンバー",
      targetMemberEmoji: targetMember?.emoji ?? "❓",
      markedAt: r.createdAt,
    };
  });
  return c.json({ data });
});

// ---- POST /api/enishi/introduced-contacts ---- 「紹介しました」を登録（本人のみ有効・同じ組み合わせが貢献のご縁の検索から除外される）
enishiRoutes.post("/introduced-contacts", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const { myContactId, candidateId } = await c.req.json<{ myContactId?: string; candidateId?: string }>();
  if (!myContactId || !candidateId) return c.json({ error: { code: "invalid_input", message: "対象を指定してください" } }, 400);

  const existing = await db.select({ id: schema.enishiIntroducedContacts.id }).from(schema.enishiIntroducedContacts)
    .where(and(
      eq(schema.enishiIntroducedContacts.memberId, meId),
      eq(schema.enishiIntroducedContacts.myContactId, myContactId),
      eq(schema.enishiIntroducedContacts.candidateId, candidateId)
    )).get();
  if (!existing) {
    await db.insert(schema.enishiIntroducedContacts).values({
      id: newId(), memberId: meId, myContactId, candidateId, createdAt: Math.floor(Date.now() / 1000),
    });
  }
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/introduced-contacts/bulk ---- 選択した「既に紹介した方」をまとめて解除
enishiRoutes.delete("/introduced-contacts/bulk", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const { items } = await c.req.json<{ items?: { myContactId: string; candidateId: string }[] }>();
  if (!items || items.length === 0) return c.json({ error: { code: "invalid_input", message: "対象を選択してください" } }, 400);

  // 複合キー（myContactId × candidateId）ごとに削除する（IN句1本では組み合わせを表現できないため）
  for (const item of items) {
    if (!item.myContactId || !item.candidateId) continue;
    await db.delete(schema.enishiIntroducedContacts).where(and(
      eq(schema.enishiIntroducedContacts.memberId, meId),
      eq(schema.enishiIntroducedContacts.myContactId, item.myContactId),
      eq(schema.enishiIntroducedContacts.candidateId, item.candidateId)
    ));
  }
  return c.json({ ok: true });
});

// ---- DELETE /api/enishi/introduced-contacts/:myContactId/:candidateId ---- 「紹介しました」の解除
enishiRoutes.delete("/introduced-contacts/:myContactId/:candidateId", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  await db.delete(schema.enishiIntroducedContacts).where(and(
    eq(schema.enishiIntroducedContacts.memberId, meId),
    eq(schema.enishiIntroducedContacts.myContactId, c.req.param("myContactId")),
    eq(schema.enishiIntroducedContacts.candidateId, c.req.param("candidateId"))
  ));
  return c.json({ ok: true });
});

// ---- GET /api/enishi/contacts/:id/card ---- 人脈の名刺情報（visibilityに応じてマスク。結果カードのホバー/タップ表示用）
enishiRoutes.get("/contacts/:id/card", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const contact = await db.select().from(schema.externalContacts).where(eq(schema.externalContacts.id, c.req.param("id"))).get();
  if (!contact) return c.json({ error: { code: "not_found", message: "指定された人脈が見つかりません" } }, 404);

  const isOwn = contact.ownerMemberId === meId;
  if (contact.visibility === "private" && !isOwn) {
    return c.json({ error: { code: "not_found", message: "指定された人脈が見つかりません" } }, 404);
  }
  // 本人（登録者）には公開範囲に関わらず常に詳細を見せる。他人には visibility === "full" の場合のみ
  const showDetail = isOwn || contact.visibility === "full";

  const relRows = await db.select().from(schema.externalContactRelationships)
    .where(eq(schema.externalContactRelationships.contactId, contact.id)).all();

  return c.json({ data: {
    id: contact.id,
    name: showDetail ? contact.name : null,
    company: showDetail ? contact.company : null,
    note: showDetail ? contact.note : null,
    specialty: contact.specialty,
    relationships: relRows.map((r) => r.relationship),
    businessSummary: contact.businessSummaryStatus === "done" ? contact.businessSummary : null,
    isOwn,
  } });
});

// ---- DELETE /api/enishi/history/bulk ---- 選択した検索履歴をまとめて削除（:id より先に登録し、"bulk" が:idに食われないようにする）
enishiRoutes.delete("/history/bulk", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const body = await c.req.json<{ ids: string[] }>();
  const ids = [...new Set(body.ids ?? [])];
  if (ids.length === 0) return c.json({ error: { code: "invalid_input", message: "対象を選択してください" } }, 400);

  // 自分の所有分だけに絞り込んでから削除する（他人の履歴IDが紛れ込んでいても無視される）
  const ownRows = await db.select({ id: schema.enishiSearchHistory.id }).from(schema.enishiSearchHistory)
    .where(and(eq(schema.enishiSearchHistory.memberId, meId), inArray(schema.enishiSearchHistory.id, ids)))
    .all();
  const ownIds = ownRows.map((r) => r.id);
  if (ownIds.length > 0) {
    await db.delete(schema.enishiSearchHistory).where(inArray(schema.enishiSearchHistory.id, ownIds));
    for (const id of ownIds) await deleteSharesFor(db, "enishi_result", id);
  }

  return c.json({ data: { deleted: ownIds.length } });
});

// ---- DELETE /api/enishi/history/:id ----
enishiRoutes.delete("/history/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const historyId = c.req.param("id");
  const row = await db.select({ memberId: schema.enishiSearchHistory.memberId }).from(schema.enishiSearchHistory)
    .where(eq(schema.enishiSearchHistory.id, historyId)).get();
  if (!row || row.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された検索履歴が見つかりません" } }, 404);

  await db.delete(schema.enishiSearchHistory).where(eq(schema.enishiSearchHistory.id, historyId));
  await deleteSharesFor(db, "enishi_result", historyId); // 共有していたときは、共有も終わる
  return c.json({ ok: true });
});

// ---- PATCH /api/enishi/history/:id/cards/remove-bulk ---- 明らかに間違っている候補をまとめて削除（理由は記入しない一括操作）
// ":cardId" より先に登録し、"remove-bulk" が :cardId に食われないようにする
enishiRoutes.patch("/history/:id/cards/remove-bulk", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const historyId = c.req.param("id");
  const row = await db.select().from(schema.enishiSearchHistory).where(eq(schema.enishiSearchHistory.id, historyId)).get();
  if (!row || row.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された検索履歴が見つかりません" } }, 404);

  const { cardIds } = await c.req.json<{ cardIds?: string[] }>();
  const ids = new Set(cardIds ?? []);
  if (ids.size === 0) return c.json({ error: { code: "invalid_input", message: "削除する候補を選択してください" } }, 400);

  let result: HistoryResult;
  try {
    result = JSON.parse(row.resultJson);
  } catch {
    return c.json({ error: { code: "internal_error", message: "検索結果の読み込みに失敗しました" } }, 500);
  }

  for (const g of result.groups) {
    for (const r of g.results) {
      if (ids.has(r.cardId)) { r.removed = true; r.removedReason = null; r.removedAsAiMistake = false; }
    }
  }

  await db.update(schema.enishiSearchHistory).set({ resultJson: JSON.stringify(result) }).where(eq(schema.enishiSearchHistory.id, historyId));
  return c.json({ ok: true });
});

// ---- PATCH /api/enishi/history/:id/cards/:cardId ---- 「良いご縁だった」フラグの切替（本人の履歴のみ操作可能）
enishiRoutes.patch("/history/:id/cards/:cardId", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const historyId = c.req.param("id");
  const cardId = c.req.param("cardId");
  const row = await db.select().from(schema.enishiSearchHistory).where(eq(schema.enishiSearchHistory.id, historyId)).get();
  if (!row || row.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された検索履歴が見つかりません" } }, 404);

  const body = await c.req.json<{ goodMatch: boolean }>();

  let result: HistoryResult;
  try {
    result = JSON.parse(row.resultJson);
  } catch {
    return c.json({ error: { code: "internal_error", message: "検索結果の読み込みに失敗しました" } }, 500);
  }

  let found = false;
  for (const g of result.groups) {
    for (const r of g.results) {
      if (r.cardId === cardId) { r.goodMatch = !!body.goodMatch; found = true; }
    }
  }
  if (!found) return c.json({ error: { code: "not_found", message: "指定された結果が見つかりません" } }, 404);

  await db.update(schema.enishiSearchHistory).set({ resultJson: JSON.stringify(result) }).where(eq(schema.enishiSearchHistory.id, historyId));
  return c.json({ data: result });
});

// ---- PATCH /api/enishi/history/:id/cards/:cardId/remove ---- 明らかに間違っている候補を1件削除（理由の記入可・任意でAIの判断ミスとして学習）
enishiRoutes.patch("/history/:id/cards/:cardId/remove", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json({ error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } }, 403);

  const historyId = c.req.param("id");
  const cardId = c.req.param("cardId");
  const row = await db.select().from(schema.enishiSearchHistory).where(eq(schema.enishiSearchHistory.id, historyId)).get();
  if (!row || row.memberId !== meId) return c.json({ error: { code: "not_found", message: "指定された検索履歴が見つかりません" } }, 404);

  const body = await c.req.json<{ reason?: string; aiMistake?: boolean }>();

  let result: HistoryResult;
  try {
    result = JSON.parse(row.resultJson);
  } catch {
    return c.json({ error: { code: "internal_error", message: "検索結果の読み込みに失敗しました" } }, 500);
  }

  let found = false;
  for (const g of result.groups) {
    for (const r of g.results) {
      if (r.cardId === cardId) {
        r.removed = true;
        r.removedReason = body.reason?.trim() || null;
        r.removedAsAiMistake = !!body.aiMistake;
        found = true;
      }
    }
  }
  if (!found) return c.json({ error: { code: "not_found", message: "指定された結果が見つかりません" } }, 404);

  await db.update(schema.enishiSearchHistory).set({ resultJson: JSON.stringify(result) }).where(eq(schema.enishiSearchHistory.id, historyId));
  return c.json({ ok: true });
});

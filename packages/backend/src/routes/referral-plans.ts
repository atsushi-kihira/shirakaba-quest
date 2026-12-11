// =============================================================
// 保存した「リファーラル予定」（外部人脈 → メンバーの組み合わせ）
//   GET    /api/referral-plans              — まだ紹介していない予定の一覧（期限が近い順）。?all=1 なら、紹介済みのものも含める
//   PUT    /api/referral-plans              — 組み合わせと期限を保存する（同じ組み合わせは上書き）。Googleタスクにも保存できる
//   PATCH  /api/referral-plans/:id          — ステータス（未着手/打診中/ご紹介/完了/辞退/保留）を変える。完了・辞退・保留は「紹介済み」として、ふだんの一覧から外れる
//   DELETE /api/referral-plans/:id          — 保存をやめる
// 登録した本人だけが見られる（ほかのメンバーには見えない）。
// =============================================================
import { Hono } from "hono";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { createDb, schema } from "../db/index.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { newId } from "../services/auth.ts";
import { resolveEffectiveMemberId } from "../services/resolve-member.ts";
import { createGoogleTask, deleteGoogleTask, getTasksAccess, GoogleTasksError, patchGoogleTask, type TasksAccessResult } from "../services/googleTasks.ts";
import type { ReferralPlan } from "@shared/types";
import { isReferralPlanStatus, isReferralPlanStatusEnded, type ReferralPlanStatus } from "@shared/referral-plan-status";
import type { Env, Variables } from "../types.ts";

export const referralPlanRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
referralPlanRoutes.use("*", authMiddleware);

const NO_MEMBER = { error: { code: "no_member", message: "メンバーとして登録されていないためご利用いただけません" } } as const;
const NOT_FOUND = { error: { code: "not_found", message: "見つかりません。画面を開き直して、もう一度お試しください" } } as const;

type Db = ReturnType<typeof createDb>;

async function toPlans(db: Db, rows: (typeof schema.referralPlans.$inferSelect)[]): Promise<ReferralPlan[]> {
  if (rows.length === 0) return [];
  const contacts = await db.select({ id: schema.externalContacts.id, name: schema.externalContacts.name, company: schema.externalContacts.company })
    .from(schema.externalContacts).where(inArray(schema.externalContacts.id, [...new Set(rows.map((r) => r.contactId))])).all();
  const members = await db.select({ id: schema.members.id, name: schema.members.name, emoji: schema.members.emoji, bgColor: schema.members.bgColor, status: schema.members.status })
    .from(schema.members).where(inArray(schema.members.id, [...new Set(rows.map((r) => r.memberId))])).all();
  const cMap = new Map(contacts.map((c) => [c.id, c]));
  const mMap = new Map(members.map((m) => [m.id, m]));
  const out: ReferralPlan[] = [];
  for (const r of rows) {
    const c = cMap.get(r.contactId);
    const m = mMap.get(r.memberId);
    if (!c || !m || m.status !== "active") continue; // 削除された人脈・在籍していないメンバーは出さない
    out.push({
      id: r.id, contactId: r.contactId, contactName: c.name, contactCompany: c.company ?? "",
      memberId: r.memberId, memberName: m.name, memberEmoji: m.emoji, memberBgColor: m.bgColor,
      reason: r.reason, dueAt: r.dueAt, status: isReferralPlanStatus(r.status) ? r.status : "not_started", completedAt: r.completedAt ?? null, googleTask: !!r.googleTaskId,
    });
  }
  return out;
}

referralPlanRoutes.get("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const includeCompleted = c.req.query("all") === "1";
  const rows = await db.select().from(schema.referralPlans)
    .where(includeCompleted
      ? eq(schema.referralPlans.ownerMemberId, meId)
      : and(eq(schema.referralPlans.ownerMemberId, meId), isNull(schema.referralPlans.completedAt)))
    .orderBy(asc(schema.referralPlans.dueAt)).all();
  return c.json({ data: await toPlans(db, rows) });
});

function tasksErrorResponse(code: Extract<TasksAccessResult, { ok: false }>["code"]) {
  if (code === "not_connected") {
    return { error: { code: "tasks_not_connected", message: "Googleカレンダーと連携されていないため、Googleタスクには保存できません。先に、Googleとの連携をしてください" } };
  }
  if (code === "no_tasks_scope") {
    return { error: { code: "tasks_not_authorized", message: "Googleタスクを使う許可が、まだありません。下の「Googleタスクの許可をする」を押してから、もう一度保存してください" } };
  }
  return { error: { code: "tasks_unavailable", message: "Googleタスクに、いまは保存できませんでした。少し待ってから、もう一度お試しください" } };
}

/** Googleから返ってきた失敗を、何をすればよいかが分かる言葉にする（理由の記号も添えて、原因を調べやすくする） */
function googleFailureResponse(e: unknown) {
  if (e instanceof GoogleTasksError) {
    const tag = `（${e.status}${e.reason ? ` ${e.reason}` : ""}）`;
    if (e.status === 403 && /SERVICE_DISABLED|accessNotConfigured|has not been used|is disabled/i.test(`${e.reason} ${e.message}`)) {
      return { error: { code: "tasks_api_disabled", message: `Google Cloud で「Google Tasks API」が有効になっていないようです。管理者の設定が終わってから、数分待って、もう一度お試しください${tag}` } };
    }
    if (e.status === 401 || e.status === 403) {
      return { error: { code: "tasks_not_authorized", message: `Googleタスクを使う許可が、うまく反映されていないようです。下の「Googleタスクの許可をする」から、もう一度許可してください${tag}` } };
    }
    return { error: { code: "tasks_unavailable", message: `Googleタスクに、いまは保存できませんでした。少し待ってから、もう一度お試しください${tag}` } };
  }
  return tasksErrorResponse("unavailable");
}

referralPlanRoutes.put("/", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ contactId?: string; memberId?: string; dueAt?: number; dueDate?: string; dueLabel?: string; saveToGoogleTask?: boolean; reason?: string }>().catch(() => null);
  const now = Math.floor(Date.now() / 1000);
  if (!body?.contactId || !body.memberId || !Number.isFinite(body.dueAt) || !body.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) {
    return c.json({ error: { code: "bad_request", message: "紹介する期限（日付）を入力してください" } }, 400);
  }
  const dueAt = Math.floor(body.dueAt as number);
  // 保存できる期限は、昨日〜10年先（打ち間違いで、大昔・遠い先にならないように）
  if (dueAt < now - 86400 || dueAt > now + 3650 * 86400) {
    return c.json({ error: { code: "bad_request", message: "期限の日付を確かめてください" } }, 400);
  }

  // 自分の外部人脈と、在籍しているほかのメンバーの組み合わせだけ保存できる
  const contact = await db.select({ id: schema.externalContacts.id, name: schema.externalContacts.name })
    .from(schema.externalContacts).where(and(eq(schema.externalContacts.id, body.contactId), eq(schema.externalContacts.ownerMemberId, meId))).get();
  const member = await db.select({ id: schema.members.id, name: schema.members.name, status: schema.members.status })
    .from(schema.members).where(eq(schema.members.id, body.memberId)).get();
  if (!contact || !member || member.status !== "active" || member.id === meId) return c.json(NOT_FOUND, 404);

  // 「紹介できそう」として挙がっている組み合わせの記録（外部人脈側・メンバー側のどちらから見た記録でもよい）
  const link = await db.select().from(schema.profileSheetLinks).where(and(
    eq(schema.profileSheetLinks.ownerMemberId, meId),
    or(
      and(eq(schema.profileSheetLinks.subjectType, "contact"), eq(schema.profileSheetLinks.subjectId, contact.id), eq(schema.profileSheetLinks.kind, "member"), eq(schema.profileSheetLinks.targetId, member.id)),
      and(eq(schema.profileSheetLinks.subjectType, "member"), eq(schema.profileSheetLinks.subjectId, member.id), eq(schema.profileSheetLinks.kind, "contact"), eq(schema.profileSheetLinks.targetId, contact.id)),
    ),
  )).get();
  // 検索結果などから直接保存することもあるので、「紹介できそう」の記録がなくても保存できる（理由は、記録があればそれを、なければ画面から渡されたものを使う）
  const reason = (link?.reason || body.reason || "").trim().slice(0, 500);

  const existing = await db.select().from(schema.referralPlans).where(and(
    eq(schema.referralPlans.ownerMemberId, meId), eq(schema.referralPlans.contactId, contact.id), eq(schema.referralPlans.memberId, member.id),
  )).get();

  const title = `【紹介】${contact.name}さんを、${member.name}さんへ`;
  const notes = [reason ? `紹介できそうな理由：${reason}` : "", body.dueLabel ? `紹介する期限：${body.dueLabel.slice(0, 40)}` : "", "（白樺クエストから保存しました）"].filter(Boolean).join("\n");

  let googleTaskId = existing?.googleTaskId ?? null;
  let googleAccountId = existing?.googleAccountId ?? null;
  if (body.saveToGoogleTask) {
    const access = await getTasksAccess(db, c.env, meId, googleTaskId ? googleAccountId : undefined);
    if (!access.ok) return c.json(tasksErrorResponse(access.code), access.code === "unavailable" ? 503 : 400);
    try {
      // すでに保存したタスクがあれば、期限などを更新する（消えていたら、作り直す）
      const updated = googleTaskId ? await patchGoogleTask(access.accessToken, googleTaskId, { title, notes, dueDate: body.dueDate, completed: false }) : false;
      if (!updated) googleTaskId = await createGoogleTask(access.accessToken, { title, notes, dueDate: body.dueDate });
      googleAccountId = access.accountId;
    } catch (e) {
      console.error("[referral-plans] google task save failed:", e);
      return c.json(googleFailureResponse(e), 503);
    }
  } else if (googleTaskId) {
    // 「Googleタスクに保存」のチェックを外して保存し直したときは、Googleタスク側のタスクも消す（失敗しても保存は進める）
    const access = await getTasksAccess(db, c.env, meId, googleAccountId);
    if (access.ok) await deleteGoogleTask(access.accessToken, googleTaskId).catch((e) => console.error("[referral-plans] google task delete failed:", e));
    googleTaskId = null;
    googleAccountId = null;
  }

  let id = existing?.id;
  if (existing) {
    // 保存し直したときは、また追いかける予定に戻す（終了していたものは「未着手」に。進行中のステータスは、そのまま）
    const keepStatus: ReferralPlanStatus = isReferralPlanStatus(existing.status) && !isReferralPlanStatusEnded(existing.status) ? existing.status : "not_started";
    await db.update(schema.referralPlans).set({ reason, dueAt, googleTaskId, googleAccountId, status: keepStatus, completedAt: null, updatedAt: now }).where(eq(schema.referralPlans.id, existing.id));
  } else {
    id = newId();
    await db.insert(schema.referralPlans).values({ id, ownerMemberId: meId, contactId: contact.id, memberId: member.id, reason, dueAt, googleTaskId, googleAccountId, status: "not_started", completedAt: null, createdAt: now, updatedAt: now });
  }
  const saved = await db.select().from(schema.referralPlans).where(eq(schema.referralPlans.id, id as string)).get();
  return c.json({ data: (await toPlans(db, saved ? [saved] : []))[0] ?? null });
});

referralPlanRoutes.patch("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const body = await c.req.json<{ status?: string; completed?: boolean }>().catch(() => null);
  // status を指定する。（古い画面からの completed: true/false も、完了／未着手として受け付ける）
  const status: ReferralPlanStatus | null = isReferralPlanStatus(body?.status) ? body.status
    : typeof body?.completed === "boolean" ? (body.completed ? "completed" : "not_started") : null;
  if (!status) return c.json({ error: { code: "bad_request", message: "ステータスを指定してください" } }, 400);
  const ended = isReferralPlanStatusEnded(status);
  const plan = await db.select().from(schema.referralPlans).where(and(eq(schema.referralPlans.id, c.req.param("id")), eq(schema.referralPlans.ownerMemberId, meId))).get();
  if (!plan) return c.json(NOT_FOUND, 404);
  const now = Math.floor(Date.now() / 1000);
  await db.update(schema.referralPlans).set({ status, completedAt: ended ? now : null, updatedAt: now }).where(eq(schema.referralPlans.id, plan.id));
  // Googleタスクにも保存してあるときは、終了（完了・辞退・保留）ならそちらも完了にし、追いかけ直すなら未完了に戻す（失敗しても、こちらの変更は進める）
  if (plan.googleTaskId) {
    const access = await getTasksAccess(db, c.env, meId, plan.googleAccountId);
    if (access.ok) await patchGoogleTask(access.accessToken, plan.googleTaskId, { completed: ended }).catch((e) => console.error("[referral-plans] google task complete failed:", e));
  }
  return c.json({ ok: true });
});

referralPlanRoutes.delete("/:id", async (c) => {
  const db = createDb(c.env.DB);
  const meId = await resolveEffectiveMemberId(db, c.get("userId"), c.get("userType"));
  if (!meId) return c.json(NO_MEMBER, 403);
  const plan = await db.select().from(schema.referralPlans).where(and(eq(schema.referralPlans.id, c.req.param("id")), eq(schema.referralPlans.ownerMemberId, meId))).get();
  if (!plan) return c.json(NOT_FOUND, 404);
  if (plan.googleTaskId) {
    const access = await getTasksAccess(db, c.env, meId, plan.googleAccountId);
    if (access.ok) await deleteGoogleTask(access.accessToken, plan.googleTaskId).catch((e) => console.error("[referral-plans] google task delete failed:", e));
  }
  await db.delete(schema.referralPlans).where(eq(schema.referralPlans.id, plan.id));
  return c.json({ ok: true });
});

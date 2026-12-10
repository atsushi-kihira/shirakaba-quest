// =============================================================
// Googleタスク（Google Tasks）との連携
// 「リファーラル予定」を、自分のGoogleタスクにも保存する・完了にする・消すために使う。
// 使うには、Googleカレンダー連携のときの許可に加えて、「Googleタスクを使う許可」が必要（連携し直すと追加される）。
// =============================================================
import { and, eq, desc } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { getValidGoogleAccessTokenForAccount } from "./conferenceService.ts";
import type { Env } from "../types.ts";

export const TASKS_SCOPE = "https://www.googleapis.com/auth/tasks";

/** Googleタスクとのやりとりで失敗したときのエラー（Googleが返した状態と理由を持つ） */
export class GoogleTasksError extends Error {
  constructor(public status: number, public reason: string, body: string) {
    super(`Google Tasks failed: ${status} ${reason} ${body.slice(0, 300)}`);
  }
}

/** Googleの返事から、失敗の理由（例：SERVICE_DISABLED・insufficientPermissions）を取り出す */
async function failure(res: Response): Promise<GoogleTasksError> {
  const body = await res.text();
  let reason = "";
  try {
    const j = JSON.parse(body) as { error?: { status?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] } };
    reason = j.error?.details?.find((d) => d.reason)?.reason ?? j.error?.errors?.[0]?.reason ?? j.error?.status ?? "";
  } catch { /* 理由が読み取れなくても、状態の番号は残る */ }
  return new GoogleTasksError(res.status, reason, body);
}

export type TasksAccessResult =
  | { ok: true; accountId: string; accessToken: string }
  | { ok: false; code: "not_connected" | "no_tasks_scope" | "unavailable" };

type TokenEnv = Pick<Env, "SCHEDULER_TOKEN_KEY" | "GOOGLE_OAUTH_CLIENT_ID" | "GOOGLE_OAUTH_CLIENT_SECRET">;

/** Googleタスクを使える（許可をもらっている）アカウントのアクセストークンを取る。accountId を指定すると、そのアカウントだけ */
export async function getTasksAccess(db: Db, env: TokenEnv, memberId: string, accountId?: string | null): Promise<TasksAccessResult> {
  const accounts = await db.select({ id: schema.googleCalendarAccounts.id, scopes: schema.googleCalendarAccounts.scopes })
    .from(schema.googleCalendarAccounts)
    .where(accountId
      ? and(eq(schema.googleCalendarAccounts.memberId, memberId), eq(schema.googleCalendarAccounts.id, accountId))
      : eq(schema.googleCalendarAccounts.memberId, memberId))
    .orderBy(desc(schema.googleCalendarAccounts.isDefault)).all();
  if (accounts.length === 0) return { ok: false, code: "not_connected" };
  const usable = accounts.filter((a) => a.scopes.split(/\s+/).includes(TASKS_SCOPE));
  if (usable.length === 0) return { ok: false, code: "no_tasks_scope" };
  const cred = await getValidGoogleAccessTokenForAccount(db, usable[0].id, memberId, env.SCHEDULER_TOKEN_KEY, env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET);
  if (cred.status === "not_connected") return { ok: false, code: "not_connected" };
  if (cred.status !== "ok") return { ok: false, code: "unavailable" };
  return { ok: true, accountId: usable[0].id, accessToken: cred.accessToken };
}

const BASE = "https://tasks.googleapis.com/tasks/v1/lists/@default/tasks";

/** 期限は「日付」だけが使われる（Googleタスクは、時刻を持てない）。dueDate は "YYYY-MM-DD" */
function dueField(dueDate: string): string {
  return `${dueDate}T00:00:00.000Z`;
}

export async function createGoogleTask(accessToken: string, args: { title: string; notes: string; dueDate: string }): Promise<string> {
  const res = await fetch(BASE, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ title: args.title, notes: args.notes, due: dueField(args.dueDate) }),
  });
  if (!res.ok) throw await failure(res);
  const json = (await res.json()) as { id?: string };
  if (!json.id) throw new Error("Google Tasks insert: no id");
  return json.id;
}

/** タスクを更新する。タスクが（Googleの側で）消されていたら false を返す */
export async function patchGoogleTask(
  accessToken: string,
  taskId: string,
  patch: { title?: string; notes?: string; dueDate?: string; completed?: boolean },
): Promise<boolean> {
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = patch.title;
  if (patch.notes !== undefined) body.notes = patch.notes;
  if (patch.dueDate !== undefined) body.due = dueField(patch.dueDate);
  if (patch.completed !== undefined) {
    body.status = patch.completed ? "completed" : "needsAction";
    if (!patch.completed) body.completed = null;
  }
  const res = await fetch(`${BASE}/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) throw await failure(res);
  return true;
}

export async function deleteGoogleTask(accessToken: string, taskId: string): Promise<void> {
  const res = await fetch(`${BASE}/${encodeURIComponent(taskId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw await failure(res);
}

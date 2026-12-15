// =============================================================
// アドバイス観点（MTLR・トレーニングレポートのアドバイスの元になる、運営が編集できる知見）
// 取得・追加・変更・削除・並べ替え。画面から送られた値は、ここで確認して整える。
// 「運営用のメモ」と「運営だけに見せる観点」は、本人向けのAPIには含めない。
// =============================================================
import { and, eq } from "drizzle-orm";
import type { createDb } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { newId } from "./auth.ts";
import {
  ADVICE_DOMAINS, VIEWPOINT_KINDS, VIEWPOINT_LIMITS, conditionsOf, isValidCondition,
  type AdviceDomain, type AdviceViewpoint, type AdviceViewpointInput, type ViewpointKind, type ViewpointTarget, type ViewpointVisibility,
} from "@shared/advice-viewpoints";

type Db = ReturnType<typeof createDb>;
type Row = typeof schema.adviceViewpoints.$inferSelect;

export function isAdviceDomain(v: unknown): v is AdviceDomain {
  return typeof v === "string" && (ADVICE_DOMAINS as string[]).includes(v);
}

function toViewpoint(r: Row): AdviceViewpoint {
  return {
    id: r.id,
    domain: r.domain as AdviceDomain,
    title: r.title,
    body: r.body,
    icon: r.icon,
    kind: r.kind as ViewpointKind,
    condition: r.conditionKey,
    threshold: r.threshold,
    target: r.target as ViewpointTarget,
    scoreMin: r.scoreMin,
    scoreMax: r.scoreMax,
    visibility: r.visibility as ViewpointVisibility,
    note: r.note,
    enabled: r.enabled === 1,
    sortOrder: r.sortOrder,
  };
}

/** 運営向け：その分野の観点を、無効・運営だけのものも含めて、並び順で */
export async function listViewpointsForAdmin(db: Db, domain: AdviceDomain): Promise<AdviceViewpoint[]> {
  const rows = await db.select().from(schema.adviceViewpoints).where(eq(schema.adviceViewpoints.domain, domain)).all();
  return rows.map(toViewpoint).sort((a, b) => a.sortOrder - b.sortOrder);
}

/** 本人向け：有効で、「本人にも見せる」ものだけ。運営用のメモは空にして返す */
export async function listViewpointsForMember(db: Db, domain: AdviceDomain): Promise<AdviceViewpoint[]> {
  const rows = await db.select().from(schema.adviceViewpoints)
    .where(and(eq(schema.adviceViewpoints.domain, domain), eq(schema.adviceViewpoints.enabled, 1), eq(schema.adviceViewpoints.visibility, "member"))).all();
  return rows.map(toViewpoint).map((v) => ({ ...v, note: "" })).sort((a, b) => a.sortOrder - b.sortOrder);
}

export type ValidationResult = { ok: true; value: AdviceViewpointInput } | { ok: false; message: string };

const asInt = (v: unknown): number | null | undefined => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : undefined;
};

/** 画面から送られてきた内容を確認して、保存できる形に整える */
export function validateViewpointInput(domain: AdviceDomain, body: unknown): ValidationResult {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const text = typeof b.body === "string" ? b.body.trim() : "";
  if (!title) return { ok: false, message: "見出しを入れてください" };
  if (title.length > VIEWPOINT_LIMITS.title) return { ok: false, message: `見出しは${VIEWPOINT_LIMITS.title}文字までにしてください` };
  if (!text) return { ok: false, message: "本文を入れてください" };
  if (text.length > VIEWPOINT_LIMITS.body) return { ok: false, message: `本文は${VIEWPOINT_LIMITS.body}文字までにしてください` };
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (note.length > VIEWPOINT_LIMITS.note) return { ok: false, message: `メモは${VIEWPOINT_LIMITS.note}文字までにしてください` };
  const icon = (typeof b.icon === "string" ? b.icon.trim() : "") || "💡";
  if ([...icon].length > VIEWPOINT_LIMITS.icon) return { ok: false, message: "アイコンは、絵文字1〜2個にしてください" };

  const kind = b.kind as ViewpointKind;
  if (!VIEWPOINT_KINDS.some((k) => k.key === kind)) return { ok: false, message: "分類を選んでください" };
  const condition = typeof b.condition === "string" ? b.condition : "";
  if (!isValidCondition(domain, condition)) return { ok: false, message: "条件を選び直してください" };
  const def = conditionsOf(domain).find((c) => c.key === condition)!;

  let threshold: number | null = null;
  if (def.threshold) {
    const t = b.threshold === null || b.threshold === undefined || b.threshold === "" ? def.threshold.default : Number(b.threshold);
    if (!Number.isFinite(t) || t < def.threshold.min || t > def.threshold.max) {
      return { ok: false, message: `条件の数値は、${def.threshold.min}〜${def.threshold.max}の間で入れてください` };
    }
    threshold = t;
  }

  const target = b.target as ViewpointTarget;
  if (target !== "all" && target !== "new" && target !== "veteran") return { ok: false, message: "対象を選んでください" };
  const visibility = b.visibility as ViewpointVisibility;
  if (visibility !== "member" && visibility !== "admin") return { ok: false, message: "表示先を選んでください" };

  let scoreMin: number | null = null;
  let scoreMax: number | null = null;
  if (domain === "mtlr") {
    const lo = asInt(b.scoreMin);
    const hi = asInt(b.scoreMax);
    if (lo === undefined || hi === undefined) return { ok: false, message: "スコアの範囲は、数字で入れてください" };
    if ((lo !== null && (lo < 0 || lo > 100)) || (hi !== null && (hi < 0 || hi > 100))) return { ok: false, message: "スコアの範囲は、0〜100の間で入れてください" };
    if (lo !== null && hi !== null && lo >= hi) return { ok: false, message: "スコアの範囲は、「以上」より「未満」を大きくしてください" };
    scoreMin = lo;
    scoreMax = hi;
  }

  return { ok: true, value: { title, body: text, icon, kind, condition, threshold, target, scoreMin, scoreMax, visibility, note, enabled: b.enabled !== false } };
}

export async function createViewpoint(db: Db, domain: AdviceDomain, input: AdviceViewpointInput): Promise<AdviceViewpoint | "too_many"> {
  const all = await db.select({ sortOrder: schema.adviceViewpoints.sortOrder }).from(schema.adviceViewpoints).where(eq(schema.adviceViewpoints.domain, domain)).all();
  if (all.length >= VIEWPOINT_LIMITS.perDomain) return "too_many";
  const now = Math.floor(Date.now() / 1000);
  const row: Row = {
    id: newId(), domain, title: input.title, body: input.body, icon: input.icon, kind: input.kind,
    conditionKey: input.condition, threshold: input.threshold, target: input.target, scoreMin: input.scoreMin, scoreMax: input.scoreMax,
    visibility: input.visibility, note: input.note, enabled: input.enabled ? 1 : 0,
    sortOrder: all.reduce((m, r) => Math.max(m, r.sortOrder), 0) + 10, createdAt: now, updatedAt: now,
  };
  await db.insert(schema.adviceViewpoints).values(row);
  return toViewpoint(row);
}

export async function updateViewpoint(db: Db, domain: AdviceDomain, id: string, input: AdviceViewpointInput): Promise<AdviceViewpoint | null> {
  const found = await db.select().from(schema.adviceViewpoints)
    .where(and(eq(schema.adviceViewpoints.id, id), eq(schema.adviceViewpoints.domain, domain))).get();
  if (!found) return null;
  const patch = {
    title: input.title, body: input.body, icon: input.icon, kind: input.kind, conditionKey: input.condition, threshold: input.threshold,
    target: input.target, scoreMin: input.scoreMin, scoreMax: input.scoreMax, visibility: input.visibility, note: input.note,
    enabled: input.enabled ? 1 : 0, updatedAt: Math.floor(Date.now() / 1000),
  };
  await db.update(schema.adviceViewpoints).set(patch).where(eq(schema.adviceViewpoints.id, id));
  return toViewpoint({ ...found, ...patch });
}

export async function deleteViewpoint(db: Db, domain: AdviceDomain, id: string): Promise<boolean> {
  const found = await db.select({ id: schema.adviceViewpoints.id }).from(schema.adviceViewpoints)
    .where(and(eq(schema.adviceViewpoints.id, id), eq(schema.adviceViewpoints.domain, domain))).get();
  if (!found) return false;
  await db.delete(schema.adviceViewpoints).where(eq(schema.adviceViewpoints.id, id));
  return true;
}

/** 並び順の保存。ids は、上から並べたい順の観点ID（その分野の観点すべて） */
export async function reorderViewpoints(db: Db, domain: AdviceDomain, ids: string[]): Promise<boolean> {
  const current = await db.select({ id: schema.adviceViewpoints.id }).from(schema.adviceViewpoints).where(eq(schema.adviceViewpoints.domain, domain)).all();
  const known = new Set(current.map((r) => r.id));
  if (ids.length !== known.size || new Set(ids).size !== ids.length || !ids.every((i) => known.has(i))) return false;
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < ids.length; i += 50) {
    await db.batch(ids.slice(i, i + 50).map((id, j) =>
      db.update(schema.adviceViewpoints).set({ sortOrder: (i + j + 1) * 10, updatedAt: now }).where(eq(schema.adviceViewpoints.id, id))) as never);
  }
  return true;
}

// ---------------- Excelからの取り込み ----------------

export type ImportItem = { rowNumber: number; /** エラーの文章でこの行を指す言い方（空なら「◯行目」） */ label?: string; id: string | null; input: AdviceViewpointInput };
export type ImportSummary = {
  /** 追加される観点の見出し */
  added: string[];
  /** 内容が変わる観点の見出し */
  updated: string[];
  /** 変更なしの数 */
  unchanged: number;
  /** ファイルにないので、削除される観点の見出し（「ファイルにないものは削除」を選んだときだけ） */
  removed: string[];
  /** ファイルになく、そのまま残る観点の数 */
  kept: number;
};
export type ImportResult = { ok: true; summary: ImportSummary } | { ok: false; errors: string[] };

const NUMERIC_KEYS = ["threshold", "scoreMin", "scoreMax"] as const;

function sameContent(a: AdviceViewpoint, b: AdviceViewpointInput): boolean {
  return a.title === b.title && a.body === b.body && a.icon === b.icon && a.kind === b.kind && a.condition === b.condition
    && a.target === b.target && a.visibility === b.visibility && a.note === b.note && a.enabled === b.enabled
    && NUMERIC_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
}

/** 画面から送られた取り込みの内容を確認して、(dryRun でなければ) 反映する。並び順は、ファイルの行の順 */
export async function importViewpoints(
  db: Db, domain: AdviceDomain, rawItems: unknown, deleteMissing: boolean, dryRun: boolean,
): Promise<ImportResult> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return { ok: false, errors: ["取り込む観点がありません"] };
  if (rawItems.length > VIEWPOINT_LIMITS.perDomain) return { ok: false, errors: [`観点は、1つの分野で${VIEWPOINT_LIMITS.perDomain}件までです`] };

  const errors: string[] = [];
  const items: ImportItem[] = [];
  const existing = await listViewpointsForAdmin(db, domain);
  const byId = new Map(existing.map((v) => [v.id, v]));
  const seen = new Set<string>();
  rawItems.forEach((raw, idx) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const rowNumber = typeof r.rowNumber === "number" ? r.rowNumber : idx + 2;
    const label = typeof r.label === "string" && r.label.trim() !== "" ? r.label.trim().slice(0, 100) : `${rowNumber}行目`;
    const checked = validateViewpointInput(domain, r.input);
    if (!checked.ok) { errors.push(`${label}：${checked.message}`); return; }
    const id = typeof r.id === "string" && r.id.trim() !== "" ? r.id.trim() : null;
    if (id !== null) {
      if (!byId.has(id)) { errors.push(`${label}：ID「${id}」の観点が見つかりません。別の環境のファイルか、すでに削除された観点かもしれません。新しい観点として足すときは、IDを空欄にしてください`); return; }
      if (seen.has(id)) { errors.push(`${label}：同じIDの観点が、ほかにもあります`); return; }
      seen.add(id);
    }
    items.push({ rowNumber, label, id, input: checked.value });
  });
  if (errors.length > 0) return { ok: false, errors };

  const missing = existing.filter((v) => !seen.has(v.id));
  const finalCount = items.length + (deleteMissing ? 0 : missing.length);
  if (finalCount > VIEWPOINT_LIMITS.perDomain) {
    return { ok: false, errors: [`取り込むと観点が${finalCount}件になり、上限（${VIEWPOINT_LIMITS.perDomain}件）を超えます。「ファイルにない観点は削除する」を選ぶか、行を減らしてください`] };
  }

  const summary: ImportSummary = {
    added: items.filter((i) => i.id === null).map((i) => i.input.title),
    updated: items.filter((i) => i.id !== null && !sameContent(byId.get(i.id)!, i.input)).map((i) => i.input.title),
    unchanged: items.filter((i) => i.id !== null && sameContent(byId.get(i.id)!, i.input)).length,
    removed: deleteMissing ? missing.map((v) => v.title) : [],
    kept: deleteMissing ? 0 : missing.length,
  };
  if (dryRun) return { ok: true, summary };

  const now = Math.floor(Date.now() / 1000);
  const ops: unknown[] = [];
  // ファイルの行の順に並べ、ファイルにない観点（残す場合）は、その後ろに、元の並び順のまま置く
  const ordered: { id: string | null; input: AdviceViewpointInput | null; keep?: AdviceViewpoint }[] = [
    ...items.map((i) => ({ id: i.id, input: i.input })),
    ...(deleteMissing ? [] : missing.map((v) => ({ id: v.id, input: null, keep: v }))),
  ];
  ordered.forEach((o, idx) => {
    const sortOrder = (idx + 1) * 10;
    if (o.input === null) {
      ops.push(db.update(schema.adviceViewpoints).set({ sortOrder, updatedAt: now }).where(eq(schema.adviceViewpoints.id, o.id!)));
      return;
    }
    const v = o.input;
    const fields = {
      title: v.title, body: v.body, icon: v.icon, kind: v.kind, conditionKey: v.condition, threshold: v.threshold,
      target: v.target, scoreMin: v.scoreMin, scoreMax: v.scoreMax, visibility: v.visibility, note: v.note, enabled: v.enabled ? 1 : 0,
    };
    if (o.id === null) {
      ops.push(db.insert(schema.adviceViewpoints).values({ id: newId(), domain, ...fields, sortOrder, createdAt: now, updatedAt: now }));
    } else {
      ops.push(db.update(schema.adviceViewpoints).set({ ...fields, sortOrder, updatedAt: now }).where(eq(schema.adviceViewpoints.id, o.id)));
    }
  });
  if (deleteMissing) for (const v of missing) ops.push(db.delete(schema.adviceViewpoints).where(eq(schema.adviceViewpoints.id, v.id)));
  for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50) as never);
  return { ok: true, summary };
}

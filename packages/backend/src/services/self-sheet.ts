// =============================================================
// 自分自身の略歴シート・GAINSシート・1to1シート（マイページで読み込む）
//   ・項目は「相手の紹介シート」と同じ（ただし「1to1した日」「自分から見た印象」は自分自身には意味がないので除く）
//   ・公開範囲：初期値は「自分だけ」。「メンバーに公開」にすると、ほかのメンバーが自分の詳細画面で見られる
//   ・公開するときも、連絡手段は、1to1をした相手にだけ見せる（API の段階で絞る）
// =============================================================
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { normalizeFields, normalizeTags } from "./profile-sheet.ts";
import type { PublicSelfSheet, SelfSheet, SelfSheetFields, SelfSheetVisibility } from "@shared/types";

type Row = typeof schema.memberSelfSheets.$inferSelect;

export function parseVisibility(v: unknown): SelfSheetVisibility | null {
  return v === "private" || v === "members" ? v : null;
}

/** 送られてきた内容を、保存できる形に整える（相手用の項目は捨てる） */
export function normalizeSelfFields(input: unknown): SelfSheetFields {
  const { oneononeDate: _d, impression: _i, ...rest } = normalizeFields(input);
  void _d; void _i;
  return rest;
}

export function hasSelfContent(f: SelfSheetFields): boolean {
  return Object.values(f).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));
}

function toFields(r: Row): SelfSheetFields {
  let tags: string[] = [];
  try { tags = normalizeTags(JSON.parse(r.tags)); } catch { /* 壊れていたら空 */ }
  return {
    name: r.name, furigana: r.furigana, company: r.company, title: r.title,
    expertise: r.expertise, wantedReferrals: r.wantedReferrals, personality: r.personality, contactInfo: r.contactInfo,
    tags, supplement: r.supplement, companyUrl: r.companyUrl, companyDescription: r.companyDescription,
  };
}

export async function getSelfSheet(db: Db, memberId: string): Promise<SelfSheet | null> {
  const r = await db.select().from(schema.memberSelfSheets).where(eq(schema.memberSelfSheets.memberId, memberId)).get();
  if (!r) return null;
  return { ...toFields(r), visibility: r.visibility === "members" ? "members" : "private", createdAt: r.createdAt, updatedAt: r.updatedAt };
}

/** 保存する（公開範囲は、いまの設定のまま。初めて保存するときは「自分だけ」） */
export async function saveSelfSheet(db: Db, memberId: string, fields: SelfSheetFields, now: number): Promise<SelfSheet> {
  const values = { ...fields, tags: JSON.stringify(fields.tags), updatedAt: now };
  const existing = await db.select({ id: schema.memberSelfSheets.memberId }).from(schema.memberSelfSheets)
    .where(eq(schema.memberSelfSheets.memberId, memberId)).get();
  if (existing) {
    await db.update(schema.memberSelfSheets).set(values).where(eq(schema.memberSelfSheets.memberId, memberId));
  } else {
    await db.insert(schema.memberSelfSheets).values({ memberId, ...values, visibility: "private", createdAt: now });
  }
  return (await getSelfSheet(db, memberId))!;
}

export async function setSelfSheetVisibility(db: Db, memberId: string, visibility: SelfSheetVisibility, now: number): Promise<boolean> {
  const existing = await getSelfSheet(db, memberId);
  if (!existing) return false;
  await db.update(schema.memberSelfSheets).set({ visibility, updatedAt: now }).where(eq(schema.memberSelfSheets.memberId, memberId));
  return true;
}

export async function deleteSelfSheet(db: Db, memberId: string): Promise<void> {
  await db.delete(schema.memberSelfSheets).where(eq(schema.memberSelfSheets.memberId, memberId));
}

/**
 * ほかのメンバーに見せる形。公開にしていなければ null。
 * 連絡手段は、1to1をした相手（canSeeContact）だけに見せる。そうでなければ空にして、contactLocked を立てる。
 */
export async function getPublicSelfSheet(db: Db, targetId: string, canSeeContact: boolean): Promise<PublicSelfSheet | null> {
  const s = await getSelfSheet(db, targetId);
  if (!s || s.visibility !== "members") return null;
  const { visibility: _v, createdAt: _c, ...rest } = s;
  void _v; void _c;
  const locked = !canSeeContact && Boolean(rest.contactInfo);
  return { ...rest, contactInfo: canSeeContact ? rest.contactInfo : "", contactLocked: locked };
}

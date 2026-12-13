// =============================================================
// 外部人脈の一括登録（CSV・Excel）の、登録のしかた別の振り分け
//
// 「すでに登録されている人」の見分け方（登録した本人の人脈の中だけで比べる）
//   1. メールアドレスが同じ（大文字小文字・前後の空白は無視）なら、同じ人
//   2. メールアドレスで決まらないときは、名前が同じ（空白・全角半角・大文字小文字は無視）人を探す。
//      会社名が両方に入っていて違うときは、別の人とみなす（同姓同名の別人を、取り違えないため）。
//      それでも2人以上に絞れないときは、決められないので、登録も更新もせずに飛ばす
//
// 情報の足し方（更新のとき）
//   ・すでに入っている内容は、書き換えない（空欄のところだけ埋める）
//   ・備考は、まだ含まれていない内容だけを、改行して後ろに足す
// =============================================================
import { cleanSns, type SnsInput } from "./contact-sns.ts";
import type { ContactImportMode } from "@shared/external-contacts";

export type ImportRow = { name: string; specialty?: string; company?: string; note?: string; email?: string } & SnsInput;

export type ExistingContact = {
  id: string; name: string; specialty: string | null; company: string | null; note: string | null; email: string | null;
  snsMessenger: string | null; snsLinkedin: string | null; snsLine: string | null;
};

export type ContactPatch = Partial<Pick<ExistingContact, "specialty" | "company" | "note" | "email" | "snsMessenger" | "snsLinkedin" | "snsLine">>;

export type ImportPlanItem =
  | { index: number; action: "create" }
  | { index: number; action: "update"; contactId: string; patch: ContactPatch }
  /** 追加も更新もしない（理由つき）。unchanged は「すでにいる人で、足す情報がなかった」 */
  | { index: number; action: "skip"; reason: string; unchanged?: boolean };

const normText = (s: string | null | undefined): string => (s ?? "").normalize("NFKC").replace(/[\s　]+/g, "").toLowerCase();
const normEmail = (s: string | null | undefined): string => (s ?? "").trim().toLowerCase();
const clean = (s: string | null | undefined): string | null => { const t = (s ?? "").trim(); return t || null; };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 見つかった人に足す情報（空欄のところだけ埋める。備考は、含まれていなければ後ろに足す） */
export function buildPatch(existing: ExistingContact, row: ImportRow): ContactPatch {
  const patch: ContactPatch = {};
  const fill = <K extends "specialty" | "company" | "email" | "snsMessenger" | "snsLinkedin" | "snsLine">(key: K, value: string | null) => {
    if (value && !existing[key]) patch[key] = value;
  };
  fill("specialty", clean(row.specialty));
  fill("company", clean(row.company));
  const email = clean(row.email);
  fill("email", email && EMAIL_RE.test(email) ? email : null);
  fill("snsMessenger", cleanSns(row.snsMessenger));
  fill("snsLinkedin", cleanSns(row.snsLinkedin));
  fill("snsLine", cleanSns(row.snsLine));
  const note = clean(row.note);
  if (note) {
    if (!existing.note) patch.note = note;
    else if (!normText(existing.note).includes(normText(note))) patch.note = `${existing.note}\n${note}`;
  }
  return patch;
}

type Found = { kind: "none" } | { kind: "ambiguous" } | { kind: "found"; contact: ExistingContact };

function findExisting(pool: ExistingContact[], row: ImportRow): Found {
  const email = normEmail(row.email);
  if (email && EMAIL_RE.test(email)) {
    const byEmail = pool.find((c) => normEmail(c.email) === email);
    if (byEmail) return { kind: "found", contact: byEmail };
  }
  const key = normText(row.name);
  const rowCompany = normText(row.company);
  let hits = pool.filter((c) => normText(c.name) === key);
  // 両方にメールアドレスがあって違う人は、別の人
  if (email) hits = hits.filter((c) => !c.email || normEmail(c.email) === email);
  // 会社名が両方に入っていて違う人は、別の人
  if (rowCompany) hits = hits.filter((c) => !c.company || normText(c.company) === rowCompany);
  if (hits.length === 0) return { kind: "none" };
  if (hits.length === 1) return { kind: "found", contact: hits[0]! };
  const sameCompany = rowCompany ? hits.filter((c) => normText(c.company) === rowCompany) : [];
  if (sameCompany.length === 1) return { kind: "found", contact: sameCompany[0]! };
  return { kind: "ambiguous" };
}

/**
 * 取り込む行ごとに、「追加する・更新する・飛ばす」を決める。
 * 同じファイルの中で、先に追加される人と同じ人の行が続くときは、追加した人を「すでにいる人」として扱う。
 */
export function planContactImport(existing: ExistingContact[], rows: ImportRow[], mode: ContactImportMode): ImportPlanItem[] {
  const pool: ExistingContact[] = existing.map((c) => ({ ...c }));
  const plan: ImportPlanItem[] = [];
  let virtualSeq = 0;
  rows.forEach((row, index) => {
    const found = findExisting(pool, row);
    if (found.kind === "ambiguous") {
      plan.push({ index, action: "skip", reason: "同じ名前の人が複数いて、同じ人かどうか決められません" });
      return;
    }
    if (found.kind === "none") {
      if (mode === "update_only") { plan.push({ index, action: "skip", reason: "登録されていない人のため、追加しませんでした" }); return; }
      plan.push({ index, action: "create" });
      // 同じファイルの中の、同じ人の行を見分けられるよう、仮の登録として加える
      pool.push({
        id: `new:${virtualSeq++}`, name: row.name.trim(), specialty: clean(row.specialty), company: clean(row.company), note: clean(row.note),
        email: clean(row.email) && EMAIL_RE.test(clean(row.email)!) ? clean(row.email) : null,
        snsMessenger: cleanSns(row.snsMessenger), snsLinkedin: cleanSns(row.snsLinkedin), snsLine: cleanSns(row.snsLine),
      });
      return;
    }
    // 同じファイルの中で、先に追加される人と同じ人の行（追加される内容は変わらないので、ここでは足さずに飛ばす）
    if (found.contact.id.startsWith("new:")) {
      plan.push({ index, action: "skip", reason: "ファイルの中に、同じ人の行が複数あります（最初の行だけ取り込みます）", unchanged: true });
      return;
    }
    // すでに登録されている人
    if (mode === "add_skip") { plan.push({ index, action: "skip", reason: "すでに登録されています", unchanged: true }); return; }
    const patch = buildPatch(found.contact, row);
    if (Object.keys(patch).length === 0) { plan.push({ index, action: "skip", reason: "足す情報がありませんでした", unchanged: true }); return; }
    plan.push({ index, action: "update", contactId: found.contact.id, patch });
    // 同じ人の次の行にも、いま足した内容を踏まえて比べられるようにする
    Object.assign(found.contact, patch);
  });
  return plan;
}

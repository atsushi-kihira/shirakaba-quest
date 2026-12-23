// =============================================================
// 外部ゲストが回答したときに、主催者の外部人脈へ登録する（ミーティング・定例会・1to1のお誘いの共通処理）
//   ・ゲストが入力した名前・メールアドレス・会社名（屋号）を、主催者の外部人脈にする
//   ・メールアドレスで突き合わせる。主催者がすでに同じメールアドレスの人脈を持っていれば、新しく作らず、
//     会社名が空欄のときだけ補う（主催者が入れた内容は上書きしない）
//   ・会社名・屋号が入っていない回答は、登録しない
//   ・公開範囲は「存在のみ公開」で登録する（名前・会社名は他のメンバーに見えない）。主催者が、人脈の管理ページで、あとから変えられる。
//   ・登録件数の上限（非公開を除いた上限）に達している場合は、登録せずに保留（guest_contact_proposals）にして、主催者に確認する。
//     主催者は、「非公開として登録する」「既存の人脈を1件、非公開に変えて、存在のみ公開で登録する」「登録しない」から選ぶ
//   ・メンバー（承認済み）のメールアドレスは、外部人脈にしない
// =============================================================
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { newId } from "./auth.ts";
import { EXTERNAL_CONTACTS_LIMIT } from "@shared/external-contacts";
import { cleanRelationships } from "@shared/relationships";

export const CONTACT_LIMIT = EXTERNAL_CONTACTS_LIMIT; // 外部人脈の登録上限（非公開を除く。共通定義）

export const normalizeEmail = (s: string): string => s.trim().toLowerCase();
export const isEmailLike = (s: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export async function registerGuestAsContact(
  db: Db, ownerMemberId: string,
  guest: { name: string; email: string; company?: string | null; contactId?: string | null; context?: string; relationships?: string[] },
): Promise<string | null> {
  const email = normalizeEmail(guest.email);
  const name = guest.name.trim();
  const company = guest.company?.trim() || null;
  // 会社名・屋号が入っていない回答は、登録しない
  if (!name || !company || !isEmailLike(email)) return null;
  const now = Math.floor(Date.now() / 1000);

  // 主催者が人脈から選んだゲスト、または、同じメールアドレスの人脈がすでにある
  let existing = guest.contactId
    ? await db.select().from(schema.externalContacts)
        .where(and(eq(schema.externalContacts.id, guest.contactId), eq(schema.externalContacts.ownerMemberId, ownerMemberId))).get()
    : undefined;
  if (!existing) {
    existing = await db.select().from(schema.externalContacts)
      .where(and(eq(schema.externalContacts.ownerMemberId, ownerMemberId), sql`lower(${schema.externalContacts.email}) = ${email}`)).get();
  }
  if (existing) {
    const patch: Partial<typeof schema.externalContacts.$inferInsert> = {};
    if (!existing.company && company) {
      patch.company = company;
      // 非公開以外の人脈では、会社名が入ったので、会社概要を作れるようにする
      if (existing.visibility !== "private") patch.businessSummaryStatus = "pending";
      // 所在地（都道府県）も、会社名から自動で入れる（手で入力済みのものは、そのまま）
      if (existing.prefectureStatus !== "manual") { patch.prefecture = null; patch.prefectureStatus = "pending"; }
    }
    if (!existing.email) patch.email = email;
    if (Object.keys(patch).length > 0) await db.update(schema.externalContacts).set({ ...patch, updatedAt: now }).where(eq(schema.externalContacts.id, existing.id));
    await addContactRelationships(db, existing.id, guest.relationships);
    return existing.id;
  }

  // メンバーのメールアドレスは、外部人脈にしない
  const member = await db.select({ id: schema.members.id }).from(schema.members)
    .where(and(eq(schema.members.status, "active"), sql`lower(${schema.members.email}) = ${email}`)).get();
  if (member) return null;

  // 登録件数の上限（非公開を除く）に達しているときは、登録せずに、主催者に確認する
  if ((await countPublicContacts(db, ownerMemberId)) >= CONTACT_LIMIT) {
    const pending = await db.select({ id: schema.guestContactProposals.id }).from(schema.guestContactProposals)
      .where(and(eq(schema.guestContactProposals.ownerMemberId, ownerMemberId), eq(schema.guestContactProposals.status, "pending"),
        sql`lower(${schema.guestContactProposals.email}) = ${email}`)).get();
    if (!pending) {
      await db.insert(schema.guestContactProposals).values({
        id: newId(), ownerMemberId, name, email, company, context: guest.context ?? null, status: "pending", createdAt: now,
      });
    }
    return null;
  }
  const id = await insertGuestContact(db, ownerMemberId, { name, email, company }, "existence");
  await addContactRelationships(db, id, guest.relationships);
  return id;
}

/** 人脈の関係性に、まだないものを足す（主催者がすでに入れた関係性は、消さない） */
export async function addContactRelationships(db: Db, contactId: string, relationships: string[] | undefined): Promise<void> {
  const list = cleanRelationships(relationships);
  if (list.length === 0) return;
  const existing = await db.select({ relationship: schema.externalContactRelationships.relationship })
    .from(schema.externalContactRelationships).where(eq(schema.externalContactRelationships.contactId, contactId)).all();
  const have = new Set(existing.map((r) => r.relationship));
  const now = Math.floor(Date.now() / 1000);
  const rows = list.filter((r) => !have.has(r)).map((relationship) => ({ id: newId(), contactId, relationship, createdAt: now }));
  if (rows.length > 0) await db.insert(schema.externalContactRelationships).values(rows);
}

/** 招待のときに選ばれた外部人脈が、本当に自分の人脈か確かめて返す（他の人の人脈は使えない） */
export async function findOwnContact(
  db: Db, ownerMemberId: string, contactId: string | null | undefined,
): Promise<{ id: string; name: string; email: string | null } | null> {
  if (!contactId) return null;
  const row = await db.select({ id: schema.externalContacts.id, name: schema.externalContacts.name, email: schema.externalContacts.email })
    .from(schema.externalContacts)
    .where(and(eq(schema.externalContacts.id, contactId), eq(schema.externalContacts.ownerMemberId, ownerMemberId))).get();
  return row ?? null;
}

/**
 * 1to1を終えた外部ゲストが、すでに登録済みの外部人脈のどの方にあたるかを探す。
 *   1) 招待のときに、登録済みの人脈から選んでいれば、その方
 *   2) そうでなければ、予約のメールアドレスと同じメールアドレスの人脈
 * 見つからなければ null（新しい方として登録する）
 */
export async function findContactForBooking(
  db: Db, ownerMemberId: string, booking: { guestInviteId: string | null; guestEmail: string; linkedContactId?: string | null },
): Promise<{ id: string; via: "linked" | "invite" | "email" } | null> {
  const linked = await findOwnContact(db, ownerMemberId, booking.linkedContactId);
  if (linked) return { id: linked.id, via: "linked" };
  if (booking.guestInviteId) {
    const invite = await db.select({ contactId: schema.oneOnOneGuestInvites.contactId }).from(schema.oneOnOneGuestInvites)
      .where(eq(schema.oneOnOneGuestInvites.id, booking.guestInviteId)).get();
    const picked = await findOwnContact(db, ownerMemberId, invite?.contactId);
    if (picked) return { id: picked.id, via: "invite" };
  }
  const email = normalizeEmail(booking.guestEmail ?? "");
  if (isEmailLike(email)) {
    const byEmail = await db.select({ id: schema.externalContacts.id }).from(schema.externalContacts)
      .where(and(eq(schema.externalContacts.ownerMemberId, ownerMemberId), sql`lower(${schema.externalContacts.email}) = ${email}`)).get();
    if (byEmail) return { id: byEmail.id, via: "email" };
  }
  return null;
}

/** 予定の画面で、相手の名前から開く外部人脈。chosen は本人が結びつけたもの（外せる）、registered は完了時に登録したもの */
export type ContactLink = { contactId: string | null; contactVia: "registered" | "chosen" | "email" | null; contactRelationships: string[] };

/**
 * 予約や招待のそれぞれに、結びつく外部人脈（自分のもの）を調べる関数を返す。一覧でまとめて使えるように、人脈と招待は1回だけ読む。
 * 優先順: 完了時に登録した人脈 → 実施前に結びつけた人脈 → 招待で選んだ人脈 → 同じメールアドレスの人脈
 */
export async function loadContactLinker(db: Db, ownerMemberId: string): Promise<(row: {
  externalContactId?: string | null; linkedContactId?: string | null; guestInviteId?: string | null; contactId?: string | null; guestEmail?: string | null;
}) => ContactLink> {
  const [contacts, invites, relationshipRows] = await Promise.all([
    db.select({ id: schema.externalContacts.id, email: schema.externalContacts.email }).from(schema.externalContacts)
      .where(eq(schema.externalContacts.ownerMemberId, ownerMemberId)).all(),
    db.select({ id: schema.oneOnOneGuestInvites.id, contactId: schema.oneOnOneGuestInvites.contactId }).from(schema.oneOnOneGuestInvites)
      .where(and(eq(schema.oneOnOneGuestInvites.hostMemberId, ownerMemberId), isNotNull(schema.oneOnOneGuestInvites.contactId))).all(),
    db.select({ contactId: schema.externalContactRelationships.contactId, relationship: schema.externalContactRelationships.relationship })
      .from(schema.externalContactRelationships)
      .innerJoin(schema.externalContacts, eq(schema.externalContactRelationships.contactId, schema.externalContacts.id))
      .where(eq(schema.externalContacts.ownerMemberId, ownerMemberId)).all(),
  ]);
  const relationshipsOf = new Map<string, string[]>();
  for (const r of relationshipRows) relationshipsOf.set(r.contactId, [...(relationshipsOf.get(r.contactId) ?? []), r.relationship]);
  const link = (contactId: string, contactVia: ContactLink["contactVia"]): ContactLink =>
    ({ contactId, contactVia, contactRelationships: relationshipsOf.get(contactId) ?? [] });
  const own = new Set(contacts.map((c) => c.id));
  const byEmail = new Map(contacts.filter((c) => c.email).map((c) => [normalizeEmail(c.email!), c.id]));
  const inviteContact = new Map(invites.map((i) => [i.id, i.contactId!]));
  return (row) => {
    if (row.externalContactId && own.has(row.externalContactId)) return link(row.externalContactId, "registered");
    const chosen = row.linkedContactId ?? row.contactId ?? (row.guestInviteId ? inviteContact.get(row.guestInviteId) : null);
    if (chosen && own.has(chosen)) return link(chosen, "chosen");
    const found = row.guestEmail ? byEmail.get(normalizeEmail(row.guestEmail)) : undefined;
    return found ? link(found, "email") : { contactId: null, contactVia: null, contactRelationships: [] };
  };
}

export async function countPublicContacts(db: Db, ownerMemberId: string): Promise<number> {
  return (await db.select({ id: schema.externalContacts.id }).from(schema.externalContacts)
    .where(and(eq(schema.externalContacts.ownerMemberId, ownerMemberId), ne(schema.externalContacts.visibility, "private"))).all()).length;
}

/** ゲストの回答から、外部人脈を1件作る（公開範囲は呼び出し側で決める。非公開以外は、会社名から事業概要を作る） */
export async function insertGuestContact(
  db: Db, ownerMemberId: string, g: { name: string; email: string; company: string }, visibility: "existence" | "private",
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const id = newId();
  await db.insert(schema.externalContacts).values({
    id, ownerMemberId, name: g.name, company: g.company, email: normalizeEmail(g.email), visibility, source: "guest",
    note: "招待したゲストが、回答したときに登録した情報です",
    createdAt: now, updatedAt: now,
    // 会社名から事業概要を作る（画面に表示されたときに、自動で生成される）
    businessSummaryStatus: visibility === "private" ? "skipped" : "pending",
  });
  return id;
}

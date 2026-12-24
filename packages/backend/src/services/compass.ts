// =============================================================
// 「私の羅針盤」の材料集め（記録を数える部分。AIは使わない）
//
// 【プライバシー】ここで読むのは、次のものだけ。
//   ・本人の記録（1to1・1to1メモ・外部人脈・取り込んだ資料・自己紹介シート・金の卵など）
//   ・メンバーが公開している情報（職種・事業内容・USP、「メンバーに公開」の自己紹介シート）
//   ・メンバートラフィックライトレポート・トレーニングレポートの、本人の行
// ほかの人のメモ・資料・外部人脈は読まない。Googleカレンダーから取り込んだ予定も使わない。
// =============================================================
import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";
import { loadSpecialtyOverrides } from "./specialty-categories.ts";
import { loadBigCategoryMap } from "./big-categories.ts";
import { SPECIALTY_CATEGORIES, classifySpecialty } from "@shared/specialty-categories";
import { MTLR_CATEGORY_LABEL, MTLR_CATEGORY_ORDER, computeMtlr, totalColor, type MtlrCategoryKey } from "@shared/mtlr";
import { COUNTED_KEYS, TRAINING_BY_KEY, isTaken, type TrainingCells } from "@shared/training";
import { isReferralPlanStatusEnded, type ReferralPlanStatus } from "@shared/referral-plan-status";
import type { CompassFacts, CompassNode } from "@shared/compass";

const DAY = 86400;
const NETWORK_MAX = 12;
/** この日数より長く1to1をしていない人を「そろそろ声をかけたい人」にする */
const RECONNECT_DAYS = 120;

export type CompassPartner = CompassNode & {
  memos: string[];
  impression: string;
};

export type CompassMember = {
  id: string; name: string; category: string; bigCategory: string; businessDescription: string; skills: string[];
  wanted: string; expertise: string;
};

export type CompassContact = {
  id: string; name: string; specialty: string; note: string; businessSummary: string; favorite: boolean; updatedAt: number;
};

export type CompassSource = {
  me: {
    id: string; name: string; category: string; bigCategory: string; businessDescription: string; skills: string[];
    selfSheet: { expertise: string; wantedReferrals: string; personality: string; supplement: string; tags: string[] } | null;
    eggs: string[]; geese: string[]; teams: string[];
  };
  partners: CompassPartner[];
  members: CompassMember[];
  contacts: CompassContact[];
  facts: CompassFacts;
};

function parseSkillNames(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown;
    if (!Array.isArray(v)) return [];
    return v.map((s) => {
      const x = s as { name?: unknown; description?: unknown };
      const name = typeof x?.name === "string" ? x.name.trim() : "";
      const desc = typeof x?.description === "string" ? x.description.trim() : "";
      return name && desc ? `${name}（${desc.slice(0, 60)}）` : name;
    }).filter(Boolean);
  } catch { return []; }
}

function parseStrings(json: string | null): string[] {
  try {
    const v = JSON.parse(json ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

const toSec = (iso: string): number | null => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
};

/** 同じ人を何度も読まないように、IDの一覧を分けて読む（D1の変数の上限を超えないため） */
function chunk<T>(list: T[], size = 80): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export async function collectCompass(db: Db, meId: string, nowSec: number): Promise<CompassSource> {
  const meRow = await db.select().from(schema.members).where(eq(schema.members.id, meId)).get();
  if (!meRow) throw new Error("member not found");

  const [bigMap, overrides, activeRows, publicSheets, selfSheet, sessions, bookingRows, contactRows, memoRows, sheetRows, eggs, geese, plans, favorites, teamRows] = await Promise.all([
    loadBigCategoryMap(db),
    loadSpecialtyOverrides(db),
    db.select().from(schema.members).where(eq(schema.members.status, "active")).all(),
    db.select().from(schema.memberSelfSheets).where(eq(schema.memberSelfSheets.visibility, "members")).all(),
    db.select().from(schema.memberSelfSheets).where(eq(schema.memberSelfSheets.memberId, meId)).get(),
    db.select().from(schema.oneOnOneSessions).where(and(
      or(eq(schema.oneOnOneSessions.requesterId, meId), eq(schema.oneOnOneSessions.responderId, meId)),
      isNotNull(schema.oneOnOneSessions.completedAt),
    )).all(),
    db.select().from(schema.bookings).where(eq(schema.bookings.hostMemberId, meId)).all(),
    db.select().from(schema.externalContacts).where(eq(schema.externalContacts.ownerMemberId, meId)).all(),
    db.select().from(schema.oneOnOneMemos).where(eq(schema.oneOnOneMemos.memberId, meId)).orderBy(desc(schema.oneOnOneMemos.updatedAt)).all(),
    db.select().from(schema.profileSheets).where(eq(schema.profileSheets.ownerMemberId, meId)).all(),
    db.select().from(schema.goldenEggs).where(eq(schema.goldenEggs.memberId, meId)).all(),
    db.select().from(schema.goldenGeese).where(eq(schema.goldenGeese.memberId, meId)).all(),
    db.select().from(schema.referralPlans).where(eq(schema.referralPlans.ownerMemberId, meId)).all(),
    db.select().from(schema.externalContactFavorites).where(eq(schema.externalContactFavorites.memberId, meId)).all(),
    db.select({ name: schema.collabTeams.name, archived: schema.collabTeams.archived })
      .from(schema.collabTeamMembers)
      .innerJoin(schema.collabTeams, eq(schema.collabTeams.id, schema.collabTeamMembers.teamId))
      .where(and(eq(schema.collabTeamMembers.memberId, meId), eq(schema.collabTeamMembers.status, "active"))).all(),
  ]);

  const sheetOf = new Map(sheetRows.map((s) => [`${s.subjectType}:${s.subjectId}`, s]));
  const publicOf = new Map(publicSheets.map((s) => [s.memberId, s]));
  const bigName = (id: string | null) => (id ? bigMap.get(id)?.name ?? "" : "");

  const members: CompassMember[] = activeRows.filter((m) => m.id !== meId).map((m) => ({
    id: m.id, name: m.name, category: m.category, bigCategory: bigName(m.bigCategoryId),
    businessDescription: m.businessDescription, skills: parseSkillNames(m.skills),
    wanted: publicOf.get(m.id)?.wantedReferrals ?? "", expertise: publicOf.get(m.id)?.expertise ?? "",
  }));
  const memberById = new Map(members.map((m) => [m.id, m]));

  const favoriteIds = new Set(favorites.map((f) => f.contactId));
  const contacts: CompassContact[] = contactRows.map((c) => ({
    id: c.id, name: c.name, specialty: c.specialty?.trim() ?? "", note: c.note ?? "",
    businessSummary: c.businessSummary ?? "", favorite: favoriteIds.has(c.id), updatedAt: c.updatedAt,
  }));
  const contactById = new Map(contacts.map((c) => [c.id, c]));

  // ---- 1to1の回数と、最後に会った日 ----
  const met = new Map<string, { count: number; lastAt: number | null }>(); // "member:<id>" | "contact:<id>"
  const addMet = (key: string, at: number | null) => {
    const v = met.get(key) ?? { count: 0, lastAt: null };
    v.count += 1;
    if (at != null && (v.lastAt == null || at > v.lastAt)) v.lastAt = at;
    met.set(key, v);
  };
  const sessionPartner = new Map<string, string>(); // sessionId → key
  for (const s of sessions) {
    const other = s.requesterId === meId ? s.responderId : s.requesterId;
    const key = `member:${other}`;
    sessionPartner.set(s.id, key);
    if (memberById.has(other)) addMet(key, s.scheduledFor ?? s.completedAt);
  }
  // メモがどの相手のものかを調べるために、完了していない1to1も引けるようにする
  const memoSessionIds = memoRows.filter((m) => m.refKind === "session" && !sessionPartner.has(m.refId)).map((m) => m.refId);
  for (const ids of chunk(memoSessionIds)) {
    for (const s of await db.select().from(schema.oneOnOneSessions).where(inArray(schema.oneOnOneSessions.id, ids)).all()) {
      sessionPartner.set(s.id, `member:${s.requesterId === meId ? s.responderId : s.requesterId}`);
    }
  }
  const bookingPartner = new Map<string, string>();
  const invitePartner = new Map<string, string>();
  for (const b of bookingRows) {
    const contactId = b.externalContactId ?? b.linkedContactId;
    const key = b.oneOnOneSessionId ? sessionPartner.get(b.oneOnOneSessionId) : contactId ? `contact:${contactId}` : undefined;
    if (!key) continue;
    bookingPartner.set(b.id, key);
    if (b.guestInviteId) invitePartner.set(b.guestInviteId, key);
    // 外部の方との1to1は、「完了」にして人脈に記録したもの（externalContactId）だけを数える
    if (!b.oneOnOneSessionId && b.externalContactId && contactById.has(b.externalContactId)) addMet(`contact:${b.externalContactId}`, toSec(b.startAtUtc));
  }

  const memosOf = new Map<string, string[]>();
  for (const m of memoRows) {
    const key = m.refKind === "session" ? sessionPartner.get(m.refId) : m.refKind === "booking" ? bookingPartner.get(m.refId) : invitePartner.get(m.refId);
    if (!key) continue;
    const list = memosOf.get(key) ?? [];
    list.push(m.body);
    memosOf.set(key, list);
  }

  const partners: CompassPartner[] = [...met.entries()].flatMap(([key, v]) => {
    const [kind, id] = key.split(":") as ["member" | "contact", string];
    const sheet = sheetOf.get(key);
    const common = { kind, id, count: v.count, lastAt: v.lastAt, memos: memosOf.get(key) ?? [], impression: sheet?.impression ?? "" };
    if (kind === "member") {
      const m = memberById.get(id);
      if (!m) return [];
      return [{ ...common, name: m.name, label: m.category || m.bigCategory, wanted: sheet?.wantedReferrals || m.wanted, expertise: sheet?.expertise || m.expertise || m.businessDescription }];
    }
    const c = contactById.get(id);
    if (!c) return [];
    return [{ ...common, name: c.name, label: c.specialty, wanted: sheet?.wantedReferrals ?? "", expertise: sheet?.expertise || c.businessSummary }];
  }).sort((a, b) => b.count - a.count || (b.lastAt ?? 0) - (a.lastAt ?? 0));

  const toNode = (p: CompassPartner): CompassNode => ({
    kind: p.kind, id: p.id, name: p.name, label: p.label.slice(0, 20), count: p.count, lastAt: p.lastAt,
    wanted: p.wanted.slice(0, 120), expertise: p.expertise.slice(0, 120),
  });

  // ---- 業種ごとの厚さ（1to1をしたメンバーと、外部人脈の全員） ----
  const industryCount = new Map<string, number>();
  const countIndustry = (word: string) => {
    if (!word.trim()) return;
    const key = classifySpecialty(word, overrides);
    industryCount.set(key, (industryCount.get(key) ?? 0) + 1);
  };
  for (const p of partners) if (p.kind === "member") countIndustry(p.label);
  for (const c of contacts) countIndustry(c.specialty);
  const industries = SPECIALTY_CATEGORIES.map((d) => ({ key: d.key, label: d.label, count: industryCount.get(d.key) ?? 0 }))
    .sort((a, b) => b.count - a.count);

  // ---- MTLR・トレーニング（本人の行だけ） ----
  const [mtlrMine, trainingMine] = await Promise.all([
    db.select({ ym: schema.mtlrReports.ym, row: schema.mtlrRows }).from(schema.mtlrRows)
      .innerJoin(schema.mtlrReports, eq(schema.mtlrReports.id, schema.mtlrRows.reportId))
      .where(eq(schema.mtlrRows.memberId, meId)).orderBy(desc(schema.mtlrReports.ym)).limit(1).get(),
    db.select({ ym: schema.trainingReports.ym, cells: schema.trainingRows.cells }).from(schema.trainingRows)
      .innerJoin(schema.trainingReports, eq(schema.trainingReports.id, schema.trainingRows.reportId))
      .where(eq(schema.trainingRows.memberId, meId)).orderBy(desc(schema.trainingReports.ym)).limit(1).get(),
  ]);

  let mtlr: CompassFacts["mtlr"] = null;
  if (mtlrMine) {
    const b = computeMtlr(mtlrMine.row);
    const unit: Record<MtlrCategoryKey, (n: number) => string> = {
      attendance: (n) => `あと${n}回の出席`, visitors: (n) => `ビジターをあと${n}人`, tyfcb: (n) => `サンキュー金額をあと${n}千円`,
      oneToOne: (n) => `1to1をあと${n}回`, referrals: (n) => `リファーラルをあと${n}件`, ceu: (n) => `CEUをあと${n}`, sponsors: (n) => `後援をあと${n}人`,
    };
    mtlr = {
      ym: mtlrMine.ym,
      score: mtlrMine.row.score,
      color: totalColor(mtlrMine.row.score),
      items: MTLR_CATEGORY_ORDER.map((k) => {
        const c = b.categories[k];
        return {
          key: k, label: MTLR_CATEGORY_LABEL[k], color: c.color, points: c.points, max: c.max,
          next: c.next ? `${unit[k](c.next.gap)}で＋${c.next.gain}点` : null,
        };
      }),
    };
  }

  let training: CompassFacts["training"] = null;
  if (trainingMine) {
    let cells = {} as TrainingCells;
    try { cells = JSON.parse(trainingMine.cells) as TrainingCells; } catch { /* 空のまま */ }
    const untaken = COUNTED_KEYS.filter((k) => !isTaken(cells[k]));
    training = {
      ym: trainingMine.ym,
      taken: COUNTED_KEYS.length - untaken.length,
      total: COUNTED_KEYS.length,
      // 運営・リーダー向けの講座は、ここではすすめない
      untaken: untaken.filter((k) => TRAINING_BY_KEY[k].group === "journey").map((k) => ({ key: k, label: TRAINING_BY_KEY[k].label })),
    };
  }

  const mySkills = parseSkillNames(meRow.skills);
  const facts: CompassFacts = {
    stats: {
      partners6m: partners.filter((p) => (p.lastAt ?? 0) > nowSec - 183 * DAY).length,
      deep: partners.filter((p) => p.count >= 2).length,
      contacts: contacts.length,
      openReferrals: plans.filter((p) => !isReferralPlanStatusEnded(p.status as ReferralPlanStatus)).length,
    },
    network: partners.slice(0, NETWORK_MAX).map(toNode),
    reconnect: partners.filter((p) => p.lastAt != null && p.lastAt < nowSec - RECONNECT_DAYS * DAY).slice(0, 3).map(toNode),
    industries,
    mtlr,
    training,
    materials: {
      selfSheet: !!selfSheet,
      skills: mySkills.length,
      memos: memoRows.length,
      sheets: sheetRows.length,
      eggs: eggs.length,
    },
  };

  return {
    me: {
      id: meId, name: meRow.name, category: meRow.category, bigCategory: bigName(meRow.bigCategoryId),
      businessDescription: meRow.businessDescription, skills: mySkills,
      selfSheet: selfSheet ? {
        expertise: selfSheet.expertise, wantedReferrals: selfSheet.wantedReferrals, personality: selfSheet.personality,
        supplement: selfSheet.supplement, tags: parseStrings(selfSheet.tags),
      } : null,
      eggs: eggs.map((e) => [e.description, e.issue].filter(Boolean).join("／")),
      geese: geese.map((g) => g.description),
      teams: teamRows.filter((t) => !t.archived).map((t) => t.name),
    },
    partners,
    members,
    contacts,
    facts,
  };
}

// =============================================================
// アドバイス観点 — 「メンバートラフィックライトレポート（MTLR）」と「トレーニングレポート」の、編集できるアドバイスの元になる知見
//
// 管理ダッシュボードの「アドバイス観点」画面で、運営が文章・条件・対象を直したり、追加・削除したりできる。
// 1つの観点 ＝ 「どんな人に（条件・対象）」「何を伝えるか（見出し・本文）」「本人にも見せるか（表示先）」のセット。
// 数字から決まる基本のアドバイス（満点の項目・次の一歩など）は、これまでどおりプログラムで作る。
// チャプターの状況や経験で変わっていく「伝えたいこと」は、こちらの観点として、運営が育てていく。
//
// 条件の一覧（MTLR_CONDITIONS / TRAINING_CONDITIONS）は、プログラムが判定できるものだけを用意している。
// 本文には {score} のような差し込み（MTLR_VARS / TRAINING_VARS）を入れると、その人の数字に置き換わる。
// =============================================================
import {
  computeMtlr,
  type AdviceItem, type ChapterContext, type MemberAdvice, type MtlrBreakdown, type MtlrCategoryKey, type MtlrHistoryPoint, type MtlrRaw,
} from "./mtlr.ts";
import { JOURNEY_KEYS, TRAINING_BY_KEY, FOCUS_KEYS, focusState, isTaken, type TrainingCells, type TrainingKey } from "./training.ts";

export type AdviceDomain = "mtlr" | "training";
export const ADVICE_DOMAINS: AdviceDomain[] = ["mtlr", "training"];

/** 見出しの分類（MTLRの画面の「いいところ・次の一歩・気をつけたいところ・見方のメモ」と同じ） */
export type ViewpointKind = AdviceItem["kind"];
export const VIEWPOINT_KINDS: { key: ViewpointKind; label: string; icon: string }[] = [
  { key: "good", label: "いいところ", icon: "🌟" },
  { key: "next", label: "次の一歩", icon: "🎯" },
  { key: "watch", label: "気をつけたいところ", icon: "👀" },
  { key: "info", label: "ヒント・見方のメモ", icon: "💡" },
];

/** 対象の人。MTLR：new=在籍が半年に満たない新メンバー / training：new=入会1年未満 */
export type ViewpointTarget = "all" | "new" | "veteran";

/** 表示先。member=本人にも運営にも見せる / admin=運営（管理ダッシュボード）だけに見せる */
export type ViewpointVisibility = "member" | "admin";

export type AdviceViewpoint = {
  id: string;
  domain: AdviceDomain;
  title: string;
  body: string;
  icon: string;
  kind: ViewpointKind;
  /** 条件の種類（MTLR_CONDITIONS / TRAINING_CONDITIONS の key） */
  condition: string;
  /** 条件の数値（条件によって、使わないものもある） */
  threshold: number | null;
  target: ViewpointTarget;
  /** MTLRだけ。スコアがこの点数以上の人だけ */
  scoreMin: number | null;
  /** MTLRだけ。スコアがこの点数未満の人だけ */
  scoreMax: number | null;
  visibility: ViewpointVisibility;
  /** 運営用のメモ（出典・根拠など）。本人には見せない */
  note: string;
  enabled: boolean;
  sortOrder: number;
};

/** 画面から保存するときの中身（id・並び順は、サーバーが決める） */
export type AdviceViewpointInput = Omit<AdviceViewpoint, "id" | "domain" | "sortOrder">;

export const VIEWPOINT_LIMITS = { title: 80, body: 3000, note: 500, icon: 8, perDomain: 100 } as const;

export const TARGET_LABEL: Record<AdviceDomain, Record<ViewpointTarget, string>> = {
  mtlr: { all: "全員", new: "新メンバー（在籍が半年に満たない人）だけ", veteran: "新メンバー以外の人だけ" },
  training: { all: "全員", new: "入会1年未満の人だけ", veteran: "入会1年以上の人だけ" },
};

export const VISIBILITY_LABEL: Record<ViewpointVisibility, string> = {
  member: "本人にも見せる（運営の画面にも出る）",
  admin: "運営だけに見せる（本人には出さない）",
};

// ---------------- 条件の一覧 ----------------

export type ThresholdDef = { label: string; unit: string; default: number; min: number; max: number; step: number };

export type ConditionDef<Ctx> = {
  key: string;
  label: string;
  /** 運営向けの説明（画面に出す） */
  description: string;
  threshold?: ThresholdDef;
  test: (ctx: Ctx, threshold: number | null) => boolean;
};

export type VarDef = { key: string; label: string; example: string };

function th(def: ThresholdDef, t: number | null): number {
  return t ?? def.default;
}

// ---------------- MTLR ----------------

/** MTLRの観点を判定するための、1人ぶんの材料 */
export type MtlrViewpointInput = { history: MtlrHistoryPoint[]; chapter?: ChapterContext };

export type MtlrViewpointContext = {
  raw: MtlrRaw;
  b: MtlrBreakdown;
  history: MtlrHistoryPoint[];
  /** 新メンバー（在籍が半年に満たない人）か */
  isNew: boolean;
  given: number;
  received: number;
  /** 受与比（もらった数 ÷ 渡した数）。渡した数が0なら null */
  ratio: number | null;
  /** 自分で積める4項目（出席・リファーラル・1to1・CEU）の合計点 */
  score4: number;
  /** 4項目の満点（65点）に、あと何点足りないか */
  gap4: number;
};

const FOUR_ITEMS: MtlrCategoryKey[] = ["attendance", "referrals", "oneToOne", "ceu"];

export function buildMtlrContext(input: MtlrViewpointInput): MtlrViewpointContext | null {
  const latest = input.history[input.history.length - 1];
  if (!latest) return null;
  const raw = latest.raw;
  const b = computeMtlr(raw);
  const given = raw.refInGiven + raw.refOutGiven;
  const received = raw.refInReceived + raw.refOutReceived;
  const ch = input.chapter;
  const isNew = !!ch && ch.maxMeetings > 0 && b.meetings < ch.maxMeetings * 0.8;
  const score4 = FOUR_ITEMS.reduce((s, k) => s + b.categories[k].points, 0);
  const max4 = FOUR_ITEMS.reduce((s, k) => s + b.categories[k].max, 0);
  return { raw, b, history: input.history, isNew, given, received, ratio: given > 0 ? received / given : null, score4, gap4: max4 - score4 };
}

/** 渡した数が少ない人は、受与比がぶれやすいので、この件数以上の人だけを見る */
const RATIO_MIN_GIVEN = 8;
const OUT_RATE_MIN_GIVEN = 10;

const T_GAP4: ThresholdDef = { label: "足りない点数が", unit: "点以上", default: 1, min: 1, max: 65, step: 1 };
const T_STREAK: ThresholdDef = { label: "続けて", unit: "回（月）以上", default: 3, min: 2, max: 12, step: 1 };
const T_REF_POINTS: ThresholdDef = { label: "リファーラルの点数が", unit: "点以下", default: 15, min: 0, max: 25, step: 5 };
const T_RATIO: ThresholdDef = { label: "受与比が", unit: "未満", default: 0.5, min: 0.1, max: 3, step: 0.05 };
const T_OUT_RATE: ThresholdDef = { label: "外与率が", unit: "%未満", default: 40, min: 5, max: 100, step: 5 };
const T_VISITORS: ThresholdDef = { label: "ビジターが", unit: "名以下", default: 0, min: 0, max: 4, step: 1 };

export const MTLR_CONDITIONS: ConditionDef<MtlrViewpointContext>[] = [
  {
    key: "always", label: "条件なし（対象の人すべてに出す）",
    description: "数字に関係なく、対象（全員・新メンバーなど）に当てはまる人に出します。心構えや見方のメモに向いています。",
    test: () => true,
  },
  {
    key: "four_items_gap", label: "自分で積める4項目（出席・リファーラル・1to1・CEU）が満点に届いていない",
    description: "4項目の満点は合計65点です。足りない点数が、指定した点数以上の人に出します。",
    threshold: T_GAP4,
    test: (c, t) => c.gap4 >= th(T_GAP4, t),
  },
  {
    key: "four_items_done", label: "4項目（出席・リファーラル・1to1・CEU）がすべて満点",
    description: "自分の努力でできる4項目が、そろって満点の人に出します。",
    test: (c) => c.gap4 === 0,
  },
  {
    key: "four_done_visitors_low", label: "4項目が満点で、ビジターが少ない",
    description: "4項目が満点で、6か月のビジターが指定した名数以下の人に出します。「次の一手はビジター」の声かけ向けです。",
    threshold: T_VISITORS,
    test: (c, t) => c.gap4 === 0 && c.raw.visitors <= th(T_VISITORS, t),
  },
  {
    key: "attendance_not_full", label: "出席が満点に届いていない",
    description: "出席率が96%未満（欠席がある）の人に出します。",
    test: (c) => c.b.categories.attendance.points < c.b.categories.attendance.max,
  },
  {
    key: "referrals_not_full", label: "リファーラルが満点に届いていない",
    description: "渡したリファーラルが、週1.25件のペースに届いていない人に出します。",
    test: (c) => c.b.categories.referrals.points < c.b.categories.referrals.max,
  },
  {
    key: "ceu_not_full", label: "CEUが満点に届いていない",
    description: "CEUが、週0.5を超えるペースに届いていない人に出します。",
    test: (c) => c.b.categories.ceu.points < c.b.categories.ceu.max,
  },
  {
    key: "visitors_zero", label: "ビジターが0名（6か月）",
    description: "直近6か月のビジター招待が0名の人に出します。",
    test: (c) => c.raw.visitors === 0,
  },
  {
    key: "visitors_zero_streak", label: "ビジターが0名の月が続いている",
    description: "月ごとのレポートで、ビジターが0名のままの月が、指定した回数以上続いている人に出します。",
    threshold: T_STREAK,
    test: (c, t) => {
      const n = th(T_STREAK, t);
      return c.history.length >= n && c.history.slice(-n).every((h) => h.raw.visitors === 0);
    },
  },
  {
    key: "onetoone_not_converted", label: "1to1は満点なのに、リファーラルが伸びていない",
    description: "1to1が満点（週1回以上）で、リファーラルの点数が指定した点数以下の人に出します。1to1がリファーラルにつながっていない人への声かけ向けです。",
    threshold: T_REF_POINTS,
    test: (c, t) => c.b.categories.oneToOne.points >= c.b.categories.oneToOne.max && c.b.categories.referrals.points <= th(T_REF_POINTS, t),
  },
  {
    key: "ratio_low", label: "渡した数に比べて、もらった数が少ない（受与比が低い）",
    description: `受与比＝もらったリファーラル（内受＋外受）÷渡したリファーラル（内与＋外与）。目安は1.0です。渡した数が${RATIO_MIN_GIVEN}件以上の人だけを見ます（件数が少ないと、数字がぶれるため）。`,
    threshold: T_RATIO,
    test: (c, t) => c.given >= RATIO_MIN_GIVEN && c.ratio !== null && c.ratio < th(T_RATIO, t),
  },
  {
    key: "out_rate_below", label: "外与の割合が低い（内与に偏っている）",
    description: `外与率＝渡したリファーラルのうち、チャプター外への紹介（外与）の割合。渡した数が${OUT_RATE_MIN_GIVEN}件以上の人だけを見ます。`,
    threshold: T_OUT_RATE,
    test: (c, t) => c.given >= OUT_RATE_MIN_GIVEN && c.raw.refOutRate < th(T_OUT_RATE, t),
  },
];

export const MTLR_VARS: VarDef[] = [
  { key: "score", label: "スコア（点）", example: "61" },
  { key: "meetings", label: "定例会の回数", example: "19" },
  { key: "given", label: "渡したリファーラル（内与＋外与）", example: "27" },
  { key: "received", label: "もらったリファーラル（内受＋外受）", example: "42" },
  { key: "ratio", label: "受与比（もらった÷渡した）", example: "1.56" },
  { key: "outRate", label: "外与率（%）", example: "81" },
  { key: "weeklyReferrals", label: "リファーラル（週あたり）", example: "1.14" },
  { key: "weeklyOneToOne", label: "1to1（週あたり）", example: "1.05" },
  { key: "weeklyCeu", label: "CEU（週あたり）", example: "0.45" },
  { key: "visitors", label: "ビジター（6か月）", example: "0" },
  { key: "score4", label: "4項目（出席・リファーラル・1to1・CEU）の合計点", example: "55" },
  { key: "gap4", label: "4項目の満点（65点）まで、あと何点", example: "10" },
  { key: "scoreAfter4", label: "4項目が満点になったときのスコア（ほかは今のまま）", example: "71" },
  { key: "scoreAfterVisitor", label: "ビジターを1名迎えられたときのスコア", example: "66" },
];

function mtlrVars(c: MtlrViewpointContext): Record<string, string> {
  const m = Math.max(c.b.meetings, 1);
  const w = (n: number) => (n / m).toFixed(2);
  return {
    score: String(c.raw.score),
    meetings: String(c.b.meetings),
    given: String(c.given),
    received: String(c.received),
    ratio: c.ratio === null ? "-" : c.ratio.toFixed(2),
    outRate: String(c.raw.refOutRate),
    weeklyReferrals: w(c.given),
    weeklyOneToOne: w(c.raw.oneToOne),
    weeklyCeu: w(c.raw.ceu),
    visitors: String(c.raw.visitors),
    score4: String(c.score4),
    gap4: String(c.gap4),
    scoreAfter4: String(Math.min(100, c.raw.score + c.gap4)),
    scoreAfterVisitor: String(Math.min(100, c.raw.score + (c.raw.visitors < 5 ? 5 : 0))),
  };
}

// ---------------- トレーニング ----------------

/** トレーニングの観点を判定するための、1人ぶんの材料 */
export type TrainingViewpointInput = {
  cells: TrainingCells;
  /** 入会からの月数（入会日が分からなければ null） */
  months: number | null;
  /** 運営・リーダー向けの講座をおすすめする人か */
  leader: boolean;
};

export type TrainingViewpointContext = {
  /** 入会1年未満 */
  first: boolean;
  months: number | null;
  journeyTaken: number;
  journeyTotal: number;
  /** 基本の講座の受講率（%） */
  journeyRate: number;
  /** 入会初期の推奨期間を過ぎて、まだ受けていない講座の数（入会1年未満の人だけ） */
  overdue: number;
  cells: TrainingCells;
  leader: boolean;
};

export function buildTrainingContext(input: TrainingViewpointInput): TrainingViewpointContext {
  const first = input.months !== null && input.months < 12;
  const journeyTaken = JOURNEY_KEYS.filter((k) => isTaken(input.cells[k])).length;
  let overdue = 0;
  if (first && input.months !== null) {
    for (const k of FOCUS_KEYS) {
      if (focusState(TRAINING_BY_KEY[k], isTaken(input.cells[k]), input.months) === "overdue") overdue++;
    }
  }
  return {
    first, months: input.months, journeyTaken, journeyTotal: JOURNEY_KEYS.length,
    journeyRate: Math.round((journeyTaken / JOURNEY_KEYS.length) * 100),
    overdue, cells: input.cells, leader: input.leader,
  };
}

const T_RATE: ThresholdDef = { label: "基本の講座の受講率が", unit: "%未満", default: 60, min: 10, max: 100, step: 5 };
const T_OVERDUE: ThresholdDef = { label: "推奨期間を過ぎた講座が", unit: "講座以上", default: 1, min: 1, max: 10, step: 1 };
const T_FEW: ThresholdDef = { label: "基本の講座の受講済みが", unit: "講座以下", default: 3, min: 0, max: 14, step: 1 };

const notTaken = (c: TrainingViewpointContext, key: TrainingKey): boolean => !isTaken(c.cells[key]);

export const TRAINING_CONDITIONS: ConditionDef<TrainingViewpointContext>[] = [
  {
    key: "always", label: "条件なし（対象の人すべてに出す）",
    description: "受講状況に関係なく、対象（全員・入会1年未満など）に当てはまる人に出します。",
    test: () => true,
  },
  {
    key: "journey_rate_below", label: "基本の講座の受講率が低い",
    description: "基本の講座（メンバーズフォーラム・運営向けを除く）の受講率が、指定した%未満の人に出します。",
    threshold: T_RATE,
    test: (c, t) => c.journeyRate < th(T_RATE, t),
  },
  {
    key: "journey_taken_few", label: "基本の講座の受講済みが少ない",
    description: "基本の講座の受講済みが、指定した講座数以下の人に出します。",
    threshold: T_FEW,
    test: (c, t) => c.journeyTaken <= th(T_FEW, t),
  },
  {
    key: "overdue_exists", label: "推奨期間を過ぎた講座がある（入会1年未満）",
    description: "入会初期の推奨期間（2か月・6か月以内など）を過ぎて、まだ受けていない講座が、指定した数以上ある人に出します。",
    threshold: T_OVERDUE,
    test: (c, t) => c.overdue >= th(T_OVERDUE, t),
  },
  {
    key: "ks_1to1_referral_missing", label: "キースキルズの「1to1」または「リファーラル」が未受講",
    description: "1to1のやり方・リファーラルの出し方を学ぶ講座の、どちらかをまだ受けていない人に出します。",
    test: (c) => notTaken(c, "ks1to1") || notTaken(c, "ksReferral"),
  },
  {
    key: "chapter_missing", label: "「チャプター」講座が未受講",
    description: "ビジターの呼び方など、チャプターを育てる講座をまだ受けていない人に出します。",
    test: (c) => notTaken(c, "chapter"),
  },
  {
    key: "networking_missing", label: "「ネットワーキング」講座が未受講",
    description: "人脈を「知り合い止まり」で終わらせないための講座を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "networking"),
  },
  {
    key: "msp_missing", label: "「MSP」講座が未受講",
    description: "入会から60日以内の修了が必要な基礎プログラム（MSP）を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "msp"),
  },
  {
    key: "ms_addon_missing", label: "「MSアドオン」が未受講",
    description: "キースキルズの前に動画で学ぶ「MSアドオンプログラム」を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "msAddon"),
  },
  {
    key: "accelerator_missing", label: "「アクセラレータ」講座が未受講",
    description: "BNIを最大限に活用するマインドセットを学ぶ「メンバーアクセラレーター」を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "accelerator"),
  },
  {
    key: "tlt_missing", label: "「チームリーダーズ（TLT）」が未受講",
    description: "毎期、新しい期の開始前に全員が修了する決まりの「チームリーダーズトレーニング」を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "tlt"),
  },
  {
    key: "basic_missing", label: "「BNIベーシック」が未受講",
    description: "BNIの理念とリファーラルマーケティング全体を学ぶ「BNIベーシック」を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "basic"),
  },
  {
    key: "ks_weekly_missing", label: "キースキルズの「ウィークリープレゼンテーション」が未受講",
    description: "30秒の毎週のプレゼンを磨く講座を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "ksWeekly"),
  },
  {
    key: "ks_main_missing", label: "キースキルズの「メインプレゼンテーション」が未受講",
    description: "メインプレゼンを磨く講座を、まだ受けていない人に出します。",
    test: (c) => notTaken(c, "ksMain"),
  },
  {
    key: "leader_track", label: "運営・リーダー向けの講座のおすすめ対象",
    description: "BNI経験2年以上で、最新のMTLRがグリーンの人（自動で決まる、運営・リーダー向けの講座のおすすめ対象）に出します。",
    test: (c) => c.leader,
  },
];

export const TRAINING_VARS: VarDef[] = [
  { key: "months", label: "入会からの月数", example: "8" },
  { key: "journeyTaken", label: "基本の講座の受講済み数", example: "5" },
  { key: "journeyTotal", label: "基本の講座の数", example: "11" },
  { key: "journeyRate", label: "基本の講座の受講率（%）", example: "45" },
  { key: "overdueCount", label: "推奨期間を過ぎた講座の数", example: "2" },
];

function trainingVars(c: TrainingViewpointContext): Record<string, string> {
  return {
    months: c.months === null ? "-" : String(c.months),
    journeyTaken: String(c.journeyTaken),
    journeyTotal: String(c.journeyTotal),
    journeyRate: String(c.journeyRate),
    overdueCount: String(c.overdue),
  };
}

// ---------------- 共通 ----------------

export function conditionsOf(domain: AdviceDomain): ConditionDef<never>[] {
  return (domain === "mtlr" ? MTLR_CONDITIONS : TRAINING_CONDITIONS) as unknown as ConditionDef<never>[];
}

export function varsOf(domain: AdviceDomain): VarDef[] {
  return domain === "mtlr" ? MTLR_VARS : TRAINING_VARS;
}

export function isValidCondition(domain: AdviceDomain, key: string): boolean {
  return conditionsOf(domain).some((c) => c.key === key);
}

/** 本文の {score} などを、その人の数字に置き換える。知らない {…} は、そのまま残す */
export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => (key in vars ? vars[key] : whole));
}

function passesTarget(target: ViewpointTarget, isNew: boolean): boolean {
  return target === "all" || (target === "new" ? isNew : !isNew);
}

/** 「見せる相手」で絞る。管理画面（admin=true）は全部、本人向けは visibility=member だけ */
export function visibleViewpoints(list: AdviceViewpoint[], domain: AdviceDomain, admin: boolean): AdviceViewpoint[] {
  return list
    .filter((v) => v.domain === domain && v.enabled && (admin || v.visibility === "member"))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function mtlrViewpointMatches(vp: AdviceViewpoint, ctx: MtlrViewpointContext): boolean {
  if (!passesTarget(vp.target, ctx.isNew)) return false;
  if (vp.scoreMin !== null && ctx.raw.score < vp.scoreMin) return false;
  if (vp.scoreMax !== null && ctx.raw.score >= vp.scoreMax) return false;
  const def = MTLR_CONDITIONS.find((c) => c.key === vp.condition);
  return !!def && def.test(ctx, vp.threshold);
}

export function trainingViewpointMatches(vp: AdviceViewpoint, ctx: TrainingViewpointContext): boolean {
  if (!passesTarget(vp.target, ctx.first)) return false;
  const def = TRAINING_CONDITIONS.find((c) => c.key === vp.condition);
  return !!def && def.test(ctx, vp.threshold);
}

function toItem(vp: AdviceViewpoint, vars: Record<string, string>): AdviceItem {
  return {
    kind: vp.kind, icon: vp.icon || "💡",
    title: renderTemplate(vp.title, vars), body: renderTemplate(vp.body, vars),
    adminOnly: vp.visibility === "admin", viewpointId: vp.id,
  };
}

/** MTLRのアドバイスに、アドバイス観点から出るアドバイスを足す（基本のアドバイスの後ろに、観点の並び順で並ぶ） */
export function applyMtlrViewpoints(advice: MemberAdvice, input: MtlrViewpointInput, viewpoints: AdviceViewpoint[], admin: boolean): MemberAdvice {
  const ctx = buildMtlrContext(input);
  if (!ctx) return advice;
  const vars = mtlrVars(ctx);
  const extra = visibleViewpoints(viewpoints, "mtlr", admin).filter((v) => mtlrViewpointMatches(v, ctx)).map((v) => toItem(v, vars));
  if (extra.length === 0) return advice;
  // 「見方のメモ」（info）は、基本のアドバイスの最後に置いたまま、観点のinfoはその前に入れる
  return { summary: advice.summary, items: [...advice.items, ...extra] };
}

/** トレーニングのアドバイス観点から出るアドバイス */
export function trainingViewpointItems(input: TrainingViewpointInput, viewpoints: AdviceViewpoint[], admin: boolean): AdviceItem[] {
  const ctx = buildTrainingContext(input);
  const vars = trainingVars(ctx);
  return visibleViewpoints(viewpoints, "training", admin).filter((v) => trainingViewpointMatches(v, ctx)).map((v) => toItem(v, vars));
}

/** 編集画面のプレビュー用に、差し込みの例の数字を並べる */
export function sampleVars(domain: AdviceDomain): Record<string, string> {
  return Object.fromEntries(varsOf(domain).map((v) => [v.key, v.example]));
}

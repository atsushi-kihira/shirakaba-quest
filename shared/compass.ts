// =============================================================
// 「私の羅針盤」（自分のつながりと次の一手をまとめる画面）の共通の型
//   ・facts は、記録を数えた結果（開くたびに作る。AIは使わない）
//   ・analysis は、AIの提案（本人がボタンを押したときだけ作り、保存しておく）
// =============================================================
import type { MtlrColor } from "./mtlr.ts";

/** 1日にAIの分析を作り直せる回数（日本時間の日付で数える） */
export const COMPASS_DAILY_LIMIT = 3;

export type CompassPersonRef = { kind: "member" | "contact"; id: string; name: string };

/** つながりの地図の1人 */
export type CompassNode = CompassPersonRef & {
  /** 職種・専門分野（短い言葉） */
  label: string;
  /** 1to1をした回数 */
  count: number;
  /** 最後に1to1をした日時（unix秒） */
  lastAt: number | null;
  /** 相手が紹介してほしい人・こと（自分が取り込んだ資料か、相手が公開している自己紹介シート） */
  wanted: string;
  /** 相手の専門・事業 */
  expertise: string;
};

export type CompassMtlrItem = {
  key: string;
  label: string;
  color: MtlrColor;
  points: number;
  max: number;
  /** 次の段に届くために必要なこと（満点なら null） */
  next: string | null;
};

export type CompassFacts = {
  stats: { partners6m: number; deep: number; contacts: number; openReferrals: number };
  network: CompassNode[];
  /** しばらく1to1をしていない人 */
  reconnect: CompassNode[];
  /** 業種ごとの、つながりの人数（自分が1to1をしたメンバーと、外部人脈） */
  industries: { key: string; label: string; count: number }[];
  mtlr: { ym: string; score: number; color: MtlrColor; items: CompassMtlrItem[] } | null;
  training: { ym: string; taken: number; total: number; untaken: { key: string; label: string }[] } | null;
  /** 分析の材料がどのくらいあるか */
  materials: { selfSheet: boolean; skills: number; memos: number; sheets: number; eggs: number };
};

export type CompassActionType = "oneonone" | "referral" | "visitor" | "other";

export type CompassTheme = {
  emoji: string;
  title: string;
  /** 始めやすさ（3 = すぐ始められる） */
  readiness: 1 | 2 | 3;
  readinessNote: string;
  people: CompassPersonRef[];
  target: string;
  offer: string;
  firstStep: string;
  evidence: string;
};

export type CompassAnalysis = {
  headline: string;
  summary: string;
  venn: { can: string[]; wanted: string[]; together: string[]; center: string };
  actions: { title: string; reason: string; type: CompassActionType; person: CompassPersonRef | null }[];
  themes: CompassTheme[];
  roadmap: { themeTitle: string; steps: { when: string; text: string; note: string }[] } | null;
  team: {
    theme: string;
    myRole: string;
    members: { person: CompassPersonRef; role: string }[];
    missing: { industry: string; reason: string }[];
  } | null;
  industries: { name: string; reason: string; howToFind: string; person: CompassPersonRef | null }[];
  mtlr: { key: string; effect: string }[];
  training: { key: string; effect: string }[];
  skills: { name: string; useScene: string; partner: string }[];
};

export type CompassState = {
  facts: CompassFacts;
  analysis: CompassAnalysis | null;
  /** 保存している分析を作った日時（unix秒） */
  generatedAt: number | null;
  status: "none" | "running" | "done" | "error";
  remainingToday: number;
  /** 前回の分析で、1to1メモと取り込んだ資料を使ったか */
  useMemos: boolean;
};

// =============================================================
// 管理画面「トレーニングレポート」— 取り込み済みデータの取得と、画面共通の計算
// =============================================================
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { buildTrainingContext, trainingViewpointMatches, type AdviceViewpoint } from "@shared/advice-viewpoints";
import {
  FOCUS_KEYS, TRAINING_BY_KEY, TRAINING_KEYS, cellStatus, focusState, isFirstYear, isTaken, tenureMonths,
  type CellStatus, type FocusState, type TrainingCells, type TrainingKey,
} from "@shared/training";

export type TrainingRowData = {
  personKey: string;
  displayName: string;
  rawName: string;
  memberId: string | null;
  printedCount: number | null;
  cells: TrainingCells;
};

export type TrainingReportData = {
  id: string;
  ym: string;
  periodFrom: string;
  periodTo: string;
  sourceFilename: string;
  importedAt: number;
  printed: { headcount: number; total: number; rate: number } | null;
  rows: TrainingRowData[];
};

export type TrainingMemberLite = { id: string; name: string; emoji: string; bgColor: string; status: string; joinedDate: string | null };

export type TrainingAll = {
  reports: TrainingReportData[];
  members: TrainingMemberLite[];
  /** 管理者が手でひも付けた結果（memberId が null のものは「メンバーではない」） */
  links: { personKey: string; memberId: string | null }[];
  /** 運営・リーダー向けの講座をおすすめする人（BNI経験2年以上で、最新のメンバートラフィックライトレポートがグリーン。サーバーが自動で決める） */
  leaderKeys: string[];
  settings: { key: string; url: string }[];
};

export const TRAINING_QUERY_KEY = ["admin", "training", "all"] as const;

export function useTrainingData() {
  return useQuery({
    queryKey: TRAINING_QUERY_KEY,
    queryFn: async () => (await api.get<{ data: TrainingAll }>("/admin/training/all")).data,
    staleTime: 30_000,
  });
}

/** 画面で何度も使う、引き当て用の表 */
export type TrainingLookups = {
  memberById: Map<string, TrainingMemberLite>;
  leaderKeys: Set<string>;
  urlByKey: Map<string, string>;
};

export function useTrainingLookups(data: TrainingAll): TrainingLookups {
  return useMemo(() => ({
    memberById: new Map(data.members.map((m) => [m.id, m])),
    leaderKeys: new Set(data.leaderKeys),
    urlByKey: new Map(data.settings.filter((s) => s.url).map((s) => [s.key, s.url])),
  }), [data.members, data.leaderKeys, data.settings]);
}

/** その月のレポート時点での、入会からの月数（入会日が分からなければ null） */
export function rowTenure(row: TrainingRowData, report: TrainingReportData, lookups: TrainingLookups): number | null {
  const joined = row.memberId ? lookups.memberById.get(row.memberId)?.joinedDate ?? null : null;
  return tenureMonths(joined, report.periodTo);
}

/** 同じ人・同じ講座の、それより前の月のセルの値（古い順） */
export function earlierValues(reports: TrainingReportData[], reportIndex: number, personKey: string, key: TrainingKey): string[] {
  const out: string[] = [];
  for (let i = 0; i < reportIndex; i++) {
    const r = reports[i].rows.find((x) => x.personKey === personKey);
    if (r) out.push(r.cells[key]);
  }
  return out;
}

export type RowEvaluation = {
  months: number | null;
  statuses: Record<TrainingKey, CellStatus>;
};

/** 1人ぶんの、全講座の状態（入会1年未満か・過去の取り込みに記録があるか、を踏まえる） */
export function evaluateRow(row: TrainingRowData, reports: TrainingReportData[], reportIndex: number, lookups: TrainingLookups): RowEvaluation {
  const months = rowTenure(row, reports[reportIndex], lookups);
  const statuses = {} as Record<TrainingKey, CellStatus>;
  for (const k of TRAINING_KEYS) {
    statuses[k] = cellStatus(row.cells[k], months, earlierValues(reports, reportIndex, row.personKey, k));
  }
  return { months, statuses };
}

export type FocusItem = { key: TrainingKey; state: FocusState };

/** 入会1年未満の人の、推奨期間のある講座の状態 */
export function focusItems(row: TrainingRowData, months: number): FocusItem[] {
  const items: FocusItem[] = [];
  for (const k of FOCUS_KEYS) {
    const state = focusState(TRAINING_BY_KEY[k], isTaken(row.cells[k]), months);
    if (state) items.push({ key: k, state });
  }
  return items;
}

export { isFirstYear };

/** "2026-01-30" → "26/1/30"（レポートの表記） */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${y.slice(2)}/${Number(m)}/${Number(d)}`;
}

/** "2026-10" → "26/10"（グラフの横軸用） */
export function ymShort(ym: string): string {
  const [y, m] = ym.split("-");
  return `${y.slice(2)}/${Number(m)}`;
}

export const FOCUS_STATE_LABEL: Record<FocusState, string> = {
  done: "受講済み", due: "いま受ける時期", overdue: "推奨期間を過ぎています", upcoming: "受ける時期はこれから",
};
/** 状態ごとの色（既存の信号色のクラス）。upcoming は色なし */
export const FOCUS_STATE_CLASS: Record<FocusState, string> = {
  done: "mtlr-green", due: "mtlr-yellow", overdue: "mtlr-red", upcoming: "",
};

/** 最新のレポートで、その観点に当てはまる人数を数える関数（アドバイス観点の画面用） */
export function trainingViewpointCounter(reports: TrainingReportData[], lookups: TrainingLookups): ((vp: AdviceViewpoint) => { matched: number; total: number }) | null {
  const report = reports[reports.length - 1];
  if (!report) return null;
  const contexts = report.rows.map((row) => buildTrainingContext({ cells: row.cells, months: rowTenure(row, report, lookups), leader: lookups.leaderKeys.has(row.personKey) }));
  return (vp) => ({ matched: contexts.filter((c) => trainingViewpointMatches(vp, c)).length, total: contexts.length });
}

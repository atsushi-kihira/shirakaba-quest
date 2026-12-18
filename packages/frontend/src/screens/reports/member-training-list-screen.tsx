// =============================================================
// メンバー向け — トレーニングレポート（全員の一覧）
//   ・「受講状況の表」… 月ごとの受講状況の表（全員ぶん）を、メンバーなら誰でも見られる。
//   ・「チャプター分析」… チャプターの受講率・新しく受講された件数・講座ごとの受講率の推移。「メンバーごとの推移」は、自分の分だけ。
//   各人の詳細（受講状況・おすすめ）が見られるのは自分の分だけ。自分の名前を押すと、自分の詳細（マイページ側）へ進む。
//   データの取り込み・管理は、ここには出さない（管理画面だけ）。
// =============================================================
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import type { CellStatus, TrainingCells, TrainingKey } from "@shared/training";
import { TrainingSummary, TrainingTable } from "@/screens/admin/_training-table";
import { TrainingTrend } from "@/screens/admin/_training-trend";
import type { RowEvaluation, TrainingLookups, TrainingReportData, TrainingRowData } from "@/screens/admin/_training-shared";
import { ReportMonthPicker } from "./_report-month-picker";

type TrainingListResponse = {
  yms: string[];
  urls: Record<string, string>;
  report: {
    ym: string; periodFrom: string; periodTo: string;
    rows: { personKey: string; displayName: string; isMe: boolean; cells: TrainingCells; statuses: Record<TrainingKey, CellStatus> }[];
  } | null;
};

type TrainingAllResponse = {
  urls: Record<string, string>;
  reports: { ym: string; periodFrom: string; periodTo: string; rows: { personKey: string; displayName: string; isMe: boolean; cells: TrainingCells }[] }[];
};

type Tab = "table" | "trend";
const TABS: { key: Tab; label: string }[] = [
  { key: "table", label: "📋 受講状況の表" },
  { key: "trend", label: "📈 チャプター分析" },
];

export function MemberTrainingListScreen() {
  const [params, setParams] = useSearchParams();
  const ymParam = params.get("ym") ?? "";
  const tab: Tab = params.get("tab") === "trend" ? "trend" : "table";
  function update(next: { tab?: Tab; ym?: string }) {
    const p = new URLSearchParams(params);
    if (next.tab) p.set("tab", next.tab);
    if (next.ym) p.set("ym", next.ym);
    setParams(p, { replace: true });
  }
  // 「推移」用：全部の月の受講の記録（推移のタブを開いたときだけ読み込む）。他の人の名前は届かない
  const all = useQuery({
    queryKey: ["report-lists", "training", "all"],
    enabled: tab === "trend",
    queryFn: async () => (await api.get<{ data: TrainingAllResponse }>("/report-lists/training/all")).data,
    staleTime: 60_000,
  });
  const trend = useMemo(() => {
    if (!all.data || all.data.reports.length === 0) return null;
    const reports: TrainingReportData[] = all.data.reports.map((r) => ({
      id: r.ym, ym: r.ym, periodFrom: r.periodFrom, periodTo: r.periodTo, sourceFilename: "", importedAt: 0, printed: null,
      rows: r.rows.map((x): TrainingRowData => ({ personKey: x.personKey, displayName: x.displayName, rawName: "", memberId: null, printedCount: null, cells: x.cells })),
    }));
    const lookups: TrainingLookups = { memberById: new Map(), leaderKeys: new Set(), urlByKey: new Map(Object.entries(all.data.urls)) };
    return { reports, lookups };
  }, [all.data]);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["report-lists", "training", ymParam],
    queryFn: async () => (await api.get<{ data: TrainingListResponse }>(`/report-lists/training${ymParam ? `?ym=${encodeURIComponent(ymParam)}` : ""}`)).data,
    staleTime: 60_000,
  });

  // 表の部品（管理画面と共通）に渡せる形にする。受講の状態は、サーバーが計算したものを使う（他の人の入会日などは届かない）
  const prepared = useMemo(() => {
    if (!data?.report) return null;
    const rep = data.report;
    const report: TrainingReportData = {
      id: rep.ym, ym: rep.ym, periodFrom: rep.periodFrom, periodTo: rep.periodTo, sourceFilename: "", importedAt: 0, printed: null,
      rows: rep.rows.map((r): TrainingRowData => ({ personKey: r.personKey, displayName: r.displayName, rawName: "", memberId: null, printedCount: null, cells: r.cells })),
    };
    const evalByKey = new Map<string, RowEvaluation>(rep.rows.map((r) => [r.personKey, { months: null, statuses: r.statuses }]));
    const lookups: TrainingLookups = { memberById: new Map(), leaderKeys: new Set(), urlByKey: new Map(Object.entries(data.urls)) };
    return { report, evalByKey, lookups };
  }, [data]);

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 pb-24 space-y-4">
      <Link to="/me" className="inline-flex items-center gap-1.5 text-sm" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={16} />マイページに戻る
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold mb-1" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>🎓 トレーニングレポート（一覧）</h1>
          <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            チャプター全員の、月ごとの受講状況の一覧と、受講率の推移です。各人の受講状況の詳細やおすすめの講座、メンバーごとの推移が見られるのは、あなた自身の分だけです。
          </p>
        </div>
        {tab === "table" && data && data.yms.length > 0 && prepared && (
          <ReportMonthPicker yms={data.yms} ym={prepared.report.ym} onChange={(ym) => update({ ym })} />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => update({ tab: t.key })}
            className="px-4 py-2 rounded-xl text-sm font-medium transition"
            style={{ background: tab === t.key ? "var(--color-ink-800)" : "var(--color-paper-50)", color: tab === t.key ? "white" : "var(--color-ink-700)", border: "1px solid var(--color-paper-300)" }}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "trend" ? (
        all.isLoading ? (
          <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
        ) : all.isError ? (
          <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
        ) : !trend ? (
          <div className="card-paper p-8 text-center text-sm" style={{ color: "var(--color-ink-600)" }}>
            まだレポートが取り込まれていません。運営が取り込むと、ここに表示されます。
          </div>
        ) : (
          <TrainingTrend reports={trend.reports} lookups={trend.lookups} selfOnly />
        )
      ) : isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : !prepared ? (
        <div className="card-paper p-8 text-center text-sm" style={{ color: "var(--color-ink-600)" }}>
          まだレポートが取り込まれていません。運営が取り込むと、ここに表示されます。
        </div>
      ) : (
        <div className="space-y-4">
          <TrainingSummary report={prepared.report} />
          <TrainingTable key={prepared.report.ym} reports={[prepared.report]} reportIndex={0} lookups={prepared.lookups}
            selectedPersonKey="me" evaluate={(row) => prepared.evalByKey.get(row.personKey) as RowEvaluation}
            rowHref={(row) => (row.personKey === "me" ? "/me/training" : null)} rowHrefTitle="あなたの受講状況とおすすめを見る" hidePersonNotes />
          <Link to="/me/training" className="inline-block text-sm underline" style={{ color: "var(--color-brand)" }}>🎓 自分の受講状況とおすすめを見る</Link>
        </div>
      )}
    </div>
  );
}

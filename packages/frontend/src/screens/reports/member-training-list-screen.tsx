// =============================================================
// メンバー向け — トレーニングレポート（全員の一覧）
//   月ごとの受講状況の表（全員ぶん）を、メンバーなら誰でも見られる。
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

export function MemberTrainingListScreen() {
  const [params, setParams] = useSearchParams();
  const ymParam = params.get("ym") ?? "";
  const { data, isLoading, isError } = useQuery({
    queryKey: ["report-lists", "training", ymParam],
    queryFn: async () => (await api.get<{ data: TrainingListResponse }>(`/report-lists/training${ymParam ? `?ym=${encodeURIComponent(ymParam)}` : ""}`)).data,
    staleTime: 60_000,
  });

  // 表の部品（管理画面と共通）に渡せる形にする。受講の状態は、サーバーが計算したものを使う（ほかの人の入会日などは届かない）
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
            チャプター全員の、月ごとの受講状況の一覧です。各人の受講状況の詳細やおすすめの講座が見られるのは、あなた自身の分だけです（表のあなたの名前を押すと開きます）。
          </p>
        </div>
        {data && data.yms.length > 0 && prepared && (
          <ReportMonthPicker yms={data.yms} ym={prepared.report.ym} onChange={(ym) => setParams({ ym }, { replace: true })} />
        )}
      </div>

      {isLoading ? (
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

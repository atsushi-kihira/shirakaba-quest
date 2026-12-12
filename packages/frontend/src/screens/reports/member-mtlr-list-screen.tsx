// =============================================================
// メンバー向け — メンバートラフィックライトレポート（全員の一覧）
//   ・「月ごとの表」… 全員ぶんの表を、メンバーなら誰でも見られる。
//   ・「チャプターの分析」… チャプター全体の平均・信号の人数・項目ごとの強みと弱みなど。（一人ひとりの「前回からの動き」は出さない）
//   各人の詳細（推移・アドバイス）が見られるのは自分の分だけ。自分の名前を押すと、自分の詳細（マイページ側）へ進む。
//   データの取り込み・管理は、ここには出さない（管理画面だけ）。
// =============================================================
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import type { MtlrRaw } from "@shared/mtlr";
import { MtlrTable } from "@/screens/admin/_stats-table";
import { MtlrChapterAnalysis } from "@/screens/admin/_stats-chapter";
import type { MtlrReportData } from "@/screens/admin/_stats-shared";
import { ReportMonthPicker } from "./_report-month-picker";

type MtlrListResponse = {
  yms: string[];
  report: {
    ym: string; periodFrom: string; periodTo: string; createdOn: string; standard: string;
    rows: { personKey: string; displayName: string; isMe: boolean; raw: MtlrRaw }[];
  } | null;
};

type MtlrAllResponse = { reports: NonNullable<MtlrListResponse["report"]>[] };

type Tab = "table" | "chapter";
const TABS: { key: Tab; label: string }[] = [
  { key: "table", label: "📋 月ごとの表" },
  { key: "chapter", label: "📊 チャプターの分析" },
];

const toRows = (rows: NonNullable<MtlrListResponse["report"]>["rows"]) =>
  rows.map((r) => ({ personKey: r.personKey, displayName: r.displayName, rawName: "", memberId: null, raw: r.raw }));
const myHref = (row: { personKey: string }) => (row.personKey === "me" ? "/me/stats" : null);

export function MemberMtlrListScreen() {
  const [params, setParams] = useSearchParams();
  const ymParam = params.get("ym") ?? "";
  const tab: Tab = params.get("tab") === "chapter" ? "chapter" : "table";
  function update(next: { tab?: Tab; ym?: string }) {
    const p = new URLSearchParams(params);
    if (next.tab) p.set("tab", next.tab);
    if (next.ym) p.set("ym", next.ym);
    setParams(p, { replace: true });
  }
  // 「チャプターの分析」用：全部の月の一覧（分析のタブを開いたときだけ読み込む）
  const all = useQuery({
    queryKey: ["report-lists", "mtlr", "all"],
    enabled: tab === "chapter",
    queryFn: async () => (await api.get<{ data: MtlrAllResponse }>("/report-lists/mtlr/all")).data,
    staleTime: 60_000,
  });
  const allReports: MtlrReportData[] = (all.data?.reports ?? []).map((r) => ({
    id: r.ym, ym: r.ym, periodFrom: r.periodFrom, periodTo: r.periodTo, createdOn: r.createdOn, standard: r.standard, sourceFilename: "", importedAt: 0, rows: toRows(r.rows),
  }));
  const { data, isLoading, isError } = useQuery({
    queryKey: ["report-lists", "mtlr", ymParam],
    queryFn: async () => (await api.get<{ data: MtlrListResponse }>(`/report-lists/mtlr${ymParam ? `?ym=${encodeURIComponent(ymParam)}` : ""}`)).data,
    staleTime: 60_000,
  });

  // 表の部品（管理画面と共通）に渡せる形にする。ほかの人の元の名前・メンバーIDは、サーバーから届かない
  const report: MtlrReportData | null = data?.report
    ? {
        id: data.report.ym, ym: data.report.ym, periodFrom: data.report.periodFrom, periodTo: data.report.periodTo,
        createdOn: data.report.createdOn, standard: data.report.standard, sourceFilename: "", importedAt: 0,
        rows: toRows(data.report.rows),
      }
    : null;

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 pb-24 space-y-4">
      <Link to="/me" className="inline-flex items-center gap-1.5 text-sm" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={16} />マイページに戻る
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold mb-1" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>🚦 メンバートラフィックライトレポート（一覧）</h1>
          <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            チャプター全員の、月ごとの一覧と、チャプター全体の分析です。各人の推移やアドバイスなどの詳細が見られるのは、あなた自身の分だけです（あなたの名前を押すと開きます）。
          </p>
        </div>
        {data && data.yms.length > 0 && report && (
          <ReportMonthPicker yms={data.yms} ym={report.ym} onChange={(ym) => update({ ym })} />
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

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : !report ? (
        <div className="card-paper p-8 text-center text-sm" style={{ color: "var(--color-ink-600)" }}>
          まだレポートが取り込まれていません。運営が取り込むと、ここに表示されます。
        </div>
      ) : tab === "chapter" ? (
        all.isLoading ? (
          <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
        ) : all.isError || allReports.length === 0 ? (
          <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
        ) : (
          <>
            <MtlrChapterAnalysis key={report.ym} reports={allReports} ym={report.ym} rowHref={myHref} rowHrefTitle="あなたの推移とアドバイスを見る" hideMovers />
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              チャプター全体の分析です。一人ひとりの推移やアドバイスの詳細が見られるのは、あなた自身の分だけです。
            </p>
          </>
        )
      ) : (
        <>
          <MtlrTable key={report.ym} report={report} highlightPersonKey="me"
            rowHref={myHref} rowHrefTitle="あなたの推移とアドバイスを見る" />
          <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            色は、MTLR新基準（2025年10月〜）の 緑・黄・赤・グレー です。数字は「直近6か月」の合計です。列のタイトルを押すと並び替えられます。
          </p>
          <Link to="/me/stats" className="inline-block text-sm underline" style={{ color: "var(--color-brand)" }}>📊 自分の推移とアドバイスを見る</Link>
        </>
      )}
    </div>
  );
}

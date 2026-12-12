// =============================================================
// メンバー向け — メンバートラフィックライトレポート（全員の一覧）
//   月ごとの一覧（全員ぶんの表）を、メンバーなら誰でも見られる。
//   各人の詳細（推移・アドバイス）が見られるのは自分の分だけ。自分の名前を押すと、自分の詳細（マイページ側）へ進む。
//   データの取り込み・管理は、ここには出さない（管理画面だけ）。
// =============================================================
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import type { MtlrRaw } from "@shared/mtlr";
import { MtlrTable } from "@/screens/admin/_stats-table";
import type { MtlrReportData } from "@/screens/admin/_stats-shared";
import { ReportMonthPicker } from "./_report-month-picker";

type MtlrListResponse = {
  yms: string[];
  report: {
    ym: string; periodFrom: string; periodTo: string; createdOn: string; standard: string;
    rows: { personKey: string; displayName: string; isMe: boolean; raw: MtlrRaw }[];
  } | null;
};

export function MemberMtlrListScreen() {
  const [params, setParams] = useSearchParams();
  const ymParam = params.get("ym") ?? "";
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
        rows: data.report.rows.map((r) => ({ personKey: r.personKey, displayName: r.displayName, rawName: "", memberId: null, raw: r.raw })),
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
            チャプター全員の、月ごとの一覧です。各人の推移やアドバイスなどの詳細が見られるのは、あなた自身の分だけです（表のあなたの名前を押すと開きます）。
          </p>
        </div>
        {data && data.yms.length > 0 && report && (
          <ReportMonthPicker yms={data.yms} ym={report.ym} onChange={(ym) => setParams({ ym }, { replace: true })} />
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : !report ? (
        <div className="card-paper p-8 text-center text-sm" style={{ color: "var(--color-ink-600)" }}>
          まだレポートが取り込まれていません。運営が取り込むと、ここに表示されます。
        </div>
      ) : (
        <>
          <MtlrTable key={report.ym} report={report} highlightPersonKey="me"
            rowHref={(row) => (row.personKey === "me" ? "/me/stats" : null)} rowHrefTitle="あなたの推移とアドバイスを見る" />
          <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            色は、MTLR新基準（2025年10月〜）の 緑・黄・赤・グレー です。数字は「直近6か月」の合計です。列のタイトルを押すと並び替えられます。
          </p>
          <Link to="/me/stats" className="inline-block text-sm underline" style={{ color: "var(--color-brand)" }}>📊 自分の推移とアドバイスを見る</Link>
        </>
      )}
    </div>
  );
}

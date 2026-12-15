// =============================================================
// マイページ — メンバートラフィックライトレポート（自分のデータと分析）
// チャプターのメンバートラフィックライトレポート（MTLR）の、自分の数字・推移グラフ・アドバイス。
// 見られるのは自分の数字だけ（他のメンバーの数字・順位は、サーバーから送られてこない）。
// =============================================================
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAdviceViewpoints } from "@/hooks/use-advice-viewpoints";
import { applyMtlrViewpoints } from "@shared/advice-viewpoints";
import { buildMemberAdvice, mtlrYmLabel, totalColor, type MtlrRaw } from "@shared/mtlr";
import { MtlrMemberAnalysis } from "@/screens/admin/_stats-member-view";
import { COLOR_CLASS } from "@/screens/admin/_stats-shared";

type MyStats = {
  linked: boolean;
  displayName: string;
  reports: {
    ym: string;
    periodFrom: string;
    periodTo: string;
    raw: MtlrRaw;
    chapter: { count: number; averageScore: number; maxMeetings: number; rank: number };
  }[];
};

export function MyStatsScreen() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["me", "reports", "stats"],
    queryFn: async () => (await api.get<{ data: MyStats }>("/me/reports/stats")).data,
    staleTime: 60_000,
  });

  const reports = useMemo(() => data?.reports ?? [], [data]);
  const viewpoints = useAdviceViewpoints("mtlr", false);
  const advice = useMemo(() => {
    if (reports.length === 0) return null;
    const last = reports[reports.length - 1];
    const points = reports.map((r) => ({ ym: r.ym, raw: r.raw }));
    const chapter = { rank: last.chapter.rank, count: last.chapter.count, averageScore: last.chapter.averageScore, maxMeetings: last.chapter.maxMeetings };
    return applyMtlrViewpoints(buildMemberAdvice(points, chapter), { history: points, chapter }, viewpoints, false);
  }, [reports, viewpoints]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 pb-24 space-y-5">
      <Link to="/me" className="inline-flex items-center gap-1.5 text-sm" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={16} />マイページに戻る
      </Link>

      <div>
        <h1 className="text-xl font-bold mb-1" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>📊 メンバートラフィックライトレポート</h1>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
          チャプターのメンバートラフィックライトレポートから、あなた自身の数字と、そこから読み取れることをまとめました。チャプター内での順位も分かります。ここで見られる推移やアドバイスなどの詳細は、あなた自身の分だけです。全員の月ごとの一覧は、「メンバートラフィックライトレポート（全員の一覧）」で見られます。
        </p>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : !data.linked ? (
        <div className="card-paper p-6 text-center">
          <p className="text-3xl mb-2">🌱</p>
          <p className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink-800)" }}>まだ、あなたのメンバートラフィックライトレポートのデータがありません</p>
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            メンバートラフィックライトレポートは、運営が毎月取り込んでいます。取り込まれると、ここに自動で表示されます。
            すでに取り込まれているはずなのに表示されないときは、レポートの名前とアプリに登録した名前が違っている可能性があります。運営にお知らせください。
          </p>
        </div>
      ) : (
        <>
          <div className="card-paper p-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex-1 min-w-[10rem]">
              <p className="text-lg font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{data.displayName} さん</p>
              <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>
                {reports.length}か月分の記録（{mtlrYmLabel(reports[0].ym)}〜{mtlrYmLabel(reports[reports.length - 1].ym)}）
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-center">
                <div className={`rounded-2xl px-5 py-2 text-3xl font-bold tabular-nums ${COLOR_CLASS[totalColor(reports[reports.length - 1].raw.score)]}`} style={{ color: "var(--color-ink-900)" }}>
                  {reports[reports.length - 1].raw.score}
                </div>
                <div className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>{mtlrYmLabel(reports[reports.length - 1].ym)}末のスコア</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold tabular-nums" style={{ color: "var(--color-ink-900)" }}>{reports[reports.length - 1].chapter.rank}<span className="text-sm font-medium">位</span></div>
                <div className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>{reports[reports.length - 1].chapter.count}人中</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold tabular-nums" style={{ color: "var(--color-ink-700)" }}>{reports[reports.length - 1].chapter.averageScore.toFixed(1)}</div>
                <div className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>チャプターの平均</div>
              </div>
            </div>
          </div>

          <MtlrMemberAnalysis
            name={data.displayName}
            points={reports.map((r) => ({ ym: r.ym, periodFrom: r.periodFrom, periodTo: r.periodTo, raw: r.raw }))}
            chapterAvg={reports.map((r) => Math.round(r.chapter.averageScore * 10) / 10)}
            advice={advice}
          />
        </>
      )}
    </div>
  );
}

// =============================================================
// マイページ — トレーニングレポート（自分の受講状況とおすすめ）
// BNIのトレーニングレポートの、自分の受講状況・次におすすめの講座・受講済数の推移。
// 見せ方は管理画面と同じ部品（TrainingMemberPanel・TrainingTable）をそのまま使う。管理画面の表示を変えると、ここも変わる。
// 詳細が見られるのは自分の行だけ（他のメンバーの詳細は、サーバーから送られてこない。月ごとの全員の一覧は、別の画面 /reports/training）。
// =============================================================
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import type { TrainingCells, TrainingKey } from "@shared/training";
import { useAuthStore } from "@/stores/auth-store";
import { TrainingMemberPanel } from "@/screens/admin/_training-member";
import { TrainingTable } from "@/screens/admin/_training-table";
import type { TrainingLookups, TrainingMemberLite, TrainingReportData } from "@/screens/admin/_training-shared";

type MyTraining = {
  linked: boolean;
  displayName: string;
  joinedDate: string | null;
  leaderTrack: boolean;
  urls: Record<string, string>;
  reports: {
    ym: string;
    periodFrom: string;
    periodTo: string;
    cells: TrainingCells;
    chapter: { count: number; rank: number; rateAll: number; rateJourney: number; perTraining: Record<TrainingKey, number> };
  }[];
};

const ME = "me";

export function MyTrainingScreen() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["me", "reports", "training"],
    queryFn: async () => (await api.get<{ data: MyTraining }>("/me/reports/training")).data,
    staleTime: 60_000,
  });

  return (
    <div className="max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 pb-24 space-y-5">
      <Link to="/me" className="inline-flex items-center gap-1.5 text-sm" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={16} />マイページに戻る
      </Link>

      <div>
        <h1 className="text-xl font-bold mb-1" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>🎓 トレーニングレポート</h1>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
          BNIのトレーニングレポートから、あなたの受講状況と、次におすすめの講座をまとめました。チャプター内での順位も分かります。ここで見られる詳細は、あなた自身の分だけです。全員の月ごとの一覧は、「トレーニングレポート（全員の一覧）」で見られます。表示は、運営が見ている画面と同じ形です。
        </p>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : !data.linked ? (
        <div className="card-paper p-6 text-center">
          <p className="text-3xl mb-2">🌱</p>
          <p className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink-800)" }}>まだ、あなたのトレーニングレポートのデータがありません</p>
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            トレーニングレポートは、運営が毎月取り込んでいます。取り込まれると、ここに自動で表示されます。
            すでに取り込まれているはずなのに表示されないときは、レポートの名前とアプリに登録した名前が違っている可能性があります。運営にお知らせください。
          </p>
        </div>
      ) : (
        <MyTrainingBody data={data} />
      )}
    </div>
  );
}

function MyTrainingBody({ data }: { data: MyTraining }) {
  const { user } = useAuthStore();

  // 管理画面と同じ部品に渡せるよう、自分の行だけの「レポート」の形にそろえる
  const { reports, lookups } = useMemo(() => {
    const reports: TrainingReportData[] = data.reports.map((r) => ({
      id: r.ym, ym: r.ym, periodFrom: r.periodFrom, periodTo: r.periodTo, sourceFilename: "", importedAt: 0, printed: null,
      rows: [{ personKey: ME, displayName: data.displayName, rawName: data.displayName, memberId: ME, printedCount: null, cells: r.cells }],
    }));
    const me: TrainingMemberLite = { id: ME, name: data.displayName, emoji: user?.emoji ?? "🙂", bgColor: "", status: "active", joinedDate: data.joinedDate };
    const lookups: TrainingLookups = {
      memberById: new Map([[ME, me]]),
      leaderKeys: new Set(data.leaderTrack ? [ME] : []),
      urlByKey: new Map(Object.entries(data.urls)),
    };
    return { reports, lookups };
  }, [data, user?.emoji]);

  const idx = reports.length - 1;
  const chapter = data.reports[idx].chapter;

  return (
    <>
      <p className="text-xs" style={{ color: "var(--color-ink-600)" }}>
        チャプター内の順位：<b style={{ color: "var(--color-ink-900)" }}>{chapter.rank}位</b>（{chapter.count}人中・受講済みの数順）
        &emsp;／&emsp;チャプター全体の受講率：{chapter.rateAll}%
      </p>
      <TrainingMemberPanel reports={reports} reportIndex={idx} personKey={ME} lookups={lookups} self />
      <TrainingTable reports={reports} reportIndex={idx} lookups={lookups} selectedPersonKey={null} single />
    </>
  );
}

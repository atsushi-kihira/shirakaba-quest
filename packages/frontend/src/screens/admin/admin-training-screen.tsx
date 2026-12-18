// =============================================================
// 管理画面 — トレーニングレポート
// BNIの年間のトレーニング受講状況レポートを毎月取り込み、表の確認・入会初期の推奨期間のフォーカス・受講率の推移を見られる。
// 当面は管理者だけの機能。
// =============================================================
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { mtlrYmLabel } from "@shared/mtlr";
import { useIsStatsAdmin } from "./_stats-shared";
import { TrainingFocus } from "./_training-focus";
import { TrainingImportPanel } from "./_training-import";
import { TrainingLeaderPanel, TrainingLinkPanel, TrainingLinkSettings, TrainingReportList } from "./_training-manage";
import { TrainingMemberPanel } from "./_training-member";
import { trainingViewpointCounter, useTrainingData, useTrainingLookups } from "./_training-shared";
import { AdviceViewpointsManager } from "./_advice-viewpoints-manager";
import { TrainingSummary, TrainingTable } from "./_training-table";
import { TrainingTrend } from "./_training-trend";

type Tab = "table" | "focus" | "trend" | "advice" | "import";
const TABS: { key: Tab; label: string }[] = [
  { key: "table", label: "📋 受講状況の表" },
  { key: "focus", label: "🎯 入会初期のフォーカス" },
  { key: "trend", label: "📈 チャプター分析" },
  { key: "advice", label: "💡 アドバイス観点" },
  { key: "import", label: "📥 取り込み・管理" },
];

export function AdminTrainingScreen() {
  const { data, isLoading, isError } = useTrainingData();
  const statsAdmin = useIsStatsAdmin();
  const [params, setParams] = useSearchParams();
  const [pick, setPick] = useState<{ ym: string; personKey: string } | null>(null);

  const emptyData = useMemo(() => ({ reports: [], members: [], links: [], leaderKeys: [], settings: [] }), []);
  const lookups = useTrainingLookups(data ?? emptyData);

  const reports = useMemo(() => data?.reports ?? [], [data]);
  const counter = useMemo(() => trainingViewpointCounter(reports, lookups), [reports, lookups]);
  const yms = reports.map((r) => r.ym);
  const requestedTab = params.get("tab");
  const tab: Tab = TABS.some((t) => t.key === requestedTab)
    ? (requestedTab as Tab)
    : reports.length === 0 ? "import" : "table";
  const ymParam = params.get("ym");
  const ym = ymParam && yms.includes(ymParam) ? ymParam : yms[yms.length - 1] ?? "";
  const idx = yms.indexOf(ym);
  const report = idx >= 0 ? reports[idx] : undefined;

  function update(next: { tab?: Tab; ym?: string }) {
    const p = new URLSearchParams(params);
    if (next.tab) p.set("tab", next.tab);
    if (next.ym) p.set("ym", next.ym);
    setParams(p, { replace: true });
  }

  // 選んだ人は月と一緒に覚える（月を変えると、自然に閉じる）
  const selected = pick && pick.ym === ym ? pick.personKey : null;
  const select = useCallback((personKey: string) => {
    setPick({ ym, personKey });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [ym]);

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24">
      <h1 className="text-2xl font-semibold mb-1" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
        🎓 トレーニングレポート
      </h1>
      <p className="text-sm mb-5" style={{ color: "var(--color-ink-500)" }}>
        BNIのトレーニングレポートを毎月取り込んで、メンバーの受講状況・入会初期の受講のおすすめ・受講率の推移を見られます。
      </p>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        {TABS.map((t) => (
          <button key={t.key} type="button" onClick={() => update({ tab: t.key })}
            className="px-4 py-2 rounded-xl text-sm font-medium transition"
            style={{
              background: tab === t.key ? "var(--color-ink-800)" : "var(--color-paper-50)",
              color: tab === t.key ? "white" : "var(--color-ink-700)",
              border: "1px solid var(--color-paper-300)",
            }}>
            {t.label}
          </button>
        ))}

        {tab !== "import" && tab !== "trend" && tab !== "advice" && reports.length > 0 && (
          <div className="ml-auto flex items-center gap-1">
            <button type="button" aria-label="一つ前の月" disabled={idx <= 0} onClick={() => update({ ym: yms[idx - 1] })}
              className="w-9 h-9 rounded-xl flex items-center justify-center disabled:opacity-30" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)" }}>
              <ChevronLeft size={18} />
            </button>
            <select value={ym} onChange={(e) => update({ ym: e.target.value })} aria-label="見たい月"
              className="rounded-xl px-3 py-2 text-sm font-medium" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }}>
              {[...yms].reverse().map((y) => <option key={y} value={y}>{mtlrYmLabel(y)}末のレポート</option>)}
            </select>
            <button type="button" aria-label="一つ後の月" disabled={idx < 0 || idx >= yms.length - 1} onClick={() => update({ ym: yms[idx + 1] })}
              className="w-9 h-9 rounded-xl flex items-center justify-center disabled:opacity-30" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)" }}>
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : tab === "import" ? (
        <div className="space-y-5">
          <TrainingImportPanel onImported={(y) => update({ ym: y })} />
          <TrainingReportList data={data} canDelete={!statsAdmin} />
          {reports.length > 0 && !statsAdmin && <TrainingLinkPanel data={data} />}
          {reports.length > 0 && <TrainingLeaderPanel data={data} lookups={lookups} />}
          {!statsAdmin && <TrainingLinkSettings lookups={lookups} />}
        </div>
      ) : tab === "advice" ? (
        <AdviceViewpointsManager domain="training" counter={counter} latestLabel={reports.length > 0 ? mtlrYmLabel(reports[reports.length - 1].ym) : ""} readOnly={statsAdmin} />
      ) : !report ? (
        <div className="card-paper p-8 text-center">
          <p className="text-sm mb-3" style={{ color: "var(--color-ink-600)" }}>まだレポートが取り込まれていません。</p>
          <button type="button" onClick={() => update({ tab: "import" })} className="px-5 py-2.5 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>
            レポートを取り込む
          </button>
        </div>
      ) : tab === "trend" ? (
        <TrainingTrend reports={reports} lookups={lookups} />
      ) : (
        <div className="space-y-4">
          {selected && (
            <TrainingMemberPanel key={`${ym}-${selected}`} reports={reports} reportIndex={idx} personKey={selected} lookups={lookups} onClose={() => setPick(null)} />
          )}
          {tab === "focus" ? (
            <TrainingFocus report={report} lookups={lookups} onSelect={select} />
          ) : (
            <>
              <TrainingSummary report={report} />
              <TrainingTable reports={reports} reportIndex={idx} lookups={lookups} selectedPersonKey={selected} onSelect={select} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

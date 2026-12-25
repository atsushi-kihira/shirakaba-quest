// 「私の羅針盤」：自分のつながりと次の一手をまとめる画面（本人の分だけ）
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { COMPASS_DAILY_LIMIT, type CompassState } from "@shared/compass";
import { CompassBusiness } from "./_compass-business";
import { CompassGrowth } from "./_compass-growth";
import { CompassNetwork } from "./_compass-network";
import { CompassSummary } from "./_compass-summary";
import { CompassTeam } from "./_compass-team";
import { Card, Muted, NeedAnalysis } from "./_compass-parts";
import { primaryStyle, type CompassTab } from "./_compass-lib";

const TABS: { id: CompassTab; icon: string; label: string }[] = [
  { id: "summary", icon: "🧭", label: "まとめ" },
  { id: "network", icon: "🕸️", label: "つながり" },
  { id: "business", icon: "💡", label: "事業" },
  { id: "team", icon: "🤝", label: "仲間" },
  { id: "growth", icon: "🌱", label: "成長" },
];

function AnalyzePanel({ state }: { state: CompassState }) {
  const queryClient = useQueryClient();
  const [useMemos, setUseMemos] = useState(state.useMemos);
  const analyze = useMutation({
    mutationFn: () => api.post<{ data: CompassState }>("/compass/analyze", { useMemos }),
    onSuccess: (res) => queryClient.setQueryData(["compass"], res),
    onError: () => queryClient.invalidateQueries({ queryKey: ["compass"] }),
  });
  const running = analyze.isPending || state.status === "running";
  const first = !state.analysis;

  return (
    <Card>
      {first && (
        <p className="text-sm mb-2">
          あなたの記録をもとに、AIが<b>強み・事業のテーマ・組む仲間・次の一歩</b>を考えます。
        </p>
      )}
      <label className="flex items-start gap-2 text-sm cursor-pointer">
        <input type="checkbox" className="mt-1" checked={useMemos} disabled={running} onChange={(e) => setUseMemos(e.target.checked)} />
        <span>1to1メモと、取り込んだ相手の資料も使う</span>
      </label>
      <Muted className="mt-1">
        分析を始めると、あなたの登録内容・1to1の記録・外部人脈の専門分野や備考（チェックを入れると、メモと資料の内容も）がAI（Anthropic社のClaude）に送られます。
        氏名は記号に置き換え、メールアドレスや電話番号は伏せて送ります（文章の書き方によっては、名字などが残ることがあります）。結果はあなただけに表示します。
      </Muted>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <button type="button" className="rounded-2xl border px-4 py-2 text-sm font-bold disabled:opacity-50" style={primaryStyle}
          disabled={running || state.remainingToday <= 0} onClick={() => analyze.mutate()}>
          {analyze.isPending ? "受け付けています…" : running ? "分析しています…" : first ? "🧭 分析する" : "🔄 分析し直す"}
        </button>
        <Muted>
          {state.generatedAt ? `前回の分析：${new Date(state.generatedAt * 1000).toLocaleDateString("ja-JP", { month: "long", day: "numeric" })}\u3000` : ""}
          きょうはあと{state.remainingToday}回（1日{COMPASS_DAILY_LIMIT}回まで）
        </Muted>
      </div>
      {running && (
        <div role="status" className="flex items-center gap-2 mt-2 text-sm">
          <span className="inline-block shrink-0 w-4 h-4 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: "var(--color-brand)", borderTopColor: "transparent" }} />
          裏で分析しています（数分かかります）。ほかの画面に移っても、アプリを閉じても大丈夫です。できあがったら通知でお知らせします。
        </div>
      )}
      {!running && (analyze.isError || state.status === "error") && (
        <p className="text-sm mt-2" style={{ color: "var(--color-brand)" }}>
          {analyze.error instanceof ApiError ? analyze.error.message : "前回は分析できませんでした。もう一度お試しください"}
        </p>
      )}
    </Card>
  );
}

export function CompassScreen() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "summary") as CompassTab;
  const goTab = (id: CompassTab) => setParams(id === "summary" ? {} : { tab: id }, { replace: true });

  const query = useQuery({
    queryKey: ["compass"],
    queryFn: () => api.get<{ data: CompassState }>("/compass"),
    // 裏で分析が終わっていることがあるので、開くたびに読み直す
    refetchOnMount: "always",
    // 分析中は、できあがるまで時々確認する
    refetchInterval: (q) => (q.state.data?.data.status === "running" ? 10_000 : false),
  });
  const state = query.data?.data;

  return (
    <div className="px-4 py-6 pb-24 max-w-xl mx-auto lg:max-w-none">
      <h1 className="text-2xl font-semibold" style={{ fontFamily: "var(--font-klee)" }}>🧭 私の羅針盤</h1>
      <p className="text-xs mb-3" style={{ color: "var(--color-ink-600)" }}>あなたの記録から、強み・つながり・次の一手をまとめます（自分だけに表示）</p>

      <div role="tablist" className="grid grid-cols-5 gap-1.5 sticky top-0 z-10 py-2 mb-2" style={{ background: "var(--color-paper-100)" }}>
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => goTab(t.id)}
            className="rounded-2xl border py-1.5 text-[11px] lg:text-sm font-bold whitespace-nowrap flex flex-col lg:flex-row items-center justify-center lg:gap-1.5"
            style={tab === t.id ? primaryStyle : { borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-600)" }}>
            <span className="text-base" aria-hidden>{t.icon}</span>{t.label}
          </button>
        ))}
      </div>

      {query.isPending && <p role="status" className="text-sm py-8 text-center">読み込んでいます…</p>}
      {query.isError && (
        <Card>
          <p className="text-sm mb-2">読み込めませんでした。通信の状態を確かめて、もう一度お試しください。</p>
          <button type="button" className="rounded-2xl border px-4 py-2 text-sm font-bold" style={primaryStyle} onClick={() => query.refetch()}>もう一度読み込む</button>
        </Card>
      )}

      {state && (
        <div className="flex flex-col gap-3">
          {tab === "summary" && (
            <>
              <AnalyzePanel state={state} />
              <CompassSummary facts={state.facts} analysis={state.analysis} />
            </>
          )}
          {tab === "network" && <CompassNetwork facts={state.facts} analysis={state.analysis} />}
          {tab === "business" && (state.analysis ? <CompassBusiness analysis={state.analysis} /> : <NeedAnalysis onGo={() => goTab("summary")} />)}
          {tab === "team" && (
            <>
              {!state.analysis && <NeedAnalysis onGo={() => goTab("summary")} />}
              <CompassTeam facts={state.facts} analysis={state.analysis} />
            </>
          )}
          {tab === "growth" && <CompassGrowth facts={state.facts} analysis={state.analysis} />}
          <Muted className="border-t pt-3 mt-2">
            🔒 この画面は自分だけに表示します。使うのは、あなたの記録と、メンバーが公開している情報だけです。ほかの人のメモは使いません。<br />
            「記録から」は数えた結果、「AIの提案」は考えるためのヒントです。
          </Muted>
        </div>
      )}
    </div>
  );
}

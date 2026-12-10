// =============================================================
// リファーラル候補ページ
//   リファーラルで「保存」した、外部人脈 → メンバーの組み合わせを、すべて2列で並べる。
//   ふだんは「まだ紹介していないもの」だけ。「紹介済みも表示」にすると、完了したものも見られる（チェックで元に戻せる）。
// =============================================================
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useSettings } from "@/hooks/use-settings";
import { useTimezone } from "@/hooks/use-timezone";
import { useReferralPlans } from "@/hooks/use-referral-plans";
import { ReferralPlanCard } from "@/components/referral-plan-card";
import { useReferralPlanCompletion } from "@/hooks/use-referral-plan-completion";

export function EnishiCandidatesScreen() {
  const { termEnishi } = useSettings();
  const tz = useTimezone();
  const [showDone, setShowDone] = useState(false);
  const { data: plans, isLoading, isError, refetch } = useReferralPlans({ all: showDone });
  const { toggle, pending, notice } = useReferralPlanCompletion();
  const [now] = useState(() => Math.floor(Date.now() / 1000));

  // 未完了を期限の近い順に、そのあとに完了したもの（新しい順）
  const sorted = [...(plans ?? [])].sort((a, b) => {
    if ((a.completedAt == null) !== (b.completedAt == null)) return a.completedAt == null ? -1 : 1;
    return a.completedAt == null ? a.dueAt - b.dueAt : (b.completedAt ?? 0) - (a.completedAt ?? 0);
  });
  const doneCount = sorted.filter((p) => p.completedAt != null).length;

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-6 max-w-3xl lg:max-w-6xl mx-auto">
      <Link to="/enishi" className="inline-flex items-center gap-1 text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={13} /> {termEnishi}さがしに戻る
      </Link>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-xl font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>🤝 リファーラル候補</h1>
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          紹介済みも表示する
        </label>
      </div>
      <p className="text-sm mt-1 mb-4" style={{ color: "var(--color-ink-500)" }}>
        「保存」した、紹介の組み合わせです。紹介が済んだら、左のチェックを押して終了します。
      </p>

      {notice}

      {isLoading ? (
        <p className="text-sm flex items-center gap-2" style={{ color: "var(--color-ink-500)" }}><Loader2 size={15} className="animate-spin" /> 読み込み中です…</p>
      ) : isError ? (
        <div role="alert" className="text-sm px-3 py-3 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
          読み込めませんでした。<button type="button" className="underline ml-1" onClick={() => refetch()}>もう一度読み込む</button>
        </div>
      ) : sorted.length === 0 ? (
        <div className="card-paper rounded-2xl px-4 py-8 text-center text-sm" style={{ color: "var(--color-ink-600)" }}>
          <p>{showDone ? "保存した紹介の組み合わせは、まだありません。" : "まだ紹介していない組み合わせは、ありません 🎉"}</p>
          <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>
            「貢献のための{termEnishi}」の結果や、外部人脈の「メンバーの誰に紹介できそうか」で、「保存」を押すと、ここに並びます。
          </p>
        </div>
      ) : (
        <>
          {showDone && <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>紹介済み {doneCount}件を含む、全{sorted.length}件</p>}
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
            {sorted.map((p) => <ReferralPlanCard key={p.id} plan={p} tz={tz} now={now} pending={pending} onToggle={toggle} />)}
          </ul>
        </>
      )}
    </div>
  );
}

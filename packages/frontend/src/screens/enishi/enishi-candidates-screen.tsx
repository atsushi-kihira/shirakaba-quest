// =============================================================
// リファーラル候補ページ
//   リファーラルで「保存」した、外部人脈 → メンバーの組み合わせを、すべて2列で並べる。
//   ふだんは「まだ追いかけているもの」だけ。完了・辞退・保留にしたものは「紹介済み」として外れ、「紹介済みも表示する」で見られる（ステータスを変えると戻せる）。
// =============================================================
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useSettings } from "@/hooks/use-settings";
import { useTimezone } from "@/hooks/use-timezone";
import { useReferralPlans } from "@/hooks/use-referral-plans";
import { ReferralPlanCard } from "@/components/referral-plan-card";
import { useReferralPlanCompletion } from "@/hooks/use-referral-plan-completion";
import { isReferralPlanStatusEnded } from "@shared/referral-plan-status";

export function EnishiCandidatesScreen() {
  const { termEnishi } = useSettings();
  const tz = useTimezone();
  const [showDone, setShowDone] = useState(false);
  const { data: plans, isLoading, isError, refetch } = useReferralPlans({ all: showDone });
  const { toggle, changeStatus, pending, notice } = useReferralPlanCompletion();
  const [now] = useState(() => Math.floor(Date.now() / 1000));

  // 追いかけているものを期限の近い順に、そのあとに紹介済み（完了・辞退・保留）を新しい順
  const sorted = [...(plans ?? [])].sort((a, b) => {
    const ae = isReferralPlanStatusEnded(a.status);
    const be = isReferralPlanStatusEnded(b.status);
    if (ae !== be) return ae ? 1 : -1;
    return ae ? (b.completedAt ?? 0) - (a.completedAt ?? 0) : a.dueAt - b.dueAt;
  });
  const doneCount = sorted.filter((p) => isReferralPlanStatusEnded(p.status)).length;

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
        「保存」した、紹介の組み合わせです。進みぐあいはステータスで記録でき、完了・辞退・保留にすると、紹介済みとして外れます。左のチェックは「完了」と同じです。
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
          <p>{showDone ? "保存した紹介の組み合わせは、まだありません。" : "いま追いかけている組み合わせは、ありません 🎉"}</p>
          <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>
            「貢献のための{termEnishi}」の結果や、外部人脈の「メンバーの誰に紹介できそうか」で、「保存」を押すと、ここに並びます。
          </p>
        </div>
      ) : (
        <>
          {showDone && <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>紹介済み {doneCount}件を含む、全{sorted.length}件</p>}
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
            {sorted.map((p) => <ReferralPlanCard key={p.id} plan={p} tz={tz} now={now} pending={pending} onToggle={toggle} onStatusChange={changeStatus} />)}
          </ul>
        </>
      )}
    </div>
  );
}

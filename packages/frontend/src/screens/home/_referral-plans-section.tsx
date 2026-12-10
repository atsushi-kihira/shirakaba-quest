// =============================================================
// ホーム画面の「紹介する予定」
//   リファーラルや外部人脈で「保存」した、外部人脈 → メンバーの組み合わせを、期限の近い順に2列で並べる。
//   紹介が済んだら、左のチェックで終了できる（間違えたときは、すぐ「元に戻す」で戻せる）。
//   保存したものが1つもないときは、何も表示しない。
// =============================================================
import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, Pencil } from "lucide-react";
import { fmtDateFull } from "@/lib/date";
import { useCompleteReferralPlan, useReferralPlans } from "@/hooks/use-referral-plans";
import { ReferralPlanButton } from "@/components/referral-plan-save";
import type { ReferralPlan } from "@shared/types";

export function ReferralPlansSection({ tz }: { tz: string }) {
  const { data: plans } = useReferralPlans();
  const complete = useCompleteReferralPlan();
  const [justDone, setJustDone] = useState<ReferralPlan | null>(null);
  // 期限を過ぎているかの判定に使う「いま」（開いたときの時刻）
  const [now] = useState(() => Math.floor(Date.now() / 1000));

  if (!plans || (plans.length === 0 && !justDone)) return null;

  return (
    <section aria-label="紹介する予定">
      <div className="zone-title mb-2 lg:mb-3 flex items-baseline gap-2">
        <h2 className="text-sm lg:text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
          🤝 紹介する予定
        </h2>
        <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>リファーラルで「保存」した、紹介の組み合わせです</span>
      </div>

      {justDone && (
        <div role="status" className="mb-2 flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(90,140,92,0.14)", color: "var(--color-ink-700)" }}>
          <span>🎉 「{justDone.contactName}さん → {justDone.memberName}さん」を、紹介済みにしました</span>
          <button type="button" className="underline shrink-0" onClick={() => { complete.mutate({ id: justDone.id, completed: false }); setJustDone(null); }}>元に戻す</button>
        </div>
      )}

      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
        {plans.map((p) => {
          const overdue = p.dueAt < now;
          return (
            <li key={p.id} className="card-paper rounded-2xl px-4 py-3 flex items-start gap-3">
              <button type="button" aria-label={`${p.contactName}さんを${p.memberName}さんに紹介した（完了にする）`} title="紹介した（完了にする）"
                disabled={complete.isPending}
                onClick={() => { complete.mutate({ id: p.id, completed: true }); setJustDone(p); }}
                className="shrink-0 mt-0.5 w-7 h-7 rounded-full flex items-center justify-center border-2 transition hover:bg-[rgba(90,140,92,0.15)]"
                style={{ borderColor: "var(--color-success)", color: "var(--color-success)" }}>
                <Check size={15} className="opacity-40" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words" style={{ color: "var(--color-ink-800)" }}>
                  <Link to={`/members/contacts/${p.contactId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{p.contactName}</Link>さん
                  <span className="mx-1" style={{ color: "var(--color-ink-400)" }}>→</span>
                  <Link to={`/members/${p.memberId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{p.memberEmoji} {p.memberName}</Link>さん
                </p>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: overdue ? "var(--color-brand)" : "var(--color-ink-500)", fontWeight: overdue ? 700 : 400 }}>
                  ⏰ {fmtDateFull(p.dueAt, tz)}まで{overdue && "（期限を過ぎています）"}
                  {p.googleTask && <span className="ml-2 font-normal" style={{ color: "var(--color-ink-500)" }}>✅ Googleタスクに保存済み</span>}
                </p>
                {p.reason && <p className="text-xs mt-1 line-clamp-2 break-words" style={{ color: "var(--color-ink-600)" }}>{p.reason}</p>}
                <div className="mt-1.5 flex items-center gap-1 text-[11px]" style={{ color: "var(--color-ink-400)" }}>
                  <Pencil size={11} />
                  <ReferralPlanButton contactId={p.contactId} contactName={p.contactName} memberId={p.memberId} memberName={p.memberName} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

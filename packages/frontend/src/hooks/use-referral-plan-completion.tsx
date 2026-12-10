import { useState, type ReactNode } from "react";
import { useCompleteReferralPlan } from "@/hooks/use-referral-plans";
import type { ReferralPlan } from "@shared/types";

/** 完了のチェックを押したときの動きと、「紹介済みにしました（元に戻す）」のお知らせ */
export function useReferralPlanCompletion(): { toggle: (p: ReferralPlan) => void; pending: boolean; notice: ReactNode } {
  const complete = useCompleteReferralPlan();
  const [justDone, setJustDone] = useState<ReferralPlan | null>(null);
  const toggle = (p: ReferralPlan) => {
    const done = p.completedAt == null;
    complete.mutate({ id: p.id, completed: done });
    setJustDone(done ? p : null);
  };
  const notice = justDone ? (
    <div role="status" className="mb-2 flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(90,140,92,0.14)", color: "var(--color-ink-700)" }}>
      <span>🎉 「{justDone.contactName}さん → {justDone.memberName}さん」を、紹介済みにしました</span>
      <button type="button" className="underline shrink-0" onClick={() => { complete.mutate({ id: justDone.id, completed: false }); setJustDone(null); }}>元に戻す</button>
    </div>
  ) : null;
  return { toggle, pending: complete.isPending, notice };
}

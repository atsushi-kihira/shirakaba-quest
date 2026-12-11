import { useState, type ReactNode } from "react";
import { useSetReferralPlanStatus } from "@/hooks/use-referral-plans";
import { REFERRAL_PLAN_STATUS_LABEL, isReferralPlanStatusEnded, type ReferralPlanStatus } from "@shared/referral-plan-status";
import type { ReferralPlan } from "@shared/types";

/**
 * ステータスを変えたときの動き。
 *   ・チェックを押す（toggle）は、ステータスを「完了」にする（もう一度押すと「未着手」に戻る）。
 *   ・完了・辞退・保留にしたときは、「紹介済みにしました（元に戻す）」のお知らせを出す。
 */
export function useReferralPlanCompletion(): {
  toggle: (p: ReferralPlan) => void;
  changeStatus: (p: ReferralPlan, status: ReferralPlanStatus) => void;
  pending: boolean;
  notice: ReactNode;
} {
  const setStatus = useSetReferralPlanStatus();
  const [justEnded, setJustEnded] = useState<{ plan: ReferralPlan; status: ReferralPlanStatus } | null>(null);
  const changeStatus = (p: ReferralPlan, status: ReferralPlanStatus) => {
    if (status === p.status) return;
    setStatus.mutate({ id: p.id, status });
    // 終了していない状態から、終了にしたときだけ、お知らせ（元に戻せる）を出す
    setJustEnded(isReferralPlanStatusEnded(status) && !isReferralPlanStatusEnded(p.status) ? { plan: p, status } : null);
  };
  const toggle = (p: ReferralPlan) => changeStatus(p, p.status === "completed" ? "not_started" : "completed");
  const notice = justEnded ? (
    <div role="status" className="mb-2 flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(90,140,92,0.14)", color: "var(--color-ink-700)" }}>
      <span>🎉 「{justEnded.plan.contactName}さん → {justEnded.plan.memberName}さん」を「{REFERRAL_PLAN_STATUS_LABEL[justEnded.status]}」にして、紹介済みにしました</span>
      <button type="button" className="underline shrink-0" onClick={() => { setStatus.mutate({ id: justEnded.plan.id, status: justEnded.plan.status }); setJustEnded(null); }}>元に戻す</button>
    </div>
  ) : null;
  return { toggle, changeStatus, pending: setStatus.isPending, notice };
}

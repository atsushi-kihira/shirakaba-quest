// =============================================================
// 「リファーラル予定」のステータスを、色つきの札で見せる
// =============================================================
import { REFERRAL_PLAN_STATUS_LABEL, type ReferralPlanStatus } from "@shared/referral-plan-status";
import { referralStatusTint } from "@/lib/referral-status-style";

export function ReferralStatusBadge({ status }: { status: ReferralPlanStatus }) {
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap" style={referralStatusTint(status)}>
      {REFERRAL_PLAN_STATUS_LABEL[status]}
    </span>
  );
}

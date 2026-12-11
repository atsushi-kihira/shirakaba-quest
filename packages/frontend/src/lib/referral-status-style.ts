// =============================================================
// 「リファーラル予定」のステータスの色分け
//   未着手=グレー / 打診中=青 / ご紹介=黄 / 完了=緑 / 辞退=濃いグレー / 保留=紫
// =============================================================
import type { CSSProperties } from "react";
import type { ReferralPlanStatus } from "@shared/referral-plan-status";
import { colorSolid, colorTint } from "@/lib/visitor-status-style";

const BASE_COLOR: Record<ReferralPlanStatus, string> = {
  not_started: "var(--color-ink-500)",
  approached: "var(--color-saturday)",
  introduced: "var(--color-accent)",
  completed: "var(--color-success)",
  declined: "var(--color-ink-700)",
  on_hold: "color-mix(in srgb, var(--color-saturday) 50%, var(--color-brand) 50%)",
};

export function referralStatusTint(status: ReferralPlanStatus): CSSProperties {
  return colorTint(BASE_COLOR[status]);
}

export function referralStatusSolid(status: ReferralPlanStatus): CSSProperties {
  return colorSolid(BASE_COLOR[status]);
}

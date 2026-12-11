// =============================================================
// 「リファーラル予定」（外部人脈 → メンバーの組み合わせ）のステータスの共通定義
//   種類・表示名・「終了（紹介済みとして、ふだんの一覧から外す）」かどうかの判定を、フロントとバックで共有する。
// =============================================================

/** 未着手 / 打診中 / ご紹介 / 完了 / 辞退 / 保留 */
export type ReferralPlanStatus = "not_started" | "approached" | "introduced" | "completed" | "declined" | "on_hold";

/** 画面に並べる順（進みぐあいの順 → 終了したもの） */
export const REFERRAL_PLAN_STATUSES: ReferralPlanStatus[] = ["not_started", "approached", "introduced", "completed", "declined", "on_hold"];

export const REFERRAL_PLAN_STATUS_LABEL: Record<ReferralPlanStatus, string> = {
  not_started: "未着手",
  approached: "打診中",
  introduced: "ご紹介",
  completed: "完了",
  declined: "辞退",
  on_hold: "保留",
};

/** 完了・辞退・保留になったら、紹介済みとして、ふだんの一覧から外す */
export function isReferralPlanStatusEnded(status: ReferralPlanStatus): boolean {
  return status === "completed" || status === "declined" || status === "on_hold";
}

export function isReferralPlanStatus(v: unknown): v is ReferralPlanStatus {
  return typeof v === "string" && (REFERRAL_PLAN_STATUSES as string[]).includes(v);
}

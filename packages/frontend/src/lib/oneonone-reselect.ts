// =============================================================
// 1to1の「日程を再調整する」ができるかの判定
// =============================================================

export type ReselectableSession = {
  status: "pending" | "accepted" | "completed" | "rejected" | "cancelled";
  scheduledFor?: number | null;
  requesterCompletedAt: number | null;
  responderCompletedAt: number | null;
};

/** 日程を再調整できる1to1か（日時が決まっていて、まだ完了していないもの。申込者・相手のどちらからでも） */
export function canReselectSchedule(s: ReselectableSession): boolean {
  if (s.status !== "pending" && s.status !== "accepted") return false;
  if (!s.scheduledFor) return false;
  return !s.requesterCompletedAt && !s.responderCompletedAt;
}

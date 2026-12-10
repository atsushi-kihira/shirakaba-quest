// 保存した「紹介する予定」（外部人脈 → メンバー）の取得・保存・完了・削除
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ReferralPlan } from "@shared/types";

export const REFERRAL_PLANS_KEY = ["referral-plans"] as const;

/** まだ紹介していない予定の一覧（期限が近い順） */
export function useReferralPlans(enabled = true) {
  return useQuery({
    queryKey: REFERRAL_PLANS_KEY,
    enabled,
    queryFn: async () => (await api.get<{ data: ReferralPlan[] }>("/referral-plans")).data,
    staleTime: 60_000,
  });
}

export type SaveReferralPlanInput = {
  contactId: string;
  memberId: string;
  /** 紹介する期限（その日の終わり。unix秒） */
  dueAt: number;
  /** 期限の日付（"YYYY-MM-DD"・その人のタイムゾーン）。Googleタスクの期限に使う */
  dueDate: string;
  /** 期限の見せ方（例：2026/12/20(日)）。Googleタスクのメモに書く */
  dueLabel: string;
  saveToGoogleTask: boolean;
};

export function useSaveReferralPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveReferralPlanInput) => api.put<{ data: ReferralPlan | null }>("/referral-plans", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: REFERRAL_PLANS_KEY }),
  });
}

export function useCompleteReferralPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, completed }: { id: string; completed: boolean }) => api.patch(`/referral-plans/${id}`, { completed }),
    onSettled: () => qc.invalidateQueries({ queryKey: REFERRAL_PLANS_KEY }),
  });
}

export function useDeleteReferralPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/referral-plans/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: REFERRAL_PLANS_KEY }),
  });
}

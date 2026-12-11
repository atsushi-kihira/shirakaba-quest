// 保存した「リファーラル予定」（外部人脈 → メンバー）の取得・保存・完了・削除
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { ReferralPlan } from "@shared/types";
import type { ReferralPlanStatus } from "@shared/referral-plan-status";

export const REFERRAL_PLANS_KEY = ["referral-plans"] as const;

/** 保存した紹介の予定の一覧。ふだんは「まだ追いかけているもの」だけ（期限が近い順）。all=true で、終了（完了・辞退・保留）したものも含める */
export function useReferralPlans(options: { all?: boolean; enabled?: boolean } = {}) {
  const { all = false, enabled = true } = options;
  return useQuery({
    queryKey: all ? [...REFERRAL_PLANS_KEY, "all"] : REFERRAL_PLANS_KEY,
    enabled,
    queryFn: async () => (await api.get<{ data: ReferralPlan[] }>(`/referral-plans${all ? "?all=1" : ""}`)).data,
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
  /** 紹介できそうな理由（検索結果などから保存するとき、画面の理由を残すために渡す） */
  reason?: string;
};

export function useSaveReferralPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveReferralPlanInput) => api.put<{ data: ReferralPlan | null }>("/referral-plans", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: REFERRAL_PLANS_KEY }),
  });
}

/** ステータス（未着手/打診中/ご紹介/完了/辞退/保留）を変える。完了・辞退・保留は、紹介済みとして一覧から外れる */
export function useSetReferralPlanStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReferralPlanStatus }) => api.patch(`/referral-plans/${id}`, { status }),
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

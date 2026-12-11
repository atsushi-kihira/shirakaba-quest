// 「ビジター招待候補」の取得・保存・ステータス変更・削除と、並べ替えの決まり
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { VisitorCandidate, VisitorCandidateStatus } from "@shared/visitor-candidates";

export const VISITOR_CANDIDATES_KEY = ["visitor-candidates"] as const;

/** 自分のビジター招待候補すべて（終了したものも含む）。分けたり並べたりは、画面側で行う */
export function useVisitorCandidates(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: VISITOR_CANDIDATES_KEY,
    enabled: options.enabled ?? true,
    queryFn: async () => (await api.get<{ data: VisitorCandidate[] }>("/visitor-candidates")).data,
    staleTime: 60_000,
  });
}

export type SaveVisitorCandidateInput = {
  contactId: string;
  inviteDate: string | null;
  registerDate: string | null;
  status: VisitorCandidateStatus;
  note: string;
};

export function useSaveVisitorCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveVisitorCandidateInput) => api.put<{ data: VisitorCandidate | null }>("/visitor-candidates", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: VISITOR_CANDIDATES_KEY }),
  });
}

export function usePatchVisitorCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string; status?: VisitorCandidateStatus; inviteDate?: string | null; registerDate?: string | null }) =>
      api.patch(`/visitor-candidates/${id}`, patch),
    onSettled: () => qc.invalidateQueries({ queryKey: VISITOR_CANDIDATES_KEY }),
  });
}

export function useDeleteVisitorCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/visitor-candidates/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: VISITOR_CANDIDATES_KEY }),
  });
}

/** 招待予定の日が近い順（日付が未定のものは最後）。同じ日なら、登録予定日が近い順 → 名前順 */
export function compareActiveCandidates(a: VisitorCandidate, b: VisitorCandidate): number {
  const byInvite = cmpDate(a.inviteDate, b.inviteDate);
  if (byInvite !== 0) return byInvite;
  const byRegister = cmpDate(a.registerDate, b.registerDate);
  if (byRegister !== 0) return byRegister;
  return a.contactName.localeCompare(b.contactName, "ja");
}

/** 終了した人は、最近変えた順 */
export function compareEndedCandidates(a: VisitorCandidate, b: VisitorCandidate): number {
  return b.updatedAt - a.updatedAt;
}

function cmpDate(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a < b ? -1 : 1;
}

/** "2026-12-20" → "2026/12/20(日)"（日付だけの値なので、タイムゾーンの影響を受けない） */
export function fmtYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dow = ["日", "月", "火", "水", "木", "金", "土"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}/${m}/${d}(${dow})`;
}

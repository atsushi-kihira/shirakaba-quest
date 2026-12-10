// 「出席確認をしてください」の表示を消す（出席・欠席は記録しない）
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function useDismissAttendance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (meetingId: string) => api.post(`/meetings/${meetingId}/dismiss-attendance`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meetings", "pending-attendance"] }),
  });
}

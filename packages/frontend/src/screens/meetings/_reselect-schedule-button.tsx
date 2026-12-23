// =============================================================
// 「日程を再調整する」ボタン（1to1の申込者・相手のどちらからでも）
// 都合が悪くなった・日時を選び間違えたときに、確定済みの日時と会議URLをいったん取り消す。
// 押したあとは、同じ画面に「二人の空いている時間を探して決める」などの調整方法が表示される。
// =============================================================
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, RotateCcw } from "lucide-react";
import { api, ApiError } from "@/lib/api";

export function ReselectScheduleButton({
  sessionId,
  partnerName,
  onDone,
  className,
}: {
  sessionId: string;
  partnerName?: string;
  onDone?: () => void;
  className?: string;
}) {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.patch(`/oneonone/${sessionId}/reopen-schedule`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      qc.invalidateQueries({ queryKey: ["scheduler", "bookings", "upcoming"] });
      onDone?.();
    },
  });

  function handleClick() {
    if (!confirm(`いまの日時と会議URLを取り消して、日程を調整し直しますか？\n\n${partnerName ?? "相手"}さんにもお知らせします。`)) return;
    mutation.mutate();
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={handleClick}
        disabled={mutation.isPending}
        className="text-xs flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-medium disabled:opacity-50"
        style={{ background: "white", color: "var(--color-ink-700)", border: "1px solid var(--color-paper-300)" }}
      >
        {mutation.isPending ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
        日程を再調整する
      </button>
      {mutation.isError && (
        <p className="text-xs mt-1.5 px-2.5 py-1.5 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
          {mutation.error instanceof ApiError ? mutation.error.message : "エラーが発生しました。時間をおいて、もう一度お試しください。"}
        </p>
      )}
    </div>
  );
}

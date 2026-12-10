// 「出席確認をしてください」の項目の右にある「表示を消す」ボタン
//   出席も欠席も記録せずに、ホームなどの表示だけを消したいときに使う（あとで、ミーティングの画面から記録することもできる）。
import { Loader2, X } from "lucide-react";
import { useDismissAttendance } from "@/hooks/use-dismiss-attendance";

export function DismissAttendanceButton({ meetingId }: { meetingId: string }) {
  const dismiss = useDismissAttendance();
  return (
    <button type="button" disabled={dismiss.isPending}
      onClick={() => dismiss.mutate(meetingId)}
      title="出席も欠席も記録せずに、この表示だけを消します"
      aria-label="出席確認の表示を消す"
      className="shrink-0 flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-xl text-[10px] disabled:opacity-50"
      style={{ color: "var(--color-ink-500)", background: "var(--color-paper-100)" }}>
      {dismiss.isPending ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
      消す
    </button>
  );
}

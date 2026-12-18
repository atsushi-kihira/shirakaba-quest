// =============================================================
// 「カレンダーページを表示（相手からの見え方を確認）」リンク
// 1to1で「公開予約URL」を選んだとき、相手に見える自分の予約ページ（空き時間の表示）を、
// 申し込む前に新しいタブで確かめられるようにする共通部品。
// 有効な予約URLが無ければ、押したときに自動で発行してから開く。
// =============================================================
import type { MouseEvent } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { useAutoSchedulerShareLink } from "@/components/scheduler-share-link-panel";

export function CalendarPreviewLink({ className = "mt-2" }: { className?: string }) {
  const { data, generate } = useAutoSchedulerShareLink();
  const previewUrl = data?.publicUrl ?? null;
  const failed = generate.isError;

  function handleClick(e: MouseEvent) {
    if (previewUrl) return; // <a href> にまかせる
    e.preventDefault();
    generate.mutate(undefined, {
      onSuccess: (res) => {
        if (res.data.publicUrl) window.open(res.data.publicUrl, "_blank", "noopener,noreferrer");
      },
    });
  }

  return (
    <div className={className}>
      <a
        href={previewUrl ?? "#"}
        target="_blank"
        rel="noopener noreferrer"
        onClick={handleClick}
        aria-disabled={generate.isPending}
        className="inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--color-brand)" }}
      >
        {generate.isPending ? <Loader2 size={13} className="animate-spin" /> : <ExternalLink size={13} />}
        📅 カレンダーページを表示（相手からの見え方を確認）
      </a>
      <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--color-ink-400)" }}>
        相手に表示される、あなたの空き時間のページが新しいタブで開きます。送る前に、予定が入っている時間が空きとして出ていないか確かめられます。
      </p>
      {failed && (
        <p className="text-[11px] mt-1" style={{ color: "var(--color-brand)" }}>
          ページを開けませんでした。先に「基本設定・受付時間」で受付時間を設定してから、もう一度お試しください。
        </p>
      )}
    </div>
  );
}

// =============================================================
// 1to1の予定カードの部品
// =============================================================
import { X } from "lucide-react";
import type { CardNotice } from "@/lib/oneonone-card";

export function NoticeHeader({ notice }: { notice: CardNotice }) {
  return (
    <div className="flex items-start gap-2 mb-2 pb-2" style={{ borderBottom: "1px solid var(--color-paper-300)" }}>
      <p className="flex-1 min-w-0 text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
        ⏰ {notice.title}
      </p>
      <button
        onClick={notice.onRead}
        aria-label="確認した（このお知らせを閉じる）"
        title="確認した（このお知らせを閉じる）"
        className="p-1 rounded-full shrink-0 active:opacity-70"
        style={{ color: "var(--color-ink-400)" }}
      >
        <X size={15} />
      </button>
    </div>
  );
}

export function TodayBadge() {
  return (
    <span className="inline-block text-[11px] font-bold px-1.5 py-0.5 rounded-full mr-1 text-white" style={{ background: "var(--color-accent)" }}>
      🔔 本日
    </span>
  );
}

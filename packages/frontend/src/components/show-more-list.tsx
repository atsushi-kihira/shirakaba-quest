// =============================================================
// 件数が多いときに、先頭の何件かだけ見せて、残りは「ほかN件を見る」で開く一覧
//   ・標準は畳んでおく（たくさん登録している人ほど、画面が長くならないように）
//   ・畳んでいるときに見せる項目は、preview（見せる項目の番号）で決める。省略時は先頭から limit 件
// =============================================================
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

type Props = {
  items: ReactNode[];
  /** 畳んでいるときに見せる件数（preview を渡さないとき） */
  limit?: number;
  /** 畳んでいるときに見せる項目の番号（卵とガチョウを2件ずつ見せる、など） */
  preview?: number[];
  /** 項目の呼び方（「ほか3件を見る」の「件」の部分） */
  unit?: string;
  /** 項目を囲むクラス（間隔など） */
  className?: string;
};

export function ShowMoreList({ items, limit = 3, preview, unit = "件", className = "space-y-2" }: Props) {
  const [open, setOpen] = useState(false);
  const shownIdx = new Set(preview ?? items.slice(0, limit).map((_, i) => i));
  const hiddenCount = items.length - [...shownIdx].filter((i) => i < items.length).length;
  const canFold = hiddenCount > 0;
  return (
    <div>
      <div className={className}>
        {items.map((node, i) => (open || !canFold || shownIdx.has(i)) ? node : null)}
      </div>
      {canFold && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="mt-2 inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full hover:opacity-80 transition"
          style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
          {open ? "たたむ" : `ほか${hiddenCount}${unit}を見る`}
          <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}

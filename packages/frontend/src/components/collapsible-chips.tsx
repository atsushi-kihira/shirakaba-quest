// =============================================================
// 絞り込みの選択肢（チップ）が多いときに、最初は1〜2行ぶんだけ見せる入れもの
//   ・全部が収まるときは、開閉ボタンを出さない
//   ・「もっと見る」で全部ひらき、「たたむ」で戻せる
// =============================================================
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

type CollapsibleChipsProps = {
  children: ReactNode;
  /** たたんだときに見せる高さ（rem）。チップ2行ぶん＝3.375 */
  collapsedHeightRem?: number;
  /** チップを並べる入れものに足すクラス */
  className?: string;
};

export function CollapsibleChips({ children, collapsedHeightRem = 3.375, className = "flex flex-wrap gap-1.5" }: CollapsibleChipsProps) {
  const [open, setOpen] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // たたんでいるあいだだけ、はみ出しているかを測る（幅が変わったときも測り直す）
  useEffect(() => {
    const el = boxRef.current;
    if (!el || open) return;
    const measure = () => setOverflowing(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });

  return (
    <div>
      <div ref={boxRef} className={`${className} ${open ? "" : "overflow-hidden"}`}
        style={open ? undefined : { maxHeight: `${collapsedHeightRem}rem` }}>
        {children}
      </div>
      {(overflowing || open) && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium active:opacity-70"
          style={{ color: "var(--color-brand)" }}>
          {open ? "たたむ" : "もっと見る"}
          <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}

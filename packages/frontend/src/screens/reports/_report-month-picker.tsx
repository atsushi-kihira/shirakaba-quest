// =============================================================
// メンバー向けレポート一覧：見たい月を選ぶ（前の月・次の月・一覧から選ぶ）
// =============================================================
import { ChevronLeft, ChevronRight } from "lucide-react";
import { mtlrYmLabel } from "@shared/mtlr";

export function ReportMonthPicker({ yms, ym, onChange }: { yms: string[]; ym: string; onChange: (ym: string) => void }) {
  const idx = yms.indexOf(ym);
  const btn = "w-9 h-9 rounded-xl flex items-center justify-center disabled:opacity-30";
  const box = { border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)" } as const;
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="ひとつ前の月" disabled={idx <= 0} onClick={() => onChange(yms[idx - 1])} className={btn} style={box}>
        <ChevronLeft size={18} />
      </button>
      <select value={ym} onChange={(e) => onChange(e.target.value)} aria-label="見たい月"
        className="rounded-xl px-3 py-2 text-sm font-medium" style={{ ...box, color: "var(--color-ink-900)" }}>
        {[...yms].reverse().map((y) => <option key={y} value={y}>{mtlrYmLabel(y)}末のレポート</option>)}
      </select>
      <button type="button" aria-label="ひとつ後の月" disabled={idx < 0 || idx >= yms.length - 1} onClick={() => onChange(yms[idx + 1])} className={btn} style={box}>
        <ChevronRight size={18} />
      </button>
    </div>
  );
}

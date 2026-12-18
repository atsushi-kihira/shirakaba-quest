// =============================================================
// 「1年前との比較」「半年前との比較」のチェック欄（メンバートラフィックライト・トレーニングのチャプター分析で共通）
// =============================================================
import { ymShort } from "./_stats-shared";
import { COMPARE_DEFS, hasAnyData, shiftYm, type CompareKey } from "./_trend-compare";

/** 「1年前との比較」「半年前との比較」のチェック欄 */
export function CompareToggles({ months, hasYm, checked, onChange }: {
  /** いまグラフに並べている月 */
  months: string[];
  /** その月のレポートが取り込み済みか */
  hasYm: (ym: string) => boolean;
  checked: Record<CompareKey, boolean>;
  onChange: (key: CompareKey, on: boolean) => void;
}) {
  return (
    <div className="card-paper p-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>過去と比べる</span>
        {COMPARE_DEFS.map((d) => (
          <label key={d.key} className="inline-flex items-center gap-2 text-sm cursor-pointer select-none" style={{ color: "var(--color-ink-800)" }}>
            <input type="checkbox" checked={checked[d.key]} onChange={(e) => onChange(d.key, e.target.checked)} className="w-4 h-4" />
            <span className="inline-block w-6 border-t-2" style={{ borderColor: d.color, borderTopStyle: d.key === "year" ? "dotted" : "dashed" }} aria-hidden="true" />
            {d.label}
          </label>
        ))}
      </div>
      <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>
        チェックを入れると、すべてのグラフに、1年前（半年前）の同じ月の値が、点線（破線）で重なって表示されます。横軸は今の月で、点線の○は、その月の1年前（半年前）の値です。
      </p>
      {COMPARE_DEFS.filter((d) => checked[d.key] && !hasAnyData(months, hasYm, d.months)).map((d) => (
        <p key={d.key} className="text-xs mt-1.5 font-medium" style={{ color: "var(--color-brand)" }}>
          ※ {d.name}（{months.length > 0 ? `${ymShort(shiftYm(months[0], -d.months))}〜${ymShort(shiftYm(months[months.length - 1], -d.months))}` : ""}）のレポートは、まだ取り込まれていないため、線は出ません。
        </p>
      ))}
    </div>
  );
}


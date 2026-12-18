// =============================================================
// 推移グラフの共通の計算 — 「6か月分の月」を並べる計算と、「1年前との比較」「半年前との比較」の線づくり（チェック欄の部品は _compare-toggles.tsx）
// メンバートラフィックライトレポートのチャプター分析・トレーニングレポートのチャプター分析で共通に使う。
// チェックを入れると、同じグラフの上に、1年前（半年前）の同じ月の値が点線（破線）で重なる。
// =============================================================
import { useState } from "react";
import type { ChartSeries } from "./_stats-charts";
import { ymShort } from "./_stats-shared";

export type CompareKey = "year" | "half";

type CompareDef = { key: CompareKey; label: string; name: string; months: number; color: string; dash: string };

export const COMPARE_DEFS: CompareDef[] = [
  { key: "year", label: "1年前との比較", name: "1年前", months: 12, color: "var(--color-accent-dk)", dash: "2 3" },
  { key: "half", label: "半年前との比較", name: "半年前", months: 6, color: "var(--color-saturday)", dash: "6 4" },
];

/** グラフに並べる月の数（推移は6か月） */
export const TREND_MONTHS = 6;

/** "2026-10" を n か月ずらす（n は負でも可。例: shiftYm("2026-10", -12) → "2025-10"） */
export function shiftYm(ym: string, diff: number): string {
  const [y, m] = ym.split("-").map(Number);
  const total = y * 12 + (m - 1) + diff;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

/**
 * 終わりの月（endYm）までの6か月分の月を、古い順に返す。
 * レポートが6か月に満たないときは、いちばん古いレポートの月から始める（何もない月を並べない）。
 */
export function trendMonths(allYms: string[], endYm: string): string[] {
  if (!endYm) return [];
  const first = [...allYms].sort()[0] ?? endYm;
  const out: string[] = [];
  for (let i = TREND_MONTHS - 1; i >= 0; i--) {
    const m = shiftYm(endYm, -i);
    if (m >= first) out.push(m);
  }
  return out;
}

/** チェックの状態 */
export function useCompareState(): [Record<CompareKey, boolean>, (key: CompareKey, on: boolean) => void] {
  const [checked, setChecked] = useState<Record<CompareKey, boolean>>({ year: false, half: false });
  return [checked, (key, on) => setChecked((c) => ({ ...c, [key]: on }))];
}

/** 値のある月が1つでもあるか */
export function hasAnyData(months: string[], hasYm: (ym: string) => boolean, shift: number): boolean {
  return months.some((m) => hasYm(shiftYm(m, -shift)));
}

/**
 * チェックの入った比較ぶんの、重ねる線を作る。
 * valueAt は、月（"2026-10"）に対する値（その月のレポートがなければ null）を返す。
 */
export function compareOverlays(months: string[], checked: Record<CompareKey, boolean>, valueAt: (ym: string) => number | null, label = ""): ChartSeries[] {
  return COMPARE_DEFS.filter((d) => checked[d.key] && months.length > 0).map((d) => ({
    name: `${label}${d.name}（${ymShort(shiftYm(months[0], -d.months))}〜${ymShort(shiftYm(months[months.length - 1], -d.months))}）`,
    color: d.color,
    dash: d.dash,
    markers: true,
    values: months.map((m) => valueAt(shiftYm(m, -d.months))),
  }));
}

/** 最新の値と、ひとつ前の月との差（値がない月は飛ばさず、ひとつ前が無ければ差は出さない） */
export function lastAndDelta(values: (number | null)[]): { current: number | null; delta: number | null } {
  const current = values[values.length - 1] ?? null;
  const before = values.length >= 2 ? values[values.length - 2] : null;
  return { current, delta: current !== null && before !== null ? Math.round((current - before) * 10) / 10 : null };
}

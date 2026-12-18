// =============================================================
// 管理画面「トレーニングレポート」— チャプター分析（受講率・新しく受講された件数・講座ごとの受講率を、6か月の推移で見る。1年前・半年前との比較つき）
// =============================================================
import { useMemo, useState } from "react";
import {
  COUNTED_KEYS, JOURNEY_KEYS, TRAINING_DEFS, cellDate, countTaken, isTaken, perTrainingRate, summarizeRate,
} from "@shared/training";
import { ChartCard, TrendChart } from "./_stats-charts";
import { CompareToggles } from "./_compare-toggles";
import { compareOverlays, lastAndDelta, trendMonths, useCompareState } from "./_trend-compare";
import { TrainingNameButton } from "./_training-info";
import { ymShort, type TrainingLookups, type TrainingReportData } from "./_training-shared";

export function TrainingTrend({ reports, lookups, selfOnly = false }: {
  reports: TrainingReportData[];
  lookups: TrainingLookups;
  /** メンバー向け：「メンバーごとの推移」は、自分（personKey が "me" の行）だけを出す（他の人は選べない） */
  selfOnly?: boolean;
}) {
  const latest = reports[reports.length - 1];
  const prev = reports.length >= 2 ? reports[reports.length - 2] : null;

  // 月ごとの集計（取り込んだレポートごと）
  const statsByYm = useMemo(() => {
    const map = new Map<string, {
      all: ReturnType<typeof summarizeRate>;
      journey: ReturnType<typeof summarizeRate>;
      fresh: number | null;
      perKey: Map<string, number>;
    }>();
    reports.forEach((r, i) => {
      const cells = r.rows.map((x) => x.cells);
      const all = summarizeRate(cells, COUNTED_KEYS);
      const journey = summarizeRate(cells, JOURNEY_KEYS);
      // その月に新しく受講された件数 ＝ 前の月のレポートの期間の終わりより後の日付で、この月までに受講された件数
      const prevTo = i > 0 ? reports[i - 1].periodTo : null;
      const fresh = prevTo === null ? null : cells.reduce((s, c) => s + COUNTED_KEYS.filter((k) => {
        const d = cellDate(c[k]);
        return d !== null && d > prevTo && d <= r.periodTo;
      }).length, 0);
      const perKey = new Map<string, number>(TRAINING_DEFS.map((d) => [d.key, perTrainingRate(cells, d.key).rate]));
      map.set(r.ym, { all, journey, fresh, perKey });
    });
    return map;
  }, [reports]);

  // グラフに並べる6か月と、1年前・半年前との比較
  const [checked, setChecked] = useCompareState();
  const months = useMemo(() => trendMonths(reports.map((r) => r.ym), latest.ym), [reports, latest.ym]);
  const labels = months.map(ymShort);
  const valuesOf = (at: (ym: string) => number | null): (number | null)[] => months.map(at);
  const allRateAt = (m: string): number | null => statsByYm.get(m)?.all.rate ?? null;
  const journeyRateAt = (m: string): number | null => statsByYm.get(m)?.journey.rate ?? null;
  const freshAt = (m: string): number | null => statsByYm.get(m)?.fresh ?? null;
  const allRate = lastAndDelta(valuesOf(allRateAt));
  const freshNow = lastAndDelta(valuesOf(freshAt));

  const personOptions = useMemo(() => latest.rows.filter((r) => !selfOnly || r.personKey === "me").map((r) => ({ key: r.personKey, name: r.displayName })), [latest, selfOnly]);
  const [personKey, setPersonKey] = useState<string>("");
  const selected = (selfOnly ? personOptions[0] : personOptions.find((p) => p.key === personKey)) ?? null;
  // 選んだ人の、月ごとの受講済数（その月のレポートに載っていない月は、ない）
  const personByYm = useMemo(() => {
    const map = new Map<string, { all: number; journey: number }>();
    if (!selected) return map;
    for (const r of reports) {
      const row = r.rows.find((x) => x.personKey === selected.key);
      if (row) map.set(r.ym, { all: countTaken(row.cells), journey: JOURNEY_KEYS.filter((k) => isTaken(row.cells[k])).length });
    }
    return map;
  }, [reports, selected]);
  const personAllAt = (m: string): number | null => personByYm.get(m)?.all ?? null;
  const personJourneyAt = (m: string): number | null => personByYm.get(m)?.journey ?? null;

  return (
    <div className="space-y-4">
      {reports.length < 2 && (
        <div className="card-paper p-4 text-sm" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-700)" }}>
          📈 今は1か月分のレポートだけです。毎月のレポートを取り込むたびに、受講率が上がっているかが、この画面のグラフで見えてきます。
        </div>
      )}

      <div>
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>📈 月ごとの推移</h2>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>{labels[0]}〜{labels[labels.length - 1]}の{months.length}か月分です。</p>
      </div>

      <CompareToggles months={months} hasYm={(m) => statsByYm.has(m)} checked={checked} onChange={setChecked} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="チャプターの受講率" hint="受講した件数 ÷（人数 × 講座数）。メンバーズフォーラムは含めません。比較の線は、全講座の受講率です"
          current={allRate.current === null ? "－" : `${allRate.current}%`} delta={allRate.delta} deltaUnit="ポイント">
          <TrendChart labels={labels} kind="line" yMin={0} fmt={(n) => `${n}%`}
            series={[
              { name: `全${COUNTED_KEYS.length}講座`, color: "var(--color-brand)", values: valuesOf(allRateAt) },
              { name: `基本の${JOURNEY_KEYS.length}講座`, color: "var(--color-ink-600)", dashed: true, values: valuesOf(journeyRateAt) },
            ]}
            overlays={compareOverlays(months, checked, allRateAt, "全講座・")} />
        </ChartCard>

        <ChartCard title="新しく受講された件数" hint="前の月のレポートのあと、その月までに受講された講座の件数"
          current={freshNow.current === null ? "－" : `${freshNow.current}件`} delta={freshNow.delta} deltaUnit="件">
          <TrendChart labels={labels} kind="bar" yMin={0}
            series={[{ name: "新しく受講された件数", color: "var(--color-brand)", values: valuesOf(freshAt) }]}
            overlays={compareOverlays(months, checked, freshAt)} />
        </ChartCard>
      </div>

      <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
        ※ レポートは「過去12か月」の記録です。1年前に受けた講座は、月がたつと「未受講」に戻ります（期限切れ）。そのため、新しく受講する人が増えていても、受講率が横ばいや下がることがあります。
      </p>

      <div className="card-paper p-5">
        <h3 className="font-semibold text-sm mb-1" style={{ color: "var(--color-ink-800)" }}>📚 講座ごとの受講率（{ymShort(latest.ym)}）</h3>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>講座名を押すと、説明が開きます。{prev ? `「前月との差」は、${ymShort(prev.ym)}のレポートとの比べです。` : ""}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse" style={{ minWidth: 520 }}>
            <thead>
              <tr className="text-xs text-left" style={{ color: "var(--color-ink-600)", borderBottom: "1px solid var(--color-paper-300)" }}>
                <th className="py-2 pr-3">講座</th><th className="py-2 px-2 text-right">受講した人数</th><th className="py-2 px-2 text-right">受講率</th>
                {prev && <th className="py-2 px-2 text-right">前月との差</th>}<th className="py-2 px-2 w-40" />
              </tr>
            </thead>
            <tbody>
              {TRAINING_DEFS.map((d) => {
                const now = perTrainingRate(latest.rows.map((r) => r.cells), d.key);
                const old = prev ? perTrainingRate(prev.rows.map((r) => r.cells), d.key) : null;
                const dd = old ? Math.round((now.rate - old.rate) * 10) / 10 : null;
                return (
                  <tr key={d.key} style={{ borderBottom: "1px solid var(--color-paper-300)", opacity: d.group === "reference" ? 0.65 : 1 }}>
                    <td className="py-1.5 pr-3">
                      <TrainingNameButton def={d} url={lookups.urlByKey.get(d.key)} className="underline-offset-2 hover:underline text-left" style={{ color: "var(--color-ink-900)" }}>
                        {d.header}
                      </TrainingNameButton>
                      {d.group !== "journey" && <span className="ml-1.5 text-[10px]" style={{ color: "var(--color-ink-500)" }}>{d.group === "reference" ? "参考" : "任意"}</span>}
                    </td>
                    <td className="py-1.5 px-2 text-right tabular-nums">{now.taken} / {now.people}</td>
                    <td className="py-1.5 px-2 text-right tabular-nums font-semibold">{now.rate}%</td>
                    {prev && <td className="py-1.5 px-2 text-right tabular-nums text-xs" style={{ color: dd === null || dd === 0 ? "var(--color-ink-500)" : dd > 0 ? "var(--color-success-dk)" : "var(--color-brand)" }}>
                      {dd === null ? "－" : dd > 0 ? `▲ +${dd}` : dd < 0 ? `▼ ${dd}` : "±0"}
                    </td>}
                    <td className="py-1.5 px-2">
                      <div className="h-2 rounded-full" style={{ background: "var(--color-paper-200)" }}>
                        <div className="h-2 rounded-full" style={{ width: `${now.rate}%`, background: d.group === "reference" ? "var(--color-ink-300)" : "var(--color-brand)" }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>🎓 講座ごとの受講率の推移</h2>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
          それぞれの講座を、受講した人の割合（%）で表しています。上の「過去と比べる」のチェックも、ここに反映されます。
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {TRAINING_DEFS.map((d) => {
            const at = (m: string): number | null => statsByYm.get(m)?.perKey.get(d.key) ?? null;
            const head = lastAndDelta(valuesOf(at));
            return (
              <ChartCard key={d.key} title={`${d.header}${d.group === "reference" ? "（参考）" : d.group === "journey" ? "" : "（任意）"}`}
                current={head.current === null ? "－" : `${head.current}%`} delta={head.delta} deltaUnit="ポイント">
                <TrendChart labels={labels} kind="line" yMin={0} yMax={100} height={200} fmt={(n) => `${n}%`}
                  series={[{ name: `${d.header}の受講率`, color: d.group === "reference" ? "var(--color-ink-500)" : "var(--color-brand)", values: valuesOf(at) }]}
                  overlays={compareOverlays(months, checked, at)} />
              </ChartCard>
            );
          })}
        </div>
      </div>

      <div className="card-paper p-5">
        <h3 className="font-semibold text-sm mb-2" style={{ color: "var(--color-ink-800)" }}>{selfOnly ? "🙋 あなたの推移" : "🙋 メンバーごとの推移"}</h3>
        {!selfOnly && <select value={personKey} onChange={(e) => setPersonKey(e.target.value)} aria-label="推移を見たいメンバー"
          className="rounded-xl px-3 py-2 text-sm mb-3" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }}>
          <option value="">メンバーを選ぶ</option>
          {personOptions.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>}
        {selected && (
          <ChartCard title={`${selected.name}さんの受講済数`} hint="月ごとの、受講済みの講座の数（メンバーズフォーラムを除く）。比較の線は、全講座の受講済数です。上の「過去と比べる」のチェックが反映されます">
            <TrendChart labels={labels} kind="line" yMin={0} yMax={COUNTED_KEYS.length}
              series={[
                { name: `全${COUNTED_KEYS.length}講座`, color: "var(--color-brand)", values: valuesOf(personAllAt) },
                { name: `基本の${JOURNEY_KEYS.length}講座`, color: "var(--color-ink-600)", dashed: true, values: valuesOf(personJourneyAt) },
              ]}
              overlays={compareOverlays(months, checked, personAllAt, "全講座・")} />
          </ChartCard>
        )}
        {!selected && (
          <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            {selfOnly
              ? "あなたの受講の記録が、まだ見つかっていません。レポートの名前とアプリに登録した名前が違っている可能性があります。運営にお知らせください。"
              : "メンバーを選ぶと、その人の受講済数の推移が出ます。表の名前を押しても、同じ推移が見られます。"}
          </p>
        )}
      </div>
    </div>
  );
}

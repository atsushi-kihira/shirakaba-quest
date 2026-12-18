// =============================================================
// メンバートラフィックライトレポート「チャプター分析」— メンバー平均の、月ごとの推移グラフ（6か月）
// メンバーの詳細（_stats-member-view.tsx）と同じ項目を、チャプター全員の平均で出す。
// 「1年前との比較」「半年前との比較」にチェックを入れると、過去の同じ月の値が、グラフの上に重なる。
// =============================================================
import { useMemo } from "react";
import { MTLR_CATEGORY_LABEL, MTLR_CATEGORY_ORDER, computeMtlr, type MtlrCategoryKey } from "@shared/mtlr";
import { ChartCard, TrendChart, type ChartSeries } from "./_stats-charts";
import { ymShort, type MtlrReportData } from "./_stats-shared";
import { CompareToggles } from "./_compare-toggles";
import { compareOverlays, lastAndDelta, trendMonths, useCompareState } from "./_trend-compare";

const CAT_COLOR = (k: MtlrCategoryKey) => `var(--mtlr-cat-${k})`;

/** その月の、メンバー全員の平均 */
type Avg = {
  score: number;
  cats: Record<MtlrCategoryKey, number>;
  catsTotal: number;
  tyfcbMan: number;
  givenIn: number;
  givenOut: number;
  givenTotal: number;
  receivedIn: number;
  receivedOut: number;
  receivedTotal: number;
  visitors: number;
  oneToOne: number;
  attendance: number;
  ceu: number;
  recommend: number;
  sponsor: number;
};

const r1 = (n: number): number => Math.round(n * 10) / 10;
const fmt1 = (n: number): string => String(r1(n));

function averages(report: MtlrReportData): Avg {
  const n = Math.max(report.rows.length, 1);
  const sum = { score: 0, tyfcb: 0, givenIn: 0, givenOut: 0, receivedIn: 0, receivedOut: 0, visitors: 0, oneToOne: 0, attendance: 0, ceu: 0, recommend: 0, sponsor: 0 };
  const cats = {} as Record<MtlrCategoryKey, number>;
  for (const k of MTLR_CATEGORY_ORDER) cats[k] = 0;
  for (const { raw } of report.rows) {
    const b = computeMtlr(raw);
    sum.score += raw.score;
    sum.tyfcb += raw.tyfcb;
    sum.givenIn += raw.refInGiven;
    sum.givenOut += raw.refOutGiven;
    sum.receivedIn += raw.refInReceived;
    sum.receivedOut += raw.refOutReceived;
    sum.visitors += raw.visitors;
    sum.oneToOne += raw.oneToOne;
    sum.attendance += b.attendanceRate;
    sum.ceu += raw.ceu;
    sum.recommend += raw.recommend;
    sum.sponsor += raw.sponsor;
    for (const k of MTLR_CATEGORY_ORDER) cats[k] += b.categories[k].points;
  }
  for (const k of MTLR_CATEGORY_ORDER) cats[k] = r1(cats[k] / n);
  const givenIn = r1(sum.givenIn / n);
  const givenOut = r1(sum.givenOut / n);
  const receivedIn = r1(sum.receivedIn / n);
  const receivedOut = r1(sum.receivedOut / n);
  return {
    score: r1(sum.score / n),
    cats,
    catsTotal: r1(MTLR_CATEGORY_ORDER.reduce((s, k) => s + cats[k], 0)),
    tyfcbMan: r1(sum.tyfcb / n / 10), // 千円 → 万円
    givenIn, givenOut, givenTotal: r1(givenIn + givenOut),
    receivedIn, receivedOut, receivedTotal: r1(receivedIn + receivedOut),
    visitors: r1(sum.visitors / n),
    oneToOne: r1(sum.oneToOne / n),
    attendance: r1(sum.attendance / n),
    ceu: r1(sum.ceu / n),
    recommend: r1(sum.recommend / n),
    sponsor: r1(sum.sponsor / n),
  };
}

export function MtlrChapterTrends({ reports, ym }: { reports: MtlrReportData[]; ym: string }) {
  const [checked, setChecked] = useCompareState();
  const avgByYm = useMemo(() => new Map(reports.map((r) => [r.ym, averages(r)])), [reports]);
  const months = useMemo(() => trendMonths(reports.map((r) => r.ym), ym), [reports, ym]);
  const labels = months.map(ymShort);

  /** 月ごとの値（その月のレポートがなければ null） */
  const at = (pick: (a: Avg) => number) => (m: string): number | null => {
    const a = avgByYm.get(m);
    return a ? pick(a) : null;
  };
  const values = (pick: (a: Avg) => number): (number | null)[] => months.map(at(pick));
  const compare = (pick: (a: Avg) => number, label = ""): ChartSeries[] => compareOverlays(months, checked, at(pick), label);
  const head = (pick: (a: Avg) => number) => lastAndDelta(values(pick));
  const cur = (v: number | null, unit: string): string => (v === null ? "－" : `${fmt1(v)}${unit}`);

  const score = head((a) => a.score);
  const tyfcb = head((a) => a.tyfcbMan);
  const given = head((a) => a.givenTotal);
  const received = head((a) => a.receivedTotal);
  const visitors = head((a) => a.visitors);
  const oneToOne = head((a) => a.oneToOne);
  const attendance = head((a) => a.attendance);
  const ceu = head((a) => a.ceu);
  const recommend = head((a) => a.recommend);
  const sponsor = head((a) => a.sponsor);

  // 出席率は、ふつう90%前後なので下を50%から。それより低い月があるときは0%から出す
  const attendanceAll = [...values((a) => a.attendance), ...compareAttendanceValues(months, checked, avgByYm)];
  const attendanceMin = attendanceAll.some((v) => v !== null && v < 50) ? 0 : 50;

  if (months.length === 0) return null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>📈 月ごとの推移（メンバーの平均）</h2>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
          {ymShort(months[0])}〜{ymShort(months[months.length - 1])}の{months.length}か月分です。数字は、チャプター全員の平均で、毎月ずらしながらの「直近6か月」の合計です。
        </p>
      </div>

      <CompareToggles months={months} hasYm={(m) => avgByYm.has(m)} checked={checked} onChange={setChecked} />

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="スコアの推移" hint="背景の色は 緑（70〜）・黄（50〜）・赤（30〜）・グレー" current={cur(score.current, "点")} delta={score.delta} deltaUnit="点">
          <TrendChart labels={labels} kind="line" yMin={0} yMax={100} fmt={fmt1}
            bands={[{ from: 70, to: 100, color: "var(--mtlr-green)" }, { from: 50, to: 70, color: "var(--mtlr-yellow)" }, { from: 30, to: 50, color: "var(--mtlr-red)" }, { from: 0, to: 30, color: "var(--mtlr-gray)" }]}
            series={[{ name: "平均スコア", color: "var(--color-brand)", values: values((a) => a.score) }]}
            overlays={compare((a) => a.score)} />
        </ChartCard>

        <ChartCard title="点数の内訳" hint="項目ごとの、平均点（合計＝平均スコア）。比較の線は、合計の点数です" current={cur(head((a) => a.catsTotal).current, "点")}>
          <TrendChart labels={labels} kind="stack" fmt={fmt1}
            series={MTLR_CATEGORY_ORDER.map((k) => ({ name: MTLR_CATEGORY_LABEL[k], color: CAT_COLOR(k), values: values((a) => a.cats[k]) }))}
            overlays={compare((a) => a.catsTotal, "合計・")} />
        </ChartCard>

        <ChartCard title="サンキュー金額（TYFCB）の推移" hint="1人あたりの、直近6か月のサンキュー金額（万円）。緑の目安は285万円〜" current={cur(tyfcb.current, "万円")} delta={tyfcb.delta} deltaUnit="万円">
          <TrendChart labels={labels} kind="bar" fmt={fmt1}
            series={[{ name: "サンキュー金額（万円）", color: CAT_COLOR("tyfcb"), values: values((a) => a.tyfcbMan) }]}
            overlays={compare((a) => a.tyfcbMan)} />
        </ChartCard>

        <ChartCard title="リファーラルを渡した数（内／外）" hint="1人あたりの件数。内与＝メンバーのお客様になること、外与＝チャプター外の方をメンバーに紹介すること。比較の線は、合計の件数です" current={cur(given.current, "件")} delta={given.delta} deltaUnit="件">
          <TrendChart labels={labels} kind="stack" fmt={fmt1}
            series={[
              { name: "内与（メンバーのお客様になった）", color: "var(--mtlr-cat-attendance)", values: values((a) => a.givenIn) },
              { name: "外与（チャプター外の方を紹介）", color: CAT_COLOR("referrals"), values: values((a) => a.givenOut) },
            ]}
            overlays={compare((a) => a.givenTotal, "合計・")} />
        </ChartCard>

        <ChartCard title="リファーラルをもらった数（内／外）" hint="1人あたりの件数。チャプター内（内受）とチャプター外（外受）。比較の線は、合計の件数です" current={cur(received.current, "件")} delta={received.delta} deltaUnit="件">
          <TrendChart labels={labels} kind="stack" fmt={fmt1}
            series={[
              { name: "内受（チャプター内から）", color: "var(--mtlr-cat-attendance)", values: values((a) => a.receivedIn) },
              { name: "外受（チャプター外から）", color: CAT_COLOR("ceu"), values: values((a) => a.receivedOut) },
            ]}
            overlays={compare((a) => a.receivedTotal, "合計・")} />
        </ChartCard>

        <ChartCard title="ビジターの数" hint="1人あたり、直近6か月に招待した人数（5名で満点25点）" current={cur(visitors.current, "名")} delta={visitors.delta} deltaUnit="名">
          <TrendChart labels={labels} kind="bar" fmt={fmt1}
            series={[{ name: "ビジター", color: CAT_COLOR("visitors"), values: values((a) => a.visitors) }]}
            overlays={compare((a) => a.visitors)} />
        </ChartCard>

        <ChartCard title="1to1の回数" hint="1人あたりの回数" current={cur(oneToOne.current, "回")} delta={oneToOne.delta} deltaUnit="回">
          <TrendChart labels={labels} kind="bar" fmt={fmt1}
            series={[{ name: "1to1", color: CAT_COLOR("oneToOne"), values: values((a) => a.oneToOne) }]}
            overlays={compare((a) => a.oneToOne)} />
        </ChartCard>

        <ChartCard title="CEU（学びの単位）" hint="1人あたりの単位" current={cur(ceu.current, "")} delta={ceu.delta}>
          <TrendChart labels={labels} kind="bar" fmt={fmt1}
            series={[{ name: "CEU", color: CAT_COLOR("ceu"), values: values((a) => a.ceu) }]}
            overlays={compare((a) => a.ceu)} />
        </ChartCard>

        <ChartCard title="推薦の言葉の数" hint="1人あたりの件数。点数には入りません" current={cur(recommend.current, "件")} delta={recommend.delta} deltaUnit="件">
          <TrendChart labels={labels} kind="bar" fmt={fmt1}
            series={[{ name: "推薦", color: "var(--color-ink-500)", values: values((a) => a.recommend) }]}
            overlays={compare((a) => a.recommend)} />
        </ChartCard>

        <ChartCard title="後援数" hint="1人あたりの人数（1名以上で5点）" current={cur(sponsor.current, "名")} delta={sponsor.delta} deltaUnit="名">
          <TrendChart labels={labels} kind="bar" fmt={fmt1}
            series={[{ name: "後援", color: CAT_COLOR("sponsors"), values: values((a) => a.sponsor) }]}
            overlays={compare((a) => a.sponsor)} />
        </ChartCard>

        <ChartCard title="出席率" hint="メンバー全員の平均（96%で緑・10点、88%で黄・5点）" current={cur(attendance.current, "%")} delta={attendance.delta} deltaUnit="%">
          <TrendChart labels={labels} kind="line" yMin={attendanceMin} yMax={100} fmt={fmt1}
            series={[{ name: "出席率（%）", color: CAT_COLOR("attendance"), values: values((a) => a.attendance) }]}
            overlays={compare((a) => a.attendance)} />
        </ChartCard>
      </div>
    </div>
  );
}

/** 出席率の、比較ぶんの値（縦軸の下の端を決めるのに使う） */
function compareAttendanceValues(months: string[], checked: { year: boolean; half: boolean }, avgByYm: Map<string, Avg>): (number | null)[] {
  const out: (number | null)[] = [];
  for (const o of compareOverlays(months, checked, (m) => avgByYm.get(m)?.attendance ?? null)) out.push(...o.values);
  return out;
}

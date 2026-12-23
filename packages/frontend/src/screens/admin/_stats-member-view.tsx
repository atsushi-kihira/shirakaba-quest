// =============================================================
// メンバートラフィックライトレポート：メンバー1人の分析（アドバイス・項目ごとの点数・推移グラフ・月ごとの数字の表）
// 管理画面のメンバーページと、メンバー本人のマイページで共通に使う
// =============================================================
import { Link } from "react-router-dom";
import {
  MTLR_CATEGORY_LABEL, MTLR_CATEGORY_ORDER, MTLR_COLUMNS, MTLR_HEADERS, buildImprovementPlan, computeMtlr, mtlrYmLabel,
  type AdviceItem, type MemberAdvice, type MtlrCategoryKey, type MtlrColor, type MtlrRaw,
} from "@shared/mtlr";
import { ChartCard, TrendChart } from "./_stats-charts";
import { COLOR_CLASS, cellColor, fmtJpDate, ymShort } from "./_stats-shared";
import { LinkifiedText } from "@/components/linkified-text";
import { CompareToggles } from "./_compare-toggles";
import { compareOverlays, useCompareState } from "./_trend-compare";

const COLOR_WORD: Record<MtlrColor, string> = { green: "緑", yellow: "黄", red: "赤", gray: "グレー" };
const CAT_COLOR = (k: MtlrCategoryKey) => `var(--mtlr-cat-${k})`;

const ADVICE_SECTIONS: { kind: AdviceItem["kind"]; title: string }[] = [
  { kind: "good", title: "👍 いいところ" },
  { kind: "next", title: "🎯 次の一歩" },
  { kind: "watch", title: "👀 気をつけたいところ" },
  { kind: "info", title: "📝 見方のメモ" },
];

function lastTwo(values: number[]): { current: number; delta: number | null } {
  const current = values[values.length - 1];
  return { current, delta: values.length >= 2 ? Math.round((current - values[values.length - 2]) * 10) / 10 : null };
}

export type MtlrAnalysisPoint = { ym: string; periodFrom: string; periodTo: string; raw: MtlrRaw };

type Props = {
  /** グラフの線の名前（本人の名前） */
  name: string;
  /** 月ごとの記録（古い順） */
  points: MtlrAnalysisPoint[];
  /** 月ごとの、チャプター全体の平均スコア（points と同じ並び） */
  chapterAvg: number[];
  advice: MemberAdvice | null;
  /** 表の月の名前を押したときの行き先（なければリンクにしない） */
  monthHref?: (ym: string) => string;
};

export function MtlrMemberAnalysis({ name, points, chapterAvg, advice, monthHref }: Props) {
  const last = points[points.length - 1];
  const b = computeMtlr(last.raw);
  const plan = buildImprovementPlan(last.raw);
  const labels = points.map((h) => ymShort(h.ym));
  const raws = points.map((h) => h.raw);
  const breakdowns = raws.map(computeMtlr);
  const man = (k: number) => Math.round(k) / 10; // 千円 → 万円
  const fmtMan = (n: number) => (n >= 100 ? Math.round(n).toLocaleString() : String(Math.round(n * 10) / 10));

  const score = lastTwo(raws.map((r) => r.score));
  const tyfcb = lastTwo(raws.map((r) => man(r.tyfcb)));
  const given = lastTwo(raws.map((r) => r.refInGiven + r.refOutGiven));
  const received = lastTwo(raws.map((r) => r.refInReceived + r.refOutReceived));
  const visitors = lastTwo(raws.map((r) => r.visitors));
  const oneToOne = lastTwo(raws.map((r) => r.oneToOne));
  const attendance = lastTwo(breakdowns.map((x) => x.attendanceRate));
  const ceu = lastTwo(raws.map((r) => r.ceu));

  // 「1年前との比較」「半年前との比較」：グラフの月と同じ位置に、1年前（半年前）の同じ月の値を重ねる（その月の記録がなければ線は途切れる）
  const [checked, setChecked] = useCompareState();
  const months = points.map((h) => h.ym);
  const rawByYm = new Map(points.map((h) => [h.ym, h.raw]));
  const compare = (pick: (r: MtlrRaw) => number, label = "") =>
    compareOverlays(months, checked, (m) => { const r = rawByYm.get(m); return r ? pick(r) : null; }, label);
  const attendanceOf = (r: MtlrRaw): number => computeMtlr(r).attendanceRate;
  // 出席率の縦軸の下の端：ふつうは50%から。それより低い月があるときは0%から出す
  const attendanceMin = [...raws.map(attendanceOf), ...compare(attendanceOf).flatMap((o) => o.values)].some((v) => v !== null && v < 50) ? 0 : 50;

  return (
    <>
      {/* 項目ごとの点数 */}
      <div className="card-paper p-5">
        <h2 className="font-semibold text-base mb-3" style={{ color: "var(--color-ink-800)" }}>🧮 {mtlrYmLabel(last.ym)}末の、項目ごとの点数</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {MTLR_CATEGORY_ORDER.map((k) => {
            const c = b.categories[k];
            return (
              <div key={k} className={`rounded-xl p-3 text-center ${COLOR_CLASS[c.color]}`} title={`${MTLR_CATEGORY_LABEL[k]}（${COLOR_WORD[c.color]}）`}>
                <div className="text-xs" style={{ color: "var(--color-ink-700)" }}>{MTLR_CATEGORY_LABEL[k]}</div>
                <div className="text-xl font-bold tabular-nums" style={{ color: "var(--color-ink-900)" }}>{c.points}<span className="text-xs font-medium"> / {c.max}</span></div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 「目指すアドバイス」と「読み取れること」は、広い画面では横に並べる */}
      <div className={plan && advice ? "space-y-5 xl:space-y-0 xl:grid xl:grid-cols-2 xl:gap-5 xl:items-start" : "space-y-5"}>
      {/* グリーン・90点を目指すアドバイス（黄色以下の人はグリーンへ、緑でも90点未満の人は90点以上へ） */}
      {plan && (
        <div className="card-paper p-5">
          <h2 className="font-semibold text-base mb-2" style={{ color: "var(--color-ink-800)" }}>{plan.title}</h2>
          <p className="text-sm mb-4 leading-relaxed" style={{ color: "var(--color-ink-800)" }}>{plan.summary}</p>
          <ol className="space-y-2">
            {plan.steps.map((st) => (
              <li key={st.title} className="rounded-xl px-3 py-2.5 text-sm" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
                <div className="font-medium" style={{ color: "var(--color-ink-900)" }}>{st.icon} {st.title}</div>
                <div className="mt-0.5 leading-relaxed" style={{ color: "var(--color-ink-700)" }}>{st.body}</div>
              </li>
            ))}
          </ol>
          <p className="text-xs mt-4" style={{ color: "var(--color-ink-500)" }}>
            進める順番は、「自分の努力でできるもの → ビジター → 相手のあるもの（後援・サンキュー金額）」です。数字に表れない事情は反映されていません。無理のないペースで、できるところから進めてください。
          </p>
        </div>
      )}

      {/* アドバイス */}
      {advice && (
        <div className="card-paper p-5">
          <h2 className="font-semibold text-base mb-2" style={{ color: "var(--color-ink-800)" }}>💡 このデータから読み取れること</h2>
          <p className="text-sm mb-4" style={{ color: "var(--color-ink-800)" }}>{advice.summary}</p>
          <div className="space-y-4">
            {ADVICE_SECTIONS.map((sec) => {
              const items = advice.items.filter((i) => i.kind === sec.kind);
              if (items.length === 0) return null;
              return (
                <section key={sec.kind}>
                  <h3 className="text-sm font-semibold mb-1.5" style={{ color: "var(--color-ink-700)" }}>{sec.title}</h3>
                  <ul className="space-y-2">
                    {items.map((it, idx) => {
                      const head = (
                        <>
                          {it.icon} {it.title}
                          {it.adminOnly && (
                            <span className="ml-2 align-middle text-[10px] px-1.5 py-0.5 rounded-full font-medium" title="アドバイス観点で「運営だけに見せる」にした内容です。本人の画面には出ません"
                              style={{ background: "var(--color-ink-800)", color: "white" }}>運営だけに表示</span>
                          )}
                        </>
                      );
                      // アドバイス観点から出た文章は長いので、折りたたみにする（各分類の、最初の2つだけ開いておく）
                      if (it.viewpointId) {
                        const order = items.slice(0, idx).filter((x) => x.viewpointId).length;
                        return (
                          <li key={it.viewpointId} className="rounded-xl px-3 py-2.5 text-sm" style={{ background: "var(--color-paper-100)" }}>
                            <details open={order < 2}>
                              <summary className="font-medium cursor-pointer" style={{ color: "var(--color-ink-900)" }}>{head}</summary>
                              <LinkifiedText text={it.body} newTab className="mt-1 leading-relaxed" style={{ color: "var(--color-ink-700)" }} />
                            </details>
                          </li>
                        );
                      }
                      return (
                        <li key={it.title} className="rounded-xl px-3 py-2.5 text-sm" style={{ background: "var(--color-paper-100)" }}>
                          <div className="font-medium" style={{ color: "var(--color-ink-900)" }}>{head}</div>
                          <LinkifiedText text={it.body} newTab className="mt-0.5 leading-relaxed" style={{ color: "var(--color-ink-700)" }} />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
          <p className="text-xs mt-4" style={{ color: "var(--color-ink-500)" }}>
            アドバイスは、レポートの数字から、決まったルールと「アドバイス観点」（運営が育てている伝えたいこと）で作っています。数字に表れない事情（病気・出張・入会したばかりなど）は反映されていません。
          </p>
        </div>
      )}

      </div>

      {/* グラフ */}
      <div>
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>📈 月ごとの推移</h2>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
          数字は、毎月ずらしながらの「直近6か月」の合計です。破線は、点数が上がる目安（その月までの定例会の回数にあわせた線）です。
        </p>
        <div className="mb-4">
          <CompareToggles months={months} hasYm={(m) => rawByYm.has(m)} checked={checked} onChange={setChecked} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="スコアの推移" hint="背景の色は 緑（70〜）・黄（50〜）・赤（30〜）・グレー。破線はチャプターの平均" current={`${score.current}点`} delta={score.delta} deltaUnit="点">
            <TrendChart labels={labels} kind="line" yMin={0} yMax={100}
              bands={[{ from: 70, to: 100, color: "var(--mtlr-green)" }, { from: 50, to: 70, color: "var(--mtlr-yellow)" }, { from: 30, to: 50, color: "var(--mtlr-red)" }, { from: 0, to: 30, color: "var(--mtlr-gray)" }]}
              series={[
                { name: name, color: "var(--color-brand)", values: raws.map((r) => r.score) },
                { name: "チャプター平均", color: "var(--color-ink-600)", dashed: true, values: chapterAvg },
              ]}
              overlays={compare((r) => r.score)} />
          </ChartCard>

          <ChartCard title="点数の内訳" hint="項目ごとに、何点取れているか（合計＝スコア）" current={`${b.total}点`}>
            <TrendChart labels={labels} kind="stack"
              series={MTLR_CATEGORY_ORDER.map((k) => ({ name: MTLR_CATEGORY_LABEL[k], color: CAT_COLOR(k), values: breakdowns.map((x) => x.categories[k].points) }))}
              overlays={compareOverlays(months, checked, (m) => { const r = rawByYm.get(m); return r ? computeMtlr(r).total : null; }, "合計・")} />
          </ChartCard>

          <ChartCard title="サンキュー金額（TYFCB）の推移" hint="直近6か月のサンキュー金額（万円）。緑の目安は285万円〜" current={`${fmtMan(tyfcb.current)}万円`} delta={tyfcb.delta} deltaUnit="万円">
            <TrendChart labels={labels} kind="bar" series={[{ name: "サンキュー金額（万円）", color: CAT_COLOR("tyfcb"), values: raws.map((r) => man(r.tyfcb)) }]} fmt={fmtMan}
              overlays={compare((r) => man(r.tyfcb))} />
          </ChartCard>

          <ChartCard title="リファーラルを渡した数（内／外）" hint="内与＝自分がメンバーのお客様になること、外与＝チャプター外の知人や企業をメンバーに紹介すること。破線は週1.25件ペース（25点）" current={`${given.current}件`} delta={given.delta} deltaUnit="件">
            <TrendChart labels={labels} kind="stack"
              series={[
                { name: "内与（メンバーのお客様になった）", color: "var(--mtlr-cat-attendance)", values: raws.map((r) => r.refInGiven) },
                { name: "外与（チャプター外の方を紹介）", color: CAT_COLOR("referrals"), values: raws.map((r) => r.refOutGiven) },
              ]}
              overlays={[{ name: "週1.25件ペース（25点）", color: "var(--color-ink-600)", values: breakdowns.map((x) => x.meetings * 1.25) }, ...compare((r) => r.refInGiven + r.refOutGiven, "合計・")]} />
          </ChartCard>

          <ChartCard title="リファーラルをもらった数（内／外）" hint="チャプター内（内受）とチャプター外（外受）から、もらった件数" current={`${received.current}件`} delta={received.delta} deltaUnit="件">
            <TrendChart labels={labels} kind="stack"
              series={[
                { name: "内受（チャプター内から）", color: "var(--mtlr-cat-attendance)", values: raws.map((r) => r.refInReceived) },
                { name: "外受（チャプター外から）", color: CAT_COLOR("ceu"), values: raws.map((r) => r.refOutReceived) },
              ]}
              overlays={compare((r) => r.refInReceived + r.refOutReceived, "合計・")} />
          </ChartCard>

          <ChartCard title="ビジターの数" hint="直近6か月に招待した人数。破線は5名（満点25点）" current={`${visitors.current}名`} delta={visitors.delta} deltaUnit="名">
            <TrendChart labels={labels} kind="bar" series={[{ name: "ビジター", color: CAT_COLOR("visitors"), values: raws.map((r) => r.visitors) }]}
              overlays={[{ name: "5名（25点）", color: "var(--color-ink-600)", values: raws.map(() => 5) }, ...compare((r) => r.visitors)]} />
          </ChartCard>

          <ChartCard title="1to1の回数" hint="破線は、週1回のペース（20点）" current={`${oneToOne.current}回`} delta={oneToOne.delta} deltaUnit="回">
            <TrendChart labels={labels} kind="bar" series={[{ name: "1to1", color: CAT_COLOR("oneToOne"), values: raws.map((r) => r.oneToOne) }]}
              overlays={[{ name: "週1回のペース（20点）", color: "var(--color-ink-600)", values: breakdowns.map((x) => x.meetings) }, ...compare((r) => r.oneToOne)]} />
          </ChartCard>

          <ChartCard title="出席率" hint="破線は 96%（緑・10点）と 88%（黄・5点）" current={`${attendance.current}%`} delta={attendance.delta} deltaUnit="%">
            <TrendChart labels={labels} kind="line" yMin={attendanceMin} yMax={100}
              series={[{ name: "出席率（%）", color: CAT_COLOR("attendance"), values: breakdowns.map((x) => x.attendanceRate) }]}
              overlays={[
                { name: "96%（緑）", color: "var(--mtlr-green-strong)", values: raws.map(() => 96) },
                { name: "88%（黄）", color: "var(--mtlr-yellow-strong)", values: raws.map(() => 88) },
                ...compare(attendanceOf),
              ]} fmt={(n) => `${n}`} />
          </ChartCard>

          <ChartCard title="CEU（学びの単位）" hint="破線は、週0.5を超えるペース（10点）" current={`${ceu.current}`} delta={ceu.delta}>
            <TrendChart labels={labels} kind="bar" series={[{ name: "CEU", color: CAT_COLOR("ceu"), values: raws.map((r) => r.ceu) }]}
              overlays={[{ name: "週0.5のペース（10点）", color: "var(--color-ink-600)", values: breakdowns.map((x) => x.meetings * 0.5) }, ...compare((r) => r.ceu)]} />
          </ChartCard>

          <ChartCard title="推薦・後援" hint="後援は1名以上で5点。推薦は点数には入りません。比較の線は、後援の人数です" current={`後援 ${raws[raws.length - 1].sponsor}名`}>
            <TrendChart labels={labels} kind="line"
              series={[
                { name: "後援", color: CAT_COLOR("sponsors"), values: raws.map((r) => r.sponsor) },
                { name: "推薦", color: "var(--color-ink-500)", dashed: true, values: raws.map((r) => r.recommend) },
              ]}
              overlays={compare((r) => r.sponsor, "後援・")} />
          </ChartCard>
        </div>
      </div>

      {/* 月ごとの数字（表） */}
      <div className="card-paper overflow-hidden">
        <div className="px-4 py-3 font-semibold text-sm" style={{ color: "var(--color-ink-800)", borderBottom: "1px solid var(--color-paper-300)" }}>📋 これまでの数字（新しい月が上）</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse" style={{ minWidth: 880 }}>
            <thead>
              <tr>
                <th className="sticky left-0 z-10 px-3 py-2 text-left font-semibold text-white whitespace-nowrap" style={{ background: "var(--color-brand)" }}>月</th>
                {MTLR_COLUMNS.map((c) => <th key={c} className="px-1.5 py-2 text-center font-semibold text-white whitespace-nowrap" style={{ background: "var(--color-brand)" }}>{MTLR_HEADERS[c]}</th>)}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((pt) => (
                <tr key={pt.ym} style={{ borderBottom: "1px solid var(--color-paper-300)" }}>
                  <td className="sticky left-0 z-10 px-3 py-1.5 whitespace-nowrap" style={{ background: "var(--color-paper-50)" }} title={`${fmtJpDate(pt.periodFrom)} 〜 ${fmtJpDate(pt.periodTo)}`}>
                    {monthHref
                      ? <Link to={monthHref(pt.ym)} className="font-medium hover:underline" style={{ color: "var(--color-ink-900)" }}>{mtlrYmLabel(pt.ym)}</Link>
                      : <span className="font-medium" style={{ color: "var(--color-ink-900)" }}>{mtlrYmLabel(pt.ym)}</span>}
                  </td>
                  {MTLR_COLUMNS.map((c) => {
                    const color = cellColor(c, pt.raw);
                    const v = pt.raw[c];
                    return (
                      <td key={c} className={`px-1.5 py-1.5 text-center tabular-nums ${color ? COLOR_CLASS[color] : ""}`}
                        style={{ color: c === "absent" && v > 0 ? "var(--color-brand)" : "var(--color-ink-900)", fontWeight: c === "score" ? 700 : 400, borderLeft: "1px solid var(--color-paper-300)" }}>
                        {c === "tyfcb" ? v.toLocaleString() : v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

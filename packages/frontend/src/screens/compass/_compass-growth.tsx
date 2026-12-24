// 「私の羅針盤」成長：MTLR・トレーニングの改善が事業にどう効くか、スキルの活かし方
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { mtlrYmLabel, type MtlrColor } from "@shared/mtlr";
import type { CompassAnalysis, CompassFacts } from "@shared/compass";
import { Card, Muted } from "./_compass-parts";
import { smallButton, smallButtonStyle } from "./_compass-lib";

const LIGHT: Record<MtlrColor, string> = { green: "bg-emerald-600", yellow: "bg-amber-400", red: "bg-red-500", gray: "bg-stone-400" };
const back = { from: { path: "/compass?tab=growth", label: "私の羅針盤に戻る" } };

function Effect({ children }: { children: ReactNode }) {
  return <div className="rounded-xl bg-emerald-50 px-3 py-1.5 text-sm mt-1">💡 {children}</div>;
}

export function CompassGrowth({ facts, analysis }: { facts: CompassFacts; analysis: CompassAnalysis | null }) {
  const { mtlr, training } = facts;
  const effectOf = new Map((analysis?.mtlr ?? []).map((e) => [e.key, e.effect]));
  // AIが効果を挙げた項目を先に出し、そのあとに、ほかの満点でない項目を出す
  const items = [...(mtlr?.items ?? [])].filter((i) => i.next).sort((a, b) => Number(effectOf.has(b.key)) - Number(effectOf.has(a.key)));
  const full = (mtlr?.items ?? []).filter((i) => !i.next);
  const trainingEffect = new Map((analysis?.training ?? []).map((e) => [e.key, e.effect]));
  const courses = [...(training?.untaken ?? [])].sort((a, b) => Number(trainingEffect.has(b.key)) - Number(trainingEffect.has(a.key))).slice(0, 4);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
        <Card title="MTLRを良くすると、事業にも効く" tag="fact">
          {mtlr ? (
            <>
              <Muted>総合点 <b className="text-sm">{mtlr.score}点</b>（100点満点）・{mtlrYmLabel(mtlr.ym)}のレポート</Muted>
              {items.map((i) => (
                <div key={i.key} className="py-2 border-t border-dashed first-of-type:border-t-0" style={{ borderColor: "var(--color-paper-300)" }}>
                  <h3 className="text-sm font-semibold">
                    <span className={`inline-block w-3 h-3 rounded-full mr-1.5 ${LIGHT[i.color]}`} />
                    {i.label}{"　"}<span className="tabular-nums">{i.points}/{i.max}点</span>
                  </h3>
                  <Muted>{i.next}</Muted>
                  {effectOf.has(i.key) && <Effect>{effectOf.get(i.key)}</Effect>}
                </div>
              ))}
              {full.length > 0 && <Muted className="mt-1">🟢 満点：{full.map((i) => i.label).join("・")}</Muted>}
              <div className="mt-2"><Link to="/me/stats" state={back} className={smallButton} style={smallButtonStyle}>🚦 わたしのMTLRを見る</Link></div>
            </>
          ) : <p className="text-sm">レポートに、あなたの記録がまだありません。</p>}
        </Card>
        <Card title="受けると役立つトレーニング" tag="fact">
          {training ? (
            <>
              <Muted>受講 {training.taken}/{training.total}講座（この1年間の記録）</Muted>
              {courses.map((c) => (
                <div key={c.key} className="py-2 border-t border-dashed first-of-type:border-t-0" style={{ borderColor: "var(--color-paper-300)" }}>
                  <h3 className="text-sm font-semibold">🎓 {c.label}</h3>
                  {trainingEffect.has(c.key) && <Effect>{trainingEffect.get(c.key)}</Effect>}
                </div>
              ))}
              {courses.length === 0 && <p className="text-sm">おすすめの講座は、すべて受講の記録があります。</p>}
              <div className="mt-2"><Link to="/me/training" state={back} className={smallButton} style={smallButtonStyle}>📚 わたしの受講状況を見る</Link></div>
            </>
          ) : <p className="text-sm">レポートに、あなたの記録がまだありません。</p>}
        </Card>
      </div>
      {analysis && analysis.skills.length > 0 && (
        <Card title="あなたのスキルの活かし方" tag="ai">
          <div className="grid gap-2 lg:grid-cols-3">
            {analysis.skills.map((s) => (
              <div key={s.name} className="rounded-2xl border px-3 py-2 text-sm" style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)" }}>
                <b style={{ fontFamily: "var(--font-klee)", color: "var(--color-brand)" }}>{s.name}</b>
                <div>使う場面：{s.useScene}</div>
                {s.partner && <Muted>組むと強い：{s.partner}</Muted>}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

// 「私の羅針盤」まとめ：自分の役回り・次の一歩・持ち味・分析の材料
import { Link } from "react-router-dom";
import type { CompassAnalysis, CompassFacts } from "@shared/compass";
import { Bar, Card, Muted, SourceTag } from "./_compass-parts";
import { personLink, smallButton, smallButtonStyle, primaryStyle } from "./_compass-lib";

const back = { from: { path: "/compass", label: "私の羅針盤に戻る" } };

function ActionButton({ action, primary }: { action: CompassAnalysis["actions"][number]; primary: boolean }) {
  const { type, person } = action;
  const style = primary ? primaryStyle : smallButtonStyle;
  if (person) {
    const link = personLink(person, "summary");
    const label = type === "oneonone" && person.kind === "member" ? "📅 1to1を申し込む"
      : type === "referral" ? `🤝 ${person.name}さんの情報をひらく`
      : type === "visitor" ? `🙋 ${person.name}さんの情報をひらく`
      : `👤 ${person.name}さんのページへ`;
    return <Link to={link.to} state={link.state} className={smallButton} style={style}>{label}</Link>;
  }
  const to = type === "visitor" ? { path: "/visitor-candidates", label: "🙋 ビジター招待候補をひらく" }
    : type === "referral" ? { path: "/enishi", label: "🔍 つながりそうな人を探す" }
    : type === "oneonone" ? { path: "/members", label: "📅 相手を選ぶ" }
    : null;
  return to ? <Link to={to.path} state={back} className={smallButton} style={style}>{to.label}</Link> : null;
}

function Venn({ venn }: { venn: CompassAnalysis["venn"] }) {
  const lines = (words: string[], x: number, y: number) =>
    words.map((w, i) => <text key={w} x={x} y={y + i * 15} fontSize={11}>{w}</text>);
  return (
    <svg viewBox="0 0 320 270" className="w-full h-auto max-w-sm mx-auto" role="img" aria-label="できること・求められること・仲間と届けられることが重なるテーマ" style={{ fill: "var(--color-ink-800)" }}>
      <circle cx={118} cy={102} r={82} style={{ fill: "var(--color-brand)" }} opacity={0.16} />
      <circle cx={202} cy={102} r={82} style={{ fill: "var(--color-accent)" }} opacity={0.24} />
      <circle cx={160} cy={172} r={82} style={{ fill: "var(--color-success)" }} opacity={0.2} />
      <g textAnchor="middle">
        <text x={86} y={62} fontSize={12} fontWeight={700}>できること</text>
        {lines(venn.can, 86, 80)}
        <text x={234} y={62} fontSize={12} fontWeight={700}>求められること</text>
        {lines(venn.wanted, 234, 80)}
        <text x={160} y={214} fontSize={12} fontWeight={700}>仲間と届けられる</text>
        {lines(venn.together, 160, 231)}
        <text x={160} y={125} fontSize={20}>⭐</text>
        <text x={160} y={144} fontSize={12} fontWeight={700} style={{ fill: "var(--color-brand-dk)" }}>{venn.center}</text>
      </g>
    </svg>
  );
}

function Materials({ materials }: { materials: CompassFacts["materials"] }) {
  const rows = [
    { label: "自己紹介シート", ratio: materials.selfSheet ? 1 : 0, value: materials.selfSheet ? "登録済み" : "未登録", to: "/me" },
    { label: "USP（強み）", ratio: materials.skills / 3, value: `${materials.skills}件`, to: "/me" },
    { label: "1to1メモ", ratio: materials.memos / 15, value: `${materials.memos}件`, to: "/meetings/one-on-one" },
    { label: "相手の資料", ratio: materials.sheets / 15, value: `${materials.sheets}人分`, to: "/members" },
    { label: "理想のお客様", ratio: materials.eggs / 3, value: materials.eggs > 0 ? `${materials.eggs}件` : "未入力", to: "/enishi/register" },
  ];
  return (
    <Card title="分析の材料" tag="fact">
      {rows.map((r) => (
        <Link key={r.label} to={r.to} state={back} className="grid grid-cols-[7em_1fr_5em] gap-2 items-center py-1 text-sm">
          <span>{r.label}</span>
          <Bar ratio={r.ratio} color={r.ratio >= 1 ? "var(--color-success)" : "var(--color-accent)"} />
          <span className="text-right text-xs">{r.value}</span>
        </Link>
      ))}
      <Muted className="mt-1">書き足すほど、提案が具体的になります。項目を押すと、入力する画面に移ります。</Muted>
    </Card>
  );
}

export function CompassSummary({ facts, analysis }: { facts: CompassFacts; analysis: CompassAnalysis | null }) {
  const stats = [
    { value: facts.stats.partners6m, unit: "人", label: "この6か月で1to1をした相手" },
    { value: facts.stats.deep, unit: "人", label: "2回以上会っている相手" },
    { value: facts.stats.contacts, unit: "人", label: "登録している外部人脈" },
    { value: facts.stats.openReferrals, unit: "件", label: "追いかけ中の紹介の予定" },
  ];
  return (
    <div className="flex flex-col gap-3">
      {analysis && (
        <Card>
          <p className="text-lg leading-relaxed" style={{ fontFamily: "var(--font-klee)" }}>
            あなたは「<span style={{ color: "var(--color-brand)" }}>{analysis.headline}</span>」です <SourceTag kind="ai" />
          </p>
          <p className="text-sm mt-1">{analysis.summary}</p>
        </Card>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {stats.map((s) => (
          <div key={s.label} className="card-paper rounded-2xl px-3 py-2">
            <b className="text-2xl tabular-nums" style={{ fontFamily: "var(--font-klee)", color: "var(--color-brand)" }}>{s.value}</b>
            <span className="text-sm">{s.unit}</span>
            <div className="text-xs" style={{ color: "var(--color-ink-600)" }}>{s.label}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-[1.35fr_1fr] lg:items-start">
        {analysis && analysis.actions.length > 0 && (
          <Card title="次の一歩" tag="ai">
            {analysis.actions.map((a, i) => (
              <div key={a.title} className="flex gap-3 py-2.5 border-t border-dashed first:border-t-0" style={{ borderColor: "var(--color-paper-300)" }}>
                <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center text-sm font-bold text-white" style={{ background: "var(--color-brand)" }}>{i + 1}</span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">{a.title}</h3>
                  <p className="text-xs my-1" style={{ color: "var(--color-ink-600)" }}>{a.reason}</p>
                  <ActionButton action={a} primary={i === 0} />
                </div>
              </div>
            ))}
          </Card>
        )}
        <div className="flex flex-col gap-3 min-w-0">
          {analysis && analysis.venn.center && (
            <Card title="あなたの持ち味が重なるところ" tag="ai"><Venn venn={analysis.venn} /></Card>
          )}
          <Materials materials={facts.materials} />
        </div>
      </div>
    </div>
  );
}

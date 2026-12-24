// 「私の羅針盤」仲間：組むとよさそうなパワーチーム・次に人脈を作りたい業種・業種ごとの厚さ
import { Link } from "react-router-dom";
import type { CompassAnalysis, CompassFacts } from "@shared/compass";
import { Bar, Card, Muted, PersonChip } from "./_compass-parts";
import { shortName, smallButton, smallButtonStyle } from "./_compass-lib";

function TeamMap({ team }: { team: NonNullable<CompassAnalysis["team"]> }) {
  const nodes = [
    ...team.members.map((m) => ({ key: m.person.id, top: `${shortName(m.person.name)}さん`, bottom: m.role.slice(0, 8), missing: false })),
    ...team.missing.map((m) => ({ key: m.industry, top: "募集", bottom: m.industry.slice(0, 8), missing: true })),
  ];
  const placed = nodes.map((n, i) => {
    const rad = ((-90 + (360 / nodes.length) * i) * Math.PI) / 180;
    return { ...n, x: 170 + 108 * Math.cos(rad), y: 150 + 108 * Math.sin(rad) };
  });
  return (
    <svg viewBox="0 0 340 300" className="w-full h-auto max-w-sm mx-auto" role="img"
      aria-label={`${team.theme}のチーム。${nodes.map((n) => `${n.top}${n.bottom}`).join("、")}`} style={{ fill: "var(--color-ink-800)" }}>
      {placed.map((n) => (
        <line key={n.key} x1={170} y1={150} x2={n.x} y2={n.y} strokeWidth={n.missing ? 2 : 3} strokeDasharray={n.missing ? "5 5" : undefined}
          style={{ stroke: n.missing ? "var(--color-brand)" : "var(--color-success)" }} />
      ))}
      <circle cx={170} cy={150} r={42} style={{ fill: "var(--color-brand)" }} />
      <text x={170} y={147} textAnchor="middle" fontSize={12} fontWeight={700} fill="white">あなた</text>
      <text x={170} y={164} textAnchor="middle" fontSize={10} fill="white">{team.myRole.slice(0, 8)}</text>
      {placed.map((n) => (
        <g key={n.key} textAnchor="middle">
          <circle cx={n.x} cy={n.y} r={34} strokeWidth={2.5} strokeDasharray={n.missing ? "5 4" : undefined}
            style={{ fill: "var(--color-paper-50)", stroke: n.missing ? "var(--color-brand)" : "var(--color-success)" }} />
          <text x={n.x} y={n.y - 2} fontSize={12} fontWeight={700} style={n.missing ? { fill: "var(--color-brand-dk)" } : undefined}>{n.top}</text>
          <text x={n.x} y={n.y + 13} fontSize={9}>{n.bottom}</text>
        </g>
      ))}
    </svg>
  );
}

export function CompassTeam({ facts, analysis }: { facts: CompassFacts; analysis: CompassAnalysis | null }) {
  const max = Math.max(1, ...facts.industries.map((i) => i.count));
  const team = analysis?.team;
  return (
    <div className="flex flex-col gap-3">
      {analysis && (
        <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
          {team && (
            <Card title="組むとよさそうなパワーチーム" tag="ai">
              <p className="text-sm font-semibold text-center">{team.theme}</p>
              <TeamMap team={team} />
              <div className="flex flex-wrap gap-1 justify-center mt-1">
                {team.members.map((m) => <PersonChip key={m.person.id} person={m.person} tab="team" />)}
              </div>
              {team.missing.map((m) => (
                <p key={m.industry} className="text-xs mt-2"><b style={{ color: "var(--color-brand)" }}>募集：{m.industry}</b>{"　"}{m.reason}</p>
              ))}
            </Card>
          )}
          {analysis.industries.length > 0 && (
            <Card title="次に人脈をつくりたい業種" tag="ai">
              {analysis.industries.map((i, n) => (
                <div key={i.name} className="py-2 border-t border-dashed first:border-t-0" style={{ borderColor: "var(--color-paper-300)" }}>
                  <h3 className="text-sm font-semibold">{["🥇", "🥈", "🥉"][n]} {i.name}</h3>
                  <Muted>{i.reason}</Muted>
                  {i.howToFind && <Muted>見つけ方：{i.howToFind}</Muted>}
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    {i.person && <PersonChip person={i.person} tab="team" />}
                    <Link to="/enishi" className={smallButton} style={smallButtonStyle}>🔍 つながりそうな人を探す</Link>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}
      <Card title="業種ごとの、つながりの厚さ" tag="fact">
        <div className="grid lg:grid-cols-2 lg:gap-x-6">
          {facts.industries.map((i) => (
            <div key={i.key} className="grid grid-cols-[13em_1fr_3em] gap-2 items-center py-1 text-sm">
              <span className="truncate">{i.label}</span>
              <Bar ratio={i.count / max} color={i.count >= max * 0.5 ? "var(--color-success)" : i.count <= 1 ? "var(--color-brand)" : "var(--color-accent)"} />
              <span className="text-right tabular-nums">{i.count}人</span>
            </div>
          ))}
        </div>
        <Muted className="mt-1">1to1をしたメンバーと、登録している外部人脈を、専門分野の言葉で分けて数えています。</Muted>
      </Card>
    </div>
  );
}

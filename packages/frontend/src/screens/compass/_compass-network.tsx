// 「私の羅針盤」つながり：自分を中心にした地図・関係が深い人・そろそろ声をかけたい人
import { useState } from "react";
import { Link } from "react-router-dom";
import type { CompassAnalysis, CompassFacts, CompassNode } from "@shared/compass";
import { Bar, Card, Muted } from "./_compass-parts";
import { personLink, shortName, smallButton, smallButtonStyle, primaryStyle } from "./_compass-lib";

/** 地図の丸を置く場所（角度・中心からの距離）。関係が深い順に使う */
const SLOTS: [number, number][] = [
  [-90, 72], [30, 72], [150, 72],
  [-30, 118], [90, 118], [-150, 118],
  [-60, 152], [-120, 152], [60, 152], [120, 152], [180, 150], [0, 150],
];

const keyOf = (n: { kind: string; id: string }) => `${n.kind}:${n.id}`;
const colorOf = (n: CompassNode) => (n.kind === "member" ? "var(--color-brand)" : "var(--color-saturday)");
const monthOf = (sec: number | null) => (sec ? new Date(sec * 1000).toLocaleDateString("ja-JP", { year: "numeric", month: "long" }) : "日付なし");

function PersonPanel({ node }: { node: CompassNode }) {
  const link = personLink(node, "network");
  const rows = [
    ["1to1", `${node.count}回（最後は${monthOf(node.lastAt)}）`],
    ["専門・事業", node.expertise],
    ["求めている紹介", node.wanted],
  ].filter(([, v]) => v);
  return (
    <Card>
      <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)" }}>{node.name}さん</h2>
      <Muted>{node.kind === "member" ? "メンバー" : "外部人脈"}{node.label && `・${node.label}`}</Muted>
      <dl className="grid grid-cols-[7em_1fr] gap-x-2 gap-y-1 my-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-xs pt-0.5" style={{ color: "var(--color-ink-500)" }}>{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      <Link to={link.to} state={link.state} className={smallButton} style={smallButtonStyle}>👤 くわしく見る</Link>
    </Card>
  );
}

function NetworkMap({ nodes, lit, selected, onSelect }: {
  nodes: CompassNode[];
  lit: Set<string> | null;
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <svg viewBox="0 0 360 360" className="w-full h-auto max-w-md mx-auto" role="group" aria-label="あなたを中心にしたつながりの地図">
      {[72, 118, 152].map((r) => (
        <circle key={r} cx={180} cy={180} r={r} fill="none" strokeDasharray="3 5" style={{ stroke: "var(--color-paper-300)" }} />
      ))}
      {nodes.map((n, i) => {
        const [deg, dist] = SLOTS[i];
        const rad = (deg * Math.PI) / 180;
        const x = 180 + dist * Math.cos(rad);
        const y = 180 + dist * Math.sin(rad);
        const size = Math.min(n.count, 5);
        const r = 15 + size * 1.6;
        const key = keyOf(n);
        const dim = lit !== null && !lit.has(key);
        return (
          <g key={key} role="button" tabIndex={0} aria-label={`${n.name}さん`} aria-pressed={selected === key} className="cursor-pointer" opacity={dim ? 0.18 : 1}
            onClick={() => onSelect(key)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(key); } }}>
            <line x1={180} y1={180} x2={x} y2={y} strokeWidth={size * 1.6} opacity={0.35} style={{ stroke: colorOf(n) }} />
            <circle cx={x} cy={y} r={r} strokeWidth={selected === key ? 3 : 0} style={{ fill: colorOf(n), stroke: "var(--color-accent)" }} />
            <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="white">{shortName(n.name)}</text>
            <text x={x} y={y + r + 10} textAnchor="middle" fontSize={9}
              style={{ fill: "var(--color-ink-800)", stroke: "var(--color-paper-50)", strokeWidth: 3, paintOrder: "stroke" }}>
              {n.label.slice(0, 7)}
            </text>
          </g>
        );
      })}
      <circle cx={180} cy={180} r={28} strokeWidth={3} style={{ fill: "var(--color-accent)", stroke: "var(--color-paper-50)" }} />
      <text x={180} y={185} textAnchor="middle" fontSize={12} fontWeight={700} fill="white">あなた</text>
    </svg>
  );
}

export function CompassNetwork({ facts, analysis }: { facts: CompassFacts; analysis: CompassAnalysis | null }) {
  const nodes = facts.network.slice(0, SLOTS.length);
  const [selected, setSelected] = useState("");
  const [theme, setTheme] = useState(-1);
  const current = nodes.find((n) => keyOf(n) === selected) ?? nodes[0];
  const themes = analysis?.themes ?? [];
  const lit = theme >= 0 && themes[theme] ? new Set(themes[theme].people.map(keyOf)) : null;
  const max = Math.max(1, ...nodes.map((n) => n.count));

  if (nodes.length === 0) {
    return (
      <Card title="つながりの地図" tag="fact">
        <p className="text-sm mb-3">1to1の記録がまだありません。1to1が完了すると、ここに地図ができます。</p>
        <Link to="/members" className={smallButton} style={primaryStyle}>📅 1to1の相手を探す</Link>
      </Card>
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[1.35fr_1fr] lg:items-start">
      <Card title="つながりの地図" tag="fact">
        {themes.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {[{ label: "すべて", i: -1 }, ...themes.map((t, i) => ({ label: `${t.emoji} ${t.title}`, i }))].map((b) => (
              <button key={b.i} type="button" aria-pressed={theme === b.i} onClick={() => setTheme(b.i)} className={`${smallButton} max-w-full truncate`}
                style={theme === b.i ? { borderColor: "var(--color-ink-800)", background: "var(--color-ink-800)", color: "white" } : smallButtonStyle}>
                {b.label}
              </button>
            ))}
          </div>
        )}
        <NetworkMap nodes={nodes} lit={lit} selected={current ? keyOf(current) : ""} onSelect={setSelected} />
        <div className="flex flex-wrap justify-center gap-3 text-xs mt-1" style={{ color: "var(--color-ink-600)" }}>
          <span><i className="inline-block w-2.5 h-2.5 rounded-full mr-1" style={{ background: "var(--color-brand)" }} />メンバー</span>
          <span><i className="inline-block w-2.5 h-2.5 rounded-full mr-1" style={{ background: "var(--color-saturday)" }} />外部人脈</span>
          <span>中心に近いほど深い</span>
        </div>
        <Muted className="mt-1 text-center">丸を押すと、その方の情報が出ます。</Muted>
      </Card>
      <div className="flex flex-col gap-3 min-w-0">
        {current && <PersonPanel node={current} />}
        <Card title="関係が深い人" tag="fact">
          {nodes.slice(0, 5).map((n) => (
            <div key={keyOf(n)} className="grid grid-cols-[9em_1fr_3em] gap-2 items-center py-1 text-sm">
              <span className="truncate">{n.name}さん</span>
              <Bar ratio={n.count / max} />
              <span className="text-right tabular-nums">{n.count}回</span>
            </div>
          ))}
          <Muted className="mt-1">深さは、1to1の回数と、最後に会った日で決めています。</Muted>
        </Card>
        {facts.reconnect.length > 0 && (
          <Card title="⏰ そろそろ声をかけたい人" tag="fact">
            {facts.reconnect.map((n) => {
              const link = personLink(n, "network");
              return (
                <div key={keyOf(n)} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="text-sm min-w-0">{n.name}さん<span className="text-xs ml-1" style={{ color: "var(--color-ink-500)" }}>最後は{monthOf(n.lastAt)}</span></span>
                  <Link to={link.to} state={link.state} className={`${smallButton} shrink-0`} style={smallButtonStyle}>ひらく</Link>
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </div>
  );
}

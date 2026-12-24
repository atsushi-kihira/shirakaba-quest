// 「私の羅針盤」の画面で共通に使う部品
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { CompassPersonRef } from "@shared/compass";
import { personLink, primaryStyle, smallButton, type CompassTab } from "./_compass-lib";

export function PersonChip({ person, tab }: { person: CompassPersonRef; tab: CompassTab }) {
  const link = personLink(person, tab);
  return (
    <Link to={link.to} state={link.state} className="inline-block text-xs px-2.5 py-1 rounded-full border"
      style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-700)" }}>
      {person.name}さん
    </Link>
  );
}

export function SourceTag({ kind }: { kind: "fact" | "ai" }) {
  return (
    <span className={`inline-block align-middle text-[11px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap ${kind === "fact" ? "bg-sky-100 text-sky-800" : "bg-rose-100 text-rose-800"}`}>
      {kind === "fact" ? "記録から" : "AIの提案"}
    </span>
  );
}

export function Card({ title, tag, children, className = "" }: { title?: ReactNode; tag?: "fact" | "ai"; children: ReactNode; className?: string }) {
  return (
    <div className={`card-paper rounded-3xl p-4 min-w-0 ${className}`}>
      {title && (
        <h2 className="text-base font-semibold mb-2" style={{ fontFamily: "var(--font-klee)" }}>
          {title} {tag && <SourceTag kind={tag} />}
        </h2>
      )}
      {children}
    </div>
  );
}

export function Muted({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-xs leading-relaxed ${className}`} style={{ color: "var(--color-ink-500)" }}>{children}</p>;
}

export function Bar({ ratio, color = "var(--color-accent)" }: { ratio: number; color?: string }) {
  return (
    <div className="h-2.5 rounded-full overflow-hidden" style={{ background: "var(--color-paper-200)" }}>
      <div className="h-full rounded-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`, background: color }} />
    </div>
  );
}

/** AIの分析がまだないときに、各タブに出す案内 */
export function NeedAnalysis({ onGo }: { onGo: () => void }) {
  return (
    <Card>
      <p className="text-sm mb-2">AIの分析をすると、ここに提案を表示します。</p>
      <button type="button" className={smallButton} style={primaryStyle} onClick={onGo}>🧭 まとめの画面で分析する</button>
    </Card>
  );
}

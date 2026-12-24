// =============================================================
// 1to1の詳細画面の枠（外部の方・メンバー同士で共通）
// PCは2列（左＝日時・お相手、右＝完了の記録・メモ・操作）。略歴・GAINSなどの資料は長くなるので、
// 2列の下に横幅いっぱいで置く（wide。中の項目は2列に並ぶ）。
// スマホは1列で、各まとまりの order の順に並べる
// =============================================================
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

export function DetailScreen({ back, title, subtitle, badge, error, left, right, wide }: {
  back: { label: string; goBack: () => void };
  title: ReactNode;
  subtitle: ReactNode;
  badge: { label: string; tone: "ok" | "warn" | "off" };
  error?: string | null;
  left: ReactNode;
  right: ReactNode;
  wide?: ReactNode;
}) {
  const tone = badge.tone === "ok" ? { background: "rgba(90,140,92,0.12)", color: "var(--color-success)" }
    : badge.tone === "warn" ? { background: "rgba(181,56,75,0.1)", color: "var(--color-brand)" }
    : { background: "var(--color-paper-300)", color: "var(--color-ink-500)" };
  return (
    <div className="px-4 py-6 pb-24 max-w-2xl lg:max-w-6xl mx-auto">
      <button onClick={back.goBack} className="flex items-center gap-1.5 text-sm mb-4" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={16} />
        {back.label}に戻る
      </button>
      <div className="flex items-start gap-3 mb-4">
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-semibold break-words" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>🤝 {title}</h1>
          <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>{subtitle}</p>
        </div>
        <span className="shrink-0 text-xs px-2.5 py-1 rounded-full font-medium" style={tone}>{badge.label}</span>
      </div>
      {error && (
        <div className="p-3 rounded-xl mb-3 text-sm" style={{ background: "rgba(181,56,75,0.1)", color: "var(--color-brand)" }}>{error}</div>
      )}
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-6 lg:items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-3 lg:min-w-0">{left}</div>
        <div className="contents lg:flex lg:flex-col lg:gap-3 lg:min-w-0">{right}</div>
        <div className="contents lg:flex lg:flex-col lg:gap-3 lg:min-w-0 lg:col-span-2">{wide}</div>
      </div>
    </div>
  );
}

/** 見出しつきのまとまり。order は、スマホでの並び順（例: "order-1"） */
export function DetailCard({ title, action, className = "", children }: {
  title: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`card-paper rounded-2xl p-4 min-w-0 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink-700)" }}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** 「項目名：内容」の並び */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5em_minmax(0,1fr)] gap-x-2 text-sm">
      <span className="text-xs pt-0.5" style={{ color: "var(--color-ink-500)" }}>{label}</span>
      <div className="min-w-0 break-words" style={{ color: "var(--color-ink-800)" }}>{children}</div>
    </div>
  );
}

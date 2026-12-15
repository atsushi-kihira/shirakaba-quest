// =============================================================
// 会議URLの表示（リンク＋「コピー」ボタン）
// 1to1の日時が決まったあとの各画面で共通に使う。URLは全文を折り返して表示し、ワンタップでコピーできる。
// =============================================================
import { useState } from "react";
import { Check, Copy, Link2 } from "lucide-react";

export function ConferenceUrlRow({ url, label = "会議URL", className = "" }: { url: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  function copy(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const done = () => { setCopied(true); setTimeout(() => setCopied(false), 2000); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done).catch(() => undefined);
  }

  return (
    <div className={`flex items-start gap-2 ${className}`}>
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
        className="flex-1 min-w-0 text-xs font-medium underline underline-offset-2 break-all flex items-start gap-1.5"
        style={{ color: "var(--color-brand)" }}>
        <Link2 size={13} className="shrink-0 mt-0.5" />
        <span>{label}: {url}</span>
      </a>
      <button type="button" onClick={copy} aria-label={`${label}をコピー`}
        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition"
        style={{
          background: copied ? "rgba(90,140,92,0.15)" : "var(--color-paper-200)",
          color: copied ? "var(--color-success)" : "var(--color-ink-700)",
        }}>
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {copied ? "コピーしました" : "コピー"}
      </button>
    </div>
  );
}

// =============================================================
// 管理画面「トレーニングレポート」— 講座名を押すと出る説明（ポップアップ）
// =============================================================
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Info, X } from "lucide-react";
import { TRAINING_GROUP_LABEL, type TrainingDef } from "@shared/training";

const LEVEL_LABEL: Record<TrainingDef["level"], string> = {
  required: "修了必須",
  recommended: "受講推奨",
  optional: "任意",
  reference: "参考データ",
};

export function TrainingInfoDialog({ def, url, onClose }: { def: TrainingDef; url?: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(40,30,20,0.45)" }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={def.label}
        className="card-paper w-full max-w-lg max-h-[85vh] overflow-y-auto p-5 relative" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label="閉じる" className="absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center"
          style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          <X size={16} />
        </button>
        <div className="flex flex-wrap gap-1.5 mb-2 pr-8">
          <span className="text-xs px-2.5 py-0.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>{TRAINING_GROUP_LABEL[def.group]}</span>
          <span className="text-xs px-2.5 py-0.5 rounded-full font-medium"
            style={{ background: def.level === "required" ? "#fdecec" : "var(--color-paper-200)", color: def.level === "required" ? "var(--color-brand-dk)" : "var(--color-ink-700)" }}>
            {LEVEL_LABEL[def.level]}
          </span>
        </div>
        <h2 className="text-lg font-semibold mb-1 pr-8" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{def.label}</h2>
        <p className="text-sm mb-3" style={{ color: "var(--color-ink-600)" }}>{def.summary}</p>

        <dl className="text-sm space-y-3">
          <div>
            <dt className="text-xs font-semibold mb-0.5" style={{ color: "var(--color-ink-500)" }}>🗓️ 受ける時期</dt>
            <dd style={{ color: "var(--color-ink-900)" }}>{def.timing}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold mb-0.5" style={{ color: "var(--color-ink-500)" }}>📖 どんな講座？</dt>
            <dd className="leading-relaxed" style={{ color: "var(--color-ink-800)" }}>{def.detail}</dd>
          </div>
          {def.advice && (
            <div className="rounded-xl px-3 py-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
              <dt className="text-xs font-semibold mb-0.5" style={{ color: "var(--color-ink-500)" }}>💡 まだ受けていない方へ</dt>
              <dd className="leading-relaxed" style={{ color: "var(--color-ink-800)" }}>{def.advice}</dd>
            </div>
          )}
        </dl>

        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>
            くわしい説明のページを開く<ExternalLink size={14} />
          </a>
        ) : (
          <p className="mt-4 text-xs" style={{ color: "var(--color-ink-500)" }}>
            申込や日程は、BNIコネクトからリンクされているリージョンのウェブサイトで確認できます。
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** 講座名のボタン。押すと、その講座の説明が開く */
export function TrainingNameButton({ def, url, children, className, style }: {
  def: TrainingDef; url?: string; children?: ReactNode; className?: string; style?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={`「${def.label}」の説明を見る`} className={className} style={style}>
        {children ?? def.label}
        <Info size={11} className="inline-block ml-0.5 align-[-1px] opacity-70" aria-hidden="true" />
      </button>
      {open && <TrainingInfoDialog def={def} url={url} onClose={() => setOpen(false)} />}
    </>
  );
}

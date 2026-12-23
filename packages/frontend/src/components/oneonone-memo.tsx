// =============================================================
// 1to1メモ
// ・OneOnOneMemo … 1件の1to1のメモ。いつでも書き直せる（自分だけに見える）
// ・MemoField    … 1to1を申し込むときの入力欄
// =============================================================
import { useState } from "react";
import { Loader2, Pencil, Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { useOneOnOneMemo, useSaveOneOnOneMemo } from "@/hooks/use-oneonone-memos";
import { ONEONONE_MEMO_MAX, type OneOnOneMemoKind } from "@shared/oneonone-memo";

const PLACEHOLDER = "話したいこと・聞きたいこと、終わったあとの振り返りなど（相手には見えません）";

const areaStyle = { background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" };

/**
 * alwaysOpen は、詳細画面用（入力欄をいつも出す）。
 * ふだんは内容だけを見せて、「直す」「1to1メモを書く」で入力欄を開く
 */
export function OneOnOneMemo({ kind, refId, alwaysOpen, className = "" }: {
  kind: OneOnOneMemoKind;
  refId: string;
  alwaysOpen?: boolean;
  className?: string;
}) {
  const { body, ready, failed } = useOneOnOneMemo(kind, refId);
  const save = useSaveOneOnOneMemo(kind, refId);
  // 手を付けるまでは null（保存してある内容を、そのまま表示する）
  const [draft, setDraft] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const value = draft ?? body;
  const changed = draft !== null && draft.trim() !== body;

  function submit() {
    save.mutate(value, { onSuccess: () => { setDraft(null); setEditing(false); } });
  }

  if (failed) {
    return <p className={`text-xs ${className}`} style={{ color: "var(--color-ink-400)" }}>1to1メモを読み込めませんでした。画面を開き直してください。</p>;
  }

  if (!alwaysOpen && !editing) {
    if (!ready) return null;
    return body ? (
      <div className={`rounded-xl px-2.5 py-2 ${className}`} style={{ background: "var(--color-paper-50)" }}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>📝 1to1メモ</span>
          <button type="button" onClick={() => { save.reset(); setEditing(true); }} className="text-[11px] flex items-center gap-0.5" style={{ color: "var(--color-ink-400)" }}>
            <Pencil size={10} />直す
          </button>
        </div>
        <p className="text-xs whitespace-pre-wrap break-words line-clamp-3" style={{ color: "var(--color-ink-700)" }}>{body}</p>
      </div>
    ) : (
      <button type="button" onClick={() => { save.reset(); setEditing(true); }}
        className={`text-[11px] flex items-center gap-0.5 ${className}`} style={{ color: "var(--color-brand)" }}>
        <Plus size={11} />1to1メモを書く
      </button>
    );
  }

  return (
    <div className={`space-y-1.5 ${className}`}>
      {!alwaysOpen && <p className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>📝 1to1メモ</p>}
      <textarea value={value} onChange={(e) => setDraft(e.target.value)} disabled={!ready} maxLength={ONEONONE_MEMO_MAX}
        rows={alwaysOpen ? 5 : 3} placeholder={PLACEHOLDER} aria-label="1to1メモ" autoFocus={!alwaysOpen}
        className="w-full px-3 py-2 rounded-xl text-sm outline-none border resize-y disabled:opacity-60" style={areaStyle} />
      {(!alwaysOpen || changed) && (
        <div className="flex gap-2">
          <button type="button" onClick={submit} disabled={save.isPending || !ready}
            className="flex-1 py-2 rounded-xl text-xs font-medium text-white flex items-center justify-center gap-1 disabled:opacity-50"
            style={{ background: "var(--color-brand)" }}>
            {save.isPending && <Loader2 size={12} className="animate-spin" />}
            メモを保存する
          </button>
          <button type="button" onClick={() => { setDraft(null); setEditing(false); save.reset(); }}
            className="px-4 py-2 rounded-xl text-xs" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
            やめる
          </button>
        </div>
      )}
      {alwaysOpen && !changed && save.isSuccess && <p className="text-xs" style={{ color: "var(--color-success)" }}>保存しました</p>}
      {save.isError && (
        <p className="text-xs" style={{ color: "var(--color-brand)" }}>
          {save.error instanceof ApiError ? save.error.message : "保存できませんでした。もう一度お試しください。"}
        </p>
      )}
    </div>
  );
}

/** 申し込みの入力欄 */
export function MemoField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>1to1メモ（任意）</label>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={ONEONONE_MEMO_MAX} rows={3}
        placeholder={PLACEHOLDER} aria-label="1to1メモ"
        className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border resize-y" style={areaStyle} />
      <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>あなただけのメモです。あとから、いつでも書き直せます。</p>
    </div>
  );
}

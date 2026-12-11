// =============================================================
// 「ビジター招待候補」の入力ダイアログ（新しく候補にする／内容を直す）
//   招待予定の定例会の日・ビジター登録予定日・ステータス・メモ。
//   終了（参加・保留・取りやめ）した人は、日付を決め直すか、ステータスを戻すと、また追いかける対象（アクティブ）に戻せる。
// =============================================================
import { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { useSaveVisitorCandidate, useDeleteVisitorCandidate } from "@/hooks/use-visitor-candidates";
import { ApiError } from "@/lib/api";
import { visitorStatusSolid, visitorStatusTint } from "@/lib/visitor-status-style";
import {
  VISITOR_STATUSES, VISITOR_STATUS_LABEL, isVisitorStatusEnded,
  type VisitorCandidate, type VisitorCandidateStatus,
} from "@shared/visitor-candidates";

export type VisitorModalTarget = {
  contactId: string;
  contactName: string;
  /** すでに候補になっているときの内容。ないときは、新しく候補にする */
  existing?: VisitorCandidate;
};

const inputStyle = { background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" } as const;

export function VisitorCandidateModal({ target, onClose }: { target: VisitorModalTarget; onClose: () => void }) {
  const { existing } = target;
  const save = useSaveVisitorCandidate();
  const remove = useDeleteVisitorCandidate();
  const [inviteDate, setInviteDate] = useState(existing?.inviteDate ?? "");
  const [registerDate, setRegisterDate] = useState(existing?.registerDate ?? "");
  const [status, setStatus] = useState<VisitorCandidateStatus>(existing?.status ?? "not_started");
  const [note, setNote] = useState(existing?.note ?? "");
  const [statusTouched, setStatusTouched] = useState(false);
  const [reactivated, setReactivated] = useState(false);
  const [error, setError] = useState("");
  const wasEnded = existing?.ended ?? false;

  // 終了した人の日程を決め直したら、ステータスも「未着手」に戻す（もう一度追いかける対象にする。あとから変えてもよい）
  function onDateChange(set: (v: string) => void, v: string) {
    set(v);
    if (wasEnded && !statusTouched && isVisitorStatusEnded(status)) {
      setStatus("not_started");
      setReactivated(true);
    }
  }

  const pending = save.isPending || remove.isPending;
  const ended = useMemo(() => isVisitorStatusEnded(status), [status]);

  async function submit() {
    setError("");
    try {
      await save.mutateAsync({ contactId: target.contactId, inviteDate: inviteDate || null, registerDate: registerDate || null, status, note });
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "保存できませんでした。少し待ってから、もう一度お試しください");
    }
  }

  async function drop() {
    if (!existing) return;
    if (!confirm(`「${target.contactName}さん」を、ビジター招待候補から外しますか？（外部人脈からは消えません）`)) return;
    setError("");
    try {
      await remove.mutateAsync(existing.id);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "外せませんでした。少し待ってから、もう一度お試しください");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }} role="dialog" aria-modal="true" aria-label="ビジター招待候補">
      <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>🎟️ ビジター招待候補</h2>
            <p className="text-sm mt-0.5 break-words" style={{ color: "var(--color-ink-700)" }}>{target.contactName}さん</p>
          </div>
          <button type="button" onClick={onClose} aria-label="閉じる" className="p-1.5 rounded-xl shrink-0" style={{ color: "var(--color-ink-400)" }}><X size={18} /></button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>招待予定の定例会の日</label>
            <input type="date" value={inviteDate} onChange={(e) => onDateChange(setInviteDate, e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border" style={inputStyle} />
            <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>まだ決まっていなければ、空のままで大丈夫です。ホームには、この日が近い順に並びます。</p>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>ビジター登録予定日</label>
            <input type="date" value={registerDate} onChange={(e) => onDateChange(setRegisterDate, e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border" style={inputStyle} />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>ステータス</label>
            <div className="flex flex-wrap gap-1.5">
              {VISITOR_STATUSES.map((s) => {
                const on = status === s;
                return (
                  <button key={s} type="button" aria-pressed={on}
                    onClick={() => { setStatus(s); setStatusTouched(true); setReactivated(false); }}
                    className="px-3 py-1.5 rounded-full text-xs font-medium transition"
                    style={on ? { ...visitorStatusSolid(s), fontWeight: 700 } : visitorStatusTint(s)}>
                    {VISITOR_STATUS_LABEL[s]}
                  </button>
                );
              })}
            </div>
            {reactivated && (
              <p className="text-[11px] mt-1.5" style={{ color: "var(--color-success)" }}>日程を決め直したので、「未着手」に戻しました。もう一度、追いかける人の一覧に入ります（ステータスは、変えられます）。</p>
            )}
            {ended && (
              <p className="text-[11px] mt-1.5" style={{ color: "var(--color-ink-500)" }}>
                「{VISITOR_STATUS_LABEL[status]}」にすると、ふだんの一覧からは外れ、「終了した人」にまとまります。あとから、また戻せます。
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>メモ（任意）</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="例：来月の定例会に、Aさんの紹介で来てもらう予定"
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border resize-none" style={inputStyle} />
          </div>

          {error && <p role="alert" className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>{error}</p>}

          <button type="button" onClick={submit} disabled={pending}
            className="w-full py-3.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
            {save.isPending && <Loader2 size={16} className="animate-spin" />}
            {existing ? "この内容で保存する" : "ビジター招待候補にする"}
          </button>
          {existing && (
            <button type="button" onClick={drop} disabled={pending} className="w-full text-xs underline disabled:opacity-50" style={{ color: "var(--color-ink-500)" }}>
              候補から外す
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

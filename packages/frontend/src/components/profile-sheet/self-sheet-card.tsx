// =============================================================
// マイページの「自分の略歴・GAINS・1to1シート」
//   ・シートを読み込む（AIで項目に整理）・編集・削除
//   ・ほかのメンバーに見せるかどうか（初期値は「自分だけ」）
// =============================================================
import { useState } from "react";
import { Loader2, Pencil, FileUp, Trash2, Lock, Users } from "lucide-react";
import { ApiError } from "@/lib/api";
import type { SelfSheetVisibility } from "@shared/types";
import { ProfileSheetImportModal } from "./profile-sheet-import-modal";
import { ProfileSheetTable } from "./profile-sheet-table";
import { selfToFields, selfToProfileSheet, useDeleteSelfSheet, useSelfSheet, useSetSelfSheetVisibility } from "./self-sheet-shared";

const VISIBILITY_OPTIONS: { value: SelfSheetVisibility; title: string; desc: string; icon: typeof Lock }[] = [
  { value: "private", title: "自分だけが見る", desc: "ほかのメンバーには、見えません", icon: Lock },
  { value: "members", title: "メンバーに公開する", desc: "ほかのメンバーが、あなたの詳細画面で見られます（連絡手段は、1to1をした人だけに見えます）", icon: Users },
];

export function SelfSheetCard({ myName }: { myName: string }) {
  const { data: sheet, isLoading, isError } = useSelfSheet();
  const del = useDeleteSelfSheet();
  const setVis = useSetSelfSheetVisibility();
  const [modal, setModal] = useState<null | "import" | "edit">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subject = { type: "member" as const, id: null, name: myName };

  return (
    <section className="card-paper rounded-3xl p-5" aria-label="自分の略歴・GAINS・1to1シート">
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 mb-1">
        <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
          📎 自分の略歴・GAINS・1to1シート
        </h2>
        {sheet && (
          <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full"
            style={{ background: sheet.visibility === "members" ? "rgba(212,160,59,0.18)" : "rgba(90,140,92,0.14)", color: "var(--color-ink-700)" }}>
            {sheet.visibility === "members" ? "👥 メンバーに公開中" : "🔒 自分だけが見られます"}
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-6"><Loader2 className="animate-spin" style={{ color: "var(--color-brand)" }} /></div>
      ) : isError ? (
        <p className="text-sm py-4" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。少し待ってから、もう一度開いてください。</p>
      ) : !sheet ? (
        <div>
          <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
            あなたの略歴シート・GAINSシート・1to1シート（PDF・画像・テキスト）を読み込むと、決まった項目に整理して残せます。
            読み込んだだけでは、あなただけが見られます。メンバーにも見せたいときは、読み込んだあとに、公開の設定を選べます。
          </p>
          <button onClick={() => setModal("import")}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>
            <FileUp size={16} /> シートを読み込む
          </button>
        </div>
      ) : (
        <div className="mt-2">
          <ProfileSheetTable sheet={selfToFields(sheet)} hideKeys={["oneononeDate", "impression"]} />

          <fieldset className="mt-4 rounded-2xl p-3 space-y-2" style={{ background: "var(--color-paper-200)" }}>
            <legend className="px-1 text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>ほかのメンバーに見せますか？</legend>
            {VISIBILITY_OPTIONS.map((o) => (
              <label key={o.value} className="flex items-start gap-2 cursor-pointer">
                <input type="radio" name="self-sheet-visibility" className="mt-1" checked={sheet.visibility === o.value} disabled={setVis.isPending}
                  onChange={() => {
                    setError(null);
                    setVis.mutate(o.value, { onError: (e) => setError(e instanceof ApiError ? e.message : "設定を保存できませんでした。もう一度お試しください") });
                  }} />
                <span>
                  <span className="flex items-center gap-1 text-sm font-semibold" style={{ color: "var(--color-ink-900)" }}><o.icon size={13} /> {o.title}</span>
                  <span className="block text-[11px]" style={{ color: "var(--color-ink-500)" }}>{o.desc}</span>
                </span>
              </label>
            ))}
            {setVis.isPending && <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>保存しています…</p>}
          </fieldset>

          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button onClick={() => setModal("edit")} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-medium"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
              <Pencil size={13} /> 編集する
            </button>
            <button onClick={() => setModal("import")} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-medium"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
              <FileUp size={13} /> 資料から読み取り直す
            </button>
            {confirmDelete ? (
              <span className="inline-flex items-center gap-2 text-xs" style={{ color: "var(--color-ink-700)" }}>
                削除しますか？（メンバーにも見えなくなります）
                <button disabled={del.isPending}
                  onClick={() => del.mutate(undefined, {
                    onSuccess: () => setConfirmDelete(false),
                    onError: (e) => { setConfirmDelete(false); setError(e instanceof ApiError ? e.message : "削除に失敗しました"); },
                  })}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
                  {del.isPending ? "削除中…" : "削除する"}
                </button>
                <button onClick={() => setConfirmDelete(false)} className="px-3 py-1.5 rounded-xl text-xs" style={{ background: "var(--color-paper-200)" }}>やめる</button>
              </span>
            ) : (
              <button onClick={() => { setError(null); setConfirmDelete(true); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs"
                style={{ color: "var(--color-ink-500)" }}>
                <Trash2 size={13} /> 削除
              </button>
            )}
          </div>
          <p className="text-[11px] mt-2" style={{ color: "var(--color-ink-400)" }}>最終更新: {new Date(sheet.updatedAt * 1000).toLocaleDateString("ja-JP")}</p>
          {error && <p className="text-xs mt-2" style={{ color: "var(--color-brand)" }}>{error}</p>}
        </div>
      )}

      {modal && (
        <ProfileSheetImportModal
          selfMode
          subject={subject}
          existing={sheet ? selfToProfileSheet(sheet) : null}
          startAtEdit={modal === "edit"}
          onClose={() => setModal(null)}
          onDone={() => setModal(null)}
        />
      )}
    </section>
  );
}

// =============================================================
// マイページ：自分の大カテゴリー（チャプターで分けている大きな分類）
//   ・割り当ては管理者が行う。本人は「変えたい」という希望を出せる
// =============================================================
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { MemberBigCategory } from "@shared/types";

type BigCategoryInfo = {
  categories: MemberBigCategory[];
  current: MemberBigCategory | null;
  request: { categoryId: string; categoryName: string; note: string } | null;
};

const KEY = ["big-categories", "me"] as const;

export function BigCategoryCard() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => api.get<{ data: BigCategoryInfo }>("/big-categories"), select: (r) => r.data });
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const refresh = () => { qc.invalidateQueries({ queryKey: KEY }); qc.invalidateQueries({ queryKey: ["members"] }); };
  const send = useMutation({
    mutationFn: () => api.put("/big-categories/request", { categoryId: pick, note }),
    onSuccess: () => { setEditing(false); setError(""); refresh(); },
    onError: (e) => setError((e as { message?: string }).message || "送れませんでした。もう一度お試しください"),
  });
  const withdraw = useMutation({
    mutationFn: () => api.delete("/big-categories/request"),
    onSuccess: refresh,
  });

  // 大カテゴリーがまだ1つも作られていないチャプターでは、何も出さない
  if (!data || data.categories.length === 0) return null;
  const { current, request, categories } = data;

  return (
    <div className="card-paper p-4">
      <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink-800)", fontFamily: "var(--font-klee)" }}>🗂️ 大カテゴリー</h2>
      <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
        チャプターで分けている、あなたの大きな分類です。なかま一覧は、この順番で見られます。
      </p>
      <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>
        {current ? <span className="inline-block text-xs px-2.5 py-1 rounded-full font-semibold" style={{ background: "rgba(181,56,75,0.12)", color: "var(--color-brand)" }}>🗂️ {current.name}</span>
          : <span style={{ color: "var(--color-ink-500)" }}>まだ設定されていません</span>}
      </p>

      {request && !editing && (
        <div className="mt-3 rounded-xl px-3 py-2 text-xs leading-relaxed" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
          「{request.categoryName}」への変更を希望しています。運営の確認をお待ちください。
          {request.note && <div className="mt-0.5" style={{ color: "var(--color-ink-500)" }}>ひとこと：{request.note}</div>}
          <button type="button" onClick={() => withdraw.mutate()} disabled={withdraw.isPending} className="underline mt-1 block" style={{ color: "var(--color-brand)" }}>希望を取り下げる</button>
        </div>
      )}

      {!editing ? (
        <button type="button" onClick={() => { setEditing(true); setPick(request?.categoryId ?? ""); setNote(request?.note ?? ""); setError(""); }}
          className="mt-3 px-3 py-1.5 rounded-full text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
          {current ? "変更を希望する" : "希望を伝える"}
        </button>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="希望する大カテゴリー"
            className="rounded-xl px-3 py-2 text-sm outline-none" style={{ background: "var(--color-paper-50)", border: "1.5px solid var(--color-paper-300)", color: "var(--color-ink-800)" }}>
            <option value="">大カテゴリーを選んでください</option>
            {categories.filter((c) => c.id !== current?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="ひとこと（任意）例：事業内容が変わったため"
            aria-label="ひとこと" className="rounded-xl px-3 py-2 text-sm outline-none"
            style={{ background: "var(--color-paper-50)", border: "1.5px solid var(--color-paper-300)", color: "var(--color-ink-800)" }} />
          {error && <p role="alert" className="text-xs" style={{ color: "var(--color-brand)" }}>{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => send.mutate()} disabled={!pick || send.isPending}
              className="px-4 py-1.5 rounded-full text-xs font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
              {send.isPending ? "送っています..." : "運営に伝える"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="px-4 py-1.5 rounded-full text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>やめる</button>
          </div>
        </div>
      )}
    </div>
  );
}

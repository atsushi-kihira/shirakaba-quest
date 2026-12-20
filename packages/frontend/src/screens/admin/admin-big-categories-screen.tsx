// =============================================================
// 管理画面 — 大カテゴリーの設定・メンバーへの割り当て
//   ・大カテゴリー（チャプターで分けているメンバーの大きな分類）の追加・名前の変更・削除・並べ替え
//   ・メンバーへの割り当て（1人ずつ、または選んだ人をまとめて）
//   ・ここで決めた並び順が、なかま一覧・メンバー管理の「大カテゴリーで分ける」の順番になる
// =============================================================
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { MemberBigCategory } from "@shared/types";

type CategoryRow = MemberBigCategory & { memberCount: number };
type AssignMember = {
  id: string; name: string; furigana: string; category: string; status: string;
  emoji: string; bgColor: string; bigCategory: MemberBigCategory | null;
  bigCategoryRequest?: { categoryId: string; categoryName: string; note: string } | null;
};

function errMessage(e: unknown, fallback: string): string {
  const m = (e as { message?: string } | null)?.message;
  return m && m.length < 120 ? m : fallback;
}

export function AdminBigCategoriesScreen() {
  const qc = useQueryClient();
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [error, setError] = useState("");
  const [onlyUnset, setOnlyUnset] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState("");

  const catsKey = ["admin", "big-categories"];
  const { data: catData, isLoading, isError } = useQuery({
    queryKey: catsKey,
    queryFn: () => api.get<{ data: CategoryRow[] }>("/admin/members/big-categories"),
  });
  const { data: memData } = useQuery({
    queryKey: ["admin", "members"],
    queryFn: () => api.get<{ data: AssignMember[] }>("/admin/members"),
  });
  const cats = catData?.data ?? [];
  const members = (memData?.data ?? [])
    .filter((m) => m.status === "active" || m.status === "on_leave")
    .sort((a, b) => (a.furigana || a.name).localeCompare(b.furigana || b.name, "ja"));
  const shown = onlyUnset ? members.filter((m) => !m.bigCategory) : members;
  const unsetCount = members.filter((m) => !m.bigCategory).length;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: catsKey });
    qc.invalidateQueries({ queryKey: ["admin", "members"] });
    qc.invalidateQueries({ queryKey: ["members"] });
  };

  const add = useMutation({
    mutationFn: (name: string) => api.post("/admin/members/big-categories", { name }),
    onSuccess: () => { setNewName(""); setError(""); refresh(); },
    onError: (e) => setError(errMessage(e, "追加できませんでした。もう一度お試しください")),
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.patch(`/admin/members/big-categories/${id}`, { name }),
    onSuccess: () => { setEditingId(null); setError(""); refresh(); },
    onError: (e) => setError(errMessage(e, "名前を変えられませんでした。もう一度お試しください")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/members/big-categories/${id}`),
    onSuccess: () => { setError(""); refresh(); },
    onError: (e) => setError(errMessage(e, "削除できませんでした。もう一度お試しください")),
  });
  // 並べ替え：画面は先に並べ替えて、うまくいかなかったときだけ元に戻す
  const reorder = useMutation({
    mutationFn: (order: string[]) => api.put("/admin/members/big-categories/reorder", { order }),
    onMutate: async (order) => {
      setError("");
      await qc.cancelQueries({ queryKey: catsKey });
      qc.setQueryData<{ data: CategoryRow[] }>(catsKey, (old) => {
        if (!old) return old;
        const byId = new Map(old.data.map((c) => [c.id, c]));
        return { data: order.map((id, i) => ({ ...byId.get(id)!, order: i })).filter((c) => c.id) };
      });
    },
    onError: (e) => setError(errMessage(e, "並べ替えを保存できませんでした。もう一度お試しください")),
    onSettled: refresh,
  });
  function move(from: number, to: number) {
    if (to < 0 || to >= cats.length) return;
    const next = [...cats];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    reorder.mutate(next.map((c) => c.id));
  }

  const assign = useMutation({
    mutationFn: (assignments: { memberId: string; bigCategoryId: string | null }[]) =>
      api.put("/admin/members/big-categories/assign", { assignments }),
    onSuccess: () => { setError(""); refresh(); },
    onError: (e) => setError(errMessage(e, "割り当てを保存できませんでした。もう一度お試しください")),
  });
  const dismiss = useMutation({
    mutationFn: (memberId: string) => api.put("/admin/members/big-categories/dismiss-request", { memberId }),
    onSuccess: refresh,
    onError: (e) => setError(errMessage(e, "見送りを保存できませんでした。もう一度お試しください")),
  });
  const requests = members.filter((m) => m.bigCategoryRequest);
  function applyBulk() {
    if (selected.size === 0 || !bulkTarget) return;
    const target = bulkTarget === "__none" ? null : bulkTarget;
    assign.mutate([...selected].map((memberId) => ({ memberId, bigCategoryId: target })), {
      onSuccess: () => { setSelected(new Set()); setBulkTarget(""); },
    });
  }
  function toggle(id: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  const card = { background: "var(--color-paper-50)", border: "1.5px solid var(--color-paper-300)" } as const;
  const input = { background: "var(--color-paper-50)", border: "1.5px solid var(--color-paper-300)", color: "var(--color-ink-800)" } as const;

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24 max-w-3xl">
      <Link to="/admin/members" className="inline-flex items-center gap-1 text-xs font-medium mb-3" style={{ color: "var(--color-brand)" }}>
        <ArrowLeft size={14} /> メンバー管理にもどる
      </Link>
      <h1 className="text-2xl font-semibold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
        🗂️ 大カテゴリーの設定
      </h1>
      <p className="text-xs mb-5 leading-relaxed" style={{ color: "var(--color-ink-500)" }}>
        チャプターで分けているメンバーの大きな分類（例：士業／不動産・建築／IT・Web・デザイン）を決めて、メンバーに割り当てます。
        ここで決めた順番が、なかま一覧とメンバー管理の「大カテゴリーで分ける」の並び順になります。
        いまの「職種」はそのまま残り、大カテゴリーは別の項目として表示されます。
      </p>

      {error && <p role="alert" className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{error}</p>}

      {/* 大カテゴリーの一覧 */}
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-800)" }}>① 大カテゴリーの一覧と並び順</h2>
      <div className="card-paper p-3 mb-6">
        {isLoading && <div className="flex justify-center py-6"><Loader2 size={20} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>}
        {isError && <p className="text-sm" style={{ color: "var(--color-brand)" }}>読み込めませんでした。時間をおいて、もう一度開いてください</p>}
        {!isLoading && !isError && cats.length === 0 && (
          <p className="text-sm py-3 text-center" style={{ color: "var(--color-ink-500)" }}>まだ大カテゴリーがありません。下の入力欄から追加してください。</p>
        )}
        <div className="flex flex-col gap-2">
          {cats.map((c, idx) => (
            <div key={c.id} className="flex items-center gap-2 rounded-xl px-3 py-2" style={card}>
              <div className="flex flex-col shrink-0">
                <button type="button" aria-label={`${c.name}を上へ`} title="上へ" disabled={idx === 0 || reorder.isPending} onClick={() => move(idx, idx - 1)}
                  className="disabled:opacity-30 p-0.5" style={{ color: "var(--color-ink-500)" }}><ChevronUp size={16} /></button>
                <button type="button" aria-label={`${c.name}を下へ`} title="下へ" disabled={idx === cats.length - 1 || reorder.isPending} onClick={() => move(idx, idx + 1)}
                  className="disabled:opacity-30 p-0.5" style={{ color: "var(--color-ink-500)" }}><ChevronDown size={16} /></button>
              </div>
              <span className="text-xs font-semibold w-6 text-center shrink-0" style={{ color: "var(--color-ink-400)" }}>{idx + 1}</span>
              {editingId === c.id ? (
                <form className="flex-1 min-w-0 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (editName.trim()) rename.mutate({ id: c.id, name: editName }); }}>
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={30} autoFocus aria-label="大カテゴリーの名前"
                    className="flex-1 min-w-0 rounded-xl px-3 py-1.5 text-sm outline-none" style={input} />
                  <button type="submit" disabled={rename.isPending || !editName.trim()} className="px-3 py-1.5 rounded-full text-xs font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>保存</button>
                  <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1.5 rounded-full text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>やめる</button>
                </form>
              ) : (
                <>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium break-words" style={{ color: "var(--color-ink-800)" }}>{c.name}</span>
                    <span className="text-xs ml-2" style={{ color: "var(--color-ink-400)" }}>{c.memberCount}名</span>
                  </div>
                  <button type="button" aria-label={`${c.name}の名前を変える`} title="名前を変える" onClick={() => { setEditingId(c.id); setEditName(c.name); }}
                    className="p-1.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}><Pencil size={14} /></button>
                  <button type="button" aria-label={`${c.name}を削除`} title={c.memberCount > 0 ? "使っているメンバーがいるため、削除できません" : "削除"} disabled={c.memberCount > 0 || remove.isPending}
                    onClick={() => { if (confirm(`大カテゴリー「${c.name}」を削除します。よろしいですか？`)) remove.mutate(c.id); }}
                    className="p-1.5 rounded-full disabled:opacity-30" style={{ background: "var(--color-paper-200)", color: "var(--color-brand)" }}><Trash2 size={14} /></button>
                </>
              )}
            </div>
          ))}
        </div>
        <form className="flex items-center gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) add.mutate(newName); }}>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={30} placeholder="新しい大カテゴリーの名前（例：士業）" aria-label="新しい大カテゴリーの名前"
            className="flex-1 min-w-0 rounded-xl px-3 py-2 text-sm outline-none" style={input} />
          <button type="submit" disabled={add.isPending || !newName.trim()} className="flex items-center gap-1 px-4 py-2 rounded-2xl text-sm font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
            <Plus size={15} /> 追加
          </button>
        </form>
      </div>

      {/* メンバーからの変更希望 */}
      {requests.length > 0 && (
        <div className="card-paper p-3 mb-6" style={{ border: "1.5px solid rgba(212,160,59,0.45)" }}>
          <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-800)" }}>✋ 大カテゴリーの変更希望（{requests.length}名）</h2>
          <div className="flex flex-col gap-2">
            {requests.map((m) => (
              <div key={m.id} className="flex items-center gap-2 flex-wrap rounded-xl px-3 py-2" style={card}>
                <div className="flex-1 min-w-0 text-sm" style={{ color: "var(--color-ink-800)" }}>
                  <b>{m.name}</b> さん：{m.bigCategory?.name ?? "未設定"} → <b>{m.bigCategoryRequest!.categoryName}</b>
                  {m.bigCategoryRequest!.note && <div className="text-xs" style={{ color: "var(--color-ink-500)" }}>ひとこと：{m.bigCategoryRequest!.note}</div>}
                </div>
                <button type="button" disabled={assign.isPending} onClick={() => assign.mutate([{ memberId: m.id, bigCategoryId: m.bigCategoryRequest!.categoryId }])}
                  className="px-3 py-1.5 rounded-full text-xs font-medium text-white disabled:opacity-50" style={{ background: "var(--color-success)" }}>希望どおりにする</button>
                <button type="button" disabled={dismiss.isPending} onClick={() => dismiss.mutate(m.id)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium disabled:opacity-50" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>見送る</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* メンバーへの割り当て */}
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-800)" }}>② メンバーへの割り当て</h2>
      <div className="flex items-center gap-3 flex-wrap mb-3">
        <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
          <input type="checkbox" checked={onlyUnset} onChange={(e) => setOnlyUnset(e.target.checked)} />
          未設定の人だけ表示（{unsetCount}名）
        </label>
        <span className="text-xs" style={{ color: "var(--color-ink-400)" }}>表示中 {shown.length}名</span>
      </div>

      {selected.size > 0 && (
        <div className="card-paper p-3 mb-3 flex items-center gap-2 flex-wrap" style={{ border: "1.5px solid rgba(212,160,59,0.45)" }}>
          <span className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>選んだ {selected.size}名を</span>
          <select value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} aria-label="まとめて割り当てる大カテゴリー"
            className="rounded-xl px-3 py-1.5 text-sm outline-none" style={input}>
            <option value="">大カテゴリーを選ぶ…</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="__none">（未設定にもどす）</option>
          </select>
          <button type="button" onClick={applyBulk} disabled={!bulkTarget || assign.isPending}
            className="px-3 py-1.5 rounded-full text-xs font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
            {assign.isPending ? "保存中..." : "まとめて割り当てる"}
          </button>
          <button type="button" onClick={() => setSelected(new Set())} className="px-3 py-1.5 rounded-full text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>選択を外す</button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        {shown.length === 0 && (
          <p className="text-sm py-6 text-center" style={{ color: "var(--color-ink-500)" }}>
            {onlyUnset ? "未設定の人はいません 🎉" : "メンバーがいません"}
          </p>
        )}
        {shown.map((m) => (
          <div key={m.id} className="card-paper px-3 py-2 flex items-center gap-2">
            <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} aria-label={`${m.name}さんを選ぶ`} className="shrink-0" />
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-base shrink-0 ${m.bgColor}`}>{m.emoji}</div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{m.name}</div>
              <div className="text-xs truncate" style={{ color: "var(--color-ink-400)" }}>職種：{m.category || "未登録"}</div>
            </div>
            <select value={m.bigCategory?.id ?? ""} disabled={assign.isPending} aria-label={`${m.name}さんの大カテゴリー`}
              onChange={(e) => assign.mutate([{ memberId: m.id, bigCategoryId: e.target.value || null }])}
              className="rounded-xl px-2 py-1.5 text-sm outline-none max-w-[48%]" style={input}>
              <option value="">未設定</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}

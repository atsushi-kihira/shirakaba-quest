// =============================================================
// 管理画面 — 人脈検索の専門分野のカテゴリー分けを直す
//   ・外部人脈に入っている専門分野は、キーワードで自動的にカテゴリーに分けている
//   ・「その他」に入ったものや、違うカテゴリーに入ったものを、ここで手動で直す
//   ・直した分類は、メンバーの人脈検索の「専門分野で絞り込む」に、すぐ反映される
// =============================================================
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { normalizeSpecialtyText } from "@shared/specialty-categories";

type CategoryChoice = { key: string; label: string };
type SpecialtyRow = { name: string; count: number; autoKey: string; manualKey: string | null; key: string };
type Data = { categories: CategoryChoice[]; specialties: SpecialtyRow[] };

const PAGE = 60;
const OTHER_KEY = "other";

function errMessage(e: unknown, fallback: string): string {
  const m = (e as { message?: string } | null)?.message;
  return m && m.length < 120 ? m : fallback;
}

export function AdminSpecialtyCategoriesScreen() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<string>("other"); // "all" | "manual" | カテゴリーkey
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState("");

  const dataKey = ["admin", "specialty-categories"];
  const { data, isLoading, isError } = useQuery({
    queryKey: dataKey,
    queryFn: () => api.get<{ data: Data }>("/admin/members/specialty-categories"),
  });
  const categories = data?.data.categories ?? [];
  const rows = useMemo(() => data?.data.specialties ?? [], [data]);
  const labelOf = (key: string) => categories.find((c) => c.key === key)?.label ?? key;

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.key, (m.get(r.key) ?? 0) + 1);
    return m;
  }, [rows]);
  const manualCount = rows.filter((r) => r.manualKey).length;

  const shown = useMemo(() => {
    const q = normalizeSpecialtyText(query);
    return rows.filter((r) => {
      if (filter === "manual" ? !r.manualKey : filter !== "all" && r.key !== filter) return false;
      return !q || normalizeSpecialtyText(r.name).includes(q);
    });
  }, [rows, filter, query]);

  const save = useMutation({
    mutationFn: (v: { specialties: string[]; categoryKey: string | null }) => api.put("/admin/members/specialty-categories", v),
    onSuccess: () => {
      setError("");
      qc.invalidateQueries({ queryKey: dataKey });
      qc.invalidateQueries({ queryKey: ["enishi", "contacts", "specialties"] });
    },
    onError: (e) => setError(errMessage(e, "保存できませんでした。もう一度お試しください")),
  });

  function toggle(name: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n; });
  }
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.name));
  function toggleAllShown() {
    setSelected((s) => {
      const n = new Set(s);
      if (allShownSelected) shown.forEach((r) => n.delete(r.name)); else shown.forEach((r) => n.add(r.name));
      return n;
    });
  }
  function applyBulk(categoryKey: string | null) {
    if (selected.size === 0) return;
    save.mutate({ specialties: [...selected], categoryKey }, { onSuccess: () => { setSelected(new Set()); setBulkTarget(""); } });
  }

  const input = { background: "var(--color-paper-50)", border: "1.5px solid var(--color-paper-300)", color: "var(--color-ink-800)" } as const;
  const chip = (active: boolean) => ({
    background: active ? "var(--color-brand)" : "var(--color-paper-50)",
    border: `1.5px solid ${active ? "var(--color-brand)" : "var(--color-paper-300)"}`,
    color: active ? "white" : "var(--color-ink-700)",
  }) as const;

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24 max-w-4xl">
      <Link to="/admin/members" className="inline-flex items-center gap-1 text-xs font-medium mb-3" style={{ color: "var(--color-brand)" }}>
        <ArrowLeft size={14} /> メンバー管理にもどる
      </Link>
      <h1 className="text-2xl font-semibold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
        🏷️ 専門分野のカテゴリー分け
      </h1>
      <p className="text-xs mb-5 leading-relaxed" style={{ color: "var(--color-ink-500)" }}>
        メンバーの人脈検索の「専門分野で絞り込む」は、外部人脈に入っている専門分野を、カテゴリーごとにまとめて表示しています。
        分け方は、専門分野の言葉に含まれるキーワードで自動的に決めているため、「その他」に入ってしまうものや、違うカテゴリーに入るものがあります。
        ここで、正しいカテゴリーに直してください。直した内容は、すぐに人脈検索へ反映されます。
        （非公開の人脈の専門分野は、ここには出ません）
      </p>

      {error && <p role="alert" className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{error}</p>}
      {isLoading && <div className="flex justify-center py-10"><Loader2 size={20} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>}
      {isError && <p className="text-sm" style={{ color: "var(--color-brand)" }}>読み込めませんでした。時間をおいて、もう一度開いてください</p>}

      {data && (
        <>
          {/* 表示するものの絞り込み */}
          <div className="flex flex-wrap gap-2 mb-3">
            <button type="button" onClick={() => { setFilter("other"); setLimit(PAGE); }} aria-pressed={filter === "other"}
              className="px-3 py-1.5 rounded-full text-xs font-medium" style={chip(filter === "other")}>
              ✋ その他（まだ分けられていないもの） {counts.get(OTHER_KEY) ?? 0}
            </button>
            <button type="button" onClick={() => { setFilter("manual"); setLimit(PAGE); }} aria-pressed={filter === "manual"}
              className="px-3 py-1.5 rounded-full text-xs font-medium" style={chip(filter === "manual")}>
              ✏️ 手動で直したもの {manualCount}
            </button>
            <button type="button" onClick={() => { setFilter("all"); setLimit(PAGE); }} aria-pressed={filter === "all"}
              className="px-3 py-1.5 rounded-full text-xs font-medium" style={chip(filter === "all")}>
              すべて {rows.length}
            </button>
            {categories.filter((c) => c.key !== OTHER_KEY).map((c) => (
              <button key={c.key} type="button" onClick={() => { setFilter(c.key); setLimit(PAGE); }} aria-pressed={filter === c.key}
                className="px-3 py-1.5 rounded-full text-xs font-medium" style={chip(filter === c.key)}>
                {c.label} {counts.get(c.key) ?? 0}
              </button>
            ))}
          </div>

          <div className="relative mb-3">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-ink-400)" }} />
            <input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} aria-label="専門分野をさがす"
              placeholder="専門分野の言葉でさがす" className="w-full rounded-xl pl-8 pr-8 py-2 text-sm outline-none" style={input} />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="言葉を消す" className="absolute right-2 top-1/2 -translate-y-1/2 p-1" style={{ color: "var(--color-ink-400)" }}>
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap mb-3">
            <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
              <input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} disabled={shown.length === 0} />
              表示中をすべて選ぶ
            </label>
            <span className="text-xs" style={{ color: "var(--color-ink-400)" }}>表示中 {shown.length}件</span>
          </div>

          {/* まとめて移す */}
          {selected.size > 0 && (
            <div className="card-paper p-3 mb-3 flex items-center gap-2 flex-wrap sticky top-2 z-10" style={{ border: "1.5px solid rgba(212,160,59,0.45)" }}>
              <span className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>選んだ {selected.size}件を</span>
              <select value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)} aria-label="まとめて移すカテゴリー"
                className="rounded-xl px-3 py-1.5 text-sm outline-none max-w-full" style={input}>
                <option value="">カテゴリーを選ぶ…</option>
                {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <button type="button" onClick={() => applyBulk(bulkTarget)} disabled={!bulkTarget || save.isPending}
                className="px-3 py-1.5 rounded-full text-xs font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
                {save.isPending ? "保存中..." : "まとめて移す"}
              </button>
              <button type="button" onClick={() => applyBulk(null)} disabled={save.isPending}
                className="px-3 py-1.5 rounded-full text-xs font-medium disabled:opacity-50" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                自動の分類にもどす
              </button>
              <button type="button" onClick={() => setSelected(new Set())} className="px-3 py-1.5 rounded-full text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>選択を外す</button>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            {shown.length === 0 && (
              <p className="text-sm py-6 text-center" style={{ color: "var(--color-ink-500)" }}>
                {filter === "other" && !query ? "「その他」に入っている専門分野はありません 🎉" : "あてはまる専門分野がありません"}
              </p>
            )}
            {shown.slice(0, limit).map((r) => (
              <div key={r.name} className="card-paper px-3 py-2 flex items-center gap-2 flex-wrap">
                <input type="checkbox" checked={selected.has(r.name)} onChange={() => toggle(r.name)} aria-label={`${r.name}を選ぶ`} className="shrink-0" />
                <div className="flex-1 min-w-[10rem]">
                  <div className="text-sm font-medium break-words" style={{ color: "var(--color-ink-800)" }}>
                    {r.name}
                    <span className="text-xs font-normal ml-2" style={{ color: "var(--color-ink-400)" }}>{r.count}件の人脈</span>
                  </div>
                  {r.manualKey && (
                    <div className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                      ✏️ 手動で直しました（自動の分類：{labelOf(r.autoKey)}）
                      <button type="button" disabled={save.isPending} onClick={() => save.mutate({ specialties: [r.name], categoryKey: null })}
                        className="ml-2 underline disabled:opacity-50" style={{ color: "var(--color-brand)" }}>自動にもどす</button>
                    </div>
                  )}
                </div>
                <select value={r.key} disabled={save.isPending} aria-label={`${r.name}のカテゴリー`}
                  onChange={(e) => save.mutate({ specialties: [r.name], categoryKey: e.target.value })}
                  className="rounded-xl px-2 py-1.5 text-sm outline-none max-w-full" style={input}>
                  {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </div>
            ))}
          </div>
          {shown.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="mt-3 text-xs underline" style={{ color: "var(--color-ink-500)" }}>
              もっと見る（あと{shown.length - limit}件）
            </button>
          )}
        </>
      )}
    </div>
  );
}

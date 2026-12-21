// =============================================================
// 専門分野の選び方（人脈検索の「① 専門分野で絞り込む」）
//   ・上に、キーワードの入力ボックス（似た専門分野もいっしょに出す）
//   ・下に、カテゴリーごとにたたまれた専門分野の一覧（カテゴリーまるごと選ぶこともできる）
// 選んだ専門分野は、これまでと同じ「専門分野の文字列の集まり」で受け渡す
// =============================================================
import { useMemo, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { groupSpecialties, searchSpecialties } from "@shared/specialty-categories";
import type { SpecialtyOverrides } from "@shared/specialty-categories";

type Props = {
  options: string[];
  /** 管理者が手動で決めた分類（なければ自動の分類） */
  overrides?: SpecialtyOverrides;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
};

const NEAR_PAGE = 24;

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className="text-xs font-medium px-3 py-1.5 rounded-full"
      style={{
        background: active ? "var(--color-paper-200)" : "white",
        border: `1px solid ${active ? "var(--color-accent)" : "var(--color-paper-300)"}`,
        color: active ? "var(--color-accent)" : "var(--color-ink-600)",
      }}>{active ? "✓ " : ""}{label}</button>
  );
}

export function SpecialtyPicker({ options, overrides, selected, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [nearLimit, setNearLimit] = useState(NEAR_PAGE);

  const groups = useMemo(() => groupSpecialties(options, overrides), [options, overrides]);
  const result = useMemo(() => searchSpecialties(query, options, overrides), [query, options, overrides]);
  const searching = query.trim().length > 0;

  const toggleOne = (s: string) => {
    const next = new Set(selected);
    if (next.has(s)) next.delete(s); else next.add(s);
    onChange(next);
  };
  const addAll = (list: string[]) => { const next = new Set(selected); list.forEach((s) => next.add(s)); onChange(next); };
  const removeAll = (list: string[]) => { const next = new Set(selected); list.forEach((s) => next.delete(s)); onChange(next); };
  const toggleOpen = (key: string) => {
    setOpen((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  };

  const noneSelected = selected.size === 0;
  const smallBtn = "text-xs font-medium px-2.5 py-1 rounded-full shrink-0";
  const smallBtnStyle = { background: "white", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-600)" };

  return (
    <div className="mb-2">
      {/* キーワードでさがす */}
      <div className="relative mb-2">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-ink-400)" }} />
        <input value={query} onChange={(e) => { setQuery(e.target.value); setNearLimit(NEAR_PAGE); }}
          placeholder="キーワードで専門分野をさがす（例：税理士、不動産、Web）"
          aria-label="専門分野をキーワードでさがす"
          className="w-full rounded-xl pl-8 pr-8 py-2 text-sm" style={{ border: "1px solid var(--color-paper-300)" }} />
        {searching && (
          <button type="button" onClick={() => setQuery("")} aria-label="キーワードを消す"
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full" style={{ color: "var(--color-ink-400)" }}>
            <X size={14} />
          </button>
        )}
      </div>

      {/* 選択の状況 */}
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <button type="button" onClick={() => onChange(new Set())}
          className="text-xs font-medium px-3 py-1.5 rounded-full"
          style={{
            background: noneSelected ? "var(--color-accent)" : "white",
            border: `1px solid ${noneSelected ? "var(--color-accent)" : "var(--color-paper-300)"}`,
            color: noneSelected ? "white" : "var(--color-ink-600)",
          }}>すべて</button>
        {!noneSelected && (
          <span className="text-xs" style={{ color: "var(--color-ink-600)" }}>
            {selected.size}件の専門分野を選択中
            <button type="button" onClick={() => onChange(new Set())} className="ml-2 underline" style={{ color: "var(--color-ink-500)" }}>選択をすべてはずす</button>
          </span>
        )}
      </div>

      {searching ? (
        <div className="rounded-2xl p-3" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
          {result.exact.length === 0 && result.near.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              「{query.trim()}」に合う専門分野は見つかりませんでした。別の言葉（短めのキーワードなど）をお試しください。
            </p>
          ) : (
            <>
              {result.exact.length > 0 && (
                <div className="mb-3">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>キーワードを含む専門分野（{result.exact.length}件）</p>
                    <button type="button" onClick={() => addAll(result.exact)} className={smallBtn} style={smallBtnStyle}>これらをすべて選ぶ</button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.exact.map((s) => <Chip key={s} label={s} active={selected.has(s)} onClick={() => toggleOne(s)} />)}
                  </div>
                </div>
              )}
              {result.near.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-xs font-semibold" style={{ color: "var(--color-ink-700)" }}>近い分野（{result.near.length}件）</p>
                    <button type="button" onClick={() => addAll(result.near)} className={smallBtn} style={smallBtnStyle}>これらもすべて選ぶ</button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.near.slice(0, nearLimit).map((s) => <Chip key={s} label={s} active={selected.has(s)} onClick={() => toggleOne(s)} />)}
                  </div>
                  {result.near.length > nearLimit && (
                    <button type="button" onClick={() => setNearLimit((n) => n + NEAR_PAGE)}
                      className="text-xs mt-2 underline" style={{ color: "var(--color-ink-500)" }}>
                      近い分野をもっと見る（あと{result.near.length - nearLimit}件）
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {groups.map((g) => {
            const isOpen = open.has(g.key);
            const selectedCount = g.specialties.filter((s) => selected.has(s)).length;
            const allOn = selectedCount === g.specialties.length;
            const bodyId = `specialty-group-${g.key}`;
            return (
              <div key={g.key} className="rounded-2xl" style={{ border: "1px solid var(--color-paper-300)", background: "white" }}>
                <div className="flex items-center gap-2 px-3 py-2">
                  <button type="button" onClick={() => toggleOpen(g.key)} aria-expanded={isOpen} aria-controls={bodyId}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left">
                    <ChevronDown size={16} className="shrink-0 transition-transform" style={{ color: "var(--color-ink-400)", transform: isOpen ? "rotate(180deg)" : "none" }} />
                    <span className="text-sm font-semibold truncate" style={{ color: "var(--color-ink-800)" }}>{g.label}</span>
                    <span className="text-xs shrink-0" style={{ color: "var(--color-ink-400)" }}>{g.specialties.length}件</span>
                    {selectedCount > 0 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ background: "var(--color-accent)", color: "white" }}>
                        {selectedCount}件選択中
                      </span>
                    )}
                  </button>
                  <button type="button" onClick={() => (allOn ? removeAll(g.specialties) : addAll(g.specialties))}
                    className={smallBtn} style={smallBtnStyle}>
                    {allOn ? "まとめてはずす" : "まるごと選ぶ"}
                  </button>
                </div>
                <div id={bodyId} hidden={!isOpen} className="px-3 pb-3">
                  <div className="flex flex-wrap gap-2">
                    {g.specialties.map((s) => <Chip key={s} label={s} active={selected.has(s)} onClick={() => toggleOne(s)} />)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

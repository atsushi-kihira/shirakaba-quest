// =============================================================
// 外部の方との「関係性」を選ぶ部品（BNIメンバーからの紹介・LinkedInのつながり 等）。複数選べる。
// ・RelationshipPicker … 申し込み・人脈登録のフォームで使う選択欄
// ・RelationshipEditor … 予定のカードなどで、関係性を表示して、その場で直せるようにしたもの
// 選んだ関係性は、1to1のあとの外部人脈の「関係性」に引き継ぐ。
// =============================================================
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus } from "lucide-react";
import { RELATIONSHIP_PRESETS, RELATIONSHIP_MAX_LENGTH } from "@shared/relationships";
import { api, ApiError } from "@/lib/api";
import { useOwnContacts } from "@/components/external-contact-select";

/** 候補に足す、自分の人脈ですでに使っている関係性の数の上限 */
const MAX_OWN_SUGGESTIONS = 8;

export function RelationshipPicker({ value, onChange, required, label = "関係性（どんなつながりの方ですか？）", note }: {
  value: string[];
  onChange: (next: string[]) => void;
  required?: boolean;
  label?: string;
  note?: string;
}) {
  const contacts = useOwnContacts();
  const [draft, setDraft] = useState("");

  // 候補: 定番 ＋ 自分の人脈でよく使っている関係性。選んでいるのに候補にないものは、後ろに出す
  const counts = new Map<string, number>();
  for (const ct of contacts) for (const r of ct.relationships ?? []) counts.set(r, (counts.get(r) ?? 0) + 1);
  const own = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r);
  const presets: readonly string[] = RELATIONSHIP_PRESETS;
  const suggested = [...presets, ...own.filter((r) => !presets.includes(r)).slice(0, MAX_OWN_SUGGESTIONS)];
  const options = [...suggested, ...value.filter((r) => !suggested.includes(r))];

  function toggle(r: string) {
    onChange(value.includes(r) ? value.filter((v) => v !== r) : [...value, r]);
  }
  function addDraft() {
    const v = draft.trim();
    if (!v) return;
    if (!value.includes(v)) onChange([...value, v]);
    setDraft("");
  }

  return (
    <div>
      <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>
        {label}{required && <span className="ml-2" style={{ color: "var(--color-brand)" }}>※必須</span>}
      </p>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {options.map((r) => {
          const on = value.includes(r);
          return (
            <button key={r} type="button" onClick={() => toggle(r)} aria-pressed={on}
              className="px-2.5 py-1.5 rounded-full text-xs font-medium border transition"
              style={{
                background: on ? "var(--color-brand)" : "var(--color-paper-50)",
                borderColor: on ? "var(--color-brand)" : "var(--color-paper-300)",
                color: on ? "white" : "var(--color-ink-600)",
              }}>
              {r}
            </button>
          );
        })}
      </div>
      <div className="flex gap-1.5">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={addDraft}
          maxLength={RELATIONSHIP_MAX_LENGTH}
          onKeyDown={(e) => {
            // 日本語の変換を確定するEnterでは、追加しない
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addDraft(); }
          }}
          placeholder="ほかの関係性を入力（例: 倫理法人会）"
          className="flex-1 min-w-0 px-3 py-2 rounded-xl text-sm outline-none border"
          style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
        <button type="button" onClick={addDraft} aria-label="関係性を追加"
          className="px-3 py-2 rounded-xl text-xs font-medium shrink-0"
          style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          追加
        </button>
      </div>
      {note && <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "var(--color-ink-400)" }}>{note}</p>}
    </div>
  );
}

/** 関係性の表示と、その場での入力・修正。endpoint は、招待か予約の関係性を保存するAPI。見出しが別にある場所では hideLabel */
export function RelationshipEditor({ value, contactValue, endpoint, hideLabel }: {
  value: string[] | undefined;
  /** 結びついている外部人脈に登録してある関係性（いっしょに表示する。直すのは人脈の画面） */
  contactValue?: string[];
  endpoint: string;
  hideLabel?: boolean;
}) {
  const qc = useQueryClient();
  const list = value ?? [];
  const fromContact = contactValue ?? [];
  const shown = [...new Set([...list, ...fromContact])];
  const [draft, setDraft] = useState<string[] | null>(null);

  const save = useMutation({
    mutationFn: (relationships: string[]) => api.patch(endpoint, { relationships }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["oneonone", "guest-invites"] }),
        qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] }),
      ]);
      setDraft(null);
    },
  });

  if (draft === null) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
        {!hideLabel && shown.length > 0 && <span className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>関係性</span>}
        {shown.map((r) => (
          <span key={r} className="px-2 py-0.5 rounded-full text-[11px] font-medium"
            style={{ background: "var(--color-paper-50)", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-700)" }}>
            {r}
          </span>
        ))}
        <button type="button" onClick={() => { save.reset(); setDraft(list); }}
          className="text-[11px] font-medium flex items-center gap-0.5 px-1 py-0.5"
          style={{ color: shown.length > 0 ? "var(--color-ink-400)" : "var(--color-brand)" }}>
          {shown.length > 0 ? <><Pencil size={10} />直す</> : <><Plus size={11} />関係性を追加</>}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-xl p-2.5 space-y-2 border" style={{ background: "var(--color-paper-100)", borderColor: "var(--color-paper-300)" }}>
      <RelationshipPicker value={draft} onChange={setDraft} label="関係性"
        note={fromContact.length > 0 ? `外部人脈に登録してある「${fromContact.join("・")}」は、いつも表示されます（直すときは、名前を押して人脈の画面で）。` : undefined} />
      {save.isError && (
        <p className="text-xs" style={{ color: "var(--color-brand)" }}>
          {save.error instanceof ApiError ? save.error.message : "保存できませんでした。もう一度お試しください。"}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => setDraft(null)} className="flex-1 py-2 rounded-xl text-xs font-medium"
          style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          やめる
        </button>
        <button type="button" onClick={() => save.mutate(draft)} disabled={save.isPending}
          className="flex-1 py-2 rounded-xl text-xs font-medium text-white flex items-center justify-center gap-1 disabled:opacity-50"
          style={{ background: "var(--color-brand)" }}>
          {save.isPending && <Loader2 size={12} className="animate-spin" />}
          保存する
        </button>
      </div>
    </div>
  );
}

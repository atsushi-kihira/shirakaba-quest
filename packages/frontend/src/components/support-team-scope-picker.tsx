// =============================================================
// ミーティング・定例会の対象者「サポートチーム」— チームを複数選べる（選んだ時点のメンバーが招待されます）
// 各チームの「メンバーを見る」で、だれが入っているかをポップアップで確認できる
// =============================================================
import { useMemo, useState } from "react";
import { Loader2, Users } from "lucide-react";
import type { MeetingSupportTeam } from "@/hooks/use-meeting-support-teams";
import { DialogCloseButton } from "@/components/dialog-close-button";

export function SupportTeamScopePicker({ teams, loading, value, onChange }: {
  teams: MeetingSupportTeam[];
  loading: boolean;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [viewing, setViewing] = useState<MeetingSupportTeam | null>(null);

  // 選んだチームのメンバーを、重なる人を1人にまとめた人数
  const invitedCount = useMemo(() => {
    const ids = new Set<string>();
    for (const t of teams) if (value.includes(t.id)) for (const m of t.members) ids.add(m.id);
    return ids.size;
  }, [teams, value]);

  if (loading) {
    return <div className="mt-3 flex justify-center py-3"><Loader2 size={18} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>;
  }
  if (teams.length === 0) {
    return <p className="mt-3 text-xs text-center py-3" style={{ color: "var(--color-ink-400)" }}>選べるサポートチームがありません</p>;
  }

  function toggle(id: string) {
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  }

  return (
    <div className="mt-3 space-y-1.5">
      <p className="text-xs px-1" style={{ color: "var(--color-ink-500)" }}>
        チームは、いくつでも選べます。「メンバーを見る」で、だれが入っているか確認できます。
      </p>
      {teams.map((t) => {
        const checked = value.includes(t.id);
        return (
          <div key={t.id} className="flex items-center gap-2 pl-3 pr-2 py-2 rounded-2xl transition"
            style={{ background: checked ? "rgba(181,56,75,0.08)" : "var(--color-paper-200)", border: checked ? "1.5px solid rgba(181,56,75,0.3)" : "1.5px solid transparent" }}>
            <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer py-0.5">
              <input type="checkbox" checked={checked} onChange={() => toggle(t.id)} className="sr-only" />
              <span className="w-5 h-5 shrink-0 rounded-md flex items-center justify-center text-xs font-bold"
                style={{ background: checked ? "var(--color-brand)" : "var(--color-paper-50)", border: checked ? "1.5px solid var(--color-brand)" : "1.5px solid var(--color-ink-300)", color: "#fff" }}>
                {checked ? "✓" : ""}
              </span>
              <span className="text-base">🛟</span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{t.name}</span>
                <span className="block text-xs" style={{ color: "var(--color-ink-400)" }}>{t.memberCount}名</span>
              </span>
            </label>
            <button type="button" onClick={() => setViewing(t)}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium transition hover:opacity-80"
              style={{ background: "var(--color-paper-50)", color: "var(--color-ink-600)", border: "1px solid var(--color-ink-200)" }}>
              <Users size={12} />メンバーを見る
            </button>
          </div>
        );
      })}
      <p className="text-xs px-1" style={{ color: value.length > 0 ? "var(--color-ink-700)" : "var(--color-ink-500)" }}>
        {value.length > 0
          ? `${value.length}チームを選択中（重なる人は1人にまとめて、合計${invitedCount}名が対象です）。`
          : "チームを選んでください。"}
        選んだ時点のメンバーが招待されます（あとからチームに加わった人は、自動では招待されません）。
      </p>

      {viewing && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={() => setViewing(null)}>
          <div className="card-paper p-5 w-full max-w-sm rounded-3xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>🛟 {viewing.name}</h2>
              <DialogCloseButton onClick={() => setViewing(null)} />
            </div>
            <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>メンバー {viewing.members.length}名</p>
            <ul className="space-y-1.5">
              {viewing.members.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-3 py-2 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0 ${m.bgColor}`}>{m.emoji}</span>
                  <span className="text-sm font-medium min-w-0 truncate" style={{ color: "var(--color-ink-800)" }}>{m.name}</span>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setViewing(null)}
              className="mt-4 w-full py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>閉じる</button>
          </div>
        </div>
      )}
    </div>
  );
}

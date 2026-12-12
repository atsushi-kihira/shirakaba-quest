// =============================================================
// ミーティング・定例会の対象者「サポートチーム」— チームを1つ選ぶ（選んだ時点のメンバーが招待されます）
// =============================================================
import { Loader2 } from "lucide-react";
import type { MeetingSupportTeam } from "@/hooks/use-meeting-support-teams";

export function SupportTeamScopePicker({ teams, loading, value, onChange }: {
  teams: MeetingSupportTeam[];
  loading: boolean;
  value: string;
  onChange: (id: string) => void;
}) {
  if (loading) {
    return <div className="mt-3 flex justify-center py-3"><Loader2 size={18} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>;
  }
  if (teams.length === 0) {
    return <p className="mt-3 text-xs text-center py-3" style={{ color: "var(--color-ink-400)" }}>選べるサポートチームがありません</p>;
  }
  return (
    <div className="mt-3 space-y-1.5">
      {teams.map((t) => (
        <label key={t.id} className="flex items-center gap-3 px-3 py-2.5 rounded-2xl cursor-pointer transition"
          style={{ background: value === t.id ? "rgba(181,56,75,0.08)" : "var(--color-paper-200)", border: value === t.id ? "1.5px solid rgba(181,56,75,0.3)" : "1.5px solid transparent" }}>
          <input type="radio" name="supportTeamId" checked={value === t.id} onChange={() => onChange(t.id)} className="sr-only" />
          <span className="text-base">🛟</span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{t.name}</p>
            <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>{t.memberCount}名</p>
          </div>
          {value === t.id && <span className="text-xs font-bold" style={{ color: "var(--color-brand)" }}>✓</span>}
        </label>
      ))}
      <p className="text-xs px-1" style={{ color: "var(--color-ink-500)" }}>
        選んだ時点のサポートチームのメンバーが招待されます（あとからチームに加わった人は、自動では招待されません）。
      </p>
    </div>
  );
}

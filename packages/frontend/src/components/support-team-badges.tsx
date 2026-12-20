// =============================================================
// 所属しているサポートチーム（運営を支える役割）のバッジ
//   リーダーを務めている役割は、「リーダー」の印をつけて、目立つ色にする
// =============================================================
import type { MemberSupportTeam } from "@shared/types";

export function SupportTeamBadges({ teams, className = "" }: { teams: MemberSupportTeam[] | undefined; className?: string }) {
  if (!teams || teams.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {teams.map((t) => (
        <span key={t.id} className="inline-block text-xs px-2 py-0.5 rounded-2xl font-medium leading-snug"
          style={t.isLeader
            ? { background: "rgba(212,160,59,0.22)", color: "var(--color-ink-800)", boxShadow: "inset 0 0 0 1px rgba(212,160,59,0.6)" }
            : { background: "rgba(99,102,241,0.12)", color: "var(--color-ink-700)" }}>
          <span aria-hidden>{t.isLeader ? "👑" : "🛡️"}</span> {t.name}
          {t.isLeader && <span className="font-semibold"> リーダー</span>}
        </span>
      ))}
    </div>
  );
}

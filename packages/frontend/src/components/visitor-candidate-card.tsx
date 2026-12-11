// =============================================================
// 「ビジター招待候補」の1枚のカード（ホームと「ビジター招待候補」ページの両方で使う）
// =============================================================
import { Link } from "react-router-dom";
import { Pencil } from "lucide-react";
import { fmtYmd } from "@/hooks/use-visitor-candidates";
import { VisitorStatusBadge } from "@/components/visitor-status-badge";
import { visitorStatusTint } from "@/lib/visitor-status-style";
import { VISITOR_STATUSES, VISITOR_STATUS_LABEL, type VisitorCandidate, type VisitorCandidateStatus } from "@shared/visitor-candidates";

export function VisitorCandidateCard({ candidate: v, today, pending, onStatusChange, onEdit }: {
  candidate: VisitorCandidate;
  /** 今日の日付（"YYYY-MM-DD"・その人のタイムゾーン）。招待予定日を過ぎているかの判定に使う */
  today: string;
  pending: boolean;
  onStatusChange: (v: VisitorCandidate, status: VisitorCandidateStatus) => void;
  onEdit: (v: VisitorCandidate) => void;
}) {
  const overdue = !v.ended && v.inviteDate != null && v.inviteDate < today;
  return (
    <li className="card-paper rounded-2xl px-4 py-3" style={v.ended ? { opacity: 0.75 } : undefined}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words" style={{ color: "var(--color-ink-800)" }}>
            <Link to={`/members/contacts/${v.contactId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{v.contactName}</Link>さん
          </p>
          {(v.contactCompany || v.contactSpecialty) && (
            <p className="text-xs break-words" style={{ color: "var(--color-ink-500)" }}>{[v.contactCompany, v.contactSpecialty].filter(Boolean).join(" ・ ")}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <VisitorStatusBadge status={v.status} />
          <button type="button" onClick={() => onEdit(v)} aria-label={`${v.contactName}さんの日程やメモを直す`} title="日程・メモを直す"
            className="p-1.5 rounded-lg" style={{ color: "var(--color-ink-400)" }}>
            <Pencil size={14} />
          </button>
        </div>
      </div>

      <p className="text-xs mt-1.5 tabular-nums" style={{ color: overdue ? "var(--color-brand)" : "var(--color-ink-600)", fontWeight: overdue ? 700 : 400 }}>
        🗓️ 招待予定の定例会：{v.inviteDate ? fmtYmd(v.inviteDate) : "未定"}{overdue && "（日が過ぎています）"}
      </p>
      <p className="text-xs mt-0.5 tabular-nums" style={{ color: "var(--color-ink-600)" }}>
        📝 ビジター登録予定日：{v.registerDate ? fmtYmd(v.registerDate) : "未定"}
      </p>
      {v.note && <p className="text-xs mt-1 line-clamp-2 break-words" style={{ color: "var(--color-ink-500)" }}>{v.note}</p>}

      <div className="mt-2 flex items-center gap-2">
        <label className="text-[11px] shrink-0" style={{ color: "var(--color-ink-500)" }} htmlFor={`vc-status-${v.id}`}>ステータス</label>
        <select id={`vc-status-${v.id}`} value={v.status} disabled={pending} onChange={(e) => onStatusChange(v, e.target.value as VisitorCandidateStatus)}
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl text-xs font-medium disabled:opacity-60"
          style={visitorStatusTint(v.status)}>
          {VISITOR_STATUSES.map((s) => <option key={s} value={s}>{VISITOR_STATUS_LABEL[s]}</option>)}
        </select>
      </div>
    </li>
  );
}

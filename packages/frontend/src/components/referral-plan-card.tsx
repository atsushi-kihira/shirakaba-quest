// =============================================================
// 保存した「リファーラル予定」の1枚のカードと、完了のチェック
//   ホームの「リファーラル予定」と、「リファーラル候補」ページの両方で使う。
//   左のチェックは、ステータスの「完了」と同じ。完了・辞退・保留になったものは、紹介済みとして、ふだんの一覧から外れる。
// =============================================================
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { fmtDateFull } from "@/lib/date";
import { ReferralPlanButton } from "@/components/referral-plan-save";
import { ReferralStatusBadge } from "@/components/referral-status-badge";
import { referralStatusTint } from "@/lib/referral-status-style";
import { REFERRAL_PLAN_STATUSES, REFERRAL_PLAN_STATUS_LABEL, isReferralPlanStatusEnded, type ReferralPlanStatus } from "@shared/referral-plan-status";
import type { ReferralPlan } from "@shared/types";

export function ReferralPlanCard({ plan: p, tz, now, pending, onToggle, onStatusChange }: {
  plan: ReferralPlan; tz: string; now: number; pending: boolean;
  onToggle: (p: ReferralPlan) => void;
  onStatusChange: (p: ReferralPlan, status: ReferralPlanStatus) => void;
}) {
  const ended = isReferralPlanStatusEnded(p.status);
  const done = p.status === "completed";
  const overdue = !ended && p.dueAt < now;
  return (
    <li className="card-paper rounded-2xl px-4 py-3 flex items-start gap-3" style={ended ? { opacity: 0.75 } : undefined}>
      <button type="button" disabled={pending} onClick={() => onToggle(p)}
        aria-label={done ? `${p.contactName}さんを${p.memberName}さんへの紹介を、未着手に戻す` : `${p.contactName}さんを${p.memberName}さんに紹介した（ステータスを完了にする）`}
        title={done ? "未着手に戻す" : "紹介した（ステータスを完了にする）"}
        className="shrink-0 mt-0.5 w-7 h-7 rounded-full flex items-center justify-center border-2 transition hover:bg-[rgba(90,140,92,0.15)]"
        style={{ borderColor: "var(--color-success)", color: done ? "white" : "var(--color-success)", background: done ? "var(--color-success)" : undefined }}>
        <Check size={15} className={done ? "" : "opacity-40"} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="mb-1"><ReferralStatusBadge status={p.status} /></div>
        <p className="text-sm font-medium break-words" style={{ color: "var(--color-ink-800)", textDecoration: done ? "line-through" : undefined }}>
          <Link to={`/members/contacts/${p.contactId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{p.contactName}</Link>さん
          <span className="mx-1" style={{ color: "var(--color-ink-400)" }}>→</span>
          <Link to={`/members/${p.memberId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{p.memberEmoji} {p.memberName}</Link>さん
        </p>
        <p className="text-xs mt-0.5 tabular-nums" style={{ color: overdue ? "var(--color-brand)" : "var(--color-ink-500)", fontWeight: overdue ? 700 : 400 }}>
          {ended && p.completedAt != null
            ? `${done ? "✅" : "📁"} ${fmtDateFull(p.completedAt, tz)}に「${REFERRAL_PLAN_STATUS_LABEL[p.status]}」にしました`
            : <>⏰ {fmtDateFull(p.dueAt, tz)}まで{overdue && "（期限を過ぎています）"}</>}
          {p.googleTask && <span className="ml-2 font-normal" style={{ color: "var(--color-ink-500)" }}>✅ Googleタスクに保存済み</span>}
        </p>
        {p.reason && <p className="text-xs mt-1 line-clamp-2 break-words" style={{ color: "var(--color-ink-600)" }}>{p.reason}</p>}
        <div className="mt-2 flex items-center gap-2">
          <label className="text-[11px] shrink-0" style={{ color: "var(--color-ink-500)" }} htmlFor={`rp-status-${p.id}`}>ステータス</label>
          <select id={`rp-status-${p.id}`} value={p.status} disabled={pending} onChange={(e) => onStatusChange(p, e.target.value as ReferralPlanStatus)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl text-xs font-medium disabled:opacity-60"
            style={referralStatusTint(p.status)}>
            {REFERRAL_PLAN_STATUSES.map((s) => <option key={s} value={s}>{REFERRAL_PLAN_STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        {!ended && (
          <div className="mt-1.5">
            <ReferralPlanButton contactId={p.contactId} contactName={p.contactName} memberId={p.memberId} memberName={p.memberName} reason={p.reason} />
          </div>
        )}
      </div>
    </li>
  );
}

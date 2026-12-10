// =============================================================
// 保存した「リファーラル予定」の1枚のカードと、完了のチェック
//   ホームの「リファーラル予定」と、「リファーラル候補」ページの両方で使う。
// =============================================================
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { fmtDateFull } from "@/lib/date";
import { ReferralPlanButton } from "@/components/referral-plan-save";
import type { ReferralPlan } from "@shared/types";

export function ReferralPlanCard({ plan: p, tz, now, pending, onToggle }: { plan: ReferralPlan; tz: string; now: number; pending: boolean; onToggle: (p: ReferralPlan) => void }) {
  const done = p.completedAt != null;
  const overdue = !done && p.dueAt < now;
  return (
    <li className="card-paper rounded-2xl px-4 py-3 flex items-start gap-3" style={done ? { opacity: 0.7 } : undefined}>
      <button type="button" disabled={pending} onClick={() => onToggle(p)}
        aria-label={done ? `${p.contactName}さんを${p.memberName}さんへの紹介を、まだに戻す` : `${p.contactName}さんを${p.memberName}さんに紹介した（完了にする）`}
        title={done ? "まだ紹介していない状態に戻す" : "紹介した（完了にする）"}
        className="shrink-0 mt-0.5 w-7 h-7 rounded-full flex items-center justify-center border-2 transition hover:bg-[rgba(90,140,92,0.15)]"
        style={{ borderColor: "var(--color-success)", color: done ? "white" : "var(--color-success)", background: done ? "var(--color-success)" : undefined }}>
        <Check size={15} className={done ? "" : "opacity-40"} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words" style={{ color: "var(--color-ink-800)", textDecoration: done ? "line-through" : undefined }}>
          <Link to={`/members/contacts/${p.contactId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{p.contactName}</Link>さん
          <span className="mx-1" style={{ color: "var(--color-ink-400)" }}>→</span>
          <Link to={`/members/${p.memberId}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{p.memberEmoji} {p.memberName}</Link>さん
        </p>
        <p className="text-xs mt-0.5 tabular-nums" style={{ color: overdue ? "var(--color-brand)" : "var(--color-ink-500)", fontWeight: overdue ? 700 : 400 }}>
          {done ? `✅ ${fmtDateFull(p.completedAt as number, tz)}に紹介済み` : <>⏰ {fmtDateFull(p.dueAt, tz)}まで{overdue && "（期限を過ぎています）"}</>}
          {p.googleTask && <span className="ml-2 font-normal" style={{ color: "var(--color-ink-500)" }}>✅ Googleタスクに保存済み</span>}
        </p>
        {p.reason && <p className="text-xs mt-1 line-clamp-2 break-words" style={{ color: "var(--color-ink-600)" }}>{p.reason}</p>}
        {!done && (
          <div className="mt-1.5">
            <ReferralPlanButton contactId={p.contactId} contactName={p.contactName} memberId={p.memberId} memberName={p.memberName} reason={p.reason} />
          </div>
        )}
      </div>
    </li>
  );
}

// =============================================================
// 外部人脈の画面に置く「🎟️ ビジター招待候補」のボタン
//   まだ候補でなければ「候補にする」、すでに候補なら、いまのステータスを見せて、押すと内容を直せる。
// =============================================================
import { useState } from "react";
import { useVisitorCandidates, fmtYmd } from "@/hooks/use-visitor-candidates";
import { VisitorCandidateModal } from "@/components/visitor-candidate-modal";
import { VISITOR_STATUS_LABEL } from "@shared/visitor-candidates";

export function VisitorCandidateButton({ contactId, contactName, showDates = false }: { contactId: string; contactName: string; showDates?: boolean }) {
  const { data } = useVisitorCandidates();
  const [open, setOpen] = useState(false);
  const existing = data?.find((v) => v.contactId === contactId);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
        style={existing && !existing.ended
          ? { background: "rgba(212,160,59,0.18)", color: "var(--color-ink-800)" }
          : { background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
        🎟️ {existing ? `ビジター招待候補：${VISITOR_STATUS_LABEL[existing.status]}` : "ビジター招待候補にする"}
      </button>
      {showDates && existing && (
        <p className="text-xs mt-1.5 tabular-nums" style={{ color: "var(--color-ink-600)" }}>
          招待予定の定例会：{existing.inviteDate ? fmtYmd(existing.inviteDate) : "未定"} ／ ビジター登録予定日：{existing.registerDate ? fmtYmd(existing.registerDate) : "未定"}
        </p>
      )}
      {open && <VisitorCandidateModal target={{ contactId, contactName, existing }} onClose={() => setOpen(false)} />}
    </>
  );
}

import { useState, type ReactNode } from "react";
import { usePatchVisitorCandidate } from "@/hooks/use-visitor-candidates";
import { VISITOR_STATUS_LABEL, isVisitorStatusEnded, type VisitorCandidate, type VisitorCandidateStatus } from "@shared/visitor-candidates";

/** カードでステータスを変えたときの動きと、終了にしたときの「終了した人に移しました（元に戻す）」のお知らせ */
export function useVisitorCandidateActions(): { changeStatus: (v: VisitorCandidate, status: VisitorCandidateStatus) => void; pending: boolean; notice: ReactNode } {
  const patch = usePatchVisitorCandidate();
  const [justEnded, setJustEnded] = useState<{ v: VisitorCandidate; status: VisitorCandidateStatus } | null>(null);
  const changeStatus = (v: VisitorCandidate, status: VisitorCandidateStatus) => {
    if (status === v.status) return;
    patch.mutate({ id: v.id, status });
    setJustEnded(isVisitorStatusEnded(status) && !v.ended ? { v, status } : null);
  };
  const notice = justEnded ? (
    <div role="status" className="mb-2 flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(90,140,92,0.14)", color: "var(--color-ink-700)" }}>
      <span>「{justEnded.v.contactName}さん」を「{VISITOR_STATUS_LABEL[justEnded.status]}」にして、終了した人の一覧に移しました</span>
      <button type="button" className="underline shrink-0" onClick={() => { patch.mutate({ id: justEnded.v.id, status: justEnded.v.status }); setJustEnded(null); }}>元に戻す</button>
    </div>
  ) : null;
  return { changeStatus, pending: patch.isPending, notice };
}

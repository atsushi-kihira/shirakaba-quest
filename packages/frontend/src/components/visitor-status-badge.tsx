// =============================================================
// 「ビジター招待候補」のステータスを、色つきの札で見せる
// =============================================================
import { VISITOR_STATUS_LABEL, type VisitorCandidateStatus } from "@shared/visitor-candidates";
import { visitorStatusTint } from "@/lib/visitor-status-style";

export function VisitorStatusBadge({ status }: { status: VisitorCandidateStatus }) {
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap" style={visitorStatusTint(status)}>
      {VISITOR_STATUS_LABEL[status]}
    </span>
  );
}

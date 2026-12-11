// =============================================================
// ホーム画面の「ビジター招待候補」
//   リファーラル予定の下に、いま追いかけている人（未着手〜登録済）を、招待予定の日が近い順に4人まで並べる。
//   参加・保留・取りやめの人は出さない。それより多いときは、「ビジター招待候補」ページで、すべて見られる。
//   候補が1人もいない（追いかける人がいない）ときは、何も表示しない。
// =============================================================
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { compareActiveCandidates, useVisitorCandidates } from "@/hooks/use-visitor-candidates";
import { useVisitorCandidateActions } from "@/hooks/use-visitor-candidate-actions";
import { VisitorCandidateCard } from "@/components/visitor-candidate-card";
import { VisitorCandidateModal, type VisitorModalTarget } from "@/components/visitor-candidate-modal";
import { tsToDateInput } from "@/lib/date";

const HOME_MAX = 4;

export function VisitorCandidatesSection({ tz }: { tz: string }) {
  const { data } = useVisitorCandidates();
  const { changeStatus, pending, notice } = useVisitorCandidateActions();
  const [modal, setModal] = useState<VisitorModalTarget | null>(null);
  // 「今日」の判定に使う時刻（開いたときの時刻）
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const today = tsToDateInput(nowSec, tz);
  const active = useMemo(() => (data ?? []).filter((v) => !v.ended).sort(compareActiveCandidates), [data]);

  if (active.length === 0 && !notice) return null;
  const shown = active.slice(0, HOME_MAX);
  const rest = active.length - shown.length;

  return (
    <section aria-label="ビジター招待候補">
      <div className="zone-title mb-2 lg:mb-3 flex items-baseline gap-2 flex-wrap">
        <h2 className="text-sm lg:text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
          🎟️ ビジター招待候補
        </h2>
        <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>招待予定の日が近い順です</span>
        <Link to="/visitor-candidates" className="ml-auto text-xs font-medium inline-flex items-center gap-0.5" style={{ color: "var(--color-brand)" }}>
          ビジター招待候補を見る <ChevronRight size={13} />
        </Link>
      </div>

      {notice}

      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
        {shown.map((v) => (
          <VisitorCandidateCard key={v.id} candidate={v} today={today} pending={pending} onStatusChange={changeStatus}
            onEdit={(c) => setModal({ contactId: c.contactId, contactName: c.contactName, existing: c })} />
        ))}
      </ul>
      {rest > 0 && (
        <Link to="/visitor-candidates" className="mt-2 block text-center text-xs font-medium py-2 rounded-xl" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          ほか{rest}人を、ビジター招待候補のページで見る →
        </Link>
      )}
      {modal && <VisitorCandidateModal target={modal} onClose={() => setModal(null)} />}
    </section>
  );
}

// =============================================================
// ホーム画面の「リファーラル予定」
//   リファーラルや外部人脈で「保存」した、外部人脈 → メンバーの組み合わせを、期限の近い順に2列で並べる。
//   ホームに出すのは4件まで。それより多いときは、「リファーラル候補」ページで、すべて見られる。
//   各カードにステータス（未着手/打診中/ご紹介/完了/辞退/保留）があり、完了・辞退・保留にすると、紹介済みとして、ここから外れる。
//   左のチェックは、ステータスの「完了」と同じ（間違えたときは、すぐ「元に戻す」で戻せる）。
//   保存したものが1つもないときは、何も表示しない。
// =============================================================
import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useReferralPlans } from "@/hooks/use-referral-plans";
import { ReferralPlanCard } from "@/components/referral-plan-card";
import { useReferralPlanCompletion } from "@/hooks/use-referral-plan-completion";

const HOME_MAX = 4;

export function ReferralPlansSection({ tz }: { tz: string }) {
  const { data: plans } = useReferralPlans();
  const { toggle, changeStatus, pending, notice } = useReferralPlanCompletion();
  // 期限を過ぎているかの判定に使う「いま」（開いたときの時刻）
  const [now] = useState(() => Math.floor(Date.now() / 1000));

  if (!plans || (plans.length === 0 && !notice)) return null;
  const shown = plans.slice(0, HOME_MAX);
  const rest = plans.length - shown.length;

  return (
    <section aria-label="リファーラル予定">
      <div className="zone-title mb-2 lg:mb-3 flex items-baseline gap-2 flex-wrap">
        <h2 className="text-sm lg:text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
          🤝 リファーラル予定
        </h2>
        <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>リファーラルで「保存」した、紹介の組み合わせです</span>
        <Link to="/enishi/candidates" className="ml-auto text-xs font-medium inline-flex items-center gap-0.5" style={{ color: "var(--color-brand)" }}>
          リファーラル候補を見る <ChevronRight size={13} />
        </Link>
      </div>

      {notice}

      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
        {shown.map((p) => <ReferralPlanCard key={p.id} plan={p} tz={tz} now={now} pending={pending} onToggle={toggle} onStatusChange={changeStatus} />)}
      </ul>
      {rest > 0 && (
        <Link to="/enishi/candidates" className="mt-2 block text-center text-xs font-medium py-2 rounded-xl" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          ほか{rest}件を、リファーラル候補のページで見る →
        </Link>
      )}
    </section>
  );
}

// SC-05 1to1の予定の一覧画面
// ミーティング画面の「1to1ミーティング」タブと同じ内容・同じ操作を表示する
import { ArrowLeft } from "lucide-react";
import { useBackLink } from "@/lib/back-link";
import { OneOnOneOverview } from "../meetings/_oneonone-overview";

export function SchedulerBookingsScreen() {
  const back = useBackLink({ path: "/home", label: "ホーム" });

  return (
    <div className="max-w-xl lg:max-w-5xl mx-auto px-4 py-6 pb-24">
      <button
        onClick={back.goBack}
        className="flex items-center gap-1.5 text-sm mb-4"
        style={{ color: "var(--color-ink-500)" }}
      >
        <ArrowLeft size={16} />
        {back.label}に戻る
      </button>

      <h1 className="text-2xl font-semibold mb-5" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
        🤝 1to1の予定
      </h1>

      <OneOnOneOverview />
    </div>
  );
}

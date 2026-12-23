// =============================================================
// 1to1の予定と記録の一覧（ミーティング画面の「1to1ミーティング」タブと、1to1の予定の一覧画面で同じものを表示する）
// =============================================================
import { InProgressOneOnOneSection, OneOnOneHistorySection } from "./_oneonone-sections";
import { ExternalGuestOneOnOneSection } from "./_external-guest-oneonone-section";

export function OneOnOneOverview() {
  return (
    <div className="space-y-6">
      <InProgressOneOnOneSection />
      <ExternalGuestOneOnOneSection />
      <OneOnOneHistorySection />
    </div>
  );
}

// =============================================================
// 承認後に初めて開いたとき（以後も、連携が終わるまで）に、Google連携・Zoom連携をおすすめするダイアログ
//   ・なぜ連携するのかを説明してから、それぞれの連携へ進める
//   ・使わないものは「使わない」を選べる（記録され、以後その案内は自動では出ない）
//   ・どちらでもない「あとで」は、その日はもう出さない（翌日以降、連携か「使わない」を選ぶまで、また案内する）
// =============================================================
import { useState } from "react";
import { IntegrationGuideDialog } from "@/components/integration-guide-dialog";
import { useIntegrationStatus } from "@/hooks/use-integration-status";

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function IntegrationSetupPrompt({ userId, enabled }: { userId: string | undefined; enabled: boolean }) {
  const key = `integration-setup-dismissed:${userId ?? ""}`;
  const status = useIntegrationStatus({ enabled: enabled && !!userId });
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem(key) === today(); } catch { return false; }
  });
  // 連携・「使わない」を選んでいくあいだに、案内が勝手に消えないよう、一度出したら閉じるまで出し続ける
  const [shown, setShown] = useState(false);
  const needsGuide = enabled && !!userId && status.loaded
    && ((!status.googleConnected && !status.googleSkipped) || (!status.zoomConnected && !status.zoomSkipped));
  if (needsGuide && !dismissed && !shown) setShown(true);
  if (!shown || dismissed) return null;
  return (
    <IntegrationGuideDialog mode="setup" onClose={() => {
      try { localStorage.setItem(key, today()); } catch { /* 保存できない環境では、閉じるだけにする */ }
      setDismissed(true);
    }} />
  );
}

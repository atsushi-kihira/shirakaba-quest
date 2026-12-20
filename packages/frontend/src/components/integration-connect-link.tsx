// =============================================================
// 「連携する →」のリンク。押すと、その場でGoogle連携・Zoom連携のご案内を開く（別の画面へは移らない）
// =============================================================
import type { CSSProperties } from "react";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import type { IntegrationNeed } from "@/components/integration-guide-dialog";

export function IntegrationConnectLink({
  need = "google", reason, label = "連携する →", className = "ml-1 font-medium underline", style, onConnected,
}: {
  need?: IntegrationNeed;
  /** なぜ連携が必要か（案内の最初に表示する） */
  reason: string;
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** 連携できて、続けることになったときに呼ぶ（連携後に、その機能を開く、など） */
  onConnected?: () => void;
}) {
  const guide = useIntegrationGuide();
  const open = () => { void guide.require({ need, reason }).then((ok) => { if (ok) onConnected?.(); }); };
  return (
    <>
      {/* ボタンの中に置かれることがあるため、ボタンではなく span（role="button"）にしている */}
      <span role="button" tabIndex={0} className={`${className} cursor-pointer`} style={style ?? { color: "var(--color-brand)" }}
        onClick={(e) => { e.stopPropagation(); open(); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); open(); } }}>
        {label}
      </span>
      {guide.dialog}
    </>
  );
}

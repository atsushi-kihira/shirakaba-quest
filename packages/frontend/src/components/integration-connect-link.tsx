// =============================================================
// 「連携する →」のリンク。押すと、その場でGoogle連携・Zoom連携のご案内を開く（別の画面へは移らない）
// =============================================================
import type { CSSProperties } from "react";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import type { IntegrationNeed } from "@/components/integration-guide-dialog";

export function IntegrationConnectLink({
  need = "google", reason, label = "連携する →", className = "ml-1 font-medium underline", style,
}: {
  need?: IntegrationNeed;
  /** なぜ連携が必要か（案内の最初に表示する） */
  reason: string;
  label?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const guide = useIntegrationGuide();
  return (
    <>
      {/* ボタンの中に置かれることがあるため、ボタンではなく span（role="button"）にしている */}
      <span role="button" tabIndex={0} className={`${className} cursor-pointer`} style={style ?? { color: "var(--color-brand)" }}
        onClick={(e) => { e.stopPropagation(); void guide.require({ need, reason }); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); void guide.require({ need, reason }); } }}>
        {label}
      </span>
      {guide.dialog}
    </>
  );
}

// =============================================================
// Google連携が未設定（または連携切れ）の状態で、予約の公開URLを共有しようとしている
// メンバーに向けた注意喚起。放置すると、実際の予定に関わらず「すべて空いている」
// カレンダーとして表示されてしまうため、共有前にマイページの連携設定へ誘導する。
// =============================================================
import { IntegrationConnectLink } from "@/components/integration-connect-link";
import { AlertTriangle } from "lucide-react";

export function GoogleNotConnectedWarning() {
  return (
    <div className="flex items-start gap-2 px-3 py-2.5 rounded-2xl text-xs mb-2"
      style={{ background: "rgba(212,160,59,0.12)", border: "1px solid rgba(212,160,59,0.35)" }}>
      <AlertTriangle size={14} className="shrink-0 mt-0.5" style={{ color: "var(--color-accent)" }} />
      <p style={{ color: "var(--color-ink-700)" }}>
        <span className="font-medium">Googleカレンダーが連携されていません。</span>
        {" "}このまま共有すると、実際の予定に関わらず「すべて空いている」状態で表示されてしまいます。
        先に<IntegrationConnectLink need="google" reason="予約ページを共有する前に、Googleカレンダーとの連携が必要です。連携すると、実際の予定が空いている時間だけが相手に表示されます。" label="Google連携をして" className="underline font-medium" />から共有してください。
      </p>
    </div>
  );
}

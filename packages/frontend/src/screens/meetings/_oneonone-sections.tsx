// =============================================================
// 1to1（メンバー向け）共通セクション
// 「メンバーとの1to1」（申込中・承諾済み）— ミーティング画面・1to1の予定の一覧画面で共用。
// 実施した1to1の記録は _oneonone-record-section.tsx
// =============================================================
import { useOneOnOneSessions, filterInFlightOneOnOne } from "@/hooks/use-oneonone-status";
import { useOneOnOneCards } from "./_oneonone-cards";

// ----------------------------------------------------------------
// メンバーとの1to1（申込中・承諾済み）
// 同じ相手と複数同時に進行中でも構わないが、ここで一覧管理・キャンセルできるようにする
// ----------------------------------------------------------------
export function InProgressOneOnOneSection() {
  const { data, isLoading } = useOneOnOneSessions();
  const { renderSession, modals } = useOneOnOneCards();

  const inProgress = filterInFlightOneOnOne(data?.data ?? [])
    .sort((a, b) => b.requestedAt - a.requestedAt);

  // ダイアログは、最後の1件が完了して一覧が空になっても閉じないようにする
  if (isLoading || inProgress.length === 0) return <>{modals}</>;

  return (
    <div>
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-700)" }}>👥 メンバーとの1to1</h2>
      <p className="text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
        申込中・承諾済みで、まだ完了していない1to1です。不要な場合は削除してください。
      </p>
      <div className="oneonone-grid">
        {inProgress.map((s) => renderSession(s))}
      </div>
      {modals}
    </div>
  );
}

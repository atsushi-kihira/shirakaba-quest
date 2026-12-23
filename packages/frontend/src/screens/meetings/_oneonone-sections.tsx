// =============================================================
// 1to1（メンバー向け）共通セクション
// 「メンバーとの1to1」「1to1の記録」— ミーティング画面・1to1の予定の一覧画面で共用
// =============================================================
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateISO } from "@/lib/date";
import { useOneOnOneSessions, filterInFlightOneOnOne } from "@/hooks/use-oneonone-status";
import { useOneOnOneCards } from "./_oneonone-cards";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { useMemoDeleteNote } from "@/hooks/use-oneonone-memos";

type Period = "1m" | "6m" | "1y" | "all";
const PERIOD_LABELS: Record<Period, string> = { "1m": "直近1ヶ月", "6m": "直近6ヶ月", "1y": "直近1年", all: "すべて" };
const PERIOD_DAYS: Record<Period, number | null> = { "1m": 30, "6m": 182, "1y": 365, all: null };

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

// ----------------------------------------------------------------
// 1to1の記録（完了済みのみ。キャンセル・未完了は表示しない）
// ----------------------------------------------------------------
export function OneOnOneHistorySection() {
  const qc = useQueryClient();
  const tz = useTimezone();
  const memoNote = useMemoDeleteNote();
  const [period, setPeriod] = useState<Period>("1m");
  const { data, isLoading } = useOneOnOneSessions();

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/oneonone/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });

  const completed = (data?.data ?? []).filter((s) => s.status === "completed" && s.completedAt);
  const days = PERIOD_DAYS[period];
  const cutoff = days ? Math.floor(Date.now() / 1000) - days * 86400 : null;
  const filtered = completed
    .filter((s) => cutoff === null || (s.completedAt ?? 0) >= cutoff)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));

  return (
    <div>
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-700)" }}>🤝 1to1の記録</h2>

      <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1">
        {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
          <button
            key={p}
            onClick={() => setPeriod(p)}
            className="px-3 py-1.5 rounded-2xl text-xs font-medium whitespace-nowrap transition"
            style={{
              background: period === p ? "var(--color-brand)" : "var(--color-paper-200)",
              color: period === p ? "white" : "var(--color-ink-600)",
            }}
          >
            {PERIOD_LABELS[p]}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-6">
          <Loader2 size={18} className="animate-spin" style={{ color: "var(--color-brand)" }} />
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-center text-sm py-6" style={{ color: "var(--color-ink-400)" }}>この期間の1to1記録はありません</p>
      ) : (
        <div className="oneonone-grid">
          {filtered.map((s) => (
            <div key={s.id} className="min-w-0 px-3 py-2.5 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
              <div className="flex items-center gap-3">
              <span className={`w-8 h-8 rounded-xl flex items-center justify-center text-lg shrink-0 ${s.partner?.bgColor ?? "bg-stone-200"}`}>
                {s.partner?.emoji ?? "🙂"}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>
                  {s.partner?.name ?? "（メンバー情報なし）"}
                </p>
                <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
                  {s.completedAt ? fmtDateISO(s.completedAt, tz) : ""} 完了
                  {s.autoTransitionReason === "date_passed" && "（自動）"}
                </p>
              </div>
              <button
                onClick={() => { if (confirm(`この1to1記録を削除しますか？${memoNote("session", s.id)}`)) deleteMutation.mutate(s.id); }}
                disabled={deleteMutation.isPending}
                className="p-2 rounded-xl active:opacity-70 transition disabled:opacity-40"
                style={{ color: "var(--color-ink-400)" }}
                aria-label="削除"
              >
                <Trash2 size={14} />
              </button>
              </div>
              <OneOnOneMemo kind="session" refId={s.id} className="mt-1.5" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

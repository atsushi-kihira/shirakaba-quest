// =============================================================
// 1to1の記録（実施した1to1を、メンバー・外部の方をまとめて新しい順に表示する）
// ・1次の絞り込みは期間、2次の絞り込みは すべて／メンバー／外部の方
// ・行を押すと、1to1の詳細画面（カレンダーから開くものと同じ）へ移る
// ・実施していないもの（キャンセル・実施せず）は含めない
// =============================================================
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateISO } from "@/lib/date";
import type { BackFrom } from "@/lib/back-link";
import type { ExternalBooking } from "@/lib/oneonone-card";
import { useOneOnOneSessions, type OneOnOneSession } from "@/hooks/use-oneonone-status";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { useMemoDeleteNote } from "@/hooks/use-oneonone-memos";

type Period = "1m" | "6m" | "1y" | "all";
type Kind = "all" | "member" | "visitor";
const PERIOD_LABELS: Record<Period, string> = { "1m": "直近1ヶ月", "6m": "直近6ヶ月", "1y": "直近1年", all: "すべて" };
const PERIOD_DAYS: Record<Period, number | null> = { "1m": 30, "6m": 182, "1y": 365, all: null };

// 詳細画面から戻ったときに、選んだ絞り込みが元に戻らないようにする
const FILTER_KEY = "oneonone-record-filter";
type Filter = { period: Period; kind: Kind };
function readFilter(): Filter {
  try {
    const v = JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? "null") as Filter | null;
    if (v && v.period in PERIOD_LABELS && ["all", "member", "visitor"].includes(v.kind)) return v;
  } catch { /* 読めなければ、はじめの状態 */ }
  return { period: "1m", kind: "all" };
}

type Item =
  | { kind: "member"; at: number; session: OneOnOneSession }
  | { kind: "member" | "visitor"; at: number; booking: ExternalBooking };

/** 実施を記録した、外部の方の予約（メンバーとの1to1に結びついた予約は、メンバー側の記録で表示する） */
function isRecordedBooking(b: ExternalBooking): boolean {
  if (b.oneOnOneSessionId || b.status !== "confirmed") return false;
  return !!b.externalContactId || (!!b.guestFollowupDismissedAt && b.guestFollowupOutcome !== "not_held");
}

/** 実施日。予定の日時があればその日（予定より先に完了を記録した場合は、記録した日） */
function sessionDate(s: OneOnOneSession): number {
  const completed = s.completedAt ?? 0;
  return s.scheduledFor && s.scheduledFor < completed ? s.scheduledFor : completed;
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className="px-3 py-1.5 rounded-2xl text-xs font-medium whitespace-nowrap transition"
      style={{ background: active ? "var(--color-brand)" : "var(--color-paper-200)", color: active ? "white" : "var(--color-ink-600)" }}>
      {children}
    </button>
  );
}

export function OneOnOneHistorySection() {
  const qc = useQueryClient();
  const tz = useTimezone();
  const location = useLocation();
  const { termExternalGuest } = useSettings();
  const memoNote = useMemoDeleteNote();
  const [filter, setFilter] = useState<Filter>(readFilter);
  const sessions = useOneOnOneSessions();
  const bookings = useQuery({
    queryKey: ["scheduler", "bookings"],
    queryFn: () => api.get<{ data: ExternalBooking[] }>("/scheduler/bookings"),
  });

  function choose(next: Filter) {
    setFilter(next);
    sessionStorage.setItem(FILTER_KEY, JSON.stringify(next));
  }

  // 詳細画面の「〇〇に戻る」に、この画面の名前を出す
  const from: BackFrom = location.pathname === "/scheduler/bookings"
    ? { path: "/scheduler/bookings", label: "1to1の予定", state: location.state }
    : location.pathname === "/meetings/one-on-one"
      ? { path: "/meetings/one-on-one", label: "1to1の申し込み" }
      : { path: "/meetings?tab=oneonone", label: "ミーティング" };

  const deleteMutation = useMutation({
    // 外部の方の記録は、相手への通知を送らずに削除される（終わった予定のため）
    mutationFn: (item: Item) => api.delete("session" in item ? `/oneonone/${item.session.id}` : `/scheduler/bookings/${item.booking.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      qc.invalidateQueries({ queryKey: ["members"] });
      qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] });
    },
  });

  const items: Item[] = [
    ...(sessions.data?.data ?? [])
      .filter((s) => s.status === "completed" && s.completedAt)
      .map((s): Item => ({ kind: "member", at: sessionDate(s), session: s })),
    ...(bookings.data?.data ?? [])
      .filter(isRecordedBooking)
      .map((b): Item => ({ kind: b.isExternalGuest ? "visitor" : "member", at: Math.floor(new Date(b.startAtUtc).getTime() / 1000), booking: b })),
  ];
  const days = PERIOD_DAYS[filter.period];
  const cutoff = days ? Math.floor(Date.now() / 1000) - days * 86400 : null;
  const inPeriod = items.filter((i) => cutoff === null || i.at >= cutoff).sort((a, b) => b.at - a.at);
  const shown = inPeriod.filter((i) => filter.kind === "all" || i.kind === filter.kind);
  const kindLabels: Record<Kind, string> = { all: "すべて", member: "メンバー", visitor: termExternalGuest };

  const isLoading = sessions.isLoading || bookings.isLoading;
  const isError = sessions.isError || bookings.isError;

  return (
    <div>
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-700)" }}>🤝 1to1の記録</h2>

      <div className="flex gap-1.5 mb-2 overflow-x-auto pb-1" role="group" aria-label="期間">
        {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
          <FilterButton key={p} active={filter.period === p} onClick={() => choose({ ...filter, period: p })}>
            {PERIOD_LABELS[p]}
          </FilterButton>
        ))}
      </div>
      <div className="flex gap-1.5 mb-3 pl-3 border-l-2 overflow-x-auto pb-1" role="group" aria-label="相手の種類" style={{ borderColor: "var(--color-paper-300)" }}>
        {(Object.keys(kindLabels) as Kind[]).map((k) => (
          <FilterButton key={k} active={filter.kind === k} onClick={() => choose({ ...filter, kind: k })}>
            {kindLabels[k]}{!isLoading && `（${k === "all" ? inPeriod.length : inPeriod.filter((i) => i.kind === k).length}）`}
          </FilterButton>
        ))}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-6">
          <Loader2 size={18} className="animate-spin" style={{ color: "var(--color-brand)" }} />
        </div>
      ) : (
        <>
          {isError && (
            <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>
              記録の一部を読み込めませんでした。
              <button type="button" className="ml-1.5 underline" onClick={() => { void sessions.refetch(); void bookings.refetch(); }}>もう一度読み込む</button>
            </p>
          )}
          {shown.length === 0 ? (
            <p className="text-center text-sm py-6" style={{ color: "var(--color-ink-400)" }}>
              この期間の{filter.kind === "all" ? "" : `${kindLabels[filter.kind]}との`}1to1記録はありません
            </p>
          ) : (
            <div className="oneonone-grid">
              {shown.map((item) => {
                const isSession = "session" in item;
                const id = isSession ? item.session.id : item.booking.id;
                const name = isSession ? item.session.partner?.name ?? "（メンバー情報なし）" : `${item.booking.guestName}さん`;
                const note = isSession
                  ? (item.session.autoTransitionReason === "date_passed" ? "（自動で完了）" : "")
                  : item.booking.externalContactId ? "・人脈登録済み" : "・人脈には未追加";
                const relationships = isSession ? [] : [...new Set([...(item.booking.relationships ?? []), ...(item.booking.contactRelationships ?? [])])];
                return (
                  <div key={id} className="min-w-0 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
                    <div className="flex items-center">
                      <Link to={isSession ? `/oneonone/${id}` : `/scheduler/bookings/${id}`} state={{ from }}
                        className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 transition active:opacity-80">
                        <span className={`w-8 h-8 rounded-xl flex items-center justify-center text-lg shrink-0 ${isSession ? item.session.partner?.bgColor ?? "bg-stone-200" : "bg-stone-200"}`}>
                          {isSession ? item.session.partner?.emoji ?? "🙂" : "🌐"}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{name}</p>
                          <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
                            {fmtDateISO(item.at, tz)}・{kindLabels[item.kind]}{note}
                          </p>
                          {relationships.length > 0 && (
                            <p className="text-[11px] truncate" style={{ color: "var(--color-ink-400)" }}>関係性：{relationships.join("・")}</p>
                          )}
                        </div>
                        <ChevronRight size={14} className="shrink-0" style={{ color: "var(--color-ink-400)" }} />
                      </Link>
                      <button type="button"
                        onClick={() => { if (confirm(`この1to1記録を削除しますか？${memoNote(isSession ? "session" : "booking", id)}`)) deleteMutation.mutate(item); }}
                        disabled={deleteMutation.isPending}
                        className="p-2 mr-1 rounded-xl active:opacity-70 transition disabled:opacity-40"
                        style={{ color: "var(--color-ink-400)" }}
                        aria-label="削除">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <OneOnOneMemo kind={isSession ? "session" : "booking"} refId={id} className="mx-3 mb-2" />
                  </div>
                );
              })}
            </div>
          )}
          {deleteMutation.isError && (
            <p className="text-xs mt-2" style={{ color: "var(--color-brand)" }}>削除できませんでした。もう一度お試しください。</p>
          )}
        </>
      )}
    </div>
  );
}

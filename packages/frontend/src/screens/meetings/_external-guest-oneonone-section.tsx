// =============================================================
// 外部ゲスト（非会員）との1to1（公開予約URL経由）— ミーティング画面「1to1ミーティング」タブ・1to1の予定の一覧画面で共用
// メンバー同士の1to1（oneOnOneSessions）とは別の記録（bookings）なので、専用セクションで表示する。
// =============================================================
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, ChevronDown, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import type { BackFrom } from "@/lib/back-link";
import { PendingGuestInvitesList, type GuestInviteListItem } from "./_guest-invite-panel";
import { isOpenExternalBooking, type ExternalBooking } from "@/lib/oneonone-card";
import { useOneOnOneCards } from "./_oneonone-cards";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { useMemoDeleteNote } from "@/hooks/use-oneonone-memos";

function fmtDate(utcStr: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short",
  }).format(new Date(utcStr));
}

export function ExternalGuestOneOnOneSection() {
  const qc = useQueryClient();
  const location = useLocation();
  const { termExternalGuest } = useSettings();
  const memoNote = useMemoDeleteNote();
  const [showHistory, setShowHistory] = useState(false);
  const { renderBooking, modals } = useOneOnOneCards();
  // 予約詳細の「〇〇に戻る」に、この画面の名前を出す
  const from: BackFrom = location.pathname === "/scheduler/bookings"
    ? { path: "/scheduler/bookings", label: "1to1の予定", state: location.state }
    : { path: "/meetings?tab=oneonone", label: "ミーティング" };

  const { data, isLoading } = useQuery({
    queryKey: ["scheduler", "bookings"],
    queryFn: () => api.get<{ data: ExternalBooking[] }>("/scheduler/bookings"),
  });

  // まだ相手が候補を選んでいない・未確定の招待（日程が確定するまではbookingsに現れないため別途取得する）
  const { data: guestInvitesData, isLoading: guestInvitesLoading } = useQuery({
    queryKey: ["oneonone", "guest-invites"],
    queryFn: () => api.get<{ data: GuestInviteListItem[] }>("/oneonone/guest-invites"),
  });
  const pendingInvites = (guestInvitesData?.data ?? []).filter((i) => i.status === "pending" && i.inviteUrl);

  // 過去の記録の削除（相手への通知は送らない。終わった予定にキャンセルのメールが届かないようにする）
  const deleteHistoryMutation = useMutation({
    mutationFn: (bookingId: string) => api.delete(`/scheduler/bookings/${bookingId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] }),
  });

  // ゲスト招待経由の予約（内部の1to1セッションに紐づかないもの）はすべてここに表示する。
  // 招待した相手のメールアドレスが後から/たまたま既存メンバーと一致した場合でも、
  // oneOnOneSessionId が無い（＝メンバー同士の1to1一覧には出てこない）ため、
  // isExternalGuest で絞り込むと表示先を失ってしまう不具合があったため、絞り込みをやめた。
  const external = (data?.data ?? []).filter((b) => !b.oneOnOneSessionId);

  // 未決着のもの（実施時刻を過ぎて確認が必要なものを先に、そのあとは開催の早い順）
  const open = external
    .filter(isOpenExternalBooking)
    .sort((a, b) => new Date(a.startAtUtc).getTime() - new Date(b.startAtUtc).getTime());
  // 実施した1to1は、下の「1to1の記録」にまとめて表示する。ここに残すのは、実施していないもの（キャンセル・実施せず）だけ
  const notHeld = external
    .filter((b) => !isOpenExternalBooking(b) && (b.status === "cancelled" || (!b.externalContactId && b.guestFollowupOutcome === "not_held")))
    .sort((a, b) => new Date(b.startAtUtc).getTime() - new Date(a.startAtUtc).getTime());

  if (isLoading || guestInvitesLoading) return <>{modals}</>;
  if (open.length === 0 && notHeld.length === 0 && pendingInvites.length === 0) return <>{modals}</>;

  return (
    <div>
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-700)" }}>🌐 {termExternalGuest}との1to1</h2>
      <p className="text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
        {termExternalGuest}（会員ではない方）との1to1です。まだ日程が確定していない招待も含みます。
      </p>

      {pendingInvites.length > 0 && (
        <div className="mb-3">
          <PendingGuestInvitesList invites={pendingInvites} />
        </div>
      )}

      {open.length > 0 && (
        <div className="oneonone-grid mb-3">
          {open.map((b) => renderBooking(b))}
        </div>
      )}

      {notHeld.length > 0 && (
        <div>
          <button onClick={() => setShowHistory((v) => !v)}
            className="flex items-center gap-1 text-xs font-medium mb-2" style={{ color: "var(--color-ink-500)" }}>
            <ChevronDown size={13} style={{ transform: showHistory ? "rotate(180deg)" : undefined, transition: "transform 0.15s" }} />
            実施しなかった・キャンセルした予定（{notHeld.length}件）
          </button>
          {showHistory && (
            <div className="oneonone-grid">
              {notHeld.map((b) => (
                <div key={b.id} className="min-w-0 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
                  <div className="flex items-center">
                  <Link to={`/scheduler/bookings/${b.id}`} state={{ from }}
                    className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 transition active:opacity-80">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{b.guestName}さん</p>
                      <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
                        {fmtDate(b.startAtUtc)}
                        {b.status === "cancelled" ? "・キャンセル済み" : "・実施せず"}
                      </p>
                      {(b.relationships?.length || b.contactRelationships?.length) ? (
                        <p className="text-[11px] truncate" style={{ color: "var(--color-ink-400)" }}>
                          関係性：{[...new Set([...(b.relationships ?? []), ...(b.contactRelationships ?? [])])].join("・")}
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight size={14} style={{ color: "var(--color-ink-400)" }} />
                  </Link>
                  <button
                    onClick={() => { if (confirm(`この1to1記録を削除しますか？${memoNote("booking", b.id)}`)) deleteHistoryMutation.mutate(b.id); }}
                    disabled={deleteHistoryMutation.isPending}
                    className="p-2 mr-1 rounded-xl active:opacity-70 transition disabled:opacity-40"
                    style={{ color: "var(--color-ink-400)" }}
                    aria-label="削除"
                  >
                    <Trash2 size={14} />
                  </button>
                  </div>
                  <OneOnOneMemo kind="booking" refId={b.id} className="mx-3 mb-2" />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {modals}
    </div>
  );
}

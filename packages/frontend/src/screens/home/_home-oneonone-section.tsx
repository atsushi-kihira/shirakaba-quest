// =============================================================
// ホームの「もうすぐの予定」と「直近の1to1予約」
// 1to1は、ミーティング画面の「1to1ミーティング」タブと同じカード（編集・再調整・完了の記録ができる）で表示する
// =============================================================
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { useOneOnOneSessions, filterInFlightOneOnOne, type OneOnOneSession } from "@/hooks/use-oneonone-status";
import { useReminderNotices, type ReminderNotice } from "@/hooks/use-reminder-notices";
import { isOpenExternalBooking, type ExternalBooking } from "@/lib/oneonone-card";
import { useOneOnOneCards } from "../meetings/_oneonone-cards";

/** 「直近の1to1予約」にホームで並べる件数（残りは「すべて見る」で） */
const MAX_UPCOMING = 4;

// 自分がゲスト側（他のメンバーの公開予約ページから予約した）の予定は、相手の予約なので、確認ページへのリンクで出す
type UpcomingBooking = {
  id: string;
  startAtUtc: string;
  endAtUtc: string;
  cancellationToken: string;
  isHost: boolean;
  host: { id: string; name: string; emoji: string } | null;
  oneOnOneSessionId: string | null;
};

type UpcomingItem =
  | { kind: "session"; startsAt: number; urgent: boolean; session: OneOnOneSession }
  | { kind: "booking"; startsAt: number; urgent: boolean; booking: ExternalBooking }
  | { kind: "guestSide"; startsAt: number; urgent: boolean; booking: UpcomingBooking };

const epoch = (utc: string) => Math.floor(new Date(utc).getTime() / 1000);

export function HomeOneOnOneSection() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { notices, markRead } = useReminderNotices();
  const { data: sessionData } = useOneOnOneSessions();
  const { data: bookingData } = useQuery({
    queryKey: ["scheduler", "bookings"],
    queryFn: () => api.get<{ data: ExternalBooking[] }>("/scheduler/bookings"),
    enabled: !!user,
    staleTime: 30_000,
  });
  const { data: upcomingData } = useQuery({
    queryKey: ["scheduler", "bookings", "upcoming"],
    queryFn: () => api.get<{ data: UpcomingBooking[] }>("/scheduler/bookings/upcoming"),
    enabled: !!user,
    staleTime: 60_000,
  });
  const { renderSession, renderBooking, modals } = useOneOnOneCards();

  const sessions = filterInFlightOneOnOne(sessionData?.data ?? []);
  const external = (bookingData?.data ?? []).filter((b) => !b.oneOnOneSessionId && isOpenExternalBooking(b));

  // ---- もうすぐの予定（リマインド）。1to1はカードで、それ以外（ミーティングなど）は文章で出す ----
  const remindedSessionIds = new Set<string>();
  const remindedBookingIds = new Set<string>();
  const reminderItems = notices.map((n): ReactNode => {
    const notice = { title: n.title.replace(/^⏰\s*/, ""), onRead: () => markRead(n.id) };
    if (n.kind === "oneonone") {
      const session = sessions.find((s) => s.id === n.refId);
      if (session) {
        remindedSessionIds.add(session.id);
        return <div key={n.id} className="min-w-0">{renderSession(session, notice)}</div>;
      }
    }
    if (n.kind === "booking") {
      const booking = external.find((b) => b.id === n.refId);
      if (booking) {
        remindedBookingIds.add(booking.id);
        return <div key={n.id} className="min-w-0">{renderBooking(booking, notice)}</div>;
      }
    }
    return <PlainNotice key={n.id} notice={n} onRead={() => markRead(n.id)} onOpen={() => { markRead(n.id); if (n.linkPath) navigate(n.linkPath); }} />;
  });

  // ---- 直近の1to1予約 ----
  const nowSec = Math.floor(Date.now() / 1000);
  const items: UpcomingItem[] = [];
  for (const s of sessions) {
    const myDone = s.myRole === "requester" ? s.requesterCompletedAt : s.responderCompletedAt;
    const partnerDone = s.myRole === "requester" ? s.responderCompletedAt : s.requesterCompletedAt;
    // 自分が完了を記録済みのものは、もうやることがないので出さない
    if (myDone || remindedSessionIds.has(s.id)) continue;
    // 日時が未定のものは出さない（相手が先に完了したものは、完了の記録をお願いするために出す）
    if (!s.scheduledFor && !partnerDone) continue;
    items.push({ kind: "session", session: s, startsAt: s.scheduledFor ?? s.requestedAt, urgent: !!partnerDone });
  }
  for (const b of external) {
    // 終了時刻を過ぎた外部ゲストの予定は、下の「人脈に追加しませんか？」の欄で確認する
    if (remindedBookingIds.has(b.id) || epoch(b.endAtUtc) <= nowSec) continue;
    items.push({ kind: "booking", booking: b, startsAt: epoch(b.startAtUtc), urgent: false });
  }
  for (const b of upcomingData?.data ?? []) {
    if (b.isHost || b.oneOnOneSessionId) continue;
    items.push({ kind: "guestSide", booking: b, startsAt: epoch(b.startAtUtc), urgent: false });
  }
  items.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.startsAt - b.startsAt);
  const shownCount = Math.max(MAX_UPCOMING, items.filter((i) => i.urgent).length);
  const shown = items.slice(0, shownCount);
  const hasRemindedCards = remindedSessionIds.size + remindedBookingIds.size > 0;

  if (reminderItems.length === 0 && items.length === 0) return <>{modals}</>;

  return (
    <>
      <div className="space-y-5">
        {reminderItems.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-accent)" }}>
              ⏰ もうすぐの予定
            </h2>
            <div className="oneonone-grid">{reminderItems}</div>
          </section>
        )}

        {(items.length > 0 || hasRemindedCards) && (
          <section>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
                🤝 直近の1to1予約
              </h2>
              <Link to="/scheduler/bookings" state={{ from: { path: "/home", label: "ホーム" } }}
                className="text-xs" style={{ color: "var(--color-brand)" }}>
                すべて見る →
              </Link>
            </div>
            {shown.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>直近の予定は、上の「もうすぐの予定」に出ています。</p>
            ) : (
              <div className="oneonone-grid">
                {shown.map((i) =>
                  i.kind === "session" ? renderSession(i.session)
                  : i.kind === "booking" ? renderBooking(i.booking)
                  : <GuestSideCard key={i.booking.id} booking={i.booking} />
                )}
              </div>
            )}
            {items.length > shown.length && (
              <p className="text-xs mt-2 text-right" style={{ color: "var(--color-ink-400)" }}>
                ほか{items.length - shown.length}件は「すべて見る」で確認できます
              </p>
            )}
          </section>
        )}
      </div>
      {modals}
    </>
  );
}

function PlainNotice({ notice, onRead, onOpen }: { notice: ReminderNotice; onRead: () => void; onOpen: () => void }) {
  return (
    <div className="min-w-0 card-paper rounded-2xl pl-4 pr-2 py-3 flex items-center gap-2" style={{ borderLeft: "3px solid var(--color-accent)" }}>
      <button onClick={onOpen} className="flex-1 min-w-0 text-left active:opacity-80">
        <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>{notice.title.replace(/^⏰\s*/, "")}</p>
        <p className="text-xs mt-0.5 whitespace-pre-line break-all" style={{ color: "var(--color-ink-500)" }}>{notice.body}</p>
      </button>
      <button
        onClick={onRead}
        aria-label="確認した（この通知を閉じる）"
        className="p-2 rounded-full shrink-0 active:opacity-70"
        style={{ color: "var(--color-ink-400)" }}
      >
        <X size={16} />
      </button>
    </div>
  );
}

function GuestSideCard({ booking }: { booking: UpcomingBooking }) {
  const range = `${new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit",
  }).format(new Date(booking.startAtUtc))}〜${new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit",
  }).format(new Date(booking.endAtUtc))}`;
  return (
    <Link to={`/book/confirmation/${booking.cancellationToken}`}
      className="min-w-0 flex items-center gap-3 px-3 py-2.5 rounded-2xl transition active:opacity-80"
      style={{ background: "rgba(212,160,59,0.1)" }}>
      <span className="w-8 h-8 rounded-xl flex items-center justify-center text-lg shrink-0 bg-stone-200">
        {booking.host?.emoji ?? "👤"}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{booking.host?.name ?? "相手"}さん</p>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>あなたが予約した予定 ・ タップして確認・キャンセル</p>
        <p className="text-xs mt-0.5 font-medium" style={{ color: "var(--color-success)" }}>📅 確定日時: {range}</p>
      </div>
      <ChevronRight size={16} className="shrink-0" style={{ color: "var(--color-ink-400)" }} />
    </Link>
  );
}

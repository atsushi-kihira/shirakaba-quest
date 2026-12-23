// SC-06 予約詳細画面（ホスト向け）
import { GuestContactMatch, GuestContactName } from "@/components/guest-contact-link";
import { RelationshipEditor } from "@/components/relationship-picker";
import { Link, useParams } from "react-router-dom";
import { useBackLink } from "@/lib/back-link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, ArrowLeft, Video, Mail, AlertTriangle, CheckCircle } from "lucide-react";
import { useState } from "react";
import { request, ApiError } from "@/lib/api";
import { AddContactFromBookingModal } from "@/components/add-contact-from-booking-modal";

type Booking = {
  id: string;
  guestName: string;
  guestEmail: string;
  guestMessage: string | null;
  guestCompany: string | null;
  relationships?: string[];
  contactId?: string | null;
  contactVia?: "registered" | "chosen" | "email" | null;
  contactRelationships?: string[];
  guestMemberId: string | null;
  oneOnOneSessionId: string | null;
  isExternalGuest: boolean;
  /** 紐づくメンバー同士の1to1が完了しているか */
  oneOnOneCompleted?: boolean;
  externalContactId: string | null;
  guestFollowupDismissedAt: string | null;
  guestFollowupOutcome: "not_held" | "no_add" | null;
  startAtUtc: string;
  endAtUtc: string;
  timezone: string;
  status: string;
  conferenceType: string;
  conferenceUrl: string | null;
  conferenceMetaJson: string | null;
  cancellationReason: string | null;
  events: { eventType: string; actorKind: string; occurredAt: string }[];
};

function formatDate(utcStr: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric", month: "long", day: "numeric",
    weekday: "long", hour: "2-digit", minute: "2-digit",
  }).format(new Date(utcStr));
}

export function SchedulerBookingDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const back = useBackLink({ path: "/home", label: "ホーム" });
  const queryClient = useQueryClient();
  const [cancelReason, setCancelReason] = useState("");
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddContact, setShowAddContact] = useState(false);

  const { data, isLoading } = useQuery<{ data: Booking }>({
    queryKey: ["scheduler", "bookings", id],
    queryFn: () => request(`/scheduler/bookings/${id}`),
    enabled: !!id,
  });

  const booking = data?.data;

  const cancelMutation = useMutation({
    mutationFn: () =>
      request(`/scheduler/bookings/${id}/cancel`, {
        method: "POST",
        body: { reason: cancelReason || undefined },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["scheduler", "bookings"] });
      setShowCancelConfirm(false);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "キャンセルに失敗しました"),
  });

  const dismissFollowupMutation = useMutation({
    mutationFn: (outcome: "not_held" | "no_add") =>
      request(`/scheduler/bookings/${id}/dismiss-followup`, { method: "PATCH", body: { outcome } }),
    onSuccess: () => {
      setError(null);
      return queryClient.invalidateQueries({ queryKey: ["scheduler", "bookings"] });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "記録できませんでした。時間をおいて、もう一度お試しください。"),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="animate-spin" style={{ color: "var(--color-ink-400)" }} />
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="max-w-lg mx-auto px-4 py-6">
        <p style={{ color: "var(--color-ink-500)" }}>予約が見つかりません</p>
      </div>
    );
  }

  const isCancelled = booking.status === "cancelled";
  const notHeld = !booking.externalContactId && booking.guestFollowupOutcome === "not_held";
  // 「完了・今回は追加しない」または人脈に追加した、または1to1が完了した（= 実施して、完了の記録が終わっている）
  const isDone = !!booking.oneOnOneCompleted || !!booking.externalContactId || (!!booking.guestFollowupDismissedAt && !notHeld);
  const isPast = new Date(booking.endAtUtc).getTime() <= Date.now();
  // キャンセルできるのは、これから実施する予定だけ（終わった予定をキャンセルすると、相手にキャンセルのメールが届いてしまう）
  const canCancel = !isCancelled && !isDone && !notHeld && !isPast;
  const statusLabel = isCancelled ? "キャンセル済み" : isDone ? "完了" : notHeld ? "実施せず" : "確定";

  return (
    <div className="max-w-lg mx-auto px-4 py-6">
      <button
        onClick={back.goBack}
        className="flex items-center gap-1.5 text-sm mb-6"
        style={{ color: "var(--color-ink-500)" }}
      >
        <ArrowLeft size={16} />
        {back.label}に戻る
      </button>

      <div className="flex items-center gap-2 mb-6">
        <h1 className="text-xl font-bold" style={{ color: "var(--color-ink-900)" }}>
          予約詳細
        </h1>
        <span
          className="text-xs px-2 py-0.5 rounded-full font-medium"
          style={{
            background: isCancelled ? "rgba(181,56,75,0.1)" : "rgba(90,140,92,0.1)",
            color: isCancelled ? "var(--color-brand)" : "var(--color-success)",
          }}
        >
          {statusLabel}
        </span>
      </div>

      {error && (
        <div className="p-3 rounded-xl mb-4 text-sm"
          style={{ background: "rgba(181,56,75,0.1)", color: "var(--color-brand)" }}>
          {error}
        </div>
      )}

      {/* 基本情報 */}
      <div className="space-y-3 mb-6">
        <InfoRow label="日時">
          <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>
            {formatDate(booking.startAtUtc)}
          </p>
        </InfoRow>

        <InfoRow label="ゲスト">
          <GuestContactMatch name={booking.status === "cancelled" ? "" : booking.guestName} contactId={booking.contactId} contactVia={booking.contactVia} endpoint={`/scheduler/bookings/${booking.id}/contact`}>
            {(matchButton) => (
              <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>
                <GuestContactName name={booking.guestName} contactId={booking.contactId} />
                {matchButton && <span className="ml-2">{matchButton}</span>}
              </p>
            )}
          </GuestContactMatch>
          <a href={`mailto:${booking.guestEmail}`}
            className="text-xs flex items-center gap-1 mt-0.5"
            style={{ color: "var(--color-brand)" }}>
            <Mail size={11} />
            {booking.guestEmail}
          </a>
        </InfoRow>

        <InfoRow label="関係性">
          <RelationshipEditor value={booking.relationships} contactValue={booking.contactRelationships} endpoint={`/scheduler/bookings/${booking.id}/relationships`} hideLabel />
        </InfoRow>

        {booking.guestMessage && (
          <InfoRow label="メッセージ">
            <p className="text-sm" style={{ color: "var(--color-ink-700)" }}>
              {booking.guestMessage}
            </p>
          </InfoRow>
        )}

        <InfoRow label="会議">
          {booking.conferenceUrl ? (
            <a
              href={booking.conferenceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-sm font-medium"
              style={{ color: "var(--color-success)" }}
            >
              <Video size={14} />
              {booking.conferenceType === "google_meet" ? "Google Meet で参加" : "会議に参加"}
            </a>
          ) : (
            <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>
              会議URLは別途ご連絡ください
            </p>
          )}
        </InfoRow>

        {isCancelled && booking.cancellationReason && (
          <InfoRow label="キャンセル理由">
            <p className="text-sm" style={{ color: "var(--color-ink-700)" }}>
              {booking.cancellationReason}
            </p>
          </InfoRow>
        )}
      </div>

      {/* 外部ゲスト（非会員）1to1の完了報告・人脈登録 */}
      {!isCancelled && booking.isExternalGuest && (
        <div className="mb-6">
          {booking.externalContactId ? (
            <div className="rounded-xl p-4 flex items-center gap-2"
              style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.25)" }}>
              <CheckCircle size={16} style={{ color: "var(--color-success)" }} />
              <p className="text-sm flex-1" style={{ color: "var(--color-ink-700)" }}>外部人脈として登録済みです</p>
              <Link to="/members?tab=contacts" className="text-xs font-medium underline underline-offset-2"
                style={{ color: "var(--color-success)" }}>
                外部人脈を見る
              </Link>
            </div>
          ) : booking.guestFollowupDismissedAt ? (
            <div className="rounded-xl p-4" style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.25)" }}>
              <p className="text-sm font-medium flex items-center gap-2" style={{ color: "var(--color-ink-800)" }}>
                <CheckCircle size={16} className="shrink-0" style={{ color: "var(--color-success)" }} />
                {notHeld ? "「実施せず」として記録しています" : "1to1は完了しています（人脈には追加していません）"}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button onClick={() => setShowAddContact(true)}
                  className="px-3 py-2 rounded-xl text-xs font-medium"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                  人脈に追加する
                </button>
                {notHeld && (
                  <button onClick={() => dismissFollowupMutation.mutate("no_add")}
                    disabled={dismissFollowupMutation.isPending}
                    className="px-3 py-2 rounded-xl text-xs font-medium disabled:opacity-50"
                    style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                    実施した（人脈には追加しない）に直す
                  </button>
                )}
              </div>
            </div>
          ) : !isPast ? (
            <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
              1to1の実施後、こちらから完了の報告・外部人脈への登録ができます。
            </p>
          ) : (
            <div className="rounded-xl p-4" style={{ background: "rgba(181,56,75,0.06)", border: "1px solid rgba(181,56,75,0.2)" }}>
              <p className="text-sm font-medium mb-3" style={{ color: "var(--color-ink-800)" }}>
                実施予定時刻を過ぎています。1to1は完了しましたか？
              </p>
              <div className="space-y-2">
                <button onClick={() => setShowAddContact(true)}
                  className="w-full py-2.5 rounded-xl text-sm font-medium text-white"
                  style={{ background: "var(--color-brand)" }}>
                  完了・人脈に追加する
                </button>
                <div className="flex gap-2">
                  <button onClick={() => dismissFollowupMutation.mutate("not_held")}
                    disabled={dismissFollowupMutation.isPending}
                    className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50"
                    style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                    実施せず
                  </button>
                  <button onClick={() => dismissFollowupMutation.mutate("no_add")}
                    disabled={dismissFollowupMutation.isPending}
                    className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50"
                    style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                    完了・今回は追加しない
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* キャンセルボタン（これから実施する予定にだけ出す） */}
      {canCancel && (
        <>
          {!showCancelConfirm ? (
            <button
              onClick={() => setShowCancelConfirm(true)}
              className="flex items-center gap-2 text-sm px-4 py-2 rounded-xl border"
              style={{ borderColor: "var(--color-paper-400)", color: "var(--color-ink-500)" }}
            >
              <AlertTriangle size={14} />
              この予約をキャンセルする
            </button>
          ) : (
            <div className="rounded-xl p-4" style={{ background: "rgba(181,56,75,0.06)", border: "1px solid rgba(181,56,75,0.2)" }}>
              <p className="text-sm font-bold mb-3" style={{ color: "var(--color-brand)" }}>
                ⚠️ キャンセルの確認
              </p>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-600)" }}>
                キャンセルするとゲストにメールが送られます。
              </p>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="キャンセル理由（任意）"
                className="w-full px-3 py-2 rounded-lg text-sm border resize-none mb-3"
                style={{ borderColor: "var(--color-paper-300)" }}
                rows={2}
              />
              <div className="flex gap-2">
                <button
                  onClick={() => setShowCancelConfirm(false)}
                  className="flex-1 py-2 rounded-xl text-sm border"
                  style={{ borderColor: "var(--color-paper-300)", color: "var(--color-ink-600)" }}
                >
                  戻る
                </button>
                <button
                  onClick={() => cancelMutation.mutate()}
                  disabled={cancelMutation.isPending}
                  className="flex-1 py-2 rounded-xl text-sm font-bold text-white"
                  style={{ background: "var(--color-brand)" }}
                >
                  {cancelMutation.isPending ? "キャンセル中..." : "キャンセルする"}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {showAddContact && (
        <AddContactFromBookingModal
          bookingId={booking.id}
          guestName={booking.guestName}
          guestCompany={booking.guestCompany}
          onClose={() => setShowAddContact(false)}
        />
      )}
    </div>
  );
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl p-4" style={{ background: "var(--color-paper-50)", border: "1px solid var(--color-paper-200)" }}>
      <p className="text-xs font-medium mb-1" style={{ color: "var(--color-ink-500)" }}>{label}</p>
      {children}
    </div>
  );
}

// =============================================================
// 1to1の予定カード（メンバー同士・外部ゲスト）
// ミーティング画面の「1to1ミーティング」タブ、ホームの「直近の1to1予約」「もうすぐの予定」、
// 1to1の予定の一覧画面で、同じカード（同じ情報・同じ操作）を使う
// =============================================================
import { GuestContactMatch, GuestContactName } from "@/components/guest-contact-link";
import { RelationshipEditor } from "@/components/relationship-picker";
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2, Loader2, Check, X, Calendar, CheckCircle, Clock, Pencil } from "lucide-react";
import { api } from "@/lib/api";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateISO, fmtDateTimeFull, fmtTime, isToday } from "@/lib/date";
import type { OneOnOneSession } from "@/hooks/use-oneonone-status";
import { canReselectSchedule } from "@/lib/oneonone-reselect";
import { AutoSchedulerShareLinkPanel } from "@/components/scheduler-share-link-panel";
import { OneOnOneDmMessage } from "@/components/oneonone-dm-message";
import { SelectedCommentNote } from "@/components/response-comment";
import { ConferenceUrlRow } from "@/components/conference-url-row";
import { AddContactFromBookingModal } from "@/components/add-contact-from-booking-modal";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { useMemoDeleteNote } from "@/hooks/use-oneonone-memos";
import { CompleteOneOnOneModal } from "./_complete-oneonone-modal";
import { EditOneOnOneScheduleModal } from "./_edit-oneonone-schedule-modal";
import { EditBookingScheduleModal } from "./_edit-booking-schedule-modal";
import { CandidateSelectionPanel } from "./_candidate-selection-panel";
import { ReselectScheduleButton } from "./_reselect-schedule-button";
import { FindCommonSlotButton } from "./_find-common-slot-button";
import { ResponseUrlCopyRow } from "./_response-url-copy-row";
import { NoticeHeader, TodayBadge } from "./_oneonone-card-parts";
import type { CardNotice, ExternalBooking } from "@/lib/oneonone-card";

// 「確定日時」表示用：日付＋曜日＋開始〜終了時刻（例: 9月4日(金) 17:30〜18:30）
function fmtBookingRange(startUtc: string, endUtc: string): string {
  const start = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short",
    hour: "2-digit", minute: "2-digit",
  }).format(new Date(startUtc));
  const end = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit",
  }).format(new Date(endUtc));
  return `${start}〜${end}`;
}

function fmtBookingDate(utcStr: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short",
  }).format(new Date(utcStr));
}

// 「申込日」表示用（メンバー向けの表示と揃える。例: 2026/9/2）
function fmtCreatedDate(utcStr: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric",
  }).format(new Date(utcStr));
}

/**
 * カードを描く関数と、カードから開くダイアログを返す。
 * modals は、カードが一覧から消えても（完了した直後など）閉じないよう、呼び出し側で常に描画する
 */
export function useOneOnOneCards(): {
  renderSession: (s: OneOnOneSession, notice?: CardNotice) => ReactNode;
  renderBooking: (b: ExternalBooking, notice?: CardNotice) => ReactNode;
  modals: ReactNode;
} {
  const qc = useQueryClient();
  const tz = useTimezone();
  const memoNote = useMemoDeleteNote();
  const [completingSession, setCompletingSession] = useState<OneOnOneSession | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<OneOnOneSession | null>(null);
  const [addContactTarget, setAddContactTarget] = useState<ExternalBooking | null>(null);
  const [editingBooking, setEditingBooking] = useState<ExternalBooking | null>(null);
  // 「1to1 完了を記録する」ボタンで、実施時刻を待たずに手動で完了確認（人脈追加確認）へ進めた予約
  const [manuallyCompleted, setManuallyCompleted] = useState<Set<string>>(new Set());

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["oneonone"] });
    qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] });
    qc.invalidateQueries({ queryKey: ["members"] });
    qc.invalidateQueries({ queryKey: ["ranking", "me"] });
    qc.invalidateQueries({ queryKey: ["reminders"] });
    qc.invalidateQueries({ queryKey: ["oneonone-memos"] });
  };

  const rejectMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/oneonone/${id}/reject`),
    onSuccess: invalidate,
  });
  const completeMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/oneonone/${id}/complete`),
    onSuccess: invalidate,
  });
  const removeSessionMutation = useMutation({
    mutationFn: async (s: OneOnOneSession) => {
      // pending かつ自分が responder の場合は「断る」、それ以外は「キャンセル」してから削除する
      if (s.status === "pending" && s.myRole === "responder") {
        await api.patch(`/oneonone/${s.id}/reject`);
      } else {
        await api.patch(`/oneonone/${s.id}/cancel`);
      }
      await api.delete(`/oneonone/${s.id}`);
    },
    onSuccess: invalidate,
  });
  const dismissMutation = useMutation({
    mutationFn: ({ bookingId, outcome }: { bookingId: string; outcome: "not_held" | "no_add" }) =>
      api.patch(`/scheduler/bookings/${bookingId}/dismiss-followup`, { outcome }),
    onSuccess: invalidate,
  });
  // 招待した相手が、実は（あるいはその後）メンバーになっていた場合に、「メンバーとの1to1」へ移動する
  const linkToMemberMutation = useMutation({
    mutationFn: (bookingId: string) => api.post(`/scheduler/bookings/${bookingId}/link-to-member`, {}),
    onSuccess: invalidate,
  });
  // メンバー同士の1to1と同様、確定済みの予定は先にキャンセル（ゲストへの通知・カレンダー整理）してから記録を削除する
  const removeBookingMutation = useMutation({
    mutationFn: async (b: ExternalBooking) => {
      if (b.status === "confirmed") await api.post(`/scheduler/bookings/${b.id}/cancel`);
      await api.delete(`/scheduler/bookings/${b.id}`);
    },
    onSuccess: invalidate,
  });

  function renderSession(s: OneOnOneSession, notice?: CardNotice): ReactNode {
    const isPendingForMe = s.status === "pending" && s.myRole === "responder";
    const iAmResponder = s.myRole === "responder";
    const iAmRequester = s.myRole === "requester";
    const hasCandidatesToPick = s.arrangementMethod === "candidates" && !s.selectedCandidateSlotId && (s.candidates?.length ?? 0) > 0;
    const statusLabel = s.status === "pending"
      ? (s.myRole === "requester" ? "📨 相手の承諾待ち" : "📨 あなたの承諾待ち")
      : s.scheduledFor ? "🤝 進行中（完了待ち）" : "🔄 日程を調整中";
    const myCompleted = s.myRole === "requester" ? s.requesterCompletedAt : s.responderCompletedAt;
    const partnerCompleted = s.myRole === "requester" ? s.responderCompletedAt : s.requesterCompletedAt;

    return (
      <div key={s.id} className="min-w-0 px-3 py-2.5 rounded-2xl"
        style={{ background: "rgba(212,160,59,0.1)", border: notice ? "1.5px solid var(--color-accent)" : undefined }}>
        {notice && <NoticeHeader notice={notice} />}
        <div className="flex items-center gap-3">
          <span className={`w-8 h-8 rounded-xl flex items-center justify-center text-lg shrink-0 ${s.partner?.bgColor ?? "bg-stone-200"}`}>
            {s.partner?.emoji ?? "🙂"}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>
              {s.partner?.name ?? "（メンバー情報なし）"}
            </p>
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              {statusLabel} ・ {fmtDateISO(s.requestedAt, tz)}申込
            </p>
            {s.scheduledFor ? (
              <>
                <p className="text-xs mt-0.5 font-medium" style={{ color: "var(--color-success)" }}>
                  {isToday(s.scheduledFor, tz) && <TodayBadge />}
                  📅 確定日時: {fmtDateTimeFull(s.scheduledFor, tz)}
                  {s.scheduledForEndUtc && `〜${fmtTime(s.scheduledForEndUtc, tz)}`}
                </p>
                {s.conferenceUrl && <ConferenceUrlRow url={s.conferenceUrl} className="mt-1" />}
                {s.selectedComment && (
                  <SelectedCommentNote comment={s.selectedComment} fromName={s.myRole === "requester" ? s.partner?.name ?? "相手" : null} className="mt-1.5" />
                )}
                <button
                  onClick={() => setEditingSchedule(s)}
                  className="text-xs mt-1 flex items-center gap-1"
                  style={{ color: "var(--color-ink-400)" }}
                >
                  <Pencil size={11} />
                  日時・会議URLを編集
                </button>
                {canReselectSchedule(s) && (
                  <ReselectScheduleButton sessionId={s.id} partnerName={s.partner?.name} className="mt-2" />
                )}
              </>
            ) : (
              <button
                onClick={() => setEditingSchedule(s)}
                className="mt-1.5 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium"
                style={{ background: "rgba(212,160,59,0.18)", color: "var(--color-ink-700)", border: "1px solid rgba(212,160,59,0.4)" }}
              >
                <Pencil size={12} />
                日時・会議URLを入力する（別途調整済みの場合）
              </button>
            )}
          </div>
          <button
            onClick={() => { if (confirm(`この1to1申込を取り消して削除しますか？${memoNote("session", s.id)}`)) removeSessionMutation.mutate(s); }}
            disabled={removeSessionMutation.isPending}
            className="p-2 rounded-xl active:opacity-70 transition disabled:opacity-40"
            style={{ color: "var(--color-ink-400)" }}
            aria-label="削除"
          >
            <Trash2 size={14} />
          </button>
        </div>

        <OneOnOneMemo kind="session" refId={s.id} className="mt-2" />

        {/* 日時が未定なら、二人の空き時間から決められる */}
        <FindCommonSlotButton session={s} className="mt-2.5" />

        {/* 候補日提示方式：まだ選んでいなければ候補から選ぶパネルを表示する */}
        {iAmResponder && hasCandidatesToPick && !s.scheduledFor && (
          <CandidateSelectionPanel sessionId={s.id} candidates={s.candidates!} availableConferenceTypes={s.availableConferenceTypes} onConfirmed={invalidate} />
        )}

        {/* 公開予約URL方式の予約リンク：自分が回答者の間はずっと表示する（承諾後も日程調整に使えるように） */}
        {iAmResponder && s.arrangementMethod !== "candidates" && s.requesterSchedulerUrl && !s.scheduledFor && (
          <div className="mt-2.5">
            <a
              href={s.requesterSchedulerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 py-2 rounded-2xl text-sm font-medium"
              style={{ background: "rgba(90,140,92,0.1)", color: "var(--color-success)", border: "1px solid rgba(90,140,92,0.25)" }}
            >
              <Calendar size={14} />
              {s.partner?.name ?? "相手"}さんの予約ページで日程を選ぶ
            </a>
          </div>
        )}

        {/* 自分の申込で相手の承諾待ちの場合：あなたの予約URLを共有できるようにする（公開予約URL方式・日程未確定の間のみ） */}
        {iAmRequester && s.arrangementMethod !== "candidates" && s.status === "pending" && !s.scheduledFor && (
          <div className="mt-2.5 p-3 rounded-2xl" style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.2)" }}>
            <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-success)" }}>
              📅 あなたの予約URL（{s.partner?.name ?? "相手"}さんに直接共有できます）
            </p>
            <AutoSchedulerShareLinkPanel />
            {s.requesterSchedulerUrl && (
              <div className="mt-2 pt-2" style={{ borderTop: "1px solid rgba(90,140,92,0.2)" }}>
                <OneOnOneDmMessage partnerName={s.partner?.name} url={s.requesterSchedulerUrl} note={s.customNote} />
              </div>
            )}
          </div>
        )}

        {/* 候補日提示方式で、自分の申込で相手がまだ選んでいない場合：提示した候補日を確認できるようにする */}
        {iAmRequester && hasCandidatesToPick && (
          <div className="mt-2.5 p-3 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
            <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>
              🗓 提示した候補日（{s.partner?.name ?? "相手"}さんの選択待ち）
            </p>
            <div className="space-y-1">
              {s.candidates!.map((c) => (
                <p key={c.id} className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                  ・{fmtDateTimeFull(c.startAt, tz)}〜{fmtTime(c.endAt, tz)}
                </p>
              ))}
            </div>
            {s.responseUrl && <ResponseUrlCopyRow url={s.responseUrl} partnerName={s.partner?.name} note={s.customNote} />}
          </div>
        )}

        {/* 相手からの申込でまだ日程未確定の場合：辞退のみ（承認という操作は廃止済み） */}
        {isPendingForMe && (
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => rejectMutation.mutate(s.id)}
              disabled={rejectMutation.isPending}
              className="flex-1 py-2 rounded-2xl text-sm font-medium flex items-center justify-center gap-1"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
            >
              <X size={14} />
              辞退する
            </button>
          </div>
        )}

        {/* 完了ボタン・お互いの完了状況（相手がまだ承諾していなくても、実際に1to1をしてしまうことはあるため表示する） */}
        {(s.status === "accepted" || s.status === "pending") && (
          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs">
              {myCompleted ? (
                <><CheckCircle size={12} style={{ color: "var(--color-success)" }} /><span style={{ color: "var(--color-success)" }}>あなたは完了済み</span></>
              ) : (
                <><Clock size={12} style={{ color: "var(--color-ink-400)" }} /><span style={{ color: "var(--color-ink-500)" }}>あなたはまだ未完了</span></>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              {partnerCompleted ? (
                <><CheckCircle size={12} style={{ color: "var(--color-success)" }} /><span style={{ color: "var(--color-success)" }}>{s.partner?.name ?? "相手"}さんは完了済み</span></>
              ) : (
                <><Clock size={12} style={{ color: "var(--color-ink-400)" }} /><span style={{ color: "var(--color-ink-500)" }}>{s.partner?.name ?? "相手"}さんはまだ未完了</span></>
              )}
            </div>
            {!myCompleted && (
              <button
                onClick={() => {
                  if (s.partner) setCompletingSession(s);
                  else completeMutation.mutate(s.id);
                }}
                disabled={completeMutation.isPending}
                className="w-full mt-1 py-2.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
                style={{ background: "var(--color-brand)" }}
              >
                {completeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                1to1 完了を記録する
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderBooking(b: ExternalBooking, notice?: CardNotice): ReactNode {
    const ended = new Date(b.endAtUtc).getTime() <= Date.now();
    const needsAction = ended || manuallyCompleted.has(b.id);
    const linkToMemberButton = !b.isExternalGuest && (
      <button onClick={() => linkToMemberMutation.mutate(b.id)}
        disabled={linkToMemberMutation.isPending}
        className="w-full mt-2 py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
        style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
        {b.guestName}さんはメンバーです・メンバーとの1to1に移動する
      </button>
    );
    const errorNote = dismissMutation.isError && dismissMutation.variables?.bookingId === b.id && (
      <p className="text-xs px-3 py-2 rounded-xl mt-2" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
        記録できませんでした。画面を開き直して、もう一度お試しください。
      </p>
    );

    if (needsAction) {
      return (
        <div key={b.id} className="min-w-0 px-3 py-2.5 rounded-2xl"
          style={{ background: "rgba(181,56,75,0.08)", border: notice ? "1.5px solid var(--color-accent)" : undefined }}>
          {notice && <NoticeHeader notice={notice} />}
          <GuestContactMatch name={b.guestName} contactId={b.contactId} contactVia={b.contactVia} endpoint={`/scheduler/bookings/${b.id}/contact`}>
            {(matchButton) => (
              <>
                <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>
                  <GuestContactName name={b.guestName} contactId={b.contactId} />さん（{fmtBookingDate(b.startAtUtc)}）
                  {matchButton}
                </p>
                <p className="text-xs" style={{ color: "var(--color-brand)" }}>
                  {ended ? "実施予定時刻を過ぎています。1to1は完了しましたか？" : "1to1は完了しましたか？"}
                </p>
              </>
            )}
          </GuestContactMatch>
          <RelationshipEditor value={b.relationships} contactValue={b.contactRelationships} endpoint={`/scheduler/bookings/${b.id}/relationships`} />
          <OneOnOneMemo kind="booking" refId={b.id} className="mt-2" />
          {linkToMemberButton}
          <div className="space-y-1.5 mt-2">
            <button onClick={() => setAddContactTarget(b)}
              className="w-full py-2 rounded-2xl text-xs font-medium text-white"
              style={{ background: "var(--color-brand)" }}>
              完了・人脈に追加する
            </button>
            <div className="flex gap-2">
              <button onClick={() => dismissMutation.mutate({ bookingId: b.id, outcome: "not_held" })}
                disabled={dismissMutation.isPending}
                className="flex-1 py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                実施せず
              </button>
              <button onClick={() => dismissMutation.mutate({ bookingId: b.id, outcome: "no_add" })}
                disabled={dismissMutation.isPending}
                className="flex-1 py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                完了・今回は追加しない
              </button>
            </div>
          </div>
          {errorNote}
        </div>
      );
    }

    return (
      <div key={b.id} className="min-w-0 px-3 py-2.5 rounded-2xl"
        style={{ background: "rgba(212,160,59,0.1)", border: notice ? "1.5px solid var(--color-accent)" : undefined }}>
        {notice && <NoticeHeader notice={notice} />}
        <GuestContactMatch name={b.guestName} contactId={b.contactId} contactVia={b.contactVia} endpoint={`/scheduler/bookings/${b.id}/contact`}>
          {(matchButton) => (
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl flex items-center justify-center text-lg shrink-0 bg-stone-200">
                🙂
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-sm font-medium truncate min-w-0" style={{ color: "var(--color-ink-800)" }}>
                    <GuestContactName name={b.guestName} contactId={b.contactId} />さん
                  </p>
                  {matchButton}
                </div>
                <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                  🤝 進行中（完了待ち） ・ {fmtCreatedDate(b.createdAt)}申込
                </p>
                <p className="text-xs mt-0.5 font-medium" style={{ color: "var(--color-success)" }}>
                  {isToday(Math.floor(new Date(b.startAtUtc).getTime() / 1000), tz) && <TodayBadge />}
                  📅 確定日時: {fmtBookingRange(b.startAtUtc, b.endAtUtc)}
                </p>
                {b.conferenceUrl && <ConferenceUrlRow url={b.conferenceUrl} className="mt-1" />}
                <button
                  onClick={() => setEditingBooking(b)}
                  className="text-xs mt-1 flex items-center gap-1"
                  style={{ color: "var(--color-ink-400)" }}
                >
                  <Pencil size={11} />
                  日時・会議URLを編集
                </button>
              </div>
              <button
                onClick={() => { if (confirm(`この1to1予定を削除しますか？${memoNote("booking", b.id)}`)) removeBookingMutation.mutate(b); }}
                disabled={removeBookingMutation.isPending}
                className="p-2 rounded-xl active:opacity-70 transition disabled:opacity-40"
                style={{ color: "var(--color-ink-400)" }}
                aria-label="削除"
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </GuestContactMatch>
        <RelationshipEditor value={b.relationships} contactValue={b.contactRelationships} endpoint={`/scheduler/bookings/${b.id}/relationships`} />
        <OneOnOneMemo kind="booking" refId={b.id} className="mt-2" />
        {linkToMemberButton}
        <button
          onClick={() => setManuallyCompleted((prev) => new Set(prev).add(b.id))}
          className="w-full mt-2 py-2.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2"
          style={{ background: "var(--color-brand)" }}
        >
          <Check size={14} />
          1to1 完了を記録する
        </button>
      </div>
    );
  }

  const modals = (
    <>
      {completingSession && completingSession.partner && (
        <CompleteOneOnOneModal
          sessionId={completingSession.id}
          partnerId={completingSession.partner.id}
          partnerName={completingSession.partner.name}
          onClose={() => { setCompletingSession(null); invalidate(); }}
        />
      )}
      {editingSchedule && (
        <EditOneOnOneScheduleModal
          sessionId={editingSchedule.id}
          currentScheduledFor={editingSchedule.scheduledFor}
          currentConferenceUrl={editingSchedule.conferenceUrl ?? null}
          onClose={() => setEditingSchedule(null)}
        />
      )}
      {addContactTarget && (
        <AddContactFromBookingModal
          bookingId={addContactTarget.id}
          guestName={addContactTarget.guestName}
          guestCompany={addContactTarget.guestCompany}
          onClose={() => setAddContactTarget(null)}
        />
      )}
      {editingBooking && (
        <EditBookingScheduleModal
          bookingId={editingBooking.id}
          currentStartAtUtc={editingBooking.startAtUtc}
          currentEndAtUtc={editingBooking.endAtUtc}
          currentConferenceUrl={editingBooking.conferenceUrl}
          onClose={() => setEditingBooking(null)}
        />
      )}
    </>
  );

  return { renderSession, renderBooking, modals };
}

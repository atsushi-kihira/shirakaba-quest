// SC-06 1to1の詳細画面（外部の方との予約。ホスト向け）
// カレンダー・ホーム・ミーティング画面などから開く。メンバー同士の1to1の詳細画面と、同じ作りにそろえている
import { useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle, Loader2, Mail, Pencil, Video } from "lucide-react";
import { api, request, ApiError } from "@/lib/api";
import { useBackLink } from "@/lib/back-link";
import { ContactCandidates, GuestContactMatch, GuestContactName } from "@/components/guest-contact-link";
import { useFreshOwnContacts } from "@/hooks/use-fresh-own-contacts";
import { filterSameName } from "@/hooks/use-same-name-contacts";
import { RelationshipEditor } from "@/components/relationship-picker";
import { AddContactFromBookingModal } from "@/components/add-contact-from-booking-modal";
import { ConferenceUrlRow } from "@/components/conference-url-row";
import { EventReminderSetting } from "@/components/reminder-settings";
import { ProfileSheetCard } from "@/components/profile-sheet/profile-sheet-card";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { OneOnOneHistory } from "@/components/oneonone-history";
import { DetailCard, DetailRow, DetailScreen } from "@/components/oneonone-detail-layout";
import { EditBookingScheduleModal } from "@/screens/meetings/_edit-booking-schedule-modal";
import { VISIBILITY_LABEL } from "@/screens/members/contact-visibility";
import type { Contact } from "@/screens/members/_external-contacts-tab";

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

function jst(utcStr: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", ...options }).format(new Date(utcStr));
}

/** 今日から何日後か（日本の日付で数える） */
function daysUntil(utcStr: string): number {
  const day = (d: Date): number => Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(d));
  return Math.round((day(new Date(utcStr)) - day(new Date())) / 86_400_000);
}

const subtleButton = { background: "var(--color-paper-200)", color: "var(--color-ink-700)" };

export function SchedulerBookingDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const back = useBackLink({ path: "/home", label: "ホーム" });
  const queryClient = useQueryClient();
  const [cancelReason, setCancelReason] = useState("");
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAddContact, setShowAddContact] = useState(false);
  const [showEdit, setShowEdit] = useState(false);

  const { data, isLoading } = useQuery<{ data: Booking }>({
    queryKey: ["scheduler", "bookings", id],
    queryFn: () => request(`/scheduler/bookings/${id}`),
    enabled: !!id,
  });
  const booking = data?.data;

  const { data: contactsData } = useQuery({
    queryKey: ["collab", "contacts"],
    queryFn: () => api.get<{ data: Contact[] }>("/collab/contacts"),
    enabled: !!booking?.contactId,
  });
  const contact = contactsData?.data.find((c) => c.id === booking?.contactId);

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

  // 招待した相手がメンバーだった場合に、「メンバーとの1to1」へ移す
  const linkToMemberMutation = useMutation({
    mutationFn: () => api.post(`/scheduler/bookings/${id}/link-to-member`, {}),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ["oneonone"] }),
      queryClient.invalidateQueries({ queryKey: ["oneonone-memos"] }),
      queryClient.invalidateQueries({ queryKey: ["scheduler", "bookings"] }),
    ]),
    onError: (e) => setError(e instanceof ApiError ? e.message : "移動できませんでした。もう一度お試しください。"),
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

  // メンバー同士の1to1の予約は、1to1の詳細画面で表示する
  if (booking.oneOnOneSessionId && booking.status !== "cancelled") {
    return <Navigate to={`/oneonone/${booking.oneOnOneSessionId}`} replace state={location.state} />;
  }

  const isCancelled = booking.status === "cancelled";
  const notHeld = !booking.externalContactId && booking.guestFollowupOutcome === "not_held";
  // 「完了・今回は追加しない」または人脈に追加した、または1to1が完了した（= 実施して、完了の記録が終わっている）
  const isDone = !!booking.oneOnOneCompleted || !!booking.externalContactId || (!!booking.guestFollowupDismissedAt && !notHeld);
  const isPast = new Date(booking.endAtUtc).getTime() <= Date.now();
  // 日時の変更・キャンセルができるのは、これから実施する予定だけ（終わった予定をキャンセルすると、相手にキャンセルのメールが届いてしまう）
  const isUpcoming = !isCancelled && !isDone && !notHeld && !isPast;
  const badge = isCancelled ? { label: "キャンセル済み", tone: "off" as const }
    : isDone ? { label: "完了", tone: "ok" as const }
    : notHeld ? { label: "実施せず", tone: "off" as const }
    : isPast ? { label: "完了の記録待ち", tone: "warn" as const }
    : { label: "確定", tone: "ok" as const };
  const minutes = Math.round((new Date(booking.endAtUtc).getTime() - new Date(booking.startAtUtc).getTime()) / 60_000);
  const days = daysUntil(booking.startAtUtc);
  const toolName = booking.conferenceType === "zoom" ? "Zoom" : booking.conferenceType === "google_meet" ? "Google Meet" : null;
  const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.guestEmail ?? "");
  const company = contact?.company ?? booking.guestCompany;
  const business = contact?.businessSummaryDetail || contact?.businessSummary;
  const contactNote = contact && contact.source !== "guest" ? contact.note : null;

  const followup = !isCancelled && booking.isExternalGuest && (
    <DetailCard title={booking.externalContactId || isDone ? "✅ 1to1は完了しています" : notHeld ? "実施せず" : isPast ? "✅ 1to1は完了しましたか？" : "✅ 完了の記録"} className="order-2">
      {booking.externalContactId ? (
        <p className="text-sm flex items-center gap-2" style={{ color: "var(--color-ink-700)" }}>
          <CheckCircle size={16} className="shrink-0" style={{ color: "var(--color-success)" }} />
          外部人脈として登録済みです
        </p>
      ) : booking.guestFollowupDismissedAt ? (
        <>
          <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>{notHeld ? "「実施せず」として記録しています。" : "人脈には追加していません。"}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button onClick={() => setShowAddContact(true)} className="px-3 py-2 rounded-xl text-xs font-medium" style={subtleButton}>
              人脈に追加する
            </button>
            {notHeld && (
              <button onClick={() => dismissFollowupMutation.mutate("no_add")} disabled={dismissFollowupMutation.isPending}
                className="px-3 py-2 rounded-xl text-xs font-medium disabled:opacity-50" style={subtleButton}>
                実施した（人脈には追加しない）に直す
              </button>
            )}
          </div>
        </>
      ) : !isPast ? (
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>実施の予定時刻を過ぎると、ここで完了を記録できます。</p>
      ) : (
        <div className="space-y-2">
          <button onClick={() => setShowAddContact(true)} className="w-full py-2.5 rounded-xl text-sm font-medium text-white"
            style={{ background: "var(--color-brand)" }}>
            完了・人脈に追加する
          </button>
          <div className="flex gap-2">
            <button onClick={() => dismissFollowupMutation.mutate("not_held")} disabled={dismissFollowupMutation.isPending}
              className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50" style={subtleButton}>
              実施せず
            </button>
            <button onClick={() => dismissFollowupMutation.mutate("no_add")} disabled={dismissFollowupMutation.isPending}
              className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50" style={subtleButton}>
              完了・今回は追加しない
            </button>
          </div>
        </div>
      )}
    </DetailCard>
  );

  const showLinkToMember = !booking.isExternalGuest && booking.status === "confirmed" && !!booking.guestMemberId;

  return (
    <>
      <DetailScreen
        back={back}
        title={`${booking.guestName}さんとの1to1`}
        subtitle={`あなたが主催 ・ ${booking.isExternalGuest ? "外部の方" : "メンバー"}`}
        badge={badge}
        error={error}
        left={<>
          <DetailCard title="📅 日時と会議" className="order-1"
            action={isUpcoming && (
              <button onClick={() => setShowEdit(true)} className="text-xs flex items-center gap-1 shrink-0" style={{ color: "var(--color-brand)" }}>
                <Pencil size={11} />日時・会議URLを変更
              </button>
            )}>
            <p className="text-base font-bold" style={{ color: "var(--color-ink-900)" }}>
              {jst(booking.startAtUtc, { year: "numeric", month: "long", day: "numeric", weekday: "short" })}{" "}
              {jst(booking.startAtUtc, { hour: "2-digit", minute: "2-digit" })}〜{jst(booking.endAtUtc, { hour: "2-digit", minute: "2-digit" })}
            </p>
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              {[`${minutes}分`, toolName, isUpcoming ? (days === 0 ? "今日" : `あと${days}日`) : null].filter(Boolean).join(" ・ ")}
            </p>
            {!isCancelled && (booking.conferenceUrl ? (
              <>
                {!isPast && (
                  <a href={booking.conferenceUrl} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 mt-3 px-4 py-2 rounded-xl text-sm font-medium text-white"
                    style={{ background: "var(--color-success)" }}>
                    <Video size={14} />会議に参加
                  </a>
                )}
                <ConferenceUrlRow url={booking.conferenceUrl} className="mt-2" />
              </>
            ) : isUpcoming && (
              <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>会議URLは、まだ登録されていません。</p>
            ))}
          </DetailCard>
          {isUpcoming && <EventReminderSetting kind="booking" id={booking.id} className="order-1" />}

          <DetailCard title="👤 お相手" className="order-3"
            action={booking.contactId && (
              <Link to={`/members/contacts/${booking.contactId}`} state={{ from: { path: location.pathname, label: "1to1の詳細", state: location.state } }}
                className="text-xs shrink-0" style={{ color: "var(--color-brand)" }}>
                外部人脈の画面を開く →
              </Link>
            )}>
            <GuestContactMatch name={isCancelled ? "" : booking.guestName} contactId={booking.contactId} contactVia={booking.contactVia} endpoint={`/scheduler/bookings/${booking.id}/contact`}>
              {(matchButton) => (
                <p className="text-base font-bold" style={{ color: "var(--color-ink-900)" }}>
                  <GuestContactName name={booking.guestName} contactId={booking.contactId} />
                  {matchButton && <span className="ml-2 font-normal">{matchButton}</span>}
                </p>
              )}
            </GuestContactMatch>
            {(company || contact?.specialty || contact?.prefecture) && (
              <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                {[company, contact?.specialty, contact?.prefecture ? `📍${contact.prefecture}` : null].filter(Boolean).join(" ・ ")}
              </p>
            )}
            <div className="space-y-2 mt-3">
              {hasEmail && (
                <DetailRow label="連絡先">
                  <a href={`mailto:${booking.guestEmail}`} className="inline-flex items-center gap-1 break-all" style={{ color: "var(--color-brand)" }}>
                    <Mail size={12} className="shrink-0" />{booking.guestEmail}
                  </a>
                </DetailRow>
              )}
              <DetailRow label="関係性">
                <RelationshipEditor value={booking.relationships} contactValue={booking.contactRelationships} endpoint={`/scheduler/bookings/${booking.id}/relationships`} hideLabel />
              </DetailRow>
              {business && <DetailRow label="事業内容"><span className="whitespace-pre-wrap">{business}</span></DetailRow>}
              {contactNote && <DetailRow label="備考"><span className="whitespace-pre-wrap">{contactNote}</span></DetailRow>}
            </div>
            {!booking.contactId && !isCancelled && booking.isExternalGuest && <PreRegisterContact booking={booking} />}
          </DetailCard>

          {booking.contactId && contact && (
            <div className="order-6 min-w-0"><ProfileSheetCard type="contact" subjectId={contact.id} subjectName={contact.name} /></div>
          )}

          {booking.guestMessage && (
            <DetailCard title="💬 申し込みのときのメッセージ" className="order-7">
              <p className="text-sm whitespace-pre-wrap break-words" style={{ color: "var(--color-ink-700)" }}>{booking.guestMessage}</p>
            </DetailCard>
          )}
        </>}
        right={<>
          {followup}

          <DetailCard title="📝 1to1メモ" className="order-4">
            <OneOnOneMemo kind="booking" refId={booking.id} alwaysOpen />
          </DetailCard>

          <OneOnOneHistory bookingId={booking.id} exclude={`booking:${booking.id}`} fromLabel="1to1の詳細" className="order-5" />

          {isCancelled && booking.cancellationReason && (
            <DetailCard title="キャンセル理由" className="order-8">
              <p className="text-sm" style={{ color: "var(--color-ink-700)" }}>{booking.cancellationReason}</p>
            </DetailCard>
          )}

          {(isUpcoming || showLinkToMember) && (
            <DetailCard title="⚙️ 予定の操作" className="order-8">
              {showLinkToMember && (
                <button onClick={() => linkToMemberMutation.mutate()} disabled={linkToMemberMutation.isPending}
                  className="w-full py-2 rounded-xl text-xs font-medium mb-2 disabled:opacity-50" style={subtleButton}>
                  {booking.guestName}さんはメンバーです・メンバーとの1to1に移動する
                </button>
              )}
              {isUpcoming && (!showCancelConfirm ? (
                <button onClick={() => setShowCancelConfirm(true)}
                  className="w-full flex items-center justify-center gap-2 text-sm px-4 py-2 rounded-xl border"
                  style={{ borderColor: "var(--color-paper-400)", color: "var(--color-ink-500)" }}>
                  <AlertTriangle size={14} />
                  この1to1をキャンセルする
                </button>
              ) : (
                <div className="rounded-xl p-3" style={{ background: "rgba(181,56,75,0.06)", border: "1px solid rgba(181,56,75,0.2)" }}>
                  <p className="text-sm font-bold mb-2" style={{ color: "var(--color-brand)" }}>⚠️ キャンセルの確認</p>
                  <p className="text-xs mb-3" style={{ color: "var(--color-ink-600)" }}>キャンセルするとゲストにメールが送られます。</p>
                  <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="キャンセル理由（任意）"
                    className="w-full px-3 py-2 rounded-lg text-sm border resize-none mb-3" style={{ borderColor: "var(--color-paper-300)" }} rows={2} />
                  <div className="flex gap-2">
                    <button onClick={() => setShowCancelConfirm(false)} className="flex-1 py-2 rounded-xl text-sm border"
                      style={{ borderColor: "var(--color-paper-300)", color: "var(--color-ink-600)" }}>
                      戻る
                    </button>
                    <button onClick={() => cancelMutation.mutate()} disabled={cancelMutation.isPending}
                      className="flex-1 py-2 rounded-xl text-sm font-bold text-white" style={{ background: "var(--color-brand)" }}>
                      {cancelMutation.isPending ? "キャンセル中..." : "キャンセルする"}
                    </button>
                  </div>
                </div>
              ))}
            </DetailCard>
          )}
        </>}
      />

      {showAddContact && (
        <AddContactFromBookingModal
          bookingId={booking.id}
          guestName={booking.guestName}
          guestCompany={booking.guestCompany}
          onClose={() => setShowAddContact(false)}
        />
      )}
      {showEdit && (
        <EditBookingScheduleModal
          bookingId={booking.id}
          currentStartAtUtc={booking.startAtUtc}
          currentEndAtUtc={booking.endAtUtc}
          currentConferenceUrl={booking.conferenceUrl}
          onClose={() => setShowEdit(false)}
        />
      )}
    </>
  );
}

/**
 * 1to1の前に、分かっていることを外部人脈に登録して、この予定と結びつける（1to1は完了にならない）。
 * 実施後の「完了・人脈に追加する」は、ここで登録した人脈を更新する。
 * 同姓同名の方がすでに人脈にいれば、その方と結びつけるか、別の方として登録するかを先に選んでもらう
 */
function PreRegisterContact({ booking }: { booking: Booking }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState(booking.guestCompany ?? "");
  const [specialty, setSpecialty] = useState("");
  const [note, setNote] = useState("");
  const [visibility, setVisibility] = useState<"private" | "existence" | "full">("existence");
  // 登録のあとの結びつけに失敗して、もう一度押したときに、同じ方を2件作らない
  const createdId = useRef<string | null>(null);

  const own = useFreshOwnContacts();
  const [asOtherPerson, setAsOtherPerson] = useState(false);

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["collab", "contacts"] }),
    qc.invalidateQueries({ queryKey: ["collab", "graph"] }),
    qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] }),
  ]);

  const linkExisting = useMutation({
    mutationFn: (contactId: string) => api.patch(`/scheduler/bookings/${booking.id}/contact`, { contactId }),
    onSuccess: refresh,
  });

  const register = useMutation({
    mutationFn: async () => {
      if (!createdId.current) {
        const email = booking.guestEmail?.trim() ?? "";
        const created = await api.post<{ data: { id: string } }>("/collab/contacts", {
          name: booking.guestName,
          company: company.trim() || undefined,
          specialty: specialty.trim() || undefined,
          note: note.trim() || undefined,
          email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined,
          relationships: booking.relationships ?? [],
          visibility,
        });
        createdId.current = created.data.id;
      }
      await api.patch(`/scheduler/bookings/${booking.id}/contact`, { contactId: createdId.current });
    },
    onSuccess: refresh,
  });

  // 登録を始めたあとは出さない（作ったばかりの人脈が、同じ名前の方として出ないように）
  const sameName = register.isIdle && !asOtherPerson ? filterSameName(own.contacts, booking.guestName) : [];

  const inputClass = "w-full px-3 py-2 rounded-xl text-sm outline-none border";
  const inputStyle = { background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" };
  const labelStyle = { color: "var(--color-ink-600)" };

  return (
    <div className="mt-3 rounded-xl p-3 border border-dashed" style={{ borderColor: "var(--color-paper-400)" }}>
      <p className="text-xs" style={{ color: "var(--color-ink-600)" }}>
        お相手は、まだ外部人脈に結びついていません。事前に調べたことがあれば、先に人脈へ登録できます（1to1は完了になりません）。
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-2 px-3 py-2 rounded-xl text-xs font-medium" style={subtleButton}>
          📇 分かっていることを人脈に登録する
        </button>
      ) : own.failed ? (
        <div className="mt-2 space-y-2">
          <p className="text-xs" style={{ color: "var(--color-brand)" }}>
            すでに登録している方かどうかを、確認できませんでした。電波のよいところで、もう一度お試しください。
          </p>
          <button type="button" onClick={own.retry} className="px-3 py-2 rounded-xl text-xs font-medium" style={subtleButton}>もう一度調べる</button>
        </div>
      ) : !own.ready ? (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-xs" style={{ color: "var(--color-ink-600)" }}>
          <Loader2 size={13} className="animate-spin shrink-0" />
          すでに人脈に登録している方かどうか、確認しています…
        </p>
      ) : sameName.length > 0 ? (
        <div className="mt-2 space-y-2">
          <ContactCandidates candidates={sameName} busy={linkExisting.isPending} showDetailLink
            newPersonLabel="別の方として新しく登録する"
            onLink={(ct) => linkExisting.mutate(ct.id)} onCancel={() => setAsOtherPerson(true)} />
          {linkExisting.isError && (
            <p className="text-xs" style={{ color: "var(--color-brand)" }}>
              {linkExisting.error instanceof ApiError ? linkExisting.error.message : "結びつけられませんでした。もう一度お試しください。"}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <label className="block text-xs" style={labelStyle}>会社名
            <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="例：株式会社〇〇" className={inputClass} style={inputStyle} />
          </label>
          <label className="block text-xs" style={labelStyle}>専門分野
            <input value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="例：Web制作" className={inputClass} style={inputStyle} />
          </label>
          <label className="block text-xs" style={labelStyle}>備考（知り合ったきっかけ・聞きたいことなど）
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputClass} style={inputStyle} />
          </label>
          <label className="block text-xs" style={labelStyle}>公開範囲
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as "private" | "existence" | "full")} className={inputClass} style={inputStyle}>
              {(["existence", "private", "full"] as const).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
            </select>
          </label>
          <p className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>
            会社名を入れると、事業内容と所在地が自動で入ります（非公開の場合、事業内容は自動で入りません）。
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => register.mutate()} disabled={register.isPending}
              className="flex-1 py-2 rounded-xl text-xs font-medium text-white flex items-center justify-center gap-1 disabled:opacity-50"
              style={{ background: "var(--color-brand)" }}>
              {register.isPending && <Loader2 size={12} className="animate-spin" />}
              登録して、この予定と結びつける
            </button>
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl text-xs" style={subtleButton}>やめる</button>
          </div>
          {register.isError && (
            <p className="text-xs" style={{ color: "var(--color-brand)" }}>
              {register.error instanceof ApiError ? register.error.message : "登録できませんでした。もう一度お試しください。"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

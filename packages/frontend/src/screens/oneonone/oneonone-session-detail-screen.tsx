// =============================================================
// 1to1の詳細画面（メンバー同士）
// カレンダー・ホームの「直近の1to1予約」などから開く。外部の方との1to1の詳細画面と、同じ作りにそろえている。
// 完了記録・キャンセル・日程調整など、ミーティング画面のカードと同等の操作をここで行える
// =============================================================
import { useState } from "react";
import { useParams, Link, useLocation } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, X, Clock, CheckCircle, Loader2, Calendar, Pencil, Video } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useBackLink } from "@/lib/back-link";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateISO, fmtDateTimeFull, fmtTime } from "@/lib/date";
import type { OneOnOneSession } from "@/hooks/use-oneonone-status";
import { CompleteOneOnOneModal } from "../meetings/_complete-oneonone-modal";
import { EditOneOnOneScheduleModal } from "../meetings/_edit-oneonone-schedule-modal";
import { CandidateSelectionPanel } from "../meetings/_candidate-selection-panel";
import { ReselectScheduleButton } from "../meetings/_reselect-schedule-button";
import { FindCommonSlotButton } from "../meetings/_find-common-slot-button";
import { ResponseUrlCopyRow } from "../meetings/_response-url-copy-row";
import { canReselectSchedule } from "@/lib/oneonone-reselect";
import { EventReminderSetting } from "@/components/reminder-settings";
import { SelectedCommentNote } from "@/components/response-comment";
import { ConferenceUrlRow } from "@/components/conference-url-row";
import { AutoSchedulerShareLinkPanel } from "@/components/scheduler-share-link-panel";
import { OneOnOneDmMessage } from "@/components/oneonone-dm-message";
import { PublicSelfSheetCard } from "@/components/profile-sheet/public-self-sheet-card";
import { ProfileSheetCard } from "@/components/profile-sheet/profile-sheet-card";
import { useProfileSheet } from "@/components/profile-sheet/profile-sheet-shared";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { OneOnOneHistory } from "@/components/oneonone-history";
import { DetailCard, DetailRow, DetailScreen } from "@/components/oneonone-detail-layout";
import type { PublicMember } from "@shared/types";

type SessionsResponse = { data: OneOnOneSession[] };

const subtleButton = { background: "var(--color-paper-200)", color: "var(--color-ink-700)" };

export function OneOnOneSessionDetailScreen() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const back = useBackLink({ path: "/home", label: "ホーム" });
  const qc = useQueryClient();
  const tz = useTimezone();
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [showComplete, setShowComplete] = useState(false);
  const [showEditSchedule, setShowEditSchedule] = useState(false);

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 4000);
  }
  const onError = (e: Error) => showToast(e instanceof ApiError ? e.message : "エラーが発生しました", false);

  const { data, isLoading } = useQuery({
    queryKey: ["oneonone"],
    queryFn: () => api.get<SessionsResponse>("/oneonone"),
    refetchOnMount: "always",
  });

  const session = (data?.data ?? []).find((s) => s.id === sessionId) ?? null;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["oneonone"] });
    qc.invalidateQueries({ queryKey: ["scheduler", "bookings", "upcoming"] });
    qc.invalidateQueries({ queryKey: ["ranking", "me"] });
  };

  const rejectMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/oneonone/${id}/reject`),
    onSuccess: () => { invalidate(); back.goBack(); },
    onError,
  });
  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/oneonone/${id}/cancel`),
    onSuccess: () => { invalidate(); back.goBack(); },
    onError,
  });
  const completeMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/oneonone/${id}/complete`),
    onSuccess: () => invalidate(),
    onError,
  });
  const uncompleteMutation = useMutation({
    mutationFn: (id: string) => api.patch(`/oneonone/${id}/uncomplete`),
    onSuccess: () => { invalidate(); showToast("完了を取り消しました", true); },
    onError,
  });

  if (isLoading) {
    return (
      <div className="flex justify-center items-center min-h-64">
        <Loader2 size={28} className="animate-spin" style={{ color: "var(--color-brand)" }} />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="px-4 py-6 max-w-lg mx-auto pb-24 text-center">
        <p className="text-sm py-10" style={{ color: "var(--color-ink-500)" }}>この1to1は見つかりませんでした</p>
        <Link to="/oneonone" className="text-sm font-medium" style={{ color: "var(--color-brand)" }}>1to1一覧に戻る →</Link>
      </div>
    );
  }

  const partner = session.partner;
  const partnerName = partner?.name ?? "相手";
  const isRequester = session.myRole === "requester";
  const myCompleted = isRequester ? session.requesterCompletedAt : session.responderCompletedAt;
  const partnerCompleted = isRequester ? session.responderCompletedAt : session.requesterCompletedAt;
  const isOpen = session.status === "pending" || session.status === "accepted";
  const isPendingForMe = session.status === "pending" && !isRequester;
  const hasCandidates = session.arrangementMethod === "candidates" && !session.selectedCandidateSlotId && (session.candidates?.length ?? 0) > 0;
  const candidatesToPick = !isRequester && hasCandidates;
  // 日時を選び直すために取り消した直後は、承諾済み（accepted）のまま日時が未定になるため、承諾済みでも予約ページを案内する
  const canScheduleInstead = isOpen && !isRequester && !session.scheduledFor && (candidatesToPick || !!session.requesterSchedulerUrl);
  // 再調整中で、相手（回答者）が候補日から選び直せる状態（申込者から見たとき）
  const partnerReselecting = isRequester && session.status === "accepted" && !session.scheduledFor
    && session.arrangementMethod === "candidates" && !session.selectedCandidateSlotId;
  const conferenceLabel = session.conferenceType === "zoom" ? "Zoom" : session.conferenceType === "google_meet" ? "Google Meet" : "会議";
  const isFuture = !!session.scheduledFor && session.scheduledFor * 1000 > Date.now();

  const badge = session.status === "completed" ? { label: "完了", tone: "ok" as const }
    : session.status === "rejected" ? { label: "辞退済み", tone: "off" as const }
    : session.status === "cancelled" ? { label: "キャンセル済み", tone: "off" as const }
    : session.scheduledFor ? { label: "確定", tone: "ok" as const }
    : { label: session.status === "pending" ? "承諾待ち" : "日程調整中", tone: "warn" as const };

  const showDm = isRequester && isOpen && !session.scheduledFor && session.arrangementMethod !== "candidates" && !!session.requesterSchedulerUrl;
  const canCancel = session.status === "accepted";

  return (
    <>
      <DetailScreen
        back={back}
        title={partner ? `${partner.name}さんとの1to1` : "1to1"}
        subtitle={`${isRequester ? "あなたから申込" : `${partnerName}さんから申込`} ・ チャプターメンバー ・ ${fmtDateISO(session.requestedAt, tz)}申込`}
        badge={badge}
        left={<>
          <DetailCard title="📅 日時と会議" className="order-1"
            action={isOpen && !!session.scheduledFor && (
              <button onClick={() => setShowEditSchedule(true)} className="text-xs flex items-center gap-1 shrink-0" style={{ color: "var(--color-brand)" }}>
                <Pencil size={11} />日時・会議URLを変更
              </button>
            )}>
            {session.scheduledFor ? (
              <>
                <p className="text-base font-bold" style={{ color: "var(--color-ink-900)" }}>
                  {fmtDateTimeFull(session.scheduledFor, tz)}
                  {session.scheduledForEndUtc && `〜${fmtTime(session.scheduledForEndUtc, tz)}`}
                </p>
                {session.conferenceUrl && (
                  <>
                    {isOpen && isFuture && (
                      <a href={session.conferenceUrl} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 mt-3 px-4 py-2 rounded-xl text-sm font-medium text-white"
                        style={{ background: "var(--color-success)" }}>
                        <Video size={14} />会議に参加
                      </a>
                    )}
                    <ConferenceUrlRow url={session.conferenceUrl} label={`${conferenceLabel} URL`} className="mt-2" />
                  </>
                )}
                {session.selectedComment && (
                  <SelectedCommentNote comment={session.selectedComment} fromName={isRequester ? partnerName : null} className="mt-2" />
                )}
              </>
            ) : candidatesToPick ? (
              <CandidateSelectionPanel sessionId={session.id} candidates={session.candidates!} availableConferenceTypes={session.availableConferenceTypes} onConfirmed={invalidate} />
            ) : canScheduleInstead ? (
              <a href={session.requesterSchedulerUrl!} target="_blank" rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-sm font-medium"
                style={{ background: "rgba(90,140,92,0.1)", color: "var(--color-success)", border: "1px solid rgba(90,140,92,0.25)" }}>
                <Calendar size={14} />
                {partnerName}さんの予約ページで日程を選ぶ
              </a>
            ) : partnerReselecting ? (
              <p className="p-3 rounded-2xl text-xs" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                🔄 日程を再調整中です。{partnerName}さんが候補から選ぶと、こちらに表示されます。
              </p>
            ) : isOpen ? (
              <button onClick={() => setShowEditSchedule(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium"
                style={{ background: "rgba(212,160,59,0.18)", color: "var(--color-ink-700)", border: "1px solid rgba(212,160,59,0.4)" }}>
                <Calendar size={13} />
                日時・会議URLを入力する（別途調整済みの場合）
              </button>
            ) : (
              <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>日時は決まっていません。</p>
            )}

            <FindCommonSlotButton session={session} className="mt-3" />

            {/* 申し込んだ側で、相手の選択待ちの場合 */}
            {isRequester && session.status === "pending" && !session.scheduledFor && session.arrangementMethod !== "candidates" && (
              <div className="mt-3 p-3 rounded-2xl" style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.2)" }}>
                <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-success)" }}>
                  📅 あなたの予約URL（{partnerName}さんに直接共有できます）
                </p>
                <AutoSchedulerShareLinkPanel />
              </div>
            )}
            {isRequester && isOpen && !session.scheduledFor && hasCandidates && (
              <div className="mt-3 p-3 rounded-2xl" style={{ background: "var(--color-paper-200)" }}>
                <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>🗓 提示した候補日（{partnerName}さんの選択待ち）</p>
                {session.candidates!.map((c) => (
                  <p key={c.id} className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                    ・{fmtDateTimeFull(c.startAt, tz)}〜{fmtTime(c.endAt, tz)}
                  </p>
                ))}
                {session.responseUrl && <ResponseUrlCopyRow url={session.responseUrl} partnerName={partner?.name} note={session.customNote} />}
              </div>
            )}
          </DetailCard>

          {/* リマインド（日時が決まっているとき。自分への通知を、自分で設定する） */}
          {session.status === "accepted" && isFuture && <EventReminderSetting kind="oneonone" id={session.id} className="order-1" />}

          {partner && <PartnerCard partnerId={partner.id} />}

          {session.customNote && (
            <DetailCard title="💬 申し込みのときのメッセージ" className="order-7">
              <p className="text-sm whitespace-pre-wrap break-words" style={{ color: "var(--color-ink-700)" }}>{session.customNote}</p>
            </DetailCard>
          )}
        </>}
        wide={partner && <PartnerSheets partnerId={partner.id} partnerName={partner.name} />}
        right={<>
          <DetailCard title={session.status === "completed" ? "✅ 1to1は完了しています" : "✅ 完了の記録"} className="order-2">
            {/* お互いの完了状況（相手がまだ承諾していなくても、実際に1to1をしてしまうことはあるため表示する） */}
            {isOpen && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs">
                  {myCompleted ? (
                    <><CheckCircle size={14} style={{ color: "var(--color-success)" }} /><span style={{ color: "var(--color-success)" }}>あなたは完了済み</span></>
                  ) : (
                    <><Clock size={14} style={{ color: "var(--color-ink-400)" }} /><span style={{ color: "var(--color-ink-500)" }}>あなたはまだ未完了</span></>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs">
                  {partnerCompleted ? (
                    <><CheckCircle size={14} style={{ color: "var(--color-success)" }} /><span style={{ color: "var(--color-success)" }}>{partnerName}さんは完了済み</span></>
                  ) : (
                    <><Clock size={14} style={{ color: "var(--color-ink-400)" }} /><span style={{ color: "var(--color-ink-500)" }}>{partnerName}さんはまだ未完了</span></>
                  )}
                </div>
                {!myCompleted && (
                  <button
                    onClick={() => { if (partner) setShowComplete(true); else completeMutation.mutate(session.id); }}
                    disabled={completeMutation.isPending}
                    className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
                    style={{ background: "var(--color-brand)" }}>
                    {completeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    1to1 完了を記録する
                  </button>
                )}
                {myCompleted && !partnerCompleted && (
                  <p className="text-xs text-center py-1" style={{ color: "var(--color-ink-400)" }}>相手が完了を記録すると +1pt が双方に加算されます</p>
                )}
              </div>
            )}
            {session.status === "completed" && (
              <div className="space-y-2">
                <p className="text-xs" style={{ color: "var(--color-success)" }}>
                  完了 — {session.completedAt ? fmtDateISO(session.completedAt, tz) : ""}
                  {session.autoTransitionReason === "date_passed" && "（実施日から1週間経過し自動完了）"}
                </p>
                {myCompleted && (
                  <button onClick={() => uncompleteMutation.mutate(session.id)} disabled={uncompleteMutation.isPending}
                    className="w-full py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
                    style={{ background: "transparent", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}>
                    完了を取り消す
                  </button>
                )}
              </div>
            )}
            {(session.status === "rejected" || session.status === "cancelled") && (
              <p className="flex items-center gap-1 text-xs" style={{ color: "var(--color-ink-500)" }}>
                <X size={12} />
                {session.status === "rejected" ? "辞退済み" : "キャンセル済み"}
                {session.autoTransitionReason === "pending_timeout" && "（1週間未回答のため自動キャンセル）"}
                {session.autoTransitionReason === "candidates_expired" && "（提示した候補日が過ぎたため自動キャンセル）"}
              </p>
            )}
          </DetailCard>

          <DetailCard title="📝 1to1メモ" className="order-4">
            <OneOnOneMemo kind="session" refId={session.id} alwaysOpen />
          </DetailCard>

          {partner && <OneOnOneHistory partnerId={partner.id} exclude={`session:${session.id}`} fromLabel="1to1の詳細" className="order-5" />}

          {(canReselectSchedule(session) || showDm || canCancel || session.status === "pending") && (
            <DetailCard title="⚙️ 予定の操作" className="order-8">
              <div className="space-y-2">
                {canReselectSchedule(session) && (
                  <ReselectScheduleButton sessionId={session.id} partnerName={partner?.name}
                    onDone={() => showToast("日時を取り消しました。新しい日時を決めてください", true)} />
                )}
                {showDm && <OneOnOneDmMessage partnerName={partner?.name} url={session.requesterSchedulerUrl!} note={session.customNote} />}
                {session.status === "pending" && (isPendingForMe ? (
                  <button onClick={() => rejectMutation.mutate(session.id)} disabled={rejectMutation.isPending}
                    className="w-full py-2.5 rounded-2xl text-sm font-medium flex items-center justify-center gap-1" style={subtleButton}>
                    <X size={14} />
                    辞退する
                  </button>
                ) : (
                  <p className="flex items-center gap-1 text-xs" style={{ color: "var(--color-ink-400)" }}>
                    <Clock size={12} />相手の承諾を待っています
                  </p>
                ))}
                {canCancel && (
                  <button onClick={() => { if (confirm("この1to1をキャンセルしますか？")) cancelMutation.mutate(session.id); }}
                    disabled={cancelMutation.isPending}
                    className="w-full py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
                    style={{ background: "transparent", color: "var(--color-ink-500)", border: "1px solid var(--color-paper-300)" }}>
                    この1to1をキャンセルする
                  </button>
                )}
              </div>
            </DetailCard>
          )}
        </>}
      />

      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-2xl text-sm font-medium text-white z-50"
          style={{ background: toast.ok ? "var(--color-success)" : "var(--color-brand)" }}>
          {toast.msg}
        </div>
      )}

      {showComplete && partner && (
        <CompleteOneOnOneModal sessionId={session.id} partnerId={partner.id} partnerName={partner.name} onClose={() => setShowComplete(false)} />
      )}

      {showEditSchedule && (
        <EditOneOnOneScheduleModal
          sessionId={session.id}
          currentScheduledFor={session.scheduledFor ?? null}
          currentConferenceUrl={session.conferenceUrl ?? null}
          onClose={() => setShowEditSchedule(false)}
        />
      )}
    </>
  );
}

/** お相手の情報。会社名・連絡先は、サーバーが返すとき（1to1のあと）だけ表示する */
function PartnerCard({ partnerId }: { partnerId: string }) {
  const location = useLocation();
  const { data } = useQuery({
    queryKey: ["member", partnerId],
    queryFn: () => api.get<{ data: PublicMember }>(`/members/${partnerId}`),
  });
  const member = data?.data;
  const from = { path: location.pathname, label: "1to1の詳細", state: location.state };
  const unlocked = !!member && member.connectionStatus !== "none";
  const card = member ? [member.company, member.role].filter(Boolean).join(" / ") : "";

  return (
    <DetailCard title="👤 お相手" className="order-3"
      action={member && (
        <Link to={`/members/${member.id}`} state={{ from }} className="text-xs shrink-0" style={{ color: "var(--color-brand)" }}>
          メンバーのページを開く →
        </Link>
      )}>
      {!member ? (
        <Loader2 size={16} className="animate-spin" style={{ color: "var(--color-ink-400)" }} />
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 ${member.bgColor}`}>{member.emoji}</span>
            <div className="min-w-0">
              <p className="text-base font-bold" style={{ color: "var(--color-ink-900)" }}>{member.name}</p>
              <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>{member.category}</p>
            </div>
          </div>
          <div className="space-y-2 mt-3">
            <DetailRow label="強み">
              <div className="flex flex-wrap gap-1">
                {member.skills.filter((s) => s.name).map((s) => (
                  <span key={s.name} className="text-xs px-2.5 py-1 rounded-full" style={{ background: "var(--color-paper-200)" }}>{s.emoji} {s.name}</span>
                ))}
              </div>
            </DetailRow>
            {member.businessDescription && <DetailRow label="事業内容"><span className="whitespace-pre-wrap">{member.businessDescription}</span></DetailRow>}
            {unlocked ? (
              <>
                {card && <DetailRow label="会社">{card}</DetailRow>}
                {member.email && <DetailRow label="メール"><a href={`mailto:${member.email}`} className="break-all" style={{ color: "var(--color-brand)" }}>{member.email}</a></DetailRow>}
                {member.phone && <DetailRow label="電話"><a href={`tel:${member.phone}`} style={{ color: "var(--color-brand)" }}>{member.phone}</a></DetailRow>}
              </>
            ) : (
              <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>🔒 1to1を完了すると会社名・連絡先が表示されます</p>
            )}
          </div>
        </>
      )}
    </DetailCard>
  );
}

/** 本人が公開している略歴・GAINSなどと、自分が取り込んだ資料（あるときだけ） */
function PartnerSheets({ partnerId, partnerName }: { partnerId: string; partnerName: string }) {
  const { data: mySheet } = useProfileSheet("member", partnerId);
  return (
    <>
      <div className="order-6 min-w-0 empty:hidden"><PublicSelfSheetCard memberId={partnerId} memberName={partnerName} /></div>
      {mySheet && <div className="order-6 min-w-0"><ProfileSheetCard type="member" subjectId={partnerId} subjectName={partnerName} /></div>}
    </>
  );
}

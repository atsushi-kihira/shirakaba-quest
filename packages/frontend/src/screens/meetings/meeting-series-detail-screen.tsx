// =============================================================
// 定例会（繰り返しミーティング）詳細画面
// voting中: 候補パターンへの投票（通常ミーティングと同じ回答グリッドUI）・主催者による確定
// confirmed以降: 開催回の一覧（各回は既存のミーティング詳細画面にリンク）
// =============================================================
import { useState, Fragment } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Loader2, CheckCircle, XCircle, Trash2, Check, Edit2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateJP, fmtTime } from "@/lib/date";
import { CandidateCalendarToggle } from "@/components/candidate-calendar-view";
import { ScheduleTextModal } from "@/components/schedule-text-modal";
import { ChangeScheduleModal } from "./_change-schedule-modal";
import { SeriesConferenceUrlsModal, type SeriesUrlPayload } from "./_series-conference-urls-modal";
import { MeetingEventSelector, selectionToPayload } from "@/components/meeting-event-selector";
import { EventReminderSetting } from "@/components/reminder-settings";
import { SeriesGuestPanel, type SeriesExternalInvitee } from "./_series-guest-panel";
import { SeriesParticipantsPanel } from "./_series-participants-panel";
import { ResponseCommentField, CommentBubble } from "@/components/response-comment";
import { RespondentOrderToggle } from "@/components/respondent-order-toggle";
import { sortRespondents, useRespondentOrder } from "@/lib/respondent-order";
import { holdScrollPosition } from "@/lib/hold-scroll";
import { confirmPaidParticipation } from "@/components/meeting-options-picker";
import { DescriptionEditor } from "@/components/description-editor";
import { DescriptionBody } from "@/components/description-body";
import { CustomFieldsSection } from "@/components/custom-fields-section";
import type { CustomField } from "@/lib/custom-fields";
import type { Attachment } from "@/lib/attachments";
import { docIsEmpty, effectiveDoc, hasDescription, plainToDoc, type RichDoc } from "@/lib/rich-doc";

type Availability = "yes" | "maybe" | "no";
type Respondent = { memberId: string; name: string; emoji: string; availability: Availability };
type Candidate = {
  id: string; recurrenceType: string; dayOfWeek: number; weekOfMonth: number | null; extraSlots?: { weekOfMonth: number; dayOfWeek: number }[];
  startTimeLocal: string; endTimeLocal: string; note: string | null;
  label: string; isConfirmed: boolean; respondents: Respondent[];
  upcomingDates?: { startsAt: number; endsAt: number }[];
};
type TargetMember = {
  id: string; name: string; emoji: string; bgColor: string; isExternal?: boolean;
  /** ふりがな（五十音順に並べるときに使う。ゲストは空） */
  furigana?: string;
  /** 最後に回答した時刻。まだ回答していなければ null */
  respondedAt: number | null;
};
type Occurrence = { id: string; startsAt: number; endsAt: number | null; status: string; seriesOccurrenceIndex: number | null; conferenceUrl: string | null };
type SeriesDetail = {
  id: string; title: string; description: string | null;
  titleColor?: string | null; typeEmoji?: string | null; // イベント種別で指定された、タイトル文字の色
  customFields: CustomField[]; // 主催者が追加した入力項目（講師・定員など）
  descriptionDoc: RichDoc | null;
  attachments: Attachment[];
  event: { id: string; title: string; ended: boolean; points: number } | null;
  eventType: { id: string; name: string; emoji: string; pointValue: number } | null;
  hostMemberId: string; isHost: boolean; hostName: string | null;
  scope: string; collabTeamId: string | null;
  status: "voting" | "confirmed" | "ended" | "cancelled";
  deadline: number | null;
  /** 出欠を確認しない（お知らせのみ）／有料（参加費・補足） */
  noAttendanceCheck?: boolean; isPaid?: boolean; feeAmount?: number | null; feeNote?: string | null;
  /** 開催のルール（祝日は開催しない・開催しない日）と、各回のタイトルの連番 */
  skipHolidays?: boolean; excludedDates?: string[]; numberedTitles?: boolean;
  endCondition: "date" | "count" | null; endDate: number | null; occurrenceCount: number | null;
  conferenceType: "manual" | "google_meet" | "zoom" | null;
  conferenceUrl: string | null;
  candidates: Candidate[];
  myResponses: Record<string, Availability>;
  /** 自分が添えた一言コメント */
  myComment: string;
  /** 回答に添えられた一言コメント。キーはメンバーID（外部ゲストは "ext:ゲストID"） */
  comments: Record<string, string>;
  targetMembers: TargetMember[];
  externalInvitees?: SeriesExternalInvitee[];
  inviteToken?: string | null;
  /** グループで作成した定例会の、グループ名（主催者にだけ返る） */
  groupName?: string | null;
  /** 主催者が外せるメンバーのID（主催者にだけ返る） */
  removableMemberIds?: string[];
  occurrences: Occurrence[];
};

const AVAIL_OPTIONS: Array<{ value: Availability; label: string; color: string; bg: string }> = [
  { value: "yes",   label: "○", color: "var(--color-success)", bg: "rgba(90,140,92,0.12)" },
  { value: "maybe", label: "△", color: "#D4A03B",              bg: "rgba(212,160,59,0.12)" },
  { value: "no",    label: "×", color: "var(--color-ink-400)", bg: "var(--color-paper-200)" },
];
function availStyle(av: Availability | undefined) {
  return AVAIL_OPTIONS.find((o) => o.value === av) ?? AVAIL_OPTIONS[2];
}
function AvailCell({ value }: { value: Availability | undefined }) {
  const s = availStyle(value);
  return (
    <div className="flex items-center justify-center w-10 h-10 rounded-xl text-base font-bold mx-auto"
      style={{ background: value ? s.bg : "var(--color-paper-200)", color: value ? s.color : "var(--color-ink-300)" }}>
      {value ? s.label : "—"}
    </div>
  );
}
function countYes(cand: Candidate): number {
  return cand.respondents.filter((r) => r.availability === "yes").length;
}

const STATUS_LABEL: Record<string, string> = {
  voting: "投票中", confirmed: "確定済み", ended: "終了", cancelled: "キャンセル",
};
const CONFERENCE_LABEL: Record<string, string> = { manual: "会議URL（全回共通）", google_meet: "Google Meet", zoom: "Zoom" };

function formatEndCondition(series: SeriesDetail, tz: string): string {
  if (series.endCondition === "count" && series.occurrenceCount) return `全${series.occurrenceCount}回`;
  if (series.endCondition === "date" && series.endDate) return `${fmtDateJP(series.endDate, tz)}まで`;
  return "未設定";
}

export function MeetingSeriesDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const tz = useTimezone();
  const user = useAuthStore((s) => s.user);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDoc, setDescDoc] = useState<RichDoc>(() => plainToDoc(""));
  const [propagateDesc, setPropagateDesc] = useState(true);
  const [myAnswers, setMyAnswers] = useState<Record<string, Availability>>({});
  const [hasEdited, setHasEdited] = useState(false);
  // 回答表の並び順（回答した順 / 五十音順）
  const [respondentOrder, setRespondentOrder] = useRespondentOrder();
  // 一言コメントの書きかけ（null: まだ書き換えていない＝サーバーの内容を表示）
  const [commentDraft, setCommentDraft] = useState<string | null>(null);
  const [confirmCandidateId, setConfirmCandidateId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  // 今後の開催回をまとめて選んで削除するための選択モード（主催者のみ）
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showChangeSchedule, setShowChangeSchedule] = useState(false);
  const [showScheduleText, setShowScheduleText] = useState(false);
  const [showUrlsModal, setShowUrlsModal] = useState(false);
  const [urlsError, setUrlsError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["meeting-series", id],
    queryFn: () => api.get<{ data: SeriesDetail }>(`/meeting-series/${id}`),
    enabled: !!id,
  });

  const customFieldsMutation = useMutation({
    mutationFn: (fields: CustomField[] | undefined) => api.patch(`/meeting-series/${id}/custom-fields`, { customFields: fields ?? null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
  });

  const descMutation = useMutation({
    mutationFn: (v: { doc: RichDoc; propagate: boolean }) =>
      api.patch<{ ok: boolean; updatedOccurrences: number }>(`/meeting-series/${id}/description`, { descriptionDoc: docIsEmpty(v.doc) ? null : v.doc, propagate: v.propagate }),
    onSuccess: () => {
      setEditingDesc(false);
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
  });

  // 回答したらすぐ、回答表に自分の回答を反映する（サーバーの確認を待たない）。失敗したら元に戻す
  type RespondVars = { responses: Record<string, Availability>; comment: string; hold: () => Promise<void> };
  const respondMutation = useMutation({
    mutationFn: ({ responses, comment }: RespondVars) =>
      api.post(`/meeting-series/${id}/respond`, { responses, comment }),
    onMutate: ({ responses, comment, hold }: RespondVars) => {
      const me = user?.id;
      if (me) {
        const now = Math.floor(Date.now() / 1000);
        qc.setQueryData<{ data: SeriesDetail }>(["meeting-series", id], (old) => {
          if (!old) return old;
          const d = old.data;
          const mine = comment.trim();
          return {
            ...old,
            data: {
              ...d,
              myResponses: { ...d.myResponses, ...responses },
              myComment: mine,
              comments: { ...d.comments, ...(mine ? { [me]: mine } : {}) },
              candidates: d.candidates.map((cand) => {
                const av = responses[cand.id];
                if (!av) return cand;
                const self = cand.respondents.find((r) => r.memberId === me);
                const entry: Respondent = { memberId: me, name: self?.name ?? "", emoji: self?.emoji ?? "", availability: av };
                return { ...cand, respondents: [...cand.respondents.filter((r) => r.memberId !== me), entry] };
              }),
              targetMembers: d.targetMembers.map((m) => (m.id === me ? { ...m, respondedAt: now } : m)),
            },
          };
        });
      }
      void hold();
    },
    onSuccess: async (_res, { hold }) => {
      setHasEdited(false);
      setCommentDraft(null);
      qc.invalidateQueries({ queryKey: ["meeting-series"] });
      await qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      await hold();
    },
    onError: () => { qc.invalidateQueries({ queryKey: ["meeting-series", id] }); },
  });

  const [editingEvent, setEditingEvent] = useState(false);
  const [pickedEventId, setPickedEventId] = useState("");
  const eventMutation = useMutation({
    mutationFn: (selection: string) => api.patch(`/meeting-series/${id}/event`, selectionToPayload(selection)),
    onSuccess: () => {
      setEditingEvent(false);
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (body: { candidateId: string }) => api.patch(`/meeting-series/${id}/confirm`, body),
    onSuccess: () => {
      setConfirmCandidateId(null);
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
    onError: (e: Error) => setError(e.message),
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.delete(`/meeting-series/${id}`),
    onSuccess: () => {
      setShowCancelConfirm(false);
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
  });

  const deleteOccurrencesMutation = useMutation({
    mutationFn: (meetingIds: string[]) => api.post(`/meeting-series/${id}/occurrences/delete`, { meetingIds }),
    onSuccess: () => {
      setShowDeleteConfirm(false);
      setSelectMode(false);
      setSelectedIds(new Set());
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meeting-series"] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
    onError: (e: Error) => { setShowDeleteConfirm(false); setError(e.message); },
  });

  const conferenceUrlsMutation = useMutation({
    mutationFn: (payload: SeriesUrlPayload) => api.patch(`/meeting-series/${id}/conference-urls`, payload),
    onSuccess: () => {
      setShowUrlsModal(false);
      setUrlsError(null);
      qc.invalidateQueries({ queryKey: ["meeting-series", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
    },
    onError: (e) => setUrlsError(e instanceof ApiError ? e.message : "エラーが発生しました。もう一度お試しください。"),
  });

  if (isLoading || !data) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 size={28} className="animate-spin" style={{ color: "var(--color-brand)" }} />
      </div>
    );
  }

  const series = data.data;
  const nowSec = Math.floor(Date.now() / 1000);
  const maxYesCount = Math.max(0, ...series.candidates.map((c) => countYes(c)));

  function toggleMyAnswer(candidateId: string) {
    setHasEdited(true);
    setMyAnswers((prev) => {
      const cur = prev[candidateId] ?? series.myResponses[candidateId];
      const next: Availability = cur === "yes" ? "maybe" : cur === "maybe" ? "no" : "yes";
      return { ...prev, [candidateId]: next };
    });
  }

  function handleConfirm() {
    setError("");
    if (!confirmCandidateId) { setError("確定する候補パターンを選んでください"); return; }
    confirmMutation.mutate({ candidateId: confirmCandidateId });
  }

  const upcoming = series.occurrences.filter((o) => o.status !== "cancelled" && (o.endsAt ?? o.startsAt) >= nowSec);
  const past = series.occurrences.filter((o) => o.status === "cancelled" || (o.endsAt ?? o.startsAt) < nowSec);

  // 主催者向け：招待の管理（外部ゲスト・参加者の追加）。ページの一番下にまとめて置く
  const hostPanels = (
    <>
      {/* 外部ゲスト（主催者のみ。共有URL・ゲストの一覧） */}
      {series.isHost && series.status !== "cancelled" && (
        <SeriesGuestPanel seriesId={series.id} voting={series.status === "voting"} inviteToken={series.inviteToken ?? null} guests={series.externalInvitees ?? []} />
      )}

      {/* 参加者の追加（主催者のみ。投票中・確定済みの定例会） */}
      {series.isHost && (series.status === "voting" || series.status === "confirmed") && (
        <SeriesParticipantsPanel seriesId={series.id} scope={series.scope} confirmed={series.status === "confirmed"}
          currentMemberIds={series.targetMembers.filter((m) => !m.isExternal).map((m) => m.id)} groupName={series.groupName ?? null}
          removableMembers={series.targetMembers.filter((m) => !m.isExternal && (series.removableMemberIds ?? []).includes(m.id))} />
      )}
    </>
  );

  return (
    <div className="px-4 py-6 pb-24 max-w-xl lg:max-w-6xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate(-1)} className="p-2 rounded-2xl hover:opacity-70"
          style={{ background: "var(--color-paper-200)" }}>
          <ChevronLeft size={18} style={{ color: "var(--color-ink-600)" }} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-semibold truncate" style={{ fontFamily: "var(--font-klee)", color: series.titleColor ?? "var(--color-ink-900)" }}>
            🔁 {series.typeEmoji ? `${series.typeEmoji} ` : ""}{series.title}
          </h1>
        </div>
      </div>

      {/* PCでは2列：左＝説明・追加項目・定例会の概要、右＝投票・開催回・主催者メニューなど（スマホは従来どおり縦に並ぶ） */}
      <div className="lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-6 lg:items-start">
      <div className="min-w-0">
      {/* 説明（タイトルのすぐ下。主催者は編集できる） */}
      {(hasDescription(series.descriptionDoc, series.description, series.attachments) || (series.isHost && series.status !== "cancelled")) && (
        <div className="mb-4">
          {editingDesc ? (
            <div className="card-paper rounded-2xl p-3 space-y-2">
              <DescriptionEditor
                doc={descDoc}
                onDocChange={setDescDoc}
                attachments={series.attachments}
                onAttachmentsChange={() => { qc.invalidateQueries({ queryKey: ["meeting-series", id] }); qc.invalidateQueries({ queryKey: ["meetings"] }); }}
                owner={{ type: "series", id: series.id }}
                placeholder="定例会の説明・場所・連絡事項など（文字の大きさ・色・写真も使えます）"
              />
              <label className="flex items-start gap-2 px-1 text-xs cursor-pointer" style={{ color: "var(--color-ink-600)" }}>
                <input type="checkbox" checked={propagateDesc} onChange={(e) => setPropagateDesc(e.target.checked)} className="mt-0.5" />
                <span>
                  これから開催する各回の説明にも反映する
                  <span className="block mt-0.5" style={{ color: "var(--color-ink-400)" }}>
                    各回で、個別に説明を直している回は、そのまま残ります。お知らせ（メール・通知）は送りません。
                  </span>
                </span>
              </label>
              <p className="px-1 text-[11px]" style={{ color: "var(--color-ink-400)" }}>
                添付したファイル（PDFなど）の追加・削除は、「保存する」を押さなくても、すぐに反映されます（各回のページにも表示されます）。文章と写真は、「保存する」を押すと反映されます。
              </p>
              {descMutation.isError && (
                <p className="text-xs px-1" style={{ color: "var(--color-brand)" }}>保存できませんでした。もう一度お試しください。</p>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => descMutation.mutate({ doc: descDoc, propagate: propagateDesc })}
                  disabled={descMutation.isPending}
                  className="flex-1 py-2 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                  style={{ background: "var(--color-brand)" }}>
                  {descMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                  保存する
                </button>
                <button onClick={() => setEditingDesc(false)} className="px-4 py-2 rounded-xl text-sm"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
                  キャンセル
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                {hasDescription(series.descriptionDoc, series.description, series.attachments)
                  ? <DescriptionBody doc={series.descriptionDoc} plain={series.description} attachments={series.attachments} />
                  : <p className="text-sm italic" style={{ color: "var(--color-ink-300)" }}>説明未設定</p>}
              </div>
              {series.isHost && (
                <button
                  onClick={() => { setDescDoc(effectiveDoc(series.descriptionDoc, series.description) ?? plainToDoc("")); setPropagateDesc(true); descMutation.reset(); setEditingDesc(true); }}
                  className="shrink-0 flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-xl"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
                  <Edit2 size={12} />
                  {hasDescription(series.descriptionDoc, series.description, series.attachments) ? "説明を更新" : "説明を追加"}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 追加項目（講師・定員など。説明のすぐ下。主催者は編集できる） */}
      <CustomFieldsSection
        className="mb-4"
        fields={series.customFields ?? []}
        canEdit={series.isHost && series.status !== "cancelled"}
        saving={customFieldsMutation.isPending}
        saveError={customFieldsMutation.isError ? "保存できませんでした。もう一度お試しください" : undefined}
        onSave={async (fields) => { try { await customFieldsMutation.mutateAsync(fields); return true; } catch { return false; } }}
        hint="保存すると、これから開催する各回にも反映されます（各回で個別に直した項目は、そのまま残ります）。お知らせ（メール・通知）は送りません。"
      />

      <div className="card-paper rounded-2xl px-4 py-3 mb-5">
        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
          <span className="text-xs px-2 py-0.5 rounded-full font-medium"
            style={{
              background: series.status === "confirmed" ? "rgba(90,140,92,0.12)" : series.status === "cancelled" ? "var(--color-paper-300)" : "rgba(212,160,59,0.15)",
              color: series.status === "confirmed" ? "var(--color-success)" : series.status === "cancelled" ? "var(--color-ink-500)" : "var(--color-accent)",
            }}>
            {STATUS_LABEL[series.status]}
          </span>
          {series.isHost && (
            <span className="text-xs px-1.5 py-0.5 rounded-md font-medium" style={{ background: "var(--color-accent)", color: "white" }}>主催</span>
          )}
          <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
            終了条件: {formatEndCondition(series, tz)}
          </span>
          {series.conferenceType && (
            <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: "rgba(107,125,179,0.12)", color: "#6B7DB3" }}>
              🎥 {CONFERENCE_LABEL[series.conferenceType]}{series.conferenceType === "manual" ? "" : series.conferenceUrl ? "（全回共通のURL）" : " 自動発行"}
            </span>
          )}
        </div>
        {/* 紐づけたイベント（ポイントのつくイベントなら、各回の参加ごとにポイントが付く） */}
        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
          <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: "rgba(212,160,59,0.15)", color: "var(--color-accent)" }}>
            🎯 {series.event ? series.event.title : series.eventType ? `${series.eventType.emoji} ${series.eventType.name}（ポイントなし）` : "イベント種別：未設定"}
            {series.event && series.event.points > 0 ? `（参加ごとに+${series.event.points}pt）` : ""}
            {series.event?.ended ? "（イベントは終了しています）" : ""}
          </span>
          {series.isHost && series.status !== "cancelled" && (
            <button onClick={() => { setPickedEventId(series.event && !series.event.ended ? `event:${series.event.id}` : series.eventType ? `type:${series.eventType.id}` : ""); setEditingEvent((v) => !v); }}
              className="text-xs underline" style={{ color: "var(--color-brand)" }}>
              {series.event || series.eventType ? "変更する" : "設定する"}
            </button>
          )}
        </div>
        {editingEvent && (
          <div className="rounded-2xl p-3 mb-2" style={{ background: "var(--color-paper-100)" }}>
            <MeetingEventSelector value={pickedEventId} onChange={setPickedEventId}
              hint="すでに開催回が作成されている場合は、各回にも反映されます（付与済みのポイントは変わりません）" />
            <div className="flex gap-2 mt-3">
              <button onClick={() => setEditingEvent(false)} className="flex-1 py-2 rounded-2xl text-sm"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>キャンセル</button>
              <button onClick={() => eventMutation.mutate(pickedEventId)} disabled={!pickedEventId || eventMutation.isPending}
                className="flex-1 py-2 rounded-2xl text-sm text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
                {eventMutation.isPending ? "保存中…" : "保存する"}
              </button>
            </div>
            {eventMutation.isError && (
              <p className="text-xs mt-2" style={{ color: "var(--color-brand)" }}>保存できませんでした。もう一度お試しください。</p>
            )}
          </div>
        )}
        {series.noAttendanceCheck && (
          <p className="text-sm my-2 px-3 py-2 rounded-xl" style={{ background: "rgba(90,140,92,0.10)", color: "var(--color-ink-700)" }}>
            📢 <span className="font-medium">お知らせの定例会です。</span>出欠のご返事は不要です。直前にはリマインドが届きます。
          </p>
        )}
        {series.isPaid && (
          <p className="text-sm my-2 px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-700)" }}>
            💴 <span className="font-medium">有料の定例会です。参加費：{series.feeAmount != null ? `${series.feeAmount.toLocaleString("ja-JP")}円` : "—"}</span>
            {series.feeNote && <span className="block text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>{series.feeNote}</span>}
          </p>
        )}
        {(series.skipHolidays || (series.excludedDates?.length ?? 0) > 0) && (
          <p className="text-xs my-1.5" style={{ color: "var(--color-ink-500)" }}>
            🗓️ 開催しない日：
            {series.skipHolidays ? "祝日" : ""}
            {series.skipHolidays && (series.excludedDates?.length ?? 0) > 0 ? "、" : ""}
            {(series.excludedDates ?? []).map((d) => d.replaceAll("-", "/")).join("、")}
          </p>
        )}
        <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
          対象: {series.targetMembers.map((m) => `${m.emoji} ${m.name}`).join("、") || "（対象者なし）"}
        </p>
      </div>

      </div>
      <div className="min-w-0">
      {series.status === "voting" && (
        <>
          {/* ---- 回答グリッド（通常ミーティングと同じ表示） ---- */}
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink-700)" }}>
                📊 回答状況
              </h2>
              {series.targetMembers.length > 1 && <RespondentOrderToggle order={respondentOrder} onChange={setRespondentOrder} />}
            </div>
            <div className="overflow-x-auto -mx-4 px-4">
              <table className="border-separate border-spacing-1 min-w-max">
                <thead>
                  <tr>
                    <th className="w-28 text-left" />
                    {series.candidates.map((cand) => {
                      const yesCount = countYes(cand);
                      const isTop = yesCount > 0 && yesCount === maxYesCount;
                      return (
                        <th key={cand.id} className="text-center pb-1">
                          <div className="relative px-2 py-1.5 rounded-xl text-xs font-medium leading-tight"
                            style={{
                              background: isTop ? "rgba(212,160,59,0.18)" : "var(--color-paper-200)",
                              color: "var(--color-ink-700)",
                              minWidth: "90px",
                              border: isTop ? "1.5px solid rgba(212,160,59,0.6)" : undefined,
                            }}>
                            {isTop && <div className="text-xs mb-0.5" style={{ color: "var(--color-accent)" }}>★最多</div>}
                            <div className="whitespace-nowrap">{cand.label}</div>
                            {cand.note && <div className="text-xs opacity-75 mt-0.5">{cand.note}</div>}
                            <div className="mt-1 font-bold text-sm" style={{ color: "var(--color-success)" }}>
                              ○{yesCount}
                            </div>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {sortRespondents(series.targetMembers, respondentOrder).map((m) => {
                    const isMe = m.id === user?.id;
                    return (
                      <Fragment key={m.id}>
                      <tr>
                        <td className="pr-2">
                          <div className="flex items-center gap-1.5">
                            <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-sm ${m.bgColor}`}>
                              {m.emoji}
                            </span>
                            <span className="text-xs font-medium truncate max-w-[72px]"
                              style={{ color: isMe ? "var(--color-brand)" : "var(--color-ink-700)" }}>
                              {isMe ? "あなた" : m.name}
                            </span>
                          </div>
                        </td>
                        {series.candidates.map((cand) => (
                          <td key={cand.id} className="text-center">
                            <AvailCell value={cand.respondents.find((r) => r.memberId === m.id)?.availability} />
                          </td>
                        ))}
                      </tr>
                      {/* 回答に添えられた一言コメント（主催者も、ほかの回答者も読める） */}
                      {series.comments?.[m.id] && (
                        <tr>
                          <td colSpan={series.candidates.length + 1} className="pb-1.5">
                            <div className="ml-7" style={{ width: "16rem" }}>
                              <CommentBubble text={series.comments[m.id]} />
                            </div>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* ---- 自分の回答入力 ---- */}
          <div className="card-paper rounded-3xl p-4 mb-5">
            <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-700)" }}>
              ✏️ あなたの回答（タップで切り替え）
            </h2>
            <div className="flex gap-2 flex-wrap mb-3">
              {series.candidates.map((cand, candIdx) => {
                const av = myAnswers[cand.id] ?? series.myResponses[cand.id];
                const s = availStyle(av);
                return (
                  <button key={cand.id} onClick={() => toggleMyAnswer(cand.id)}
                    className="flex flex-col items-center gap-1 px-3 py-2 rounded-2xl transition active:opacity-75"
                    style={{ background: av ? s.bg : "var(--color-paper-200)", border: `1.5px solid ${av ? s.color : "transparent"}` }}>
                    <span className="text-[10px]" style={{ color: "var(--color-ink-400)" }}>候補{candIdx + 1}</span>
                    <span className="text-xs" style={{ color: "var(--color-ink-600)" }}>{cand.label}</span>
                    <span className="text-xl font-bold" style={{ color: av ? s.color : "var(--color-ink-300)" }}>
                      {av ? s.label : "?"}
                    </span>
                  </button>
                );
              })}
            </div>
            <CandidateCalendarToggle
              slots={series.candidates.flatMap((cand, i) =>
                (cand.upcomingDates ?? []).map((d) => ({
                  id: cand.id, startAt: d.startsAt, endAt: d.endsAt, label: `候補${i + 1}`,
                  state: myAnswers[cand.id] ?? series.myResponses[cand.id],
                })))}
              onSlotClick={toggleMyAnswer}
              legend="各候補パターンの直近の開催日を表示しています。タップすると ○→△→× と切り替わります"
            />
            <div className="flex gap-1.5 text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
              {AVAIL_OPTIONS.map((o) => (
                <span key={o.value} style={{ color: o.color }}>{o.label}={o.value === "yes" ? "参加可" : o.value === "maybe" ? "未定" : "不参加"}</span>
              ))}
            </div>
            <ResponseCommentField
              value={commentDraft ?? series.myComment ?? ""}
              onChange={setCommentDraft}
              className="mb-3"
            />
            <button onClick={(e) => {
                const joining = Object.values(myAnswers).some((v) => v === "yes" || v === "maybe");
                if (joining && series.isPaid && !confirmPaidParticipation(series.feeAmount, series.feeNote)) return;
                respondMutation.mutate({ responses: myAnswers, comment: commentDraft ?? series.myComment ?? "", hold: holdScrollPosition(e.currentTarget) });
              }}
              disabled={(!hasEdited && commentDraft === null) || respondMutation.isPending}
              className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50 transition"
              style={{ background: "var(--color-brand)" }}>
              {respondMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              回答を送信する
            </button>
          </div>

          {series.isHost && (
            <div className="card-paper rounded-2xl px-4 py-4 mb-6" style={{ border: "1.5px solid rgba(212,160,59,0.3)" }}>
              <h3 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-800)" }}>🔒 主催者: パターンを確定する</h3>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
                終了条件（{formatEndCondition(series, tz)}）まで、確定したパターンで開催回がまとめて作成されます。
              </p>
              <div className="space-y-1.5 mb-3">
                {series.candidates.map((cand) => (
                  <label key={cand.id} className="flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer"
                    style={{ background: confirmCandidateId === cand.id ? "rgba(181,56,75,0.08)" : "var(--color-paper-200)" }}>
                    <input type="radio" name="confirmCandidate" checked={confirmCandidateId === cand.id}
                      onChange={() => setConfirmCandidateId(cand.id)} />
                    <span className="text-sm" style={{ color: "var(--color-ink-800)" }}>{cand.label}</span>
                  </label>
                ))}
              </div>

              {error && (
                <p className="text-xs text-center px-3 py-2 rounded-xl mb-3" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>{error}</p>
              )}

              <button onClick={handleConfirm} disabled={confirmMutation.isPending}
                className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
                style={{ background: "var(--color-success)" }}>
                {confirmMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <><CheckCircle size={15} />このパターンで確定する</>}
              </button>
            </div>
          )}

          {hostPanels}
        </>
      )}

      {(series.status === "confirmed" || series.status === "ended" || series.status === "cancelled") && (
        <>
          {upcoming.length > 0 && series.status === "confirmed" && (
            <div className="grid gap-2 mb-4">
              <button onClick={() => setShowScheduleText(true)} className="py-2.5 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                📋 確定した日程と会議URLをテキストで出力（メール・DM用）
              </button>
            </div>
          )}
          {upcoming.length > 0 && (
            <section className="mb-5">
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink-700)" }}>今後の開催回（{upcoming.length}件）</h2>
                {series.isHost && series.status === "confirmed" && (
                  <div className="ml-auto flex items-center gap-1.5">
                    {!selectMode && (
                      <button onClick={() => setShowChangeSchedule(true)}
                        className="text-xs font-medium px-3 py-1.5 rounded-full"
                        style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                        日程の変更・追加
                      </button>
                    )}
                    <button onClick={() => { setSelectMode((v) => !v); setSelectedIds(new Set()); setShowDeleteConfirm(false); setError(""); }}
                      className="text-xs font-medium px-3 py-1.5 rounded-full"
                      style={{ background: selectMode ? "var(--color-paper-300)" : "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                      {selectMode ? "選択をやめる" : "選んで削除"}
                    </button>
                  </div>
                )}
              </div>

              {selectMode && (
                <div className="flex items-center gap-2 mb-2 text-xs" style={{ color: "var(--color-ink-600)" }}>
                  <button onClick={() => setSelectedIds(selectedIds.size === upcoming.length ? new Set() : new Set(upcoming.map((o) => o.id)))}
                    className="px-3 py-1.5 rounded-full" style={{ background: "var(--color-paper-200)" }}>
                    {selectedIds.size === upcoming.length ? "すべて外す" : "すべて選ぶ"}
                  </button>
                  <span>{selectedIds.size}件選択中</span>
                </div>
              )}

              <div className="space-y-2">
                {upcoming.map((o, idx) => {
                  const text = (
                    <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>
                      {series.numberedTitles === false ? "" : `第${o.seriesOccurrenceIndex ?? idx + 1}回・`}{fmtDateJP(o.startsAt, tz)} {fmtTime(o.startsAt, tz)}
                      {o.endsAt ? `〜${fmtTime(o.endsAt, tz)}` : ""}
                    </p>
                  );
                  if (selectMode) {
                    const checked = selectedIds.has(o.id);
                    return (
                      <label key={o.id} className="card-paper rounded-2xl px-4 py-3 flex items-center gap-3 cursor-pointer"
                        style={checked ? { boxShadow: "0 0 0 1.5px var(--color-brand)" } : undefined}>
                        <input type="checkbox" checked={checked} className="w-4 h-4 shrink-0" style={{ accentColor: "var(--color-brand)" }}
                          onChange={() => setSelectedIds((prev) => { const next = new Set(prev); next.has(o.id) ? next.delete(o.id) : next.add(o.id); return next; })} />
                        <div className="flex-1 min-w-0">{text}</div>
                      </label>
                    );
                  }
                  return (
                    <Link key={o.id} to={`/meetings/${o.id}`}
                      className="card-paper rounded-2xl px-4 py-3 flex items-center gap-3 transition active:opacity-80">
                      <div className="flex-1 min-w-0">{text}</div>
                      <ChevronRight size={16} style={{ color: "var(--color-ink-400)" }} />
                    </Link>
                  );
                })}
              </div>

              {error && selectMode && (
                <p className="text-xs text-center px-3 py-2 rounded-xl mt-3" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>{error}</p>
              )}

              {selectMode && selectedIds.size > 0 && (
                <div className="mt-3">
                  {!showDeleteConfirm ? (
                    <button onClick={() => setShowDeleteConfirm(true)}
                      className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2"
                      style={{ background: "var(--color-brand)" }}>
                      <Trash2 size={15} />選んだ{selectedIds.size}件を削除する
                    </button>
                  ) : (
                    <div className="card-paper rounded-2xl px-4 py-4" style={{ border: "1.5px solid rgba(181,56,75,0.3)" }}>
                      <p className="text-sm mb-1" style={{ color: "var(--color-ink-800)" }}>
                        選んだ{selectedIds.size}件の開催回を削除します。元に戻せません。
                      </p>
                      <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
                        削除した分は「第◯回」の番号が詰められ、カレンダーに入れた予定も更新されます。よろしいですか？
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button onClick={() => setShowDeleteConfirm(false)}
                          className="py-2.5 rounded-xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                          やめる
                        </button>
                        <button onClick={() => deleteOccurrencesMutation.mutate([...selectedIds])} disabled={deleteOccurrencesMutation.isPending}
                          className="py-2.5 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
                          style={{ background: "var(--color-brand)" }}>
                          {deleteOccurrencesMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : "削除する"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {upcoming.length === 0 && series.isHost && series.status === "confirmed" && (
            <section className="mb-5">
              <button onClick={() => setShowChangeSchedule(true)}
                className="w-full py-2.5 rounded-2xl text-sm font-medium"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                ＋ 開催日を追加する
              </button>
            </section>
          )}

          {past.length > 0 && (
            <section className="mb-5">
              <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-500)" }}>過去の開催回（{past.length}件）</h2>
              <div className="space-y-2">
                {past.map((o) => (
                  <Link key={o.id} to={`/meetings/${o.id}`}
                    className="card-paper rounded-2xl px-4 py-3 flex items-center gap-3 transition active:opacity-80 opacity-70">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium" style={{ color: "var(--color-ink-700)" }}>
                        {o.status === "cancelled" ? "キャンセル・" : series.numberedTitles === false ? "" : `第${o.seriesOccurrenceIndex}回・`}{fmtDateJP(o.startsAt, tz)} {fmtTime(o.startsAt, tz)}
                      </p>
                    </div>
                    {o.status === "cancelled" && <XCircle size={14} style={{ color: "var(--color-ink-400)" }} />}
                    <ChevronRight size={16} style={{ color: "var(--color-ink-400)" }} />
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* リマインド（日程のあと） */}
          {upcoming.length > 0 && series.status === "confirmed" && (
            <EventReminderSetting kind="series" id={series.id} ownLabel="この定例会の全回に共通の設定" className="mb-4" />
          )}

          {/* 主催者メニューと、招待の管理（一番下） */}
          {series.isHost && upcoming.length > 0 && series.status === "confirmed" && (
            <div className="grid gap-2 mb-4">
              <button onClick={() => { setUrlsError(null); setShowUrlsModal(true); }} className="py-2.5 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                📹 各回の会議URLをまとめて設定
              </button>
            </div>
          )}
          {hostPanels}

          {series.isHost && series.status === "confirmed" && (
            <div className="mt-6">
              {!showCancelConfirm ? (
                <button onClick={() => setShowCancelConfirm(true)}
                  className="w-full py-3 rounded-2xl text-sm font-medium flex items-center justify-center gap-2"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-brand)" }}>
                  <Trash2 size={15} />定例会をキャンセルする
                </button>
              ) : (
                <div className="card-paper rounded-2xl px-4 py-4" style={{ border: "1.5px solid rgba(181,56,75,0.3)" }}>
                  <p className="text-sm mb-3" style={{ color: "var(--color-ink-800)" }}>
                    定例会をキャンセルすると、まだ開催されていない今後の回がすべてキャンセルされます。過去の開催回は履歴として残ります。よろしいですか？
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => setShowCancelConfirm(false)}
                      className="py-2.5 rounded-xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                      やめる
                    </button>
                    <button onClick={() => cancelMutation.mutate()} disabled={cancelMutation.isPending}
                      className="py-2.5 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
                      style={{ background: "var(--color-brand)" }}>
                      {cancelMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : "キャンセルする"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
      </div>
      </div>
      {showChangeSchedule && (
        <ChangeScheduleModal
          endpoint={`/meeting-series/${id}/occurrences/change`}
          mode="series"
          dates={upcoming.map((o, idx) => ({
            id: o.id, startsAt: o.startsAt, endsAt: o.endsAt,
            label: series.numberedTitles === false ? "" : `第${o.seriesOccurrenceIndex ?? idx + 1}回・`,
          }))}
          durationMinutes={(() => {
            const o = upcoming[0];
            const m = o?.endsAt ? Math.round((o.endsAt - o.startsAt) / 60) : 60;
            return m > 0 && m <= 720 ? m : 60;
          })()}
          onClose={() => setShowChangeSchedule(false)}
          onDone={() => {
            setShowChangeSchedule(false);
            qc.invalidateQueries({ queryKey: ["meeting-series", id] });
            qc.invalidateQueries({ queryKey: ["meeting-series"] });
            qc.invalidateQueries({ queryKey: ["meetings"] });
            qc.invalidateQueries({ queryKey: ["calendar"] });
          }}
        />
      )}
      {showScheduleText && (
        <ScheduleTextModal
          title={`【定例会】${series.title}`}
          hostName={series.hostName}
          items={upcoming.map((o) => ({ startsAt: o.startsAt, endsAt: o.endsAt, url: o.conferenceUrl }))}
          fallbackUrl={series.conferenceUrl}
          pageUrl={`${window.location.origin}/meetings/series/${id}`}
          onClose={() => setShowScheduleText(false)}
        />
      )}
      {showUrlsModal && (
        <SeriesConferenceUrlsModal
          occurrences={upcoming}
          numbered={series.numberedTitles !== false}
          pending={conferenceUrlsMutation.isPending}
          error={urlsError}
          onClose={() => setShowUrlsModal(false)}
          onSubmit={(p) => { setUrlsError(null); conferenceUrlsMutation.mutate(p); }}
        />
      )}
    </div>
  );
}

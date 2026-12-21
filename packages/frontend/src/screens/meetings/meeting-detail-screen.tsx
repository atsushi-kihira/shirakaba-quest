// =============================================================
// ミーティング詳細画面（レスポンスグリッド）
// =============================================================
import { useState, useEffect, Fragment } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, ChevronLeft, Check, Link as LinkIcon, Copy, CheckCircle, Edit2, UserPlus, Trash2, Video, X, Plus } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { useSettings } from "@/hooks/use-settings";
import { ActivityPostPrompt } from "@/components/activity-post-prompt";
import { NewPostModal, type GraphTeamLite } from "@/screens/collab/_activity-and-records";
import { CandidateCalendarToggle } from "@/components/candidate-calendar-view";
import { ConfirmDatesModal, type ConfirmBulkPayload } from "./_confirm-dates-modal";
import { MemberDmInvite } from "@/components/member-dm-invite";
import { ChangeScheduleModal } from "./_change-schedule-modal";
import { ScheduleTextModal } from "@/components/schedule-text-modal";
import { EventReminderSetting } from "@/components/reminder-settings";
import { ResponseCommentField, CommentBubble } from "@/components/response-comment";
import { DEFAULT_START_TIME, defaultEndTime, addMinutesToTime } from "@/lib/meeting-time";
import { confirmPaidParticipation } from "@/components/meeting-options-picker";
import { DescriptionEditor } from "@/components/description-editor";
import { DescriptionBody } from "@/components/description-body";
import { CustomFieldsSection } from "@/components/custom-fields-section";
import type { CustomField } from "@/lib/custom-fields";
import { AttachmentGallery } from "@/components/attachment-gallery";
import { docIsEmpty, effectiveDoc, hasDescription, plainToDoc, type RichDoc } from "@/lib/rich-doc";
import type { Attachment } from "@/lib/attachments";
import { RespondentOrderToggle } from "@/components/respondent-order-toggle";
import { sortRespondents, useRespondentOrder } from "@/lib/respondent-order";
import { holdScrollPosition } from "@/lib/hold-scroll";

type Availability = "yes" | "maybe" | "no";

type Candidate = { id: string; startsAt: number; endsAt: number | null; note: string | null; sortOrder: number; isConfirmed: number; conferenceUrl: string | null; addedByMemberId: string | null; addedByName: string | null };
type Respondent = {
  type: "member" | "external";
  id: string;
  name: string;
  emoji: string;
  bgColor: string;
  /** ふりがな（五十音順に並べるときに使う。ゲストは空） */
  furigana?: string;
  /** 最後に回答した時刻（日程・出欠のうち最新）。まだ回答していなければ null */
  respondedAt: number | null;
  answers: Record<string, Availability>;
  /** 回答に添えた一言コメント（全員に見える） */
  comment: string | null;
  hasResponded: boolean;
};
type ExternalInvitee = { id: string; name: string; email: string | null; token: string; createdAt: number; invitedAt?: number | null; company?: string | null };
type Meeting = {
  id: string; title: string; description: string | null;
  /** イベント種別で指定された、タイトル文字の色（セミナーなどの強調表示）。なければ null */
  titleColor?: string | null; typeEmoji?: string | null;
  /** 主催者が追加した入力項目（講師・定員など） */
  customFields: CustomField[];
  /** 書式つきの説明（なければ null。description は、その文章だけの版） */
  descriptionDoc: RichDoc | null;
  /** 説明に添付した画像・ファイル。定例会の回では、定例会に添付したもの */
  attachments: Attachment[]; seriesAttachments: Attachment[];
  host: { id: string; name: string; emoji: string } | null;
  hostMemberId: string; scope: string; teamId: string | null;
  collabTeamId: string | null;
  status: "open" | "confirmed" | "cancelled";
  confirmedCandidateId: string | null;
  confirmedStartsAt: number | null;
  eventCampaignId: string | null;
  registrationDeadline: number | null;
  deadline: number | null; createdAt: number;
  conferenceType: "manual" | "google_meet" | "zoom";
  conferenceUrl: string | null;
  seriesId: string | null;
  seriesOccurrenceIndex: number | null;
  inviteToken: string | null;
  /** 出欠を確認しない（お知らせのみ）会か */
  noAttendanceCheck: boolean;
  /** 有料の会か。有料のとき、参加費（円）と支払い方法などの補足 */
  isPaid: boolean;
  feeAmount: number | null;
  feeNote: string | null;
  /** グループで作成したミーティングの、グループ名（主催者にだけ返る） */
  groupName?: string | null;
};
type LinkedEvent = { id: string; title: string; multiplier: number | null };
type AttendanceRecord = { memberId: string; status: "attended" | "absent"; candidateId: string | null; pointsAwarded: number | null };
type DetailResponse = {
  data: {
    meeting: Meeting;
    candidates: Candidate[];
    respondents: Respondent[];
    externalInvitees: ExternalInvitee[];
    myAnswers: Record<string, Availability>;
    myComment: string;
    isHost: boolean;
    declinedMemberIds: string[];
    myDeclined: boolean;
    maxCandidates: number;
    lastReminderSentAt: number | null;
    linkedEvent: LinkedEvent | null;
    myAttendances: { status: "attended" | "absent"; candidateId: string | null; pointsAwarded: number | null }[];
    attendances: AttendanceRecord[];
    availableConferenceTypes: ("google_meet" | "zoom")[];
    collabTeamName: string | null;
    collabTeamType: "power" | "loose" | null;
    pendingTeamActionItems: { id: string; task: string; assigneeName: string | null; dueDate: string | null }[];
  };
};

const AVAIL_OPTIONS: Array<{ value: Availability; label: string; color: string; bg: string }> = [
  { value: "yes",   label: "○",  color: "var(--color-success)", bg: "rgba(90,140,92,0.12)" },
  { value: "maybe", label: "△",  color: "#D4A03B",              bg: "rgba(212,160,59,0.12)" },
  { value: "no",    label: "×",  color: "var(--color-ink-400)", bg: "var(--color-paper-200)" },
];

function availStyle(av: Availability | undefined) {
  const opt = AVAIL_OPTIONS.find((o) => o.value === av);
  return opt ?? AVAIL_OPTIONS[2];
}

function formatCandidateDate(ts: number, endsAt: number | null): { date: string; time: string } {
  const d = new Date(ts * 1000);
  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
  const date = `${d.getMonth() + 1}/${d.getDate()}(${weekdays[d.getDay()]})`;
  const h = d.getHours().toString().padStart(2, "0");
  const m = d.getMinutes().toString().padStart(2, "0");
  const startT = `${h}:${m}`;

  if (endsAt) {
    const e = new Date(endsAt * 1000);
    const eh = e.getHours().toString().padStart(2, "0");
    const em = e.getMinutes().toString().padStart(2, "0");
    return { date, time: `${startT}〜${eh}:${em}` };
  }
  return { date, time: startT === "00:00" ? "" : startT };
}

// 候補日追加フォーム用の行データ（meeting-new-screen.tsx と同じ入力パターン）
type NewCandidateRow = { date: string; time: string; endTime: string };
function emptyCandidateRow(): NewCandidateRow {
  return { date: "", time: DEFAULT_START_TIME, endTime: defaultEndTime(60) };
}
function rowToUnixTimestamp(date: string, time: string): number {
  const dt = time ? new Date(`${date}T${time}:00`) : new Date(`${date}T00:00:00`);
  return Math.floor(dt.getTime() / 1000);
}
function todayDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function toDateTimeStr(ts: number): { date: string; time: string } {
  const d = new Date(ts * 1000);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return { date, time };
}

function AvailCell({ value }: { value: Availability | undefined }) {
  const s = availStyle(value);
  return (
    <div className="flex items-center justify-center w-10 h-10 rounded-xl text-base font-bold"
      style={{ background: value ? s.bg : "var(--color-paper-200)", color: value ? s.color : "var(--color-ink-300)" }}>
      {value ? s.label : "—"}
    </div>
  );
}

function countYes(respondents: Respondent[], candidateId: string): number {
  return respondents.filter((r) => r.answers[candidateId] === "yes").length;
}

// 確定済み候補日のセルにRSVP出欠を表示するためのステータス解決
// 1人が複数の確定日にそれぞれ個別の出席記録を持てるため、まずcandidateIdが完全一致する記録を探す。
// 旧データ（candidateIdがnullで1件のみ）は後方互換のフォールバックで拾う。
function getAttendanceForCell(
  memberId: string,
  candidateId: string,
  isConfirmed: boolean,
  attendances: AttendanceRecord[],
  totalConfirmedCount: number,
): "attended" | "absent" | null {
  if (!isConfirmed) return null;
  const myAtts = attendances.filter((a) => a.memberId === memberId);
  if (myAtts.length === 0) return null;
  const exact = myAtts.find((a) => a.candidateId === candidateId);
  if (exact) return exact.status;
  const legacy = myAtts.find((a) => a.candidateId === null);
  if (legacy) {
    if (legacy.status === "absent") return "absent"; // 全日程を欠席
    if (legacy.status === "attended" && totalConfirmedCount === 1) return "attended"; // 確定日が1つのみなら自明
  }
  return null;
}

function RSVPCell({ attendanceStatus, availability }: {
  attendanceStatus: "attended" | "absent" | null;
  availability: Availability | undefined;
}) {
  // RSVP参加表明はスケジューリングの○と同等に扱う
  if (attendanceStatus === "attended") return <AvailCell value="yes" />;
  if (attendanceStatus === "absent") {
    return (
      <div className="flex items-center justify-center w-10 h-10 rounded-xl text-base"
        style={{ background: "rgba(0,0,0,0.06)", color: "var(--color-ink-400)" }}>
        ❌
      </div>
    );
  }
  return <AvailCell value={availability} />;
}

export function MeetingDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const { termExternalGuest } = useSettings();

  const [myAnswers, setMyAnswers] = useState<Record<string, Availability>>({});
  // 回答表の並び順（回答した順 / 五十音順）
  const [respondentOrder, setRespondentOrder] = useRespondentOrder();
  const [hasEdited, setHasEdited] = useState(false);
  // 回答に添える一言コメント（commentDirty: まだ送っていない書き換えがあるか）
  const [myComment, setMyComment] = useState("");
  const [commentDirty, setCommentDirty] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDoc, setDescDoc] = useState<RichDoc>(() => plainToDoc(""));
  // 説明を直したときに、対象者へ通知するか（既定は通知しない。直すたびに通知が届かないようにするため）
  const [descNotify, setDescNotify] = useState(false);
  const [showMemberPicker, setShowMemberPicker] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [showEventPicker, setShowEventPicker] = useState(false);
  const [manualConfUrl, setManualConfUrl] = useState("");
  const [settingUrlForCandidate, setSettingUrlForCandidate] = useState<string | null>(null);
  const [copiedConfUrl, setCopiedConfUrl] = useState<string>("");
  // 確定モーダル
  type ConfirmModal = { candidateId: string; dateText: string };
  const [confirmModal, setConfirmModal] = useState<ConfirmModal | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [showScheduleText, setShowScheduleText] = useState(false);
  const [showChangeSchedule, setShowChangeSchedule] = useState(false);
  const [sharedInviteUrl, setSharedInviteUrl] = useState<string | null>(null);
  const [copiedSharedUrl, setCopiedSharedUrl] = useState(false);
  // 出席確認後、活動タイムラインへの投稿を促すプロンプト（パイロット限定・相手が1名の時のみ）
  const [postPromptPartner, setPostPromptPartner] = useState<{ id: string; name: string } | null>(null);
  // パワーチーム・ゆるいチームのミーティングの場合は、上記の代わりにチーム固定の活動投稿モーダルを開く
  const [showTeamPostModal, setShowTeamPostModal] = useState(false);
  // 都合が悪い場合の連絡・候補日提案（参加者向け）
  const [showUnavailableForm, setShowUnavailableForm] = useState(false);
  const [unavailableMessage, setUnavailableMessage] = useState("");
  const [proposedCandidates, setProposedCandidates] = useState<NewCandidateRow[]>([]);
  // 候補日の追加（主催者向け）
  const [showHostAddForm, setShowHostAddForm] = useState(false);
  const [hostNewCandidates, setHostNewCandidates] = useState<NewCandidateRow[]>([emptyCandidateRow()]);
  // 候補日の編集
  const [editCandidateModal, setEditCandidateModal] = useState<{ id: string } & NewCandidateRow | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["meetings", id],
    queryFn: () => api.get<DetailResponse>(`/meetings/${id}`),
  });

  // このミーティングの所要時間。候補日時の追加・変更では開始日時だけを指定し、長さはこの共通の所要時間にする
  // （既存の候補の長さから求める。長さが未設定または12時間を超える異常な値のときは60分）
  const meetingDuration = (() => {
    const c = data?.data.candidates.find((x) => x.endsAt && x.endsAt > x.startsAt);
    const minutes = c ? Math.round(((c.endsAt as number) - c.startsAt) / 60) : 60;
    return minutes > 0 && minutes <= 720 ? minutes : 60;
  })();

  type MemberSummary = { id: string; name: string; emoji: string; bgColor: string };
  const { data: allMembersData } = useQuery({
    queryKey: ["members", "summary"],
    queryFn: () => api.get<{ data: MemberSummary[] }>("/members"),
    enabled: showMemberPicker,
  });

  type EventItem = { id: string; title: string; multiplier: number | null; linksToOneOnOne?: number };
  const { data: eventsData } = useQuery({
    queryKey: ["events", "active"],
    queryFn: () => api.get<{ data: EventItem[] }>("/events/active"),
    enabled: showEventPicker,
  });

  // パワーチーム・ゆるいチームのミーティングなら、活動投稿モーダルでチーム固定表示・
  // 担当者選択に使うメンバー一覧を取得する
  const collabTeamId = data?.data.meeting.collabTeamId ?? null;
  const { data: collabGraphData } = useQuery({
    queryKey: ["collab", "graph"],
    queryFn: () => api.get<{ data: { teams: GraphTeamLite[] } }>("/collab/graph"),
    enabled: !!collabTeamId,
  });
  const meetingTeam: GraphTeamLite | undefined = collabGraphData?.data.teams.find((t) => t.id === collabTeamId);

  // サーバーからデータが届いたら myAnswers を初期化（まだ手動編集していない場合のみ）
  useEffect(() => {
    if (data && !hasEdited) {
      setMyAnswers(data.data.myAnswers ?? {});
    }
  }, [data, hasEdited]);
  useEffect(() => {
    if (data && !commentDirty) setMyComment(data.data.myComment ?? "");
  }, [data, commentDirty]);

  // inviteToken が既に発行済みの場合は共有URLを初期化
  useEffect(() => {
    const token = data?.data?.meeting?.inviteToken;
    if (token && !sharedInviteUrl) {
      setSharedInviteUrl(`${window.location.origin}/schedule/invite/${token}`);
    }
  }, [data]);

  // 回答したらすぐ、回答表に自分の回答を反映する（サーバーの確認を待たない）。失敗したら元に戻す
  const patchDetail = (fn: (d: DetailResponse["data"]) => DetailResponse["data"]) =>
    qc.setQueryData<DetailResponse>(["meetings", id], (old) => (old ? { ...old, data: fn(old.data) } : old));

  type RespondVars = { answers: Record<string, Availability>; comment: string; hold: () => Promise<void> };
  const respondMutation = useMutation({
    mutationFn: ({ answers, comment }: RespondVars) =>
      api.post(`/meetings/${id}/respond`, { answers, comment }),
    onMutate: ({ answers, comment, hold }: RespondVars) => {
      const now = Math.floor(Date.now() / 1000);
      patchDetail((d) => ({
        ...d,
        myAnswers: { ...d.myAnswers, ...answers },
        respondents: d.respondents.map((r) =>
          r.type === "member" && r.id === user?.id
            ? { ...r, answers: { ...r.answers, ...answers }, hasResponded: true, respondedAt: now, comment: comment.trim() || null }
            : r),
      }));
      void hold();
    },
    onSuccess: async (_res, { hold }) => {
      setHasEdited(false);
      setCommentDirty(false);
      qc.invalidateQueries({ queryKey: ["meetings"] });
      await qc.invalidateQueries({ queryKey: ["meetings", id] });
      await hold();
    },
    onError: () => { qc.invalidateQueries({ queryKey: ["meetings", id] }); },
  });

  const confirmMutation = useMutation({
    mutationFn: ({ candidateId, deferNotification }: { candidateId: string; deferNotification?: boolean }) =>
      api.patch(`/meetings/${id}/confirm`, { candidateId, deferNotification }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meetings", id] }),
  });

  const addCandidatesMutation = useMutation({
    mutationFn: (payload: { candidates?: Array<{ startsAt: number; endsAt?: number }>; message?: string }) =>
      api.post(`/meetings/${id}/candidates`, payload),
    onSuccess: () => {
      setShowUnavailableForm(false);
      setUnavailableMessage("");
      setProposedCandidates([]);
      setShowHostAddForm(false);
      setHostNewCandidates([emptyCandidateRow()]);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "候補日の追加に失敗しました";
      window.alert(msg);
    },
  });

  const removeCandidateMutation = useMutation({
    mutationFn: (candidateId: string) => api.delete(`/meetings/${id}/candidates/${candidateId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meetings", id] }),
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "候補日の削除に失敗しました";
      window.alert(msg);
    },
  });

  const editCandidateMutation = useMutation({
    mutationFn: ({ candidateId, startsAt, endsAt }: { candidateId: string; startsAt: number; endsAt?: number }) =>
      api.patch(`/meetings/${id}/candidates/${candidateId}`, { startsAt, endsAt }),
    onSuccess: () => {
      setEditCandidateModal(null);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "候補日の編集に失敗しました";
      window.alert(msg);
    },
  });

  // 確定後に、一言コメントだけを書き足す・直す（出欠は変えない）
  const commentMutation = useMutation({
    mutationFn: (comment: string) => api.put(`/meetings/${id}/comment`, { comment }),
    onSuccess: () => {
      setCommentDirty(false);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
    onError: (err: unknown) => {
      window.alert(err instanceof Error ? err.message : "コメントを保存できませんでした。もう一度お試しください");
    },
  });

  const declineMutation = useMutation({
    mutationFn: () => api.post(`/meetings/${id}/decline`, {}),
    onSuccess: () => {
      setCommentDirty(false);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
  });

  const undeclineMutation = useMutation({
    mutationFn: () => api.delete(`/meetings/${id}/decline`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meetings", id] }),
  });

  const remindMutation = useMutation({
    mutationFn: () => api.post<{ data: { remindedCount: number }; message?: string }>(`/meetings/${id}/remind`, {}),
    onSuccess: (res) => {
      window.alert(res.message ?? `${res.data.remindedCount}人にリマインダーを送信しました`);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "リマインダーの送信に失敗しました";
      window.alert(msg);
    },
  });

  // 複数の日程をまとめて確定し、会議URLもまとめて設定する（関係者への通知メールは1通にまとまる）
  const confirmBulkMutation = useMutation({
    mutationFn: (payload: ConfirmBulkPayload) => api.post(`/meetings/${id}/confirm-bulk`, payload),
    onSuccess: () => {
      setConfirmModal(null);
      setConfirmError(null);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
      qc.invalidateQueries({ queryKey: ["meetings"] });
      qc.invalidateQueries({ queryKey: ["meetings", "notifications"] });
    },
    onError: (e) => setConfirmError(e instanceof ApiError ? e.message : "エラーが発生しました。もう一度お試しください。"),
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.delete(`/meetings/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["meetings"] });
      navigate("/meetings");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/meetings/${id}/delete`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["meetings"] });
      navigate("/meetings");
    },
  });

  const sharedInviteMutation = useMutation({
    mutationFn: () => api.post<{ data: { inviteToken: string } }>(`/meetings/${id}/invite`, {}),
    onSuccess: (res) => {
      const token = res.data.inviteToken;
      setSharedInviteUrl(`${window.location.origin}/schedule/invite/${token}`);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
  });

  const customFieldsMutation = useMutation({
    mutationFn: (fields: CustomField[] | undefined) => api.patch(`/meetings/${id}/custom-fields`, { customFields: fields ?? null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["meetings", id] }); },
  });

  const descMutation = useMutation({
    mutationFn: (doc: RichDoc) =>
      api.patch(`/meetings/${id}/description`, { descriptionDoc: docIsEmpty(doc) ? null : doc, notify: descNotify }),
    onSuccess: () => {
      setEditingDesc(false);
      setDescNotify(false);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
  });

  const inviteMemberMutation = useMutation({
    mutationFn: (memberId: string) =>
      api.post(`/meetings/${id}/invite-member`, { memberId }),
    onSuccess: () => {
      setShowMemberPicker(false);
      setMemberSearch("");
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (memberId: string) =>
      api.delete(`/meetings/${id}/invitees/${memberId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meetings", id] }),
  });

  const removeExternalMutation = useMutation({
    mutationFn: (externalId: string) =>
      api.delete(`/meetings/${id}/external/${externalId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["meetings", id] }),
  });

  const linkEventMutation = useMutation({
    mutationFn: (eventCampaignId: string | null) =>
      api.patch(`/meetings/${id}/event`, { eventCampaignId }),
    onSuccess: () => {
      setShowEventPicker(false);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
    },
  });

  const conferenceMutation = useMutation({
    mutationFn: (body: { type: "manual" | "google_meet" | "zoom"; url?: string; justConfirmed?: boolean }) =>
      api.patch(`/meetings/${id}/conference`, body),
    onSuccess: () => {
      setManualConfUrl("");
      setSettingUrlForCandidate(null);
      qc.invalidateQueries({ queryKey: ["meetings", id] });
      qc.invalidateQueries({ queryKey: ["meetings", "notifications"] });
    },
  });

  type AttendanceVars = { status: "attended" | "absent"; candidateId?: string | null; hold?: () => Promise<void> };
  const attendanceMutation = useMutation({
    mutationFn: ({ status, candidateId }: AttendanceVars) =>
      // 書き換えた一言コメントがあれば、出欠といっしょに送る
      api.post<{ ok: boolean; pointsAwarded: number }>(`/meetings/${id}/attendance`, { status, candidateId, ...(commentDirty && { comment: myComment }) }),
    onMutate: ({ status, candidateId, hold }: AttendanceVars) => {
      // 日程を指定した出欠は、回答表にすぐ反映する（全日程の欠席は、サーバーの結果を待つ）
      if (candidateId && user?.id) {
        const me = user.id;
        const now = Math.floor(Date.now() / 1000);
        patchDetail((d) => {
          const prev = d.attendances.find((a) => a.memberId === me && a.candidateId === candidateId);
          const rec: AttendanceRecord = { memberId: me, status, candidateId, pointsAwarded: prev?.pointsAwarded ?? null };
          return {
            ...d,
            attendances: [...d.attendances.filter((a) => !(a.memberId === me && a.candidateId === candidateId)), rec],
            myAttendances: [...d.myAttendances.filter((a) => a.candidateId !== candidateId), { status, candidateId, pointsAwarded: rec.pointsAwarded }],
            respondents: d.respondents.map((r) => (r.type === "member" && r.id === me ? { ...r, respondedAt: now } : r)),
          };
        });
      }
      void hold?.();
    },
    onError: () => { qc.invalidateQueries({ queryKey: ["meetings", id] }); },
    onSuccess: async (_res, variables) => {
      setCommentDirty(false);
      qc.invalidateQueries({ queryKey: ["meetings", "pending-attendance"] });
      qc.invalidateQueries({ queryKey: ["ranking", "me"] });
      await qc.invalidateQueries({ queryKey: ["meetings", id] });
      await variables.hold?.();
      // 出席（参加した）を記録した時、活動タイムラインへの投稿を促す。
      // パワーチーム・ゆるいチームのミーティング（定例会含む）なら、チーム固定の投稿モーダルを開く。
      // それ以外（相手が1名だけの1to1的なミーティング）は、従来通りの簡易プロンプトを出す。
      if (variables.status === "attended") {
        if (data?.data.meeting.scope === "collab_team" && data.data.meeting.collabTeamId) {
          setShowTeamPostModal(true);
        } else {
          const others = (data?.data.respondents ?? []).filter((r) => r.type === "member" && r.id !== user?.id);
          if (others.length === 1) {
            setPostPromptPartner({ id: others[0].id, name: others[0].name });
          }
        }
      }
    },
  });

  if (isLoading || !data) {
    return (
      <div className="flex justify-center items-center min-h-screen">
        <Loader2 size={28} className="animate-spin" style={{ color: "var(--color-brand)" }} />
      </div>
    );
  }

  const { meeting, candidates, respondents, externalInvitees, isHost, linkedEvent, myAttendances, attendances, availableConferenceTypes, myDeclined, maxCandidates, collabTeamName, collabTeamType, pendingTeamActionItems } = data.data;
  const confirmedCandidates = candidates.filter((c) => c.isConfirmed === 1).sort((a, b) => a.startsAt - b.startsAt);
  const candidateSlotsLeft = maxCandidates - candidates.length;

  // 有料の会は、参加を登録する前に、有料であることを確認してもらう
  // 回答ボタン（button）を渡すと、回答したあとも、その場所から画面の位置が動かないようにする
  const answerAttendance = (vars: { status: "attended" | "absent"; candidateId?: string | null }, button: Element) => {
    attendanceMutation.mutate({ ...vars, hold: holdScrollPosition(button) });
  };
  const requestAttendance = (vars: { status: "attended" | "absent"; candidateId?: string | null }, button: Element) => {
    if (vars.status === "attended" && meeting.isPaid && !confirmPaidParticipation(meeting.feeAmount, meeting.feeNote)) return;
    answerAttendance(vars, button);
  };
  const requestRespond = (button: Element) => {
    const joining = Object.values(myAnswers).some((v) => v === "yes" || v === "maybe");
    if (joining && meeting.isPaid && !confirmPaidParticipation(meeting.feeAmount, meeting.feeNote)) return;
    respondMutation.mutate({ answers: myAnswers, comment: myComment, hold: holdScrollPosition(button) });
  };

  // 指定した候補日に対する自分の出席予定を探す（旧データはcandidateIdがnullで1件のみ保持しているため後方互換で拾う）
  const findMyAttendance = (candidateId: string) =>
    myAttendances.find((a) => a.candidateId === candidateId)
    ?? (myAttendances.length === 1 && myAttendances[0].candidateId === null ? myAttendances[0] : undefined);
  // 「出席確認」（開催後）セクションは最も早い確定日を対象に表示する
  const myAttendanceForEarliestDate = confirmedCandidates[0] ? findMyAttendance(confirmedCandidates[0].id) : undefined;

  const nowSec = Math.floor(Date.now() / 1000);
  const sortedRespondents = sortRespondents(respondents, respondentOrder);
  const maxYesCount = Math.max(0, ...candidates.map((c) => countYes(respondents, c.id)));

  function formatDeadline(ts: number): string {
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function toggleMyAnswer(candidateId: string) {
    if (meeting.status !== "open") return;
    setHasEdited(true);
    setMyAnswers((prev) => {
      const cur = prev[candidateId];
      const next: Availability = cur === "yes" ? "maybe" : cur === "maybe" ? "no" : "yes";
      return { ...prev, [candidateId]: next };
    });
  }

  async function copySharedUrl() {
    if (!sharedInviteUrl) return;
    await navigator.clipboard.writeText(sharedInviteUrl).catch(() => {});
    setCopiedSharedUrl(true);
    setTimeout(() => setCopiedSharedUrl(false), 2000);
  }

  function startEditDesc() {
    setDescDoc(effectiveDoc(meeting.descriptionDoc, meeting.description) ?? plainToDoc(""));
    setEditingDesc(true);
  }

  // 説明の下に並べるファイル：定例会全体のものと、この回のもの
  const allAttachments = [...meeting.seriesAttachments, ...meeting.attachments];
  const scopeLabel: Record<string, string> = { all: "全メンバー", team: "ギルド", selected: "指定メンバー" };

  return (
    <div className="px-4 py-6 pb-24 max-w-2xl lg:max-w-6xl mx-auto">
      {/* ヘッダー */}
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate("/meetings")} className="p-2 rounded-2xl hover:opacity-70"
          style={{ background: "var(--color-paper-200)" }}>
          <ChevronLeft size={18} style={{ color: "var(--color-ink-600)" }} />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-semibold truncate" style={{ fontFamily: "var(--font-klee)", color: meeting.titleColor ?? "var(--color-ink-900)" }}>
            {meeting.typeEmoji ? `${meeting.typeEmoji} ` : ""}{meeting.title}
          </h1>
          <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
            {meeting.host?.emoji} {meeting.host?.name}さん主催 ・{" "}
            {meeting.scope === "collab_team"
              ? `${collabTeamType === "power" ? "⚡" : "🌿"} ${collabTeamName ?? "チーム"}`
              : scopeLabel[meeting.scope]}
          </p>
          {meeting.seriesId && (
            <button onClick={() => navigate(`/meetings/series/${meeting.seriesId}`)}
              className="text-xs mt-0.5" style={{ color: "var(--color-brand)" }}>
              🔁 定例会{meeting.seriesOccurrenceIndex ? `の第${meeting.seriesOccurrenceIndex}回` : "の開催回"}です（シリーズ全体を見る）
            </button>
          )}
        </div>
        {/* ステータスバッジ */}
        {meeting.status === "confirmed" && (
          <span className="shrink-0 flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium"
            style={{ background: "rgba(90,140,92,0.12)", color: "var(--color-success)" }}>
            <CheckCircle size={11} />確定済み
          </span>
        )}
        {meeting.status === "cancelled" && (
          <span className="shrink-0 text-xs px-2 py-1 rounded-full font-medium"
            style={{ background: "var(--color-paper-300)", color: "var(--color-ink-400)" }}>
            キャンセル
          </span>
        )}
      </div>

      {/* PCでは2列：左＝説明・日程・回答状況、右＝自分の回答・出欠・主催者メニュー・招待の管理（スマホは従来どおり縦に並ぶ） */}
      <div className="lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-6 lg:items-start">
      <div className="min-w-0">
      {/* 説明（タイトルのすぐ下。主催者は編集できる） */}
      {isHost ? (
        <div className="mb-4">
          {editingDesc ? (
            <div className="card-paper rounded-2xl p-3 space-y-2">
              <DescriptionEditor
                doc={descDoc}
                onDocChange={setDescDoc}
                attachments={meeting.attachments}
                onAttachmentsChange={() => qc.invalidateQueries({ queryKey: ["meetings", id] })}
                owner={{ type: "meeting", id: meeting.id }}
                placeholder="詳細・場所・連絡事項など（文字の大きさ・色・写真も使えます）"
              />
              {meeting.seriesAttachments.length > 0 && (
                <div className="px-1">
                  <p className="text-[11px] mb-1" style={{ color: "var(--color-ink-400)" }}>定例会全体に添付されているファイル（定例会のページで変更できます）</p>
                  <AttachmentGallery attachments={meeting.seriesAttachments} />
                </div>
              )}
              <p className="px-1 text-[11px]" style={{ color: "var(--color-ink-400)" }}>
                {meeting.seriesId
                  ? "ここで添付したファイルは、この回にだけ表示されます。ファイルの追加・削除は、「保存する」を押さなくても、すぐに反映されます。文章と写真は、「保存する」を押すと反映されます。"
                  : "添付したファイル（PDFなど）の追加・削除は、「保存する」を押さなくても、すぐに反映されます。文章と写真は、「保存する」を押すと反映されます。"}
              </p>
              <label className="flex items-start gap-2 px-1 text-xs cursor-pointer" style={{ color: "var(--color-ink-600)" }}>
                <input
                  type="checkbox"
                  checked={descNotify}
                  onChange={(e) => setDescNotify(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  📣 この変更を、メンバーと回答済みのゲストにメール・通知でお知らせする
                  <span className="block mt-0.5" style={{ color: "var(--color-ink-400)" }}>
                    {descNotify ? "保存と同時に、お知らせが届きます。" : "チェックしなければ、お知らせは送らず、内容だけを更新します。"}
                  </span>
                </span>
              </label>
              <div className="flex gap-2">
                <button
                  onClick={() => descMutation.mutate(descDoc)}
                  disabled={descMutation.isPending}
                  className="flex-1 py-2 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
                  style={{ background: "var(--color-brand)" }}
                >
                  {descMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                  {descNotify ? "保存して通知する" : "保存する"}
                </button>
                <button
                  onClick={() => { setEditingDesc(false); setDescNotify(false); }}
                  className="px-4 py-2 rounded-xl text-sm"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}
                >
                  キャンセル
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                {hasDescription(meeting.descriptionDoc, meeting.description, allAttachments)
                  ? <DescriptionBody doc={meeting.descriptionDoc} plain={meeting.description} attachments={allAttachments} />
                  : <p className="text-sm italic" style={{ color: "var(--color-ink-300)" }}>詳細未設定</p>}
              </div>
              <button
                onClick={startEditDesc}
                className="shrink-0 flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-xl"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}
              >
                <Edit2 size={12} />
                {hasDescription(meeting.descriptionDoc, meeting.description, allAttachments) ? "詳細を更新" : "詳細を追加"}
              </button>
            </div>
          )}
        </div>
      ) : (
        hasDescription(meeting.descriptionDoc, meeting.description, allAttachments) && (
          <DescriptionBody className="mb-4" doc={meeting.descriptionDoc} plain={meeting.description} attachments={allAttachments} />
        )
      )}

      {/* 追加項目（講師・定員など。説明のすぐ下。主催者は編集できる） */}
      <CustomFieldsSection
        className="mb-4"
        fields={meeting.customFields ?? []}
        canEdit={isHost}
        saving={customFieldsMutation.isPending}
        saveError={customFieldsMutation.isError ? "保存できませんでした。もう一度お試しください" : undefined}
        onSave={async (fields) => { try { await customFieldsMutation.mutateAsync(fields); return true; } catch { return false; } }}
        hint="保存すると、すぐに反映されます。お知らせ（メール・通知）は送りません。"
      />

      {/* 開催のしかた（出欠を確認しない・有料） */}
      {meeting.noAttendanceCheck && (
        <div className="mb-4 p-3 rounded-2xl text-sm" style={{ background: "rgba(90,140,92,0.10)", border: "1px solid rgba(90,140,92,0.3)", color: "var(--color-ink-700)" }}>
          📢 <span className="font-medium">お知らせのミーティングです。</span>出欠のご返事は不要です。直前にはリマインドが届きます。
        </div>
      )}
      {meeting.isPaid && (
        <div className="mb-4 p-3 rounded-2xl text-sm" style={{ background: "rgba(212,160,59,0.12)", border: "1px solid rgba(212,160,59,0.35)", color: "var(--color-ink-700)" }}>
          💴 <span className="font-medium">有料のミーティングです。参加費：{meeting.feeAmount != null ? `${meeting.feeAmount.toLocaleString("ja-JP")}円` : "—"}</span>
          {meeting.feeNote && <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>{meeting.feeNote}</p>}
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>参加を登録するときに、有料であることを確認するメッセージが表示されます。</p>
        </div>
      )}

      {/* パワーチーム・ゆるいチームのミーティングで、前回までの未完了アクションがある場合に表示 */}
      {pendingTeamActionItems.length > 0 && (
        <div className="mb-4 p-4 rounded-2xl" style={{ background: "rgba(212,160,59,0.10)", border: "1px solid rgba(212,160,59,0.3)" }}>
          <p className="text-xs font-semibold mb-2" style={{ color: "var(--color-accent)" }}>
            📋 前回までの未完了アクション（{pendingTeamActionItems.length}件）
          </p>
          <div className="flex flex-col gap-1">
            {pendingTeamActionItems.map((item) => (
              <p key={item.id} className="text-xs" style={{ color: "var(--color-ink-700)" }}>
                ・{item.task}
                {(item.assigneeName || item.dueDate) && (
                  <span style={{ color: "var(--color-ink-400)" }}>
                    {" "}（{item.assigneeName ?? "担当未定"}{item.dueDate ? ` ・〜${item.dueDate}` : ""}）
                  </span>
                )}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* 確定日バナー（複数対応・会議URL管理を含む） */}
      {meeting.status === "confirmed" && confirmedCandidates.length > 0 && (
        <div className="mb-4 p-4 rounded-2xl space-y-4"
          style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.25)" }}>
          <p className="text-xs font-medium text-center" style={{ color: "var(--color-success)" }}>📅 日程確定</p>
          {confirmedCandidates.map((cand) => {
            const { date, time } = formatCandidateDate(cand.startsAt, cand.endsAt);
            const isSettingUrl = settingUrlForCandidate === cand.id;
            const confTypeLabel = cand.conferenceUrl
              ? (meeting.conferenceType === "zoom" ? "Zoom で参加" : meeting.conferenceType === "google_meet" ? "Meet で参加" : "参加する")
              : "";
            return (
              <div key={cand.id} className="space-y-2">
                <p className="text-center text-lg font-bold"
                  style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
                  {date} {time}
                </p>
                {cand.conferenceUrl ? (
                  /* URL設定済み: 参加ボタン + コピーボタン */
                  <div className="flex items-center gap-2 justify-center flex-wrap">
                    <a href={cand.conferenceUrl} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-2xl font-medium text-white"
                      style={{ background: "var(--color-success)" }}>
                      <Video size={13} />{confTypeLabel}
                    </a>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(cand.conferenceUrl!);
                        setCopiedConfUrl(cand.id);
                        setTimeout(() => setCopiedConfUrl(""), 2000);
                      }}
                      className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-2xl border transition"
                      style={{
                        borderColor: copiedConfUrl === cand.id ? "var(--color-success)" : "rgba(90,140,92,0.3)",
                        color: copiedConfUrl === cand.id ? "var(--color-success)" : "var(--color-ink-600)",
                        background: "white",
                      }}>
                      {copiedConfUrl === cand.id ? <Check size={12} /> : <Copy size={12} />}
                      {copiedConfUrl === cand.id ? "コピー済" : "URLコピー"}
                    </button>
                    {isHost && (
                      <button
                        onClick={() => { setSettingUrlForCandidate(isSettingUrl ? null : cand.id); setManualConfUrl(cand.conferenceUrl ?? ""); }}
                        className="inline-flex items-center gap-1 text-xs px-3 py-2 rounded-2xl border transition"
                        style={{ borderColor: "var(--color-paper-300)", color: "var(--color-ink-400)", background: "white" }}>
                        <Edit2 size={11} />変更
                      </button>
                    )}
                  </div>
                ) : null}
                {cand.conferenceUrl && (
                  <p className="text-xs text-center break-all px-2" style={{ color: "var(--color-ink-400)" }}>
                    {cand.conferenceUrl}
                  </p>
                )}
                {!cand.conferenceUrl && (
                  isHost ? (
                    /* URL未設定・ホスト: 設定ボタン or インライン設定パネル */
                    !isSettingUrl ? (
                      <div className="text-center">
                        <button
                          onClick={() => { setSettingUrlForCandidate(cand.id); setManualConfUrl(""); }}
                          className="inline-flex items-center gap-1.5 text-xs px-4 py-2 rounded-2xl font-medium border"
                          style={{ borderColor: "rgba(90,140,92,0.4)", color: "var(--color-success)", background: "white" }}>
                          <Video size={12} />会議URLを設定
                        </button>
                      </div>
                    ) : null
                  ) : (
                    /* URL未設定・非ホスト */
                    <p className="text-center text-xs" style={{ color: "var(--color-ink-400)" }}>
                      会議URLは後日お知らせします
                    </p>
                  )
                )}
                {/* インライン会議URL設定パネル（ホスト用） */}
                {isHost && isSettingUrl && (
                  <div className="rounded-2xl p-3 space-y-2"
                    style={{ background: "white", border: "1px solid rgba(90,140,92,0.3)" }}>
                    {availableConferenceTypes.length > 0 && (
                      <div className="flex gap-2">
                        {availableConferenceTypes.map((t) => (
                          <button key={t}
                            onClick={() => conferenceMutation.mutate({ type: t })}
                            disabled={conferenceMutation.isPending}
                            className="flex-1 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50"
                            style={{ background: "var(--color-success)" }}>
                            {conferenceMutation.isPending ? <Loader2 size={12} className="animate-spin inline" /> : t === "google_meet" ? "📹 Google Meet" : "📹 Zoom"}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input type="url" value={manualConfUrl}
                        onChange={(e) => setManualConfUrl(e.target.value)}
                        placeholder="URLを直接入力"
                        className="flex-1 px-3 py-2 rounded-xl border text-xs"
                        style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)" }} />
                      <button
                        onClick={() => conferenceMutation.mutate({ type: "manual", url: manualConfUrl })}
                        disabled={conferenceMutation.isPending || !manualConfUrl.trim()}
                        className="px-3 py-2 rounded-xl text-xs font-bold flex-shrink-0 disabled:opacity-50"
                        style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
                        保存
                      </button>
                      <button onClick={() => setSettingUrlForCandidate(null)}
                        className="px-2 py-2 rounded-xl text-xs flex-shrink-0"
                        style={{ color: "var(--color-ink-400)" }}>
                        取消
                      </button>
                    </div>
                    {conferenceMutation.isError && (
                      <p className="text-xs" style={{ color: "var(--color-brand)" }}>会議URLの設定に失敗しました</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {/* 確定したあとの日程変更（中止・日時変更・追加）。連絡のメールは、1人に1通にまとめて届く */}
          {isHost && !meeting.seriesId && (
            <div className="text-center pt-1">
              <button
                onClick={() => setShowChangeSchedule(true)}
                className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-2xl border font-medium transition"
                style={{ borderColor: "rgba(90,140,92,0.4)", color: "var(--color-ink-700)", background: "white" }}
              >
                <Edit2 size={13} />日程を変更する（中止・日時変更・追加）
              </button>
            </div>
          )}
        </div>
      )}

      {/* リマインド（これから開かれる確定日があるとき。受け取る本人が、自分への通知を設定する） */}
      {meeting.status === "confirmed" && confirmedCandidates.some((c) => c.startsAt > nowSec) && (
        <EventReminderSetting kind="meeting" id={meeting.id} className="mb-4" />
      )}

      {/* 募集締め切り表示 */}
      {meeting.status === "open" && meeting.registrationDeadline != null && (
        <div className="mb-4 px-4 py-2.5 rounded-2xl flex items-center gap-2"
          style={{
            background: meeting.registrationDeadline < nowSec ? "var(--color-paper-200)" : "rgba(181,56,75,0.06)",
            border: `1px solid ${meeting.registrationDeadline < nowSec ? "var(--color-paper-300)" : "rgba(181,56,75,0.2)"}`,
          }}>
          <span className="text-sm">📅</span>
          <p className="text-xs" style={{ color: meeting.registrationDeadline < nowSec ? "var(--color-ink-400)" : "var(--color-ink-600)" }}>
            {meeting.registrationDeadline < nowSec
              ? `募集期間終了（${formatDeadline(meeting.registrationDeadline)}まで）`
              : `募集締め切り: ${formatDeadline(meeting.registrationDeadline)}`}
          </p>
        </div>
      )}

      {/* 紐付きイベントバッジ */}
      {linkedEvent && (
        <div className="mb-4 px-4 py-2.5 rounded-2xl flex items-center gap-2"
          style={{ background: "rgba(212,160,59,0.12)", border: "1px solid rgba(212,160,59,0.3)" }}>
          <span className="text-base">🎯</span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold" style={{ color: "var(--color-accent)" }}>
              {linkedEvent.title}
            </p>
            {linkedEvent.multiplier != null && (
              <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                出席すると +{linkedEvent.multiplier}pt が付与されます
              </p>
            )}
          </div>
        </div>
      )}

      {/* ---- 回答グリッド（出欠を確認しない会では出さない） ---- */}
      {!meeting.noAttendanceCheck && (
      <div className="mb-5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink-700)" }}>
            📊 回答状況
          </h2>
          {respondents.length > 1 && <RespondentOrderToggle order={respondentOrder} onChange={setRespondentOrder} />}
        </div>
        <div className="overflow-x-auto -mx-4 px-4 lg:mx-0 lg:px-0">
          <table className="border-separate border-spacing-1 min-w-max">
            <thead>
              <tr>
                <th className="w-28 text-left" />
                {candidates.map((cand) => {
                  const { date, time } = formatCandidateDate(cand.startsAt, cand.endsAt);
                  const isConfirmed = cand.isConfirmed === 1;
                  const yesCount = countYes(respondents, cand.id);
                  const isTopCandidate = meeting.status === "open" && yesCount > 0 && yesCount === maxYesCount;
                  // 確定日程は日程調整の○とRSVP参加者を合算（重複なし）
                  const displayCount = isConfirmed
                    ? respondents.filter((r) => {
                        const hasYes = r.answers[cand.id] === "yes";
                        if (r.type !== "member") return hasYes;
                        const att = attendances.find((a) => a.memberId === r.id);
                        const hasRsvp = !!att && att.status === "attended" && (
                          att.candidateId === cand.id ||
                          (att.candidateId === null && confirmedCandidates.length === 1)
                        );
                        return hasYes || hasRsvp;
                      }).length
                    : yesCount;
                  const canModify = meeting.status !== "cancelled" && !isConfirmed
                    && (isHost || cand.addedByMemberId === user?.id);
                  const canRemove = canModify && candidates.length > 1;
                  return (
                    <th key={cand.id} className="text-center pb-1">
                      <div className={`relative px-2 py-1.5 rounded-xl text-xs font-medium leading-tight ${isConfirmed ? "ring-2" : ""}`}
                        style={{
                          background: isConfirmed
                            ? "rgba(90,140,92,0.15)"
                            : isTopCandidate
                              ? "rgba(212,160,59,0.18)"
                              : "var(--color-paper-200)",
                          color: isConfirmed ? "var(--color-success)" : "var(--color-ink-700)",
                          minWidth: "52px",
                          border: isTopCandidate && !isConfirmed ? "1.5px solid rgba(212,160,59,0.6)" : undefined,
                          ...(isConfirmed ? { "--tw-ring-color": "var(--color-success)" } as React.CSSProperties : {}),
                        }}>
                        {canModify && (
                          <button
                            onClick={() => {
                              const parts = toDateTimeStr(cand.startsAt);
                              const endParts = cand.endsAt ? toDateTimeStr(cand.endsAt).time : "";
                              setEditCandidateModal({ id: cand.id, date: parts.date, time: parts.time, endTime: endParts });
                            }}
                            className="absolute -top-1.5 -left-1.5 w-4 h-4 rounded-full flex items-center justify-center"
                            style={{ background: "var(--color-paper-50)", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}
                            title="この候補日を編集する"
                          >
                            <Edit2 size={9} />
                          </button>
                        )}
                        {canRemove && (
                          <button
                            onClick={() => {
                              if (window.confirm(`${date}${time ? " " + time : ""} の候補日を削除しますか？\n参加者に通知されます。`)) {
                                removeCandidateMutation.mutate(cand.id);
                              }
                            }}
                            className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full flex items-center justify-center"
                            style={{ background: "var(--color-paper-50)", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}
                            title="この候補日を削除する"
                          >
                            <X size={10} />
                          </button>
                        )}
                        {isTopCandidate && !isConfirmed && (
                          <div className="text-xs mb-0.5" style={{ color: "var(--color-accent)" }}>★最多</div>
                        )}
                        <div>{date}</div>
                        {time && <div className="text-xs opacity-75">{time}</div>}
                        <div className="mt-1 font-bold text-sm" style={{ color: "var(--color-success)" }}>
                          ○{displayCount}
                        </div>
                        {cand.addedByName && (
                          <div className="mt-0.5 text-xs whitespace-nowrap" style={{ color: "var(--color-ink-500)", opacity: 0.85 }}>
                            {cand.addedByName}さんが追加
                          </div>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sortedRespondents.map((r) => {
                const isMe = r.type === "member" && r.id === user?.id;
                return (
                  <Fragment key={`${r.type}-${r.id}`}>
                  <tr>
                    <td className="pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-sm ${r.bgColor}`}>
                          {r.emoji}
                        </span>
                        <span className="text-xs font-medium truncate max-w-[72px]"
                          style={{ color: isMe ? "var(--color-brand)" : "var(--color-ink-700)" }}>
                          {isMe ? "あなた" : r.name}
                        </span>
                      </div>
                    </td>
                    {candidates.map((cand) => {
                      const isConfirmed = cand.isConfirmed === 1;
                      const attendanceStatus = r.type === "member"
                        ? getAttendanceForCell(r.id, cand.id, isConfirmed, attendances, confirmedCandidates.length)
                        : null;
                      return (
                        <td key={cand.id} className="text-center">
                          <RSVPCell attendanceStatus={attendanceStatus} availability={r.answers[cand.id]} />
                        </td>
                      );
                    })}
                  </tr>
                  {/* 回答に添えられた一言コメント（主催者も、ほかの回答者も、この画面で読める） */}
                  {r.comment && (
                    <tr>
                      <td colSpan={candidates.length + 1} className="pb-1.5">
                        <div className="ml-7" style={{ width: "16rem" }}>
                          <CommentBubble text={r.comment} />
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
      )}

      {/* ---- 回答受付終了（回答期限超過） ---- */}
      {meeting.status === "open" && meeting.deadline != null && meeting.deadline < nowSec && (
        <div className="card-paper rounded-3xl p-4 mb-5 text-center">
          <p className="text-sm font-medium" style={{ color: "var(--color-ink-500)" }}>
            🔒 回答受付は終了しました（期限: {formatDeadline(meeting.deadline)}）
          </p>
        </div>
      )}

      </div>
      <div className="min-w-0">
      {/* ---- 辞退済みバナー（主催者以外） ---- */}
      {!isHost && myDeclined && (
        <div className="card-paper rounded-3xl p-4 mb-5 flex items-center gap-3">
          <span className="text-lg">🙇</span>
          <p className="flex-1 text-sm" style={{ color: "var(--color-ink-600)" }}>
            このミーティングを辞退しています
          </p>
          <button
            onClick={() => undeclineMutation.mutate()}
            disabled={undeclineMutation.isPending}
            className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-full disabled:opacity-50"
            style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
          >
            やっぱり参加する
          </button>
        </div>
      )}

      {/* ---- 自分の回答入力（open ミーティングのみ） ---- */}
      {meeting.status === "open" && !myDeclined && (meeting.deadline == null || meeting.deadline >= nowSec) && (
        <div className="card-paper rounded-3xl p-4 mb-5">
          <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-700)" }}>
            ✏️ あなたの回答（タップで切り替え）
          </h2>
          <div className="flex gap-2 flex-wrap mb-3">
            {candidates.map((cand, candIdx) => {
              const { date, time } = formatCandidateDate(cand.startsAt, cand.endsAt);
              const av = myAnswers[cand.id];
              const s = availStyle(av);
              return (
                <button
                  key={cand.id}
                  onClick={() => toggleMyAnswer(cand.id)}
                  className="flex flex-col items-center gap-1 px-3 py-2 rounded-2xl transition active:opacity-75"
                  style={{ background: av ? s.bg : "var(--color-paper-200)", border: `1.5px solid ${av ? s.color : "transparent"}` }}
                >
                  <span className="text-[10px]" style={{ color: "var(--color-ink-400)" }}>候補{candIdx + 1}</span>
                  <span className="text-xs" style={{ color: "var(--color-ink-600)" }}>{date}</span>
                  {time && <span className="text-xs" style={{ color: "var(--color-ink-400)" }}>{time}</span>}
                  <span className="text-xl font-bold" style={{ color: av ? s.color : "var(--color-ink-300)" }}>
                    {av ? s.label : "?"}
                  </span>
                </button>
              );
            })}
          </div>
          <CandidateCalendarToggle
            slots={candidates.map((cand, i) => ({
              id: cand.id, startAt: cand.startsAt, endAt: cand.endsAt ?? cand.startsAt + 3600,
              label: `候補${i + 1}`, state: myAnswers[cand.id],
            }))}
            onSlotClick={toggleMyAnswer}
            legend="候補をタップすると ○（参加可）→△（未定）→×（不参加）と切り替わります"
          />
          <div className="flex gap-1.5 text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
            {AVAIL_OPTIONS.map((o) => (
              <span key={o.value} style={{ color: o.color }}>{o.label}={o.value === "yes" ? "参加可" : o.value === "maybe" ? "未定" : "不参加"}</span>
            ))}
          </div>
          <ResponseCommentField
            value={myComment}
            onChange={(v) => { setMyComment(v); setCommentDirty(true); }}
            className="mb-3"
          />
          <button
            onClick={(e) => requestRespond(e.currentTarget)}
            disabled={(!hasEdited && !commentDirty) || respondMutation.isPending}
            className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50 transition"
            style={{ background: "var(--color-brand)" }}
          >
            {respondMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            回答を送信する
          </button>
        </div>
      )}

      {/* ---- 都合が悪い場合の連絡・候補日提案（open ミーティング・主催者以外） ---- */}
      {meeting.status === "open" && !isHost && !myDeclined && (
        <div className="card-paper rounded-3xl p-4 mb-5">
          {!showUnavailableForm ? (
            <button
              onClick={() => setShowUnavailableForm(true)}
              className="w-full text-sm font-medium text-left flex items-center gap-2"
              style={{ color: "var(--color-ink-500)" }}
            >
              😥 都合の良い日程がない場合はこちら
            </button>
          ) : (
            <>
              <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-700)" }}>
                😥 都合の良い日程がありません
              </h2>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
                主催者へメッセージを送ったり、あなたの都合の良い候補日を提案できます（どちらも任意です）。
              </p>
              <textarea
                value={unavailableMessage}
                onChange={(e) => setUnavailableMessage(e.target.value)}
                placeholder="主催者へのメッセージ（任意）"
                rows={3}
                className="w-full px-3 py-2 rounded-xl text-sm outline-none border mb-3"
                style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
              />
              <div className="space-y-2 mb-2">
                {proposedCandidates.map((cand, i) => (
                  <div key={i} className="rounded-2xl px-3 py-2" style={{ background: "var(--color-paper-100)" }}>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-xs font-medium" style={{ color: "var(--color-ink-500)" }}>提案する候補日 {i + 1}</span>
                      <button
                        onClick={() => setProposedCandidates(proposedCandidates.filter((_, idx) => idx !== i))}
                        className="ml-auto p-1 rounded-xl hover:opacity-70"
                        style={{ color: "var(--color-ink-400)" }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input type="date" value={cand.date} min={todayDateStr()}
                        onChange={(e) => setProposedCandidates(proposedCandidates.map((c, idx) => idx === i ? { ...c, date: e.target.value } : c))}
                        className="col-span-3 sm:col-span-1 px-2 py-1.5 rounded-xl text-xs outline-none border"
                        style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
                      <input type="time" value={cand.time}
                        onChange={(e) => setProposedCandidates(proposedCandidates.map((c, idx) => idx === i ? { ...c, time: e.target.value, endTime: addMinutesToTime(e.target.value, meetingDuration) } : c))}
                        className="col-span-3 sm:col-span-1 px-2 py-1.5 rounded-xl text-xs outline-none border"
                        style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
                      <p className="col-span-3 sm:col-span-1 px-2 py-1.5 text-xs" style={{ color: "var(--color-ink-500)" }}>
                        〜 {cand.time ? addMinutesToTime(cand.time, meetingDuration) : "--:--"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <button
                onClick={() => setProposedCandidates([...proposedCandidates, emptyCandidateRow()])}
                disabled={proposedCandidates.length >= candidateSlotsLeft}
                className="w-full py-2 rounded-2xl text-xs font-medium flex items-center justify-center gap-1.5 mb-1 disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
              >
                <Plus size={13} /> 候補日を提案する
              </button>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
                候補日は最大{maxCandidates}個まで（現在{candidates.length}個）
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => { setShowUnavailableForm(false); setUnavailableMessage(""); setProposedCandidates([]); }}
                  className="flex-1 py-2.5 rounded-2xl text-sm"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
                >
                  キャンセル
                </button>
                <button
                  onClick={() => {
                    const validCandidates = proposedCandidates
                      .filter((c) => c.date)
                      .map((c) => ({
                        startsAt: rowToUnixTimestamp(c.date, c.time),
                        endsAt: rowToUnixTimestamp(c.date, c.time) + meetingDuration * 60,
                      }));
                    addCandidatesMutation.mutate({
                      candidates: validCandidates.length > 0 ? validCandidates : undefined,
                      message: unavailableMessage.trim() || undefined,
                    });
                  }}
                  disabled={addCandidatesMutation.isPending || (!unavailableMessage.trim() && proposedCandidates.every((c) => !c.date))}
                  className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white disabled:opacity-50 flex items-center justify-center gap-2"
                  style={{ background: "var(--color-brand)" }}
                >
                  {addCandidatesMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  送信する
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ---- ミーティングの辞退（open ミーティング・主催者以外） ---- */}
      {meeting.status === "open" && !isHost && !myDeclined && (
        <div className="mb-5 text-center">
          <button
            onClick={() => {
              if (window.confirm("このミーティングを辞退しますか？\n主催者に通知されます。あとから「やっぱり参加する」で取り消せます。")) {
                declineMutation.mutate();
              }
            }}
            className="text-xs underline"
            style={{ color: "var(--color-ink-400)" }}
          >
            このミーティングを辞退する
          </button>
        </div>
      )}

      {/* ---- 候補日の追加（open ミーティング・主催者のみ） ---- */}
      {meeting.status === "open" && isHost && (
        <div className="card-paper rounded-3xl p-4 mb-5">
          {!showHostAddForm ? (
            <button
              onClick={() => setShowHostAddForm(true)}
              className="w-full text-sm font-medium text-left flex items-center gap-2"
              style={{ color: "var(--color-ink-500)" }}
            >
              ➕ 候補日を追加する
            </button>
          ) : (
            <>
              <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-700)" }}>
                ➕ 候補日を追加する
              </h2>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
                追加すると、参加者全員にもう一度ご都合の確認をお願いする通知が届きます。
              </p>
              <div className="space-y-2 mb-2">
                {hostNewCandidates.map((cand, i) => (
                  <div key={i} className="rounded-2xl px-3 py-2" style={{ background: "var(--color-paper-100)" }}>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-xs font-medium" style={{ color: "var(--color-ink-500)" }}>候補 {i + 1}</span>
                      {hostNewCandidates.length > 1 && (
                        <button
                          onClick={() => setHostNewCandidates(hostNewCandidates.filter((_, idx) => idx !== i))}
                          className="ml-auto p-1 rounded-xl hover:opacity-70"
                          style={{ color: "var(--color-ink-400)" }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <input type="date" value={cand.date} min={todayDateStr()}
                        onChange={(e) => setHostNewCandidates(hostNewCandidates.map((c, idx) => idx === i ? { ...c, date: e.target.value } : c))}
                        className="col-span-3 sm:col-span-1 px-2 py-1.5 rounded-xl text-xs outline-none border"
                        style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
                      <input type="time" value={cand.time}
                        onChange={(e) => setHostNewCandidates(hostNewCandidates.map((c, idx) => idx === i ? { ...c, time: e.target.value, endTime: addMinutesToTime(e.target.value, meetingDuration) } : c))}
                        className="col-span-3 sm:col-span-1 px-2 py-1.5 rounded-xl text-xs outline-none border"
                        style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
                      <p className="col-span-3 sm:col-span-1 px-2 py-1.5 text-xs" style={{ color: "var(--color-ink-500)" }}>
                        〜 {cand.time ? addMinutesToTime(cand.time, meetingDuration) : "--:--"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <button
                onClick={() => setHostNewCandidates([...hostNewCandidates, emptyCandidateRow()])}
                disabled={hostNewCandidates.length >= candidateSlotsLeft}
                className="w-full py-2 rounded-2xl text-xs font-medium flex items-center justify-center gap-1.5 mb-1 disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
              >
                <Plus size={13} /> 候補日を追加
              </button>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
                候補日は最大{maxCandidates}個まで（現在{candidates.length}個）
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => { setShowHostAddForm(false); setHostNewCandidates([emptyCandidateRow()]); }}
                  className="flex-1 py-2.5 rounded-2xl text-sm"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
                >
                  キャンセル
                </button>
                <button
                  onClick={() => {
                    const validCandidates = hostNewCandidates
                      .filter((c) => c.date)
                      .map((c) => ({
                        startsAt: rowToUnixTimestamp(c.date, c.time),
                        endsAt: rowToUnixTimestamp(c.date, c.time) + meetingDuration * 60,
                      }));
                    if (validCandidates.length === 0) return;
                    addCandidatesMutation.mutate({ candidates: validCandidates });
                  }}
                  disabled={addCandidatesMutation.isPending || hostNewCandidates.every((c) => !c.date)}
                  className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white disabled:opacity-50 flex items-center justify-center gap-2"
                  style={{ background: "var(--color-brand)" }}
                >
                  {addCandidatesMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  追加する
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ---- 参加予定の確認（確定後かつ未開催の日程がある場合）。主催者にも表示し、招待された人と同じUIで参加・不参加を回答できるようにする ---- */}
      {meeting.status === "confirmed" && !meeting.noAttendanceCheck && confirmedCandidates.some((c) => c.startsAt > nowSec) && (
        <div className="card-paper rounded-3xl p-4 mb-5">
          <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-700)" }}>
            📋 参加予定の確認
          </h2>

          {confirmedCandidates.filter((c) => c.startsAt > nowSec).length === 1 ? (
            /* ── 確定日程が1つ ── */
            <>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
                このミーティングに参加予定ですか？
              </p>
              {(() => {
                const onlyCandidate = confirmedCandidates.find((c) => c.startsAt > nowSec)!;
                const myAtt = findMyAttendance(onlyCandidate.id);
                // 回答の前後でボタンが同じ部品のままになるよう、同じ構造で描く（押したボタンの位置を保つため）
                const attending = myAtt?.status === "attended";
                const absent = myAtt?.status === "absent";
                return (
                  <div>
                    {myAtt && (
                      <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl mb-2"
                        style={{ background: attending ? "rgba(90,140,92,0.12)" : "var(--color-paper-200)" }}>
                        <span className="text-lg">{attending ? "✅" : "❌"}</span>
                        <p className="text-sm font-medium" style={{ color: attending ? "var(--color-success)" : "var(--color-ink-500)" }}>
                          {attending ? "参加予定" : "欠席予定"}
                        </p>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={(e) => requestAttendance({ status: "attended", candidateId: onlyCandidate.id }, e.currentTarget)}
                        disabled={attendanceMutation.isPending}
                        className={`flex-1 font-medium transition ${myAtt ? "py-2 rounded-xl text-xs" : "py-3 rounded-2xl text-sm text-white"}`}
                        style={{ background: attending || !myAtt ? "var(--color-success)" : "var(--color-paper-200)", color: attending || !myAtt ? "white" : "var(--color-ink-600)" }}
                      >
                        {!myAtt && attendanceMutation.isPending ? <Loader2 size={14} className="animate-spin mx-auto" /> : "✅ 参加する"}
                      </button>
                      <button
                        onClick={(e) => answerAttendance({ status: "absent", candidateId: onlyCandidate.id }, e.currentTarget)}
                        disabled={attendanceMutation.isPending}
                        className={`flex-1 font-medium transition ${myAtt ? "py-2 rounded-xl text-xs" : "py-3 rounded-2xl text-sm"}`}
                        style={{ background: absent ? "var(--color-ink-500)" : "var(--color-paper-200)", color: absent ? "white" : "var(--color-ink-600)" }}
                      >
                        ❌ 欠席する
                      </button>
                    </div>
                  </div>
                );
              })()}
            </>
          ) : (
            /* ── 確定日程が複数：日程ごとに独立して参加・欠席を選べる（両方参加も可） ── */
            <>
              <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
                日程ごとに参加予定を選んでください（両方に参加する場合はそれぞれ「参加する」を選んでください）
              </p>
              <div className="space-y-2 mb-3">
                {confirmedCandidates
                  .filter((c) => c.startsAt > nowSec)
                  .map((cand) => {
                    const { date, time } = formatCandidateDate(cand.startsAt, cand.endsAt);
                    const myAtt = findMyAttendance(cand.id);
                    const isAttending = myAtt?.status === "attended";
                    const isAbsent = myAtt?.status === "absent";
                    return (
                      <div key={cand.id} className="px-4 py-3 rounded-2xl"
                        style={{
                          background: isAttending ? "rgba(90,140,92,0.12)" : "var(--color-paper-200)",
                          border: isAttending ? "1.5px solid rgba(90,140,92,0.35)" : "1.5px solid transparent",
                        }}
                      >
                        <div className="flex items-center gap-3 mb-2">
                          <span className="text-xl">{isAttending ? "✅" : isAbsent ? "❌" : "📅"}</span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold" style={{ color: isAttending ? "var(--color-success)" : "var(--color-ink-800)" }}>
                              {date}　{time}
                            </p>
                            <p className="text-xs mt-0.5" style={{ color: isAttending ? "var(--color-success)" : isAbsent ? "var(--color-ink-500)" : "var(--color-ink-400)" }}>
                              {isAttending ? "参加予定" : isAbsent ? "欠席予定" : "未回答"}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={(e) => requestAttendance({ status: "attended", candidateId: cand.id }, e.currentTarget)}
                            disabled={attendanceMutation.isPending}
                            className="flex-1 py-2 rounded-xl text-xs font-medium transition disabled:opacity-50"
                            style={{ background: isAttending ? "var(--color-success)" : "white", color: isAttending ? "white" : "var(--color-ink-600)" }}
                          >
                            ✅ この日に参加する
                          </button>
                          <button
                            onClick={(e) => answerAttendance({ status: "absent", candidateId: cand.id }, e.currentTarget)}
                            disabled={attendanceMutation.isPending}
                            className="flex-1 py-2 rounded-xl text-xs font-medium transition disabled:opacity-50"
                            style={{ background: isAbsent ? "var(--color-ink-500)" : "white", color: isAbsent ? "white" : "var(--color-ink-600)" }}
                          >
                            ❌ この日は欠席する
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
              <button
                onClick={(e) => answerAttendance({ status: "absent" }, e.currentTarget)}
                disabled={attendanceMutation.isPending}
                className="w-full py-2 rounded-xl text-xs font-medium transition disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-400)" }}
              >
                ❌ 全日程を欠席する
              </button>
            </>
          )}

          {/* 出欠に添える一言コメント（「参加する」「欠席する」を押すと、いっしょに送られる） */}
          <div className="mt-4 pt-3" style={{ borderTop: "1px solid var(--color-paper-300)" }}>
            <ResponseCommentField
              value={myComment}
              onChange={(v) => { setMyComment(v); setCommentDirty(true); }}
              placeholder="例：少し遅れて参加します"
            />
            <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>
              コメントは、このミーティングの回答状況の一覧で、ほかの参加者にも見えます。
            </p>
            {commentDirty && (
              <button
                onClick={() => commentMutation.mutate(myComment)}
                disabled={commentMutation.isPending}
                className="mt-2 w-full py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}
              >
                {commentMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                コメントだけ保存する
              </button>
            )}
          </div>
        </div>
      )}

      {/* ---- 出席確認（確定後かつ開催時刻経過後） ---- */}
      {meeting.status === "confirmed" && !meeting.noAttendanceCheck && meeting.confirmedStartsAt != null && meeting.confirmedStartsAt < Math.floor(Date.now() / 1000) && (
        <div className="card-paper rounded-3xl p-4 mb-5">
          <h2 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink-700)" }}>
            📋 出席確認
          </h2>

          {/* 自分の出席記録 */}
          <div className="mb-4">
            <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
              {myAttendanceForEarliestDate ? "あなたの出席状況" : "このミーティングに出席しましたか？"}
            </p>
            {myAttendanceForEarliestDate ? (
              <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl"
                style={{ background: myAttendanceForEarliestDate.status === "attended" ? "rgba(90,140,92,0.12)" : "var(--color-paper-200)" }}>
                <span className="text-lg">{myAttendanceForEarliestDate.status === "attended" ? "✅" : "❌"}</span>
                <div className="flex-1">
                  <p className="text-sm font-medium" style={{ color: myAttendanceForEarliestDate.status === "attended" ? "var(--color-success)" : "var(--color-ink-500)" }}>
                    {myAttendanceForEarliestDate.status === "attended" ? "出席済み" : "欠席"}
                  </p>
                  {myAttendanceForEarliestDate.pointsAwarded != null && myAttendanceForEarliestDate.pointsAwarded > 0 && (
                    <p className="text-xs" style={{ color: "var(--color-accent)" }}>+{myAttendanceForEarliestDate.pointsAwarded}pt 獲得！</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  onClick={(e) => requestAttendance({ status: "attended", candidateId: confirmedCandidates[0]?.id }, e.currentTarget)}
                  disabled={attendanceMutation.isPending}
                  className="flex-1 py-3 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                  style={{ background: "rgba(90,140,92,0.12)", color: "var(--color-success)", border: "1.5px solid rgba(90,140,92,0.3)" }}
                >
                  {attendanceMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  出席した
                </button>
                <button
                  onClick={(e) => answerAttendance({ status: "absent", candidateId: confirmedCandidates[0]?.id }, e.currentTarget)}
                  disabled={attendanceMutation.isPending}
                  className="flex-1 py-3 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                  style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}
                >
                  欠席
                </button>
              </div>
            )}
            {linkedEvent?.multiplier != null && !myAttendanceForEarliestDate && (
              <p className="text-xs mt-2 text-center" style={{ color: "var(--color-accent)" }}>
                出席すると +{linkedEvent.multiplier}pt が付与されます 🎯
              </p>
            )}
          </div>

          {/* ホスト向け：全員の出席状況（確定日が複数ある場合は日程ごとに表示） */}
          {isHost && attendances.length > 0 && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-xs font-medium" style={{ color: "var(--color-ink-500)" }}>参加者の出席状況</p>
                <RespondentOrderToggle order={respondentOrder} onChange={setRespondentOrder} />
              </div>
              <div className="space-y-1">
                {sortedRespondents.filter((r) => r.type === "member").map((r) => {
                  const myAtts = attendances.filter((a) => a.memberId === r.id);
                  return (
                    <div key={r.id} className="flex items-center gap-2 px-3 py-2 rounded-xl"
                      style={{ background: "var(--color-paper-200)" }}>
                      <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs shrink-0 ${r.bgColor}`}>
                        {r.emoji}
                      </div>
                      <span className="text-xs flex-1" style={{ color: "var(--color-ink-700)" }}>{r.name}</span>
                      <div className="text-xs font-medium text-right">
                        {myAtts.length === 0 ? (
                          <span style={{ color: "var(--color-ink-300)" }}>未回答</span>
                        ) : confirmedCandidates.length === 1 ? (
                          (() => {
                            const att = myAtts.find((a) => a.candidateId === confirmedCandidates[0].id)
                              ?? myAtts.find((a) => a.candidateId === null)
                              ?? myAtts[0];
                            return (
                              <span style={{ color: att.status === "attended" ? "var(--color-success)" : "var(--color-ink-400)" }}>
                                {att.status === "attended" ? "✅ 参加予定" : "❌ 欠席"}
                              </span>
                            );
                          })()
                        ) : (
                          <div className="space-y-0.5">
                            {confirmedCandidates.map((cand) => {
                              const att = myAtts.find((a) => a.candidateId === cand.id);
                              if (!att) return null;
                              const { date, time } = formatCandidateDate(cand.startsAt, cand.endsAt);
                              return (
                                <div key={cand.id} style={{ color: att.status === "attended" ? "var(--color-success)" : "var(--color-ink-400)" }}>
                                  {att.status === "attended" ? "✅" : "❌"} {date}{time ? ` ${time}` : ""}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---- 主催者向け操作（日程確定・イベント設定・キャンセル） ---- */}
      {isHost && meeting.status !== "cancelled" && (
        <div className="card-paper rounded-3xl p-4 mb-5 space-y-4">
          <h2 className="text-sm font-semibold" style={{ color: "var(--color-ink-700)" }}>⚙️ 主催者メニュー</h2>

          {/* 未回答者へのリマインダー（確定前のみ） */}
          {meeting.status === "open" && (
            <div>
              <button
                onClick={() => remindMutation.mutate()}
                disabled={remindMutation.isPending}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
              >
                {remindMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <span>⏰</span>}
                未回答者にリマインダーを送る
              </button>
            </div>
          )}

          {/* イベント紐付け（確定前のみ） */}
          {meeting.status === "open" && (
            <div>
              <p className="text-xs font-medium mb-2" style={{ color: "var(--color-ink-500)" }}>🎯 イベントを設定する（任意）</p>
              {linkedEvent ? (
                <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl"
                  style={{ background: "rgba(212,160,59,0.12)", border: "1px solid rgba(212,160,59,0.3)" }}>
                  <span className="text-sm flex-1" style={{ color: "var(--color-ink-800)" }}>
                    🎯 {linkedEvent.title}
                    {linkedEvent.multiplier != null && <span style={{ color: "var(--color-accent)" }}> (+{linkedEvent.multiplier}pt)</span>}
                  </span>
                  <button
                    onClick={() => linkEventMutation.mutate(null)}
                    disabled={linkEventMutation.isPending}
                    className="text-xs px-2 py-1 rounded-lg transition hover:opacity-70 disabled:opacity-40"
                    style={{ color: "var(--color-ink-400)", background: "var(--color-paper-50)" }}
                  >
                    解除
                  </button>
                </div>
              ) : (
                <>
                  <button
                    onClick={() => setShowEventPicker((v) => !v)}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80"
                    style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
                  >
                    イベントを選択する
                  </button>
                  {showEventPicker && (
                    <div className="mt-1.5 rounded-2xl overflow-hidden border" style={{ borderColor: "var(--color-paper-300)" }}>
                      {!eventsData ? (
                        <div className="flex justify-center py-4">
                          <Loader2 size={16} className="animate-spin" style={{ color: "var(--color-brand)" }} />
                        </div>
                      ) : (() => {
                        const pointEvents = (eventsData.data ?? []).filter((e) => e.multiplier != null && !e.linksToOneOnOne);
                        return pointEvents.length === 0 ? (
                          <p className="text-xs text-center py-4 px-3" style={{ color: "var(--color-ink-400)" }}>
                            ポイント設定のあるアクティブなイベントがありません
                          </p>
                        ) : (
                          <div className="divide-y" style={{ borderColor: "var(--color-paper-200)" }}>
                            {pointEvents.map((ev) => (
                              <button
                                key={ev.id}
                                onClick={() => linkEventMutation.mutate(ev.id)}
                                disabled={linkEventMutation.isPending}
                                className="w-full flex items-center gap-3 px-3 py-3 text-left hover:opacity-70 transition disabled:opacity-50"
                                style={{ background: "var(--color-paper-50)" }}
                              >
                                <span className="text-base">🎯</span>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{ev.title}</p>
                                  <p className="text-xs" style={{ color: "var(--color-accent)" }}>出席で +{ev.multiplier}pt</p>
                                </div>
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                      <button
                        onClick={() => setShowEventPicker(false)}
                        className="w-full py-2 text-xs text-center transition hover:opacity-70"
                        style={{ background: "var(--color-paper-200)", color: "var(--color-ink-400)" }}
                      >
                        閉じる
                      </button>
                    </div>
                  )}
                  <p className="text-xs mt-1" style={{ color: "var(--color-ink-400)" }}>
                    ポイントが付与されるイベントを設定すると、出席者にポイントが加算されます
                  </p>
                </>
              )}
            </div>
          )}

          {/* 日程確定（複数選択可・確定済みもトグル解除可） */}
          <div>
            {confirmedCandidates.length > 0 && (
              <button
                onClick={() => setShowScheduleText(true)}
                className="w-full mb-3 py-2.5 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}
              >
                📋 確定した日程と会議URLをテキストで出力（メール・DM用）
              </button>
            )}
            <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
              日程の確定（複数選択可・タップで確定／解除）
            </p>
            <p className="text-xs mb-2 px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-600)" }}>
              💡 参加者の回答を待たなくても、主催者は候補日をいつでも確定できます。確定すると、その場でZoom等の会議URLを発行できるようになります。
            </p>
            <div className="space-y-1.5">
              {candidates.map((cand) => {
                const { date, time } = formatCandidateDate(cand.startsAt, cand.endsAt);
                const yesCount = countYes(respondents, cand.id);
                const isConf = cand.isConfirmed === 1;
                return (
                  <button
                    key={cand.id}
                    onClick={() => {
                      if (!isConf) {
                        // 確定モーダルを開く
                        setConfirmModal({ candidateId: cand.id, dateText: `${date}${time ? ` ${time}` : ""}` });
                        setConfirmError(null);
                      } else {
                        confirmMutation.mutate({ candidateId: cand.id });
                      }
                    }}
                    disabled={confirmMutation.isPending || confirmBulkMutation.isPending}
                    className="w-full flex items-center justify-between px-4 py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
                    style={{
                      background: isConf ? "rgba(90,140,92,0.12)" : "var(--color-paper-200)",
                      color: isConf ? "var(--color-success)" : "var(--color-ink-700)",
                      border: isConf ? "1.5px solid rgba(90,140,92,0.3)" : "1.5px solid transparent",
                    }}
                  >
                    <span>{isConf ? "✅ " : ""}{date}{time ? ` ${time}` : ""}</span>
                    <span className="text-sm font-bold" style={{ color: "var(--color-success)" }}>○{yesCount}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs mt-1.5" style={{ color: "var(--color-ink-400)" }}>
              複数の日程を確定できます（セミナーなど複数回開催に対応）
            </p>
          </div>

          {/* キャンセル（主催者のみ・募集中または確定済み） */}
          {(meeting.status === "open" || meeting.status === "confirmed") && isHost && (
            <button
              onClick={() => { if (window.confirm("このミーティングをキャンセルしますか？関係者に通知されます。")) cancelMutation.mutate(); }}
              disabled={cancelMutation.isPending}
              className="w-full py-2.5 rounded-2xl text-sm font-medium transition disabled:opacity-50"
              style={{ background: "transparent", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}
            >
              ミーティングをキャンセル
            </button>
          )}

          {/* 削除（主催者のみ） */}
          {isHost && (
            <button
              onClick={() => { if (window.confirm("このミーティングを削除しますか？\n削除すると元に戻せません。")) deleteMutation.mutate(); }}
              disabled={deleteMutation.isPending}
              className="w-full py-2.5 rounded-2xl text-sm font-medium flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              style={{ background: "transparent", color: "var(--color-brand)", border: "1px solid rgba(181,56,75,0.3)" }}
            >
              <Trash2 size={14} />
              ミーティングを削除する
            </button>
          )}
        </div>
      )}

      {/* ---- 招待の管理（全参加者向け・キャンセル済みを除く） ---- */}
      {meeting.status !== "cancelled" && (
        <div className="card-paper rounded-3xl p-4 mb-5 space-y-2">
          <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-700)" }}>👥 招待の管理</h2>
          {isHost && meeting.groupName && (
            <p className="text-xs mb-1 px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-600)" }}>
              グループ「{meeting.groupName}」で作成しました。グループに人を追加すると、このミーティングにも自動で招待されます。
            </p>
          )}

          {meeting.scope === "selected" && (
            <>
              {/* 招待済みメンバー一覧（削除ボタン付き） */}
              {respondents.filter((r) => r.type === "member" && r.id !== meeting.hostMemberId).length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>招待済みメンバー</p>
                  {respondents.filter((r) => r.type === "member" && r.id !== meeting.hostMemberId).map((r) => (
                    <div key={r.id} className="flex items-center gap-2 px-3 py-2 rounded-xl"
                      style={{ background: "var(--color-paper-200)" }}>
                      <div className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs shrink-0 ${r.bgColor}`}>
                        {r.emoji}
                      </div>
                      <span className="text-xs flex-1 truncate" style={{ color: "var(--color-ink-700)" }}>{r.name}</span>
                      <button
                        onClick={() => {
                          if (window.confirm(`「${r.name}」さんをこのミーティングから削除しますか？`)) {
                            removeMemberMutation.mutate(r.id);
                          }
                        }}
                        disabled={removeMemberMutation.isPending}
                        className="shrink-0 p-1 rounded-lg transition hover:opacity-70 disabled:opacity-40"
                        style={{ color: "var(--color-ink-400)" }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 招待済みのビジター一覧（削除ボタン付き） */}
          {externalInvitees.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>招待済みの{termExternalGuest}</p>
              {externalInvitees.map((ext) => (
                <div key={ext.id} className="flex items-center gap-2 px-3 py-2 rounded-xl"
                  style={{ background: "var(--color-paper-200)" }}>
                  <span className="text-sm shrink-0">👤</span>
                  <span className="text-xs flex-1 truncate" style={{ color: "var(--color-ink-600)" }}>
                    {ext.name || "（名前未入力）"}
                    {ext.company && <span style={{ color: "var(--color-ink-400)" }}> · {ext.company}</span>}
                    {ext.email && <span style={{ color: "var(--color-ink-400)" }}> · {ext.email}</span>}
                    {ext.invitedAt && <span style={{ color: "var(--color-success)" }}> · ✉ 招待メール送信済み</span>}
                  </span>
                  <button
                    onClick={() => {
                      if (window.confirm(`「${ext.name || "このゲスト"}」をミーティングから削除しますか？`)) {
                        removeExternalMutation.mutate(ext.id);
                      }
                    }}
                    disabled={removeExternalMutation.isPending}
                    className="shrink-0 p-1 rounded-lg transition hover:opacity-70 disabled:opacity-40"
                    style={{ color: "var(--color-ink-400)" }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* 連絡用URL・メッセージ（主催者のみ。メールが見られていない方への、DMなどでの声かけ用） */}
          {isHost && (
            <MemberDmInvite
              meetingId={meeting.id}
              title={meeting.title}
              confirmed={meeting.status === "confirmed"}
              noAttendanceCheck={meeting.noAttendanceCheck}
              members={respondents
                .filter((r) => r.type === "member" && r.id !== meeting.hostMemberId)
                .map((r) => ({
                  id: r.id,
                  name: r.name,
                  // 回答の有無は、日程調整中のミーティングだけ表示する
                  responded: meeting.status === "open" && !meeting.noAttendanceCheck ? r.hasResponded : undefined,
                }))}
              guests={externalInvitees.map((e) => ({
                id: e.id,
                name: e.name,
                token: e.token,
                responded: meeting.status === "open" && !meeting.noAttendanceCheck
                  ? (respondents.find((r) => r.type === "external" && r.id === e.id)?.hasResponded ?? false)
                  : undefined,
              }))}
            />
          )}

          {/* メンバーを追加で招待（指定メンバー対象ミーティングのみ） */}
          {meeting.scope === "selected" && (
            <>
              <button
                onClick={() => { setShowMemberPicker((v) => !v); setMemberSearch(""); }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}
              >
                <UserPlus size={14} />
                メンバーを追加で招待
              </button>

              {/* メンバーピッカー */}
              {showMemberPicker && (
                <div className="rounded-2xl overflow-hidden border" style={{ borderColor: "var(--color-paper-300)" }}>
                  <div className="relative px-3 py-2" style={{ background: "var(--color-paper-50)" }}>
                    <input
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="名前で絞り込む"
                      autoFocus
                      className="w-full pr-7 text-sm outline-none bg-transparent"
                      style={{ color: "var(--color-ink-800)" }}
                    />
                    {memberSearch && (
                      <button type="button" onClick={() => setMemberSearch("")}
                        aria-label="検索条件をクリア"
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full"
                        style={{ color: "var(--color-ink-400)" }}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-paper-200">
                    {!allMembersData ? (
                      <div className="flex justify-center py-4">
                        <Loader2 size={16} className="animate-spin" style={{ color: "var(--color-brand)" }} />
                      </div>
                    ) : (() => {
                      const alreadyIds = new Set(respondents.filter((r) => r.type === "member").map((r) => r.id));
                      const filtered = (allMembersData.data ?? []).filter(
                        (m) => !alreadyIds.has(m.id) && m.name.includes(memberSearch)
                      );
                      return filtered.length === 0 ? (
                        <p className="text-xs text-center py-4" style={{ color: "var(--color-ink-400)" }}>
                          {memberSearch ? "該当するメンバーがいません" : "追加できるメンバーがいません"}
                        </p>
                      ) : filtered.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => inviteMemberMutation.mutate(m.id)}
                          disabled={inviteMemberMutation.isPending}
                          className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:opacity-70 transition disabled:opacity-50"
                          style={{ background: "var(--color-paper-50)" }}
                        >
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm shrink-0 ${m.bgColor}`}>
                            {m.emoji}
                          </div>
                          <span className="text-sm" style={{ color: "var(--color-ink-800)" }}>{m.name}</span>
                          {inviteMemberMutation.isPending && (
                            <Loader2 size={12} className="animate-spin ml-auto" style={{ color: "var(--color-brand)" }} />
                          )}
                        </button>
                      ));
                    })()}
                  </div>
                  <button
                    onClick={() => setShowMemberPicker(false)}
                    className="w-full py-2 text-xs text-center transition hover:opacity-70"
                    style={{ background: "var(--color-paper-200)", color: "var(--color-ink-400)" }}
                  >
                    閉じる
                  </button>
                </div>
              )}
            </>
          )}

          {/* 他のビジターを追加で招待（全員に同じ共有招待URLでお願いできる） */}
          <div className="space-y-2 rounded-2xl p-3" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
            <p className="text-xs font-medium" style={{ color: "var(--color-ink-600)" }}>
              🔗 他の{termExternalGuest}を追加で招待
            </p>
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              ミーティングに、さらに{termExternalGuest}を招待したいときは、下の「共有招待URL」を、招待したい方全員に同じURLでお送りください（1人ずつURLを作る必要はありません）。URLを開いた方が、名前とメールアドレスを入力して回答すると、その方専用のページが作られ、上の「招待済みの{termExternalGuest}」に加わります。
            </p>
            {sharedInviteUrl ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: "var(--color-paper-200)" }}>
                <span className="flex-1 text-xs break-all" style={{ color: "var(--color-ink-600)" }}>{sharedInviteUrl}</span>
                <button
                  onClick={copySharedUrl}
                  className="shrink-0 flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-xl font-medium transition"
                  style={{
                    background: copiedSharedUrl ? "rgba(90,140,92,0.15)" : "var(--color-brand)",
                    color: copiedSharedUrl ? "var(--color-success)" : "white",
                  }}
                >
                  {copiedSharedUrl ? <Check size={12} /> : <Copy size={12} />}
                  {copiedSharedUrl ? "コピー済" : "コピー"}
                </button>
              </div>
            ) : (
              <button
                onClick={() => sharedInviteMutation.mutate()}
                disabled={sharedInviteMutation.isPending}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80 disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}
              >
                {sharedInviteMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <LinkIcon size={14} />}
                共有招待URLを取得する
              </button>
            )}
          </div>
        </div>
      )}

      </div>
      </div>

      {/* 日程確定モーダル */}
      {editCandidateModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
          style={{ background: "rgba(26,20,16,0.5)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setEditCandidateModal(null); }}
        >
          <div className="card-paper rounded-3xl w-full max-w-sm p-6 space-y-4">
            <p className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
              🗓️ 候補日を編集
            </p>
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              日時を変更すると、この候補日への回答はリセットされ、参加者に再回答をお願いする通知が届きます。
            </p>
            <div className="grid grid-cols-3 gap-2">
              <input type="date" value={editCandidateModal.date} min={todayDateStr()}
                onChange={(e) => setEditCandidateModal({ ...editCandidateModal, date: e.target.value })}
                className="col-span-3 sm:col-span-1 px-3 py-2 rounded-xl text-sm outline-none border"
                style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
              <input type="time" value={editCandidateModal.time}
                onChange={(e) => setEditCandidateModal({ ...editCandidateModal, time: e.target.value, endTime: addMinutesToTime(e.target.value, meetingDuration) })}
                className="col-span-3 sm:col-span-1 px-3 py-2 rounded-xl text-sm outline-none border"
                style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
              <p className="col-span-3 sm:col-span-1 px-3 py-2 text-sm" style={{ color: "var(--color-ink-500)" }}>
                〜 {editCandidateModal.time ? addMinutesToTime(editCandidateModal.time, meetingDuration) : "--:--"}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setEditCandidateModal(null)}
                className="flex-1 py-2.5 rounded-2xl text-sm"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
              >
                キャンセル
              </button>
              <button
                onClick={() => {
                  if (!editCandidateModal.date) return;
                  editCandidateMutation.mutate({
                    candidateId: editCandidateModal.id,
                    startsAt: rowToUnixTimestamp(editCandidateModal.date, editCandidateModal.time),
                    endsAt: rowToUnixTimestamp(editCandidateModal.date, editCandidateModal.time) + meetingDuration * 60,
                  });
                }}
                disabled={!editCandidateModal.date || editCandidateMutation.isPending}
                className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white disabled:opacity-50 flex items-center justify-center gap-2"
                style={{ background: "var(--color-brand)" }}
              >
                {editCandidateMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                保存する
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmModal && (
        <ConfirmDatesModal
          candidates={candidates.filter((cd) => cd.isConfirmed !== 1).map((cd) => ({ id: cd.id, startsAt: cd.startsAt, endsAt: cd.endsAt }))}
          initialSelectedId={confirmModal.candidateId}
          availableConferenceTypes={availableConferenceTypes}
          pending={confirmBulkMutation.isPending}
          error={confirmError}
          onClose={() => setConfirmModal(null)}
          onSubmit={(payload) => { setConfirmError(null); confirmBulkMutation.mutate(payload); }}
        />
      )}

      {showChangeSchedule && (
        <ChangeScheduleModal
          endpoint={`/meetings/${id}/schedule-changes`}
          dates={confirmedCandidates.map((cd) => ({ id: cd.id, startsAt: cd.startsAt, endsAt: cd.endsAt }))}
          durationMinutes={meetingDuration}
          onClose={() => setShowChangeSchedule(false)}
          onDone={() => {
            setShowChangeSchedule(false);
            qc.invalidateQueries({ queryKey: ["meetings", id] });
            qc.invalidateQueries({ queryKey: ["meetings"] });
            qc.invalidateQueries({ queryKey: ["calendar"] });
          }}
        />
      )}

      {/* 確定した日程と会議URLのテキスト出力（メール・DM用） */}
      {showScheduleText && (
        <ScheduleTextModal
          title={meeting.title}
          hostName={meeting.host?.name}
          items={confirmedCandidates.map((cd) => ({ startsAt: cd.startsAt, endsAt: cd.endsAt, url: cd.conferenceUrl }))}
          fallbackUrl={meeting.conferenceUrl}
          pageUrl={`${window.location.origin}/meetings/${id}`}
          onClose={() => setShowScheduleText(false)}
        />
      )}

      {/* 出席確認後：活動タイムラインへの投稿を促すプロンプト（パイロット限定） */}
      {postPromptPartner && (
        <ActivityPostPrompt
          title={`🎉 ${postPromptPartner.name}さんとのミーティング、お疲れさまでした！`}
          description="協働マップの活動タイムラインに、今日のミーティングについて残しませんか？"
          contextType="link"
          partnerId={postPromptPartner.id}
          suggestedBody={`${postPromptPartner.name}さんとミーティングをしました！`}
          onClose={() => setPostPromptPartner(null)}
        />
      )}

      {/* 出席確認後（パワーチーム・ゆるいチームのミーティング）：チーム固定の活動投稿モーダル */}
      {showTeamPostModal && meeting.collabTeamId && (
        <NewPostModal
          others={[]}
          teams={meetingTeam ? [meetingTeam] : [{
            id: meeting.collabTeamId,
            name: collabTeamName ?? "チーム",
            type: collabTeamType ?? "loose",
            members: [],
          }]}
          lockedTeamId={meeting.collabTeamId}
          initialBody={`「${meeting.title}」のミーティングを実施しました！`}
          onClose={() => setShowTeamPostModal(false)}
        />
      )}
    </div>
  );
}

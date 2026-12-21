// =============================================================
// ミーティング新規作成画面
// =============================================================
import { SupportTeamScopePicker } from "@/components/support-team-scope-picker";
import { useMeetingSupportTeams } from "@/hooks/use-meeting-support-teams";
import { CustomFieldsEditor } from "@/components/custom-fields-editor";
import { customFieldsToPayload, validateCustomFields, type CustomField } from "@/lib/custom-fields";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Loader2, ChevronLeft, CalendarDays, Pencil, Sparkles, X, GripVertical } from "lucide-react";
import { api } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import { useDragReorder } from "@/hooks/use-drag-reorder";
import { DropInsertionLine } from "@/components/drop-insertion-line";
import { DescriptionEditor } from "@/components/description-editor";
import type { Attachment } from "@/lib/attachments";
import { docIsEmpty, plainToDoc, type RichDoc } from "@/lib/rich-doc";
import { MeetingEventSelector, selectionToPayload } from "@/components/meeting-event-selector";
import { MeetingOptionsPicker, DEFAULT_MEETING_OPTIONS, optionsToPayload, validateMeetingOptions, type MeetingOptionsValue } from "@/components/meeting-options-picker";
import { MeetingCandidatePicker, type SuggestedSlot } from "./_meeting-candidate-picker";
import { ConferenceModeSelector, type ConferenceMode } from "./_conference-mode-selector";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import { AiSlotSearchPanel } from "./_ai-slot-search-panel";
import { DEFAULT_START_TIME, addMinutesToTime } from "@/lib/meeting-time";
import { prefillLabel, readPrefill } from "@/lib/calendar-prefill";
import { MemberSelectList } from "@/components/member-select-list";
import { GroupScopePicker, groupHasPeople, useMeetingGroups } from "@/components/group-scope-picker";
import { DurationSelect } from "@/components/duration-select";
import { MeetingGuestSection, guestsToPayload, guestMissingEmail, type GuestDraft } from "@/components/meeting-guest-section";
import { CreatedMemberDmInvite } from "@/components/member-dm-invite";
import { GuestInviteResult, dmGuestsOf, type CreatedGuest } from "@/components/guest-invite-result";

type Team = { id: string; name: string; emblemEmoji: string };
type CollabTeam = { id: string; name: string; type: "loose" | "power"; memberCount: number };
type Member = { id: string; name: string; emoji: string; bgColor: string; furigana?: string | null; romaji?: string | null };
type TeamsResponse = { data: Team[] };
type CollabTeamsResponse = { data: CollabTeam[] };
type MembersResponse = { data: Member[] };

type Candidate = {
  id: string;    // 並び替え用の内部ID（送信はしない）
  date: string;  // YYYY-MM-DD
  time: string;  // HH:MM (optional)
  endTime: string;
};

function toUnixTimestamp(date: string, time: string): number {
  const dt = time ? new Date(`${date}T${time}:00`) : new Date(`${date}T00:00:00`);
  return Math.floor(dt.getTime() / 1000);
}

function emptyCandidate(durationMinutes = 60): Candidate {
  return { id: crypto.randomUUID(), date: "", time: DEFAULT_START_TIME, endTime: addMinutesToTime(DEFAULT_START_TIME, durationMinutes) };
}

function isoToJstDateTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

function todayDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const MAX_CANDIDATES = 20;

export function MeetingNewScreen() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { termExternalGuest } = useSettings();

  // チーム育成の画面から開いたときは、チーム対象・タイトルを設定した状態で始める
  const [searchParams] = useSearchParams();
  const prefillTeamId = searchParams.get("collabTeamId") ?? "";
  const [title, setTitle] = useState(searchParams.get("title") ?? "");
  const [descDoc, setDescDoc] = useState<RichDoc>(() => plainToDoc(""));
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachBusy, setAttachBusy] = useState(false);
  const [scope, setScope] = useState<"all" | "team" | "collab_team" | "support_team" | "selected" | "group">(prefillTeamId ? "collab_team" : "all");
  const [groupId, setGroupId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [collabTeamId, setCollabTeamId] = useState(prefillTeamId);
  const [supportTeamIds, setSupportTeamIds] = useState<string[]>([]);
  const [inviteeIds, setInviteeIds] = useState<string[]>([]);
  // ホームのカレンダーで選んだ日時から開いたときは、それを候補日の1つとして、あらかじめ入れておく
  const prefill = readPrefill(searchParams);
  const [candidates, setCandidates] = useState<Candidate[]>(() =>
    prefill ? [{ id: crypto.randomUUID(), date: prefill.date, time: prefill.time, endTime: addMinutesToTime(prefill.time, prefill.durationMin ?? 60) }] : [emptyCandidate()]
  );
  // 所要時間はすべての候補日時で共通。候補日時は開始日時だけを指定する（終了は開始＋所要時間）
  const [duration, setDuration] = useState(prefill?.durationMin ?? 60);
  const [dateInputMode, setDateInputMode] = useState<"manual" | "calendar" | "ai">("manual");
  const [suggestedSlots, setSuggestedSlots] = useState<SuggestedSlot[]>([]);
  // 手入力・カレンダー由来の候補が既にある状態でAI検索結果を受け取った場合、
  // 「残して追加」か「全部入れ替え」かをユーザーに確認するまで一時的に保持しておく
  const [pendingAiApply, setPendingAiApply] = useState<{ slots: SuggestedSlot[]; prevAiKeys: Set<string> } | null>(null);
  const [eventSelection, setEventSelection] = useState<string>(""); // "type:<ID>"（ポイントなしの種別）または "event:<ID>"（イベント）
  const [registrationDeadline, setRegistrationDeadline] = useState("");
  const [meetingMode, setMeetingMode] = useState<"vote" | "confirmed">("vote");
  const [meetingOptions, setMeetingOptions] = useState<MeetingOptionsValue>(DEFAULT_MEETING_OPTIONS); // 出欠を確認しない・有料
  const [conferenceMode, setConferenceMode] = useState<ConferenceMode>("none");
  const [conferenceUrl, setConferenceUrl] = useState("");
  const [error, setError] = useState("");
  // 外部ゲスト（作成と同時に招待）と、作成前に発行したゲスト用の共有URLの予約
  const [guests, setGuests] = useState<GuestDraft[]>([]);
  const [reservationToken, setReservationToken] = useState<string | null>(null);
  // 作成した直後に、ゲストへの案内（専用URL・DM用の文面）を見せるための結果
  const [created, setCreated] = useState<{ id: string; guests: CreatedGuest[] } | null>(null);

  const { data: zoomStatus } = useQuery({
    queryKey: ["scheduler", "zoom-status"],
    queryFn: () => api.get<{ data: { connected: boolean } }>("/scheduler/oauth/zoom/status"),
    enabled: meetingMode === "confirmed",
  });
  const { data: googleStatus } = useQuery({
    queryKey: ["scheduler", "google-status"],
    queryFn: () => api.get<{ data: { connected: boolean } }>("/scheduler/oauth/google/status"),
    enabled: meetingMode === "confirmed",
  });
  const zoomConnected = zoomStatus?.data.connected ?? false;
  const googleConnected = googleStatus?.data.connected ?? false;
  const guide = useIntegrationGuide();
  /** 未連携の会議ツールのボタンを押したとき、その場で連携をご案内する（連携できたら、そのツールを選んだ状態にする） */
  function requestConferenceConnect(tool: "google" | "zoom") {
    void guide.require({ need: tool, reason: `${tool === "google" ? "Google Meet" : "Zoom"}の会議URLを自動で作るには、${tool === "google" ? "Googleカレンダー" : "Zoom"}との連携が必要です。` })
      .then((ok) => { if (ok) setConferenceMode(tool === "google" ? "google_meet" : "zoom"); });
  }

  const { data: teamsData } = useQuery({
    queryKey: ["teams"],
    queryFn: () => api.get<TeamsResponse>("/teams"),
    enabled: scope === "team",
  });

  const { data: collabTeamsData } = useQuery({
    queryKey: ["collab", "my-teams"],
    queryFn: () => api.get<CollabTeamsResponse>("/collab/my-teams"),
    enabled: scope === "collab_team",
  });

  const { data: supportTeamsData, isLoading: supportTeamsLoading } = useMeetingSupportTeams(scope === "support_team");
  const supportTeams = supportTeamsData?.data ?? [];

  const { data: membersData } = useQuery({
    queryKey: ["members"],
    queryFn: () => api.get<MembersResponse>("/members"),
    // 「全員」選択時にも、送信前の確認ダイアログで対象人数を表示するために取得する
    enabled: scope === "selected" || scope === "all",
  });

  const { data: groupsData, isLoading: groupsLoading } = useMeetingGroups(scope === "group");
  const groups = groupsData?.data ?? [];
  const selectedGroup = groups.find((g) => g.id === groupId);

  const createMutation = useMutation({
    mutationFn: (body: object) => api.post<{ data: { id: string; guests?: CreatedGuest[] } }>("/meetings", body),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["meetings"] });
      qc.invalidateQueries({ queryKey: ["invite-reservation"] });
      // メールで案内しないゲストがいるときは、専用URLとDM用の文面を見せる画面を先に出す
      if (dmGuestsOf(res.data.guests).length > 0) { setCreated({ id: res.data.id, guests: res.data.guests ?? [] }); window.scrollTo(0, 0); return; }
      navigate(`/meetings/${res.data.id}`);
    },
    onError: (e: Error) => setError(e.message),
  });

  function addCandidate() {
    if (candidates.length >= MAX_CANDIDATES) return;
    setCandidates([...candidates, emptyCandidate(duration)]);
  }

  function removeCandidate(i: number) {
    setCandidates(candidates.filter((_, idx) => idx !== i));
  }

  const candidateDrag = useDragReorder(candidates, setCandidates);

  function updateCandidate(i: number, field: keyof Candidate, value: string) {
    setCandidates(candidates.map((c, idx) => {
      if (idx !== i) return c;
      // 終了時刻は入力させない。開始時刻と共通の所要時間から決まる
      if (field === "time") return { ...c, time: value, endTime: addMinutesToTime(value, duration) };
      return { ...c, [field]: value };
    }));
  }

  // カレンダー上でクリックした開始時刻を、共通の所要時間の候補日として追加する
  function addCalendarCandidate(date: string, startTime: string) {
    if (candidates.filter((c) => c.date).length >= MAX_CANDIDATES) return;
    const newCandidate: Candidate = { id: crypto.randomUUID(), date, time: startTime, endTime: addMinutesToTime(startTime, duration) };
    const emptyIdx = candidates.findIndex((c) => !c.date);
    if (emptyIdx >= 0) {
      setCandidates(candidates.map((c, i) => i === emptyIdx ? newCandidate : c));
    } else if (candidates.length < MAX_CANDIDATES) {
      setCandidates([...candidates, newCandidate]);
    }
  }

  // AI検索の結果をカレンダー上のハイライトに使うだけでなく、候補日入力リストにも
  // あらかじめ選択済みとして反映しておく（不要なものは一覧から後で削除できる）。
  // 対象者を変えるなどして再検索した場合は、前回のAI検索で自動追加した分を今回の結果で
  // 置き換える（"prevAiKeys"は直前のsuggestedSlotsから求める。専用の状態を別に持たなくても
  // 既存のsuggestedSlots状態だけで判別できる）。手入力・カレンダークリックで追加した候補が
  // 混ざっている場合は、それらを黙って消してしまわないよう、先にどうするか確認する。
  function slotKey(date: string, time: string): string {
    return `${date}|${time}`;
  }

  function applyAiSlots(slots: SuggestedSlot[], prevAiKeys: Set<string>, mode: "merge" | "replace") {
    setCandidates((prev) => {
      let next: Candidate[] = mode === "replace"
        ? []
        : prev.filter((c) => !(c.date && prevAiKeys.has(slotKey(c.date, c.time))));
      for (const slot of slots) {
        if (next.filter((c) => c.date).length >= MAX_CANDIDATES) break;
        const { date, time } = isoToJstDateTime(slot.startUtc);
        const endTime = addMinutesToTime(time, duration);
        if (next.some((c) => c.date === date && c.time === time)) continue;
        const newCandidate: Candidate = { id: crypto.randomUUID(), date, time, endTime };
        const emptyIdx = next.findIndex((c) => !c.date);
        next = emptyIdx >= 0
          ? next.map((c, i) => (i === emptyIdx ? newCandidate : c))
          : [...next, newCandidate];
      }
      return next.length > 0 ? next : [emptyCandidate()];
    });
  }

  function handleAiResults(slots: SuggestedSlot[]) {
    const prevAiKeys = new Set(suggestedSlots.map((s) => {
      const { date, time } = isoToJstDateTime(s.startUtc);
      return slotKey(date, time);
    }));
    setSuggestedSlots(slots);

    const hasManualCandidates = candidates.some((c) => c.date && !prevAiKeys.has(slotKey(c.date, c.time)));
    if (hasManualCandidates) {
      setPendingAiApply({ slots, prevAiKeys });
      return;
    }
    applyAiSlots(slots, prevAiKeys, "merge");
  }

  function toggleInvitee(id: string) {
    setInviteeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleSubmit() {
    setError("");
    if (!title.trim()) { setError("タイトルを入力してください"); return; }
    const validCandidates = candidates.filter((c) => c.date);
    if (validCandidates.length === 0) { setError(meetingMode === "confirmed" ? "確定日を1つ以上設定してください" : "候補日を1つ以上設定してください"); return; }
    const optionsError = validateMeetingOptions(meetingOptions);
    if (optionsError) { setError(optionsError); return; }
    const fieldsError = validateCustomFields(customFields);
    if (fieldsError) { setError(fieldsError); return; }
    const noEmailGuest = guestMissingEmail(guests);
    if (noEmailGuest) { setError(`ゲスト「${noEmailGuest}」さんのメールアドレスを入力してください（メールで案内しない方は、一覧から外して、「招待メールを送る」のチェックを外して追加し直してください）`); return; }
    if (scope === "team" && !teamId) { setError("ギルドを選択してください"); return; }
    if (scope === "collab_team" && !collabTeamId) { setError("対象チームを選択してください"); return; }
    if (scope === "support_team" && supportTeamIds.length === 0) { setError("サポートチームを1つ以上選択してください"); return; }
    if (scope === "group" && !selectedGroup) { setError("グループを選択してください"); return; }
    if (scope === "group" && !groupHasPeople(selectedGroup) && guests.length === 0) { setError("選んだグループに、メンバーか外部ゲストが入っていません。グループに追加してください"); return; }
    if (meetingMode === "confirmed" && conferenceMode === "manual" && !conferenceUrl.trim()) {
      setError("会議URLを入力してください"); return;
    }
    // 連携が1つもないと、会議URLの自動発行などが使えない。うっかり連携し忘れていないか、作成の前にご案内する（「使わない」と記録している人には出さない）
    if (!(await guide.require({ need: "any", reason: "ミーティングの日時が決まったときに、Zoom・Google Meetの会議URLや、カレンダーへの予定を自動で作るには、GoogleかZoomとの連携が必要です。会議URLを自分で入力する場合や、対面で行う場合は、連携しなくても進められます。", allowContinue: true, respectSkip: true }))) return;
    if (scope === "all") {
      const count = members.length;
      const confirmText = meetingMode === "confirmed"
        ? `対象者${count}人に確定した日程で招待を行いますが進めてよろしいですか？`
        : `対象者${count}人にミーティングへの招待を行いますが進めてよろしいですか？`;
      if (!window.confirm(confirmText)) return;
    }

    createMutation.mutate({
      title: title.trim(),
      descriptionDoc: docIsEmpty(descDoc) ? undefined : descDoc,
      customFields: customFieldsToPayload(customFields),
      attachmentIds: attachments.length > 0 ? attachments.map((a) => a.id) : undefined,
      scope,
      teamId: scope === "team" ? teamId : undefined,
      collabTeamId: scope === "collab_team" ? collabTeamId : undefined,
      supportTeamIds: scope === "support_team" ? supportTeamIds : undefined,
      inviteeIds: scope === "selected" ? inviteeIds : undefined,
      groupId: scope === "group" ? groupId : undefined,
      ...selectionToPayload(eventSelection),
      ...optionsToPayload(meetingOptions),
      registrationDeadline: registrationDeadline
        ? Math.floor(new Date(registrationDeadline).getTime() / 1000)
        : undefined,
      durationMinutes: duration,
      candidates: validCandidates.map((c) => ({
        startsAt: toUnixTimestamp(c.date, c.time),
        endsAt: toUnixTimestamp(c.date, c.time) + duration * 60,
      })),
      confirmNow: meetingMode === "confirmed" || undefined,
      conferenceType: meetingMode === "confirmed" ? conferenceMode : undefined,
      conferenceUrl: meetingMode === "confirmed" && conferenceMode === "manual" ? conferenceUrl.trim() : undefined,
      inviteReservationToken: reservationToken ?? undefined,
      guests: guests.length > 0 ? guestsToPayload(guests) : undefined,
    });
  }

  const teams = teamsData?.data ?? [];
  const collabTeams = collabTeamsData?.data ?? [];
  const members = (membersData?.data ?? []) as Member[];

  if (created) {
    return (
      <GuestInviteResult kind="meeting" title={title.trim()} confirmed={meetingMode === "confirmed"} guests={created.guests}
        extra={<CreatedMemberDmInvite meetingId={created.id} title={title.trim()} confirmed={meetingMode === "confirmed"} />}
        onOpenDetail={() => navigate(`/meetings/${created.id}`)} />
    );
  }

  return (
    <div className="px-4 py-6 pb-24 max-w-xl lg:max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => navigate(-1)} className="p-2 rounded-2xl hover:opacity-70"
          style={{ background: "var(--color-paper-200)" }}>
          <ChevronLeft size={18} style={{ color: "var(--color-ink-600)" }} />
        </button>
        <h1 className="text-xl font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
          📅 ミーティングを主催する
        </h1>
      </div>
      {prefill && (
        <p className="text-xs mb-4 px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-700)" }}>
          📌 カレンダーで選んだ「{prefillLabel(prefill)}」を、候補日の1つとして入れました。ほかの候補日を足したり、変えたりできます。
        </p>
      )}

      <div className="space-y-5">
        {/* PCでは2列：左＝基本情報・対象者・ゲスト、右＝日程・会議URL・募集期間（スマホは従来どおり縦に並ぶ） */}
        <div className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
        <div className="space-y-5 min-w-0">
        {/* タイトル */}
        <div>
          <label className="block text-sm font-medium mb-1.5" style={{ color: "var(--color-ink-700)" }}>
            タイトル <span style={{ color: "var(--color-brand)" }}>*</span>
          </label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例：6月の定例ランチ会"
            className="w-full px-4 py-3 rounded-2xl text-sm outline-none border transition"
            style={{
              background: "var(--color-paper-50)",
              borderColor: "var(--color-paper-300)",
              color: "var(--color-ink-900)",
            }}
          />
        </div>

        {/* 説明 */}
        <div>
          <label className="block text-sm font-medium mb-1.5" style={{ color: "var(--color-ink-700)" }}>
            説明（任意）
          </label>
          <DescriptionEditor
            doc={descDoc}
            onDocChange={setDescDoc}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            onBusyChange={setAttachBusy}
            placeholder="場所や目的など補足情報を入力（文字の大きさ・色・写真も使えます）"
          />
        </div>

        <CustomFieldsEditor value={customFields} onChange={setCustomFields} />

        {/* 紐づけるイベント。ポイントはイベントに設定されている */}
        <MeetingEventSelector value={eventSelection} onChange={setEventSelection}
          hint="ポイントのつくイベントを選ぶと、出席者にポイントが付与されます" />

        {/* 対象者 */}
        <div>
          <label className="block text-sm font-medium mb-1.5" style={{ color: "var(--color-ink-700)" }}>
            対象者
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["all", "team", "collab_team", "support_team", "selected", "group"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setScope(s)}
                className="py-2 rounded-2xl text-sm font-medium transition"
                style={{
                  background: scope === s ? "var(--color-brand)" : "var(--color-paper-200)",
                  color: scope === s ? "white" : "var(--color-ink-600)",
                }}
              >
                {s === "all" ? "全員" : s === "team" ? "ギルド" : s === "collab_team" ? "チーム" : s === "support_team" ? "サポートチーム" : s === "selected" ? "指定" : "グループ"}
              </button>
            ))}
          </div>
          <p className="text-xs mt-1.5 px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-600)" }}>
            💡 ここではメンバーの中から対象者を選びます。チャプター外の{termExternalGuest}は、下の「{termExternalGuest}を招待」で指定できます。
          </p>

          {scope === "team" && (
            <div className="mt-3">
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="w-full px-4 py-3 rounded-2xl text-sm outline-none border"
                style={{
                  background: "var(--color-paper-50)",
                  borderColor: "var(--color-paper-300)",
                  color: "var(--color-ink-900)",
                }}
              >
                <option value="">ギルドを選択...</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.emblemEmoji} {t.name}</option>
                ))}
              </select>
            </div>
          )}

          {scope === "collab_team" && (
            <div className="mt-3 space-y-1.5">
              {collabTeams.length === 0 ? (
                <p className="text-xs text-center py-3" style={{ color: "var(--color-ink-400)" }}>参加中のチーム（パワーチーム/緩いチーム）がありません</p>
              ) : (
                collabTeams.map((t) => (
                  <label key={t.id} className="flex items-center gap-3 px-3 py-2.5 rounded-2xl cursor-pointer transition"
                    style={{ background: collabTeamId === t.id ? "rgba(181,56,75,0.08)" : "var(--color-paper-200)", border: collabTeamId === t.id ? "1.5px solid rgba(181,56,75,0.3)" : "1.5px solid transparent" }}>
                    <input type="radio" name="collabTeamId" checked={collabTeamId === t.id} onChange={() => setCollabTeamId(t.id)} className="sr-only" />
                    <span className="text-base">{t.type === "power" ? "⚡" : "🌱"}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate" style={{ color: "var(--color-ink-800)" }}>{t.name}</p>
                      <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>{t.memberCount}名</p>
                    </div>
                    {collabTeamId === t.id && <span className="text-xs font-bold" style={{ color: "var(--color-brand)" }}>✓</span>}
                  </label>
                ))
              )}
            </div>
          )}

          {scope === "support_team" && (
            <SupportTeamScopePicker teams={supportTeams} loading={supportTeamsLoading} value={supportTeamIds} onChange={setSupportTeamIds} />
          )}

          {scope === "group" && (
            <GroupScopePicker groups={groups} loading={groupsLoading} value={groupId} onChange={setGroupId} />
          )}

          {scope === "selected" && (
            <MemberSelectList
              members={members}
              selectedIds={inviteeIds}
              onToggle={toggleInvitee}
              onSetSelected={setInviteeIds}
            />
          )}
        </div>

        {/* 外部ゲスト（ビジター）の招待 */}
        <MeetingGuestSection kind="meeting" guests={guests} onGuestsChange={setGuests} onReservationChange={setReservationToken} />

        </div>
        <div className="space-y-5 min-w-0">
        {/* 作成モード（投票 / 確定日） */}
        <div>
          <label className="block text-sm font-medium mb-1.5" style={{ color: "var(--color-ink-700)" }}>
            作成方法
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMeetingMode("vote")}
              className="py-2.5 rounded-2xl text-sm font-medium transition"
              style={{ background: meetingMode === "vote" ? "var(--color-brand)" : "var(--color-paper-200)", color: meetingMode === "vote" ? "white" : "var(--color-ink-600)" }}
            >
              📋 候補日を提案する
            </button>
            <button
              type="button"
              onClick={() => setMeetingMode("confirmed")}
              className="py-2.5 rounded-2xl text-sm font-medium transition"
              style={{ background: meetingMode === "confirmed" ? "var(--color-brand)" : "var(--color-paper-200)", color: meetingMode === "confirmed" ? "white" : "var(--color-ink-600)" }}
            >
              ✅ 日程は決定済み
            </button>
          </div>
          <p className="text-xs mt-1.5" style={{ color: "var(--color-ink-400)" }}>
            {meetingMode === "vote"
              ? "候補日を出して参加者に投票してもらい、あとで日程を確定します"
              : "すでに決まっている日程で、このまま確定して案内・招待します"}
          </p>
        </div>

        {/* 開催のしかた（出欠を確認しない・有料） */}
        <MeetingOptionsPicker value={meetingOptions} onChange={setMeetingOptions} dateIsConfirmed={meetingMode === "confirmed"} />

        {/* 所要時間（すべての候補日時で共通） */}
        <DurationSelect value={duration} onChange={setDuration}
          label={`所要時間（${meetingMode === "confirmed" ? "すべての確定日" : "すべての候補日"}で共通）`} />

        {/* 候補日／確定日 */}
        <div>
          <div className="flex items-center justify-between mb-1.5 flex-wrap gap-y-1">
            <label className="block text-sm font-medium" style={{ color: "var(--color-ink-700)" }}>
              {meetingMode === "confirmed" ? "確定日" : "候補日"} <span style={{ color: "var(--color-brand)" }}>*</span>
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDateInputMode("manual")}
                className="flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full"
                style={{ background: dateInputMode === "manual" ? "var(--color-brand)" : "var(--color-paper-200)", color: dateInputMode === "manual" ? "white" : "var(--color-ink-600)" }}
              >
                <Pencil size={12} />
                手入力
              </button>
              <button
                type="button"
                onClick={() => setDateInputMode("calendar")}
                className="flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full"
                style={{ background: dateInputMode === "calendar" ? "var(--color-brand)" : "var(--color-paper-200)", color: dateInputMode === "calendar" ? "white" : "var(--color-ink-600)" }}
              >
                <CalendarDays size={12} />
                カレンダーから選ぶ
              </button>
              <button
                type="button"
                onClick={() => setDateInputMode("ai")}
                className="flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full"
                style={{ background: dateInputMode === "ai" ? "var(--color-success)" : "var(--color-paper-200)", color: dateInputMode === "ai" ? "white" : "var(--color-ink-600)" }}
              >
                <Sparkles size={12} />
                AIで探す
              </button>
            </div>
          </div>

          {dateInputMode !== "manual" && (
            <div className="card-paper rounded-2xl px-3 py-3 mb-2">
              {dateInputMode === "ai" ? (
                <AiSlotSearchPanel
                  scope={scope === "group" ? "selected" : scope}
                  teamId={teamId || undefined}
                  collabTeamId={collabTeamId || undefined}
                  supportTeamIds={supportTeamIds}
                  inviteeIds={scope === "group" ? (selectedGroup?.members.map((m) => m.id) ?? []) : inviteeIds}
                  allMembers={scope === "all" ? members : undefined}
                  onResults={handleAiResults}
                  durationMinutes={duration}
                />
              ) : (
                <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
                  自分の予定を見ながら、開始したい時刻をクリックして候補日を追加できます（上で選んだ所要時間の枠が確保されます）
                </p>
              )}
              <MeetingCandidatePicker
                duration={duration}
                candidates={candidates.map((c) => ({ ...c, endTime: addMinutesToTime(c.time, duration) }))}
                onAdd={addCalendarCandidate}
                onRemove={removeCandidate}
                maxReached={candidates.filter((c) => c.date).length >= MAX_CANDIDATES}
                suggestedSlots={suggestedSlots}
              />
            </div>
          )}

          <div className="space-y-2" data-drag-list>
            {(() => {
              const draggingIndex = candidates.findIndex((c) => c.id === candidateDrag.dragId);
              return candidates.map((cand, i) => (
                <div key={cand.id}>
                  <DropInsertionLine show={candidateDrag.dragId !== null && candidateDrag.gapIndex === i && i !== draggingIndex && i !== draggingIndex + 1} />
                  <div
                    ref={(el) => candidateDrag.registerRow(cand.id, el)}
                    data-drag-row
                    className="card-paper rounded-2xl px-4 py-3"
                    style={{
                      position: "relative",
                      opacity: candidateDrag.dragId === cand.id ? 0.9 : 1,
                      boxShadow: candidateDrag.dragId === cand.id ? "0 10px 24px rgba(0,0,0,0.18)" : undefined,
                      zIndex: candidateDrag.dragId === cand.id ? 10 : undefined,
                      transform: candidateDrag.dragId === cand.id ? `translateY(${candidateDrag.dragOffsetY}px) scale(1.02)` : undefined,
                    }}
                  >
                <div className="flex items-center gap-2 mb-2">
                  {candidates.length > 1 && (
                    <span
                      onPointerDown={(e) => candidateDrag.handlePointerDown(cand.id, e)}
                      onPointerMove={candidateDrag.handlePointerMove}
                      onPointerUp={candidateDrag.handlePointerUp}
                      onPointerCancel={candidateDrag.handlePointerUp}
                      className="p-2 -ml-2 touch-none cursor-grab active:cursor-grabbing"
                      style={{ color: "var(--color-ink-300)" }}
                      aria-label="並び替え"
                    >
                      <GripVertical size={14} />
                    </span>
                  )}
                  <span className="text-xs font-medium" style={{ color: "var(--color-ink-500)" }}>
                    {meetingMode === "confirmed" ? "確定日" : "候補"} {i + 1}
                  </span>
                  {candidates.length > 1 && (
                    <button onClick={() => removeCandidate(i)} className="ml-auto p-1 rounded-xl hover:opacity-70"
                      style={{ color: "var(--color-ink-400)" }}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="date"
                    value={cand.date}
                    min={todayDateStr()}
                    onChange={(e) => updateCandidate(i, "date", e.target.value)}
                    className="col-span-3 sm:col-span-1 px-3 py-2 rounded-xl text-sm outline-none border"
                    style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
                  />
                  <input
                    type="time"
                    value={cand.time}
                    onChange={(e) => updateCandidate(i, "time", e.target.value)}
                    placeholder="開始時刻"
                    className="col-span-3 sm:col-span-1 px-3 py-2 rounded-xl text-sm outline-none border"
                    style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
                  />
                  <p className="col-span-3 sm:col-span-1 px-3 py-2 text-sm" style={{ color: "var(--color-ink-500)" }}>
                    〜 {cand.time ? addMinutesToTime(cand.time, duration) : "--:--"}
                  </p>
                </div>
                  </div>
                </div>
              ));
            })()}
            <DropInsertionLine show={candidateDrag.dragId !== null && candidateDrag.gapIndex === candidates.length && candidates.findIndex((c) => c.id === candidateDrag.dragId) !== candidates.length - 1} />

            <button
              onClick={addCandidate}
              disabled={candidates.length >= MAX_CANDIDATES}
              className="w-full py-3 rounded-2xl text-sm font-medium flex items-center justify-center gap-2 transition hover:opacity-80 disabled:opacity-50"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
            >
              <Plus size={15} />
              {meetingMode === "confirmed" ? "確定日を追加" : "候補日を追加"}（{candidates.length}/{MAX_CANDIDATES}）
            </button>
          </div>
        </div>

        {/* 会議URLの設定方法（確定日モードのみ） */}
        {meetingMode === "confirmed" && (
          <div>
            <label className="block text-sm font-medium mb-1.5" style={{ color: "var(--color-ink-700)" }}>
              会議URLの設定方法
            </label>
            <ConferenceModeSelector
              mode={conferenceMode}
              onModeChange={setConferenceMode}
              conferenceUrl={conferenceUrl}
              onConferenceUrlChange={setConferenceUrl}
              zoomConnected={zoomConnected}
              googleConnected={googleConnected}
              onRequestConnect={requestConferenceConnect}
            />
          </div>
        )}

        {/* 募集期間（任意・投票モードのみ） */}
        {meetingMode === "vote" && (
          <div>
            <label className="block text-sm font-medium mb-1.5" style={{ color: "var(--color-ink-700)" }}>
              募集締め切り日（任意）
            </label>
            <p className="text-xs mb-2" style={{ color: "var(--color-ink-400)" }}>
              設定しない場合、日程確定時にホーム画面からの募集表示が終了します
            </p>
            <input
              type="date"
              value={registrationDeadline}
              onChange={(e) => setRegistrationDeadline(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl text-sm outline-none border transition"
              style={{
                background: "var(--color-paper-50)",
                borderColor: "var(--color-paper-300)",
                color: "var(--color-ink-900)",
              }}
            />
            {registrationDeadline && (
              <button type="button" onClick={() => setRegistrationDeadline("")}
                className="mt-1 text-xs" style={{ color: "var(--color-ink-400)" }}>
                クリア
              </button>
            )}
          </div>
        )}

        </div>
        </div>

        {/* エラー */}
        {error && (
          <p className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
            {error}
          </p>
        )}

        {/* 作成ボタン */}
        <button
          onClick={handleSubmit}
          disabled={createMutation.isPending || !eventSelection || attachBusy}
          className="w-full py-4 rounded-2xl text-base font-medium text-white flex items-center justify-center gap-2 transition disabled:opacity-50"
          style={{ background: "var(--color-brand)" }}
        >
          {createMutation.isPending ? (
            <Loader2 size={16} className="animate-spin" />
          ) : meetingMode === "confirmed" ? (
            "✅ 確定して案内する"
          ) : (
            "📅 ミーティングを主催する"
          )}
        </button>
      </div>

      {pendingAiApply && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={() => setPendingAiApply(null)}>
          <div className="card-paper p-5 w-full max-w-sm rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-base font-semibold flex items-center gap-1.5" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
                <Sparkles size={18} />
                候補日をどう反映しますか？
              </h2>
              <button onClick={() => setPendingAiApply(null)} className="p-1 rounded-lg" style={{ color: "var(--color-ink-400)" }}>
                <X size={18} />
              </button>
            </div>
            <p className="text-xs mb-4" style={{ color: "var(--color-ink-500)" }}>
              手入力・カレンダーで追加した候補日が既にあります。今回AIが見つけた候補を、既存の候補に追加しますか？　それともすべて入れ替えますか？
            </p>
            <div className="space-y-2">
              <button
                onClick={() => { applyAiSlots(pendingAiApply.slots, pendingAiApply.prevAiKeys, "merge"); setPendingAiApply(null); }}
                className="w-full py-2.5 rounded-2xl text-sm font-medium text-white"
                style={{ background: "var(--color-brand)" }}
              >
                残して追加する
              </button>
              <button
                onClick={() => { applyAiSlots(pendingAiApply.slots, pendingAiApply.prevAiKeys, "replace"); setPendingAiApply(null); }}
                className="w-full py-2.5 rounded-2xl text-sm font-medium"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}
              >
                すべて入れ替える
              </button>
              <button
                onClick={() => setPendingAiApply(null)}
                className="w-full py-2 rounded-2xl text-xs font-medium"
                style={{ color: "var(--color-ink-400)" }}
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}
      {guide.dialog}
    </div>
  );
}

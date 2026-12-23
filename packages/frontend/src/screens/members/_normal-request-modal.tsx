// =============================================================
// 「1to1を申し込む」モーダル（通常申込）
// タイトル・所要時間・メッセージ・メール通知の可否に加え、日程の決め方
// （二人の空き時間を探す／公開予約URL／候補日提示）を選べる。候補日提示の場合、ここで2〜20件の候補日時を用意する。
// 二人の空き時間を探す場合は、選んだ日時がその場で確定する（どちらからでも再調整できる）。
// =============================================================
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Loader2, Handshake } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import { useAuthStore } from "@/stores/auth-store";
import { CalendarPreviewLink } from "@/components/calendar-preview-link";
import { SchedulingMethodSelector, type SchedulingMethod } from "../meetings/_scheduling-method-selector";
import { DurationSelect } from "@/components/duration-select";
import { useDefaultMeetingDuration } from "@/hooks/use-default-meeting-duration";
import { OneOnOneEventSelector } from "@/components/oneonone-event-selector";
import { OneOnOneDmMessage } from "@/components/oneonone-dm-message";
import {
  CandidateDateEntry, isValidCandidateSet, candidateRowsToPayload,
  emptyCandidateRow, type CandidateRow,
} from "../meetings/_candidate-date-entry";
import { addMinutesToTime } from "@/lib/meeting-time";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateTimeFull } from "@/lib/date";
import { ConferenceUrlRow } from "@/components/conference-url-row";
import { defaultConferenceChoice, isUsableSlot, type ConferenceChoice } from "@/lib/oneonone-slot";
import { OneOnOneSlotPicker } from "../meetings/_oneonone-slot-picker";
import { ConferenceToolChoice } from "../meetings/_conference-tool-choice";
import type { SuggestedSlot } from "../meetings/_meeting-candidate-picker";
import type { PrefillDateTime } from "@/lib/calendar-prefill";
import { MemoField } from "@/components/oneonone-memo";


export function NormalRequestModal({
  responderId,
  responderName,
  initialCandidate,
  onClose,
  onSuccess,
}: {
  responderId: string;
  responderName: string;
  /** ホームのカレンダーで選んだ日時。あるときは、候補日の1つ目に入れて、「候補日を選んで提示する」から始める */
  initialCandidate?: PrefillDateTime;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const qc = useQueryClient();
  const { data: googleStatusData } = useQuery<{ data: { connected: boolean } }>({
    queryKey: ["scheduler", "google-status"],
    queryFn: () => api.get("/scheduler/oauth/google/status"),
  });
  const googleConnected = googleStatusData?.data.connected ?? false;

  // 空のままなら、カレンダーなどには、両者の名前が入った「AさんとBさんの1to1」が付く（相手から見ても誰との1to1か分かるように）
  const myName = useAuthStore((s) => s.user?.name) ?? "あなた";
  const [title, setTitle] = useState("");
  // 所要時間の初期値は、マイページ（カレンダー/会議ツール設定）の「デフォルトの会議時間」。設定の読み込み後に、まだ本人が変えていなければ、一度だけ反映する
  const { duration: defaultDuration, loaded: defaultDurationLoaded } = useDefaultMeetingDuration();
  const [duration, setDuration] = useState(defaultDuration);
  const durationTouched = useRef(false);
  const didApplyDefaultDuration = useRef(false);
  useEffect(() => {
    if (!defaultDurationLoaded || didApplyDefaultDuration.current || durationTouched.current) return;
    didApplyDefaultDuration.current = true;
    setDuration(defaultDuration);
    // まだ日時を入れていない候補日の行は、終了時刻を新しい所要時間にそろえる
    setCandidateRows((rows) => rows.map((r) => (r.date ? r : emptyCandidateRow(defaultDuration))));
  }, [defaultDurationLoaded, defaultDuration]);
  const [note, setNote] = useState("");
  const [memo, setMemo] = useState("");
  const [notifyByEmail, setNotifyByEmail] = useState(true);
  // 日程の決め方: 初期値はカレンダー連携状況が分かるまで未確定。連携済みなら「公開予約URLを使う」、
  // 未連携なら「候補日を選んで提示する」を既定にする（連携状況の読み込み後に一度だけ反映する）
  const [schedulingMethod, setSchedulingMethod] = useState<SchedulingMethod | "common_slots">("candidates");
  // 二人の空き時間を探すときの、選んだ日時と会議ツール
  const [slot, setSlot] = useState<SuggestedSlot | null>(null);
  const [conferenceChoice, setConferenceChoice] = useState<ConferenceChoice | null>(null);
  const [conferenceUrl, setConferenceUrl] = useState("");
  const [fixed, setFixed] = useState<{ startUtc: string; url: string | null } | null>(null);
  const tz = useTimezone();
  const { data: zoomStatusData } = useQuery<{ data: { connected: boolean } }>({
    queryKey: ["scheduler", "zoom-status"],
    queryFn: () => api.get("/scheduler/oauth/zoom/status"),
  });
  const zoomConnected = zoomStatusData?.data.connected ?? false;
  const conference = conferenceChoice ?? defaultConferenceChoice(googleConnected, zoomConnected);
  const didSetDefaultMethod = useRef(!!initialCandidate);
  useEffect(() => {
    if (didSetDefaultMethod.current || googleStatusData === undefined) return;
    didSetDefaultMethod.current = true;
    setSchedulingMethod(googleStatusData.data.connected ? "public_url" : "candidates");
  }, [googleStatusData]);
  const [candidateRows, setCandidateRows] = useState<CandidateRow[]>(() => [
    initialCandidate
      ? { id: crypto.randomUUID(), date: initialCandidate.date, time: initialCandidate.time, endTime: addMinutesToTime(initialCandidate.time, defaultDuration) }
      : emptyCandidateRow(defaultDuration),
    emptyCandidateRow(defaultDuration),
  ]);
  const [eventCampaignId, setEventCampaignId] = useState("");
  const [error, setError] = useState("");

  // 申込み後に、相手に送るURLとDM用のメッセージを見せる（メールを使わない・メールが届かない相手に、DMで送れるように）
  const [sent, setSent] = useState<{ url: string | null } | null>(null);
  const submitMutation = useMutation({
    mutationFn: () => api.post<{ data: { responseUrl: string | null; schedulerUrl: string | null } }>("/oneonone", {
      responderId,
      title: title.trim() || undefined,
      durationMinutes: duration,
      note: note.trim() || undefined,
      memo: memo.trim() || undefined,
      notifyByEmail,
      arrangementMethod: schedulingMethod,
      candidateSlots: schedulingMethod === "candidates" ? candidateRowsToPayload(candidateRows, duration) : undefined,
      eventCampaignId: eventCampaignId || undefined,
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["oneonone-memos"] });
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      const url = res.data.responseUrl ?? res.data.schedulerUrl ?? null;
      if (url) setSent({ url });
      else onSuccess();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "エラーが発生しました"),
  });

  const fixMutation = useMutation({
    mutationFn: (picked: SuggestedSlot) => api.post<{ data: { conferenceUrl: string | null } }>("/oneonone/prearranged", {
      responderId,
      viaCommonSlots: true,
      startAtUtc: picked.startUtc,
      endAtUtc: picked.endUtc,
      conferenceType: conference === "none" ? "manual" : conference,
      conferenceUrl: conference === "manual" ? (conferenceUrl.trim() || undefined) : undefined,
      title: title.trim() || undefined,
      note: note.trim() || undefined,
      memo: memo.trim() || undefined,
      notifyByEmail,
      eventCampaignId: eventCampaignId || undefined,
    }),
    onSuccess: (res, picked) => {
      qc.invalidateQueries({ queryKey: ["oneonone-memos"] });
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      setFixed({ startUtc: picked.startUtc, url: res.data.conferenceUrl });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "エラーが発生しました"),
  });

  const guide = useIntegrationGuide();
  const [checking, setChecking] = useState(false);

  async function connectTool(tool: "google" | "zoom") {
    const label = tool === "google" ? "Google Meet" : "Zoom";
    const ok = await guide.require({ need: tool, reason: `${label}の会議URLを自動で作るには、${tool === "google" ? "Googleカレンダー" : "Zoom"}との連携が必要です。` });
    if (ok) setConferenceChoice(tool === "google" ? "google_meet" : "zoom");
  }

  async function handleSubmit() {
    setError("");
    if (schedulingMethod === "common_slots") {
      if (!isUsableSlot(slot, duration)) {
        setError("「空いている時間を探す」を押して、日時を1つ選んでください");
        return;
      }
      fixMutation.mutate(slot);
      return;
    }
    if (schedulingMethod === "candidates" && !isValidCandidateSet(candidateRows)) {
      setError("候補日時を2〜20件、正しく入力してください（終了時刻は開始時刻より後にしてください）");
      return;
    }
    // 申込先の相手は、あなたが連携している会議ツール（Zoom・Google Meet）から使うものを選ぶ。
    // どちらも連携していないと選べないので、申し込む前に連携をご案内する（公開予約URLを使うときは、Googleカレンダーの連携が必須）
    setChecking(true);
    const ok = await guide.require(
      schedulingMethod === "public_url"
        ? { need: "google", reason: "公開予約URLを使うには、あなたのGoogleカレンダーとの連携が必要です。連携すると、空いている時間だけを相手に選んでもらえます。" }
        : { need: "any", reason: `${responderName}さんは、1to1の日時が決まったときに、あなたが連携している会議ツール（Zoom・Google Meet）から使うものを選びます。どちらとも連携していないと選べないため、先にどちらかと連携してください。` }
    ).finally(() => setChecking(false));
    if (!ok) return;
    submitMutation.mutate();
  }

  if (fixed) {
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
        <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3">
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <Handshake size={20} />
            1to1の日時が決まりました
          </h2>
          <p className="text-sm font-semibold" style={{ color: "var(--color-success)" }}>
            📅 {fmtDateTimeFull(Math.floor(new Date(fixed.startUtc).getTime() / 1000), tz)}
          </p>
          {fixed.url && <ConferenceUrlRow url={fixed.url} />}
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            {responderName}さんにお知らせしました{notifyByEmail ? "（メールでも案内しています）" : ""}。
            都合が悪いときは、どちらからでも「日程を再調整する」で調整し直せます。
          </p>
          <button onClick={onSuccess} className="w-full py-2.5 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>閉じる</button>
        </div>
      </div>
    );
  }

  if (sent?.url) {
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
        <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3">
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <Handshake size={20} />
            1to1を申し込みました
          </h2>
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            {responderName}さんに、申込を届けました{notifyByEmail ? "（メールでも案内しています）" : ""}。
            メールを確認してもらえない場合や、メールで案内しなかった場合は、下のメッセージをDM等でお送りください。
          </p>
          <OneOnOneDmMessage partnerName={responderName} url={sent.url} note={note} defaultOpen />
          <button onClick={onSuccess} className="w-full py-2.5 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>閉じる</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
      <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <Handshake size={20} />
            1to1を申し込む
          </h2>
          <button onClick={onClose} className="p-1.5 rounded-xl" style={{ color: "var(--color-ink-400)" }}>
            <X size={18} />
          </button>
        </div>

        <p className="text-xs mb-4" style={{ color: "var(--color-ink-500)" }}>
          {responderName}さんに申込が届きます。
        </p>

        <div className="space-y-4">
          <OneOnOneEventSelector target="member" value={eventCampaignId} onChange={setEventCampaignId} />

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>日程の決め方</label>
            <SchedulingMethodSelector
              method={schedulingMethod === "common_slots" ? null : schedulingMethod}
              onChange={setSchedulingMethod}
              googleConnected={googleConnected}
              copy="member"
              commonSlots={{ selected: schedulingMethod === "common_slots", onSelect: () => { didSetDefaultMethod.current = true; setSchedulingMethod("common_slots"); } }}
            />
            {schedulingMethod === "common_slots" ? (
              <div className="mt-2.5 space-y-3">
                <OneOnOneSlotPicker partnerId={responderId} partnerName={responderName} duration={duration}
                  onDurationChange={(v) => { durationTouched.current = true; setDuration(v); }} selected={slot} onSelect={setSlot} />
                <ConferenceToolChoice value={conference} onChange={setConferenceChoice} url={conferenceUrl} onUrlChange={setConferenceUrl}
                  google={googleConnected} zoom={zoomConnected} onConnect={(t) => void connectTool(t)} />
              </div>
            ) : schedulingMethod === "public_url" ? (
              <CalendarPreviewLink />
            ) : (
              <div className="mt-2.5">
                <CandidateDateEntry candidates={candidateRows} onChange={setCandidateRows} googleConnected={googleConnected} duration={duration} />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>ミーティングのタイトル</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`${myName}さんと${responderName}さんの1to1`}
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border"
              style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
            />
            <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>
              空のままなら、上のように両者の名前が入った形で、カレンダーやZoomの予定名、通知メールの案内文に使われます
            </p>
          </div>

          {schedulingMethod !== "common_slots" && (
            <div>
              <DurationSelect value={duration} onChange={(v) => { durationTouched.current = true; setDuration(v); }} label="所要時間" />
              <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>
                すべての候補日時に共通の所要時間です（候補日時は開始時刻だけを選びます）。あなたの予約ページ全体の設定は変わりません
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>メッセージ（任意）</label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="例：先日お話しした件でよろしくお願いします"
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border resize-none"
              style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
            />
          </div>

          <MemoField value={memo} onChange={setMemo} />

          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-600)" }}>
            <input type="checkbox" checked={notifyByEmail} onChange={(e) => setNotifyByEmail(e.target.checked)} className="w-4 h-4 rounded" />
            📧 {responderName}さんにメールで通知する
          </label>

          {error && (
            <p className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
              {error}
            </p>
          )}

          <button
            onClick={handleSubmit}
            disabled={submitMutation.isPending || fixMutation.isPending || checking}
            className="w-full py-3.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ background: "var(--color-brand)" }}
          >
            {submitMutation.isPending || fixMutation.isPending || checking ? <Loader2 size={16} className="animate-spin" /> : <Handshake size={16} />}
            {schedulingMethod === "common_slots" ? "この日時で確定して申し込む" : "この内容で申し込む"}
          </button>
        </div>
      </div>
      {guide.dialog}
    </div>
  );
}

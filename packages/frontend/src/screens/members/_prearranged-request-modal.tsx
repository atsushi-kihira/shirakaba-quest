// =============================================================
// 「日程を指定して1to1を申し込む」モーダル
// 既に別の手段で日程調整済みの相手に対し、日時・会議ツールを指定して申し込む。
// =============================================================
import { useEffect, useRef, useState } from "react";
import { DurationSelect } from "@/components/duration-select";
import { useDefaultMeetingDuration } from "@/hooks/use-default-meeting-duration";
import { OneOnOneEventSelector } from "@/components/oneonone-event-selector";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Loader2, CalendarClock, CheckCircle } from "lucide-react";
import { ConferenceUrlRow } from "@/components/conference-url-row";
import { api, ApiError } from "@/lib/api";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import { useAuthStore } from "@/stores/auth-store";
import { DEFAULT_START_TIME, addMinutesToTime } from "@/lib/meeting-time";
import { SingleSlotCalendarPicker } from "../meetings/_single-slot-calendar-picker";
import type { PrefillDateTime } from "@/lib/calendar-prefill";
import { MemoField } from "@/components/oneonone-memo";

type ZoomStatus = { data: { connected: boolean } };
type GoogleStatus = { data: { connected: boolean } };


function todayYMD(): string {
  const now = new Date();
  const tokyo = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  return tokyo;
}

export function PrearrangedRequestModal({
  responderId,
  responderName,
  initialDateTime,
  onClose,
  onSuccess,
}: {
  responderId: string;
  responderName: string;
  /** ホームのカレンダーで選んだ日時。あるときは、日付・開始時刻の初期値にする */
  initialDateTime?: PrefillDateTime;
  onClose: () => void;
  onSuccess: (conferenceUrl: string | null) => void;
}) {
  const qc = useQueryClient();
  const [eventCampaignId, setEventCampaignId] = useState("");
  // 空のままなら、カレンダーなどには、両者の名前が入った「AさんとBさんの1to1」が付く（相手から見ても誰との1to1か分かるように）
  const myName = useAuthStore((s) => s.user?.name) ?? "あなた";
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(initialDateTime?.date ?? todayYMD());
  const [time, setTime] = useState(initialDateTime?.time ?? DEFAULT_START_TIME);
  // 所要時間の初期値は、マイページ（カレンダー/会議ツール設定）の「デフォルトの会議時間」（読み込み後に、まだ本人が変えていなければ、一度だけ反映する）
  const { duration: defaultDuration, loaded: defaultDurationLoaded } = useDefaultMeetingDuration();
  const [duration, setDuration] = useState(initialDateTime?.durationMin ?? defaultDuration);
  // カレンダーで枠の長さを選んで開いたときは、その長さを使う（デフォルトの会議時間で上書きしない）
  const durationTouched = useRef(initialDateTime?.durationMin !== undefined);
  useEffect(() => {
    if (defaultDurationLoaded && !durationTouched.current) setDuration(defaultDuration);
  }, [defaultDurationLoaded, defaultDuration]);
  const [conferenceType, setConferenceType] = useState<"zoom" | "google_meet" | "manual" | "none">("none");
  const [conferenceUrl, setConferenceUrl] = useState("");
  const [note, setNote] = useState("");
  const [memo, setMemo] = useState("");
  const [notifyByEmail, setNotifyByEmail] = useState(true);
  const [error, setError] = useState("");
  // 申込が完了したあと、会議URLが発行されていれば、URLを見せてコピーできる画面に切り替える
  const [sent, setSent] = useState<{ url: string; startAt: string } | null>(null);

  const { data: zoomData } = useQuery<ZoomStatus>({
    queryKey: ["scheduler", "zoom-status"],
    queryFn: () => api.get<ZoomStatus>("/scheduler/oauth/zoom/status"),
  });
  const { data: googleData } = useQuery<GoogleStatus>({
    queryKey: ["scheduler", "google-status"],
    queryFn: () => api.get<GoogleStatus>("/scheduler/oauth/google/status"),
  });
  const zoomConnected = zoomData?.data.connected ?? false;
  const googleConnected = googleData?.data.connected ?? false;

  const submitMutation = useMutation({
    mutationFn: () => {
      const startAtUtc = new Date(`${date}T${time}:00+09:00`).toISOString();
      const endAtUtc = new Date(new Date(startAtUtc).getTime() + duration * 60_000).toISOString();
      if (new Date(startAtUtc).getTime() <= Date.now()) {
        throw new Error("過去の日時は指定できません。これから実施する1to1の日時を入力してください。");
      }
      return api.post<{ data: { id: string; status: string; conferenceUrl: string | null } }>("/oneonone/prearranged", {
        responderId,
        startAtUtc,
        endAtUtc,
        conferenceType: conferenceType === "none" ? "manual" : conferenceType,
        conferenceUrl: conferenceType === "manual" ? (conferenceUrl.trim() || undefined) : undefined,
        title: title.trim() || undefined,
        note: note.trim() || undefined,
        memo: memo.trim() || undefined,
        notifyByEmail,
        eventCampaignId: eventCampaignId || undefined,
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["oneonone-memos"] });
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      const url = res.data.conferenceUrl;
      if (url) setSent({ url, startAt: `${date} ${time}` });
      else onSuccess(null);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "エラーが発生しました"),
  });

  const guide = useIntegrationGuide();
  const [checking, setChecking] = useState(false);

  /** 未連携の会議ツールを選んだとき、その場で連携へご案内する（連携できたら、そのツールを選んだ状態にする） */
  async function pickTool(tool: "google" | "zoom") {
    const label = tool === "google" ? "Google Meet" : "Zoom";
    const ok = await guide.require({ need: tool, reason: `${label}の会議URLを自動で作るには、${tool === "google" ? "Googleカレンダー" : "Zoom"}との連携が必要です。` });
    if (ok) setConferenceType(tool === "google" ? "google_meet" : "zoom");
  }

  async function handleSubmit() {
    setError("");
    // 1to1の申込は、GoogleかZoomのどちらかと連携していることが前提（選んだ会議ツールがあれば、そのツールの連携が必要）
    setChecking(true);
    const need = conferenceType === "google_meet" ? "google" : conferenceType === "zoom" ? "zoom" : "any";
    const ok = await guide.require({
      need,
      reason: need === "any"
        ? `1to1は、あなたが連携している会議ツール（Zoom・Google Meet）を使って進めます。どちらとも連携していないと、日程の変更や会議URLの発行などが自動でできないため、先にどちらかと連携してください。`
        : `選んだ会議ツールの会議URLを自動で作るには、${need === "google" ? "Googleカレンダー" : "Zoom"}との連携が必要です。`,
    }).finally(() => setChecking(false));
    if (!ok) return;
    submitMutation.mutate();
  }

  if (sent) {
    return (
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
        <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-3">
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <CheckCircle size={20} style={{ color: "var(--color-success)" }} />
            1to1を申し込みました
          </h2>
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            {responderName}さんに、{sent.startAt} の1to1を申し込みました{notifyByEmail ? "（メールでも案内しています）" : ""}。
            当日使う会議URLは、下のとおりです。{responderName}さんにも案内されますが、コピーしてDM等でお伝えすることもできます。
          </p>
          <div className="p-3 rounded-2xl" style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.2)" }}>
            <ConferenceUrlRow url={sent.url} />
          </div>
          <p className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>
            あとから確認するときは、ミーティング画面の「1to1ミーティング」タブで見られます。
          </p>
          <button onClick={() => onSuccess(sent.url)} className="w-full py-2.5 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>閉じる</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
      <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold flex items-center gap-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <CalendarClock size={20} />
            日程を指定して申し込む
          </h2>
          <button onClick={onClose} className="p-1.5 rounded-xl" style={{ color: "var(--color-ink-400)" }}>
            <X size={18} />
          </button>
        </div>

        <p className="text-xs mb-4" style={{ color: "var(--color-ink-500)" }}>
          {responderName}さんと既に別の手段で日程調整が済んでいる場合、その日時を指定して申し込めます。{responderName}さんは日程調整不要で「承諾する」か「断る」のみ回答します。
        </p>

        <div className="space-y-4">
          <OneOnOneEventSelector target="member" value={eventCampaignId} onChange={setEventCampaignId} />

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
              空のままなら、上のように両者の名前が入った形で、カレンダーやZoomの予定名に使われます
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>日付</label>
              <input
                type="date"
                value={date}
                min={todayYMD()}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border"
                style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>開始時刻</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl text-sm outline-none border"
                  style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
                />
                {/* 終了時刻は所要時間から決まる（直接は編集できない） */}
                <span className="text-sm shrink-0" style={{ color: "var(--color-ink-500)" }}>〜{time ? addMinutesToTime(time, duration) : "--:--"}</span>
              </div>
            </div>
          </div>

          <DurationSelect value={duration} onChange={(v) => { durationTouched.current = true; setDuration(v); }} label="所要時間" />

          <SingleSlotCalendarPicker connected={googleConnected} date={date} time={time} duration={duration}
            onPick={(d, t) => { setDate(d); setTime(t); }} />

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>会議ツール</label>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: googleConnected ? "var(--color-ink-700)" : "var(--color-ink-500)" }}>
                <input type="radio" checked={conferenceType === "google_meet"} onChange={() => (googleConnected ? setConferenceType("google_meet") : pickTool("google"))} />
                📅 Google Meet{!googleConnected && "（未連携・選ぶと連携できます）"}
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: zoomConnected ? "var(--color-ink-700)" : "var(--color-ink-500)" }}>
                <input type="radio" checked={conferenceType === "zoom"} onChange={() => (zoomConnected ? setConferenceType("zoom") : pickTool("zoom"))} />
                🎥 Zoom{!zoomConnected && "（未連携・選ぶと連携できます）"}
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
                <input type="radio" checked={conferenceType === "manual"} onChange={() => setConferenceType("manual")} />
                ✏️ 会議URLを手入力する
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
                <input type="radio" checked={conferenceType === "none"} onChange={() => setConferenceType("none")} />
                💬 会議URLなし（対面、または別途連絡）
              </label>
            </div>
            {conferenceType === "manual" && (
              <input
                type="text"
                value={conferenceUrl}
                onChange={(e) => setConferenceUrl(e.target.value)}
                placeholder="https://zoom.us/j/..."
                className="w-full mt-2 px-3 py-2.5 rounded-xl text-sm outline-none border"
                style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
              />
            )}
          </div>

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
            disabled={submitMutation.isPending || checking}
            className="w-full py-3.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ background: "var(--color-brand)" }}
          >
            {submitMutation.isPending || checking ? <Loader2 size={16} className="animate-spin" /> : <CalendarClock size={16} />}
            この内容で申し込む
          </button>
        </div>
      </div>
      {guide.dialog}
    </div>
  );
}

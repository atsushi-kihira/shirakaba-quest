// =============================================================
// 「二人の空いている時間を探して決める」ボタンと画面
// 日時がまだ決まっていない1to1（再調整中を含む）で、申込者・相手のどちらからでも使う。
// =============================================================
import { useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Search, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import { useDefaultMeetingDuration } from "@/hooks/use-default-meeting-duration";
import { defaultConferenceChoice, isUsableSlot, type ConferenceChoice } from "@/lib/oneonone-slot";
import { OneOnOneSlotPicker } from "./_oneonone-slot-picker";
import { ConferenceToolChoice } from "./_conference-tool-choice";
import type { SuggestedSlot } from "./_meeting-candidate-picker";

export type CommonSlotSession = {
  id: string;
  status: "pending" | "accepted" | "completed" | "rejected" | "cancelled";
  myRole: "requester" | "responder" | string;
  scheduledFor?: number | null;
  requesterCompletedAt: number | null;
  responderCompletedAt: number | null;
  partner?: { id: string; name: string } | null;
  customDurationMinutes?: number | null;
  /** この1to1で使える会議ツール（申込者の連携分） */
  fixConferenceTypes?: ("google_meet" | "zoom")[];
};

export function FindCommonSlotButton({ session, className }: { session: CommonSlotSession; className?: string }) {
  const [open, setOpen] = useState(false);
  const guide = useIntegrationGuide();

  const available = (session.status === "pending" || session.status === "accepted")
    && !session.scheduledFor && !session.requesterCompletedAt && !session.responderCompletedAt && !!session.partner;
  if (!available) return null;

  async function handleOpen() {
    const ok = await guide.require({ need: "google", reason: "二人の空いている時間を探すには、あなたのGoogleカレンダーとの連携が必要です。" });
    if (ok) setOpen(true);
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => void handleOpen()}
        className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-sm font-medium text-white"
        style={{ background: "var(--color-success)" }}
      >
        <Search size={14} />
        二人の空いている時間を探して決める
      </button>
      {open && createPortal(<FindCommonSlotModal session={session} onClose={() => setOpen(false)} />, document.body)}
      {guide.dialog}
    </div>
  );
}

function FindCommonSlotModal({ session, onClose }: { session: CommonSlotSession; onClose: () => void }) {
  const qc = useQueryClient();
  const guide = useIntegrationGuide();
  const partner = session.partner!;
  const { duration: defaultDuration } = useDefaultMeetingDuration();
  const [pickedDuration, setPickedDuration] = useState<number | null>(null);
  const duration = pickedDuration ?? session.customDurationMinutes ?? defaultDuration;
  const [slot, setSlot] = useState<SuggestedSlot | null>(null);
  const [choice, setChoice] = useState<ConferenceChoice | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  const google = !!session.fixConferenceTypes?.includes("google_meet");
  const zoom = !!session.fixConferenceTypes?.includes("zoom");
  const conference = choice ?? defaultConferenceChoice(google, zoom);

  const submit = useMutation({
    mutationFn: (picked: SuggestedSlot) => api.post(`/oneonone/${session.id}/fix-schedule`, {
      startAtUtc: picked.startUtc,
      endAtUtc: picked.endUtc,
      conferenceType: conference === "none" ? "manual" : conference,
      conferenceUrl: conference === "manual" ? (url.trim() || undefined) : undefined,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      qc.invalidateQueries({ queryKey: ["scheduler", "bookings", "upcoming"] });
      onClose();
    },
    onError: (e) => {
      setError(e instanceof ApiError ? e.message : "エラーが発生しました。時間をおいて、もう一度お試しください。");
      qc.invalidateQueries({ queryKey: ["oneonone"] });
    },
  });

  async function connect(tool: "google" | "zoom") {
    const label = tool === "google" ? "Google Meet" : "Zoom";
    const ok = await guide.require({ need: tool, reason: `${label}の会議URLを自動で作るには、${tool === "google" ? "Googleカレンダー" : "Zoom"}との連携が必要です。` });
    if (!ok) return;
    setChoice(tool === "google" ? "google_meet" : "zoom");
    void qc.invalidateQueries({ queryKey: ["oneonone"] });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }}>
      <div role="dialog" aria-modal="true" aria-label="空いている時間から日時を決める" className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[90vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            {partner.name}さんとの1to1の日時を決める
          </h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl shrink-0" style={{ color: "var(--color-ink-400)" }} aria-label="閉じる">
            <X size={18} />
          </button>
        </div>

        <OneOnOneSlotPicker partnerId={partner.id} partnerName={partner.name} duration={duration}
          onDurationChange={setPickedDuration} selected={slot} onSelect={setSlot} />

        <ConferenceToolChoice value={conference} onChange={setChoice} url={url} onUrlChange={setUrl}
          google={google} zoom={zoom} onConnect={session.myRole === "requester" ? (t) => void connect(t) : undefined} />

        {error && (
          <p className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>{error}</p>
        )}

        <button
          type="button"
          onClick={() => {
            setError("");
            if (!isUsableSlot(slot, duration)) { setError("日時を選んでください"); return; }
            submit.mutate(slot);
          }}
          disabled={!isUsableSlot(slot, duration) || submit.isPending}
          className="w-full py-3.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
          style={{ background: "var(--color-brand)" }}
        >
          {submit.isPending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
          この日時で確定する
        </button>
        <p className="text-[11px] text-center" style={{ color: "var(--color-ink-400)" }}>
          確定すると、{partner.name}さんにお知らせします。都合が悪いときは、どちらからでも再調整できます。
        </p>
      </div>
      {guide.dialog}
    </div>
  );
}

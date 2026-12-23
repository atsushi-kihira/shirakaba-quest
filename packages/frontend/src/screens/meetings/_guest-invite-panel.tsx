// =============================================================
// 「外部の方を1to1に招待」パネル（ビジター向け画面に最初から表示する）
// 日程の決め方（公開予約URL／候補日提示）を選び、メンバー向けの1to1申込と同様に
// 「この内容で申し込む」ボタンを押して申し込む。メールで案内する／しないに関わらず、
// 必ず招待レコードが作成され、送信中の招待（未確定）として一覧に残る。
// - 公開予約URLを選んだ場合、この招待専用の固定URL（申込み後に表示、コピーしても切り替わらない）を発行する。
// - 候補日提示を選んだ場合、メールで案内するなら相手の名前・メールが必須、
//   案内しないなら不要（その場合は相手自身がリンクを開いた際に入力する）。
// =============================================================
import { GuestContactMatch, GuestContactName, SameNameContactHint } from "@/components/guest-contact-link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserPlus, Copy, Check, ExternalLink, Mail } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useIntegrationGuide } from "@/hooks/use-integration-guide";
import { useTimezone } from "@/hooks/use-timezone";
import { useSettings } from "@/hooks/use-settings";
import { fmtDateTime } from "@/lib/date";
import { SchedulingMethodSelector, type SchedulingMethod } from "./_scheduling-method-selector";
import { RelationshipPicker, RelationshipEditor } from "@/components/relationship-picker";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { CalendarPreviewLink } from "@/components/calendar-preview-link";
import { OneOnOneEventSelector } from "@/components/oneonone-event-selector";
import { OneOnOneDmMessage } from "@/components/oneonone-dm-message";
import { DurationSelect } from "@/components/duration-select";
import { GuestPrearrangedModal } from "./_guest-prearranged-modal";
import { ExternalContactSelect, PickedContactChip, type PickableContact } from "@/components/external-contact-select";
import { CandidateDateEntry, isValidCandidateSet, candidateRowsToPayload, emptyCandidateRow, type CandidateRow } from "./_candidate-date-entry";
import { addMinutesToTime } from "@/lib/meeting-time";
import type { PrefillDateTime } from "@/lib/calendar-prefill";
import { MemoField } from "@/components/oneonone-memo";

type GuestInviteResult = {
  id: string;
  status: string;
  arrangementMethod: SchedulingMethod;
  inviteUrl: string;
  expiresAt: number;
  guestName: string;
  emailSent: boolean;
};

export type GuestInviteListItem = {
  id: string;
  guestName: string;
  guestEmail: string;
  arrangementMethod: SchedulingMethod;
  status: "pending" | "selected" | "cancelled" | "expired";
  customTitle: string | null;
  createdAt: number;
  expiresAt: number;
  inviteUrl: string | null;
  /** 招待を作るときに入力した、任意のメッセージ */
  customNote?: string | null;
  /** その方との関係性 */
  relationships?: string[];
  /** 結びつく外部人脈 */
  contactId?: string | null;
  contactVia?: "registered" | "chosen" | "email" | null;
  contactRelationships?: string[];
};

export function GuestInvitePanel({ initialCandidate }: { initialCandidate?: PrefillDateTime } = {}) {
  const tz = useTimezone();
  const { data: googleStatusData } = useQuery<{ data: { connected: boolean } }>({
    queryKey: ["scheduler", "google-status"],
    queryFn: () => api.get("/scheduler/oauth/google/status"),
  });
  const googleConnected = googleStatusData?.data.connected ?? false;
  const qc = useQueryClient();
  const { data: sentInvitesData } = useQuery<{ data: GuestInviteListItem[] }>({
    queryKey: ["oneonone", "guest-invites"],
    queryFn: () => api.get("/oneonone/guest-invites"),
  });
  const pendingInvites = (sentInvitesData?.data ?? []).filter((i) => i.status === "pending" && i.inviteUrl);

  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  // 登録済みの外部人脈から選んだ相手（同じ方との1to1を、新しい人にせず、同じ人脈の更新として扱う）
  const [pickedContact, setPickedContact] = useState<PickableContact | null>(null);
  const [note, setNote] = useState("");
  const [memo, setMemo] = useState("");
  // その方との関係性（招待中・予定の一覧に出し、1to1のあとの外部人脈に引き継ぐ）
  const [relationships, setRelationships] = useState<string[]>([]);
  // 「相手にメールで案内する」の初期状態は、管理者の「外部の方との連絡」設定に従う（メール主体ならオン、DM主体ならオフ）。
  // 設定の読み込みが終わるまでは、メール主体（初期設定）として扱い、読み込み後に1度だけ反映する。
  // 読み込み前にメンバーが自分で切り替えていた場合は、その選択を優先する。
  const { externalContactMode, isLoading: settingsLoading } = useSettings();
  const [notifyByEmail, setNotifyByEmailState] = useState(true);
  const notifyTouched = useRef(false);
  const didApplyContactMode = useRef(false);
  useEffect(() => {
    if (didApplyContactMode.current || settingsLoading) return;
    didApplyContactMode.current = true;
    if (!notifyTouched.current) setNotifyByEmailState(externalContactMode === "email");
  }, [settingsLoading, externalContactMode]);
  const setNotifyByEmail = (v: boolean) => { notifyTouched.current = true; setNotifyByEmailState(v); };
  const [schedulingMethod, setSchedulingMethod] = useState<SchedulingMethod>("candidates");
  // カレンダーで選んだ日時が渡されているときは、「候補日を選んで提示する」のまま始める
  const didSetDefaultMethod = useRef(!!initialCandidate);
  useEffect(() => {
    if (didSetDefaultMethod.current || googleStatusData === undefined) return;
    didSetDefaultMethod.current = true;
    setSchedulingMethod(googleStatusData.data.connected ? "public_url" : "candidates");
  }, [googleStatusData]);
  const [candidateRows, setCandidateRows] = useState<CandidateRow[]>(() => [
    initialCandidate
      ? { id: crypto.randomUUID(), date: initialCandidate.date, time: initialCandidate.time, endTime: addMinutesToTime(initialCandidate.time, 60) }
      : emptyCandidateRow(),
    emptyCandidateRow(),
  ]);
  const [error, setError] = useState("");
  const [eventCampaignId, setEventCampaignId] = useState("");
  const [duration, setDuration] = useState(60);
  const [submitResult, setSubmitResult] = useState<GuestInviteResult | null>(null);
  const [copied, setCopied] = useState(false);
  // 「すでに日程調整済み」の相手を、日時を指定して登録するモーダル
  const [showPrearranged, setShowPrearranged] = useState(false);

  const submitMutation = useMutation({
    mutationFn: () => api.post<{ data: GuestInviteResult }>("/oneonone/guest-invites", {
      guestName: guestName.trim() || undefined,
      // メールで案内しないときは、入力欄が使えないので、入っていたメールアドレスは送らない
      guestEmail: notifyByEmail ? guestEmail.trim() || undefined : undefined,
      note: note.trim() || undefined,
      memo: memo.trim() || undefined,
      notifyByEmail,
      arrangementMethod: schedulingMethod,
      candidateSlots: schedulingMethod === "candidates" ? candidateRowsToPayload(candidateRows, duration) : undefined,
      durationMinutes: duration,
      eventCampaignId: eventCampaignId || undefined,
      contactId: pickedContact?.id,
      relationships,
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["oneonone-memos"] });
      qc.invalidateQueries({ queryKey: ["oneonone", "guest-invites"] });
      setSubmitResult(res.data);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "エラーが発生しました"),
  });

  // 公開予約URL方式は、招待専用の固定URLを発行するため、メール案内の有無に関わらず
  // 誰宛のURLかを予約ページに表示できるよう名前を必須にする
  const nameRequired = schedulingMethod === "public_url" || notifyByEmail;
  const emailRequired = notifyByEmail;
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const nameValid = !nameRequired || !!guestName.trim();
  const emailValid = !emailRequired || emailRe.test(guestEmail.trim());
  const candidatesFilledCount = candidateRows.filter((r) => r.date).length;
  const canSubmit = schedulingMethod === "public_url"
    ? nameValid && emailValid
    : isValidCandidateSet(candidateRows) && nameValid && emailValid;

  const guide = useIntegrationGuide();
  const [checking, setChecking] = useState(false);

  async function handleSubmit() {
    setError("");
    if (schedulingMethod === "candidates" && !isValidCandidateSet(candidateRows)) {
      setError("候補日時を2〜20件、正しく入力してください（終了時刻は開始時刻より後にしてください）");
      return;
    }
    if (nameRequired && !guestName.trim()) {
      setError("招待する相手のお名前を入力してください");
      return;
    }
    if (emailRequired && !emailValid) {
      setError("メールで案内する場合は、相手のメールアドレスを正しく入力してください");
      return;
    }
    if (relationships.length === 0) {
      setError("関係性を選んでください（どんなつながりの方か、あとで分かるようにするためです）");
      return;
    }
    // 招待された相手は、あなたが連携している会議ツール（Zoom・Google Meet）から使うものを選ぶ。
    // どちらも連携していないと選べないので、先に連携をご案内する（公開予約URLを使うときは、Googleカレンダーの連携が必須）
    setChecking(true);
    const ok = await guide.require(
      schedulingMethod === "public_url"
        ? { need: "google", reason: "公開予約URLを使うには、あなたのGoogleカレンダーとの連携が必要です。連携すると、空いている時間だけを相手に選んでもらえます。" }
        : { need: "any", reason: "招待した相手は、1to1の日時が決まったときに、あなたが連携している会議ツール（Zoom・Google Meet）から使うものを選びます。どちらとも連携していないと選べないため、先にどちらかと連携してください。" }
    ).finally(() => setChecking(false));
    if (!ok) return;
    submitMutation.mutate();
  }

  function handleCopy() {
    if (!submitResult) return;
    navigator.clipboard.writeText(submitResult.inviteUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function resetToForm() {
    setSubmitResult(null);
    setGuestName("");
    setGuestEmail("");
    setPickedContact(null);
    setNote("");
    setMemo("");
    setRelationships([]);
    setCandidateRows([emptyCandidateRow(), emptyCandidateRow()]);
  }

  if (submitResult) {
    const isPublicUrl = submitResult.arrangementMethod === "public_url";
    return (
      <div className="space-y-4">
        <div className="card-paper rounded-2xl p-4 space-y-3">
          <p className="text-sm font-medium flex items-center gap-1.5" style={{ color: "var(--color-success)" }}>
            <UserPlus size={16} />
            {isPublicUrl ? "1to1の申込みが完了しました" : "招待リンクを発行しました"}
          </p>
          {submitResult.emailSent && (
            <p className="text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(90,140,92,0.1)", color: "var(--color-success)" }}>
              ✅ {submitResult.guestName || "相手"}さんにメールでも案内を送信しました
            </p>
          )}
          <div className="space-y-2">
            <p className="text-xs break-all px-3 py-2 rounded-xl" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-700)" }}>
              {submitResult.inviteUrl}
            </p>
            <p className="text-[11px] leading-relaxed" style={{ color: "var(--color-ink-400)" }}>
              ⚠️ このURLは{submitResult.guestName ? `${submitResult.guestName}様` : "招待した相手"}専用です。他の方には転送しないでください。
              <br />
              有効期限：{fmtDateTime(submitResult.expiresAt, tz)}まで
            </p>
            <div className="flex gap-2">
              <button
                onClick={handleCopy}
                className="flex-1 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5"
                style={{ background: copied ? "var(--color-success)" : "var(--color-paper-200)", color: copied ? "white" : "var(--color-ink-600)" }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? "コピーしました" : "URLをコピー"}
              </button>
              <a
                href={submitResult.inviteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
              >
                <ExternalLink size={13} />
                開く
              </a>
            </div>
            <OneOnOneDmMessage partnerName={submitResult.guestName} url={submitResult.inviteUrl} note={note} defaultOpen={!submitResult.emailSent} />
          </div>
          <button onClick={resetToForm} className="text-xs font-medium" style={{ color: "var(--color-ink-400)" }}>
            別の招待を作成する →
          </button>
        </div>
        <PendingGuestInvitesList invites={pendingInvites} excludeId={submitResult.id} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PendingGuestInvitesList invites={pendingInvites} />

      <div className="card-paper rounded-2xl p-4 space-y-4">
        <p className="text-sm font-semibold flex items-center gap-1.5" style={{ color: "var(--color-ink-800)" }}>
          <UserPlus size={16} />
          外部の方を1to1に招待
        </p>

        {/* 2回目以降の方は、登録済みの外部人脈から選べる（名前・メールアドレスが入り、1to1の記録も、その人脈の更新になる） */}
        {pickedContact ? (
          <PickedContactChip contact={pickedContact} onClear={() => { setPickedContact(null); setRelationships([]); }} />
        ) : (
          <ExternalContactSelect
            label="📇 登録済みの外部人脈から選ぶ（2回目以降の方に便利です）"
            onPick={(ct) => {
              setPickedContact(ct);
              setGuestName(ct.name);
              if (ct.email) setGuestEmail(ct.email);
              if (ct.relationships?.length) setRelationships(ct.relationships);
            }}
          />
        )}

        <SameNameContactHint name={pickedContact ? "" : guestName} onPick={(ct) => {
          setPickedContact(ct);
          if (ct.email && !guestEmail.trim()) setGuestEmail(ct.email);
          if (ct.relationships?.length) setRelationships((prev) => [...new Set([...prev, ...ct.relationships!])]);
        }}>
          {(matchButton) => (
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
                招待する相手の名前{nameRequired && <span style={{ color: "var(--color-brand)" }}>　※必須</span>}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="例：田中 一郎"
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl text-sm outline-none border"
                  style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
                />
                {matchButton}
              </div>
            </div>
          )}
        </SameNameContactHint>
        {/* 「メールで案内する」のチェックと、メールアドレスの入力欄は、ひとまとまりで表示する */}
        <div className="rounded-xl p-3 space-y-2.5 border" style={{ background: "var(--color-paper-100)", borderColor: "var(--color-paper-300)" }}>
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
            <input type="checkbox" checked={notifyByEmail} onChange={(e) => setNotifyByEmail(e.target.checked)} className="w-4 h-4 rounded" />
            📧 相手にメールで案内する
          </label>
          <div>
            <label htmlFor="guest-invite-email" className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>
              メールアドレス{emailRequired && <span style={{ color: "var(--color-brand)" }}>　※必須</span>}
            </label>
            <input
              id="guest-invite-email"
              type="email"
              value={guestEmail}
              onChange={(e) => setGuestEmail(e.target.value)}
              disabled={!notifyByEmail}
              placeholder={notifyByEmail ? "例：tanaka@example.com" : "メールで通知しないので入力は不要です"}
              className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border disabled:cursor-not-allowed disabled:opacity-60"
              style={{ background: notifyByEmail ? "var(--color-paper-50)" : "var(--color-paper-200)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }}
            />
            {pickedContact && notifyByEmail && !pickedContact.email && (
              <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-400)" }}>
                この方の人脈には、メールアドレスがまだ登録されていません。入力すると、1to1のあと、人脈にも自動で残ります。
              </p>
            )}
            {!notifyByEmail && (
              <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-400)" }}>
                メールで案内しない設定です。申込み後に表示される招待URLを、LINE・Messengerなどで相手に送ってください（メールアドレスは、相手がリンクを開いたときに入力してもらいます）。メールで案内する場合は、上のチェックをオンにしてください。
              </p>
            )}
          </div>
        </div>

        <RelationshipPicker value={relationships} onChange={setRelationships} required
          note="招待中・予定の一覧に表示されます。1to1のあと外部人脈に登録するときも、そのまま引き継がれます（相手には表示されません）。" />

        <OneOnOneEventSelector target="visitor" value={eventCampaignId} onChange={setEventCampaignId} />

        <div>
          <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>日程の決め方</label>
          <SchedulingMethodSelector method={schedulingMethod} onChange={setSchedulingMethod} googleConnected={googleConnected} copy="guest" />
        </div>

        {schedulingMethod === "public_url" ? (
          <div className="space-y-2">
            <p className="text-xs px-3 py-2.5 rounded-xl" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-500)" }}>
              🔗 公開予約URLは、この内容で申込みを行ったのちに表示されます。
            </p>
            <CalendarPreviewLink className="" />
          </div>
        ) : (
          <>
            <DurationSelect value={duration} onChange={setDuration} />
            <CandidateDateEntry candidates={candidateRows} onChange={setCandidateRows} googleConnected={googleConnected} duration={duration} />
          </>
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

        {error && (
          <p className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
            {error}
          </p>
        )}

        <button
          onClick={handleSubmit}
          disabled={submitMutation.isPending || checking || !canSubmit}
          className="w-full py-3.5 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
          style={{ background: "var(--color-brand)" }}
        >
          {submitMutation.isPending || checking ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
          {schedulingMethod === "candidates"
            ? `この${candidatesFilledCount}件の候補で申し込む`
            : "この内容で申し込む"}
        </button>

        <div className="pt-1 space-y-1.5">
          <button
            type="button"
            onClick={() => setShowPrearranged(true)}
            className="w-full flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium transition"
            style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
          >
            📅 すでに日程調整済み？日時を指定して登録する
          </button>
          <p className="text-xs px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-600)" }}>
            💡 相手の回答を待たずに、日時が決まっている1to1を、その場で確定済みとして登録したい場合は、こちらをご利用ください。
          </p>
        </div>
      </div>

      {showPrearranged && (
        <GuestPrearrangedModal
          initialName={guestName}
          initialEmail={guestEmail}
          initialNotify={notifyByEmail}
          initialContact={pickedContact}
          initialRelationships={relationships}
          initialMemo={memo}
          initialDateTime={initialCandidate}
          onClose={() => setShowPrearranged(false)}
        />
      )}
      {guide.dialog}
    </div>
  );
}

// ----------------------------------------------------------------
// 送信済みの招待（未確定分）を一覧表示する。招待作成直後の画面を離れてしまっても、
// あとから招待URLをコピーしてDM等で送り直せるようにするため。
// 不要になった招待は個別に、またはまとめて削除できる。
// ----------------------------------------------------------------
export function PendingGuestInvitesList({ invites, excludeId }: { invites: GuestInviteListItem[]; excludeId?: string }) {
  const qc = useQueryClient();
  const visible = invites.filter((i) => i.id !== excludeId);

  const deleteAllMutation = useMutation({
    mutationFn: (notify: boolean) => api.delete("/oneonone/guest-invites", { notify }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["oneonone", "guest-invites"] }),
  });

  function handleDeleteAll() {
    if (!confirm("未確定の招待をすべて削除しますか？")) return;
    const hasEmail = visible.some((i) => i.guestEmail);
    const notify = hasEmail && confirm("メールアドレスが分かっている招待について、キャンセルの通知メールを送りますか？");
    deleteAllMutation.mutate(notify);
  }

  if (visible.length === 0) return null;

  return (
    <div className="card-paper rounded-2xl p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold flex items-center gap-1.5" style={{ color: "var(--color-ink-800)" }}>
          <Mail size={15} />
          送信中の招待（未確定）
        </p>
        {visible.length > 1 && (
          <button
            onClick={handleDeleteAll}
            disabled={deleteAllMutation.isPending}
            className="text-xs font-medium disabled:opacity-50"
            style={{ color: "var(--color-ink-400)" }}
          >
            {deleteAllMutation.isPending ? <Loader2 size={11} className="animate-spin inline mr-1" /> : null}
            すべて削除
          </button>
        )}
      </div>
      <div className="space-y-2">
        {visible.map((invite) => (
          <PendingGuestInviteRow key={invite.id} invite={invite} />
        ))}
      </div>
    </div>
  );
}

function PendingGuestInviteRow({ invite }: { invite: GuestInviteListItem }) {
  const qc = useQueryClient();
  const tz = useTimezone();
  const [copied, setCopied] = useState(false);
  function handleCopy() {
    if (!invite.inviteUrl) return;
    navigator.clipboard.writeText(invite.inviteUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  const deleteMutation = useMutation({
    mutationFn: (notify: boolean) => api.delete(`/oneonone/guest-invites/${invite.id}`, { notify }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["oneonone", "guest-invites"] }),
  });
  function handleDelete() {
    if (!confirm("この招待を削除しますか？")) return;
    const notify = !!invite.guestEmail && confirm(`${invite.guestName || "ゲスト"}様（${invite.guestEmail}）に、この招待をキャンセルした旨をメールで通知しますか？`);
    deleteMutation.mutate(notify);
  }
  return (
    <div className="rounded-xl p-2.5 space-y-1.5" style={{ background: "var(--color-paper-100)" }}>
      <GuestContactMatch name={invite.guestName} contactId={invite.contactId} contactVia={invite.contactVia} endpoint={`/oneonone/guest-invites/${invite.id}/contact`}>
        {(matchButton) => (
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium" style={{ color: "var(--color-ink-700)" }}>
                {invite.guestName ? <GuestContactName name={invite.guestName} contactId={invite.contactId} /> : "（名前未設定のゲスト）"}
                {matchButton}
                <span className="ml-1.5 font-normal" style={{ color: "var(--color-ink-400)" }}>
                  {invite.arrangementMethod === "candidates" ? "候補日提示" : "公開予約URL"}
                </span>
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: "var(--color-ink-400)" }}>
                {fmtDateTime(invite.createdAt, tz)} 発行
              </p>
            </div>
            <button
              onClick={handleDelete}
              disabled={deleteMutation.isPending}
              className="text-[11px] font-medium shrink-0 disabled:opacity-50"
              style={{ color: "var(--color-brand)" }}
            >
              削除
            </button>
          </div>
        )}
      </GuestContactMatch>
      <RelationshipEditor value={invite.relationships} contactValue={invite.contactRelationships} endpoint={`/oneonone/guest-invites/${invite.id}/relationships`} />
      <OneOnOneMemo kind="invite" refId={invite.id} />
      <p className="text-[11px] break-all" style={{ color: "var(--color-ink-500)" }}>{invite.inviteUrl}</p>
      <p className="text-[11px] leading-relaxed" style={{ color: "var(--color-ink-400)" }}>
        ⚠️ このURLは{invite.guestName ? `${invite.guestName}様` : "招待した相手"}専用です。他の方には転送しないでください。
        <br />
        有効期限：{fmtDateTime(invite.expiresAt, tz)}まで
      </p>
      <div className="flex gap-1.5">
        <button
          onClick={handleCopy}
          className="flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5"
          style={{ background: copied ? "var(--color-success)" : "var(--color-paper-200)", color: copied ? "white" : "var(--color-ink-600)" }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "コピーしました" : "URLをコピー"}
        </button>
        {invite.inviteUrl && (
          <a
            href={invite.inviteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5"
            style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
          >
            <ExternalLink size={12} />
            開く
          </a>
        )}
      </div>
      {invite.inviteUrl && <OneOnOneDmMessage partnerName={invite.guestName} url={invite.inviteUrl} note={invite.customNote} />}
    </div>
  );
}

// =============================================================
// 外部ゲストとの1to1予約から、そのゲストを外部人脈として登録するモーダル
// 招待時は公開予約URLを送るだけの簡単な導線を保ったまま、
// ミーティング終了後にホーム画面から人脈登録を促す（案A）
// すでに登録済みの外部人脈の方（招待のときに選んだ方、または同じメールアドレスの方）と同じ人なら、
// 新しい人として登録せず、その人脈の情報を更新する（同じ方と繰り返し1to1をするたびに、情報を育てていける）。
// 二重登録を防ぐため、登録済みかどうかを調べ終わるまでは登録できない。自動で見分けられなくても、同姓同名の方がいれば、
// 「その方を更新する」か「別の方として登録する」かを選んでもらう。
// =============================================================
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X, Sparkles, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { NotFoundPrivateNote } from "@/components/not-found-private-note";
import { DeferredSheetField } from "@/components/profile-sheet/deferred-sheet-field";
import { saveDeferredSheet } from "@/components/profile-sheet/profile-sheet-shared";
import { ExternalContactSelect, type PickableContact } from "@/components/external-contact-select";
import { useFreshOwnContacts } from "@/hooks/use-fresh-own-contacts";
import { ContactCandidates } from "@/components/guest-contact-link";
import { filterSameName } from "@/hooks/use-same-name-contacts";
import { ContactSnsFields, EMPTY_SNS, snsFromContact, snsPayload } from "@/components/contact-sns-fields";
import { RelationshipPicker } from "@/components/relationship-picker";
import type { ProfileSheetFields } from "@shared/types";

type Visibility = "private" | "existence" | "full";
const VISIBILITY_LABEL: Record<Visibility, string> = {
  private: "🔒 非公開（自分だけのメモ）",
  existence: "👤 存在のみ公開（名前は伏せる）",
  full: "🌐 完全公開（名前も表示）",
};

type Props = {
  bookingId: string;
  guestName: string;
  guestCompany?: string | null;
  onClose: () => void;
};

type SummaryPreview = { status: "done" | "not_found" | "error"; summary: string | null; detail: string | null; specialty: string | null };

export function AddContactFromBookingModal({ bookingId, guestName, guestCompany, onClose }: Props) {
  const qc = useQueryClient();
  const [name, setName] = useState(guestName);
  const [specialty, setSpecialty] = useState("");
  const [company, setCompany] = useState(guestCompany ?? "");
  const [note, setNote] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("existence");
  const [error, setError] = useState("");
  const [aiSummary, setAiSummary] = useState<{ summary: string; detail: string } | null>(null);
  const [aiError, setAiError] = useState("");
  const [sheet, setSheet] = useState<ProfileSheetFields | null>(null);
  const [sns, setSns] = useState(EMPTY_SNS);
  // 関係性。手で直すまでは、「登録済みの方の関係性」と「この1to1の申し込みで入力した関係性」を合わせたものを使う
  const [editedRelationships, setEditedRelationships] = useState<string[] | null>(null);

  // すでに登録済みの人脈のどの方にあたるか（招待のときに選んだ方、または同じメールアドレスの方）。見つかれば、その方の情報を更新する
  const [target, setTarget] = useState<PickableContact | null>(null);
  const own = useFreshOwnContacts();
  const match = useQuery({
    queryKey: ["scheduler", "bookings", "contact-match", bookingId],
    queryFn: () => api.get<{ data: { contactId: string | null; relationships?: string[] } }>(`/scheduler/bookings/${bookingId}/contact-match`),
    // 予定のカードで関係性を直した直後でも、古い内容を使わないようにする
    refetchOnMount: "always",
  });
  const matchData = match.data;
  const relationships = editedRelationships
    ?? [...new Set([...(target?.relationships ?? []), ...(matchData?.data.relationships ?? [])])];
  /** 登録済みの方を、更新の相手にして、入力欄に今の内容を入れる */
  function applyTarget(ct: PickableContact) {
    setTarget(ct);
    setName(ct.name);
    setSpecialty(ct.specialty ?? "");
    setCompany(ct.company ?? guestCompany ?? "");
    // 外部ゲストの回答から自動で入った定型の備考は、引き継がない
    setNote(ct.source === "guest" ? "" : ct.note ?? "");
    setVisibility(ct.visibility);
    setSns(snsFromContact(ct));
    setEditedRelationships(null);
    setAiSummary(null);
    setAiError("");
  }
  // 「別の方」と答えた方（もう一度は聞かない）
  const [otherPersonIds, setOtherPersonIds] = useState<string[]>([]);
  // 「この方ではない」を選んだら、新しい方として、最初の入力に戻す
  function clearTarget() {
    if (target) setOtherPersonIds((ids) => [...ids, target.id]);
    setTarget(null);
    setName(guestName);
    setSpecialty("");
    setCompany(guestCompany ?? "");
    setNote("");
    setVisibility("existence");
    setSns(EMPTY_SNS);
    setEditedRelationships(null);
    setAiSummary(null);
    setAiError("");
  }
  // 自動で見つかった方は、画面を開いたときに1回だけ、更新の相手にする（「この方ではない」を選んだあとは、勝手に戻さない）
  const [autoChecked, setAutoChecked] = useState(false);
  // isSuccess も見る（失敗のあとの取り直し中は、結果がないのに isFetchedAfterMount が true になる）
  const lookedUp = own.ready && match.isFetchedAfterMount && match.isSuccess;
  useEffect(() => {
    if (autoChecked || !lookedUp) return;
    const ct = own.contacts.find((x) => x.id === matchData?.data.contactId);
    if (ct) applyTarget(ct);
    setAutoChecked(true);
  }, [autoChecked, lookedUp]); // eslint-disable-line react-hooks/exhaustive-deps

  // 登録済みかどうかの確認。調べ終わるまで、また同姓同名の方について答えてもらうまでは、登録できない
  const checkFailed = !autoChecked && (own.failed || (match.isError && !match.isFetching));
  const checking = !autoChecked && !checkFailed;
  const sameName = autoChecked && !target ? filterSameName(own.contacts, name) : [];
  const undecided = sameName.filter((ct) => !otherPersonIds.includes(ct.id));
  const registeringAsOther = sameName.length > 0 && undecided.length === 0;

  const generateSummary = useMutation({
    mutationFn: () => api.post<{ data: SummaryPreview }>("/collab/contacts/generate-summary-preview", {
      company: company.trim(),
      name: name.trim(),
    }),
    onSuccess: (res) => {
      const result = res.data;
      if (result.status === "done") {
        setSpecialty(result.specialty ?? specialty);
        setAiSummary({ summary: result.summary ?? "", detail: result.detail ?? result.summary ?? "" });
      } else {
        setAiError("会社概要が見つかりませんでした。会社名を確認するか、手入力してください。");
      }
    },
    onError: (e) => setAiError(e instanceof ApiError ? e.message : "AI生成に失敗しました"),
  });

  function handleGenerate() {
    setAiError("");
    if (!company.trim()) { setAiError("先に会社名/屋号を入力してください"); return; }
    generateSummary.mutate();
  }

  const create = useMutation({
    mutationFn: async () => {
      let contactId: string;
      if (target) {
        // 登録済みの人脈を、いまの内容で更新して、この1to1を結びつける（新しい人脈は作らない）
        await api.patch(`/collab/contacts/${target.id}`, {
          name: name.trim(),
          specialty: specialty.trim(),
          company: company.trim(),
          note: note.trim(),
          visibility,
          relationships,
          ...snsPayload(sns),
          ...(aiSummary ? { businessSummary: aiSummary.summary, businessSummaryDetail: aiSummary.detail } : {}),
        });
        await api.post(`/scheduler/bookings/${bookingId}/link-contact`, { contactId: target.id });
        contactId = target.id;
      } else {
        const res = await api.post<{ data: { id: string } }>("/collab/contacts", {
          name: name.trim(),
          specialty: specialty.trim() || undefined,
          company: company.trim() || undefined,
          note: note.trim() || undefined,
          visibility,
          relationships,
          ...snsPayload(sns),
          sourceBookingId: bookingId,
          ...(aiSummary ? { businessSummary: aiSummary.summary, businessSummaryDetail: aiSummary.detail } : {}),
        });
        contactId = res.data.id;
      }
      // もらった資料のメモは、人脈ができたあとで保存する。失敗しても、人脈の登録は取り消さない
      const sheetSaved = await saveDeferredSheet(contactId, sheet);
      if (!sheetSaved) window.alert("人脈は登録しました。ただ、もらった資料のメモは保存できませんでした。外部人脈の一覧から名前を押して、もう一度取り込んでください。");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["profile-sheet"] });
      qc.invalidateQueries({ queryKey: ["collab", "contacts"] });
      qc.invalidateQueries({ queryKey: ["collab", "graph"] });
      // "scheduler","bookings" 配下すべて（一覧・人脈登録待ち・直近予約・詳細）をまとめて無効化する
      qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] });
      onClose();
    },
    onError: (e: Error) => setError(e.message || (target ? "更新に失敗しました" : "登録に失敗しました")),
  });

  function handleSubmit() {
    setError("");
    if (!name.trim()) { setError("名前を入力してください"); return; }
    create.mutate();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onClose}>
      <div className="card-paper p-5 w-full max-w-sm rounded-3xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            {checking || checkFailed ? "🌐 外部人脈への登録" : target ? "🌐 外部人脈を更新" : "🌐 外部人脈に追加"}
          </h2>
          <button onClick={onClose} className="shrink-0"><X size={18} style={{ color: "var(--color-ink-400)" }} /></button>
        </div>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
          会社名を入れておくと、会社概要は後から自動で生成されます。連絡先（メール・電話番号など）は保存されません。
        </p>

        {checking ? (
          <p role="status" className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 mb-3 text-xs" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
            <Loader2 size={13} className="animate-spin shrink-0" />
            すでに人脈に登録している方かどうか、確認しています…
          </p>
        ) : checkFailed ? (
          <div className="rounded-xl px-3 py-2.5 mb-3 space-y-1.5" style={{ background: "var(--color-paper-100)" }}>
            <p className="text-xs leading-relaxed" style={{ color: "var(--color-brand)" }}>
              すでに登録している方かどうかを、確認できませんでした。電波のよいところで、もう一度お試しください。
            </p>
            <button type="button" onClick={() => { own.retry(); void match.refetch(); }}
              className="px-3 py-2 rounded-xl text-xs font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
              もう一度調べる
            </button>
          </div>
        ) : target ? (
          <div className="rounded-xl px-3 py-2.5 mb-3 space-y-1.5" style={{ background: "rgba(90,140,92,0.1)" }}>
            <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>
              📇 登録済みの「{target.name}さん」の情報を更新します
            </p>
            <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
              新しい人としては登録しません。今回の1to1で分かったことがあれば、下の内容を書き換えてください（今の内容が入っています）。
            </p>
            <button type="button" onClick={clearTarget} className="text-xs font-medium underline underline-offset-2" style={{ color: "var(--color-ink-500)" }}>
              この方ではない場合は、こちら
            </button>
          </div>
        ) : (
          <div className="mb-3 space-y-2">
            {undecided.length > 0 && (
              <ContactCandidates candidates={undecided} linkLabel="この方の情報を更新する" newPersonLabel="別の方として新しく登録する"
                onLink={applyTarget} onCancel={() => setOtherPersonIds((ids) => [...ids, ...undecided.map((ct) => ct.id)])} />
            )}
            {registeringAsOther && (
              <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                同じ名前の方とは別の方として、新しく登録します。
                <button type="button" className="ml-1.5 underline"
                  onClick={() => setOtherPersonIds((ids) => ids.filter((id) => !sameName.some((ct) => ct.id === id)))}>
                  選び直す
                </button>
              </p>
            )}
            <ExternalContactSelect
              label="📇 すでに人脈に登録している方ですか？ 選ぶと、その方の情報を更新できます"
              onPick={applyTarget}
            />
          </div>
        )}

        <DeferredSheetField name={name} value={sheet} defaultToday
          onChange={(v) => {
            setSheet(v);
            if (v?.company && !company.trim()) setCompany(v.company);
          }} />

        <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>名前 *</label>
        <input value={name} onChange={(e) => setName(e.target.value)}
          className="w-full px-3 py-2 rounded-xl border text-sm mb-3" style={{ borderColor: "var(--color-paper-300)" }} />

        <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>専門分野</label>
        <input value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="例: 税務相談"
          className="w-full px-3 py-2 rounded-xl border text-sm mb-3" style={{ borderColor: "var(--color-paper-300)" }} />

        <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>会社名/屋号</label>
        <input value={company}
          onChange={(e) => { setCompany(e.target.value); setAiSummary(null); setAiError(""); }}
          placeholder="例: 高橋会計事務所"
          className="w-full px-3 py-2 rounded-xl border text-sm mb-2" style={{ borderColor: "var(--color-paper-300)" }} />

        <button type="button" onClick={handleGenerate} disabled={generateSummary.isPending}
          className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium mb-1 disabled:opacity-50"
          style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-700)" }}>
          {generateSummary.isPending
            ? <Loader2 size={13} className="animate-spin" />
            : <Sparkles size={13} />}
          {generateSummary.isPending ? "AIが調べています…" : "✨ 会社名からAIで専門分野・会社概要を生成"}
        </button>
        {aiError && <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>{aiError}</p>}
        {aiSummary && (
          <div className="rounded-xl px-3 py-2 mb-3 text-xs" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
            <p className="font-medium mb-0.5" style={{ color: "var(--color-ink-700)" }}>🏢 AIが生成した会社概要</p>
            <p>{aiSummary.detail}</p>
          </div>
        )}

        <div className="mb-3">
          <RelationshipPicker value={relationships} onChange={setEditedRelationships} label="関係性"
            note={matchData?.data.relationships?.length ? "1to1の申し込みで入力した関係性が、はじめから入っています。" : undefined} />
        </div>

        <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>備考{target && "（以前の内容が入っています。書き足してください）"}</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例: 紹介で1to1を実施"
          className="w-full px-3 py-2 rounded-xl border text-sm mb-3" style={{ borderColor: "var(--color-paper-300)" }} />

        <ContactSnsFields value={sns} onChange={(patch) => setSns((v) => ({ ...v, ...patch }))} />

        <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>公開範囲</label>
        <select value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}
          className="w-full px-3 py-2 rounded-xl border text-sm mb-3" style={{ borderColor: "var(--color-paper-300)" }}>
          {(["existence", "private", "full"] as Visibility[]).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
        </select>
        <NotFoundPrivateNote />

        {error && <p className="text-xs mb-3" style={{ color: "var(--color-brand)" }}>{error}</p>}
        {undecided.length > 0 && (
          <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>上の「同じ名前の方」で、どちらかを選ぶと登録できます。</p>
        )}

        <div className="flex gap-2">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-2xl text-sm font-medium"
            style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
            キャンセル
          </button>
          <button onClick={handleSubmit} disabled={create.isPending || checking || checkFailed || undecided.length > 0}
            className="flex-1 py-2.5 rounded-2xl text-sm font-medium text-white disabled:opacity-50"
            style={{ background: "var(--color-brand)" }}>
            {checking ? "確認中…" : create.isPending ? (target ? "更新中…" : "登録中…") : target ? "更新する" : "登録する"}
          </button>
        </div>
      </div>
    </div>
  );
}

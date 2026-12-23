// =============================================================
// 外部人脈の詳細画面（自分が登録した人脈だけ）
//   基本情報（編集もできる）と、もらった資料のメモ（略歴シート・GAINSシートなど。自分だけが見られる）を表示する
// =============================================================
import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Loader2, Pencil } from "lucide-react";
import { api } from "@/lib/api";
import { ProfileSheetCard } from "@/components/profile-sheet/profile-sheet-card";
import { EditContactModal, type Contact } from "./_external-contacts-tab";
import { VISIBILITY_LABEL } from "./contact-visibility";
import { ContactReachList, hasSns } from "@/components/contact-sns-fields";
import { fmtDateISO } from "@/lib/date";
import { useTimezone } from "@/hooks/use-timezone";
import { useBackLink } from "@/lib/back-link";
import { OneOnOneHistory } from "@/components/oneonone-history";
import { VisitorCandidateButton } from "@/components/visitor-candidate-button";

type Visibility = "private" | "existence" | "full";

export function ContactDetailScreen() {
  const { id } = useParams<{ id: string }>();
  // 予定のカードなどから開いたときは、そこへ戻る
  const back = useBackLink({ path: "/members?tab=contacts", label: "外部人脈の一覧" });
  const tz = useTimezone();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["collab", "contacts"],
    queryFn: () => api.get<{ data: Contact[] }>("/collab/contacts"),
  });
  const contact = data?.data.find((c) => c.id === id);
  const [editing, setEditing] = useState(false);
  const qc = useQueryClient();
  const [visError, setVisError] = useState("");
  const changeVisibility = useMutation({
    mutationFn: (visibility: Visibility) => api.patch(`/collab/contacts/${id}`, { visibility }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["collab", "contacts"] });
      qc.invalidateQueries({ queryKey: ["collab", "graph"] });
    },
    onError: (e: Error) => setVisError(e.message || "公開範囲を変更できませんでした。もう一度お試しください"),
  });

  return (
    <div className="px-4 py-6 pb-24 max-w-xl lg:max-w-5xl mx-auto">
      <button onClick={back.goBack} className="flex items-center gap-1 text-sm mb-5" style={{ color: "var(--color-ink-500)" }}>
        <ChevronLeft size={16} /> {back.label}に戻る
      </button>

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin" style={{ color: "var(--color-brand)" }} /></div>
      ) : isError || !contact ? (
        <div className="card-paper rounded-3xl p-6 text-center">
          <p className="text-sm mb-3" style={{ color: "var(--color-ink-600)" }}>
            {isError ? "読み込めませんでした。少し待ってから、もう一度開いてください。" : "この人脈は見つかりませんでした。削除されたか、あなたの人脈ではありません。"}
          </p>
          <Link to="/members?tab=contacts" className="text-sm underline" style={{ color: "var(--color-brand)" }}>外部人脈の一覧へ戻る</Link>
        </div>
      ) : (
        <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4 lg:items-start">
          <section className="card-paper rounded-3xl p-5 min-w-0">
            <p className="text-[11px] mb-1" style={{ color: "var(--color-ink-400)" }}>🌐 外部人脈</p>
            <h1 className="text-xl font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{contact.name}</h1>
            <p className="text-xs mt-1" style={{ color: "var(--color-ink-500)" }}>
              {[contact.specialty, contact.company, contact.prefecture ? `📍${contact.prefecture}` : null, ...contact.relationships].filter(Boolean).join(" ・ ") || "（詳細未入力）"}
            </p>
            <ContactReachList contact={contact} />
            <div className="mt-3">
              <label className="block text-[11px] mb-1" style={{ color: "var(--color-ink-500)" }}>公開範囲</label>
              <div className="flex items-center gap-2">
                <select value={contact.visibility} disabled={changeVisibility.isPending}
                  onChange={(e) => { setVisError(""); changeVisibility.mutate(e.target.value as Visibility); }}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl border text-xs disabled:opacity-60"
                  style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-700)" }}>
                  {(["existence", "private", "full"] as Visibility[]).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
                </select>
                {changeVisibility.isPending && <Loader2 size={14} className="animate-spin shrink-0" style={{ color: "var(--color-brand)" }} />}
              </div>
              {visError && <p className="text-xs mt-1" style={{ color: "var(--color-brand)" }}>{visError}</p>}
            </div>
            {contact.businessSummaryDetail || contact.businessSummary ? (
              <p className="text-sm mt-3 whitespace-pre-wrap" style={{ color: "var(--color-ink-700)" }}>{contact.businessSummaryDetail || contact.businessSummary}</p>
            ) : null}
            {contact.note && <p className="text-xs mt-2 whitespace-pre-wrap" style={{ color: "var(--color-ink-500)" }}>備考: {contact.note}</p>}
            <p className="text-[11px] mt-3" style={{ color: "var(--color-ink-400)" }}>
              {contact.createdAt > 0 && <>📅 登録日 {fmtDateISO(contact.createdAt, tz)}</>}
              {contact.createdAt > 0 && !contact.email && !hasSns(contact) && " ・ "}
              {!contact.email && !hasSns(contact) && "連絡先情報なし"}
            </p>
            <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-xl text-xs font-medium"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>
              <Pencil size={12} /> 名前・会社などの基本情報を編集する
            </button>
          </section>

          <section className="card-paper rounded-3xl p-5 min-w-0">
            <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink-800)" }}>🎟️ ビジター招待候補</h2>
            <p className="text-xs mb-2.5" style={{ color: "var(--color-ink-500)" }}>
              定例会にビジターとして招待したい人は、招待予定の日・登録予定日・ステータスを記録できます（あなただけに見えます）。
            </p>
            <VisitorCandidateButton contactId={contact.id} contactName={contact.name} showDates />
          </section>

          <OneOnOneHistory contactId={contact.id} fromLabel="外部人脈" className="lg:col-span-2 min-w-0" />

          {/* 資料の要約は長くなるので、PCでは横幅いっぱいに置いて、中の項目を2列に並べる */}
          <div className="lg:col-span-2 min-w-0">
            <ProfileSheetCard type="contact" subjectId={contact.id} subjectName={contact.name} />
          </div>
          {editing && <EditContactModal contact={contact} onClose={() => setEditing(false)} />}
        </div>
      )}
    </div>
  );
}

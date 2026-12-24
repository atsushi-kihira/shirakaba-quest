// =============================================================
// 外部の方との1to1の予定と、外部人脈をつなぐ部品
// ・GuestContactName    … 人脈と結びついている方は、名前から人脈の詳細を開ける
// ・GuestContactMatch   … 招待中・実施前のカードで、同姓同名の方が人脈にいれば「外部人脈と結びつける」を出す
// ・SameNameContactHint … 申し込みの入力中に、同姓同名の方が人脈にいれば知らせて、結びつけられるようにする
// =============================================================
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { BackFrom } from "@/lib/back-link";
import type { PickableContact } from "@/components/external-contact-select";
import { useSameNameContacts } from "@/hooks/use-same-name-contacts";

export type ContactVia = "registered" | "chosen" | "email" | null;

/** 人脈の詳細画面の「〇〇に戻る」で、いまの画面に戻れるようにする */
function useFromHere(): BackFrom {
  const location = useLocation();
  const p = location.pathname;
  const label = p === "/home" ? "ホーム"
    : p === "/meetings/one-on-one" ? "1to1の申し込み"
    : p.startsWith("/meetings") ? "ミーティング"
    : p === "/scheduler/bookings" ? "1to1の予定"
    : p.startsWith("/scheduler/bookings/") ? "予約詳細"
    : "前の画面";
  return { path: `${p}${location.search}`, label, state: location.state };
}

/** 相手の名前。人脈と結びついていれば、押すと人脈の詳細を開く */
export function GuestContactName({ name, contactId }: { name: string; contactId?: string | null }) {
  const from = useFromHere();
  if (!contactId) return <>{name}</>;
  return (
    <Link to={`/members/contacts/${contactId}`} state={{ from }} className="underline underline-offset-2"
      style={{ color: "var(--color-brand)" }} title="外部人脈の情報を見る">
      {name}
    </Link>
  );
}

/** 同姓同名の方の情報を見せて、本人かどうかを確かめてから結びつける */
export function ContactCandidates({ candidates, onLink, onCancel, busy, showDetailLink, linkLabel = "この方と結びつける", newPersonLabel }: {
  candidates: PickableContact[];
  onLink: (ct: PickableContact) => void;
  onCancel: () => void;
  busy?: boolean;
  showDetailLink?: boolean;
  linkLabel?: string;
  /** 指定すると、下の「やめる」の代わりに、別の方として進むボタンを出す（どちらかを選んでもらう場面用） */
  newPersonLabel?: string;
}) {
  const from = useFromHere();
  return (
    <div className="rounded-xl p-2.5 space-y-2 border" style={{ background: "var(--color-paper-100)", borderColor: "var(--color-paper-300)" }}>
      <p className="text-xs" style={{ color: "var(--color-ink-600)" }}>同じ名前の方が、あなたの外部人脈にいます。ご本人か確かめてください。</p>
      {candidates.map((ct) => (
        <div key={ct.id} className="rounded-xl p-2.5 space-y-0.5" style={{ background: "var(--color-paper-50)" }}>
          <p className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>{ct.name}</p>
          <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            {[ct.company, ct.specialty].filter(Boolean).join(" ・ ") || "会社名・専門分野は未入力"}
          </p>
          {ct.relationships && ct.relationships.length > 0 && (
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>関係性：{ct.relationships.join("・")}</p>
          )}
          {ct.email && <p className="text-xs break-all" style={{ color: "var(--color-ink-500)" }}>✉️ {ct.email}</p>}
          {ct.note && ct.source !== "guest" && (
            <p className="text-xs line-clamp-3 whitespace-pre-wrap" style={{ color: "var(--color-ink-500)" }}>備考：{ct.note}</p>
          )}
          <div className="flex items-center gap-3 pt-1.5">
            <button type="button" onClick={() => onLink(ct)} disabled={busy}
              className="flex-1 py-2 rounded-xl text-xs font-medium text-white flex items-center justify-center gap-1 disabled:opacity-50"
              style={{ background: "var(--color-brand)" }}>
              {busy && <Loader2 size={12} className="animate-spin" />}
              {linkLabel}
            </button>
            {showDetailLink && (
              <Link to={`/members/contacts/${ct.id}`} state={{ from }} className="text-xs underline shrink-0" style={{ color: "var(--color-ink-500)" }}>
                詳しく見る
              </Link>
            )}
          </div>
        </div>
      ))}
      {newPersonLabel ? (
        <button type="button" onClick={onCancel} disabled={busy} className="w-full py-2 rounded-xl text-xs font-medium border disabled:opacity-50"
          style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-700)" }}>
          {newPersonLabel}
        </button>
      ) : (
        <button type="button" onClick={onCancel} className="w-full py-1.5 text-xs" style={{ color: "var(--color-ink-500)" }}>やめる（別の方です）</button>
      )}
    </div>
  );
}

/** 名前の横に置く小さなボタン */
function OpenButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="shrink-0 inline-flex items-center gap-0.5 align-middle text-[11px] font-medium px-2 py-0.5 rounded-full border"
      style={{ background: "var(--color-paper-50)", borderColor: "var(--color-accent)", color: "var(--color-ink-700)" }}
      title="同じ名前の方が外部人脈にいます。押すと確かめて結びつけられます">
      <Link2 size={11} />
      外部人脈？
    </button>
  );
}

/**
 * 招待中・実施前のカード用。children には、名前の横に置くボタン（なければ null）を渡すので、名前の行に並べる。
 * 確かめる欄や「外す」は、children の下に出る。endpoint は、招待か予約の結びつけを保存するAPI
 */
export function GuestContactMatch({ name, contactId, contactVia, endpoint, children }: {
  name: string;
  contactId?: string | null;
  contactVia?: ContactVia;
  endpoint: string;
  children: (button: ReactNode) => ReactNode;
}) {
  const qc = useQueryClient();
  const candidates = useSameNameContacts(name);
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: (id: string | null) => api.patch(endpoint, { contactId: id }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["oneonone", "guest-invites"] }),
        qc.invalidateQueries({ queryKey: ["scheduler", "bookings"] }),
      ]);
      setOpen(false);
    },
  });
  const canMatch = !contactId && candidates.length > 0;

  return (
    <>
      {children(canMatch && !open ? <OpenButton onClick={() => { save.reset(); setOpen(true); }} /> : null)}
      {canMatch && open && (
        <div className="mt-1.5">
          <ContactCandidates candidates={candidates} busy={save.isPending} showDetailLink
            onLink={(ct) => save.mutate(ct.id)} onCancel={() => setOpen(false)} />
        </div>
      )}
      {/* 自分で選んだ結びつきは、外せるようにする（メールアドレスが同じ方は、本人なので出さない） */}
      {contactId && contactVia === "chosen" && (
        <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>
          📇 外部人脈と結びつけています（名前を押すと見られます）
          <button type="button" disabled={save.isPending} className="ml-1.5 underline disabled:opacity-50"
            onClick={() => { if (confirm("外部人脈との結びつきを外しますか？（人脈の情報は消えません）")) save.mutate(null); }}>
            外す
          </button>
        </p>
      )}
      {save.isError && (
        <p className="text-xs mt-1" style={{ color: "var(--color-brand)" }}>
          {save.error instanceof ApiError ? save.error.message : "保存できませんでした。もう一度お試しください。"}
        </p>
      )}
    </>
  );
}

/** 申し込みの入力欄用。children には、名前の欄の見出しの横に置くボタンを渡す。結びつけると、登録済みの人脈から選んだのと同じ扱いになる */
export function SameNameContactHint({ name, onPick, children }: {
  name: string;
  onPick: (ct: PickableContact) => void;
  children: (button: ReactNode) => ReactNode;
}) {
  const candidates = useSameNameContacts(name);
  const [open, setOpen] = useState(false);
  const canMatch = candidates.length > 0;
  return (
    <>
      {children(canMatch && !open ? <OpenButton onClick={() => setOpen(true)} /> : null)}
      {canMatch && open && (
        // 入力の途中で画面を移らないように、「詳しく見る」は出さない
        <ContactCandidates candidates={candidates} onLink={(ct) => { setOpen(false); onPick(ct); }} onCancel={() => setOpen(false)} />
      )}
    </>
  );
}

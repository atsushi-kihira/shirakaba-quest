// =============================================================
// 外部の方との1to1の予定と、外部人脈をつなぐ部品
// ・GuestContactName    … 人脈と結びついている方は、名前から人脈の詳細を開ける
// ・GuestContactMatch   … 招待中・実施前のカードで、同姓同名の方が人脈にいれば「外部人脈と結びつける」を出す
// ・SameNameContactHint … 申し込みの入力中に、同姓同名の方が人脈にいれば知らせて、結びつけられるようにする
// =============================================================
import { useState } from "react";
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
function ContactCandidates({ candidates, onLink, onCancel, busy, showDetailLink }: {
  candidates: PickableContact[];
  onLink: (ct: PickableContact) => void;
  onCancel: () => void;
  busy?: boolean;
  showDetailLink?: boolean;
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
              この方と結びつける
            </button>
            {showDetailLink && (
              <Link to={`/members/contacts/${ct.id}`} state={{ from }} className="text-xs underline shrink-0" style={{ color: "var(--color-ink-500)" }}>
                詳しく見る
              </Link>
            )}
          </div>
        </div>
      ))}
      <button type="button" onClick={onCancel} className="w-full py-1.5 text-xs" style={{ color: "var(--color-ink-500)" }}>やめる（別の方です）</button>
    </div>
  );
}

function OpenButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-full border"
      style={{ background: "var(--color-paper-50)", borderColor: "var(--color-accent)", color: "var(--color-ink-700)" }}>
      <Link2 size={12} />
      外部人脈と結びつける
    </button>
  );
}

/** 招待中・実施前のカード用。endpoint は、招待か予約の結びつけを保存するAPI */
export function GuestContactMatch({ name, contactId, contactVia, endpoint }: {
  name: string;
  contactId?: string | null;
  contactVia?: ContactVia;
  endpoint: string;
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
  const error = save.isError && (
    <p className="text-xs mt-1" style={{ color: "var(--color-brand)" }}>
      {save.error instanceof ApiError ? save.error.message : "保存できませんでした。もう一度お試しください。"}
    </p>
  );

  if (contactId) {
    // 自分で選んだ結びつきは、外せるようにする（メールアドレスが同じ方は、本人なので出さない）
    if (contactVia !== "chosen") return null;
    return (
      <div className="mt-1">
        <p className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>
          📇 外部人脈と結びつけています（名前を押すと見られます）
          <button type="button" disabled={save.isPending} className="ml-1.5 underline disabled:opacity-50"
            onClick={() => { if (confirm("外部人脈との結びつきを外しますか？（人脈の情報は消えません）")) save.mutate(null); }}>
            外す
          </button>
        </p>
        {error}
      </div>
    );
  }

  if (candidates.length === 0) return null;
  return (
    <div className="mt-1.5">
      {open
        ? <ContactCandidates candidates={candidates} busy={save.isPending} showDetailLink
            onLink={(ct) => save.mutate(ct.id)} onCancel={() => setOpen(false)} />
        : <OpenButton onClick={() => { save.reset(); setOpen(true); }} />}
      {error}
    </div>
  );
}

/** 申し込みの入力欄用。結びつけると、登録済みの人脈から選んだのと同じ扱いになる */
export function SameNameContactHint({ name, onPick }: { name: string; onPick: (ct: PickableContact) => void }) {
  const candidates = useSameNameContacts(name);
  const [open, setOpen] = useState(false);
  if (candidates.length === 0) return null;
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>同じ名前の方が、外部人脈にいます。</span>
        <OpenButton onClick={() => setOpen(true)} />
      </div>
    );
  }
  // 入力の途中で画面を移らないように、「詳しく見る」は出さない
  return <ContactCandidates candidates={candidates} onLink={(ct) => { setOpen(false); onPick(ct); }} onCancel={() => setOpen(false)} />;
}

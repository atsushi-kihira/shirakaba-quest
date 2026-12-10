// =============================================================
// ホームのカレンダー：自分のGoogleカレンダーの予定の「詳細」
//   タイトル・日時・場所・メモ・会議URL（ある場合は、ここから会議を開ける）を表示する。
//   ここから「編集する」（日時も変えられる）・「削除する」ができる。変更はそのままGoogleカレンダーに反映される。
// =============================================================
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CalendarClock, ExternalLink, Loader2, MapPin, Pencil, Trash2, Video, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { fmtDateFull, fmtDateTime, fmtTime } from "@/lib/date";
import type { GoogleEvent } from "./_home-calendar-shared";

type Props = {
  event: GoogleEvent;
  tz: string;
  onClose: () => void;
  onEdit: () => void;
  /** 削除できたとき */
  onDeleted: () => void;
};

/** 文章の中のURLをリンクにする（別のタブで開く） */
function TextWithLinks({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>]+)/g);
  return (
    <p className="text-sm" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--color-ink-700)" }}>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part)
          ? <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: "var(--color-brand)" }}>{part}</a>
          : <span key={i}>{part}</span>
      )}
    </p>
  );
}

/** 予定の日時の文字（終日・複数日・時間指定で書き分ける） */
function whenText(g: GoogleEvent, tz: string): string {
  if (g.allDay && g.startDate && g.endDate) {
    // 終了日は「含まない」ので、1日前を最終日として見せる
    const last = new Date(Date.parse(`${g.endDate}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
    const first = fmtDateFull(Math.floor(Date.parse(`${g.startDate}T12:00:00Z`) / 1000), "UTC");
    return last > g.startDate
      ? `${first} 〜 ${fmtDateFull(Math.floor(Date.parse(`${last}T12:00:00Z`) / 1000), "UTC")}（終日）`
      : `${first}（終日）`;
  }
  const sameDay = fmtDateFull(g.startsAt, tz) === fmtDateFull(g.endsAt, tz);
  return sameDay
    ? `${fmtDateFull(g.startsAt, tz)} ${fmtTime(g.startsAt, tz)}〜${fmtTime(g.endsAt, tz)}`
    : `${fmtDateTime(g.startsAt, tz)} 〜 ${fmtDateTime(g.endsAt, tz)}`;
}

export function GoogleEventDetailModal({ event: g, tz, onClose, onEdit, onDeleted }: Props) {
  const [error, setError] = useState("");
  const remove = useMutation({
    mutationFn: () =>
      api.delete(`/scheduler/me/calendar-events/${g.id}?calendarId=${encodeURIComponent(g.my.calendarId)}${g.my.accountId ? `&accountId=${encodeURIComponent(g.my.accountId)}` : ""}`),
    onSuccess: onDeleted,
    onError: (e) => setError(e instanceof ApiError ? e.message : "削除できませんでした。もう一度お試しください。"),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="予定の詳細" className="card-paper p-5 w-full max-w-md rounded-3xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 mb-1">
          <h2 className="text-base font-semibold flex items-start gap-1.5 min-w-0" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            <CalendarClock size={18} className="shrink-0 mt-0.5" />
            <span className="break-words min-w-0">{g.title}</span>
          </h2>
          <button onClick={onClose} aria-label="閉じる" className="p-1 rounded-lg shrink-0" style={{ color: "var(--color-ink-400)" }}><X size={18} /></button>
        </div>
        <p className="text-[11px] mb-3" style={{ color: "var(--color-ink-500)" }}>
          自分のGoogleカレンダーの予定{g.my.accountEmail ? `（${g.my.accountEmail}）` : ""}
        </p>

        <div className="space-y-3">
          <p className="text-sm font-medium tabular-nums" style={{ color: "var(--color-ink-800)" }}>🕒 {whenText(g, tz)}</p>

          {g.meetUrl && (
            <a href={g.meetUrl} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 rounded-2xl text-sm font-medium text-white" style={{ background: "var(--color-brand)" }}>
              <Video size={16} /> 会議に参加する
            </a>
          )}
          {g.meetUrl && <p className="text-[11px] break-all -mt-1" style={{ color: "var(--color-ink-400)" }}>{g.meetUrl}</p>}

          {g.location && (
            <div className="flex items-start gap-1.5 text-sm" style={{ color: "var(--color-ink-700)" }}>
              <MapPin size={15} className="shrink-0 mt-0.5" style={{ color: "var(--color-ink-500)" }} />
              <TextWithLinks text={g.location} />
            </div>
          )}
          {g.description && (
            <div className="rounded-xl px-3 py-2" style={{ background: "var(--color-paper-50)", border: "1px solid var(--color-paper-300)" }}>
              <p className="text-[11px] font-semibold mb-0.5" style={{ color: "var(--color-ink-500)" }}>メモ</p>
              <TextWithLinks text={g.description} />
            </div>
          )}
          {g.htmlLink && (
            <a href={g.htmlLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs underline" style={{ color: "var(--color-ink-500)" }}>
              <ExternalLink size={12} /> Googleカレンダーで開く
            </a>
          )}

          {error && <p role="alert" className="text-sm text-center px-3 py-2 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>{error}</p>}

          <div className="flex gap-2 pt-1">
            <button
              onClick={() => { setError(""); if (confirm("この予定を、Googleカレンダーから削除しますか？")) remove.mutate(); }}
              disabled={remove.isPending}
              aria-label="削除する"
              className="px-4 py-3 rounded-2xl text-sm disabled:opacity-50 flex items-center gap-1.5"
              style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
              {remove.isPending ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} 削除
            </button>
            <button onClick={onEdit} disabled={remove.isPending}
              className="flex-1 py-3 rounded-2xl text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-800)" }}>
              <Pencil size={15} /> 編集する（日時も変えられます）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================
// 「リファーラル予定」として保存する（外部人脈 → メンバーの組み合わせ）
//   ・いつまでに紹介するか（期限の日付）を決めて保存する
//   ・「Googleタスクにも保存する」にチェックすると、自分のGoogleタスクにも入る
//   保存したものは、ホーム画面の「リファーラル予定」に並び、紹介が済んだらチェックして終了できる。
// リファーラルの「略歴・GAINS・1to1資料の要約からさがす」と、外部人脈の「メンバーの誰に紹介できそうか」の両方で使う。
// =============================================================
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { BookmarkCheck, Bookmark, Loader2, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { fmtDateFull, tsToDateInput } from "@/lib/date";
import { addDays, dayStartSec } from "@/lib/calendar-grid";
import { useTimezone } from "@/hooks/use-timezone";
import { useDeleteReferralPlan, useReferralPlans, useSaveReferralPlan } from "@/hooks/use-referral-plans";
import type { ReferralPlan } from "@shared/types";

type Pair = { contactId: string; contactName: string; memberId: string; memberName: string; /** 紹介できそうな理由（検索結果から保存するときに渡す） */ reason?: string };

/** 期限の日付（"2026-12-20"）から、その日の終わり（23:59:59）のunix秒にする（その人のタイムゾーン）。期限の日の夜までは「期限内」として扱う */
function toTs(date: string, tz: string): number {
  return dayStartSec(addDays(date, 1), tz) - 1;
}

/** その組み合わせの横に置く「保存」ボタン。保存済みなら期限を出し、押すと変更できる */
export function ReferralPlanButton(pair: Pair) {
  const tz = useTimezone();
  const [open, setOpen] = useState(false);
  const { data: plans } = useReferralPlans();
  const plan = plans?.find((p) => p.contactId === pair.contactId && p.memberId === pair.memberId) ?? null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        title={plan ? "紹介する期限を変える・保存をやめる" : "リファーラル予定として保存する"}
        className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full"
        style={plan
          ? { background: "rgba(90,140,92,0.16)", color: "var(--color-success-dk, var(--color-ink-700))", border: "1px solid rgba(90,140,92,0.4)" }
          : { background: "white", color: "var(--color-ink-700)", border: "1px solid var(--color-paper-300)" }}>
        {plan ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}
        {plan ? `保存済み（${fmtDateFull(plan.dueAt, tz).replace(/^\d+\//, "")}まで）` : "保存"}
      </button>
      {open && <ReferralPlanSaveModal {...pair} plan={plan} onClose={() => setOpen(false)} />}
    </>
  );
}

type ModalProps = Pair & { plan: ReferralPlan | null; onClose: () => void };

function ReferralPlanSaveModal({ contactId, contactName, memberId, memberName, reason, plan, onClose }: ModalProps) {
  const tz = useTimezone();
  const save = useSaveReferralPlan();
  const remove = useDeleteReferralPlan();
  // 初めて保存するときの期限は、1週間後（あとで自由に変えられる）
  const [date, setDate] = useState(() => tsToDateInput(plan?.dueAt ?? Math.floor(Date.now() / 1000) + 7 * 86400, tz));
  const [toGoogle, setToGoogle] = useState(plan?.googleTask ?? false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  const startAuth = useMutation({
    mutationFn: () => api.get<{ data: { authUrl: string } }>(`/scheduler/oauth/google/start?tasks=1&return=${encodeURIComponent(window.location.pathname)}`),
    onSuccess: (r) => { window.location.href = r.data.authUrl; },
    onError: (e) => setError({ code: "", message: e instanceof ApiError ? e.message : "うまく開けませんでした。もう一度お試しください" }),
  });

  function submit() {
    setError(null);
    if (!date) { setError({ code: "", message: "期限の日付を入力してください" }); return; }
    const dueAt = toTs(date, tz);
    save.mutate(
      { contactId, memberId, dueAt, dueDate: date, dueLabel: fmtDateFull(dueAt, tz), saveToGoogleTask: toGoogle, reason },
      {
        onSuccess: onClose,
        onError: (e) => setError(e instanceof ApiError ? { code: e.code ?? "", message: e.message } : { code: "", message: "保存できませんでした。もう一度お試しください" }),
      },
    );
  }

  const busy = save.isPending || remove.isPending;
  const needAuth = error?.code === "tasks_not_authorized";
  const notConnected = error?.code === "tasks_not_connected";

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="リファーラル予定として保存" className="card-paper p-5 w-full max-w-sm rounded-3xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 mb-1">
          <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>📌 リファーラル予定として保存</h2>
          <button onClick={onClose} aria-label="閉じる" className="p-1 rounded-lg" style={{ color: "var(--color-ink-400)" }}><X size={18} /></button>
        </div>
        <p className="text-sm mb-3 break-words" style={{ color: "var(--color-ink-700)" }}>
          <b>{contactName}</b>さん → <b>{memberName}</b>さん
        </p>

        <label className="block text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>いつまでに紹介しますか？（期限の日付）</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
          className="w-full px-3 py-2.5 rounded-xl text-sm outline-none border mb-3" style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />

        <label className="flex items-start gap-2 text-sm cursor-pointer mb-1" style={{ color: "var(--color-ink-800)" }}>
          <input type="checkbox" checked={toGoogle} onChange={(e) => setToGoogle(e.target.checked)} className="mt-1" />
          <span>Googleタスクにも保存する</span>
        </label>
        <p className="text-[11px] ml-6 mb-3" style={{ color: "var(--color-ink-500)" }}>
          自分のGoogleタスクに、この期限の日付で入ります。紹介を終えてチェックすると、Googleタスクも完了になります。
        </p>

        {error && (
          <div role="alert" className="text-sm px-3 py-2 rounded-xl mb-3" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
            <p>{error.message}</p>
            {needAuth && (
              <button type="button" onClick={() => startAuth.mutate()} disabled={startAuth.isPending}
                className="mt-2 w-full py-2 rounded-xl text-xs font-medium text-white disabled:opacity-60" style={{ background: "var(--color-brand)" }}>
                {startAuth.isPending ? "開いています…" : "Googleタスクの許可をする"}
              </button>
            )}
            {notConnected && (
              <a href="/scheduler/integrations" className="mt-2 block text-center w-full py-2 rounded-xl text-xs font-medium text-white" style={{ background: "var(--color-brand)" }}>
                Googleとの連携の画面を開く
              </a>
            )}
          </div>
        )}

        <div className="flex gap-2">
          {plan && (
            <button type="button" disabled={busy}
              onClick={() => { if (confirm("この「リファーラル予定」の保存をやめますか？（Googleタスクに保存していた場合は、そちらも消します）")) remove.mutate(plan.id, { onSuccess: onClose }); }}
              className="px-4 py-3 rounded-2xl text-sm disabled:opacity-50" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
              {remove.isPending ? <Loader2 size={16} className="animate-spin" /> : "保存をやめる"}
            </button>
          )}
          <button type="button" onClick={submit} disabled={busy}
            className="flex-1 py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
            {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <BookmarkCheck size={16} />}
            {plan ? "期限を更新する" : "保存する"}
          </button>
        </div>
      </div>
    </div>
  );
}

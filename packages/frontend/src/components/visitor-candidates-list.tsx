// =============================================================
// 「ビジター招待候補」の一覧（「ビジター招待候補」ページと、なかま画面のタブの両方で使う）
//   ふだんは、追いかけている人（未着手〜登録済）だけを、招待予定の日が近い順に並べる。
//   参加・保留・取りやめにした人は、「終了した人」にまとめ、ふだんは隠す（ボタンで開ける）。
//   「＋人脈から追加」で、外部人脈の中から候補にする人を選べる。
// =============================================================
import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Plus, Search } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useTimezone } from "@/hooks/use-timezone";
import { tsToDateInput } from "@/lib/date";
import { compareActiveCandidates, compareEndedCandidates, useVisitorCandidates } from "@/hooks/use-visitor-candidates";
import { useVisitorCandidateActions } from "@/hooks/use-visitor-candidate-actions";
import { VisitorCandidateCard } from "@/components/visitor-candidate-card";
import { VisitorCandidateModal, type VisitorModalTarget } from "@/components/visitor-candidate-modal";
import type { VisitorCandidate } from "@shared/visitor-candidates";

type ContactLite = { id: string; name: string; company: string | null; specialty: string | null };

export function VisitorCandidatesList() {
  const tz = useTimezone();
  // 「今日」の判定に使う時刻（開いたときの時刻）
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const today = tsToDateInput(nowSec, tz);
  const { data, isLoading, isError, refetch } = useVisitorCandidates();
  const { changeStatus, pending, notice } = useVisitorCandidateActions();
  const [showEnded, setShowEnded] = useState(false);
  const [modal, setModal] = useState<VisitorModalTarget | null>(null);
  const [picking, setPicking] = useState(false);

  const { active, ended } = useMemo(() => {
    const all = data ?? [];
    return {
      active: all.filter((v) => !v.ended).sort(compareActiveCandidates),
      ended: all.filter((v) => v.ended).sort(compareEndedCandidates),
    };
  }, [data]);

  const edit = (v: VisitorCandidate) => setModal({ contactId: v.contactId, contactName: v.contactName, existing: v });

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>
          定例会にビジターとして招待したい人を、招待予定の日が近い順に並べています。
        </p>
        <button type="button" onClick={() => setPicking(true)}
          className="inline-flex items-center gap-1 text-sm font-medium px-3 py-1.5 rounded-full text-white shrink-0" style={{ background: "var(--color-brand)" }}>
          <Plus size={14} /> 人脈から追加
        </button>
      </div>

      {notice}

      {isLoading ? (
        <p className="text-sm flex items-center gap-2" style={{ color: "var(--color-ink-500)" }}><Loader2 size={15} className="animate-spin" /> 読み込み中です…</p>
      ) : isError ? (
        <div role="alert" className="text-sm px-3 py-3 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", color: "var(--color-brand)" }}>
          読み込めませんでした。<button type="button" className="underline ml-1" onClick={() => refetch()}>もう一度読み込む</button>
        </div>
      ) : (
        <>
          {active.length === 0 ? (
            <div className="card-paper rounded-2xl px-4 py-8 text-center text-sm" style={{ color: "var(--color-ink-600)" }}>
              <p>{ended.length > 0 ? "追いかけているビジター招待候補は、いません 🎉" : "ビジター招待候補は、まだ登録されていません。"}</p>
              <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>
                「人脈から追加」か、外部人脈の画面の「🎟️ ビジター招待候補」から、候補にする人を選べます。
              </p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
              {active.map((v) => <VisitorCandidateCard key={v.id} candidate={v} today={today} pending={pending} onStatusChange={changeStatus} onEdit={edit} />)}
            </ul>
          )}

          {ended.length > 0 && (
            <div className="mt-5">
              <button type="button" onClick={() => setShowEnded((v) => !v)} aria-expanded={showEnded}
                className="inline-flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                {showEnded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                終了した人（参加・保留・取りやめ）{ended.length}人を{showEnded ? "隠す" : "表示する"}
              </button>
              {showEnded && (
                <>
                  <p className="text-xs mt-2 mb-2" style={{ color: "var(--color-ink-500)" }}>
                    ステータスを戻すか、鉛筆から日程を決め直すと、また追いかける人の一覧に戻ります。
                  </p>
                  <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
                    {ended.map((v) => <VisitorCandidateCard key={v.id} candidate={v} today={today} pending={pending} onStatusChange={changeStatus} onEdit={edit} />)}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}

      {picking && (
        <ContactPicker
          excludeIds={new Set((data ?? []).map((v) => v.contactId))}
          onClose={() => setPicking(false)}
          onPick={(c) => { setPicking(false); setModal({ contactId: c.id, contactName: c.name }); }}
        />
      )}
      {modal && <VisitorCandidateModal target={modal} onClose={() => setModal(null)} />}
    </div>
  );
}

/** 外部人脈の中から、候補にする人を名前・会社で探して選ぶ（すでに候補の人は出さない） */
function ContactPicker({ excludeIds, onPick, onClose }: { excludeIds: Set<string>; onPick: (c: ContactLite) => void; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["collab", "contacts"],
    queryFn: () => api.get<{ data: ContactLite[] }>("/collab/contacts"),
  });
  const [q, setQ] = useState("");
  const candidates = useMemo(() => {
    const word = q.trim().toLowerCase();
    return (data?.data ?? [])
      .filter((c) => !excludeIds.has(c.id))
      .filter((c) => !word || [c.name, c.company ?? "", c.specialty ?? ""].some((t) => t.toLowerCase().includes(word)))
      .slice(0, 30);
  }, [data, q, excludeIds]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" style={{ background: "rgba(0,0,0,0.4)" }} role="dialog" aria-modal="true" aria-label="候補にする人を選ぶ">
      <div className="card-paper rounded-t-3xl sm:rounded-3xl w-full sm:max-w-md max-h-[85vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>🌐 外部人脈から選ぶ</h2>
          <button type="button" onClick={onClose} className="text-sm underline" style={{ color: "var(--color-ink-500)" }}>閉じる</button>
        </div>
        <div className="relative mb-3">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-ink-400)" }} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前・会社名で探す" autoFocus
            className="w-full pl-8 pr-3 py-2.5 rounded-xl text-sm outline-none border" style={{ background: "var(--color-paper-50)", borderColor: "var(--color-paper-300)", color: "var(--color-ink-900)" }} />
        </div>
        {isLoading ? (
          <p className="text-sm flex items-center gap-2" style={{ color: "var(--color-ink-500)" }}><Loader2 size={15} className="animate-spin" /> 読み込み中です…</p>
        ) : candidates.length === 0 ? (
          <p className="text-sm text-center py-6" style={{ color: "var(--color-ink-500)" }}>
            {(data?.data.length ?? 0) === 0 ? "外部人脈が、まだ登録されていません。先に「外部人脈」に登録してください。" : "候補にできる人は、見つかりませんでした。"}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {candidates.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onPick(c)} className="w-full text-left px-3 py-2.5 rounded-xl border transition hover:bg-[rgba(181,56,75,0.06)]"
                  style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)" }}>
                  <span className="block text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>{c.name}</span>
                  {(c.company || c.specialty) && <span className="block text-xs" style={{ color: "var(--color-ink-500)" }}>{[c.company, c.specialty].filter(Boolean).join(" ・ ")}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

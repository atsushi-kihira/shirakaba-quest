// =============================================================
// 貢献のためのリファーラル ─「略歴・GAINS・1to1資料の要約からさがす」
// 自分の外部人脈すべての資料メモで「メンバーの誰に紹介できそうか」に挙がっているメンバーだけを並べ、
// メンバーを選ぶ（複数可）と、そのメンバーに紹介できそうな外部人脈の略歴と、紹介できそうな理由を表示する。
// AIの検索は走らない（資料メモに保存済みの内容を集めて見せるだけ）。登録した本人の分だけが表示される。
// =============================================================
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Star } from "lucide-react";
import { api } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import { ReferralPlanButton } from "@/components/referral-plan-save";
import type { SheetReferralCandidate, SheetReferralMember } from "@shared/types";

const REFERRAL_MEMBERS_KEY = ["profile-sheet", "referral-members"] as const;

/** 略歴・資料メモの項目（空のものは表示しない） */
const SHEET_ROWS: { key: keyof NonNullable<SheetReferralCandidate["sheet"]>; label: string }[] = [
  { key: "expertise", label: "専門・強み" },
  { key: "wantedReferrals", label: "紹介してほしい相手" },
  { key: "personality", label: "人柄・話題メモ" },
  { key: "impression", label: "1to1をした印象" },
  { key: "supplement", label: "補足情報" },
];

export function SheetReferralPanel() {
  const { termSheetMemo } = useSettings();
  const [selected, setSelected] = useState<string[]>([]);
  const [starredOnly, setStarredOnly] = useState(false);

  const membersQ = useQuery({
    queryKey: REFERRAL_MEMBERS_KEY,
    queryFn: async () => (await api.get<{ data: SheetReferralMember[] }>("/profile-sheets/referral-members")).data,
  });
  const members = useMemo(() => membersQ.data ?? [], [membersQ.data]);
  // 一覧から消えたメンバー（削除・在籍変更など）が選択に残らないようにする
  const validSelected = useMemo(() => selected.filter((id) => members.some((m) => m.id === id)), [selected, members]);
  const idsKey = [...validSelected].sort().join(",");

  const candQ = useQuery({
    queryKey: ["profile-sheet", "referral-candidates", idsKey],
    enabled: validSelected.length > 0,
    queryFn: async () => (await api.get<{ data: SheetReferralCandidate[] }>(`/profile-sheets/referral-candidates?memberIds=${encodeURIComponent(idsKey)}`)).data,
  });

  function toggle(id: string) {
    setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  }

  const byMember = useMemo(() => {
    const map = new Map<string, SheetReferralCandidate[]>();
    for (const c of candQ.data ?? []) {
      if (starredOnly && !c.starred) continue;
      const list = map.get(c.memberId) ?? [];
      list.push(c);
      map.set(c.memberId, list);
    }
    return map;
  }, [candQ.data, starredOnly]);

  if (membersQ.isLoading) {
    return <div className="flex justify-center py-10"><Loader2 size={22} className="animate-spin" style={{ color: "var(--color-brand)" }} /></div>;
  }
  if (membersQ.isError) {
    return (
      <div className="card-paper rounded-2xl p-6 text-center">
        <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。少し待ってから、もう一度開いてください。</p>
      </div>
    );
  }
  if (members.length === 0) {
    return (
      <div className="card-paper rounded-2xl p-6 text-center space-y-2">
        <p className="text-sm font-medium" style={{ color: "var(--color-ink-700)" }}>まだ、紹介できそうなメンバーが挙がっている外部人脈がありません。</p>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
          外部人脈の詳細画面の「{termSheetMemo}」で、「メンバーの誰に紹介できそうか」を「AIでさがす」（または自分で追加）すると、ここに集まります。
        </p>
      </div>
    );
  }

  const selectedMembers = members.filter((m) => validSelected.includes(m.id));

  return (
    <div className="card-paper rounded-2xl p-4 mb-4">
      <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
        あなたの外部人脈に登録した「{termSheetMemo}」のうち、「メンバーの誰に紹介できそうか」に挙がっているメンバーだけを表示しています。メンバーを選ぶと、そのメンバーに紹介できそうな外部人脈の情報と、紹介できそうな理由が出ます。この画面は、あなただけに表示されます。
      </p>

      <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>
        ① メンバーを選ぶ（複数選べます・{validSelected.length}/{members.length}）
      </h2>
      <div className="flex flex-wrap gap-2 mb-2">
        {members.map((m) => {
          const on = validSelected.includes(m.id);
          return (
            <button key={m.id} type="button" onClick={() => toggle(m.id)} aria-pressed={on}
              className="text-xs font-medium px-3 py-1.5 rounded-full flex items-center gap-1.5"
              style={{
                background: on ? "var(--color-paper-200)" : "white",
                border: `1px solid ${on ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                color: on ? "var(--color-accent)" : "var(--color-ink-600)",
              }}>
              <span>{m.emoji}</span>
              <span>{m.name}</span>
              <span className="opacity-70">{m.count}人</span>
            </button>
          );
        })}
      </div>
      {validSelected.length > 0 && (
        <button type="button" onClick={() => setSelected([])} className="text-xs underline underline-offset-2 mb-3" style={{ color: "var(--color-ink-500)" }}>
          選択をすべてはずす
        </button>
      )}

      <h2 className="text-sm font-bold mt-3 mb-2 flex flex-wrap items-center gap-3" style={{ color: "var(--color-ink-800)" }}>
        <span>② 紹介できそうな外部人脈</span>
        {validSelected.length > 0 && (
          <label className="text-xs font-normal flex items-center gap-1.5 cursor-pointer" style={{ color: "var(--color-ink-600)" }}>
            <input type="checkbox" checked={starredOnly} onChange={(e) => setStarredOnly(e.target.checked)} />
            <Star size={12} fill="currentColor" style={{ color: "var(--color-accent)" }} />重点だけ見る
          </label>
        )}
      </h2>

      {validSelected.length === 0 ? (
        <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>上でメンバーを選ぶと、ここに表示されます。</p>
      ) : candQ.isLoading ? (
        <div className="flex justify-center py-6"><Loader2 size={18} className="animate-spin" style={{ color: "var(--color-brand)" }} /></div>
      ) : candQ.isError ? (
        <p className="text-xs" style={{ color: "var(--color-brand)" }}>読み込めませんでした。少し待ってから、もう一度お試しください。</p>
      ) : (
        <div className="space-y-5">
          {selectedMembers.map((m) => {
            const list = byMember.get(m.id) ?? [];
            return (
              <section key={m.id}>
                <h3 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-800)" }}>
                  <Link to={`/members/${m.id}`} className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{m.emoji} {m.name}</Link>
                  さんに紹介できそうな人（{list.length}人）
                </h3>
                {list.length === 0 ? (
                  <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>{starredOnly ? "重点（⭐）の人は、いません。" : "該当する人は、いません。"}</p>
                ) : (
                  <ul className="space-y-2">
                    {list.map((c) => <CandidateCard key={c.linkId} c={c} memberName={m.name} />)}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CandidateCard({ c, memberName }: { c: SheetReferralCandidate; memberName: string }) {
  const sheet = c.sheet;
  const rows = sheet ? SHEET_ROWS.filter((r) => String(sheet[r.key] ?? "").trim() !== "") : [];
  const outline = c.businessSummary || sheet?.companyDescription || "";
  const hasDetail = rows.length > 0 || outline !== "" || c.note !== "" || (sheet?.tags.length ?? 0) > 0;
  return (
    <li className="rounded-xl px-3 py-2.5" style={{
      background: c.starred ? "rgba(212,160,59,0.2)" : "var(--color-paper-100)",
      border: c.starred ? "1.5px solid var(--color-accent)" : "1px solid var(--color-paper-300)",
    }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Link to={`/members/contacts/${c.contactId}`} className="text-sm font-semibold underline underline-offset-2" style={{ color: "var(--color-brand)" }}>
          {c.name}
        </Link>
        {c.starred && <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium" style={{ background: "var(--color-accent)", color: "white" }}>⭐ 重点</span>}
        <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
          {c.source === "ai" ? "AIの提案" : "自分で追加"}
        </span>
      </div>
      {(c.company || c.specialty || sheet?.title) && (
        <p className="text-[11px] mt-0.5 break-words" style={{ color: "var(--color-ink-500)" }}>
          {[c.company, sheet?.title, c.specialty].filter(Boolean).join(" ・ ")}
        </p>
      )}
      <div className="mt-1.5 rounded-lg px-2.5 py-2" style={{ background: "white", border: "1px solid var(--color-paper-300)" }}>
        <p className="text-[11px] font-semibold mb-0.5" style={{ color: "var(--color-ink-600)" }}>{memberName}さんに紹介できそうな理由</p>
        <p className="text-xs whitespace-pre-wrap break-words" style={{ color: "var(--color-ink-800)" }}>{c.reason || "（理由は、まだ書かれていません）"}</p>
      </div>
      {/* この組み合わせを、期限つきで「リファーラル予定」として保存できる（ホームに並ぶ・Googleタスクにも保存可） */}
      <div className="mt-1.5">
        <ReferralPlanButton contactId={c.contactId} contactName={c.name} memberId={c.memberId} memberName={memberName} />
      </div>
      {hasDetail && (
        <details className="mt-1.5">
          <summary className="text-xs cursor-pointer" style={{ color: "var(--color-ink-600)" }}>略歴・資料メモを見る</summary>
          <dl className="mt-1.5 space-y-1.5 text-xs break-words" style={{ color: "var(--color-ink-700)" }}>
            {sheet?.oneononeDate && <div><dt className="font-semibold inline">1to1をした日：</dt><dd className="inline">{sheet.oneononeDate}</dd></div>}
            {outline && <div><dt className="font-semibold">会社の事業内容</dt><dd className="whitespace-pre-wrap">{outline}</dd></div>}
            {sheet && rows.map((r) => (
              <div key={r.key}><dt className="font-semibold">{r.label}</dt><dd className="whitespace-pre-wrap">{String(sheet[r.key])}</dd></div>
            ))}
            {c.note && <div><dt className="font-semibold">備考</dt><dd className="whitespace-pre-wrap">{c.note}</dd></div>}
            {sheet && sheet.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {sheet.tags.map((t) => <span key={t} className="px-1.5 py-0.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>#{t}</span>)}
              </div>
            )}
          </dl>
        </details>
      )}
    </li>
  );
}

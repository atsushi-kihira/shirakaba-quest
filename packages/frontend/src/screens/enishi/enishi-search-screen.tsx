// =============================================================
// ご縁さがし画面
// 「私のご縁」「貢献のご縁」の2視点を切り替えてAI検索する
// =============================================================
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Loader2, Search, Gift, Users, ChevronRight, ChevronLeft, History, Star, Trash2, FileDown, Bookmark } from "lucide-react";
import { ReferralPlanButton } from "@/components/referral-plan-save";
import { api, ApiError } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import { SearchJobsBanner, SEARCH_JOBS_KEY, type StartSearchResponse } from "./_search-jobs-banner";
import { MemberScoreBadge, MemberCollabPanel, type CollabIdeas } from "./_member-collab-panel";
import { SheetReferralPanel } from "./_sheet-referral-panel";
import { MemberCard, type MemberBackTarget } from "@/screens/members/members-screen";
import type { PublicMember } from "@shared/types";

export type Hop = "direct" | "2hop" | "3hop";
export const HOP_LABEL: Record<Hop, string> = { direct: "1次（直接）", "2hop": "2次", "3hop": "3次" };

type GoldenEgg = { id: string; description: string };
type GoldenGoose = { id: string; description: string };
type Contact = { id: string; name: string | null; company: string | null; note: string | null; specialty: string | null; relationships: string[]; businessSummary: string | null; visibility: "private" | "existence" | "full" };

export type ResultCard = {
  hop: Hop; type: "egg" | "goose"; matchedTargetLabel: string;
  counterpart: { memberId: string; name: string; emoji: string; bgColor: string };
  path: string[]; contactPathIndex: number; dealDescription: string; why: string; privacyNote: string | null;
  linkedMemberId: string; actionLabel: string;
  cardId: string; goodMatch: boolean;
  isOwnContact?: boolean;
  isMemberCandidate?: boolean; // 人脈検索で、外部人脈ではなくメンバー本人がヒットした場合
  score?: number; // メンバー本人がヒットした場合の、条件との合致度（0〜100）
  isSelfMember?: boolean; // ヒットしたメンバーが、検索した本人自身の場合
  candidateId: string; transacted: boolean;
  myContactId?: string; introduced: boolean;
};
export type SearchResult = {
  groups: { hop: Hop; label: string; results: ResultCard[] }[];
  truncated: boolean;
  usedContactsBreakdown?: { specialty: string; count: number }[];
  aiCallFailed?: boolean;
  /** 裏で実行した検索の、照合のできた範囲（AIの照合が間に合わず、調べられなかった人数など） */
  coverage?: { totalCandidates: number; unmatchedCandidates: number; totalBatches: number; failedBatches: number; retriedOkBatches: number };
  memberCollab?: CollabIdeas | null; // 人脈検索：合致度の上位メンバーの力を合わせた協業イメージ
};

// 「良いご縁だった」フラグの切替後、対象カードだけを差し替えた新しいSearchResultを作る
export function updateCardGoodMatch(result: SearchResult, cardId: string, goodMatch: boolean): SearchResult {
  return {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      results: g.results.map((r) => (r.cardId === cardId ? { ...r, goodMatch } : r)),
    })),
  };
}

// 「このご縁で繋がりました」の登録後、対象の人脈（同じcandidateIdの全カード）を結果から取り除く
export function removeTransactedCandidate(result: SearchResult, candidateId: string): SearchResult {
  return {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      results: g.results.filter((r) => r.candidateId !== candidateId),
    })),
  };
}

// 「今後の表示は不要です」の登録後、対象の人脈（同じcandidateIdの全カード）を結果から取り除く
export function removeHiddenCandidate(result: SearchResult, candidateId: string): SearchResult {
  return {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      results: g.results.filter((r) => r.candidateId !== candidateId),
    })),
  };
}

// 「紹介しました」の登録後、対象の組み合わせ（myContactId × candidateId）を結果から取り除く
export function removeIntroducedCandidate(result: SearchResult, myContactId: string, candidateId: string): SearchResult {
  return {
    ...result,
    groups: result.groups.map((g) => ({
      ...g,
      results: g.results.filter((r) => !(r.myContactId === myContactId && r.candidateId === candidateId)),
    })),
  };
}

// 明らかに間違っている候補を、削除操作の成功後に結果から取り除く（1件・複数件どちらも同じ関数で対応）
export function removeCards(result: SearchResult, cardIds: Set<string> | string[]): SearchResult {
  const ids = cardIds instanceof Set ? cardIds : new Set(cardIds);
  return {
    ...result,
    groups: result.groups.map((g) => ({ ...g, results: g.results.filter((r) => !ids.has(r.cardId)) })),
  };
}

type SearchMode = "for-me" | "giver" | "contact-search";

export function EnishiSearchScreen() {
  // 視点（モード）はURLに持たせる。なかまの詳細などから「戻る」で戻ったときに、同じ視点・同じ絞り込みの状態で表示できるようにするため
  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get("mode");
  const mode: SearchMode = modeParam === "giver" || modeParam === "contact-search" ? modeParam : "for-me";
  const setMode = (m: SearchMode) => setSearchParams(m === "for-me" ? {} : { mode: m }, { replace: true });
  const { termEnishi } = useSettings();

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-6 max-w-3xl lg:max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-xl font-semibold flex items-center gap-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
          🤝 {termEnishi}さがし
          <span className="text-xs px-2.5 py-1 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-accent)" }}>AI分析</span>
        </h1>
        <Link to="/enishi/history"
          className="text-xs font-medium px-3 py-1.5 rounded-full flex items-center gap-1"
          style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
          <History size={13} /> 検索履歴
        </Link>
      </div>
      <p className="text-sm mt-1 mb-5" style={{ color: "var(--color-ink-500)" }}>
        3つの視点で、なかまを通じて{termEnishi}をさがせます。視点ごとに「さがす条件」を設定してください。
      </p>

      {/* PC（lg以上）: 左=3つの視点の切り替えと「検索中」の表示（固定）／右=さがす条件の設定。スマホは今まで通り縦並び */}
      <div className="lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <div className="lg:sticky lg:top-4">
      <div className="flex gap-2 p-1.5 rounded-2xl mb-5 lg:flex-col" style={{ background: "var(--color-paper-200)" }}>
        <button onClick={() => setMode("for-me")}
          className="flex-1 py-3 rounded-xl text-sm font-medium transition flex flex-col items-center gap-0.5"
          style={{ background: mode === "for-me" ? "var(--color-brand)" : "transparent", color: mode === "for-me" ? "white" : "var(--color-ink-600)" }}>
          <span className="flex items-center gap-1.5"><Search size={15} /> 私のための{termEnishi}</span>
          <span className="text-[10px] font-normal opacity-90">自分の卵/ガチョウ × なかまの人脈</span>
        </button>
        <button onClick={() => setMode("giver")}
          className="flex-1 py-3 rounded-xl text-sm font-medium transition flex flex-col items-center gap-0.5"
          style={{ background: mode === "giver" ? "var(--color-brand)" : "transparent", color: mode === "giver" ? "white" : "var(--color-ink-600)" }}>
          <span className="flex items-center gap-1.5"><Gift size={15} /> 貢献のための{termEnishi}</span>
          <span className="text-[10px] font-normal opacity-90">なかまの卵/ガチョウ × 自分の人脈</span>
        </button>
        <button onClick={() => setMode("contact-search")}
          className="flex-1 py-3 rounded-xl text-sm font-medium transition flex flex-col items-center gap-0.5"
          style={{ background: mode === "contact-search" ? "var(--color-brand)" : "transparent", color: mode === "contact-search" ? "white" : "var(--color-ink-600)" }}>
          <span className="flex items-center gap-1.5"><Users size={15} /> 人脈検索</span>
          <span className="text-[10px] font-normal opacity-90">条件に合う人を全員の人脈からさがす</span>
        </button>
        {/* 「保存」した紹介の組み合わせの一覧ページ（人脈検索の下） */}
        <Link to="/enishi/candidates"
          className="flex-1 py-3 rounded-xl text-sm font-medium transition flex flex-col items-center gap-0.5"
          style={{ background: "transparent", color: "var(--color-ink-600)", border: "1px dashed var(--color-paper-300)" }}>
          <span className="flex items-center gap-1.5"><Bookmark size={15} /> リファーラル候補</span>
          <span className="text-[10px] font-normal opacity-90">「保存」した紹介の組み合わせ</span>
        </Link>
      </div>

      <SearchJobsBanner />
      </div>

      <div className="min-w-0">
      {mode === "for-me" ? <ForMePanel /> : mode === "giver" ? <GiverPanel /> : <ContactSearchPanel />}
      </div>
      </div>
    </div>
  );
}

function HopRadio({ value, onChange }: { value: Hop; onChange: (v: Hop) => void }) {
  const options: { hop: Hop; title: string; desc: string }[] = [
    { hop: "direct", title: "1次（直接）", desc: "メンバーの人脈の中に、狙いたい相手がそのままいるケース" },
    { hop: "2hop", title: "2次まで", desc: "メンバーの人脈経由で、いずれ狙いたい相手に辿り着けそうなケース" },
    { hop: "3hop", title: "3次まで", desc: "さらにもう一段階、可能性を広げてさがすケース" },
  ];
  return (
    <div className="space-y-2 mb-4">
      {options.map((o) => (
        <div key={o.hop} onClick={() => onChange(o.hop)}
          className="rounded-2xl p-3 cursor-pointer flex gap-3"
          style={{ border: `1.5px solid ${value === o.hop ? "var(--color-brand)" : "var(--color-paper-300)"}`, background: value === o.hop ? "var(--color-paper-100)" : "white" }}>
          <div className="w-4 h-4 rounded-full mt-0.5 shrink-0" style={{ border: `2px solid ${value === o.hop ? "var(--color-brand)" : "var(--color-paper-300)"}`, background: value === o.hop ? "var(--color-brand)" : "transparent" }} />
          <div>
            <div className="text-sm font-semibold" style={{ color: "var(--color-ink-800)" }}>{o.title}</div>
            <div className="text-xs mt-0.5" style={{ color: "var(--color-ink-500)" }}>{o.desc}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

// 検索件数ではなく、1ページに何件ずつ表示するかの設定（検索自体は常に上限まで実行される）
const PAGE_SIZE_OPTIONS = [3, 5, 10, 20, 30];
export function PageSizeSelect({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))}
      className="rounded-xl px-3 py-2 text-sm mb-4" style={{ border: "1px solid var(--color-paper-300)" }}>
      {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}件</option>)}
    </select>
  );
}

/**
 * 照合できなかった候補がある（AIの検索に時間がかかり、時間内に照合できなかった分がある）ときに、人数で伝える。
 * 不具合ではなく、AIの検索に時間がかかることによるもの。束の数など、内部の言葉は出さない。
 */
export function CoverageNotice({ result, mode }: { result: SearchResult; mode?: "for-me" | "giver" | "contact-search" }) {
  const c = result.coverage;
  // 貢献のご縁は、さがす対象が「自分の人脈」。ほかは、さがされる側の「候補」
  const who = mode === "giver" ? "あなたの人脈" : "候補";
  if (!c || c.totalCandidates === 0) return null;
  const matched = c.totalCandidates - c.unmatchedCandidates;
  if (c.unmatchedCandidates === 0) {
    return (
      <p className="text-xs mb-3 px-1" style={{ color: "var(--color-ink-500)" }}>
        ✅ {who}{c.totalCandidates}人を、すべて照合しました。
      </p>
    );
  }
  return (
    <div className="rounded-2xl p-3 mb-3 text-xs" role="status" style={{ background: "rgba(212,160,59,0.14)", color: "var(--color-ink-700)" }}>
      <p className="font-medium">ℹ️ {who}{c.totalCandidates}人のうち、{c.unmatchedCandidates}人分は、時間内に照合できませんでした</p>
      <p className="mt-1">
        AIによる検索は、{who}が多いと時間がかかることがあります。今回は、{c.unmatchedCandidates}人分の照合が間に合いませんでした（不具合ではありません）。
        照合できたのは{matched}人分です。間に合わなかった分の中に、さがしている人がいるかもしれません。時間をおいて、もう一度さがすと、見つかることがあります。
      </p>
    </div>
  );
}

function UsedContactsBreakdownNotice({ result }: { result: SearchResult }) {
  if (!result.usedContactsBreakdown) {
    return result.truncated ? (
      <p className="text-xs mb-3 px-1" style={{ color: "var(--color-ink-500)" }}>※ 候補が多いため、一部を抜粋して分析しています。</p>
    ) : null;
  }
  const total = result.usedContactsBreakdown.reduce((sum, b) => sum + b.count, 0);
  return (
    <div className="text-xs mb-3 px-3 py-2 rounded-xl" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
      ※ 自分の人脈が多いため、専門分野ごとに公平になるよう{total}件を抜粋して検索しました。
      <div className="flex flex-wrap gap-1.5 mt-1.5">
        {result.usedContactsBreakdown.map((b) => (
          <span key={b.specialty} className="px-2 py-0.5 rounded-full" style={{ background: "white", border: "1px solid var(--color-paper-300)" }}>
            {b.specialty} {b.count}件
          </span>
        ))}
      </div>
    </div>
  );
}

// ---- 外部人脈の名刺情報プレビュー（クリック/マウスオーバーで開く要素の下に表示する） ----

type ContactCardInfo = {
  id: string; name: string | null; company: string | null; note: string | null;
  specialty: string | null; relationships: string[]; businessSummary: string | null; isOwn: boolean;
};

export function ContactCardPreview({ contactId }: { contactId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["enishi", "contact-card", contactId],
    queryFn: () => api.get<{ data: ContactCardInfo }>(`/enishi/contacts/${contactId}/card`),
    staleTime: 5 * 60_000,
  });
  const card = data?.data;

  return (
    <div className="mb-2.5 p-3 rounded-xl text-xs" style={{ background: "white", border: "1px dashed var(--color-paper-300)" }}>
      <p className="font-semibold mb-1.5" style={{ color: "var(--color-ink-700)" }}>📇 外部人脈の名刺情報</p>
      {isLoading ? (
        <p style={{ color: "var(--color-ink-400)" }}>読み込み中…</p>
      ) : card ? (
        <div className="space-y-0.5" style={{ color: "var(--color-ink-700)" }}>
          {card.name && <p className="font-medium">{card.name}</p>}
          {card.company && <p>{card.company}</p>}
          {card.specialty && <p>専門分野: {card.specialty}</p>}
          {card.relationships.length > 0 && <p>関係性: {card.relationships.join("・")}</p>}
          {card.note && <p>備考: {card.note}</p>}
          {card.businessSummary && <p className="mt-1.5 pt-1.5" style={{ borderTop: "1px solid var(--color-paper-200)" }}>{card.businessSummary}</p>}
          {!card.name && !card.company && !card.specialty && !card.businessSummary && (
            <p style={{ color: "var(--color-ink-400)" }}>詳細は非公開に設定されています</p>
          )}
        </div>
      ) : (
        <p style={{ color: "var(--color-ink-400)" }}>情報を取得できませんでした</p>
      )}
    </div>
  );
}

/** メンバーの詳しい情報（職種・事業内容・USP）。全員に公開されている項目だけ。メンバー一覧と同じ取得なので、一度読めば、ほかの結果でも使い回される */
function MemberInfoPreview({ memberId }: { memberId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["members"],
    queryFn: () => api.get<{ data: PublicMember[] }>("/members"),
    staleTime: 5 * 60_000,
  });
  const member = data?.data.find((m) => m.id === memberId);
  const usps = (member?.skills ?? []).map((sk) => sk.name).filter(Boolean);

  return (
    <div className="mb-2.5 p-3 rounded-xl text-xs" style={{ background: "white", border: "1px dashed var(--color-paper-300)" }}>
      <p className="font-semibold mb-1.5" style={{ color: "var(--color-ink-700)" }}>🌳 メンバーの詳しい情報</p>
      {isLoading ? (
        <p style={{ color: "var(--color-ink-400)" }}>読み込み中…</p>
      ) : member ? (
        <div className="space-y-0.5 break-words" style={{ color: "var(--color-ink-700)" }}>
          <p className="font-medium">{member.emoji} {member.name}さん</p>
          {member.category && <p>職種：{member.category}</p>}
          {usps.length > 0 && <p>USP：{usps.join("・")}</p>}
          {member.businessDescription && (
            <p className="mt-1.5 pt-1.5 whitespace-pre-wrap" style={{ borderTop: "1px solid var(--color-paper-200)" }}>事業内容：{member.businessDescription}</p>
          )}
          {!member.category && !member.businessDescription && usps.length === 0 && (
            <p style={{ color: "var(--color-ink-400)" }}>まだ事業内容などが登録されていません</p>
          )}
        </div>
      ) : (
        <p style={{ color: "var(--color-ink-400)" }}>情報を取得できませんでした</p>
      )}
    </div>
  );
}

export function ResultGroups({ result, historyId, mode, pageSize, readOnly, onToggleGoodMatch, onRemoveTransacted, onRemoveHidden, onRemoveIntroduced, onCardsRemoved }: {
  result: SearchResult; historyId: string; mode: "for-me" | "giver" | "contact-search"; pageSize: number;
  /** 閲覧専用（途中の結果）。「良い候補」「繋がりました」「削除」などの操作ボタンを出さない */
  readOnly?: boolean;
  onToggleGoodMatch: (cardId: string, goodMatch: boolean) => void;
  onRemoveTransacted: (candidateId: string) => void;
  onRemoveHidden: (candidateId: string) => void;
  onRemoveIntroduced: (myContactId: string, candidateId: string) => void;
  onCardsRemoved: (cardIds: string[]) => void;
}) {
  const { termEnishi } = useSettings();
  // 「明らかに間違っている」候補をまとめて選んで削除するための選択モード（貢献のご縁のみ）
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSelect = (cardId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(cardId) ? next.delete(cardId) : next.add(cardId);
      return next;
    });
  };
  const removeBulk = useMutation({
    mutationFn: () => api.patch(`/enishi/history/${historyId}/cards/remove-bulk`, { cardIds: [...selected] }),
    onSuccess: () => { onCardsRemoved([...selected]); setSelected(new Set()); setSelectMode(false); },
    onError: (e) => alert(e instanceof ApiError ? e.message : "削除に失敗しました"),
  });

  // ページ番号は「どの検索・履歴を見ているか（historyId）」に紐づけて保持し、別の結果に
  // 切り替わったら1ページ目に戻す。フラグの切替（goodMatch等）ではresultの中身は変わっても
  // historyIdは変わらないので、ページ位置は保持される。
  const [pageState, setPageState] = useState<{ historyId: string; page: number }>({ historyId, page: 0 });
  if (pageState.historyId !== historyId) setPageState({ historyId, page: 0 });
  const page = pageState.historyId === historyId ? pageState.page : 0;

  const hasAny = result.groups.some((g) => g.results.length > 0);
  if (!hasAny) {
    return (
      <div className="mt-4">
        <UsedContactsBreakdownNotice result={result} />
        <CoverageNotice result={result} mode={mode} />
        <div className="card-paper rounded-2xl p-6 text-center">
          {result.aiCallFailed ? (
            <p className="text-sm" style={{ color: "var(--color-brand)" }}>
              AIによる検索に時間がかかり、結果を出せませんでした。少し時間をおいてから、もう一度お試しください。
            </p>
          ) : (
            <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>今回の条件に合う{termEnishi}は見つかりませんでした。条件を変えて試してみてください。</p>
          )}
        </div>
      </div>
    );
  }

  // hopグループの境界をまたいで全体をフラット化し、表示件数ごとにページ分割する
  const flat = result.groups.flatMap((g) => g.results.map((r) => ({ card: r, hop: g.hop, label: g.label })));
  const totalPages = Math.max(1, Math.ceil(flat.length / pageSize));
  const clampedPage = Math.min(page, totalPages - 1);
  const pageItems = flat.slice(clampedPage * pageSize, (clampedPage + 1) * pageSize);

  // ページ内で連続する同じhopをまとめて見出しを出す
  const pageGroups: { hop: Hop; label: string; results: ResultCard[] }[] = [];
  for (const item of pageItems) {
    const last = pageGroups[pageGroups.length - 1];
    if (last && last.hop === item.hop) last.results.push(item.card);
    else pageGroups.push({ hop: item.hop, label: item.label, results: [item.card] });
  }

  function goToPage(p: number) {
    setPageState({ historyId, page: Math.max(0, Math.min(totalPages - 1, p)) });
  }

  const pageStart = clampedPage * pageSize + 1;
  const pageEnd = Math.min(flat.length, (clampedPage + 1) * pageSize);

  return (
    <div className="mt-5">
      <UsedContactsBreakdownNotice result={result} />
      <CoverageNotice result={result} mode={mode} />
      {mode === "contact-search" && result.memberCollab && <MemberCollabPanel collab={result.memberCollab} />}
      {!readOnly && (mode === "for-me" || mode === "contact-search") && (
        <p className="text-xs mb-3 px-1" style={{ color: "var(--color-ink-500)" }}>
          ※ 「この{termEnishi}で繋がりました」「今後の表示は不要です」を押した人脈はこの検索結果には表示されません。
        </p>
      )}
      {mode === "giver" && (
        <>
          <p className="text-xs mb-3 px-1" style={{ color: "var(--color-ink-500)" }}>
            ※ 「紹介しました」を押した組み合わせはこの検索結果には表示されません。明らかに間違っている候補は削除できます。
          </p>
          <div className="flex items-center gap-2 flex-wrap mb-3">
            <GiverPdfExportButton result={result} />
            <button
              onClick={() => { setSelectMode((v) => !v); setSelected(new Set()); }}
              className="text-xs font-medium px-3 py-2 rounded-xl flex items-center gap-1.5"
              style={{
                background: selectMode ? "var(--color-brand)" : "var(--color-paper-200)",
                color: selectMode ? "white" : "var(--color-ink-600)",
              }}>
              <Trash2 size={13} /> {selectMode ? "選択をやめる" : "選択して削除"}
            </button>
          </div>
          {selectMode && (
            <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2.5 rounded-xl" style={{ background: "rgba(181,56,75,0.08)", border: "1px solid rgba(181,56,75,0.25)" }}>
              <span className="text-xs font-medium" style={{ color: "var(--color-ink-700)" }}>{selected.size}件選択中</span>
              <button
                onClick={() => removeBulk.mutate()}
                disabled={selected.size === 0 || removeBulk.isPending}
                className="text-xs font-medium px-3 py-1.5 rounded-full text-white disabled:opacity-40"
                style={{ background: "var(--color-brand)" }}>
                {removeBulk.isPending ? "削除中…" : "まとめて削除"}
              </button>
            </div>
          )}
        </>
      )}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 mb-3 px-3 py-2 rounded-xl" style={{ background: "var(--color-paper-100)" }}>
          <span className="text-xs font-medium" style={{ color: "var(--color-ink-700)" }}>
            全{flat.length}件中 {pageStart}〜{pageEnd}件目を表示中（{clampedPage + 1}/{totalPages}ページ）
          </span>
        </div>
      )}
      {pageGroups.map((g, gi) => (
        <div key={`${g.hop}-${gi}`} className="mb-5">
          <div className="flex items-center gap-2 mb-2.5 pb-1.5" style={{ borderBottom: "2px solid var(--color-paper-200)" }}>
            <span className="text-xs font-bold text-white rounded-lg w-6 h-6 flex items-center justify-center" style={{ background: "var(--color-brand)" }}>
              {g.hop === "direct" ? "●" : g.hop === "2hop" ? "②" : "③"}
            </span>
            <span className="text-sm font-bold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-800)" }}>{g.label}</span>
          </div>
          <div className="space-y-3">
            {g.results.map((r) => (
              <ResultRow key={r.cardId} r={r} historyId={historyId} mode={mode} readOnly={readOnly}
                onToggleGoodMatch={onToggleGoodMatch} onRemoveTransacted={onRemoveTransacted} onRemoveHidden={onRemoveHidden} onRemoveIntroduced={onRemoveIntroduced}
                onRemoveCard={(cardId) => onCardsRemoved([cardId])}
                selectMode={selectMode} selected={selected.has(r.cardId)} onToggleSelect={() => toggleSelect(r.cardId)} />
            ))}
          </div>
        </div>
      ))}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-2 p-2 rounded-xl" style={{ background: "var(--color-paper-100)" }}>
          <button onClick={() => goToPage(clampedPage - 1)} disabled={clampedPage === 0}
            className="flex items-center gap-1 text-xs font-medium px-3 py-2 rounded-full disabled:opacity-30"
            style={{ background: "white", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-700)" }}>
            <ChevronLeft size={14} /> 前へ
          </button>
          <span className="text-xs font-medium" style={{ color: "var(--color-ink-600)" }}>{clampedPage + 1} / {totalPages}ページ</span>
          <button onClick={() => goToPage(clampedPage + 1)} disabled={clampedPage >= totalPages - 1}
            className="flex items-center gap-1 text-xs font-medium px-3 py-2 rounded-full disabled:opacity-30"
            style={{ background: "white", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-700)" }}>
            次へ <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

/** 貢献のための検索結果の、自分の人脈の名前（道筋の先頭「あなたの人脈：○○」から取り出す） */
function myContactName(r: ResultCard): string {
  return (r.path[r.contactPathIndex] ?? r.path[0] ?? "").replace(/^あなたの人脈[:：]/, "").trim() || "この人脈";
}

function ResultRow({ r, historyId, mode, readOnly, onToggleGoodMatch, onRemoveTransacted, onRemoveHidden, onRemoveIntroduced, onRemoveCard, selectMode, selected, onToggleSelect }: {
  r: ResultCard; historyId: string; mode: "for-me" | "giver" | "contact-search"; readOnly?: boolean;
  onToggleGoodMatch: (cardId: string, goodMatch: boolean) => void;
  onRemoveTransacted: (candidateId: string) => void;
  onRemoveHidden: (candidateId: string) => void;
  onRemoveIntroduced: (myContactId: string, candidateId: string) => void;
  onRemoveCard: (cardId: string) => void;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
}) {
  const { termEnishi } = useSettings();
  const resultLocation = useLocation();
  const [showContactCard, setShowContactCard] = useState(false);
  const [showMemberCard, setShowMemberCard] = useState(false);
  const [showRemoveModal, setShowRemoveModal] = useState(false);
  const contactIdForCard = mode === "giver" ? r.myContactId : r.candidateId;
  // メンバー（なかま）の名前は、マウスを重ねる（スマホはタップ）と、そのメンバーの詳しい情報（職種・事業内容）を出す。自分の人脈（メンバーではない）のときは出さない
  const memberIdForCard = r.counterpart.memberId || null;
  const memberHoverProps = memberIdForCard ? {
    onClick: () => setShowMemberCard((v) => !v),
    onMouseEnter: () => setShowMemberCard(true),
  } : null;

  const toggleGoodMatch = useMutation({
    mutationFn: (next: boolean) => api.patch(`/enishi/history/${historyId}/cards/${r.cardId}`, { goodMatch: next }),
    onSuccess: (_res, next) => onToggleGoodMatch(r.cardId, next),
  });
  const markTransacted = useMutation({
    mutationFn: () => api.post("/enishi/transacted-contacts", { contactId: r.candidateId }),
    onSuccess: () => onRemoveTransacted(r.candidateId),
    onError: (e) => alert(e instanceof ApiError ? e.message : `「この${termEnishi}で繋がりました」の登録に失敗しました`),
  });
  const markHidden = useMutation({
    mutationFn: () => api.post("/enishi/hidden-contacts", { contactId: r.candidateId }),
    onSuccess: () => onRemoveHidden(r.candidateId),
    onError: (e) => alert(e instanceof ApiError ? e.message : "「今後の表示は不要です」の登録に失敗しました"),
  });
  const markIntroduced = useMutation({
    mutationFn: () => api.post("/enishi/introduced-contacts", { myContactId: r.myContactId, candidateId: r.candidateId }),
    onSuccess: () => { if (r.myContactId) onRemoveIntroduced(r.myContactId, r.candidateId); },
    onError: (e) => alert(e instanceof ApiError ? e.message : "「紹介しました」の登録に失敗しました"),
  });
  const removeCard = useMutation({
    mutationFn: ({ reason, aiMistake }: { reason: string; aiMistake: boolean }) =>
      api.patch(`/enishi/history/${historyId}/cards/${r.cardId}/remove`, { reason: reason.trim() || undefined, aiMistake }),
    onSuccess: () => { setShowRemoveModal(false); onRemoveCard(r.cardId); },
    onError: (e) => alert(e instanceof ApiError ? e.message : "削除に失敗しました"),
  });

  return (
    <div className="card-paper rounded-2xl p-4 flex gap-3" style={r.goodMatch ? { boxShadow: "0 0 0 1.5px var(--color-accent)" } : undefined}>
      {selectMode && (
        <input type="checkbox" checked={!!selected} onChange={onToggleSelect}
          className="mt-1.5 w-4 h-4 shrink-0" style={{ accentColor: "var(--color-brand)" }} />
      )}
      <div className="flex-1 min-w-0">
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <span className="w-8 h-8 rounded-full flex items-center justify-center text-base shrink-0" style={{ background: "var(--color-paper-200)" }}>
          {r.counterpart.emoji}
        </span>
        {memberHoverProps ? (
          <button type="button" {...memberHoverProps} className="text-sm font-bold underline decoration-dotted underline-offset-2"
            style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{r.counterpart.name}さん</button>
        ) : (
          <b className="text-sm" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{r.counterpart.name}さん</b>
        )}
        {mode !== "contact-search" && (
          <>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>{HOP_LABEL[r.hop]}</span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1"
              style={{ background: r.type === "egg" ? "var(--color-paper-200)" : "#e7f0dc", color: r.type === "egg" ? "var(--color-accent)" : "var(--color-success)" }}>
              {r.type === "egg" ? "🥚 卵型" : "🪙 ガチョウ型"}
            </span>
          </>
        )}
        {r.isOwnContact && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
            👤 あなたの人脈
          </span>
        )}
        {r.isMemberCandidate && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md" style={{ background: "#e7f0dc", color: "var(--color-success)" }}>
            {r.isSelfMember ? "👤 あなた自身" : "🌳 メンバー本人"}
          </span>
        )}
        {!readOnly && (mode === "for-me" || mode === "contact-search") && (
          <button onClick={() => toggleGoodMatch.mutate(!r.goodMatch)} disabled={toggleGoodMatch.isPending}
            className="ml-auto text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 disabled:opacity-50"
            style={{
              background: r.goodMatch ? "var(--color-accent)" : "var(--color-paper-200)",
              color: r.goodMatch ? "white" : "var(--color-ink-500)",
            }}>
            <Star size={11} fill={r.goodMatch ? "white" : "none"} />
            {r.goodMatch ? "良い候補でした" : "良い候補だった？"}
          </button>
        )}
      </div>

      {r.isMemberCandidate && typeof r.score === "number" && (
        <div className="mb-2"><MemberScoreBadge score={r.score} /></div>
      )}

      <div className="rounded-xl px-3 py-2 text-xs mb-1.5 flex flex-wrap items-center gap-1.5" style={{ background: "var(--color-paper-100)" }}>
        {r.path.map((node, i) => {
          const isContactNode = i === r.contactPathIndex && !!contactIdForCard;
          // 道筋の中の、メンバーの名前を含む部分（「○○さんの金の卵」など）も、同じく、メンバーの情報を出す
          const isMemberNode = !isContactNode && !!memberHoverProps && i !== r.contactPathIndex && node.includes(`${r.counterpart.name}さん`);
          return (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span style={{ color: "var(--color-accent)" }}>→</span>}
              {isContactNode ? (
                <button type="button"
                  onClick={() => setShowContactCard((v) => !v)}
                  onMouseEnter={() => setShowContactCard(true)}
                  className="px-2 py-0.5 rounded-md underline decoration-dotted underline-offset-2"
                  style={{
                    background: i === r.path.length - 1 ? "var(--color-paper-200)" : "white",
                    border: "1px solid var(--color-paper-300)",
                    color: i === r.path.length - 1 ? "var(--color-accent)" : "var(--color-ink-700)",
                  }}>{node}</button>
              ) : isMemberNode ? (
                <button type="button" {...memberHoverProps}
                  className="px-2 py-0.5 rounded-md underline decoration-dotted underline-offset-2"
                  style={{
                    background: i === r.path.length - 1 ? "var(--color-paper-200)" : "white",
                    border: "1px solid var(--color-paper-300)",
                    color: i === r.path.length - 1 ? "var(--color-accent)" : "var(--color-ink-700)",
                  }}>{node}</button>
              ) : (
                <span className="px-2 py-0.5 rounded-md" style={{
                  background: i === r.path.length - 1 ? "var(--color-paper-200)" : "white",
                  border: "1px solid var(--color-paper-300)",
                  color: i === r.path.length - 1 ? "var(--color-accent)" : "var(--color-ink-700)",
                }}>{node}</span>
              )}
            </span>
          );
        })}
      </div>
      {showContactCard && contactIdForCard && <ContactCardPreview contactId={contactIdForCard} />}
      {showMemberCard && memberIdForCard && <MemberInfoPreview memberId={memberIdForCard} />}

      <p className="text-xs" style={{ color: "var(--color-ink-800)" }}>{r.dealDescription}</p>
      <p className="text-[11px] mt-2 rounded-lg px-2.5 py-1.5" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
        {mode === "contact-search" ? "🔎" : r.type === "egg" ? "🥚" : "🪙"} <b style={{ color: "var(--color-brand)" }}>なぜこの人？</b> {r.why}
      </p>
      {r.privacyNote && (
        <p className="text-[11px] mt-2 rounded-lg px-2.5 py-1.5" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
          🔒 {r.privacyNote}
        </p>
      )}

      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <Link to={r.isOwnContact ? "/members?tab=contacts" : `/members/${r.linkedMemberId}`}
          state={r.isOwnContact ? undefined : { from: { path: `${resultLocation.pathname}${resultLocation.search}`, label: resultLocation.pathname.startsWith("/enishi/history") ? "検索履歴に戻る" : `${termEnishi}さがしに戻る` } }}
          className="inline-flex items-center gap-1.5 text-xs font-medium px-3.5 py-2 rounded-xl text-white hover:opacity-90 transition"
          style={{ background: "var(--color-brand)" }}>
          {r.actionLabel} <ChevronRight size={13} />
        </Link>
        {!readOnly && (mode === "for-me" || mode === "contact-search") && !r.isMemberCandidate && (
          r.candidateId ? (
            <>
              <button
                onClick={() => markTransacted.mutate()}
                disabled={markTransacted.isPending}
                className="text-xs font-medium px-3 py-2 rounded-xl disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
                この{termEnishi}で繋がりました
              </button>
              <button
                onClick={() => markHidden.mutate()}
                disabled={markHidden.isPending}
                className="text-xs font-medium px-3 py-2 rounded-xl disabled:opacity-50"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
                今後の表示は不要です
              </button>
            </>
          ) : (
            <span
              className="text-xs font-medium px-3 py-2 rounded-xl"
              title="この検索結果は機能追加前に保存されたものです。もう一度検索すると、新しい結果でチェックできるようになります。"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-400)" }}>
              この{termEnishi}で繋がりました（この結果では未対応）
            </span>
          )
        )}
        {/* 貢献のための検索結果：この人脈 → このメンバーを、期限つきで「リファーラル予定」として保存できる（検索履歴からも） */}
        {!readOnly && mode === "giver" && r.myContactId && r.counterpart.memberId && (
          <ReferralPlanButton contactId={r.myContactId} contactName={myContactName(r)} memberId={r.counterpart.memberId} memberName={r.counterpart.name} reason={r.why || r.dealDescription} />
        )}
        {!readOnly && mode === "giver" && (
          r.myContactId ? (
            <button
              onClick={() => markIntroduced.mutate()}
              disabled={markIntroduced.isPending}
              className="text-xs font-medium px-3 py-2 rounded-xl disabled:opacity-50"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
              紹介しました
            </button>
          ) : (
            <span
              className="text-xs font-medium px-3 py-2 rounded-xl"
              title="この検索結果は機能追加前に保存されたものです。もう一度検索すると、新しい結果でチェックできるようになります。"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-400)" }}>
              紹介しました（この結果では未対応）
            </span>
          )
        )}
        {!readOnly && (mode === "giver" || mode === "contact-search") && !selectMode && (
          <button
            onClick={() => setShowRemoveModal(true)}
            className="ml-auto text-xs font-medium px-3 py-2 rounded-xl flex items-center gap-1.5"
            style={{ background: "var(--color-paper-200)", color: "var(--color-ink-500)" }}>
            <Trash2 size={13} /> 削除
          </button>
        )}
      </div>
      </div>
      {showRemoveModal && (
        <RemoveCardModal
          isPending={removeCard.isPending}
          onCancel={() => setShowRemoveModal(false)}
          onConfirm={(reason, aiMistake) => removeCard.mutate({ reason, aiMistake })}
        />
      )}
    </div>
  );
}

// ---- 「明らかに間違っている」候補を1件削除する際の理由入力モーダル ----
// AIの判断ミスが理由の場合はその内容を今後の検索プロンプトに活かす（buildBadMatchContext）
function RemoveCardModal({ onCancel, onConfirm, isPending }: {
  onCancel: () => void;
  onConfirm: (reason: string, aiMistake: boolean) => void;
  isPending: boolean;
}) {
  const [reason, setReason] = useState("");
  const [aiMistake, setAiMistake] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.4)" }} onClick={onCancel}>
      <div className="card-paper p-5 w-full max-w-sm rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-sm font-bold mb-3 flex items-center gap-1.5" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
          <Trash2 size={15} /> この候補を削除しますか？
        </h3>
        <label className="flex items-start gap-2 mb-3 text-xs p-2.5 rounded-xl" style={{ color: "var(--color-ink-700)", background: "var(--color-paper-100)" }}>
          <input type="checkbox" checked={aiMistake} onChange={(e) => setAiMistake(e.target.checked)} className="mt-0.5 shrink-0" style={{ accentColor: "var(--color-brand)" }} />
          <span>AIの判断が間違っていたため（理由を書いていただくと、今後の検索精度の向上に役立てます）</span>
        </label>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder={aiMistake ? "どこが間違っていたか教えてください（例：この人自身はお客様ではなく、この人の顧客が対象のはず）" : "削除する理由（任意）"}
          rows={3}
          className="w-full rounded-xl px-3 py-2 text-sm mb-3" style={{ border: "1px solid var(--color-paper-300)" }} />
        <div className="flex gap-2">
          <button onClick={onCancel} disabled={isPending}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
            キャンセル
          </button>
          <button onClick={() => onConfirm(reason, aiMistake)} disabled={isPending}
            className="flex-1 py-2.5 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
            {isPending ? "削除中…" : "削除する"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---- 貢献のご縁の検索結果をPDFで書き出す ----
function GiverPdfExportButton({ result }: { result: SearchResult }) {
  const { appTitle } = useSettings();
  const [isExporting, setIsExporting] = useState(false);
  const hasAny = result.groups.some((g) => g.results.length > 0);
  if (!hasAny) return null;

  async function handleExport() {
    setIsExporting(true);
    try {
      const { exportGiverResultsToPdf } = await import("@/lib/enishi-pdf");
      await exportGiverResultsToPdf(result, appTitle);
    } catch (e) {
      console.error(e);
      alert("PDFの作成に失敗しました。もう一度お試しください。");
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <button onClick={handleExport} disabled={isExporting}
      className="text-xs font-medium px-3 py-2 rounded-xl flex items-center gap-1.5 disabled:opacity-50"
      style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
      {isExporting ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />}
      {isExporting ? "作成中…" : "PDFでダウンロード"}
    </button>
  );
}

// ---- 「既に繋がった方」「既に紹介した方」（各タブ直下・ご縁さがしの有効性の確認用） ----
// 誤って登録してしまうケースもあるため、1件ずつの削除・複数選択してのまとめて削除に対応する。

type TransactedContactItem = {
  contactId: string; name: string; company: string | null; specialty: string | null; markedAt: number;
  ownerName: string | null; ownerEmoji: string | null; ownerBgColor: string | null;
};

function AlreadyConnectedSection() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["enishi", "transacted-contacts"],
    queryFn: () => api.get<{ data: TransactedContactItem[] }>("/enishi/transacted-contacts"),
  });
  const items = data?.data ?? [];
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const invalidate = () => qc.invalidateQueries({ queryKey: ["enishi", "transacted-contacts"] });
  const deleteOne = useMutation({
    mutationFn: (contactId: string) => api.delete(`/enishi/transacted-contacts/${contactId}`),
    onSuccess: (_res, contactId) => {
      invalidate();
      setSelected((prev) => { const next = new Set(prev); next.delete(contactId); return next; });
    },
  });
  const deleteBulk = useMutation({
    mutationFn: (contactIds: string[]) => api.delete("/enishi/transacted-contacts/bulk", { contactIds }),
    onSuccess: () => { invalidate(); setSelected(new Set()); },
  });

  if (items.length === 0) return null;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.contactId));

  return (
    <div className="card-paper rounded-2xl p-4 mb-4">
      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <h2 className="text-sm font-bold" style={{ color: "var(--color-ink-800)" }}>
          🔗 既に繋がった方（{items.length}名）
        </h2>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[11px] cursor-pointer" style={{ color: "var(--color-ink-500)" }}>
            <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((i) => i.contactId)))} />
            すべて選択
          </label>
          {selected.size > 0 && (
            <button
              onClick={() => { if (confirm(`選択した${selected.size}件を「既に繋がった方」から削除しますか？`)) deleteBulk.mutate([...selected]); }}
              disabled={deleteBulk.isPending}
              className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full text-white disabled:opacity-50"
              style={{ background: "var(--color-brand)" }}>
              <Trash2 size={11} /> {selected.size}件をまとめて削除
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <div key={item.contactId} className="flex items-center gap-1 rounded-full pl-1 pr-1"
            style={{ background: "var(--color-paper-200)" }}>
            <input type="checkbox" className="ml-1.5" checked={selected.has(item.contactId)} onChange={() => toggle(item.contactId)} />
            {item.ownerEmoji && (
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] shrink-0 ${item.ownerBgColor ?? "bg-stone-100"}`}>
                {item.ownerEmoji}
              </span>
            )}
            <button
              onClick={() => setExpandedId((v) => (v === item.contactId ? null : item.contactId))}
              onMouseEnter={() => setExpandedId(item.contactId)}
              className="text-xs font-medium px-2 py-1.5 underline decoration-dotted underline-offset-2"
              style={{ color: "var(--color-ink-600)" }}>
              {item.name}
              {item.ownerName && <span style={{ color: "var(--color-ink-400)" }}>（{item.ownerName}の人脈）</span>}
            </button>
            <button
              onClick={() => { if (confirm(`「${item.name}」を「既に繋がった方」から削除しますか？`)) deleteOne.mutate(item.contactId); }}
              disabled={deleteOne.isPending}
              className="p-1 rounded-full disabled:opacity-50" style={{ color: "var(--color-ink-400)" }}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </div>
      {expandedId && <div className="mt-2.5"><ContactCardPreview contactId={expandedId} /></div>}
    </div>
  );
}

type IntroducedContactItem = { myContactId: string; myContactName: string; candidateId: string; kind: "egg" | "goose"; targetMemberName: string; targetMemberEmoji: string; markedAt: number };

function AlreadyIntroducedSection() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["enishi", "introduced-contacts"],
    queryFn: () => api.get<{ data: IntroducedContactItem[] }>("/enishi/introduced-contacts"),
  });
  const items = data?.data ?? [];
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const invalidate = () => qc.invalidateQueries({ queryKey: ["enishi", "introduced-contacts"] });
  const deleteOne = useMutation({
    mutationFn: (item: { myContactId: string; candidateId: string }) =>
      api.delete(`/enishi/introduced-contacts/${item.myContactId}/${item.candidateId}`),
    onSuccess: (_res, item) => {
      invalidate();
      const key = `${item.myContactId}|${item.candidateId}`;
      setSelected((prev) => { const next = new Set(prev); next.delete(key); return next; });
    },
  });
  const deleteBulk = useMutation({
    mutationFn: (keys: string[]) => api.delete("/enishi/introduced-contacts/bulk", {
      items: keys.map((k) => { const [myContactId, candidateId] = k.split("|"); return { myContactId, candidateId }; }),
    }),
    onSuccess: () => { invalidate(); setSelected(new Set()); },
  });

  if (items.length === 0) return null;

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }
  const allKeys = items.map((item) => `${item.myContactId}|${item.candidateId}`);
  const allSelected = allKeys.length > 0 && allKeys.every((k) => selected.has(k));

  return (
    <div className="card-paper rounded-2xl p-4 mb-4">
      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <h2 className="text-sm font-bold" style={{ color: "var(--color-ink-800)" }}>
          🎁 既に紹介した方（{items.length}件）
        </h2>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[11px] cursor-pointer" style={{ color: "var(--color-ink-500)" }}>
            <input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(allKeys))} />
            すべて選択
          </label>
          {selected.size > 0 && (
            <button
              onClick={() => { if (confirm(`選択した${selected.size}件を「既に紹介した方」から削除しますか？`)) deleteBulk.mutate([...selected]); }}
              disabled={deleteBulk.isPending}
              className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-full text-white disabled:opacity-50"
              style={{ background: "var(--color-brand)" }}>
              <Trash2 size={11} /> {selected.size}件をまとめて削除
            </button>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {items.map((item) => {
          const key = `${item.myContactId}|${item.candidateId}`;
          return (
            <div key={key}>
              <div className="flex items-center gap-1.5 rounded-xl pl-2 pr-1 py-1" style={{ background: "var(--color-paper-200)" }}>
                <input type="checkbox" checked={selected.has(key)} onChange={() => toggle(key)} />
                <button
                  onClick={() => setExpandedKey((v) => (v === key ? null : key))}
                  onMouseEnter={() => setExpandedKey(key)}
                  className="flex-1 text-left text-xs font-medium px-2 py-1 underline decoration-dotted underline-offset-2 flex items-center gap-1.5"
                  style={{ color: "var(--color-ink-600)" }}>
                  {item.myContactName} <ChevronRight size={11} /> {item.targetMemberEmoji} {item.targetMemberName}さんの{item.kind === "egg" ? "金の卵" : "金のガチョウ"}
                </button>
                <button
                  onClick={() => { if (confirm("この「紹介しました」の登録を削除しますか？")) deleteOne.mutate({ myContactId: item.myContactId, candidateId: item.candidateId }); }}
                  disabled={deleteOne.isPending}
                  className="p-1 rounded-full disabled:opacity-50" style={{ color: "var(--color-ink-400)" }}>
                  <Trash2 size={12} />
                </button>
              </div>
              {expandedKey === key && <div className="mt-1.5"><ContactCardPreview contactId={item.myContactId} /></div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---- 私のご縁 ----

function ForMePanel() {
  const { data: eggsData } = useQuery({ queryKey: ["enishi", "eggs"], queryFn: () => api.get<{ data: GoldenEgg[] }>("/enishi/eggs") });
  const { data: geeseData } = useQuery({ queryKey: ["enishi", "geese"], queryFn: () => api.get<{ data: GoldenGoose[] }>("/enishi/geese") });
  const eggs = eggsData?.data ?? [];
  const geese = geeseData?.data ?? [];

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [maxHop, setMaxHop] = useState<Hop>("2hop");
  // 自分自身の人脈は、いつもは検索対象に含めない（含めたいときだけ、チェックを入れる）
  const [includeOwnContacts, setIncludeOwnContacts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // 検索は裏で実行する。始めたらすぐに戻り、進み具合は画面上部の「検索中」に出る。終わったら通知とメールが届く
  const search = useMutation({
    mutationFn: () => api.post<StartSearchResponse>("/enishi/search/for-me", { targetIds: [...selected], maxHop, includeOwnContacts }),
    onSuccess: () => { setError(null); queryClient.invalidateQueries({ queryKey: SEARCH_JOBS_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "検索を始められませんでした"),
  });

  return (
    <div>
      <AlreadyConnectedSection />

      {eggs.length === 0 && geese.length === 0 ? (
        <div className="card-paper rounded-2xl p-6 text-center">
          <p className="text-sm mb-3" style={{ color: "var(--color-ink-500)" }}>まだ金の卵・金のガチョウが登録されていません。まずは登録してみましょう。</p>
          <Link to="/enishi/register" className="inline-block text-sm font-medium px-4 py-2 rounded-xl text-white" style={{ background: "var(--color-brand)" }}>
            🥚 登録する
          </Link>
        </div>
      ) : (
        <ForMeSearchForm
          eggs={eggs} geese={geese} selected={selected} setSelected={setSelected}
          maxHop={maxHop} setMaxHop={setMaxHop}
          includeOwnContacts={includeOwnContacts} setIncludeOwnContacts={setIncludeOwnContacts}
          error={error} setError={setError} search={search}
        />
      )}

    </div>
  );
}

function ForMeSearchForm({ eggs, geese, selected, setSelected, maxHop, setMaxHop, includeOwnContacts, setIncludeOwnContacts, error, setError, search }: {
  eggs: GoldenEgg[]; geese: GoldenGoose[];
  selected: Set<string>; setSelected: (s: Set<string>) => void;
  maxHop: Hop; setMaxHop: (h: Hop) => void;
  includeOwnContacts: boolean; setIncludeOwnContacts: (v: boolean) => void;
  error: string | null; setError: (e: string | null) => void;
  search: { mutate: () => void; isPending: boolean };
}) {
  const { termEnishi } = useSettings();
  const eggIds = eggs.map((e) => e.id);
  const gooseIds = geese.map((g) => g.id);
  const allIds = [...eggIds, ...gooseIds];
  const toggle = (id: string) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  const sameAs = (ids: string[]) => ids.length > 0 && ids.length === selected.size && ids.every((id) => selected.has(id));
  // グループ内のすべてが選ばれているときは、そのグループをはずす。そうでなければ、そのグループをすべて選ぶ（もう一方のグループの選択は、そのまま）
  const toggleGroup = (ids: string[]) => {
    const next = new Set(selected);
    const allOn = ids.every((id) => next.has(id));
    ids.forEach((id) => (allOn ? next.delete(id) : next.add(id)));
    setSelected(next);
  };
  const quick = (label: string, ids: string[], active: boolean) => (
    <button key={label} type="button" onClick={() => setSelected(new Set(ids))} aria-pressed={active}
      className="text-xs font-medium px-3 py-2 rounded-full"
      style={{
        background: active ? "var(--color-brand)" : "white",
        border: `1px solid ${active ? "var(--color-brand)" : "var(--color-paper-300)"}`,
        color: active ? "white" : "var(--color-ink-700)",
      }}>
      {label}（{ids.length}件）
    </button>
  );
  const group = (title: string, icon: string, items: { id: string; description: string }[], accent: string) => {
    const ids = items.map((i) => i.id);
    const count = ids.filter((id) => selected.has(id)).length;
    return (
      <div className="mb-3">
        <div className="flex items-center justify-between gap-2 mb-1">
          <p className="text-xs font-bold" style={{ color: "var(--color-ink-700)" }}>{icon} {title}（{count}/{items.length}件を選択中）</p>
          <button type="button" onClick={() => toggleGroup(ids)} className="text-[11px] font-medium px-2.5 py-1 rounded-full"
            style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
            {count === items.length ? "この中をすべてはずす" : "この中をすべて選ぶ"}
          </button>
        </div>
        <ul className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--color-paper-300)" }}>
          {items.map((it, i) => {
            const on = selected.has(it.id);
            return (
              <li key={it.id} style={{ borderTop: i === 0 ? "none" : "1px solid var(--color-paper-200)" }}>
                <label className="flex items-start gap-2.5 px-3 py-2.5 cursor-pointer text-sm" style={{ background: on ? accent : "white", color: "var(--color-ink-800)" }}>
                  <input type="checkbox" checked={on} onChange={() => toggle(it.id)} className="mt-1 shrink-0" />
                  <span className="min-w-0 break-words">{it.description}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <div className="card-paper rounded-2xl p-4 mb-4">
      {/* PC（lg以上）: 左=対象の選択（① 長い一覧）／右=次数・検索対象・検索ボタン（固定） */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start">
      <div className="min-w-0">
      <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>① どの{termEnishi}をさがす？（対象の金の卵・金のガチョウ）</h2>
      <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="まとめて選ぶ">
        {quick("すべて", allIds, sameAs(allIds))}
        {eggs.length > 0 && quick("金の卵のすべて", eggIds, sameAs(eggIds))}
        {geese.length > 0 && quick("金のガチョウのすべて", gooseIds, sameAs(gooseIds))}
        {selected.size > 0 && (
          <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-medium px-3 py-2 rounded-full" style={{ color: "var(--color-ink-500)" }}>
            選びなおす（すべてはずす）
          </button>
        )}
      </div>
      <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
        上のボタンでまとめて選べます。下の一覧では、1つずつ選んだり、はずしたりできます（いま{selected.size}件を選択中）。
      </p>
      {eggs.length > 0 && group("金の卵", "🥚", eggs, "var(--color-paper-100)")}
      {geese.length > 0 && group("金のガチョウ", "🪙", geese, "#eef5e6")}
      <div className="mb-4" />
      </div>

      <div className="lg:sticky lg:top-4">
      <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>② 金の卵への到達方法（次数）</h2>
      <HopRadio value={maxHop} onChange={setMaxHop} />

      <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>③ 検索対象</h2>
      <label className="flex items-center gap-2 mb-1 text-sm cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
        <input type="checkbox" checked={includeOwnContacts} onChange={(e) => setIncludeOwnContacts(e.target.checked)} />
        自分自身の人脈も検索対象に含める
      </label>
      <p className="text-xs mb-4 ml-6" style={{ color: "var(--color-ink-500)" }}>いつもは、なかまの人脈だけをさがします。自分の人脈も調べたいときだけ、チェックを入れてください。</p>

      {error && <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>{error}</p>}

      <button onClick={() => selected.size > 0 ? search.mutate() : setError("さがす対象を1つ以上選んでください")}
        disabled={search.isPending}
        className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
        style={{ background: "var(--color-brand)" }}>
        {search.isPending ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} この条件で{termEnishi}をさがす
      </button>
      </div>
      </div>
    </div>
  );
}

// ---- 貢献のご縁 ----

const MAX_TARGET_MEMBERS = 5;
// バックエンド（enishi-search.ts の GIVER_MAX_CONTACTS）と合わせる。人脈が多くても、ふつうは全員を小分けにして照合する。
// この件数を超えるほど多いときだけ、費用の安全弁として、専門分野ごとに公平に抜粋される
const MAX_MY_CONTACTS = 1000;

type Contributor = { id: string; name: string; emoji: string; bgColor: string; eggCount: number; gooseCount: number };

function useMyContactsList(): Contact[] {
  const { data } = useQuery({ queryKey: ["collab", "contacts"], queryFn: () => api.get<{ data: Contact[] }>("/collab/contacts") });
  // 非公開（自分だけ）の人脈は貢献のご縁の検索対象外（バックエンドの検索でも除外している）なので、
  // ここでも除いておく。除かないと、絞り込み件数のプレビューが実際に検索される件数より
  // 大きく（非公開分だけ多く）表示されてしまう。
  return (data?.data ?? []).filter((c) => c.visibility !== "private");
}
function useMySpecialtyOptions(contacts: Contact[]): string[] {
  const values = contacts.map((c) => c.specialty).filter((s): s is string => !!s);
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, "ja"));
}
function useMyRelationshipOptions(contacts: Contact[]): string[] {
  const values = contacts.flatMap((c) => c.relationships);
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, "ja"));
}

type GiverDirection = "to-members" | "from-contacts" | "from-sheets";

/** 貢献のためのご縁：「貢献したい相手を選んでさがす」と「特定の外部人脈が誰に貢献できるかさがす」を選んで、実行する */
function GiverPanel() {
  const { termSheetMemo } = useSettings();
  const [direction, setDirection] = useState<GiverDirection>("to-members");
  const options: { value: GiverDirection; title: string; desc: string }[] = [
    { value: "to-members", title: "貢献したい相手を選んでさがす", desc: "なかま（貢献先）を選んで、あなたの人脈の中で、誰が役に立てそうかをさがします" },
    { value: "from-contacts", title: "特定の外部人脈が誰に貢献できるかさがす", desc: "あなたの外部人脈を選んで、その人が、なかまの誰の役に立てそうかをさがします" },
    { value: "from-sheets", title: `${termSheetMemo}からさがす`, desc: `外部人脈の「${termSheetMemo}」で、紹介できそうなメンバーに挙がっている人を見ます` },
  ];
  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-3 mb-4" role="radiogroup" aria-label="さがし方">
        {options.map((o) => {
          const on = direction === o.value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => setDirection(o.value)}
              className="text-left rounded-2xl p-3 flex gap-3 items-start"
              style={{ border: `1.5px solid ${on ? "var(--color-brand)" : "var(--color-paper-300)"}`, background: on ? "var(--color-paper-100)" : "white" }}>
              <span className="w-4 h-4 rounded-full mt-0.5 shrink-0"
                style={{ border: `2px solid ${on ? "var(--color-brand)" : "var(--color-paper-300)"}`, background: on ? "var(--color-brand)" : "transparent" }} />
              <span>
                <span className="block text-sm font-semibold" style={{ color: "var(--color-ink-800)" }}>{o.title}</span>
                <span className="block text-xs mt-0.5" style={{ color: "var(--color-ink-500)" }}>{o.desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      {direction === "from-sheets" ? <SheetReferralPanel /> : (
        <>
          <AlreadyIntroducedSection />
          {direction === "to-members" ? <GiverToMembersPanel /> : <GiverFromContactsPanel />}
        </>
      )}
    </div>
  );
}

/** 逆向きのさがし方で、いちどに選べる外部人脈の数（バックエンドの MAX_GIVER_REVERSE_CONTACTS と合わせる） */
const MAX_REVERSE_CONTACTS = 20;
/** 人脈の選択リストに、いちどに並べる最大件数（多いときは、検索ボックスで絞り込んでもらう） */
const CONTACT_LIST_LIMIT = 50;

/** 外部人脈の詳しい情報（選ぶときに、どんな人か確かめるための表示。マウスを重ねる・「詳細」を押すと切り替わる） */
function ContactDetailPane({ contact }: { contact: Contact | null }) {
  return (
    <div className="mb-4 p-3 rounded-xl text-xs min-h-[5.5rem] md:max-h-72 md:overflow-y-auto" style={{ background: "white", border: "1px dashed var(--color-paper-300)" }} aria-live="polite">
      <p className="font-semibold mb-1.5" style={{ color: "var(--color-ink-700)" }}>📇 外部人脈の詳しい情報</p>
      {!contact ? (
        <p style={{ color: "var(--color-ink-400)" }}>人脈にマウスを重ねる（スマホは「詳細」を押す）と、ここに詳しく表示されます。</p>
      ) : (
        <div className="space-y-0.5 break-words" style={{ color: "var(--color-ink-700)" }}>
          <p className="font-medium text-sm">{contact.name ?? "（名前なし）"}</p>
          {contact.company && <p>会社：{contact.company}</p>}
          {contact.specialty && <p>専門分野：{contact.specialty}</p>}
          {contact.relationships.length > 0 && <p>関係性：{contact.relationships.join("・")}</p>}
          {contact.note && <p className="whitespace-pre-wrap">備考：{contact.note}</p>}
          {contact.businessSummary && (
            <p className="mt-1.5 pt-1.5 whitespace-pre-wrap" style={{ borderTop: "1px solid var(--color-paper-200)" }}>{contact.businessSummary}</p>
          )}
          {!contact.company && !contact.specialty && !contact.note && !contact.businessSummary && contact.relationships.length === 0 && (
            <p style={{ color: "var(--color-ink-400)" }}>登録されている詳しい情報はありません</p>
          )}
        </div>
      )}
    </div>
  );
}

/** 特定の外部人脈を選んで、その人が、なかまの誰に貢献できそうかをさがす */
function GiverFromContactsPanel() {
  const myContacts = useMyContactsList();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  // マウスを重ねた（スマホは「詳細」を押した・キーボードで移動した）人脈の、詳しい情報を、リストの下に表示する
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = previewId ? myContacts.find((c) => c.id === previewId) ?? null : null;
  const [maxHop, setMaxHop] = useState<Hop>("2hop");
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const byId = useMemo(() => new Map(myContacts.map((c) => [c.id, c])), [myContacts]);
  const matched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return myContacts;
    return myContacts.filter((c) => [c.name, c.company, c.specialty, c.note].some((v) => v?.toLowerCase().includes(needle)));
  }, [myContacts, query]);
  const shown = matched.slice(0, CONTACT_LIST_LIMIT);

  function toggle(id: string) {
    setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_REVERSE_CONTACTS ? prev : [...prev, id]);
  }

  // 検索は裏で実行する。始めたらすぐに戻り、進み具合は画面上部の「検索中」に出る。終わったら通知とメールが届く（結果は検索履歴にも残る）
  const search = useMutation({
    mutationFn: () => api.post<StartSearchResponse>("/enishi/search/giver", { contactIds: selectedIds, maxHop }),
    onSuccess: () => { setError(null); queryClient.invalidateQueries({ queryKey: SEARCH_JOBS_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "検索を始められませんでした"),
  });

  if (myContacts.length === 0) {
    return (
      <div className="card-paper rounded-2xl p-6 text-center">
        <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>まだ外部人脈が登録されていません。まず、外部人脈を登録してください。</p>
      </div>
    );
  }

  return (
    <div className="card-paper rounded-2xl p-4 mb-4">
      <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>
        ① 外部人脈を選ぶ（最大{MAX_REVERSE_CONTACTS}人・{selectedIds.length}/{MAX_REVERSE_CONTACTS}）
      </h2>
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {selectedIds.map((id) => (
            <button key={id} type="button" onClick={() => toggle(id)} aria-label={`${byId.get(id)?.name ?? "人脈"}の選択をはずす`}
              className="text-xs font-medium px-3 py-1.5 rounded-full flex items-center gap-1.5"
              style={{ background: "var(--color-paper-200)", border: "1px solid var(--color-accent)", color: "var(--color-accent)" }}>
              {byId.get(id)?.name ?? "（見つかりません）"} <span aria-hidden>✕</span>
            </button>
          ))}
        </div>
      )}
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="名前・会社名・専門分野で絞り込む"
        className="w-full rounded-xl px-3 py-2 text-sm mb-2" style={{ border: "1px solid var(--color-paper-300)" }} />
      {/* 広い画面では、リストの右に、詳しい情報を並べる（マウスを重ねたまま、見比べられる）。スマホでは、リストの下 */}
      <div className="md:grid md:grid-cols-2 md:gap-3 md:items-start">
      <div>
      <div className="rounded-xl overflow-y-auto max-h-72 mb-1" style={{ border: "1px solid var(--color-paper-300)", background: "white" }}>
        {shown.length === 0 ? (
          <p className="text-xs text-center py-4" style={{ color: "var(--color-ink-400)" }}>あてはまる人脈がありません</p>
        ) : shown.map((c) => {
          const on = selectedIds.includes(c.id);
          const full = !on && selectedIds.length >= MAX_REVERSE_CONTACTS;
          return (
            <div key={c.id} className="flex items-start gap-1" onMouseEnter={() => setPreviewId(c.id)}
              style={{ borderBottom: "1px solid var(--color-paper-200)", background: previewId === c.id ? "var(--color-paper-100)" : undefined }}>
              <label className={`flex-1 min-w-0 flex items-start gap-2.5 pl-3 py-2 cursor-pointer ${full ? "opacity-40" : ""}`}>
                <input type="checkbox" className="mt-1" checked={on} disabled={full} onChange={() => toggle(c.id)} onFocus={() => setPreviewId(c.id)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words" style={{ color: "var(--color-ink-800)" }}>{c.name ?? "（名前なし）"}</span>
                  <span className="block text-xs break-words" style={{ color: "var(--color-ink-500)" }}>
                    {[c.company, c.specialty].filter(Boolean).join(" ／ ") || "（会社・専門分野の登録なし）"}
                  </span>
                </span>
              </label>
              <button type="button" onClick={() => setPreviewId(c.id)} aria-label={`${c.name ?? "人脈"}の詳細を見る`}
                className="shrink-0 text-[11px] px-2 py-1 mr-2 mt-1.5 rounded-full" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                詳細
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-xs mb-2" style={{ color: "var(--color-ink-400)" }}>
        {matched.length > CONTACT_LIST_LIMIT ? `${matched.length}人のうち、先頭の${CONTACT_LIST_LIMIT}人を表示しています。上の欄で絞り込めます。` : `${matched.length}人`}
      </p>
      </div>
      <div className="md:sticky md:top-4"><ContactDetailPane contact={preview} /></div>
      </div>

      <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>② 貢献の届け方（到達方法）</h2>
      <HopRadio value={maxHop} onChange={setMaxHop} />
      <p className="text-xs mb-4" style={{ color: "var(--color-ink-500)" }}>
        なかま全員の金の卵・金のガチョウを対象に、裏で順に検索します。人数が多いと、時間がかかります。
      </p>

      {error && <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>{error}</p>}

      <button
        onClick={() => selectedIds.length > 0 ? search.mutate() : setError("外部人脈を1人以上選んでください")}
        disabled={search.isPending}
        className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
        style={{ background: "var(--color-brand)" }}>
        {search.isPending ? <Loader2 size={16} className="animate-spin" /> : <Gift size={16} />} この人脈が貢献できる相手をさがす
      </button>
    </div>
  );
}

function GiverToMembersPanel() {
  const myContacts = useMyContactsList();
  const specialtyOptions = useMySpecialtyOptions(myContacts);
  const relationshipOptions = useMyRelationshipOptions(myContacts);
  const { data: contributorsData } = useQuery({
    queryKey: ["enishi", "contributors"],
    queryFn: () => api.get<{ data: Contributor[] }>("/enishi/contributors"),
  });
  const contributors = contributorsData?.data ?? [];

  const [targetIds, setTargetIds] = useState<Set<string>>(new Set());
  const [specialties, setSpecialties] = useState<Set<string>>(new Set());
  const [relationships, setRelationships] = useState<Set<string>>(new Set());
  const [freeText, setFreeText] = useState("");
  // 「1次（直接）」のみだと、直接の買い手ではなく供給側（サービス提供者）と判定された人脈が
  // 初期設定では何も表示されなくなってしまうため、「誰かのために探す」検索と同じく
  // 「2次まで」をデフォルトにする（1次のみで絞りたい場合は引き続き画面上で選択できる）
  const [maxHop, setMaxHop] = useState<Hop>("2hop");
  const [error, setError] = useState<string | null>(null);

  // 現在の絞り込み条件（専門分野・関係性・自由記述）に一致する人脈数をその場で計算する
  // （バックエンドの絞り込みロジックと同じ条件。対象の人数を、始める前に知らせるため）
  const matchingContactCount = useMemo(() => {
    let filtered = myContacts;
    if (specialties.size > 0) filtered = filtered.filter((c) => c.specialty && [...specialties].some((s) => c.specialty!.includes(s)));
    if (relationships.size > 0) filtered = filtered.filter((c) => c.relationships.some((r) => relationships.has(r)));
    const needle = freeText.trim().toLowerCase();
    if (needle) filtered = filtered.filter((c) => [c.name, c.company, c.note, c.specialty, c.businessSummary].some((v) => v?.toLowerCase().includes(needle)));
    return filtered.length;
  }, [myContacts, specialties, relationships, freeText]);

  const queryClient = useQueryClient();

  // 検索は裏で実行する。自分の人脈が多くても、すべてを小分けにして照合する。
  // 始めたらすぐに戻り、進み具合は画面上部の「検索中」に出る。終わったら通知とメールが届く（結果は検索履歴にも残る）
  const search = useMutation({
    mutationFn: () => api.post<StartSearchResponse>("/enishi/search/giver", {
      targetMemberIds: [...targetIds],
      specialties: [...specialties], relationships: [...relationships], freeText, maxHop,
    }),
    onSuccess: () => { setError(null); queryClient.invalidateQueries({ queryKey: SEARCH_JOBS_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "検索を始められませんでした"),
  });

  const toggle = (set: Set<string>, setFn: (s: Set<string>) => void, v: string) => {
    const next = new Set(set);
    next.has(v) ? next.delete(v) : next.add(v);
    setFn(next);
  };

  const toggleTarget = (id: string) => {
    setTargetIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); return next; }
      if (next.size >= MAX_TARGET_MEMBERS) return prev;
      next.add(id);
      return next;
    });
  };

  return (
    <div>
      {contributors.length === 0 ? (
        <div className="card-paper rounded-2xl p-6 text-center">
          <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>まだ金の卵・金のガチョウを登録しているなかまがいません。</p>
        </div>
      ) : (
        <div className="card-paper rounded-2xl p-4 mb-4">
          <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>
            ① 貢献先を選ぶ（最大{MAX_TARGET_MEMBERS}名・{targetIds.size}/{MAX_TARGET_MEMBERS}）
          </h2>
          <div className="flex flex-wrap gap-2 mb-4">
            {contributors.map((m) => {
              const isSelected = targetIds.has(m.id);
              const disabled = !isSelected && targetIds.size >= MAX_TARGET_MEMBERS;
              return (
                <button key={m.id} onClick={() => toggleTarget(m.id)} disabled={disabled}
                  className="text-xs font-medium px-3 py-1.5 rounded-full flex items-center gap-1.5 disabled:opacity-40"
                  style={{
                    background: isSelected ? "var(--color-paper-200)" : "white",
                    border: `1px solid ${isSelected ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                    color: isSelected ? "var(--color-accent)" : "var(--color-ink-600)",
                  }}>
                  <span>{m.emoji}</span>
                  <span>{m.name}</span>
                  <span className="opacity-70">🥚{m.eggCount} 🪙{m.gooseCount}</span>
                </button>
              );
            })}
          </div>

          <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>② 使う自分の人脈を絞り込む</h2>
          {specialtyOptions.length > 0 && (
            <>
              <p className="text-xs mb-1.5" style={{ color: "var(--color-ink-500)" }}>専門分野</p>
              <div className="flex flex-wrap gap-2 mb-3">
                <button onClick={() => setSpecialties(new Set())}
                  className="text-xs font-medium px-3 py-1.5 rounded-full"
                  style={{
                    background: specialties.size === 0 ? "var(--color-accent)" : "white",
                    border: `1px solid ${specialties.size === 0 ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                    color: specialties.size === 0 ? "white" : "var(--color-ink-600)",
                  }}>すべて</button>
                {specialtyOptions.map((s) => (
                  <button key={s} onClick={() => toggle(specialties, setSpecialties, s)}
                    className="text-xs font-medium px-3 py-1.5 rounded-full"
                    style={{
                      background: specialties.has(s) ? "var(--color-paper-200)" : "white",
                      border: `1px solid ${specialties.has(s) ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                      color: specialties.has(s) ? "var(--color-accent)" : "var(--color-ink-600)",
                    }}>{s}</button>
                ))}
              </div>
              {specialties.size === 0 && (
                <p className="text-xs mb-3" style={{ color: "var(--color-ink-400)" }}>
                  「すべて」が選択されている間は、専門分野を問わずすべての人脈が検索対象になります
                </p>
              )}
            </>
          )}
          {relationshipOptions.length > 0 && (
            <>
              <p className="text-xs mb-1.5" style={{ color: "var(--color-ink-500)" }}>関係性</p>
              <div className="flex flex-wrap gap-2 mb-3">
                {relationshipOptions.map((r) => (
                  <button key={r} onClick={() => toggle(relationships, setRelationships, r)}
                    className="text-xs font-medium px-3 py-1.5 rounded-full"
                    style={{
                      background: relationships.has(r) ? "var(--color-paper-200)" : "white",
                      border: `1px solid ${relationships.has(r) ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                      color: relationships.has(r) ? "var(--color-accent)" : "var(--color-ink-600)",
                    }}>{r}</button>
                ))}
              </div>
            </>
          )}
          <input value={freeText} onChange={(e) => setFreeText(e.target.value)} placeholder="その他の条件（自由記述・任意）"
            className="w-full rounded-xl px-3 py-2 text-sm mb-2" style={{ border: "1px solid var(--color-paper-300)" }} />

          <p className="text-xs mb-4" style={{ color: matchingContactCount > MAX_MY_CONTACTS ? "var(--color-brand)" : "var(--color-ink-500)" }}>
            この条件で対象になる人脈：{matchingContactCount}件
            {matchingContactCount > MAX_MY_CONTACTS
              ? <span>（{MAX_MY_CONTACTS}件を超えているため、専門分野ごとに公平になるよう一部が抜粋されて検索されます）</span>
              : matchingContactCount > 0 && <span>（すべてを対象に、裏で順に検索します。人数が多いと、時間がかかります）</span>}
          </p>

          <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>③ 貢献の届け方（到達方法）</h2>
          <HopRadio value={maxHop} onChange={setMaxHop} />

          {error && <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>{error}</p>}

          <button
            onClick={() => targetIds.size > 0 ? search.mutate() : setError("貢献先のメンバーを1人以上選んでください")}
            disabled={search.isPending}
            className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ background: "var(--color-brand)" }}>
            {search.isPending ? <Loader2 size={16} className="animate-spin" /> : <Gift size={16} />} この条件で貢献をさがす
          </button>
        </div>
      )}

    </div>
  );
}

// ---- 人脈検索 ----
// 誰かに貢献する・紹介の道筋をさがすものではなく、条件に合う人物を全メンバーの外部人脈から
// 純粋に横断検索する視点。到達方法（次数）の概念はない。

function useContactSearchSpecialtyOptions(): string[] {
  const { data } = useQuery({
    queryKey: ["enishi", "contacts", "specialties"],
    queryFn: () => api.get<{ data: string[] }>("/enishi/contacts/specialties"),
  });
  return data?.data ?? [];
}

// ---- 人脈検索：絞り込みの方法の切り替え（専門分野で絞り込む／メンバーのUSPから絞り込む） ----
function ContactSearchPanel() {
  const [params, setParams] = useSearchParams();
  const filter: "specialty" | "usp" = params.get("filter") === "usp" ? "usp" : "specialty";
  const setFilter = (f: "specialty" | "usp") => {
    const next = new URLSearchParams();
    next.set("mode", "contact-search");
    if (f === "usp") next.set("filter", "usp");
    setParams(next, { replace: true });
  };
  const tabs: { key: "specialty" | "usp"; label: string }[] = [
    { key: "specialty", label: "専門分野で絞り込む" },
    { key: "usp", label: "メンバーのUSPから絞り込む" },
  ];
  return (
    <div>
      <div className="flex gap-1.5 mb-4 flex-wrap">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setFilter(t.key)} className="px-4 py-2 rounded-full text-sm font-medium transition"
            style={{
              background: filter === t.key ? "var(--color-accent)" : "var(--color-paper-200)",
              color: filter === t.key ? "white" : "var(--color-ink-600)",
            }}>
            {t.label}
          </button>
        ))}
      </div>
      {filter === "specialty" ? <ContactSpecialtySearchPanel /> : <UspFilterPanel />}
    </div>
  );
}

// 同じ名前のUSPをまとめるための比較用キー（全角・半角、空白、大文字小文字の違いを無視）
const uspKey = (name: string): string => name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

// ---- メンバーのUSPから絞り込む ----
// ・USPを選ぶと、そのUSPを持つメンバーを「なかま」と同じカードで並べる
// ・「さがしたい人の条件」を書いて検索すると、AIが各メンバーの業種・事業内容・USPの説明を読んで、条件に近いメンバーを探す
//   （USPを選んでいれば、そのUSPを持つメンバーの中から探す）
// 選んだUSP・条件はURLに持つので、メンバーの詳細から「戻る」で戻ってきても、同じ状態で表示される（AI検索の結果もキャッシュされる）。
type MemberSearchResponse = { data: { results: { memberId: string; why: string; score: number; isSelf: boolean }[]; candidateCount: number; aiCallFailed?: boolean; collab?: CollabIdeas | null } };

function UspFilterPanel() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const backTo: MemberBackTarget = { path: `${location.pathname}${location.search}`, label: "人脈検索に戻る" };
  const selectedLabels = params.getAll("usp");
  const selectedKeys = useMemo(() => new Set(selectedLabels.map(uspKey)), [selectedLabels.join("\u0000")]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = params.get("q") ?? "";
  const [text, setText] = useState(query);

  const { data, isLoading, error } = useQuery({
    queryKey: ["members"],
    queryFn: () => api.get<{ data: PublicMember[] }>("/members"),
  });
  const members = data?.data ?? [];
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // USP名ごとに集計（同じ名前はまとめる。表示名は、最も多く使われている表記）
  const usps = useMemo(() => {
    const map = new Map<string, { key: string; variants: Map<string, number>; memberIds: Set<string> }>();
    for (const m of members) {
      for (const sk of m.skills ?? []) {
        const name = sk.name?.trim();
        if (!name) continue;
        const key = uspKey(name);
        const e = map.get(key) ?? { key, variants: new Map<string, number>(), memberIds: new Set<string>() };
        e.variants.set(name, (e.variants.get(name) ?? 0) + 1);
        e.memberIds.add(m.id);
        map.set(key, e);
      }
    }
    return [...map.values()]
      .map((e) => ({ key: e.key, label: [...e.variants.entries()].sort((a, b) => b[1] - a[1])[0][0], count: e.memberIds.size }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ja"));
  }, [members]);

  const updateParams = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    next.set("mode", "contact-search");
    next.set("filter", "usp");
    mutate(next);
    setParams(next, { replace: true });
  };
  const toggle = (label: string) => updateParams((next) => {
    const current = next.getAll("usp");
    next.delete("usp");
    const key = uspKey(label);
    const has = current.some((u) => uspKey(u) === key);
    (has ? current.filter((u) => uspKey(u) !== key) : [...current, label]).forEach((u) => next.append("usp", u));
  });
  const clearUsps = () => updateParams((next) => next.delete("usp"));
  const runSearch = () => { if (text.trim()) updateParams((next) => next.set("q", text.trim())); };
  const clearQuery = () => { setText(""); updateParams((next) => next.delete("q")); };

  // 条件が入力されて検索されたときだけ、AIで探す（同じ条件・同じUSPなら、結果はキャッシュされる）
  const ai = useQuery({
    queryKey: ["enishi", "member-search", [...selectedKeys].sort().join("|"), query],
    queryFn: async () => {
      const res = await api.post<MemberSearchResponse>("/enishi/search/members", { freeText: query, usps: selectedLabels });
      // 検索の履歴が残るので、検索履歴の一覧を最新にする
      qc.invalidateQueries({ queryKey: ["enishi", "history"] });
      return res;
    },
    enabled: query.trim() !== "",
    staleTime: 10 * 60_000,
    retry: false,
  });

  const matched = members.filter((m) => (m.skills ?? []).some((sk) => selectedKeys.has(uspKey(sk.name ?? ""))));
  const aiResults = (ai.data?.data.results ?? []).flatMap((r) => { const m = memberById.get(r.memberId); return m ? [{ member: m, why: r.why, score: r.score, isSelf: r.isSelf }] : []; });

  return (
    <div>
      <div className="card-paper rounded-2xl p-4 mb-4">
        <h2 className="text-sm font-bold mb-1" style={{ color: "var(--color-ink-800)" }}>① USPを選んでください（任意）</h2>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
          選んだUSPを持つメンバーが表示されます（複数選ぶと、どれかを持つメンバーが表示されます）。数字は、そのUSPを持つメンバーの人数です。
        </p>
        {isLoading ? (
          <div className="flex justify-center py-4"><Loader2 size={20} className="animate-spin" style={{ color: "var(--color-brand)" }} /></div>
        ) : error ? (
          <p className="text-xs" style={{ color: "var(--color-brand)" }}>データの取得に失敗しました。しばらくしてからもう一度お試しください。</p>
        ) : usps.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>USPを登録しているメンバーがまだいません。</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {selectedKeys.size > 0 && (
              <button onClick={clearUsps} className="text-xs font-medium px-3 py-1.5 rounded-full" style={{ background: "var(--color-accent)", color: "white" }}>
                選択をクリア
              </button>
            )}
            {usps.map((u) => {
              const on = selectedKeys.has(u.key);
              return (
                <button key={u.key} onClick={() => toggle(u.label)} className="text-xs font-medium px-3 py-1.5 rounded-full"
                  style={{
                    background: on ? "var(--color-paper-200)" : "white",
                    border: `1px solid ${on ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                    color: on ? "var(--color-accent)" : "var(--color-ink-600)",
                  }}>
                  {u.label} <span className="opacity-70">{u.count}</span>
                </button>
              );
            })}
          </div>
        )}

        <h2 className="text-sm font-bold mt-5 mb-1" style={{ color: "var(--color-ink-800)" }}>② さがしたい人の条件（自由記述・任意）</h2>
        <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
          入力して検索すると、AIがメンバーの業種・事業内容・各USPの説明を読んで、条件に近い人を見つけます。{selectedKeys.size > 0 ? "①で選んだUSPを持つメンバーの中からさがします。" : "①でUSPを選ばない場合は、メンバー全員の中からさがします。"}
        </p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
          placeholder="例：広報・PR領域に強く、スタートアップ支援の実績がある人"
          className="w-full rounded-xl px-3 py-2 text-sm mb-2" style={{ border: "1px solid var(--color-paper-300)" }} />
        <div className="flex gap-2">
          <button onClick={runSearch} disabled={!text.trim() || ai.isFetching}
            className="flex-1 py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
            {ai.isFetching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} この条件でメンバーをさがす
          </button>
          {query && (
            <button onClick={clearQuery} className="px-4 rounded-2xl text-sm font-medium" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
              条件をクリア
            </button>
          )}
        </div>
      </div>

      {query ? (
        <>
          {ai.isFetching ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm" style={{ color: "var(--color-ink-500)" }}>
              <Loader2 size={18} className="animate-spin" style={{ color: "var(--color-brand)" }} /> AIがメンバーの情報を読んでさがしています…
            </div>
          ) : ai.isError ? (
            <p className="text-center py-6 text-sm" style={{ color: "var(--color-brand)" }}>
              検索に失敗しました。{ai.error instanceof ApiError ? ai.error.message : "しばらくしてからもう一度お試しください。"}
            </p>
          ) : (
            <>
              <p className="text-xs font-semibold mb-2" style={{ color: "var(--color-ink-600)" }}>
                条件に近いメンバー（{aiResults.length}名）
                {selectedKeys.size > 0 ? `　※選んだUSPを持つ${ai.data?.data.candidateCount ?? 0}名の中から` : ""}
              </p>
              {ai.data?.data.aiCallFailed && (
                <p className="text-xs mb-2 px-3 py-2 rounded-xl" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
                  ※ AIでの検索がうまくいかなかったため、条件の言葉が含まれるメンバーを表示しています。時間をおいてもう一度お試しください。
                </p>
              )}
              {ai.data?.data.collab && <MemberCollabPanel collab={ai.data.data.collab} />}
              <div className="space-y-3">
                {aiResults.length === 0
                  ? <p className="text-center py-6 text-sm" style={{ color: "var(--color-ink-400)" }}>条件に近いメンバーは見つかりませんでした</p>
                  : aiResults.map(({ member, why, score, isSelf }) => (
                    <div key={member.id}>
                      <div className="flex items-center gap-2 mb-1 mx-1">
                        <MemberScoreBadge score={score} />
                        {isSelf && <span className="text-[10px] font-bold px-2 py-0.5 rounded-md" style={{ background: "#e7f0dc", color: "var(--color-success)" }}>👤 あなた自身</span>}
                      </div>
                      <MemberCard member={member} backTo={backTo} />
                      {why && (
                        <p className="text-[11px] mt-1.5 mx-1 rounded-lg px-2.5 py-1.5" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-600)" }}>
                          🔎 <b style={{ color: "var(--color-brand)" }}>なぜこの人？</b> {why}
                        </p>
                      )}
                    </div>
                  ))}
              </div>
            </>
          )}
        </>
      ) : selectedKeys.size > 0 && !isLoading ? (
        <>
          <p className="text-xs font-semibold mb-2" style={{ color: "var(--color-ink-600)" }}>該当するメンバー（{matched.length}名）</p>
          <div className="space-y-3">
            {matched.length === 0
              ? <p className="text-center py-6 text-sm" style={{ color: "var(--color-ink-400)" }}>該当するメンバーはいません</p>
              : matched.map((m) => <MemberCard key={m.id} member={m} backTo={backTo} />)}
          </div>
        </>
      ) : null}
    </div>
  );
}

type ContactSearchScope = "all" | "mine_and_members" | "mine_only" | "others_only" | "specific_members";
type ContactOwner = { id: string; name: string; emoji: string; contactCount: number };

const CONTACT_SEARCH_SCOPE_OPTIONS: { value: ContactSearchScope; title: string; desc: string }[] = [
  { value: "all", title: "すべて", desc: "あなた自身を含むメンバー本人、自分の外部人脈、メンバー全員の外部人脈をまとめてさがします" },
  { value: "mine_and_members", title: "自分の外部人脈 ＋ メンバー全員の外部人脈", desc: "メンバー本人は含めず、外部人脈だけをさがします" },
  { value: "mine_only", title: "自分の外部人脈のみ", desc: "あなたが登録した外部人脈の中からさがします" },
  { value: "others_only", title: "他のメンバー全員の外部人脈", desc: "あなたの人脈は含めず、なかまの外部人脈の中からさがします" },
  { value: "specific_members", title: "特定のメンバーの外部人脈", desc: "選んだメンバーの外部人脈の中からさがします" },
];

function ContactSpecialtySearchPanel() {
  const specialtyOptions = useContactSearchSpecialtyOptions();

  const [specialties, setSpecialties] = useState<Set<string>>(new Set());
  const [freeText, setFreeText] = useState("");
  const [scope, setScope] = useState<ContactSearchScope>("all");
  const [memberIds, setMemberIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: ownersData } = useQuery({
    queryKey: ["enishi", "contact-owners"],
    queryFn: () => api.get<{ data: ContactOwner[] }>("/enishi/contacts/owners"),
    enabled: scope === "specific_members",
  });
  const owners = ownersData?.data ?? [];

  // 検索は裏で実行する。始めたらすぐに戻り、進み具合は画面上部の「検索中」に出る。終わったら通知とメールが届く（結果は検索履歴にも残る）
  const search = useMutation({
    mutationFn: () => api.post<StartSearchResponse>("/enishi/search/contacts", {
      specialties: [...specialties], freeText, scope,
      memberIds: scope === "specific_members" ? [...memberIds] : [],
    }),
    onSuccess: () => { setError(null); queryClient.invalidateQueries({ queryKey: SEARCH_JOBS_KEY }); },
    onError: (e) => setError(e instanceof ApiError ? e.message : "検索を始められませんでした"),
  });

  const toggleSpecialty = (v: string) => {
    setSpecialties((prev) => {
      const next = new Set(prev);
      next.has(v) ? next.delete(v) : next.add(v);
      return next;
    });
  };

  return (
    <div>
      <AlreadyConnectedSection />

      <div className="card-paper rounded-2xl p-4 mb-4">
        <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>① 専門分野で絞り込む</h2>
        {specialtyOptions.length > 0 ? (
          <>
            <div className="flex flex-wrap gap-2 mb-2">
              <button onClick={() => setSpecialties(new Set())}
                className="text-xs font-medium px-3 py-1.5 rounded-full"
                style={{
                  background: specialties.size === 0 ? "var(--color-accent)" : "white",
                  border: `1px solid ${specialties.size === 0 ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                  color: specialties.size === 0 ? "white" : "var(--color-ink-600)",
                }}>すべて</button>
              {specialtyOptions.map((s) => (
                <button key={s} onClick={() => toggleSpecialty(s)}
                  className="text-xs font-medium px-3 py-1.5 rounded-full"
                  style={{
                    background: specialties.has(s) ? "var(--color-paper-200)" : "white",
                    border: `1px solid ${specialties.has(s) ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                    color: specialties.has(s) ? "var(--color-accent)" : "var(--color-ink-600)",
                  }}>{s}</button>
              ))}
            </div>
            {specialties.size === 0 && (
              <p className="text-xs mb-4" style={{ color: "var(--color-ink-400)" }}>
                「すべて」が選択されている間は、専門分野を問わずすべての人脈が検索対象になります
              </p>
            )}
          </>
        ) : (
          <p className="text-xs mb-4" style={{ color: "var(--color-ink-400)" }}>まだ専門分野が登録された外部人脈がありません。</p>
        )}

        <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>② さがしたい人の条件（自由記述）</h2>
        <textarea value={freeText} onChange={(e) => setFreeText(e.target.value)} rows={3}
          placeholder="例：広報・PR領域に強く、スタートアップ支援の実績がある人"
          className="w-full rounded-xl px-3 py-2 text-sm mb-4" style={{ border: "1px solid var(--color-paper-300)" }} />

        <h2 className="text-sm font-bold mb-2" style={{ color: "var(--color-ink-800)" }}>③ 検索対象</h2>
        <div className="space-y-2 mb-4">
          {CONTACT_SEARCH_SCOPE_OPTIONS.map((o) => {
            const active = scope === o.value;
            return (
              <div key={o.value} onClick={() => setScope(o.value)}
                className="rounded-2xl p-3 cursor-pointer flex gap-3"
                style={{ border: `1.5px solid ${active ? "var(--color-brand)" : "var(--color-paper-300)"}`, background: active ? "var(--color-paper-100)" : "white" }}>
                <div className="w-4 h-4 rounded-full mt-0.5 shrink-0" style={{ border: `2px solid ${active ? "var(--color-brand)" : "var(--color-paper-300)"}`, background: active ? "var(--color-brand)" : "transparent" }} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold" style={{ color: "var(--color-ink-800)" }}>{o.title}</div>
                  <div className="text-xs mt-0.5" style={{ color: "var(--color-ink-500)" }}>{o.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
        {scope === "all" && specialties.size > 0 && (
          <p className="text-xs mb-4" style={{ color: "var(--color-ink-400)" }}>
            ※ 専門分野を絞り込んでいる間は、外部人脈の専門分野と、メンバー本人の職種が、選んだ専門分野に合うものが対象になります
          </p>
        )}
        {scope === "specific_members" && (
          <div className="mb-4">
            <p className="text-xs mb-1.5" style={{ color: "var(--color-ink-500)" }}>
              人脈を調べたいメンバーを選んでください（複数選択できます・{memberIds.size}名選択中）
            </p>
            {owners.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>
                {ownersData ? "人脈を公開しているなかまがまだいません。" : "読み込み中…"}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {owners.map((m) => {
                  const on = memberIds.has(m.id);
                  return (
                    <button key={m.id} type="button"
                      onClick={() => setMemberIds((prev) => { const next = new Set(prev); next.has(m.id) ? next.delete(m.id) : next.add(m.id); return next; })}
                      className="text-xs font-medium px-3 py-1.5 rounded-full flex items-center gap-1.5"
                      style={{
                        background: on ? "var(--color-paper-200)" : "white",
                        border: `1px solid ${on ? "var(--color-accent)" : "var(--color-paper-300)"}`,
                        color: on ? "var(--color-accent)" : "var(--color-ink-600)",
                      }}>
                      <span>{m.emoji}</span><span>{m.name}</span><span className="opacity-70">{m.contactCount}件</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {error && <p className="text-xs mb-2" style={{ color: "var(--color-brand)" }}>{error}</p>}

        <button onClick={() => {
            if (!freeText.trim()) return setError("さがしたい人の条件を入力してください");
            if (scope === "specific_members" && memberIds.size === 0) return setError("検索対象にするメンバーを選んでください");
            setError(null);
            search.mutate();
          }}
          disabled={search.isPending}
          className="w-full py-3 rounded-2xl text-sm font-medium text-white flex items-center justify-center gap-2 disabled:opacity-50"
          style={{ background: "var(--color-brand)" }}>
          {search.isPending ? <Loader2 size={16} className="animate-spin" /> : <Users size={16} />} この条件で人脈をさがす
        </button>
      </div>

    </div>
  );
}

// =============================================================
// メンバー詳細画面 + 1to1フロー
// =============================================================
import { useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Handshake, CheckCircle2, Clock, Phone, Mail, MapPin, Building2, Camera, Calendar, ChevronDown } from "lucide-react";
import { ImportCardModal } from "@/screens/oneonone/import-card-modal";
import { PrearrangedRequestModal } from "./_prearranged-request-modal";
import { ReselectScheduleButton } from "../meetings/_reselect-schedule-button";
import { FindCommonSlotButton } from "../meetings/_find-common-slot-button";
import { NormalRequestModal } from "./_normal-request-modal";
import { MemberContactsPanel } from "./_member-contacts-panel";
import { ActivityPostPrompt } from "@/components/activity-post-prompt";
import { GoogleNotConnectedWarning } from "@/components/google-not-connected-warning";
import { AutoSchedulerShareLinkPanel, useAutoSchedulerShareLink } from "@/components/scheduler-share-link-panel";
import { ResponseUrlCopyRow } from "@/screens/meetings/_response-url-copy-row";
import { OneOnOneDmMessage } from "@/components/oneonone-dm-message";
import { api, ApiError } from "@/lib/api";
import { MemberAvatar } from "@/components/member-avatar";
import { PointsSummary } from "@/components/points-summary";
import { ProfileSheetCard } from "@/components/profile-sheet/profile-sheet-card";
import { LinkifiedText } from "@/components/linkified-text";
import { PublicSelfSheetCard } from "@/components/profile-sheet/public-self-sheet-card";
import { SupportTeamBadges } from "@/components/support-team-badges";
import { BigCategoryBadge } from "@/components/big-category-badge";
import { ShowMoreList } from "@/components/show-more-list";
import { previewEggsAndGeese } from "@/lib/show-more-preview";
import { useAuthStore } from "@/stores/auth-store";
import { useSettings } from "@/hooks/use-settings";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateISO, fmtDateTimeFull, fmtTime } from "@/lib/date";
import { buildSkillDescription } from "@shared/types";
import type { PublicMember, Skill, MemberBadge } from "@shared/types";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { useMemoDeleteNote } from "@/hooks/use-oneonone-memos";

type MemberResponse  = { data: PublicMember };
type OnoResponse     = { data: { id: string; status: string; partner?: unknown; myRole?: string; bothCompleted?: boolean } };
type OnoCandidateSlot = { id: string; startAt: number; endAt: number };
type OnoSession = { id: string; status: "pending" | "accepted" | "completed" | "rejected" | "cancelled"; requesterId: string; responderId: string; myRole: string; requesterCompletedAt: number | null; responderCompletedAt: number | null; completedAt: number | null; requesterSchedulerUrl?: string | null; customNote?: string | null; scheduledFor?: number | null; autoTransitionReason?: "pending_timeout" | "candidates_expired" | "date_passed" | null; arrangementMethod?: "public_url" | "candidates"; selectedCandidateSlotId?: string | null; responseUrl?: string | null; candidates?: OnoCandidateSlot[]; customDurationMinutes?: number | null; fixConferenceTypes?: ("google_meet" | "zoom")[] };
type OnoListResponse = { data: OnoSession[] };
type CardImageResponse = { data: { imageDataUrl: string } };
type BadgesResponse = { data: MemberBadge[] };
type HistoryItem = { id: string; delta: number; label: string; detail?: string; createdAt: number };
type MemberHistoryResponse = { data: { totalPoints: number; seasonPoints: number; seasonName: string | null; history: HistoryItem[] } };

// ---- 協働情報（パイロット限定） ----
type CollabGraphNode = { id: string; name: string; emoji: string; bgColor: string };
type CollabGraphEdge = { memberAId: string; memberBId: string; stage: "one" | "seed" | "loose" };
type CollabGraphTeamMember = { id: string; status: "active" | "pending" | "declined" };
type CollabGraphTeam = { id: string; name: string; type: "loose" | "power"; members: CollabGraphTeamMember[] };
type CollabGraphResponse = { data: { nodes: CollabGraphNode[]; edges: CollabGraphEdge[]; teams: CollabGraphTeam[] } };

// ---- 金の卵・金のガチョウ ----
type GoldenEgg = { id: string; description: string; issue: string | null };
type GoldenGoose = { id: string; description: string; contactHypothesis: string | null };
type EnishiMemberResponse = { data: { eggs: GoldenEgg[]; geese: GoldenGoose[] } };

const STATUS_LABEL: Record<string, { label: string; emoji: string; className: string }> = {
  none:    { label: "未交流",   emoji: "🤝", className: "bg-stone-200 text-stone-600 ring-stone-300" },
  digital: { label: "デジタル", emoji: "📱", className: "bg-amber-200 text-amber-900 ring-amber-300" },
  real:    { label: "リアル✕2", emoji: "🃏", className: "bg-rose-500 text-white ring-rose-300" },
  self:    { label: "自分",     emoji: "👤", className: "bg-violet-100 text-violet-700 ring-violet-300" },
};

export function MemberDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // どの画面から開いたか（呼び出し元の画面が渡す）。戻るボタンの表示と戻り先を、呼び出し元に合わせる
  const location = useLocation();
  const from = (location.state as { from?: { path: string; label: string } } | null)?.from;
  const qc = useQueryClient();
  const me = useAuthStore((s) => s.user);
  const { termUsp, termBusinessCommunity } = useSettings();
  const tz = useTimezone();
  const memoNote = useMemoDeleteNote();

  // isSelf はバックエンドの connectionStatus: "self" を使って判定
  // (管理者ログイン時も me.id が admin_id なので ID比較では不一致になるため)
  const isSelfById = me?.id === id;

  const { data, isLoading } = useQuery({
    queryKey: ["member", id],
    queryFn: () => api.get<MemberResponse>(`/members/${id}`),
    enabled: !!id,
  });

  const member = data?.data;
  // バックエンドが connectionStatus: "self" を返すので、それを isSelf として使う
  const isSelf = member ? member.connectionStatus === "self" : isSelfById;

  const { data: onoData } = useQuery({
    queryKey: ["oneonone"],
    queryFn: () => api.get<OnoListResponse>("/oneonone"),
    enabled: !isSelf,
  });

  // 協働情報（所属チーム・協働の芽の相手）
  const { data: collabGraphData } = useQuery({
    queryKey: ["collab", "graph"],
    queryFn: () => api.get<CollabGraphResponse>("/collab/graph"),
    enabled: !!id,
  });
  const collabGraph = collabGraphData?.data;
  const memberTeams = (collabGraph?.teams ?? []).filter(
    (t) => t.members.some((m) => m.id === id && m.status === "active")
  );
  const collabNodeById = new Map((collabGraph?.nodes ?? []).map((n) => [n.id, n]));
  const seedPartners = (collabGraph?.edges ?? [])
    .filter((e) => e.stage === "seed" && (e.memberAId === id || e.memberBId === id))
    .map((e) => collabNodeById.get(e.memberAId === id ? e.memberBId : e.memberAId))
    .filter((n): n is CollabGraphNode => !!n);

  const isUnlockedForCard = !!member && member.connectionStatus !== "none";

  // 金の卵・金のガチョウ概要（本人が登録している場合のみ表示）
  const { data: enishiMemberData } = useQuery({
    queryKey: ["enishi", "member", id],
    queryFn: () => api.get<EnishiMemberResponse>(`/enishi/member/${id}`),
    enabled: !!id && !isSelf,
  });
  const goldenEggs = enishiMemberData?.data.eggs ?? [];
  const goldenGeese = enishiMemberData?.data.geese ?? [];

  const { data: cardImageData } = useQuery({
    queryKey: ["card-image", id],
    queryFn: () => api.get<CardImageResponse>(`/members/${id}/card-image`),
    enabled: !!id && isUnlockedForCard,
    retry: false,
  });

  const { data: badgesData } = useQuery({
    queryKey: ["member-badges", id],
    queryFn: () => api.get<BadgesResponse>(`/members/${id}/badges`),
    enabled: !!id,
  });

  const { data: memberHistoryData } = useQuery({
    queryKey: ["member-history", id],
    queryFn: () => api.get<MemberHistoryResponse>(`/members/${id}/history`),
    enabled: !!id,
  });

  const sessions = onoData?.data ?? [];

  // この相手との最新セッション
  const activeSession = sessions.find(
    (s) =>
      (s.requesterId === id || s.responderId === id) &&
      (s.status === "pending" || s.status === "accepted")
  );

  // 自分の公開スケジュールURL（期限付き。申込ボタン押下後に画面表示するため）
  const { data: shareLinkData } = useAutoSchedulerShareLink();
  const mySchedulerUrl = shareLinkData?.publicUrl ?? null;

  const { data: googleStatusData } = useQuery({
    queryKey: ["scheduler", "google-status"],
    queryFn: () => api.get<{ data: { connected: boolean } }>("/scheduler/oauth/google/status"),
    enabled: !!mySchedulerUrl,
  });

  // 完了押下
  const completeMutation = useMutation({
    mutationFn: (sessionId: string) => api.patch<OnoResponse>(`/oneonone/${sessionId}/complete`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      qc.invalidateQueries({ queryKey: ["member", id] });
      qc.invalidateQueries({ queryKey: ["members"] });
    },
  });

  // 完了取り消し
  const uncompleteMutation = useMutation({
    mutationFn: (sessionId: string) => api.patch(`/oneonone/${sessionId}/uncomplete`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      qc.invalidateQueries({ queryKey: ["ranking", "me"] });
      showToast("完了を取り消しました", true);
    },
    onError: (e: Error) => showToast(e instanceof ApiError ? e.message : "エラーが発生しました", false),
  });

  // キャンセル
  const cancelMutation = useMutation({
    mutationFn: (sessionId: string) => api.patch(`/oneonone/${sessionId}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      showToast("1to1をキャンセルしました", true);
    },
    onError: (e: Error) => showToast(e instanceof ApiError ? e.message : "エラーが発生しました", false),
  });

  // 記録削除
  const deleteMutation = useMutation({
    mutationFn: (sessionId: string) => api.delete(`/oneonone/${sessionId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oneonone"] });
      showToast("記録を削除しました", true);
    },
    onError: (e: Error) => showToast(e instanceof ApiError ? e.message : "エラーが発生しました", false),
  });


  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);
  const [showImportCard, setShowImportCard] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false); // 「獲得ポイント・活動履歴」は、標準では畳んでおく
  const [showPrearranged, setShowPrearranged] = useState(false);
  const [showNormalRequest, setShowNormalRequest] = useState(false);
  const [showPostPrompt, setShowPostPrompt] = useState(false);

  async function handleComplete(sessionId: string) {
    try {
      const res = await completeMutation.mutateAsync(sessionId);
      if (res.data.bothCompleted) {
        showToast("🎉 1to1完了！+1pt 獲得しました！", true);
      } else {
        showToast("✅ あなたの完了を記録しました。相手の確認を待っています", true);
      }
      setShowPostPrompt(true);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : "エラーが発生しました", false);
    }
  }

  function showToast(msg: string, ok: boolean) {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 4000);
  }

  if (isLoading) {
    return (
      <div className="flex justify-center items-center min-h-64">
        <Loader2 size={28} className="animate-spin" style={{ color: "var(--color-brand)" }} />
      </div>
    );
  }
  if (!member) return null;

  const connStatus = member.connectionStatus;
  const badge = STATUS_LABEL[connStatus] ?? STATUS_LABEL.none;
  // "self" も含めて none 以外なら解放済み
  const isUnlocked = connStatus !== "none";

  // この相手との完了・キャンセル・拒否済みセッション一覧
  const pastSessions = sessions.filter(
    (s) =>
      (s.requesterId === id || s.responderId === id) &&
      (s.status === "completed" || s.status === "cancelled" || s.status === "rejected")
  );

  // 自分がこのセッションで完了押下済みか
  const myRole = activeSession?.myRole;
  const alreadyCompleted = myRole === "requester"
    ? !!activeSession?.requesterCompletedAt
    : !!activeSession?.responderCompletedAt;

  return (
    <div className="px-4 py-6 pb-24 max-w-xl mx-auto lg:max-w-none">
      {/* 戻るボタン */}
      <button
        onClick={() => (from ? navigate(from.path) : navigate(-1))}
        className="flex items-center gap-1 text-sm mb-5"
        style={{ color: "var(--color-ink-500)" }}
      >
        <ArrowLeft size={16} /> {from?.label ?? "なかま一覧に戻る"}
      </button>

      {/* PC（lg以上）: 左=プロフィール・1to1の操作・履歴／右=スキル・協働・バッジなど。スマホは今まで通り縦並び */}
      <div className="lg:grid lg:grid-cols-[360px_1fr] lg:grid-rows-[auto_auto_1fr] lg:gap-x-6 lg:items-start">
      <div className="lg:col-start-1 lg:row-start-1">
      {/* プロフィールカード */}
      <div className="card-paper rounded-3xl p-6 mb-4">
        <div className="flex items-start gap-4">
          <MemberAvatar
            memberId={member.id}
            emoji={member.emoji}
            bgColor={member.bgColor}
            avatarImageKey={member.avatarImageKey}
            size="xl"
            rounded="rounded-2xl"
          />
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-semibold" style={{ fontFamily: "var(--font-klee)" }}>
                {member.name}
              </h1>
              <span className={`text-xs px-2.5 py-1 rounded-full ring-1 font-medium ${badge.className}`}>
                {badge.emoji} {badge.label}
              </span>
            </div>
            <p className="text-sm mt-0.5" style={{ color: "var(--color-ink-500)" }}>
              {member.furigana}
            </p>
            <p className="text-sm font-medium mt-1" style={{ color: "var(--color-ink-600)" }}>
              {member.category}
            </p>
            {member.bigCategory && <div className="mt-1.5"><BigCategoryBadge category={member.bigCategory} /></div>}
            <SupportTeamBadges teams={member.supportTeams} className="mt-1.5" />
            {member.businessCommunityJoinedDate && (
              <p className="text-xs mt-1 flex items-center gap-1" style={{ color: "var(--color-ink-400)" }}>
                <Calendar size={12} />
                {termBusinessCommunity}入会日：{fmtJoinedDate(member.businessCommunityJoinedDate)}
              </p>
            )}
          </div>
        </div>

        {/* 事業内容 */}
        <LinkifiedText text={member.businessDescription} newTab className="mt-4 text-sm leading-relaxed" style={{ color: "var(--color-ink-700)" }} />

        {/* 名刺情報（1to1後に解放） */}
        {isUnlocked ? (
          <div className="mt-4 space-y-2">
            {member.company && (
              <InfoRow icon={<Building2 size={14} />} text={`${member.company}${member.role ? ` / ${member.role}` : ""}`} />
            )}
            {member.email && <InfoRow icon={<Mail size={14} />} text={member.email} />}
            {member.phone && <InfoRow icon={<Phone size={14} />} text={member.phone} />}
            {member.address && <InfoRow icon={<MapPin size={14} />} text={member.address} />}
          </div>
        ) : (
          <div className="mt-4 rounded-xl p-3 flex items-center gap-2"
            style={{ background: "var(--color-paper-200)" }}>
            <span className="text-lg">🔒</span>
            <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
              1to1を完了すると会社名・連絡先が表示されます
            </p>
          </div>
        )}
      </div>

      </div>
      {/* 本人が公開している、自分の略歴・GAINS・1to1シート（本人が「メンバーに公開」にしているときだけ出る）。
          表が縦に長いので、PCでは2列のあとに横いっぱいの幅で置く（スマホはプロフィールのすぐ下） */}
      <div className="min-w-0 mb-4 lg:mb-0 lg:mt-4 lg:col-span-2 lg:row-start-5 empty:hidden"><PublicSelfSheetCard memberId={member.id} memberName={member.name} /></div>
      {/* もらった資料（略歴シート・GAINSシートなど）のメモ。登録した本人だけが見られる。
          長くなるので、PCでは上の2列の下に横幅いっぱいで置いて、中の項目を2列に並べる（スマホの並び順は変わらない） */}
      {!isSelf && <div className="min-w-0 mb-4 lg:mb-0 lg:mt-4 lg:col-span-2 lg:row-start-4"><ProfileSheetCard type="member" subjectId={member.id} subjectName={member.name} /></div>}
      <div className="min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-3">

      {/* 協働情報 */}
      {(memberTeams.length > 0 || seedPartners.length > 0) && (
        <div className="card-paper rounded-3xl p-5 mb-4">
          <h2 className="text-base font-semibold mb-3" style={{ fontFamily: "var(--font-klee)" }}>🤝 協働の状況</h2>
          {memberTeams.length > 0 && (
            <div className="mb-3">
              <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-500)" }}>所属している協働チーム</p>
              <div className="flex flex-wrap gap-1.5">
                {memberTeams.map((t) => (
                  <span key={t.id} className="text-xs px-2.5 py-1 rounded-full font-medium"
                    style={{
                      background: t.type === "power" ? "rgba(212,160,59,0.15)" : "rgba(90,140,92,0.12)",
                      color: t.type === "power" ? "var(--color-accent)" : "var(--color-success)",
                    }}>
                    {t.type === "power" ? "⚡" : "🌿"} {t.name}
                  </span>
                ))}
              </div>
            </div>
          )}
          {seedPartners.length > 0 && (
            <div>
              <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-500)" }}>🌱 協働の芽がある相手</p>
              <div className="flex flex-wrap gap-1.5">
                {seedPartners.map((n) => (
                  <span key={n.id} className="text-xs px-2.5 py-1 rounded-full"
                    style={{ background: "rgba(212,160,59,0.1)", color: "var(--color-ink-700)" }}>
                    {n.emoji} {n.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* リアルカード（撮影画像） */}
      {!isSelf && (
        <div className="card-paper rounded-3xl p-5 mb-4">
          <h2 className="text-base font-semibold mb-3" style={{ fontFamily: "var(--font-klee)" }}>🃏 リアルカード</h2>
          {isUnlocked ? (
            cardImageData?.data?.imageDataUrl ? (
              <div className="rounded-2xl overflow-hidden border" style={{ borderColor: "var(--color-paper-300)" }}>
                <img src={cardImageData.data.imageDataUrl} alt={`${member.name}のカード`} className="w-full object-contain max-h-72" />
              </div>
            ) : (
              <p className="text-sm" style={{ color: "var(--color-ink-400)" }}>カード画像はまだ登録されていません</p>
            )
          ) : (
            <div className="rounded-xl p-3 flex items-center gap-2"
              style={{ background: "var(--color-paper-200)" }}>
              <span className="text-lg">🔒</span>
              <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                1to1を完了するとカード画像が見られます
              </p>
            </div>
          )}
        </div>
      )}

      {/* スキルカード */}
      <div className="card-paper rounded-3xl p-5 mb-4">
        <h2 className="text-base font-semibold mb-3" style={{ fontFamily: "var(--font-klee)" }}>
          ✨ {termUsp}
        </h2>
        <ShowMoreList unit="つ" limit={1} className="space-y-3"
          items={member.skills.map((skill: Skill) => <SkillRow key={skill.name} skill={skill} />)} />
      </div>

      {/* 金の卵・金のガチョウ概要（本人が登録している場合のみ） */}
      {(goldenEggs.length > 0 || goldenGeese.length > 0) && (
        <div className="card-paper rounded-3xl p-5 mb-4">
          <h2 className="text-base font-semibold mb-3" style={{ fontFamily: "var(--font-klee)" }}>🥚 金の卵・🪙 金のガチョウ</h2>
          <ShowMoreList preview={previewEggsAndGeese(goldenEggs.length, goldenGeese.length)}
            items={[
              ...goldenEggs.map((e) => (
                <div key={e.id} className="text-xs px-3 py-2 rounded-xl leading-relaxed"
                  style={{ background: "var(--color-paper-100)", color: "var(--color-ink-700)" }}>
                  <p className="line-clamp-2">🥚 {e.description}</p>
                  {e.issue && <p className="mt-1" style={{ color: "var(--color-ink-500)" }}>課題: {e.issue}</p>}
                </div>
              )),
              ...goldenGeese.map((g) => (
                <div key={g.id} className="text-xs px-3 py-2 rounded-xl leading-relaxed"
                  style={{ background: "var(--color-paper-100)", color: "var(--color-ink-700)" }}>
                  <p className="line-clamp-2">🪙 {g.description}</p>
                  {g.contactHypothesis && <p className="mt-1" style={{ color: "var(--color-ink-500)" }}>接点仮説: {g.contactHypothesis}</p>}
                </div>
              )),
            ]} />
        </div>
      )}

      {/* バッジ */}
      {badgesData && badgesData.data.length > 0 && (
        <div className="card-paper rounded-3xl p-5 mb-4">
          <h2 className="text-base font-semibold mb-3" style={{ fontFamily: "var(--font-klee)" }}>🏅 獲得バッジ</h2>
          <div className="flex flex-wrap gap-2">
            {badgesData.data.map((mb) => (
              <div key={mb.id} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm"
                style={{ background: "var(--color-paper-200)" }} title={mb.badge.description}>
                <span>{mb.badge.emoji}</span>
                <span style={{ color: "var(--color-ink-700)" }}>{mb.badge.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      </div>
      <div className="lg:col-start-1 lg:row-start-2">
      {/* 1to1 アクションブロック（自分のページ以外） */}
      {!isSelf && (
        <div className="card-paper rounded-3xl p-5">
          <h2 className="text-base font-semibold mb-3" style={{ fontFamily: "var(--font-klee)" }}>
            🤝 1to1
          </h2>

          {/* リアルカードを持っている → カード画像から直接登録（申し込み不要） */}
          {connStatus !== "real" && (
            <button
              onClick={() => setShowImportCard(true)}
              className="w-full flex items-center justify-center gap-2 rounded-2xl py-3 font-medium text-sm transition mb-3"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)", border: "1.5px solid var(--color-paper-300)" }}
            >
              <Camera size={16} />
              🃏 カード画像から登録する（リアルカード交換済みの場合）
            </button>
          )}

          {connStatus === "real" && (
            <div className="rounded-xl p-3 mb-3 text-sm flex items-center gap-2"
              style={{ background: "rgba(90,140,92,0.1)", color: "var(--color-success)" }}>
              <CheckCircle2 size={16} /> リアルカード取得済み ✨
            </div>
          )}

          {/* 申込ボタン（進行中の1to1があっても、別日時でさらに申し込める） */}
          <div className={activeSession ? "mt-4 pt-4" : undefined} style={activeSession ? { borderTop: "1px solid var(--color-paper-300)" } : undefined}>
            {activeSession ? (
              <p className="text-xs mb-3 px-1" style={{ color: "var(--color-ink-500)" }}>
                別の日時でもう一度、{member.name}さんに1to1を申し込むこともできます。
              </p>
            ) : pastSessions.length > 0 ? (
              <p className="text-xs mb-3 px-1" style={{ color: "var(--color-ink-500)" }}>
                過去に {pastSessions.length} 回の1to1を実施済みです。何度でも申し込めます。
              </p>
            ) : null}
            <button
              onClick={() => setShowNormalRequest(true)}
              className="w-full flex items-center justify-center gap-2 rounded-2xl py-3 font-medium text-sm transition"
              style={{ background: "var(--color-brand)", color: "white" }}
            >
              <Handshake size={16} /> 1to1を申し込む
            </button>
            <button
              onClick={() => setShowPrearranged(true)}
              className="w-full mt-2 flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-medium transition"
              style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}
            >
              📅 すでに日程調整済み？日時を指定して申し込む
            </button>
            <p className="text-xs mt-1.5 px-3 py-2 rounded-xl" style={{ background: "rgba(212,160,59,0.12)", color: "var(--color-ink-600)" }}>
              💡 相手の回答を待たずに、あなたが日時とZoom等の会議URLをその場で発行して申し込みたい場合は、こちらをご利用ください。
            </p>
          </div>

          {/* 進行中の1to1の日程（日時が決まっていれば再調整、未定なら二人の空き時間から決定） */}
          {activeSession && (activeSession.status === "pending" || activeSession.status === "accepted") && !activeSession.requesterCompletedAt && !activeSession.responderCompletedAt && (
            <div className="mb-2">
              {activeSession.scheduledFor ? (
                <div className="rounded-xl p-3" style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.2)" }}>
                  <p className="text-xs font-medium" style={{ color: "var(--color-success)" }}>📅 日程確定: {fmtDateTimeFull(activeSession.scheduledFor, tz)}</p>
                  <ReselectScheduleButton sessionId={activeSession.id} partnerName={member.name} className="mt-2" />
                </div>
              ) : (
                <FindCommonSlotButton session={{ ...activeSession, myRole: activeSession.myRole, partner: { id: member.id, name: member.name } }} />
              )}
            </div>
          )}

          {/* 申込中（相手待ち） */}
          {activeSession?.status === "pending" && myRole === "requester" && (
            <div className="space-y-2">
              <div className="rounded-xl p-3 text-sm flex items-center gap-2"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                <Clock size={16} /> 相手の承諾を待っています...
              </div>

              {/* 自分の公開スケジュールURL（期限付き・メールが届きにくい場合の代替共有用。日程指定済みの申込では不要なので出さない。
                  候補日提示方式の申込には使わない方式のため、その場合はここではなく下の候補日ブロックを表示する） */}
              {activeSession.arrangementMethod !== "candidates" && !activeSession.scheduledFor && mySchedulerUrl && googleStatusData && !googleStatusData.data.connected && (
                <GoogleNotConnectedWarning />
              )}
              {activeSession.arrangementMethod !== "candidates" && !activeSession.scheduledFor && (
                <div className="rounded-xl p-3" style={{ background: "rgba(90,140,92,0.08)", border: "1px solid rgba(90,140,92,0.2)" }}>
                  <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-success)" }}>
                    📅 あなたの予約URL（{member.name}さんに直接共有できます）
                  </p>
                  <AutoSchedulerShareLinkPanel />
                  <p className="text-xs mt-1.5" style={{ color: "var(--color-ink-500)" }}>
                    メールが届きにくい場合は、このURLをLINEなどで直接送ってください
                  </p>
                  {activeSession.requesterSchedulerUrl && (
                    <div className="mt-2 pt-2" style={{ borderTop: "1px solid rgba(90,140,92,0.2)" }}>
                      <OneOnOneDmMessage partnerName={member.name} url={activeSession.requesterSchedulerUrl} note={activeSession.customNote} />
                    </div>
                  )}
                </div>
              )}

              {/* 候補日提示方式：まだ相手が選んでいない場合、提示した候補日と回答用URLを確認できるようにする */}
              {activeSession.arrangementMethod === "candidates" && !activeSession.selectedCandidateSlotId && (
                <div className="rounded-xl p-3" style={{ background: "var(--color-paper-200)" }}>
                  <p className="text-xs font-medium mb-1.5" style={{ color: "var(--color-ink-600)" }}>
                    🗓 提示した候補日（{member.name}さんの選択待ち）
                  </p>
                  <div className="space-y-1">
                    {(activeSession.candidates ?? []).map((c) => (
                      <p key={c.id} className="text-xs" style={{ color: "var(--color-ink-500)" }}>
                        ・{fmtDateTimeFull(c.startAt, tz)}〜{fmtTime(c.endAt, tz)}
                      </p>
                    ))}
                  </div>
                  {activeSession.responseUrl && <ResponseUrlCopyRow url={activeSession.responseUrl} partnerName={member.name} note={activeSession.customNote} />}
                </div>
              )}

              <button
                onClick={() => cancelMutation.mutate(activeSession.id)}
                disabled={cancelMutation.isPending}
                className="w-full py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
                style={{ background: "transparent", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}
              >
                {cancelMutation.isPending ? <Loader2 size={12} className="animate-spin inline mr-1" /> : null}
                申込をキャンセルする
              </button>
            </div>
          )}

          {/* 完了ボタン */}
          {(activeSession?.status === "accepted" || activeSession?.status === "pending") && !alreadyCompleted && (
            <button
              onClick={() => handleComplete(activeSession.id)}
              disabled={completeMutation.isPending}
              className="w-full flex items-center justify-center gap-2 rounded-2xl py-3 font-medium text-sm transition disabled:opacity-50"
              style={{ background: "var(--color-success)", color: "white" }}
            >
              {completeMutation.isPending
                ? <><Loader2 size={16} className="animate-spin" /> 記録中...</>
                : <><CheckCircle2 size={16} /> 1to1完了！</>
              }
            </button>
          )}

          {/* 承諾済みでキャンセル可 */}
          {activeSession?.status === "accepted" && !alreadyCompleted && (
            <button
              onClick={() => cancelMutation.mutate(activeSession.id)}
              disabled={cancelMutation.isPending}
              className="w-full mt-2 py-2 rounded-2xl text-xs font-medium disabled:opacity-50"
              style={{ background: "transparent", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}
            >
              {cancelMutation.isPending ? <Loader2 size={12} className="animate-spin inline mr-1" /> : null}
              この1to1をキャンセルする
            </button>
          )}

          {/* 完了押下済み（相手待ち）→ 取り消しボタン付き */}
          {activeSession && alreadyCompleted && (
            <div className="space-y-2">
              <div className="rounded-xl p-3 text-sm flex items-center gap-2"
                style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>
                <Clock size={16} /> あなたは完了済み。相手の確認を待っています
              </div>
              <button
                onClick={() => uncompleteMutation.mutate(activeSession.id)}
                disabled={uncompleteMutation.isPending}
                className="w-full py-2 rounded-2xl text-xs font-medium transition disabled:opacity-50"
                style={{ background: "transparent", color: "var(--color-ink-400)", border: "1px solid var(--color-paper-300)" }}
              >
                {uncompleteMutation.isPending ? <Loader2 size={12} className="animate-spin inline mr-1" /> : null}
                完了を取り消す
              </button>
            </div>
          )}

          {activeSession && <OneOnOneMemo kind="session" refId={activeSession.id} className="mt-3" />}

          {/* 過去の1to1履歴（1to1メモも、ここに残る） */}
          {pastSessions.length > 0 && (
            <div className="mt-4 pt-4" style={{ borderTop: "1px solid var(--color-paper-300)" }}>
              <p className="text-xs font-semibold mb-2" style={{ color: "var(--color-ink-500)" }}>📋 1to1履歴</p>
              <div className="space-y-1.5">
                {pastSessions.map((s) => (
                  <div key={s.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs px-1 gap-2">
                    {s.status === "completed" && s.autoTransitionReason === "date_passed" ? (
                      <span style={{ color: "var(--color-success)" }}>
                        <CheckCircle2 size={12} className="inline mr-1" />自動完了（実施日から1週間経過）
                      </span>
                    ) : s.status === "completed" ? (
                      <span style={{ color: "var(--color-success)" }}>
                        <CheckCircle2 size={12} className="inline mr-1" />完了
                      </span>
                    ) : s.status === "cancelled" && s.autoTransitionReason === "pending_timeout" ? (
                      <span style={{ color: "var(--color-ink-400)" }}>自動キャンセル（1週間未回答）</span>
                    ) : s.status === "cancelled" && s.autoTransitionReason === "candidates_expired" ? (
                      <span style={{ color: "var(--color-ink-400)" }}>自動キャンセル（候補日が過ぎたため）</span>
                    ) : s.status === "cancelled" ? (
                      <span style={{ color: "var(--color-ink-400)" }}>キャンセル</span>
                    ) : (
                      <span style={{ color: "var(--color-ink-400)" }}>辞退</span>
                    )}
                    <span className="flex-1 text-right" style={{ color: "var(--color-ink-400)" }}>
                      {s.completedAt ? fmtDateISO(s.completedAt, tz) : ""}
                    </span>
                    <div className="flex gap-2 shrink-0">
                      {s.status === "completed" && (
                        <button
                          onClick={() => uncompleteMutation.mutate(s.id)}
                          disabled={uncompleteMutation.isPending}
                          className="text-xs underline disabled:opacity-50"
                          style={{ color: "var(--color-ink-400)" }}
                        >
                          取り消す
                        </button>
                      )}
                      <button
                        onClick={() => {
                          const note = memoNote("session", s.id);
                          if (!note || confirm(`この1to1記録を削除しますか？${note}`)) deleteMutation.mutate(s.id);
                        }}
                        disabled={deleteMutation.isPending}
                        className="text-xs underline disabled:opacity-50"
                        style={{ color: "var(--color-ink-400)" }}
                      >
                        削除
                      </button>
                    </div>
                  </div>
                  <OneOnOneMemo kind="session" refId={s.id} className="px-1" />
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      )}

      </div>
      <div className="min-w-0 lg:col-start-1 lg:row-start-3">
      {/* ポイント・活動履歴 */}
      {memberHistoryData?.data && (
        <div className="card-paper rounded-2xl p-4">
          <button type="button" onClick={() => setHistoryOpen((v) => !v)} aria-expanded={historyOpen} aria-controls="member-history-body"
            className={`w-full flex items-center gap-2 text-left ${historyOpen ? "mb-3" : ""}`}>
            <span className="text-lg">⭐️</span>
            <h3 className="text-sm font-semibold flex-1 min-w-0" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-700)" }}>
              獲得ポイント・活動履歴
            </h3>
            <span className="text-xs shrink-0" style={{ color: "var(--color-ink-400)" }}>{historyOpen ? "たたむ" : "ひらく"}</span>
            <ChevronDown size={16} className={`shrink-0 transition-transform ${historyOpen ? "rotate-180" : ""}`} style={{ color: "var(--color-ink-400)" }} />
          </button>
          <div id="member-history-body" hidden={!historyOpen}>
          <div className="mb-3">
            <PointsSummary
              seasonPoints={memberHistoryData.data.seasonPoints}
              seasonName={memberHistoryData.data.seasonName}
              totalPoints={memberHistoryData.data.totalPoints}
            />
          </div>
          {memberHistoryData.data.history.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--color-ink-400)" }}>まだ活動記録がありません</p>
          ) : (
            <div className="space-y-1.5">
              {memberHistoryData.data.history.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium leading-snug" style={{ color: "var(--color-ink-700)" }}>{item.label}</p>
                    {item.detail && (
                      <p className="text-xs leading-snug" style={{ color: "var(--color-ink-500)" }}>{item.detail}</p>
                    )}
                    <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-400)" }}>
                      {fmtDateISO(item.createdAt, tz)}
                    </p>
                  </div>
                  <span className="text-sm font-bold shrink-0 ml-2" style={{ color: item.delta >= 0 ? "var(--color-accent)" : "var(--color-brand)" }}>
                    {item.delta >= 0 ? "+" : ""}{item.delta}pt
                  </span>
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      )}

      </div>
      </div>

      {/* この人が登録した外部人脈の検索（登録がある場合のみ表示） */}
      {member && <MemberContactsPanel memberId={member.id} />}

      {/* トースト通知 */}
      {toast && (
        <div
          className="fixed bottom-24 left-4 right-4 rounded-2xl px-4 py-3 text-sm font-medium shadow-lg transition-all z-50"
          style={{
            background: toast.ok ? "var(--color-success)" : "#dc2626",
            color: "white",
            maxWidth: "480px",
            margin: "0 auto",
          }}
        >
          {toast.msg}
        </div>
      )}

      {/* カード画像から登録モーダル */}
      {showImportCard && (
        <ImportCardModal
          onClose={() => {
            setShowImportCard(false);
            qc.invalidateQueries({ queryKey: ["member", id] });
          }}
          targetMember={{
            id: member.id,
            name: member.name,
            emoji: member.emoji,
            bgColor: member.bgColor,
            category: member.category ?? "",
            businessDescription: member.businessDescription,
            connectionStatus: connStatus === "self" || connStatus === "none" || connStatus === "digital" || connStatus === "real"
              ? (connStatus as "none" | "digital" | "real")
              : "none",
          }}
        />
      )}

      {/* 1to1を申し込むモーダル（通常：相手が予約ページで日時を選ぶ方式） */}
      {showNormalRequest && member && (
        <NormalRequestModal
          responderId={member.id}
          responderName={member.name}
          onClose={() => setShowNormalRequest(false)}
          onSuccess={() => {
            setShowNormalRequest(false);
            showToast("1to1を申し込みました！🎉", true);
          }}
        />
      )}

      {/* 日程を指定して申し込むモーダル */}
      {showPrearranged && member && (
        <PrearrangedRequestModal
          responderId={member.id}
          responderName={member.name}
          onClose={() => setShowPrearranged(false)}
          onSuccess={() => {
            setShowPrearranged(false);
            showToast("1to1を申し込みました！🎉", true);
          }}
        />
      )}

      {/* 1to1完了時：活動タイムラインへの投稿を促すプロンプト（パイロット限定） */}
      {showPostPrompt && member && (
        <ActivityPostPrompt
          title={`🎉 ${member.name}さんとの1to1、お疲れさまでした！`}
          description="協働マップの活動タイムラインに、今日の1to1について残しませんか？"
          contextType="link"
          partnerId={member.id}
          suggestedBody={`${member.name}さんと1to1をしました！`}
          onClose={() => setShowPostPrompt(false)}
        />
      )}
    </div>
  );
}

function SkillRow({ skill }: { skill: Skill }) {
  return (
    <div className="flex items-start gap-3">
      <span
        className={`text-xs px-2.5 py-1 rounded-full ring-1 font-medium shrink-0 ${skill.color}`}
      >
        {skill.emoji} {skill.name}
      </span>
      <p className="text-xs leading-relaxed pt-0.5" style={{ color: "var(--color-ink-600)" }}>
        {buildSkillDescription(skill)}
      </p>
    </div>
  );
}

// "YYYY-MM-DD" → "2023年4月1日"（日にちは正確でなくてもよい設定のため、タイムゾーン変換はせず文字列のまま解釈する）
function fmtJoinedDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-");
  if (!y || !m || !d) return dateStr;
  return `${y}年${Number(m)}月${Number(d)}日`;
}

function InfoRow({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-2 text-sm" style={{ color: "var(--color-ink-600)" }}>
      <span style={{ color: "var(--color-ink-400)" }}>{icon}</span>
      {text}
    </div>
  );
}

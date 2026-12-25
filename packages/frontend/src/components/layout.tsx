// =============================================================
// レイアウト — タブバー（モバイル）+ サイドバー（PC）
// 1to1 通知バッジ付き
// =============================================================
import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Home, Users, ScrollText, Trophy, User, Calendar, Handshake, Sparkles, Lock, BookOpen, Bell, Settings, TrafficCone, GraduationCap, Compass } from "lucide-react";
import { useSettings } from "@/hooks/use-settings";
import { InfoTooltip } from "@/components/info-tooltip";
import { useOneOnOneSessions, filterActionableOneOnOne, filterInFlightOneOnOneForBadge } from "@/hooks/use-oneonone-status";
import { useMeetingAlerts } from "@/hooks/use-meeting-alerts";
import { useCollabAlerts, useCollabReactionNotificationCount } from "@/hooks/use-collab-alerts";
import { useGuestFollowups, usePendingExternalOneOnOneCount } from "@/hooks/use-guest-followups";
import { useAuthStore, isApprovedMember } from "@/stores/auth-store";
import { useBroadcastNotifications } from "@/hooks/use-broadcast-notifications";
import { useActionItems } from "@/hooks/use-action-items";
import { useLiveUpdates } from "@/hooks/use-live-updates";
import { LiveToast } from "@/components/live-toast";
import { api } from "@/lib/api";

// 承認待ち（ゲスト）状態のメンバーには使わせない画面（ナビ自体を非活性表示にする）
const GUEST_RESTRICTED_PATHS = new Set(["/members", "/compass", "/collab", "/enishi", "/quests", "/ranking", "/reports/stats", "/reports/training"]);

/** アプリ設定からタイトルを取得して <title> に反映するフック（公開エンドポイント使用） */
function useAppTitle() {
  const settings = useSettings();
  useEffect(() => {
    document.title = settings.appTitle;
  }, [settings.appTitle]);
}

/** ホームタブの通知バッジ数（対応が必要な1to1＋協働のリアクションメッセージ通知＋外部ゲスト1to1の人脈登録待ち。ホーム画面の表示内容と一致させる） */
function usePendingCount() {
  const { data } = useOneOnOneSessions();
  const reactionCount = useCollabReactionNotificationCount();
  const { data: guestFollowups } = useGuestFollowups();
  return filterActionableOneOnOne(data?.data ?? []).length + reactionCount + (guestFollowups?.data.length ?? 0);
}

/**
 * ミーティングタブの通知バッジ数
 * = 通常ミーティング（日程回答待ち + 未読お知らせ + 出席確認待ち）+ 進行中の1to1申込 + 未決着の外部ゲスト1to1
 * （実施前の「進行中（完了待ち）」も含む。メンバー同士の1to1と同じく実施日時を問わず件数計上する）
 * ミーティング画面側の「通常ミーティング」「1to1ミーティング」タブの件数と一致させる
 */
function useMeetingPendingCount() {
  const meetingAlerts = useMeetingAlerts();
  const { data } = useOneOnOneSessions();
  const inFlightOneOnOne = filterInFlightOneOnOneForBadge(data?.data ?? []).length;
  const pendingExternal = usePendingExternalOneOnOneCount();
  return meetingAlerts.count + inFlightOneOnOne + pendingExternal;
}

// 画面の閲覧を記録する対象（メニュー単位）。管理画面の「利用状況」の「情報参照」件数に使う
const VIEW_SCREEN_BY_SEGMENT: Record<string, string> = {
  home: "home", members: "members", compass: "compass", collab: "collab", enishi: "enishi", quests: "quests",
  meetings: "meetings", oneonone: "oneonone", ranking: "ranking", notifications: "notifications",
  me: "mypage", scheduler: "scheduler",
};

/**
 * メンバーが画面を開いたことを記録する（ログイン済みのまま、ホームやミーティングを見ただけの利用も数えるため）。
 * 同じ画面の5分以内の連続閲覧は、サーバー側で1回にまとめる。記録に失敗しても画面の動作には影響させない。
 */
function useScreenViewTracking() {
  const { pathname } = useLocation();
  const user = useAuthStore((s) => s.user);
  const isMember = user?.userType === "member";
  useEffect(() => {
    if (!isMember) return;
    // マイページの中の「メンバートラフィックライトレポート」「トレーニングレポート」は、マイページとは別に数える
    const screen = pathname.startsWith("/me/stats") ? "mtlr"
      : pathname.startsWith("/me/training") ? "training"
      : VIEW_SCREEN_BY_SEGMENT[pathname.split("/")[1] ?? ""];
    if (!screen) return;
    api.post("/access/view", { screen }).catch(() => {});
  }, [pathname, isMember]);
}

export function AppLayout() {
  useAppTitle();
  // プッシュ通知が届いたら、画面をすぐに更新して、画面の中でもお知らせする
  const live = useLiveUpdates();
  useScreenViewTracking();
  const pendingCount = usePendingCount();
  const meetingPendingCount = useMeetingPendingCount();
  const collabAlerts = useCollabAlerts();
  const settings = useSettings();
  const approved = isApprovedMember(useAuthStore((s) => s.user));
  // 管理者としてログインしている人と、サポートチームの権限で管理ダッシュボードに入れる人には、マイページの下に「管理メニュー」を出す
  // （管理者としてログインした場合は、サポートチームの権限の情報が届かないため、ログインの種類でも判定する）
  const canOpenAdmin = useAuthStore((s) => s.user?.userType === "admin" || s.user?.adminAccess?.available === true);
  const { unreadCount: broadcastUnreadCount } = useBroadcastNotifications();
  // 「通知」メニューのバッジ = 運営からの未読のお知らせ + 各メニューのバッジの元になっている「対応が必要なこと」すべて
  const { count: actionItemCount } = useActionItems();
  // ゲストユーザーには、運営からのお知らせ・ミーティング・協働の件数は数えない（actionItemCount も、ゲストのときは1to1だけになる）
  const notificationBadgeCount = (approved ? broadcastUnreadCount : 0) + actionItemCount;

  const BADGE_COUNTS: Record<string, number> = {
    "/home": pendingCount,
    "/meetings": approved ? meetingPendingCount : 0,
    "/collab": approved ? collabAlerts.total : 0,
    "/notifications": notificationBadgeCount,
  };

  // 一般公開したばかりの機能・新機能に一時的に表示するお知らせバッジ（数値バッジがある場合はそちらを優先）
  const TEXT_BADGES: Record<string, string> = {};

  const NAV_ITEMS = [
    { to: "/home",     icon: Home,       label: "ホーム",         mobileVisible: true,
      description: "やること・直近の1to1・現在のポイントなどをまとめて確認できます" },
    { to: "/members",  icon: Users,      label: "なかま",         mobileVisible: true,
      description: "チャプターメンバーの一覧・カード情報を見て1to1を申し込めます" },
    { to: "/compass",  icon: Compass,    label: "私の羅針盤",     mobileLabel: "羅針盤", mobileVisible: true,
      description: "あなたの記録から、強み・つながり・次の一手をまとめて確認できます（自分だけに表示）" },
    { to: "/collab",   icon: Handshake,  label: "協働",           mobileVisible: false,
      description: "メンバーとの協働関係やパワーチームの状況をマップで確認できます" },
    { to: "/enishi",   icon: Sparkles,   label: settings.termEnishi, mobileVisible: false,
      description: `集めたカードの人脈から、AIが新しい${settings.termEnishi}の候補を提案します` },
    { to: "/quests",   icon: ScrollText, label: settings.termQuest, mobileVisible: false,
      description: `${settings.termUsp}を組み合わせて${settings.termQuest}に挑戦し、ポイントを獲得できます` },
    { to: "/meetings", icon: Calendar,   label: "ミーティング",   mobileVisible: true,
      description: "1to1や複数人でのミーティングの申し込み・日程調整・記録を管理します" },
    { to: "/reports/stats", icon: TrafficCone, label: "MTLR", mobileVisible: false,
      description: "チャプター全員の、メンバートラフィックライトレポートの月ごとの一覧を見られます（詳細が見られるのは自分の分だけ）" },
    { to: "/reports/training", icon: GraduationCap, label: "トレーニング", mobileVisible: false,
      description: "チャプター全員の、トレーニングレポートの月ごとの一覧を見られます（詳細が見られるのは自分の分だけ）" },
    { to: "/ranking",  icon: Trophy,     label: "順位",           mobileVisible: false,
      description: "チャプター内でのポイントランキングを確認できます" },
    { to: "/notifications", icon: Bell,   label: "通知",           mobileVisible: true,
      description: "運営からのお知らせや、これまでの通知を確認できます" },
    { to: "/me",       icon: User,       label: "マイページ",     mobileVisible: true,
      description: "プロフィール編集・QRコード表示・各種設定はこちらから" },
    ...(canOpenAdmin ? [{ to: "/admin", icon: Settings, label: "管理メニュー", mobileVisible: false,
      description: "サポートチームの権限で使える、管理ダッシュボードの機能を開きます" }] : []),
  ] as const;

  return (
    <div className="flex min-h-dvh" style={{ background: "var(--color-paper-100)" }}>
      <LiveToast toast={live.toast} onDismiss={live.dismiss} />
      {/* PC: 左サイドバー */}
      <nav className="hidden lg:flex flex-col w-60 shrink-0 border-r pt-6 px-4 gap-1"
        style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)" }}>
        <div className="flex items-center gap-2 px-3 mb-6">
          <span className="text-4xl leading-none">{settings.appLogo || "🃏"}</span>
          <span className="font-semibold text-lg" style={{ fontFamily: "var(--font-klee)", color: "var(--color-brand)" }}>
            {settings.appTitle}
          </span>
        </div>
        {NAV_ITEMS.map(({ to, icon: Icon, label, description }) => {
          const restricted = !approved && GUEST_RESTRICTED_PATHS.has(to);
          if (restricted) {
            return (
              <div key={to}
                className="flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium relative cursor-not-allowed"
                style={{ color: "var(--color-ink-300)" }}
                title="承認されると利用できます">
                <Icon size={18} />
                {label}
                <Lock size={13} className="ml-auto" />
              </div>
            );
          }
          return (
          <NavLink key={to} to={to} end={to === "/home"}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium transition relative ${isActive ? "text-white" : "hover:opacity-80"}`
            }
            style={({ isActive }) => ({
              background: isActive ? "var(--color-brand)" : "transparent",
              color: isActive ? "white" : "var(--color-ink-600)",
            })}>
            <Icon size={18} />
            {label}
            <InfoTooltip text={description} placement="below" />
            {(BADGE_COUNTS[to] ?? 0) > 0 ? (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 min-w-[18px] h-[18px] rounded-full text-white text-xs flex items-center justify-center px-1 font-bold"
                style={{ background: "var(--color-brand)" }}>
                {BADGE_COUNTS[to] > 9 ? "9+" : BADGE_COUNTS[to]}
              </span>
            ) : TEXT_BADGES[to] ? (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 h-[18px] rounded-full text-white text-[10px] flex items-center justify-center px-2 font-bold whitespace-nowrap"
                style={{ background: "var(--color-accent)" }}>
                {TEXT_BADGES[to]}
              </span>
            ) : null}
          </NavLink>
          );
        })}
        <a href="/manual" target="_blank" rel="noopener noreferrer"
          className="flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium transition hover:opacity-80 mt-auto"
          style={{ color: "var(--color-ink-500)" }}>
          <BookOpen size={18} />
          操作マニュアル
        </a>
      </nav>

      {/* メインコンテンツ */}
      {/* PC幅では中身を広く使えるよう最大幅は max-w-6xl（1152px）。各画面は必要に応じて lg: 以上で2列などにする */}
      <main className="flex-1 main-with-tabbar max-w-6xl w-full px-0 lg:px-6 lg:py-6"
        style={{ "--main-half": "576px" } as React.CSSProperties}>
        <Outlet />
      </main>

      {/* モバイル: 下部タブバー */}
      <div className="tab-bar lg:hidden">
        {NAV_ITEMS.filter((item) => item.mobileVisible).map((item) => {
          const { to, icon: Icon, description } = item;
          // スマホは横幅が狭いので、短い名前があればそれを使う
          const label = "mobileLabel" in item ? item.mobileLabel : item.label;
          const restricted = !approved && GUEST_RESTRICTED_PATHS.has(to);
          if (restricted) {
            return (
              <div key={to}
                className="flex flex-col items-center gap-0.5 flex-1 px-1 py-1.5 rounded-xl text-xs cursor-not-allowed"
                style={{ color: "var(--color-ink-300)" }}
                title="承認されると利用できます">
                <div className="relative">
                  <Icon size={20} />
                  <Lock size={10} className="absolute -top-1 -right-1.5" />
                </div>
                <span>{label}</span>
              </div>
            );
          }
          return (
          <NavLink key={to} to={to} end={to === "/home"}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 flex-1 px-1 py-1.5 rounded-xl transition text-xs relative ${isActive ? "font-medium" : ""}`
            }
            style={({ isActive }) => ({ color: isActive ? "var(--color-brand)" : "var(--color-ink-400)" })}>
            <div className="relative">
              <Icon size={20} />
              {/* 通知バッジ（ホーム／ミーティング等） */}
              {(BADGE_COUNTS[to] ?? 0) > 0 ? (
                <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] rounded-full text-white flex items-center justify-center px-0.5 font-bold"
                  style={{ background: "var(--color-brand)", fontSize: "9px" }}>
                  {BADGE_COUNTS[to] > 9 ? "9+" : BADGE_COUNTS[to]}
                </span>
              ) : TEXT_BADGES[to] ? (
                /* お知らせバッジ（New!／Update!） */
                <span className="absolute -top-2 left-1/2 -translate-x-1/2 h-[13px] rounded-full text-white flex items-center justify-center px-1.5 font-bold whitespace-nowrap"
                  style={{ background: "var(--color-accent)", fontSize: "8px" }}>
                  {TEXT_BADGES[to]}
                </span>
              ) : null}
            </div>
            <span className="inline-flex items-center gap-0.5">
              {label}
              <InfoTooltip text={description} placement="above" />
            </span>
          </NavLink>
          );
        })}
      </div>
    </div>
  );
}

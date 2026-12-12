// =============================================================
// 管理画面レイアウト
// =============================================================
import { useEffect, useState } from "react";
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Users, ScrollText, Settings, LayoutDashboard, RotateCcw, Star, CalendarDays, Megaphone, UsersRound, Calendar, CreditCard, Mail, Handshake, History, BarChart3, Send, TrafficCone, GraduationCap, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import { useAuthStore } from "@/stores/auth-store";
import { ADMIN_FEATURES } from "@shared/support-teams";

// 未読・要対応の件数を表示するメニューは「メンバー管理（未承認ユーザー）」と
// 「カード作成（注文リクエスト）」のみに限定する。ミーティング等は日々変動が多く、
// バッジを付けると溜まり続けて確認疲れになるため、あえて表示しない。
function useAdminBadgeCounts(enabled: boolean) {
  const { data: membersData } = useQuery({
    queryKey: ["admin", "members"],
    queryFn: () => api.get<{ data: { status: string }[] }>("/admin/members"),
    staleTime: 30_000,
    enabled,
  });
  const { data: cardOrdersData } = useQuery({
    queryKey: ["admin", "card-print", "orders"],
    queryFn: () => api.get<{ data: { status: string }[] }>("/admin/card-print/orders"),
    staleTime: 30_000,
    enabled,
  });
  const pendingMembers = (membersData?.data ?? []).filter((m) => m.status === "pending").length;
  const pendingCardOrders = (cardOrdersData?.data ?? []).filter((o) => o.status === "pending").length;
  return { "/admin/members": pendingMembers, "/admin/card": pendingCardOrders } as Record<string, number>;
}

export function AdminLayout() {
  const { termQuest, appTitle } = useSettings();
  const adminRole = useAuthStore((s) => s.user?.adminRole);
  const user = useAuthStore((s) => s.user);
  // サポートチームの権限で入ったメンバー（管理者アカウントではない）。使える機能だけをメニューに出す
  const isMemberLogin = user?.userType === "member";
  // 管理者アカウントでもある人（メンバーとしてログインしても、管理者の権限が優先され、すべての機能を使える）
  const isFullAdminMember = isMemberLogin && user?.adminAccess?.full === true;
  const isSupportMember = isMemberLogin && !isFullAdminMember;
  const supportFeatures = user?.adminAccess?.features ?? [];
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  // 「メンバートラフィックライトレポート」タイプの管理者は、メンバートラフィックライトレポートだけを使える（種類が分かるまでは、何も出さずに待つ）
  const isStatsAdmin = adminRole === "stats";
  const badgeCounts = useAdminBadgeCounts((adminRole != null || isFullAdminMember) && !isStatsAdmin && !isSupportMember);
  const { pathname } = useLocation();

  const FULL_NAV = [
    { to: "/admin",          icon: LayoutDashboard, label: "ダッシュボード",          end: true },
    { to: "/admin/members",  icon: Users,           label: "メンバー管理",            end: false },
    { to: "/admin/support-teams", icon: ShieldCheck, label: "サポートチーム管理",      end: false },
    { to: "/admin/usps",     icon: Star,            label: "USP管理",                 end: false },
    { to: "/admin/quests",   icon: ScrollText,      label: `${termQuest}管理`,        end: false },
    { to: "/admin/seasons",  icon: CalendarDays,    label: "シーズン",                end: false },
    { to: "/admin/event-types", icon: Megaphone,     label: "イベント",                end: false },
    { to: "/admin/teams",    icon: UsersRound,      label: "ギルド",                  end: false },
    { to: "/admin/meetings", icon: Calendar,        label: "ミーティング",            end: false },
    { to: "/admin/collab",  icon: Handshake,       label: "協働",                    end: false },
    { to: "/admin/card",      icon: CreditCard,      label: "カード作成",              end: false },
    { to: "/admin/points",   icon: RotateCcw,       label: "ポイント管理",        end: false },
    { to: "/admin/oneonone-history", icon: History, label: "1to1履歴管理",        end: false },
    { to: "/admin/usage-report", icon: BarChart3, label: "利用状況",             end: false },
    { to: "/admin/stats",    icon: TrafficCone,     label: "メンバートラフィックライトレポート",            end: false },
    { to: "/admin/training", icon: GraduationCap,   label: "トレーニングレポート",    end: false },
    { to: "/admin/broadcasts", icon: Send,      label: "通知配信",                end: false },
    { to: "/admin/email-templates", icon: Mail,      label: "メール配信",              end: false },
    { to: "/admin/settings", icon: Settings,        label: "アプリ設定",              end: false },
  ] as const;
  const allowedPaths = new Set(ADMIN_FEATURES.filter((f) => supportFeatures.includes(f.key)).map((f) => f.path as string));
  const ADMIN_NAV = isStatsAdmin
    ? FULL_NAV.filter((n) => n.to === "/admin/stats" || n.to === "/admin/training")
    : isSupportMember
      ? FULL_NAV.filter((n) => allowedPaths.has(n.to))
      : FULL_NAV;

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await api.post("/auth/logout").catch(() => {});
    clearAuth();
    navigate("/login");
  }

  useEffect(() => {
    document.title = `${appTitle}-管理者ダッシュボード`;
    return () => {
      // 管理画面から離れたら戻す（AppLayout 側で上書きされるので念のため）
      document.title = appTitle;
    };
  }, [appTitle]);

  if (adminRole == null && !isMemberLogin) {
    return <div className="flex h-dvh items-center justify-center"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>;
  }
  // サポートチームの権限で入った人は、使える機能以外の画面を開こうとしたら、最初に使える画面へ移す
  if (isSupportMember) {
    if (ADMIN_NAV.length === 0) return <Navigate to="/home" replace />;
    if (!ADMIN_NAV.some((n) => pathname === n.to || pathname.startsWith(n.to + "/"))) return <Navigate to={ADMIN_NAV[0].to} replace />;
  }
  if (isStatsAdmin && !pathname.startsWith("/admin/stats") && !pathname.startsWith("/admin/training")) return <Navigate to="/admin/stats" replace />;

  return (
    <div className="admin-theme flex h-dvh overflow-hidden" style={{ background: "var(--color-paper-100)" }}>
      {/* PC: 左サイドバー — ダークスレート */}
      <nav className="hidden lg:flex flex-col w-64 shrink-0 pt-6 px-4 gap-1 overflow-y-auto"
        style={{ background: "#0f172a" }}>
        {/* ヘッダー */}
        <div className="flex items-center gap-2 px-3 mb-6">
          <span className="text-2xl">⚙️</span>
          <div>
            <div className="font-semibold text-sm leading-tight" style={{ fontFamily: "var(--font-klee)", color: "white" }}>
              管理ダッシュボード
            </div>
            <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.4)" }}>
              {appTitle}
            </div>
          </div>
        </div>

        {/* ナビゲーション */}
        {ADMIN_NAV.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition relative"
            style={({ isActive }) => ({
              background: isActive ? "rgba(99,102,241,0.85)" : "transparent",
              color: isActive ? "white" : "rgba(255,255,255,0.6)",
            })}
            onMouseEnter={(e) => {
              const el = e.currentTarget;
              if (!el.dataset.active) el.style.color = "rgba(255,255,255,0.9)";
            }}
            onMouseLeave={(e) => {
              const el = e.currentTarget;
              if (!el.dataset.active) el.style.color = "rgba(255,255,255,0.6)";
            }}
          >
            <Icon size={18} className="shrink-0" />
            <span className="min-w-0 leading-snug">{label}</span>
            {(badgeCounts[to] ?? 0) > 0 && (
              <span className="ml-auto min-w-[18px] h-[18px] rounded-full text-white text-xs flex items-center justify-center px-1 font-bold"
                style={{ background: "var(--color-brand)" }}>
                {badgeCounts[to] > 9 ? "9+" : badgeCounts[to]}
              </span>
            )}
          </NavLink>
        ))}

        {/* フッター */}
        <div className="mt-auto pb-6 pt-4 px-3 border-t flex flex-col gap-3" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
          {!isStatsAdmin && (
            <NavLink
              to="/"
              className="flex items-center gap-1.5 text-xs transition"
              style={{ color: "rgba(255,255,255,0.35)" }}
            >
              ← メンバー画面へ戻る
            </NavLink>
          )}
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex items-center gap-3 px-3 py-2.5 -mx-3 rounded-xl text-sm font-medium transition disabled:opacity-60 hover:bg-white/10"
            style={{ color: "rgba(255,255,255,0.7)" }}
          >
            {loggingOut ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} />}
            ログアウト
          </button>
        </div>
      </nav>

      {/* メインコンテンツ */}
      <main className="flex-1 main-with-tabbar max-w-[1440px] w-full px-0 lg:px-8 lg:py-6 overflow-y-auto"
        style={{ "--sidebar-w": "256px", "--main-half": "720px" } as React.CSSProperties}>
        <Outlet />
      </main>

      {/* モバイル: 下部タブバー — ダークスレート */}
      <div className="tab-bar lg:hidden overflow-x-auto" style={{ background: "#0f172a", borderTopColor: "#1e293b" }}>
        {ADMIN_NAV.map(({ to, icon: Icon, label, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-xl transition min-w-[52px] text-xs relative ${
                isActive ? "font-medium" : ""
              }`
            }
            style={({ isActive }) => ({
              color: isActive ? "#818cf8" : "rgba(255,255,255,0.45)",
            })}
          >
            <div className="relative">
              <Icon size={20} />
              {(badgeCounts[to] ?? 0) > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] rounded-full text-white flex items-center justify-center px-0.5 font-bold"
                  style={{ background: "var(--color-brand)", fontSize: "9px" }}>
                  {badgeCounts[to] > 9 ? "9+" : badgeCounts[to]}
                </span>
              )}
            </div>
            <span className="whitespace-nowrap" style={{ fontSize: "10px" }}>{label.replace("管理", "")}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-xl transition min-w-[52px] text-xs disabled:opacity-60"
          style={{ color: "rgba(255,255,255,0.45)" }}
        >
          {loggingOut ? <Loader2 size={20} className="animate-spin" /> : <LogOut size={20} />}
          <span className="whitespace-nowrap" style={{ fontSize: "10px" }}>ログアウト</span>
        </button>
      </div>
    </div>
  );
}

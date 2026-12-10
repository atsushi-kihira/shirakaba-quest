// =============================================================
// 管理ダッシュボード
// =============================================================
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { useSettings } from "@/hooks/use-settings";
import { AccessChart } from "./_access-chart";
import { PeriodSwitcher } from "./_period-switcher";
import { useUsagePeriod, useUsageReport } from "./_usage-shared";
import { UsageSummaryCards } from "./_usage-summary-cards";
import { ZoneHeading } from "@/components/zone-heading";

type Member = { id: string; status: string; name: string };
type Quest = { id: string; status: string; title: string };
type EventTypeDef = { id: string; isActive: number };
type EventInstance = { id: string; status: string };
type UspRequest = { id: string; status: string };
type CardOrder = { id: string; status: string };

export function AdminDashboardScreen() {
  const { termQuest } = useSettings();
  // 利用状況の概要（集計期間はこの部品の中だけで切り替える）
  const period = useUsagePeriod("week");
  const { data: usage } = useUsageReport(period.unit, period.date, period.tz);
  const { data: membersData } = useQuery({
    queryKey: ["admin", "members"],
    queryFn: () => api.get<{ data: Member[] }>("/admin/members"),
  });

  const { data: questsData } = useQuery({
    queryKey: ["admin", "quests"],
    queryFn: () => api.get<{ data: Quest[] }>("/admin/quests"),
  });

  const { data: eventTypeDefsData } = useQuery({
    queryKey: ["admin", "event-type-definitions"],
    queryFn: () => api.get<{ data: EventTypeDef[] }>("/admin/event-type-definitions"),
  });

  const { data: eventInstancesData } = useQuery({
    queryKey: ["admin", "events"],
    queryFn: () => api.get<{ data: EventInstance[] }>("/admin/events"),
  });

  const { data: uspRequestsData } = useQuery({
    queryKey: ["admin", "usp-requests"],
    queryFn: () => api.get<{ data: UspRequest[] }>("/admin/usps/requests"),
  });

  const { data: cardOrdersData } = useQuery({
    queryKey: ["admin", "card-print-orders"],
    queryFn: () => api.get<{ data: CardOrder[] }>("/admin/card-print/orders"),
  });

  const members = membersData?.data ?? [];
  const quests = questsData?.data ?? [];
  const eventTypeDefs = eventTypeDefsData?.data ?? [];
  const eventInstances = eventInstancesData?.data ?? [];
  const uspRequests = uspRequestsData?.data ?? [];

  const pendingCount  = members.filter((m) => m.status === "pending").length;
  const activeCount   = members.filter((m) => m.status === "active").length;
  const publishedQuests = quests.filter((q) => q.status === "published").length;
  const draftQuests   = quests.filter((q) => q.status === "draft").length;
  const activeTypeDefsCount = eventTypeDefs.filter((t) => t.isActive).length;
  const activeInstancesCount = eventInstances.filter((i) => i.status === "active").length;
  const uspPendingCount = uspRequests.filter((r) => r.status === "pending").length;
  const uspTotalCount = uspRequests.filter((r) => r.status === "approved").length;
  const cardOrders = cardOrdersData?.data ?? [];
  const cardOrderPendingCount = cardOrders.filter((o) => o.status === "pending").length;
  const cardOrderTotalCount = cardOrders.length;

  const cards = [
    {
      to: "/admin/members",
      icon: "👥",
      label: "メンバー管理",
      stats: [
        { label: "承認待ち", value: pendingCount, urgent: pendingCount > 0 },
        { label: "アクティブ", value: activeCount, urgent: false },
      ],
    },
    {
      to: "/admin/usps",
      icon: "⭐",
      label: "USP管理",
      stats: [
        { label: "申請承認待ち", value: uspPendingCount, urgent: uspPendingCount > 0 },
        { label: "承認済み", value: uspTotalCount, urgent: false },
      ],
    },
    {
      to: "/admin/quests",
      icon: "📜",
      label: `${termQuest}管理`,
      stats: [
        { label: "公開中", value: publishedQuests, urgent: false },
        { label: "下書き", value: draftQuests, urgent: false },
      ],
    },
    {
      to: "/admin/event-types",
      icon: "📣",
      label: "イベント管理",
      stats: [
        { label: "イベント種別", value: activeTypeDefsCount, urgent: false },
        { label: "実施中", value: activeInstancesCount, urgent: false },
      ],
    },
    {
      to: "/admin/card",
      icon: "🃏",
      label: "カード作成",
      stats: [
        { label: "新規発注", value: cardOrderPendingCount, urgent: cardOrderPendingCount > 0 },
        { label: "累計発注", value: cardOrderTotalCount, urgent: false },
      ],
    },
    {
      to: "/admin/points",
      icon: "🔄",
      label: "ポイント管理",
      stats: [],
    },
    {
      to: "/admin/oneonone-history",
      icon: "🤝",
      label: "1to1履歴管理",
      stats: [],
    },
    {
      to: "/admin/usage-report",
      icon: "📊",
      label: "利用状況",
      stats: [],
    },
    {
      to: "/admin/settings",
      icon: "⚙️",
      label: "アプリ設定",
      stats: [],
    },
  ];

  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-24">
      <h1 className="text-2xl font-semibold mb-2" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
        ⚙️ 管理ダッシュボード
      </h1>
      <p className="text-sm mb-6" style={{ color: "var(--color-ink-500)" }}>
        白樺クエストの運営管理
      </p>

      {/* PC（lg以上）だけ: いま対応が必要な数を、いちばん上にまとめて表示 */}
      <ZoneHeading emoji="🚨" title="いま対応が必要なこと" />
      <div className="hidden lg:grid lg:grid-cols-4 gap-4 mb-8">
        {[
          { to: "/admin/members", label: "メンバーの承認待ち", value: pendingCount, urgent: pendingCount > 0 },
          { to: "/admin/usps", label: "USPの申請の承認待ち", value: uspPendingCount, urgent: uspPendingCount > 0 },
          { to: "/admin/card", label: "カードの新規発注", value: cardOrderPendingCount, urgent: cardOrderPendingCount > 0 },
          { to: "/admin/quests", label: `公開中の${termQuest}`, value: publishedQuests, urgent: false },
        ].map((k) => (
          <Link key={k.to} to={k.to} className="card-paper p-4 hover:opacity-90 transition-opacity">
            <div className="text-3xl font-semibold" style={{ fontFamily: "var(--font-klee)", color: k.urgent ? "var(--color-brand)" : "var(--color-ink-800)" }}>
              {k.value}
            </div>
            <div className="text-xs mt-1 flex items-center gap-1.5" style={{ color: "var(--color-ink-500)" }}>
              {k.label}
              {k.urgent && <span className="px-1.5 py-0.5 rounded-full text-white" style={{ background: "var(--color-brand)", fontSize: "10px" }}>要対応</span>}
            </div>
          </Link>
        ))}
      </div>

      {/* 利用状況の概要（くわしい内訳は「利用状況」で見られる） */}
      <section className="mb-8 space-y-3" aria-label="利用状況の概要">
        <div className="zone-title flex items-center justify-between gap-2">
          <h2 className="font-semibold text-base" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-800)" }}>📊 利用状況の概要</h2>
          <Link to="/admin/usage-report" className="text-xs underline flex items-center" style={{ color: "var(--color-brand)" }}>
            くわしく見る<ChevronRight size={13} />
          </Link>
        </div>
        <div className="lg:grid lg:grid-cols-2 lg:gap-4 lg:items-start space-y-3 lg:space-y-0">
        <div className="space-y-3">
        <div className="card-paper p-4">
          <PeriodSwitcher
            units={["day", "week", "month", "all"]}
            unit={period.unit}
            rangeStart={usage?.rangeStart ?? null}
            rangeEnd={usage?.rangeEnd ?? null}
            today={period.today}
            onUnitChange={period.changeUnit}
            onShift={(dir) => period.shift(usage?.rangeStart ?? null, dir)}
            onToday={period.backToToday}
          />
        </div>
        <UsageSummaryCards rows={usage?.data ?? []} unit={period.unit} />
        </div>
        <AccessChart unit={period.unit} date={period.date} />
        </div>
      </section>

      <h2 className="zone-title font-semibold text-base mb-3" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-800)" }}>🧭 管理メニュー</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card) => (
          <Link
            key={card.to}
            to={card.to}
            className="card-paper p-5 flex items-center gap-4 hover:opacity-90 transition-opacity"
          >
            <span className="text-3xl">{card.icon}</span>
            <div className="flex-1">
              <div className="font-semibold text-base mb-1"
                style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-800)" }}>
                {card.label}
              </div>
              {card.stats.length > 0 && (
                <div className="flex gap-4">
                  {card.stats.map((s) => (
                    <div key={s.label} className="text-sm">
                      <span
                        className="font-bold mr-1"
                        style={{ color: s.urgent ? "var(--color-brand)" : "var(--color-ink-700)" }}
                      >
                        {s.value}
                      </span>
                      <span style={{ color: "var(--color-ink-500)" }}>{s.label}</span>
                      {s.urgent && s.value > 0 && (
                        <span className="ml-1 text-xs px-1.5 py-0.5 rounded-full text-white"
                          style={{ background: "var(--color-brand)" }}>!</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <ChevronRight size={18} style={{ color: "var(--color-ink-400)" }} />
          </Link>
        ))}
      </div>

      <div className="mt-6 card-paper p-4 space-y-1">
        <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>
          💡 新しいメンバーが登録申請したときは「メンバー管理」から承認してください。
        </p>
        <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>
          ⭐ メンバーが新しいUSPを申請したときは「USP管理」から承認・却下できます。
        </p>
      </div>
    </div>
  );
}

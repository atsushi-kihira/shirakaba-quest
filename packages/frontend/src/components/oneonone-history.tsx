// =============================================================
// ある相手との1to1の履歴と、1to1ごとのメモ
// 1to1の詳細画面、外部人脈の詳細画面、メンバーの詳細画面で使う
// =============================================================
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { OneOnOneMemo } from "@/components/oneonone-memo";
import { useTimezone } from "@/hooks/use-timezone";
import { fmtDateISO } from "@/lib/date";
import type { BackFrom } from "@/lib/back-link";
import type { OneOnOneHistoryItem } from "@shared/oneonone-memo";

type Props = {
  contactId?: string;
  partnerId?: string;
  bookingId?: string;
  /** いま開いている1to1は、一覧から除く */
  exclude?: string;
  title?: string;
  /** 詳細画面の名前。開いた先の「〇〇に戻る」に出す */
  fromLabel: string;
  className?: string;
};

/** 表示するものがないときは、何も出さない */
export function OneOnOneHistory({ contactId, partnerId, bookingId, exclude, title = "この方との1to1の履歴", fromLabel, className = "" }: Props) {
  const tz = useTimezone();
  const location = useLocation();
  const query = contactId ? `contactId=${contactId}` : partnerId ? `partnerId=${partnerId}` : `bookingId=${bookingId}`;
  const { data } = useQuery({
    queryKey: ["oneonone-history", query],
    queryFn: () => api.get<{ data: OneOnOneHistoryItem[] }>(`/oneonone-memos/history?${query}`),
    refetchOnMount: "always",
  });
  const items = (data?.data ?? []).filter((i) => `${i.kind}:${i.refId}` !== exclude);
  if (items.length === 0) return null;
  const from: BackFrom = { path: location.pathname, label: fromLabel, state: location.state };

  return (
    <section className={`card-paper rounded-2xl p-4 ${className}`}>
      <h2 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink-800)" }}>🕘 {title}</h2>
      <div className="space-y-3">
        {items.map((i) => (
          <div key={`${i.kind}:${i.refId}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span style={{ color: "var(--color-ink-700)" }}>
                {fmtDateISO(i.at, tz)}{i.undated && "（申込）"} ・ {i.status}
              </span>
              {i.kind !== "invite" && (
                <Link to={i.kind === "session" ? `/oneonone/${i.refId}` : `/scheduler/bookings/${i.refId}`} state={{ from }}
                  className="underline shrink-0" style={{ color: "var(--color-ink-500)" }}>詳細</Link>
              )}
            </div>
            <OneOnOneMemo kind={i.kind} refId={i.refId} />
          </div>
        ))}
      </div>
    </section>
  );
}

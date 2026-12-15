// =============================================================
// アドバイス観点（MTLR・トレーニングレポートのアドバイスの元になる、運営が編集できる知見）の取得
//  ・運営の画面（admin=true）… 無効のもの・運営だけに見せるものも含めて、すべて
//  ・メンバー本人の画面 … 有効で「本人にも見せる」ものだけ（サーバーが絞って返す）
// =============================================================
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { AdviceDomain, AdviceViewpoint } from "@shared/advice-viewpoints";

export const adminViewpointsKey = (domain: AdviceDomain) => ["admin", "advice-viewpoints", domain] as const;
export const memberViewpointsKey = (domain: AdviceDomain) => ["me", "advice-viewpoints", domain] as const;

const EMPTY: AdviceViewpoint[] = [];

/** 観点の一覧。読み込み中・失敗のときは空（アドバイスは、基本のものだけが出る） */
export function useAdviceViewpoints(domain: AdviceDomain, admin: boolean): AdviceViewpoint[] {
  const { data } = useQuery({
    queryKey: admin ? adminViewpointsKey(domain) : memberViewpointsKey(domain),
    queryFn: async () => (await api.get<{ data: AdviceViewpoint[] }>(admin ? `/admin/${domain}/advice-viewpoints` : `/me/reports/advice-viewpoints/${domain}`)).data,
    staleTime: 60_000,
  });
  return data ?? EMPTY;
}

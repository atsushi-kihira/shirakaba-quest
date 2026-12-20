// Google連携・Zoom連携が済んでいるか、「使わない」と選んでいるかを調べる
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Status = { data: { connected: boolean; setupSkipped?: boolean } };

export const GOOGLE_STATUS_KEY = ["scheduler", "google-status"] as const;
export const ZOOM_STATUS_KEY = ["scheduler", "zoom-status"] as const;
export const fetchGoogleStatus = () => api.get<Status>("/scheduler/oauth/google/status");
export const fetchZoomStatus = () => api.get<Status>("/scheduler/oauth/zoom/status");

export type IntegrationStatus = {
  googleConnected: boolean;
  zoomConnected: boolean;
  /** 「Google連携は使わない」と選んでいる（自動の案内を出さない） */
  googleSkipped: boolean;
  zoomSkipped: boolean;
  /** 両方の状態が分かった */
  loaded: boolean;
};

/** refetchInterval: 許可画面で連携している最中だけ、短い間隔で確かめ直すために使う */
export function useIntegrationStatus(opts?: { enabled?: boolean; refetchInterval?: number | false }): IntegrationStatus {
  const enabled = opts?.enabled ?? true;
  const g = useQuery({ queryKey: GOOGLE_STATUS_KEY, queryFn: fetchGoogleStatus, enabled, refetchInterval: opts?.refetchInterval ?? false });
  const z = useQuery({ queryKey: ZOOM_STATUS_KEY, queryFn: fetchZoomStatus, enabled, refetchInterval: opts?.refetchInterval ?? false });
  return {
    googleConnected: g.data?.data.connected ?? false,
    zoomConnected: z.data?.data.connected ?? false,
    googleSkipped: g.data?.data.setupSkipped ?? false,
    zoomSkipped: z.data?.data.setupSkipped ?? false,
    loaded: g.data !== undefined && z.data !== undefined,
  };
}

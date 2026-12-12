// ミーティング・定例会の「対象者」に選べるサポートチームの一覧（名前と人数だけ）
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type MeetingSupportTeam = { id: string; name: string; memberCount: number };

export function useMeetingSupportTeams(enabled: boolean) {
  return useQuery({
    queryKey: ["meetings", "support-teams"],
    queryFn: () => api.get<{ data: MeetingSupportTeam[] }>("/meetings/support-teams"),
    enabled,
    staleTime: 60_000,
  });
}

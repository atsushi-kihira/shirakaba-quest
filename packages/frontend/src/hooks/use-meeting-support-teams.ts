// ミーティング・定例会の「対象者」に選べるサポートチームの一覧（名前・人数・メンバーの名前とアイコンだけ）
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type MeetingSupportTeamMember = { id: string; name: string; emoji: string; bgColor: string };
export type MeetingSupportTeam = { id: string; name: string; memberCount: number; members: MeetingSupportTeamMember[] };

export function useMeetingSupportTeams(enabled: boolean) {
  return useQuery({
    queryKey: ["meetings", "support-teams"],
    queryFn: () => api.get<{ data: MeetingSupportTeam[] }>("/meetings/support-teams"),
    enabled,
    staleTime: 60_000,
  });
}

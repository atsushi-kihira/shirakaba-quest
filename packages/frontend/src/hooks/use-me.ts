// アプリ起動時にログイン済みユーザー情報を取得するフック
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";

type MeResponse = {
  data: {
    id: string;
    adminId?: string | null;
    timezone?: string | null;
    name: string;
    email: string;
    emoji: string;
    bgColor: string;
    userType: "member" | "admin";
    status?: string;
    role?: string;
    avatarImageKey?: string | null;
    isPilot1?: boolean;
    isPilot2?: boolean;
    personalTheme?: string | null;
    calendarDesign?: string | null;
    businessCommunityJoinedDate?: string | null;
    prefecture?: string | null;
    prefectureStatus?: string | null;
    adminAccess?: { available: boolean; full?: boolean; features: string[]; permissions: string[] };
  };
};

export function useMe() {
  const { token, setAuth, clearAuth } = useAuthStore();

  const query = useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<MeResponse>("/auth/me"),
    enabled: !!token,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  useEffect(() => {
    if (query.data?.data) {
      const u = query.data.data;
      setAuth(token!, {
        id: u.id,
        adminId: u.adminId ?? null,
        userType: u.userType,
        adminRole: u.userType === "admin" ? (u.role ?? null) : null,
        name: u.name,
        email: u.email,
        emoji: u.emoji,
        bgColor: u.bgColor,
        avatarImageKey: u.avatarImageKey ?? null,
        isPilot1: u.isPilot1 ?? false,
        isPilot2: u.isPilot2 ?? false,
        personalTheme: u.personalTheme ?? null,
        calendarDesign: u.calendarDesign ?? null,
        businessCommunityJoinedDate: u.businessCommunityJoinedDate ?? null,
        prefecture: u.prefecture ?? null,
        prefectureStatus: u.prefectureStatus ?? null,
        status: u.status ?? null,
        timezone: u.timezone ?? null,
        adminAccess: u.adminAccess ?? null,
      });
    }
    if (query.error) {
      clearAuth();
    }
  }, [query.data, query.error, token, setAuth, clearAuth]);

  return query;
}

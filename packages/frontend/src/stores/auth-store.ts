// =============================================================
// 認証ストア（Zustand）
// =============================================================
import { create } from "zustand";
import type { UserType } from "@shared/types";
import { queryClient } from "@/lib/query-client";

type AuthUser = {
  id: string;
  /** 管理者でログインしていて、同じメールアドレスのメンバー登録がある場合の管理者ID（このとき id はメンバーID） */
  adminId?: string | null;
  userType: UserType;
  /** 管理者のタイプ（"super_admin" | "admin" | "stats"）。管理者のときだけ入る。"stats" はメンバートラフィックライトレポートだけを使える管理者 */
  adminRole?: string | null;
  name: string;
  email: string;
  emoji: string;
  bgColor: string;
  avatarImageKey?: string | null;
  timezone?: string | null;
  isPilot1?: boolean;
  isPilot2?: boolean;
  personalTheme?: string | null;
  /** ホームのカレンダーの見た目（null = スタンダード）。メンバーのみ */
  calendarDesign?: string | null;
  businessCommunityJoinedDate?: string | null;
  /** 所在地（都道府県）と、その入力状態（'not_found' / 'error' は、自動では分からなかった）。メンバーのみ */
  prefecture?: string | null;
  prefectureStatus?: string | null;
  /** メンバーの承認状態（"pending" | "active" | "on_leave" | "deleted"）。管理者には設定されない。 */
  status?: string | null;
  /** サポートチームの役割から受け取った権限（メンバーのみ）。available=管理ダッシュボードへ入れる / features=使える機能 / permissions=特別な権限を含むすべての権限 */
  adminAccess?: { available: boolean; full?: boolean; features: string[]; permissions: string[] } | null;
};

/**
 * メンバーがすべての機能を利用できる「承認済み」状態かどうか。
 * 管理者は常にtrue。メンバーは status==="active" のときのみtrue（承認待ちの間はゲスト扱い）。
 */
export function isApprovedMember(user: AuthUser | null): boolean {
  if (!user) return false;
  if (user.userType === "admin") return true;
  return user.status === "active";
}

type AuthStore = {
  token: string | null;
  user: AuthUser | null;
  isLoading: boolean;
  setAuth: (token: string, user: AuthUser) => void;
  clearAuth: () => void;
  setLoading: (v: boolean) => void;
};

export const useAuthStore = create<AuthStore>((set, get) => ({
  token: localStorage.getItem("auth_token"),
  user: null,
  isLoading: false,

  setAuth: (token, user) => {
    // 端末を共有していて、直前まで別のメンバーがログインしていた場合に、
    // そのメンバーのキャッシュ済みデータ（スケジューラーの公開URLなど）が
    // 新しいログインユーザーの画面に一瞬でも表示されてしまう事故を防ぐため、
    // ログインユーザーが切り替わったタイミングでキャッシュを必ず破棄する。
    const prevUserId = get().user?.id;
    localStorage.setItem("auth_token", token);
    set({ token, user });
    if (prevUserId && prevUserId !== user.id) {
      queryClient.clear();
    }
  },

  clearAuth: () => {
    localStorage.removeItem("auth_token");
    set({ token: null, user: null });
    queryClient.clear();
  },

  setLoading: (v) => set({ isLoading: v }),
}));

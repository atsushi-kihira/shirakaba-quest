// =============================================================
// ホームのカレンダーの「見た目」（6種類）の、いまの選択と保存
//   ・メンバーのアカウントに保存する（どの端末でも同じ見た目になる）
//   ・選んだ瞬間に画面を切り替え、保存に失敗したときは元の見た目に戻して知らせる
//   ・管理者としてログインしているとき（メンバーの設定を保存できない）は、この端末にだけ覚えておく
// =============================================================
import { useCallback, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";
import { DEFAULT_CALENDAR_DESIGN, isCalendarDesign, type CalendarDesign } from "@shared/calendar-design";

const LOCAL_KEY = "home_calendar_design";

function loadLocal(): CalendarDesign | null {
  try {
    const v = localStorage.getItem(LOCAL_KEY);
    return isCalendarDesign(v) ? v : null;
  } catch {
    return null;
  }
}

export function useCalendarDesign(): { design: CalendarDesign; choose: (d: CalendarDesign) => void; error: string; saved: boolean } {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const setAuth = useAuthStore((s) => s.setAuth);
  const qc = useQueryClient();
  const [local, setLocal] = useState<CalendarDesign | null>(loadLocal);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const isMember = user?.userType === "member";

  const design: CalendarDesign = isMember
    ? (isCalendarDesign(user?.calendarDesign) ? user.calendarDesign : DEFAULT_CALENDAR_DESIGN)
    : (local ?? DEFAULT_CALENDAR_DESIGN);

  const save = useMutation({
    mutationFn: (d: CalendarDesign) => api.patch("/members/me/calendar-design", { design: d }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
    onError: (e, _d, ctx) => {
      // 保存できなかったので、元の見た目に戻す
      const before = (ctx as CalendarDesign | null | undefined) ?? null;
      if (user && token) setAuth(token, { ...user, calendarDesign: before });
      setError(e instanceof ApiError ? e.message : "見た目を保存できませんでした。通信の状態を確認して、もう一度お試しください。");
    },
    onMutate: () => (isCalendarDesign(user?.calendarDesign) ? user.calendarDesign : null),
  });

  const choose = useCallback((d: CalendarDesign) => {
    if (d === design) return;
    setError("");
    if (isMember) {
      if (user && token) setAuth(token, { ...user, calendarDesign: d });
      save.mutate(d);
    } else {
      setLocal(d);
      try { localStorage.setItem(LOCAL_KEY, d); } catch { /* 保存できなくても、そのまま使える */ }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  }, [design, isMember, user, token, setAuth, save]);

  return { design, choose, error, saved };
}

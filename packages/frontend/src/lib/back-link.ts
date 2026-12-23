// =============================================================
// 「〇〇に戻る」を、呼び出し元の画面に合わせる
// 呼び出し元は <Link state={{ from: { path, label } }}> の形で、自分の画面名と戻り先を渡す
// =============================================================
import { useLocation, useNavigate } from "react-router-dom";

export type BackFrom = { path: string; label: string; state?: unknown };

/** 呼び出し元の画面名と、そこへ戻る関数。呼び出し元が分からないとき（メールのリンクから開いた等）は fallback */
export function useBackLink(fallback: BackFrom): { label: string; goBack: () => void } {
  const location = useLocation();
  const navigate = useNavigate();
  const from = (location.state as { from?: BackFrom } | null)?.from ?? fallback;
  return { label: from.label, goBack: () => navigate(from.path, { state: from.state, replace: true }) };
}

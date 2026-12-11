// =============================================================
// 「ビジター招待候補」ページ
//   定例会にビジターとして招待したい外部人脈を、すべて並べる（ホームには、近い順に4人まで）。
//   終了した人（参加・保留・取りやめ）は、ふだんは隠し、ボタンで開ける。
// =============================================================
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { VisitorCandidatesList } from "@/components/visitor-candidates-list";

export function VisitorCandidatesScreen() {
  return (
    <div className="px-4 py-6 pb-24 lg:px-0 lg:pb-6 max-w-3xl lg:max-w-6xl mx-auto">
      <Link to="/home" className="inline-flex items-center gap-1 text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={13} /> ホームに戻る
      </Link>
      <h1 className="text-xl font-semibold mb-1" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>🎟️ ビジター招待候補</h1>
      <p className="text-xs mb-4" style={{ color: "var(--color-ink-500)" }}>
        あなただけに見える一覧です。なかま画面の「ビジター招待候補」タブからも開けます。
      </p>
      <VisitorCandidatesList />
    </div>
  );
}

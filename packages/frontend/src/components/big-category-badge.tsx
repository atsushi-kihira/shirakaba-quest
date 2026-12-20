// =============================================================
// 大カテゴリー（チャプターで分けているメンバーの大きな分類）のバッジ
// =============================================================
import type { MemberBigCategory } from "@shared/types";

export function BigCategoryBadge({ category, className = "" }: { category: MemberBigCategory | null | undefined; className?: string }) {
  if (!category) return null;
  return (
    <span className={`inline-block text-xs px-2 py-0.5 rounded-full font-semibold leading-snug ${className}`}
      style={{ background: "rgba(181,56,75,0.12)", color: "var(--color-brand)" }}>
      🗂️ {category.name}
    </span>
  );
}

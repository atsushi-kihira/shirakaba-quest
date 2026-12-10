type ZoneHeadingProps = {
  emoji: string;
  title: string;
  /** 見出しの右に出す、ひとこと説明（任意） */
  sub?: string;
  className?: string;
};

/**
 * PC（lg以上）だけに出る「区切り見出し」。
 * 1列⇔2列の切り替わりのところに置いて、画面のかたまりを見分けやすくする。スマホでは表示しない。
 */
export function ZoneHeading({ emoji, title, sub, className = "" }: ZoneHeadingProps) {
  return (
    <div className={`hidden lg:flex zone-title items-baseline gap-2.5 ${className}`}>
      <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-800)" }}>
        <span className="mr-1.5">{emoji}</span>{title}
      </h2>
      {sub && <span className="ml-auto text-xs" style={{ color: "var(--color-ink-500)" }}>{sub}</span>}
    </div>
  );
}

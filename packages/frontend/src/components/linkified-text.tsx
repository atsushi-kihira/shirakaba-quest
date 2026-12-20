// 本文の表示用: 改行を保ち、URLをリンクにする（https:// を省いたものや、日本語に続くURLも拾う）。
// 「[表示する名前](https://…)」と書くと、URLの代わりに、表示する名前がリンクになる。
import { splitLinks } from "@/lib/linkify";

type LinkifiedTextProps = {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  /** true のとき、リンクを新しいタブで開く */
  newTab?: boolean;
};

export function LinkifiedText({ text, className, style, newTab = false }: LinkifiedTextProps) {
  const linkProps = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <p className={className} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", ...style }}>
      {splitLinks(text).map((seg, i) =>
        seg.type === "link"
          ? <a key={i} href={seg.href} className="underline" style={{ color: "var(--color-brand)" }} {...linkProps}>{seg.text}</a>
          : <span key={i}>{seg.text}</span>,
      )}
    </p>
  );
}

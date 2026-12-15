// 本文の表示用: 改行を保ち、http(s)のURLをリンクにする。
// 「[表示する名前](https://…)」と書くと、URLの代わりに、表示する名前がリンクになる。
const TOKEN_RE = /(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>]+)/g;
const MD_LINK_RE = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/;

type LinkifiedTextProps = {
  text: string;
  className?: string;
  style?: React.CSSProperties;
  /** true のとき、リンクを新しいタブで開く */
  newTab?: boolean;
};

export function LinkifiedText({ text, className, style, newTab = false }: LinkifiedTextProps) {
  const parts = text.split(TOKEN_RE);
  const linkProps = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <p className={className} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", ...style }}>
      {parts.map((part, i) => {
        const md = MD_LINK_RE.exec(part);
        if (md) return <a key={i} href={md[2]} className="underline" style={{ color: "var(--color-brand)" }} {...linkProps}>{md[1]}</a>;
        if (/^https?:\/\//.test(part)) return <a key={i} href={part} className="underline" style={{ color: "var(--color-brand)" }} {...linkProps}>{part}</a>;
        return <span key={i}>{part}</span>;
      })}
    </p>
  );
}

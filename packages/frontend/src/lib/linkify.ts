// =============================================================
// 文章の中のURLを見つけて、リンクにできる形に分ける
//   ・https:// で始まるもの、www. で始まるもの、「example.com/…」のように https:// を省いたものを拾う
//   ・日本語や全角の文字、文末の「。」「、」「）」などはURLに含めない
//   ・メールアドレス（name@example.com）の後ろ側は、リンクにしない
//   ・「[表示する名前](https://…)」は、表示する名前をリンクにする
// =============================================================

export type LinkSegment =
  | { type: "text"; text: string }
  | { type: "link"; text: string; href: string };

const URL_CHARS = "A-Za-z0-9\\-._~:/?#\\[\\]@!$&'()*+,;=%";
const TLD = "com|jp|net|org|io|me|biz|info|app|page|dev|tv|ly|site|online|shop|tokyo|co\\.jp|ne\\.jp|or\\.jp";

const TOKEN_RE = new RegExp(
  [
    "\\[[^\\]\\n]+\\]\\(https?:\\/\\/[^\\s)]+\\)",
    `https?:\\/\\/[${URL_CHARS}]+`,
    `(?:www\\.[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+|[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.(?:${TLD}))(?![A-Za-z0-9-])(?:[/?#][${URL_CHARS}]*)?`,
  ].join("|"),
  "g",
);
const MD_LINK_RE = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/;

/** 文末の句読点や、対になっていない閉じかっこを、URLから外す */
function trimUrl(raw: string): string {
  let s = raw;
  for (;;) {
    const last = s[s.length - 1];
    if (last && ".,;:!?'*".includes(last)) { s = s.slice(0, -1); continue; }
    if (last === ")" && (s.match(/\(/g)?.length ?? 0) < (s.match(/\)/g)?.length ?? 0)) { s = s.slice(0, -1); continue; }
    return s;
  }
}

export function splitLinks(text: string): LinkSegment[] {
  const out: LinkSegment[] = [];
  let pos = 0;
  const push = (t: string) => { if (t) out.push({ type: "text", text: t }); };
  TOKEN_RE.lastIndex = 0;
  for (let m = TOKEN_RE.exec(text); m; m = TOKEN_RE.exec(text)) {
    const start = m.index;
    const md = MD_LINK_RE.exec(m[0]);
    if (md) {
      push(text.slice(pos, start));
      out.push({ type: "link", text: md[1], href: md[2] });
      pos = start + m[0].length;
      continue;
    }
    const isBare = !/^https?:\/\//.test(m[0]);
    // メールアドレスの後ろ側や、英数字の途中から始まるものは、リンクにしない
    if (isBare && start > 0 && /[A-Za-z0-9@._/-]/.test(text[start - 1])) continue;
    const url = trimUrl(m[0]);
    if (!url) continue;
    push(text.slice(pos, start));
    out.push({ type: "link", text: url, href: isBare ? `https://${url}` : url });
    pos = start + url.length;
    TOKEN_RE.lastIndex = pos;
  }
  push(text.slice(pos));
  return out;
}

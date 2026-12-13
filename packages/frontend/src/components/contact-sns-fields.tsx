// =============================================================
// 外部人脈の「SNSのつながり」（Facebookメッセンジャー・LinkedIn・LINE）の入力欄と表示
// その人を見分けられるURLまたはIDを、1つずつ、自由な文字で登録する（すべて任意）。
// メールアドレスと同じく、登録した本人にだけ見える。
// =============================================================
export type SnsKey = "snsMessenger" | "snsLinkedin" | "snsLine";
export type SnsFieldValues = Record<SnsKey, string>;
export const EMPTY_SNS: SnsFieldValues = { snsMessenger: "", snsLinkedin: "", snsLine: "" };

export const SNS_DEFS: { key: SnsKey; label: string; icon: string; placeholder: string }[] = [
  { key: "snsMessenger", label: "Facebookメッセンジャー", icon: "💬", placeholder: "例: https://m.me/takahashi.kenichi（またはユーザー名）" },
  { key: "snsLinkedin", label: "LinkedIn", icon: "💼", placeholder: "例: https://www.linkedin.com/in/takahashi-kenichi" },
  { key: "snsLine", label: "LINE", icon: "🟢", placeholder: "例: LINEのID（takahashi_k）、または友だち追加のURL" },
];

/** 一覧のデータ（null や未設定を含む）から、入力欄用の文字にそろえる */
export function snsFromContact(c: Partial<Record<SnsKey, string | null>> | null | undefined): SnsFieldValues {
  return { snsMessenger: c?.snsMessenger ?? "", snsLinkedin: c?.snsLinkedin ?? "", snsLine: c?.snsLine ?? "" };
}

/** 送信用（前後の空白を取る。空欄は、そのまま空欄で送る＝登録済みの内容を消す） */
export function snsPayload(v: SnsFieldValues): SnsFieldValues {
  return { snsMessenger: v.snsMessenger.trim(), snsLinkedin: v.snsLinkedin.trim(), snsLine: v.snsLine.trim() };
}

export const hasSns = (c: Partial<Record<SnsKey, string | null>>): boolean => SNS_DEFS.some((d) => !!c[d.key]);

const inputStyle = { borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)" } as const;

export function ContactSnsFields({ value, onChange }: { value: SnsFieldValues; onChange: (patch: Partial<SnsFieldValues>) => void }) {
  return (
    <div className="mb-3">
      <p className="text-xs font-medium mb-1" style={{ color: "var(--color-ink-600)" }}>SNSのつながり（任意）</p>
      <div className="space-y-2">
        {SNS_DEFS.map((d) => (
          <div key={d.key}>
            <label className="block text-[11px] mb-0.5" style={{ color: "var(--color-ink-500)" }}>{d.icon} {d.label}</label>
            <input value={value[d.key]} maxLength={300} onChange={(e) => onChange({ [d.key]: e.target.value })} placeholder={d.placeholder}
              className="w-full px-3 py-2 rounded-xl border text-sm" style={inputStyle} />
          </div>
        ))}
      </div>
      <p className="text-[11px] mt-1" style={{ color: "var(--color-ink-400)" }}>
        🔒 その人だと分かるURLやIDを入れてください。あなただけに見えます（他のメンバーには表示されません）。空欄にすると、消せます
      </p>
    </div>
  );
}

// ---- 連絡先（メール・SNS）の表示。押せば、メール作成やSNSのページが開く ----
export type ContactReachSource = Partial<Record<SnsKey, string | null>> & { email?: string | null };
export type ContactReachItem = { key: "email" | SnsKey; icon: string; label: string; value: string; href: string | null };

const HTTP_RE = /^https?:\/\//i;

/** 登録された文字（URLまたはID）から、開けるリンク先を作る。作れないときは null（文字だけ表示する） */
function snsHref(key: SnsKey, raw: string): string | null {
  const v = raw.trim();
  if (HTTP_RE.test(v)) return v;
  if (key === "snsMessenger") {
    if (/^(www\.)?(m\.me|facebook\.com|fb\.com)\//i.test(v)) return `https://${v}`;
    if (/^[A-Za-z0-9._-]+$/.test(v)) return `https://m.me/${v}`;
  } else if (key === "snsLinkedin") {
    if (/^([a-z]{2,3}\.|www\.)?linkedin\.com\//i.test(v)) return `https://${v}`;
    if (/^[A-Za-z0-9_%-]+$/.test(v)) return `https://www.linkedin.com/in/${v}`;
  } else {
    if (/^(line\.me|lin\.ee)\//i.test(v)) return `https://${v}`;
    if (/^@[A-Za-z0-9._-]+$/.test(v)) return `https://line.me/R/ti/p/${v}`;
    if (/^[A-Za-z0-9._-]+$/.test(v)) return `https://line.me/R/ti/p/~${v}`;
  }
  return null;
}

/** 登録されている連絡先を、表示順（メール → Messenger → LinkedIn → LINE）の一覧にする */
function contactReachItems(c: ContactReachSource): ContactReachItem[] {
  const items: ContactReachItem[] = [];
  const email = c.email?.trim();
  if (email) items.push({ key: "email", icon: "✉️", label: "メール", value: email, href: `mailto:${email}` });
  for (const d of SNS_DEFS) {
    const v = c[d.key]?.trim();
    if (v) items.push({ key: d.key, icon: d.icon, label: d.label, value: v, href: snsHref(d.key, v) });
  }
  return items;
}

const linkStyle = { color: "var(--color-brand)" } as const;

/** 一覧用：1行にならべる小さな連絡先（メールはアドレス、SNSは名前を押せる） */
export function ContactReachInline({ contact }: { contact: ContactReachSource }) {
  const items = contactReachItems(contact);
  if (items.length === 0) return null;
  return (
    <p className="text-[11px] mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5" style={{ color: "var(--color-ink-500)" }}>
      {items.map((it) => {
        const text = it.key === "email" ? it.value : it.label;
        return it.href ? (
          <a key={it.key} href={it.href} target={it.key === "email" ? undefined : "_blank"} rel="noopener noreferrer" title={`${it.label}：${it.value}`}
            className="underline underline-offset-2 break-all" style={linkStyle}>{it.icon} {text}</a>
        ) : (
          <span key={it.key} title={`${it.label}：${it.value}`} className="break-all">{it.icon} {it.key === "email" ? it.value : `${it.label}：${it.value}`}</span>
        );
      })}
    </p>
  );
}

/** 詳細画面用：登録済みの連絡先を1つずつ、押せる形で見せる */
export function ContactReachList({ contact }: { contact: ContactReachSource }) {
  const items = contactReachItems(contact);
  if (items.length === 0) return null;
  return (
    <div className="mt-2 space-y-1">
      {items.map((it) => (
        <p key={it.key} className="text-xs break-all" style={{ color: "var(--color-ink-700)" }}>
          {it.icon} {it.label}：
          {it.href
            ? <a href={it.href} target={it.key === "email" ? undefined : "_blank"} rel="noopener noreferrer" className="underline underline-offset-2" style={linkStyle}>{it.value}</a>
            : it.value}
        </p>
      ))}
      <p className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>🔒 連絡先は、あなただけに見えます</p>
    </div>
  );
}

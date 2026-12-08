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

/** 詳細画面で、登録済みのSNSのつながりを見せる（URLならリンクにする） */
export function SnsLinks({ contact }: { contact: Partial<Record<SnsKey, string | null>> }) {
  const items = SNS_DEFS.filter((d) => !!contact[d.key]);
  if (items.length === 0) return null;
  return (
    <div className="mt-3 space-y-1">
      <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>SNSのつながり（あなただけに見えます）</p>
      {items.map((d) => {
        const v = contact[d.key] as string;
        const isUrl = /^https?:\/\//i.test(v);
        return (
          <p key={d.key} className="text-xs break-all" style={{ color: "var(--color-ink-700)" }}>
            {d.icon} {d.label}：
            {isUrl
              ? <a href={v} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" style={{ color: "var(--color-brand)" }}>{v}</a>
              : v}
          </p>
        );
      })}
    </div>
  );
}

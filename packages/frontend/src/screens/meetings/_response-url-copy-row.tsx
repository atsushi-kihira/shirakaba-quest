// =============================================================
// 候補日提示方式の回答用URL（ログイン不要）をコピーする行。
// 相手がメールをあまり確認しない場合に、申込者自身がDM等で直接送れるようにするため。
// =============================================================
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { OneOnOneDmMessage } from "@/components/oneonone-dm-message";

export function ResponseUrlCopyRow({ url, partnerName, note }: { url: string; partnerName?: string | null; note?: string | null }) {
  const [copied, setCopied] = useState(false);
  function handleCopy() {
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  return (
    <div className="mt-2 pt-2 space-y-1.5" style={{ borderTop: "1px solid var(--color-paper-300)" }}>
      <p className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>
        メールを確認してもらえない場合は、こちらのURLをDM等で直接お送りください（ログイン不要で選べます）
      </p>
      <button
        onClick={handleCopy}
        className="w-full py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5"
        style={{ background: copied ? "var(--color-success)" : "var(--color-paper-100)", color: copied ? "white" : "var(--color-ink-600)" }}
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {copied ? "コピーしました" : "回答用URLをコピー"}
      </button>
      <OneOnOneDmMessage partnerName={partnerName} url={url} note={note} />
    </div>
  );
}

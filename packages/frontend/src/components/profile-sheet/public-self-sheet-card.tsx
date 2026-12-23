// =============================================================
// メンバー詳細画面に出す「本人が公開している略歴・GAINS・1to1シート」
//   ・本人が「メンバーに公開」にしているときだけ出る（API が、公開していない人には何も返さない）
//   ・連絡手段は、1to1をした相手にだけ見える
// =============================================================
import { Loader2 } from "lucide-react";
import { ProfileSheetTable } from "./profile-sheet-table";
import { selfToFields, usePublicSelfSheet } from "./self-sheet-shared";

export function PublicSelfSheetCard({ memberId, memberName, admin = false }: { memberId: string; memberName: string; admin?: boolean }) {
  const { data: sheet, isLoading } = usePublicSelfSheet(memberId, true, admin);
  if (isLoading) return <div className="flex justify-center py-4"><Loader2 size={18} className="animate-spin" style={{ color: "var(--color-brand)" }} /></div>;
  if (!sheet) return null;
  return (
    <section className="card-paper rounded-3xl p-5" aria-label={`${memberName}さんの略歴・GAINS・1to1シート`}>
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 mb-1">
        <h2 className="text-base font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
          📋 {memberName}さんの自己紹介シート
        </h2>
        <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full" style={{ background: "rgba(212,160,59,0.18)", color: "var(--color-ink-700)" }}>
          👥 本人が公開しています
        </span>
      </div>
      <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
        {memberName}さんが、自分の略歴シート・GAINSシート・1to1シートから整理して、メンバーに公開している内容です。
      </p>
      <ProfileSheetTable sheet={selfToFields(sheet)} columns={!admin} hideKeys={sheet.contactLocked ? ["oneononeDate", "impression", "contactInfo"] : ["oneononeDate", "impression"]} />
      {sheet.contactLocked && (
        <p className="text-xs mt-2 flex items-center gap-1.5" style={{ color: "var(--color-ink-500)" }}>
          🔒 連絡手段は、1to1を完了すると見られます
        </p>
      )}
      <p className="text-[11px] mt-2" style={{ color: "var(--color-ink-400)" }}>最終更新: {new Date(sheet.updatedAt * 1000).toLocaleDateString("ja-JP")}</p>
    </section>
  );
}

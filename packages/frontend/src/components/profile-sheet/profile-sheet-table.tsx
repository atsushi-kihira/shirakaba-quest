// =============================================================
// 紹介シートの表（「項目」と「内容」の2列で、添付の表のように見せる）
//   ・会社・屋号は、ホームページが分かっていればリンクにする。その下に「事業内容」の行を出す
//   ・「紹介してほしい相手」の下などに、画面ごとの行（紹介できそうな人など）を差し込める
//   ・columns を指定すると、PCでは項目を2列に並べる（詳細画面用。スマホは表のまま）
// =============================================================
import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { ProfileSheet, ProfileSheetFields } from "@shared/types";
import { LinkifiedText } from "@/components/linkified-text";
import { SHEET_FIELDS } from "./profile-sheet-shared";

type FieldKey = (typeof SHEET_FIELDS)[number]["key"];
export type SheetExtraRow = { after: FieldKey; label: string; node: ReactNode };

type Props = {
  sheet: ProfileSheet | ProfileSheetFields;
  /** 事業内容の行の中身を差し替える（自動取得の状況の表示など）。省略時は保存された事業内容を出す */
  companyDescriptionNode?: ReactNode;
  /** 項目の下に差し込む行 */
  extraRows?: SheetExtraRow[];
  /** 「タグ」の行の中身を差し替える（同じタグの人へのリンクなど）。省略時は、タグを並べるだけ */
  tagsNode?: ReactNode;
  /** 出さない項目（自分自身のシートでは、「1to1した日」「自分から見た印象」を出さない） */
  hideKeys?: FieldKey[];
  /** PCでは項目を2列に並べる */
  columns?: boolean;
};

const NONE = <span style={{ color: "var(--color-ink-300)" }}>記載なし</span>;

type RowData = {
  key: string;
  label: string;
  node: ReactNode;
  /** 2列表示のとき、横幅いっぱいにする（差し込みの行と、長い文章の項目） */
  wide?: boolean;
  /** 横幅いっぱいにした長い文章は、中身を2列に分けて読みやすくする */
  splitText?: boolean;
};

/** 片方の列だけが極端に長くならないように、長い文章の項目かどうかを見る */
const isLongText = (v: string) => v.length > 400 || v.split("\n").length > 14;

function TableRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr style={{ borderTop: "1px solid var(--color-paper-300)" }}>
      <th className="text-left font-semibold text-xs px-3 py-2.5 align-top" style={{ color: "var(--color-ink-700)" }}>{label}</th>
      <td className="px-3 py-2.5 align-top whitespace-pre-wrap break-words" style={{ color: "var(--color-ink-800)" }}>{children}</td>
    </tr>
  );
}

/** 2列表示：PCでは「見出しが上・中身が下」の枠を2列に流し込む。スマホは表と同じ見た目（左に項目・右に内容） */
function ColumnList({ rows }: { rows: RowData[] }) {
  return (
    <dl className="text-sm rounded-2xl overflow-hidden border border-paper-300 lg:border-0 lg:rounded-none lg:overflow-visible lg:columns-2 lg:gap-3">
      <div aria-hidden className="flex lg:hidden font-semibold text-xs bg-paper-200" style={{ color: "var(--color-ink-600)" }}>
        <span className="w-28 sm:w-44 shrink-0 px-3 py-2">項目</span>
        <span className="px-3 py-2">内容</span>
      </div>
      {rows.map((r) => (
        <div key={r.key}
          className={`flex lg:block border-t border-paper-300 lg:border lg:rounded-2xl lg:overflow-hidden lg:mb-3 ${r.wide ? "lg:[column-span:all]" : "lg:break-inside-avoid"}`}>
          <dt className="w-28 sm:w-44 shrink-0 font-semibold text-xs px-3 py-2.5 lg:w-auto lg:py-1.5 lg:bg-paper-200" style={{ color: "var(--color-ink-700)" }}>{r.label}</dt>
          <dd className={`flex-1 min-w-0 px-3 py-2.5 whitespace-pre-wrap break-words ${r.splitText ? "lg:columns-2 lg:gap-8" : ""}`} style={{ color: "var(--color-ink-800)" }}>{r.node}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ProfileSheetTable({ sheet, companyDescriptionNode, extraRows = [], tagsNode, hideKeys = [], columns = false }: Props) {
  const rows: RowData[] = SHEET_FIELDS.filter((f) => !hideKeys.includes(f.key)).flatMap((f) => {
    const value = sheet[f.key];
    const out: RowData[] = [];
    if (f.key === "company") {
      out.push({
        key: "company",
        label: f.label,
        node: value ? (
          sheet.companyUrl ? (
            <a href={sheet.companyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2" style={{ color: "var(--color-brand)" }}>
              {value}<ExternalLink size={12} aria-label="会社のホームページを開く" />
            </a>
          ) : value
        ) : NONE,
      });
      out.push({
        key: "companyDescription",
        label: "事業内容",
        node: companyDescriptionNode ?? (sheet.companyDescription ? <LinkifiedText text={sheet.companyDescription} newTab /> : NONE),
      });
    } else {
      const long = isLongText(value);
      out.push({ key: f.key, label: f.label, node: value ? <LinkifiedText text={value} newTab /> : NONE, wide: long, splitText: long });
    }
    for (const ex of extraRows.filter((e) => e.after === f.key)) out.push({ key: `extra-${ex.label}`, label: ex.label, node: ex.node, wide: true });
    return out;
  });
  rows.push({
    key: "tags",
    label: "タグ",
    node: tagsNode ?? (sheet.tags.length > 0 ? (
      <div className="flex flex-wrap gap-1.5">
        {sheet.tags.map((t) => (
          <span key={t} className="px-2 py-0.5 rounded-full text-[11px]" style={{ background: "rgba(212,160,59,0.18)", color: "var(--color-ink-700)" }}>#{t}</span>
        ))}
      </div>
    ) : NONE),
  });

  if (columns) return <ColumnList rows={rows} />;

  return (
    <div className="rounded-2xl overflow-hidden" style={{ border: "1px solid var(--color-paper-300)" }}>
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr style={{ background: "var(--color-paper-200)" }}>
            <th className="text-left font-semibold text-xs px-3 py-2 w-28 sm:w-44 align-top" style={{ color: "var(--color-ink-600)" }}>項目</th>
            <th className="text-left font-semibold text-xs px-3 py-2" style={{ color: "var(--color-ink-600)" }}>内容</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => <TableRow key={r.key} label={r.label}>{r.node}</TableRow>)}
        </tbody>
      </table>
    </div>
  );
}

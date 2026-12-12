// =============================================================
// 管理画面「トレーニングレポート」— 受講状況の表（レポートと同じ並び・緑＝受講済み）と、上の集計
// 入会1年以上の人の「未受講」は、「一度も受けていない」のか「期限切れ」なのか区別できないので、見た目を分けて説明する
// =============================================================
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import {
  COUNTED_KEYS, JOURNEY_KEYS, TRAINING_DEFS, TRAINING_GROUP_LABEL, countTaken, footerMatches, perTrainingRate, summarizeRate,
  type CellStatus, type TrainingDef, type TrainingGroup,
} from "@shared/training";
import { fmtJpDate } from "./_stats-shared";
import { TrainingNameButton } from "./_training-info";
import { evaluateRow, shortDate, type RowEvaluation, type TrainingLookups, type TrainingReportData } from "./_training-shared";

const GROUPS: TrainingGroup[] = ["journey", "leader", "reference"];

type CellLook = { label: string; className?: string; bg?: string; color: string; title?: string; bold?: boolean };

function cellLook(def: TrainingDef, status: CellStatus, leaderTrack: boolean): CellLook {
  if (status.kind === "taken") {
    const label = status.date ? shortDate(status.date) : "受講済";
    return def.group === "reference"
      ? { label, bg: "var(--color-paper-200)", color: "var(--color-ink-600)" }
      : { label, className: "mtlr-green", color: "var(--color-ink-900)", bold: true };
  }
  // 任意・参考の講座は、受けていなくても目立たせない（運営・リーダー志向の人は、ふつうに表示する）
  if (def.group === "reference" || (def.group === "leader" && !leaderTrack)) {
    return { label: "－", color: "var(--color-ink-300)", title: def.group === "reference" ? "参考データのため、未受講でも数えません" : "任意の講座です" };
  }
  switch (status.kind) {
    case "notYet":
      return { label: "未受講", color: "var(--color-ink-400)", title: "入会から1年未満なので、まだ一度も受けていません" };
    case "expiredMaybe":
      return {
        label: "期限切れ？", className: "mtlr-yellow", color: "var(--color-ink-900)",
        title: `過去の取り込みでは受講の記録があります${status.lastDate ? `（${shortDate(status.lastDate)}）` : ""}。受講から1年以上たち、期限が切れている可能性があります`,
      };
    case "unclear":
      return { label: "未受講？", bg: "var(--color-paper-200)", color: "var(--color-ink-600)", title: "この1年間の記録がありません。一度も受けていないのか、受講から1年以上たっているのかは、このレポートだけでは区別できません" };
    default:
      return { label: "未受講", color: "var(--color-ink-400)", title: "入会日が登録されていないため、受けたことがないのか判断できません" };
  }
}

/** 上の集計（人数・受講件数・受講率）。レポートの末尾に印刷されている合計と照らして、読み取りが合っているかも見せる */
export function TrainingSummary({ report }: { report: TrainingReportData }) {
  const cells = report.rows.map((r) => r.cells);
  const all = summarizeRate(cells, COUNTED_KEYS);
  const journey = summarizeRate(cells, JOURNEY_KEYS);
  const printed = report.printed;
  const check = footerMatches(report.rows.map((r) => r.cells), printed);
  const matches = check ? check.ok : null;

  const cards: { label: string; value: string; note: string }[] = [
    { label: "人数", value: `${all.people}人`, note: "" },
    { label: "受講件数の合計", value: `${all.taken}件`, note: `${all.people}人 × ${COUNTED_KEYS.length}講座 のうち` },
    { label: "受講率（レポートと同じ数え方）", value: `${all.rate}%`, note: `メンバーズフォーラムを除く${COUNTED_KEYS.length}講座` },
    { label: "基本のトレーニングだけの受講率", value: `${journey.rate}%`, note: `全員が対象の${JOURNEY_KEYS.length}講座（任意の講座を除く）` },
  ];
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="card-paper px-4 py-3">
            <div className="text-xs" style={{ color: "var(--color-ink-500)" }}>{c.label}</div>
            <div className="text-2xl font-semibold tabular-nums" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>{c.value}</div>
            {c.note && <div className="text-[11px] mt-0.5" style={{ color: "var(--color-ink-500)" }}>{c.note}</div>}
          </div>
        ))}
      </div>
      {matches !== null && printed && (
        <p className="text-xs flex items-center gap-1.5" style={{ color: matches ? "var(--color-success-dk)" : "var(--color-brand-dk)" }}>
          {matches ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
          {matches
            ? `レポートの末尾の合計（${printed.headcount}人・${printed.total}件・${printed.rate}%）と一致しています。${check?.includesLast ? "（この月のレポートは、最後の列「その他」の受講も合計に含めて数えています）" : ""}`
            : `レポートの末尾の合計（${printed.headcount}人・${printed.total}件）と、読み取った数（${all.people}人・${all.taken}件）が違います。取り込みを確認してください。`}
        </p>
      )}
    </div>
  );
}

type SortMode = "report" | "fewest" | "most";

type TrainingTableProps = {
  reports: TrainingReportData[];
  reportIndex: number;
  lookups: TrainingLookups;
  selectedPersonKey?: string | null;
  /** 名前を押したときの動作。渡さなければ名前は押せない（マイページで自分の1行だけを見せるとき） */
  onSelect?: (personKey: string) => void;
  /** 1人だけの表示（並び替え・人数・全員の合計の行を出さない） */
  single?: boolean;
  /** 指定すると、各行の「状態」を、これで決める（メンバー向けの一覧で、サーバーが計算した状態を使うとき） */
  evaluate?: (row: TrainingReportData["rows"][number]) => RowEvaluation;
  /** 名前を押したときの行き先。null の行は、押せない名前にする（指定すると onSelect より優先） */
  rowHref?: (row: TrainingReportData["rows"][number]) => string | null;
  /** 名前のリンクの説明（title） */
  rowHrefTitle?: string;
  /** 「運営・リーダー志向」「入会日不明」の表示を出さない（メンバー向け。他の人の入会日や志向は見せない） */
  hidePersonNotes?: boolean;
};

export function TrainingTable({ reports, reportIndex, lookups, selectedPersonKey, onSelect, single = false, evaluate, rowHref, rowHrefTitle, hidePersonNotes = false }: TrainingTableProps) {
  const report = reports[reportIndex];
  const [sort, setSort] = useState<SortMode>("most"); // 初期表示は、受講済数の多い順（同じ数のときは、レポートの並び順）

  const evaluated = useMemo(() => report.rows.map((row, i) => ({ row, i, ev: evaluate ? evaluate(row) : evaluateRow(row, reports, reportIndex, lookups) })), [report, reports, reportIndex, lookups, evaluate]);
  const rows = useMemo(() => {
    if (sort === "report") return evaluated;
    const sign = sort === "fewest" ? 1 : -1;
    return [...evaluated].sort((a, b) => (countTaken(a.row.cells) - countTaken(b.row.cells)) * sign || a.i - b.i);
  }, [evaluated, sort]);

  const groupSpan = (g: TrainingGroup) => TRAINING_DEFS.filter((d) => d.group === g).length;
  const cells = report.rows.map((r) => r.cells);

  return (
    <div className="card-paper overflow-hidden">
      <div className="px-4 py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2" style={{ borderBottom: "1px solid var(--color-paper-300)" }}>
        <div className="font-semibold text-sm" style={{ color: "var(--color-ink-800)" }}>
          🎓 トレーニングレポート&emsp;<span className="font-normal" style={{ color: "var(--color-ink-600)" }}>BNI 白樺</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="text-xs" style={{ color: "var(--color-ink-500)" }}>
            {fmtJpDate(report.periodFrom)} 〜 {fmtJpDate(report.periodTo)}{!single && <>&emsp;／&emsp;{report.rows.length}人</>}
          </div>
          {!single && (
            <label className="text-xs flex items-center gap-1.5" style={{ color: "var(--color-ink-600)" }}>
              並び順
              <select value={sort} onChange={(e) => setSort(e.target.value as SortMode)} className="rounded-lg px-2 py-1 text-xs"
                style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }}>
                <option value="report">レポートの並び順</option>
                <option value="fewest">受講済数が少ない順</option>
                <option value="most">受講済数が多い順</option>
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse" style={{ minWidth: 1100 }}>
          <thead>
            <tr style={{ background: "var(--color-paper-200)" }}>
              <th className="sticky left-0 z-10" style={{ background: "var(--color-paper-200)" }} />
              <th />
              {GROUPS.map((g) => (
                <th key={g} colSpan={groupSpan(g)} className="px-2 py-1 text-[11px] font-semibold" style={{ color: "var(--color-ink-600)", borderLeft: "1px solid var(--color-paper-300)" }}>
                  {TRAINING_GROUP_LABEL[g]}
                </th>
              ))}
            </tr>
            <tr>
              <th className="sticky left-0 z-10 px-3 py-2 text-left font-semibold text-white whitespace-nowrap" style={{ background: "var(--color-brand)" }}>メンバー名</th>
              <th className="px-2 py-2 font-semibold text-white whitespace-nowrap" style={{ background: "var(--color-brand)" }}>受講済数</th>
              {TRAINING_DEFS.map((d) => (
                <th key={d.key} className="p-0" style={{ background: "var(--color-brand)" }}>
                  <TrainingNameButton def={d} url={lookups.urlByKey.get(d.key)}
                    className="w-full px-1.5 py-2 text-xs font-semibold text-white hover:bg-white/15 transition leading-tight min-w-[64px]">
                    {d.header}
                  </TrainingNameButton>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, ev }) => {
              const isSel = row.personKey === selectedPersonKey;
              const leader = lookups.leaderKeys.has(row.personKey);
              const bg = isSel ? "var(--color-paper-200)" : "var(--color-paper-50)";
              return (
                <tr key={row.personKey} style={{ background: isSel ? "var(--color-paper-200)" : undefined, borderBottom: "1px solid var(--color-paper-300)" }}>
                  <td className="sticky left-0 z-10 px-3 py-1.5 whitespace-nowrap" style={{ background: bg }}>
                    {rowHref ? (
                      (() => {
                        const href = rowHref(row);
                        return href ? (
                          <Link to={href} title={rowHrefTitle} className="font-medium underline-offset-2 hover:underline" style={{ color: "var(--color-ink-900)" }}>{row.displayName}</Link>
                        ) : (
                          <span className="font-medium" style={{ color: "var(--color-ink-900)" }}>{row.displayName}</span>
                        );
                      })()
                    ) : onSelect ? (
                      <button type="button" onClick={() => onSelect(row.personKey)} title="このメンバーの受講状況とおすすめを見る"
                        className="font-medium underline-offset-2 hover:underline text-left" style={{ color: "var(--color-ink-900)" }}>
                        {row.displayName}
                      </button>
                    ) : (
                      <span className="font-medium" style={{ color: "var(--color-ink-900)" }}>{row.displayName}</span>
                    )}
                    {!hidePersonNotes && leader && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: "var(--color-paper-300)", color: "var(--color-ink-700)" }}>運営・リーダー志向</span>}
                    {!hidePersonNotes && ev.months === null && <span className="ml-1.5 text-[10px]" style={{ color: "var(--color-ink-400)" }} title="入会日が分からないため、入会からの期間を使った判断ができません">入会日不明</span>}
                  </td>
                  <td className="px-2 py-1.5 text-center tabular-nums font-semibold" style={{ color: "var(--color-ink-900)" }}>{countTaken(row.cells)}</td>
                  {TRAINING_DEFS.map((d) => {
                    const look = cellLook(d, ev.statuses[d.key], leader);
                    return (
                      <td key={d.key} title={look.title} className={`px-1.5 py-1.5 text-center whitespace-nowrap tabular-nums text-xs ${look.className ?? ""}`}
                        style={{ background: look.bg, color: look.color, fontWeight: look.bold ? 600 : 400, borderLeft: "1px solid var(--color-paper-300)" }}>
                        {look.label}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {!single && <tfoot>
            <tr style={{ background: "var(--color-paper-200)", borderTop: "2px solid var(--color-paper-400)" }}>
              <td className="sticky left-0 z-10 px-3 py-1.5 text-xs font-semibold" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>受講した人数</td>
              <td />
              {TRAINING_DEFS.map((d) => <td key={d.key} className="px-1.5 py-1.5 text-center text-xs tabular-nums font-semibold" style={{ borderLeft: "1px solid var(--color-paper-300)" }}>{perTrainingRate(cells, d.key).taken}</td>)}
            </tr>
            <tr style={{ background: "var(--color-paper-200)" }}>
              <td className="sticky left-0 z-10 px-3 py-1.5 text-xs font-semibold" style={{ background: "var(--color-paper-200)", color: "var(--color-ink-700)" }}>受講率</td>
              <td />
              {TRAINING_DEFS.map((d) => <td key={d.key} className="px-1.5 py-1.5 text-center text-xs tabular-nums" style={{ borderLeft: "1px solid var(--color-paper-300)", color: d.group === "reference" ? "var(--color-ink-400)" : "var(--color-ink-800)" }}>{perTrainingRate(cells, d.key).rate}%</td>)}
            </tr>
          </tfoot>}
        </table>
      </div>

      <div className="px-4 py-3 text-xs space-y-1" style={{ borderTop: "1px solid var(--color-paper-300)", color: "var(--color-ink-600)" }}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span><span className="inline-block px-1.5 mtlr-green rounded" style={{ color: "var(--color-ink-900)" }}>26/1/30</span> 受講済み（日付）</span>
          <span><span className="inline-block px-1.5 mtlr-green rounded" style={{ color: "var(--color-ink-900)" }}>受講済</span> 受講済み（日付なし）</span>
          <span><span style={{ color: "var(--color-ink-400)" }}>未受講</span> 入会1年未満で、まだ受けていない</span>
          <span><span className="inline-block px-1.5 rounded" style={{ background: "var(--color-paper-200)" }}>未受講？</span> 入会1年以上で、区別がつかない</span>
          <span><span className="inline-block px-1.5 mtlr-yellow rounded" style={{ color: "var(--color-ink-900)" }}>期限切れ？</span> 過去の取り込みでは受講済み</span>
        </p>
        <p>
          レポートは「過去12か月」の記録です。<b>入会から1年以上の人の「未受講？」</b>は、一度も受けていないのか、受けて1年以上たったのか、このレポートだけでは区別できません。毎月取り込むと、前の月に受講の記録がある講座は「期限切れ？」と分かるようになります。
          講座名を押すと、説明が開きます。メンバーズフォーラムは参考データで、受講率に含めません。
        </p>
      </div>
    </div>
  );
}


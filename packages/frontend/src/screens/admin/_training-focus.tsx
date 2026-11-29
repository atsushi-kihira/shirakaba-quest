// =============================================================
// 管理画面「トレーニングレポート」— 入会初期の「推奨期間」のフォーカス
// ガイドで「入会から2か月以内」「6か月以内」の受講が推奨されている講座を、入会1年未満の人ごとに見る。
// 推奨期間を過ぎても受けていない講座には、受講を勧める説明を出す。
// =============================================================
import { useMemo } from "react";
import { FOCUS_KEYS, TRAINING_BY_KEY, isTaken, overdueMessage, type FocusState, type TrainingKey } from "@shared/training";
import { mtlrYmLabel } from "@shared/mtlr";
import { TrainingNameButton } from "./_training-info";
import { FOCUS_STATE_CLASS, FOCUS_STATE_LABEL, focusItems, rowTenure, type FocusItem, type TrainingLookups, type TrainingReportData } from "./_training-shared";

type Person = {
  personKey: string;
  displayName: string;
  months: number;
  items: FocusItem[];
  overdue: TrainingKey[];
};

const STATE_ORDER: FocusState[] = ["overdue", "due", "upcoming", "done"];

export function TrainingFocus({ report, lookups, onSelect }: { report: TrainingReportData; lookups: TrainingLookups; onSelect: (personKey: string) => void }) {
  const { people, unknown } = useMemo(() => {
    const people: Person[] = [];
    const unknown: string[] = [];
    for (const row of report.rows) {
      const months = rowTenure(row, report, lookups);
      if (months === null) { unknown.push(row.displayName); continue; }
      if (months >= 12) continue;
      const items = focusItems(row, months);
      people.push({ personKey: row.personKey, displayName: row.displayName, months, items, overdue: items.filter((i) => i.state === "overdue").map((i) => i.key) });
    }
    people.sort((a, b) => b.overdue.length - a.overdue.length || a.months - b.months);
    return { people, unknown };
  }, [report, lookups]);

  const withOverdue = people.filter((p) => p.overdue.length > 0);

  return (
    <div className="space-y-4">
      <div className="card-paper p-5">
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>🎯 入会初期の「受ける時期」の確認</h2>
        <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
          白樺チャプターのトレーニング受講ガイドでは、<b>入会から2か月以内</b>（MSP・アクセラレーター）と、<b>6か月以内</b>（MSアドオン・ネットワーキング・チャプター・BNIベーシック・キースキルズ）の受講をおすすめしています。
          入会から1年未満の方が、この時期に受けられているかを、{mtlrYmLabel(report.ym)}末のレポートで確認できます。
        </p>
        <div className="grid grid-cols-3 gap-3 mt-4">
          <Stat label="入会1年未満" value={`${people.length}人`} />
          <Stat label="推奨期間を過ぎて未受講がある人" value={`${withOverdue.length}人`} alert={withOverdue.length > 0} />
          <Stat label="入会日が分からない人" value={`${unknown.length}人`} />
        </div>
        {unknown.length > 0 && (
          <p className="text-xs mt-3" style={{ color: "var(--color-ink-500)" }}>
            入会日が分からない人（{unknown.slice(0, 8).join("、")}{unknown.length > 8 ? " ほか" : ""}）は、入会からの期間が分からないため、ここには出ません。
            メンバーのプロフィールに入会日を入れるか、「取り込み・管理」で名前をメンバーに結びつけてください。
          </p>
        )}
      </div>

      {/* 講座ごと：お誘いする人 */}
      <div className="card-paper p-5">
        <h3 className="font-semibold text-sm mb-1" style={{ color: "var(--color-ink-800)" }}>👥 講座ごとの、受講をおすすめしたい人</h3>
        <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>同じ講座が必要な人をまとめて「一緒に申し込みましょう」とお誘いするときに使えます。名前を押すと、その人の説明が開きます。</p>
        <div className="space-y-3">
          {FOCUS_KEYS.map((key) => {
            const def = TRAINING_BY_KEY[key];
            const per = (state: FocusState) => people.filter((p) => p.items.some((i) => i.key === key && i.state === state));
            const overdue = per("overdue");
            const due = per("due");
            const done = per("done");
            return (
              <div key={key} className="rounded-xl px-3 py-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <TrainingNameButton def={def} url={lookups.urlByKey.get(key)} className="text-sm font-semibold underline-offset-2 hover:underline" style={{ color: "var(--color-ink-900)" }} />
                  <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>{def.timing}</span>
                  <span className="text-xs ml-auto" style={{ color: "var(--color-ink-600)" }}>受講済み {done.length}人 ／ いま受ける時期 {due.length}人 ／ 期間を過ぎて未受講 {overdue.length}人</span>
                </div>
                {(overdue.length > 0 || due.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {overdue.map((p) => <PersonPill key={p.personKey} name={p.displayName} cls="mtlr-red" onClick={() => onSelect(p.personKey)} title="推奨期間を過ぎて、まだ受けていません" />)}
                    {due.map((p) => <PersonPill key={p.personKey} name={p.displayName} cls="mtlr-yellow" onClick={() => onSelect(p.personKey)} title="いま受ける時期です" />)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-xs mt-3 flex flex-wrap gap-3" style={{ color: "var(--color-ink-500)" }}>
          <span><span className="inline-block px-1.5 rounded mtlr-red" style={{ color: "var(--color-ink-900)" }}>赤</span> 推奨期間を過ぎて未受講</span>
          <span><span className="inline-block px-1.5 rounded mtlr-yellow" style={{ color: "var(--color-ink-900)" }}>黄</span> いま受ける時期</span>
        </p>
      </div>

      {/* 人ごと */}
      <div className="space-y-3">
        <h3 className="font-semibold text-sm" style={{ color: "var(--color-ink-800)" }}>🙋 入会1年未満の人ごとの状況（推奨期間を過ぎている人が先頭）</h3>
        {people.length === 0 ? (
          <p className="text-sm card-paper p-5" style={{ color: "var(--color-ink-600)" }}>入会1年未満で、入会日が分かる人はいません。</p>
        ) : people.map((p) => (
          <div key={p.personKey} className="card-paper p-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2">
              <button type="button" onClick={() => onSelect(p.personKey)} className="font-semibold underline-offset-2 hover:underline" style={{ color: "var(--color-ink-900)" }}>{p.displayName}</button>
              <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>入会から{p.months}か月目</span>
              {p.overdue.length > 0 && <span className="text-xs px-2 py-0.5 rounded-full mtlr-red" style={{ color: "var(--color-ink-900)" }}>期間を過ぎて未受講 {p.overdue.length}講座</span>}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[...p.items].sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state)).map((i) => (
                <span key={i.key} title={`${TRAINING_BY_KEY[i.key].label}：${FOCUS_STATE_LABEL[i.state]}`}
                  className={`text-xs px-2 py-0.5 rounded-full ${FOCUS_STATE_CLASS[i.state]}`}
                  style={i.state === "upcoming" ? { background: "var(--color-paper-200)", color: "var(--color-ink-600)" } : { color: "var(--color-ink-900)" }}>
                  {TRAINING_BY_KEY[i.key].header}
                </span>
              ))}
            </div>
            {p.overdue.length > 0 && (
              <details className="mt-2">
                <summary className="text-xs cursor-pointer" style={{ color: "var(--color-ink-600)" }}>受講をおすすめする説明を見る</summary>
                <ul className="mt-2 space-y-2">
                  {p.overdue.map((k) => (
                    <li key={k} className="text-sm leading-relaxed rounded-xl px-3 py-2" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-800)" }}>{overdueMessage(TRAINING_BY_KEY[k])}</li>
                  ))}
                </ul>
              </details>
            )}
            {p.items.every((i) => isTaken(report.rows.find((r) => r.personKey === p.personKey)?.cells[i.key])) && (
              <p className="text-xs mt-1" style={{ color: "var(--color-success-dk)" }}>✅ 入会初期の講座は、すべて受講済みです。</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
      <div className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>{label}</div>
      <div className="text-xl font-semibold tabular-nums" style={{ color: alert ? "var(--color-brand-dk)" : "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>{value}</div>
    </div>
  );
}

function PersonPill({ name, cls, onClick, title }: { name: string; cls: string; onClick: () => void; title: string }) {
  return (
    <button type="button" onClick={onClick} title={title} className={`text-xs px-2.5 py-0.5 rounded-full ${cls}`} style={{ color: "var(--color-ink-900)" }}>{name}</button>
  );
}

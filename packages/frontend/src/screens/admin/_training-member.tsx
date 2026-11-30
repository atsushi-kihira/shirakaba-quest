// =============================================================
// 管理画面「トレーニングレポート」— メンバー1人の受講状況と、おすすめ（表の名前を押すと、表の下に出る）
// ・入会1年未満の人 … 入会初期の「推奨期間」（2か月・6か月）に受けているかを見て、過ぎていれば受講を勧める説明を出す
// ・入会1年以上の人 … 「未受講」が、受けたことがないのか、期限切れなのか区別できないことを伝える
// =============================================================
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import {
  COUNTED_KEYS, JOURNEY_KEYS, TRAINING_BY_KEY, TRAINING_DEFS, countTaken, isTaken, overdueMessage, summarizeRate, veteranMessage,
} from "@shared/training";
import type { FocusState } from "@shared/training";
import { mtlrYmLabel } from "@shared/mtlr";
import { ChartCard, TrendChart } from "./_stats-charts";
import { TrainingNameButton } from "./_training-info";
import {
  FOCUS_STATE_CLASS, FOCUS_STATE_LABEL, TRAINING_QUERY_KEY, evaluateRow, focusItems, isFirstYear, shortDate, ymShort,
  type TrainingLookups, type TrainingReportData,
} from "./_training-shared";

function fmtJoined(joined: string): string {
  return `${joined.slice(0, 4)}年${Number(joined.slice(5, 7))}月`;
}

type Props = {
  reports: TrainingReportData[];
  reportIndex: number;
  personKey: string;
  lookups: TrainingLookups;
  /** フラグ（運営・リーダー志向）を変えられるか。「メンバートラフィックライトレポート」タイプの管理者は変えられない */
  canEdit: boolean;
  onClose: () => void;
};

export function TrainingMemberPanel({ reports, reportIndex, personKey, lookups, canEdit, onClose }: Props) {
  const qc = useQueryClient();
  const report = reports[reportIndex];
  const row = report.rows.find((r) => r.personKey === personKey);
  const flag = useMutation({
    mutationFn: (leaderTrack: boolean) => api.put("/admin/training/flags", { personKey, leaderTrack }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: TRAINING_QUERY_KEY }); },
  });
  if (!row) return null;

  const ev = evaluateRow(row, reports, reportIndex, lookups);
  const member = row.memberId ? lookups.memberById.get(row.memberId) : null;
  const leader = lookups.leaderKeys.has(personKey);
  const joined = member?.joinedDate ?? null;
  const first = isFirstYear(ev.months);
  const taken = countTaken(row.cells);

  // 月ごとの受講済数
  const hist = reports.slice(0, reportIndex + 1).flatMap((r) => {
    const x = r.rows.find((y) => y.personKey === personKey);
    return x ? [{ ym: r.ym, all: countTaken(x.cells), journey: JOURNEY_KEYS.filter((k) => isTaken(x.cells[k])).length }] : [];
  });

  // 入会1年未満：推奨期間のある講座
  const items = first && ev.months !== null ? focusItems(row, ev.months) : [];
  const order: Record<FocusState, number> = { overdue: 0, due: 1, upcoming: 2, done: 3 };
  items.sort((a, b) => order[a.state] - order[b.state]);

  // 入会1年以上（または入会日が分からない）：基本の講座で、記録のないもの
  const missingJourney = !first ? JOURNEY_KEYS.filter((k) => !isTaken(row.cells[k])) : [];
  const missingLeader = leader ? TRAINING_DEFS.filter((d) => d.group === "leader" && !isTaken(row.cells[d.key])) : [];
  const tltMissing = first && !isTaken(row.cells.tlt);

  return (
    <div className="card-paper p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>
            {member?.emoji ?? "🙂"} {row.displayName}
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--color-ink-600)" }}>
            {ev.months !== null && joined
              ? <>入会 {fmtJoined(joined)}（{mtlrYmLabel(report.ym)}末で入会から{ev.months}か月目）{first ? "・入会1年未満" : "・入会1年以上"}</>
              : row.memberId
                ? "入会日が登録されていません（メンバーのプロフィールに入会日を入れると、入会からの期間で判断できます）"
                : "アプリのメンバーと結びついていません（「取り込み・管理」の「名前のひも付け」で設定できます）"}
            &emsp;／&emsp;受講済み {taken} / {COUNTED_KEYS.length} 講座
          </p>
        </div>
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg"
          style={{ background: "var(--color-paper-50)", color: "var(--color-ink-600)", border: "1px solid var(--color-paper-300)" }}>
          <X size={12} />閉じる
        </button>
      </div>

      <label className="flex items-start gap-2 text-sm" style={{ color: "var(--color-ink-800)" }}>
        <input type="checkbox" className="mt-1" checked={leader} disabled={!canEdit || flag.isPending} onChange={(e) => flag.mutate(e.target.checked)} />
        <span>
          運営・リーダー志向（ディレクター、ディレクター志望、アンバサダーなど）
          <span className="block text-xs" style={{ color: "var(--color-ink-500)" }}>
            チェックすると、BNIスタンダード（モジュール1・2）とアンバサダーが、おすすめに出ます。{!canEdit && "（この権限では変更できません）"}
          </span>
        </span>
        {flag.isPending && <Loader2 size={14} className="animate-spin mt-1" />}
      </label>
      {flag.isError && <p className="text-sm" style={{ color: "var(--color-brand-dk)" }} role="alert">{flag.error instanceof ApiError ? flag.error.message : "保存できませんでした。"}</p>}

      {first && (
        <section>
          <h3 className="font-semibold text-sm mb-2" style={{ color: "var(--color-ink-800)" }}>🎯 入会初期の「受ける時期」</h3>
          <ul className="space-y-2">
            {items.map(({ key, state }) => {
              const def = TRAINING_BY_KEY[key];
              const date = row.cells[key];
              return (
                <li key={key} className="rounded-xl px-3 py-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${FOCUS_STATE_CLASS[state]}`} style={state === "upcoming" ? { background: "var(--color-paper-200)", color: "var(--color-ink-600)" } : { color: "var(--color-ink-900)" }}>
                      {FOCUS_STATE_LABEL[state]}
                    </span>
                    <TrainingNameButton def={def} url={lookups.urlByKey.get(key)} className="text-sm font-medium underline-offset-2 hover:underline" style={{ color: "var(--color-ink-900)" }} />
                    <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>{def.timing}</span>
                    {state === "done" && date !== "done" && date !== "none" && <span className="text-xs" style={{ color: "var(--color-success-dk)" }}>{shortDate(date)}に受講</span>}
                  </div>
                  {state === "overdue" && <p className="text-sm mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-800)" }}>{overdueMessage(def)}</p>}
                  {state === "due" && <p className="text-sm mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-700)" }}>{def.summary}。{def.timing}に受けるのがおすすめです。</p>}
                </li>
              );
            })}
          </ul>
          {tltMissing && (
            <p className="text-sm mt-2 rounded-xl px-3 py-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-800)" }}>
              <b>{TRAINING_BY_KEY.tlt.label}</b>：{TRAINING_BY_KEY.tlt.advice}
            </p>
          )}
        </section>
      )}

      {!first && (
        <section>
          <h3 className="font-semibold text-sm mb-1" style={{ color: "var(--color-ink-800)" }}>📋 この1年間に、受講の記録がない講座</h3>
          <p className="text-xs mb-2" style={{ color: "var(--color-ink-500)" }}>
            {ev.months === null
              ? "入会日が分からないため、受けたことがないのかどうかは判断できません。"
              : "入会から1年以上たっているため、「未受講」が、一度も受けていないのか、受講から1年以上たって期限が切れたのかは、このレポートだけでは区別できません。"}
          </p>
          {missingJourney.length === 0 && missingLeader.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--color-success-dk)" }}>✅ 基本のトレーニングは、すべて記録があります。</p>
          ) : (
            <ul className="space-y-2">
              {missingJourney.map((k) => {
                const def = TRAINING_BY_KEY[k];
                const st = ev.statuses[k];
                return (
                  <li key={k} className="rounded-xl px-3 py-2.5 text-sm leading-relaxed" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-800)" }}>
                    <TrainingNameButton def={def} url={lookups.urlByKey.get(k)} className="font-medium underline-offset-2 hover:underline mr-1.5" style={{ color: "var(--color-ink-900)" }} />
                    {st.kind === "expiredMaybe" && <span className="text-xs px-2 py-0.5 rounded-full mtlr-yellow mr-1.5" style={{ color: "var(--color-ink-900)" }}>期限切れの可能性</span>}
                    {veteranMessage(def, st)}
                  </li>
                );
              })}
              {missingLeader.map((def) => (
                <li key={def.key} className="rounded-xl px-3 py-2.5 text-sm leading-relaxed" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-800)" }}>
                  <TrainingNameButton def={def} url={lookups.urlByKey.get(def.key)} className="font-medium underline-offset-2 hover:underline mr-1.5" style={{ color: "var(--color-ink-900)" }} />
                  運営・リーダー向けの講座です（{def.timing}）。{def.summary}。
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {hist.length >= 2 && (
        <ChartCard title="受講済数の推移" hint="毎月の取り込みごとの、受講済みの講座の数（メンバーズフォーラムを除く）"
          current={`${taken}講座`} delta={hist[hist.length - 1].all - hist[hist.length - 2].all} deltaUnit="講座">
          <TrendChart labels={hist.map((h) => ymShort(h.ym))} kind="line" yMin={0} yMax={COUNTED_KEYS.length}
            series={[
              { name: `全${COUNTED_KEYS.length}講座`, color: "var(--color-brand)", values: hist.map((h) => h.all) },
              { name: `基本の${JOURNEY_KEYS.length}講座`, color: "var(--color-ink-600)", dashed: true, values: hist.map((h) => h.journey) },
            ]} />
        </ChartCard>
      )}
      {hist.length < 2 && (
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>毎月のレポートを取り込むと、この人の受講済数の推移がグラフで見られます。</p>
      )}
      <p className="text-[11px]" style={{ color: "var(--color-ink-400)" }}>基本の講座の受講率：{summarizeRate([row.cells], JOURNEY_KEYS).rate}%</p>
    </div>
  );
}


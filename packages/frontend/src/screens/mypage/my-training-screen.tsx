// =============================================================
// マイページ — トレーニングレポート（自分の受講状況とおすすめ）
// BNIのトレーニングレポートの、自分の受講状況・次におすすめの講座・受講率の推移。
// 見られるのは自分の行だけ（他のメンバーの受講状況は、サーバーから送られてこない）。
// =============================================================
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import {
  COUNTED_KEYS, JOURNEY_KEYS, TRAINING_BY_KEY, TRAINING_DEFS, TRAINING_GROUP_LABEL, countTaken, isTaken, overdueMessage, veteranMessage,
  type CellStatus, type FocusState, type TrainingCells, type TrainingDef, type TrainingGroup, type TrainingKey,
} from "@shared/training";
import { mtlrYmLabel } from "@shared/mtlr";
import { ChartCard, TrendChart } from "@/screens/admin/_stats-charts";
import { TrainingNameButton } from "@/screens/admin/_training-info";
import {
  FOCUS_STATE_CLASS, FOCUS_STATE_LABEL, evaluateRow, focusItems, isFirstYear, shortDate, ymShort,
  type TrainingLookups, type TrainingMemberLite, type TrainingReportData,
} from "@/screens/admin/_training-shared";

type MyTraining = {
  linked: boolean;
  displayName: string;
  joinedDate: string | null;
  leaderTrack: boolean;
  urls: Record<string, string>;
  reports: {
    ym: string;
    periodFrom: string;
    periodTo: string;
    cells: TrainingCells;
    chapter: { count: number; rank: number; rateAll: number; rateJourney: number; perTraining: Record<TrainingKey, number> };
  }[];
};

const ME = "me";
const ORDER: Record<FocusState, number> = { overdue: 0, due: 1, upcoming: 2, done: 3 };
const GROUPS: TrainingGroup[] = ["journey", "leader", "reference"];

function fmtJoined(joined: string): string {
  return `${joined.slice(0, 4)}年${Number(joined.slice(5, 7))}月`;
}

export function MyTrainingScreen() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["me", "reports", "training"],
    queryFn: async () => (await api.get<{ data: MyTraining }>("/me/reports/training")).data,
    staleTime: 60_000,
  });

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 pb-24 space-y-5">
      <Link to="/me" className="inline-flex items-center gap-1.5 text-sm" style={{ color: "var(--color-ink-500)" }}>
        <ArrowLeft size={16} />マイページに戻る
      </Link>

      <div>
        <h1 className="text-xl font-bold mb-1" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>🎓 トレーニングレポート</h1>
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>
          BNIのトレーニングレポートから、あなたの受講状況と、次におすすめの講座をまとめました。チャプター内での順位も分かります。見られるのはあなた自身の分と順位だけで、ほかのメンバーの受講状況は表示されません。
        </p>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Loader2 size={24} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /></div>
      ) : isError || !data ? (
        <p className="text-sm text-center py-16" style={{ color: "var(--color-ink-500)" }}>読み込めませんでした。時間をおいて、もう一度お試しください。</p>
      ) : !data.linked ? (
        <div className="card-paper p-6 text-center">
          <p className="text-3xl mb-2">🌱</p>
          <p className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink-800)" }}>まだ、あなたのトレーニングレポートのデータがありません</p>
          <p className="text-xs leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            トレーニングレポートは、運営が毎月取り込んでいます。取り込まれると、ここに自動で表示されます。
            すでに取り込まれているはずなのに表示されないときは、レポートの名前とアプリに登録した名前が違っている可能性があります。運営にお知らせください。
          </p>
        </div>
      ) : (
        <MyTrainingBody data={data} />
      )}
    </div>
  );
}

function MyTrainingBody({ data }: { data: MyTraining }) {
  // 管理画面と同じ計算を使えるよう、自分の行だけの「レポート」の形にそろえる
  const { reports, lookups } = useMemo(() => {
    const reports: TrainingReportData[] = data.reports.map((r) => ({
      id: r.ym, ym: r.ym, periodFrom: r.periodFrom, periodTo: r.periodTo, sourceFilename: "", importedAt: 0, printed: null,
      rows: [{ personKey: ME, displayName: data.displayName, rawName: data.displayName, memberId: ME, printedCount: null, cells: r.cells }],
    }));
    const me: TrainingMemberLite = { id: ME, name: data.displayName, emoji: "", bgColor: "", status: "active", joinedDate: data.joinedDate };
    const lookups: TrainingLookups = {
      memberById: new Map([[ME, me]]),
      leaderKeys: new Set(data.leaderTrack ? [ME] : []),
      urlByKey: new Map(Object.entries(data.urls)),
    };
    return { reports, lookups };
  }, [data]);

  const idx = reports.length - 1;
  const report = reports[idx];
  const row = report.rows[0];
  const chapter = data.reports[idx].chapter;
  const ev = evaluateRow(row, reports, idx, lookups);
  const first = isFirstYear(ev.months);
  const taken = countTaken(row.cells);
  const journeyTaken = JOURNEY_KEYS.filter((k) => isTaken(row.cells[k])).length;

  const items = first && ev.months !== null ? focusItems(row, ev.months).sort((a, b) => ORDER[a.state] - ORDER[b.state]) : [];
  const missingJourney = !first ? JOURNEY_KEYS.filter((k) => !isTaken(row.cells[k])) : [];
  const missingLeader = data.leaderTrack ? TRAINING_DEFS.filter((d) => d.group === "leader" && !isTaken(row.cells[d.key])) : [];
  const tltMissing = first && !isTaken(row.cells.tlt);

  const hist = reports.map((r, i) => {
    const c = r.rows[0].cells;
    return { ym: r.ym, mine: Math.round((countTaken(c) / COUNTED_KEYS.length) * 1000) / 10, chapter: data.reports[i].chapter.rateAll, count: countTaken(c) };
  });

  const box = { background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" };

  return (
    <>
      {/* 概要 */}
      <div className="card-paper p-5">
        <p className="text-lg font-semibold" style={{ fontFamily: "var(--font-klee)", color: "var(--color-ink-900)" }}>{data.displayName} さん</p>
        <p className="text-xs mt-1" style={{ color: "var(--color-ink-600)" }}>
          {mtlrYmLabel(report.ym)}末のレポート
          {ev.months !== null && data.joinedDate && <> ／ 入会 {fmtJoined(data.joinedDate)}（入会から{ev.months}か月目）</>}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          <Stat label="チャプター内の順位" value={`${chapter.rank}`} unit="位" note={`${chapter.count}人中（受講済みの数順）`} />
          <Stat label="受講済みの講座" value={`${taken}`} unit={`/ ${COUNTED_KEYS.length}`} />
          <Stat label={`基本の${JOURNEY_KEYS.length}講座`} value={`${journeyTaken}`} unit={`/ ${JOURNEY_KEYS.length}`} />
          <Stat label="チャプターの平均" value={`${chapter.rateAll}`} unit="%" note={`あなた ${hist[hist.length - 1].mine}%`} />
        </div>
        {ev.months === null && (
          <p className="text-xs mt-3" style={{ color: "var(--color-ink-500)" }}>
            プロフィールに入会日が入っていないため、入会からの期間に合わせたおすすめは出せません。マイページの「プロフィールを編集」で、入会日を入れてください。
          </p>
        )}
      </div>

      {/* おすすめ */}
      {first && (
        <section className="card-paper p-5">
          <h2 className="font-semibold text-sm mb-1" style={{ color: "var(--color-ink-800)" }}>🎯 入会初期に受けたい講座</h2>
          <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>入会から2か月以内・6か月以内の受講がおすすめの講座です。講座名を押すと、くわしい説明が開きます。</p>
          <ul className="space-y-2">
            {items.map(({ key, state }) => {
              const def = TRAINING_BY_KEY[key];
              const cell = row.cells[key];
              return (
                <li key={key} className="rounded-xl px-3 py-2.5" style={box}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${FOCUS_STATE_CLASS[state]}`}
                      style={state === "upcoming" ? { background: "var(--color-paper-200)", color: "var(--color-ink-600)" } : { color: "var(--color-ink-900)" }}>
                      {FOCUS_STATE_LABEL[state]}
                    </span>
                    <TrainingNameButton def={def} url={lookups.urlByKey.get(key)} className="text-sm font-medium underline-offset-2 hover:underline" style={{ color: "var(--color-ink-900)" }} />
                    <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>{def.timing}</span>
                    {state === "done" && cell !== "done" && cell !== "none" && <span className="text-xs" style={{ color: "var(--color-success-dk)" }}>{shortDate(cell)}に受講</span>}
                  </div>
                  {state === "overdue" && <p className="text-sm mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-800)" }}>{overdueMessage(def)}</p>}
                  {state === "due" && <p className="text-sm mt-1.5 leading-relaxed" style={{ color: "var(--color-ink-700)" }}>{def.summary}。{def.timing}に受けるのがおすすめです。</p>}
                </li>
              );
            })}
          </ul>
          {tltMissing && (
            <p className="text-sm mt-2 rounded-xl px-3 py-2.5 leading-relaxed" style={{ ...box, color: "var(--color-ink-800)" }}>
              <b>{TRAINING_BY_KEY.tlt.label}</b>：{TRAINING_BY_KEY.tlt.advice}
            </p>
          )}
        </section>
      )}

      {!first && (
        <section className="card-paper p-5">
          <h2 className="font-semibold text-sm mb-1" style={{ color: "var(--color-ink-800)" }}>📋 この1年間に、受講の記録がない講座</h2>
          <p className="text-xs mb-3" style={{ color: "var(--color-ink-500)" }}>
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
                  <li key={k} className="rounded-xl px-3 py-2.5 text-sm leading-relaxed" style={{ ...box, color: "var(--color-ink-800)" }}>
                    <TrainingNameButton def={def} url={lookups.urlByKey.get(k)} className="font-medium underline-offset-2 hover:underline mr-1.5" style={{ color: "var(--color-ink-900)" }} />
                    {st.kind === "expiredMaybe" && <span className="text-xs px-2 py-0.5 rounded-full mtlr-yellow mr-1.5" style={{ color: "var(--color-ink-900)" }}>期限切れの可能性</span>}
                    {veteranMessage(def, st)}
                  </li>
                );
              })}
              {missingLeader.map((def) => (
                <li key={def.key} className="rounded-xl px-3 py-2.5 text-sm leading-relaxed" style={{ ...box, color: "var(--color-ink-800)" }}>
                  <TrainingNameButton def={def} url={lookups.urlByKey.get(def.key)} className="font-medium underline-offset-2 hover:underline mr-1.5" style={{ color: "var(--color-ink-900)" }} />
                  運営・リーダー向けの講座です（{def.timing}）。{def.summary}。
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 一覧 */}
      <section className="card-paper p-5">
        <h2 className="font-semibold text-sm mb-3" style={{ color: "var(--color-ink-800)" }}>📋 受講状況の一覧</h2>
        <div className="space-y-4">
          {GROUPS.map((g) => (
            <div key={g}>
              <h3 className="text-xs font-semibold mb-1.5" style={{ color: "var(--color-ink-500)" }}>{TRAINING_GROUP_LABEL[g]}</h3>
              <ul className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--color-paper-300)" }}>
                {TRAINING_DEFS.filter((d) => d.group === g).map((def, i) => (
                  <li key={def.key} className="flex items-center gap-2 px-3 py-2 text-sm"
                    style={{ borderTop: i === 0 ? undefined : "1px solid var(--color-paper-300)", background: "var(--color-paper-50)" }}>
                    <TrainingNameButton def={def} url={lookups.urlByKey.get(def.key)} className="text-left flex-1 min-w-0 underline-offset-2 hover:underline" style={{ color: "var(--color-ink-900)" }} />
                    <StatusBadge def={def} status={ev.statuses[def.key]} leaderTrack={data.leaderTrack} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="text-[11px] mt-3 leading-relaxed" style={{ color: "var(--color-ink-500)" }}>
          レポートは、毎月ずらしながらの「直近1年間」の受講記録です。受講から1年以上たつと、記録から外れます。メンバーズフォーラムは参考データで、受講済みの数や受講率には入りません。
        </p>
      </section>

      {/* 推移 */}
      {hist.length >= 2 ? (
        <ChartCard title="受講率の推移" hint={`あなたの受講率（全${COUNTED_KEYS.length}講座のうち受講済みの割合）と、チャプター全体の平均`}
          current={`${hist[hist.length - 1].count}講座`} delta={hist[hist.length - 1].count - hist[hist.length - 2].count} deltaUnit="講座">
          <TrendChart labels={hist.map((h) => ymShort(h.ym))} kind="line" yMin={0} yMax={100}
            series={[
              { name: "あなた", color: "var(--color-brand)", values: hist.map((h) => h.mine) },
              { name: "チャプター平均", color: "var(--color-ink-600)", dashed: true, values: hist.map((h) => h.chapter) },
            ]} fmt={(n) => `${n}`} />
        </ChartCard>
      ) : (
        <p className="text-xs" style={{ color: "var(--color-ink-500)" }}>毎月のレポートが取り込まれると、ここにあなたの受講率の推移がグラフで表示されます。</p>
      )}
    </>
  );
}

function Stat({ label, value, unit, note }: { label: string; value: string; unit: string; note?: string }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)" }}>
      <div className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>{label}</div>
      <div className="text-xl font-semibold tabular-nums" style={{ color: "var(--color-ink-900)", fontFamily: "var(--font-klee)" }}>
        {value}<span className="text-xs font-medium ml-0.5">{unit}</span>
      </div>
      {note && <div className="text-[11px]" style={{ color: "var(--color-ink-500)" }}>{note}</div>}
    </div>
  );
}

/** 講座ごとの状態の表示（受講日／未受講／期限切れ？など） */
function StatusBadge({ def, status, leaderTrack }: { def: TrainingDef; status: CellStatus; leaderTrack: boolean }) {
  const base = "text-xs px-2.5 py-0.5 rounded-full whitespace-nowrap";
  if (status.kind === "taken") {
    const label = status.date ? `${shortDate(status.date)} 受講` : "受講済";
    return def.group === "reference"
      ? <span className={base} style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>{label}</span>
      : <span className={`${base} mtlr-green font-medium`} style={{ color: "var(--color-ink-900)" }}>{label}</span>;
  }
  if (def.group === "reference" || (def.group === "leader" && !leaderTrack)) {
    return <span className="text-xs" style={{ color: "var(--color-ink-400)" }}>－</span>;
  }
  if (status.kind === "expiredMaybe") return <span className={`${base} mtlr-yellow`} style={{ color: "var(--color-ink-900)" }}>期限切れ？</span>;
  if (status.kind === "unclear") return <span className={base} style={{ background: "var(--color-paper-200)", color: "var(--color-ink-600)" }}>未受講？</span>;
  return <span className="text-xs" style={{ color: "var(--color-ink-500)" }}>未受講</span>;
}

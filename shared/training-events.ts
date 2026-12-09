// =============================================================
// トレーニングレポート — 「生の受講データ」（1行＝1人の1回の受講。BNIコネクトなどから出力したExcel）の読み取り
//
// 月ごとのPDFレポートの代わりに、これを取り込める。やること：
//  1. 表の見出し（姓・名・イベント日・イベントタイプ）を見つける
//  2. イベントタイプを、レポートの講座（15列）に当てはめる（当てはまらないものは、確認用に一覧で返す）
//  3. 人ごとに、講座ごとの「いちばん新しい受講日」をセルにする
//  4. 期間（直近12か月）は、いちばん新しい受講日の月から数える
//  5. （別関数）データの始まりより前に受けた分や、日付の残らない講座（MSP・MSアドオン）は、前の月のレポートから引き継ぐ
//
// 2026年10月末のPDFレポートと突き合わせて、受講日の一致を確認済み（フォーラムの列は、リージョナルイベント・特別イベント・
// パワーチーム・ワークショップ・ワークショップ・特別フォーラムの合計で、全員一致）。
// =============================================================
import { cellDate, isTaken, TRAINING_KEYS, type TrainingCells, type TrainingKey } from "./training.ts";
import { mtlrPersonKey } from "./mtlr.ts";

/** イベントタイプ → 講座。上から順に、最初に当てはまったものを使う（文字は全角・半角をそろえてから見る） */
const EVENT_RULES: { re: RegExp; key: TrainingKey }[] = [
  { re: /キースキルズ.*(1to1|1対1)/i, key: "ks1to1" },
  { re: /キースキルズ.*ウィークリー/, key: "ksWeekly" },
  { re: /キースキルズ.*メイン/, key: "ksMain" },
  { re: /キースキルズ.*リファーラル/, key: "ksReferral" },
  { re: /member success program|\bMSP\b|MSP\s*\d/i, key: "msp" },
  { re: /アクセラレーター|アクセラレータ/, key: "accelerator" },
  { re: /ネットワーキング\s*スキル/, key: "networking" },
  { re: /チャプター\s*ディベロップメント/, key: "chapter" },
  { re: /leadership team training|チームリーダーズ/i, key: "tlt" },
  { re: /ベーシック/, key: "basic" },
  { re: /アンバサダー/, key: "ambassador" },
  { re: /モジュール\s*1/, key: "module1" },
  { re: /モジュール\s*2/, key: "module2" },
  // リージョンの交流・学びのイベントは、まとめて「メンバーズフォーラム」の列に入れる
  { re: /リージョナルイベント|特別イベント|パワーチーム|特別フォーラム|メンバーズフォーラム|^ワークショップ/, key: "forum" },
];

export function eventTypeToKey(type: string): TrainingKey | null {
  const t = type.normalize("NFKC").replace(/\s+/g, " ").trim();
  for (const r of EVENT_RULES) if (r.re.test(t)) return r.key;
  return null;
}

export type EventPerson = { rawName: string; cells: TrainingCells; eventCount: number };

export type ParsedEvents = {
  periodFrom: string | null;
  periodTo: string | null;
  people: EventPerson[];
  /** 読み取ったイベントの行数 */
  eventCount: number;
  /** 講座に当てはめられなかったイベントタイプと、その件数（確認用。レポートには入らない） */
  unmapped: { type: string; count: number }[];
  /** 日付や名前が読めず、飛ばした行の数 */
  skippedRows: number;
};

const ISO_RE = /^\d{4}-\d{2}-\d{2}/;

function emptyCells(): TrainingCells {
  const c = {} as TrainingCells;
  for (const k of TRAINING_KEYS) c[k] = "none";
  return c;
}

function lastDayOfMonth(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(d).padStart(2, "0")}`;
}

function monthsBefore(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 - n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
}

/** 表（行×列の文字列）が、生の受講データの形か（見出しに「イベント日」と「イベントタイプ」がある） */
export function looksLikeEventTable(table: string[][]): boolean {
  return findHeader(table) !== null;
}

function findHeader(table: string[][]): { row: number; sei: number; mei: number; date: number; type: number } | null {
  for (let r = 0; r < Math.min(table.length, 10); r++) {
    const cells = table[r].map((c) => (c ?? "").normalize("NFKC").replace(/\s+/g, ""));
    const date = cells.findIndex((c) => c === "イベント日" || c === "イベント日付");
    const type = cells.findIndex((c) => c === "イベントタイプ" || c === "イベント種別");
    if (date < 0 || type < 0) continue;
    const sei = cells.findIndex((c) => c === "姓");
    const mei = cells.findIndex((c) => c === "名");
    if (sei < 0) continue;
    return { row: r, sei, mei, date, type };
  }
  return null;
}

/**
 * 生の受講データの表を、人ごとのレポートの行にする。
 * 期間は、いちばん新しい受講日の月までの12か月（例：2026-11-26 が最新 → 2025/12/1 〜 2026/11/30）。
 */
export function parseTrainingEvents(table: string[][]): ParsedEvents | null {
  const h = findHeader(table);
  if (!h) return null;
  const byPerson = new Map<string, EventPerson & { dates: Partial<Record<TrainingKey, string>> }>();
  const unmapped = new Map<string, number>();
  let eventCount = 0;
  let skippedRows = 0;
  let latest = "";

  for (const row of table.slice(h.row + 1)) {
    if (!row.some((c) => (c ?? "").trim() !== "")) continue;
    const sei = (row[h.sei] ?? "").replace(/\s+/g, " ").trim();
    const mei = h.mei >= 0 ? (row[h.mei] ?? "").replace(/\s+/g, " ").trim() : "";
    const rawName = `${sei} ${mei}`.trim();
    const dateRaw = (row[h.date] ?? "").trim();
    const date = ISO_RE.test(dateRaw) ? dateRaw.slice(0, 10) : null;
    const type = (row[h.type] ?? "").trim();
    if (!rawName || !date || !type) { skippedRows++; continue; }
    eventCount++;
    if (date > latest) latest = date;
    const key = eventTypeToKey(type);
    if (!key) {
      const label = type.normalize("NFKC").replace(/\s+/g, " ");
      unmapped.set(label, (unmapped.get(label) ?? 0) + 1);
      continue;
    }
    const pk = mtlrPersonKey(rawName);
    let p = byPerson.get(pk);
    if (!p) { p = { rawName, cells: emptyCells(), eventCount: 0, dates: {} }; byPerson.set(pk, p); }
    p.eventCount++;
    const prev = p.dates[key];
    if (!prev || date > prev) p.dates[key] = date;
  }

  const people: EventPerson[] = [...byPerson.values()].map((p) => {
    for (const k of TRAINING_KEYS) p.cells[k] = p.dates[k] ?? "none";
    return { rawName: p.rawName, cells: p.cells, eventCount: p.eventCount };
  });

  let periodFrom: string | null = null;
  let periodTo: string | null = null;
  if (latest) {
    const ym = latest.slice(0, 7);
    periodTo = lastDayOfMonth(ym);
    periodFrom = `${monthsBefore(ym, 11)}-01`;
  }
  return {
    periodFrom,
    periodTo,
    people,
    eventCount,
    unmapped: [...unmapped.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    skippedRows,
  };
}

// ---------------- 前の月のレポートからの引き継ぎ ----------------

export type PreviousRow = { rawName: string; cells: TrainingCells };

/** 名前の中の「・」の仲間（‧・･·）の違いをそろえる */
function matchKey(rawName: string): string {
  return mtlrPersonKey(rawName).replace(/[‧・･·•]/g, "・");
}

export type CarryResult = {
  rows: { rawName: string; cells: TrainingCells; printedCount: null }[];
  /** 前の月から引き継いだセルの数 */
  carriedCells: number;
  /** 前の月のレポートにいて、今回のデータに受講の記録がまったくなかった人 */
  missingPeople: string[];
};

/**
 * 生の受講データには、次のものが入らない。そこで、前の月のレポートに受講の記録があり、今回のデータにない講座は引き継ぐ。
 *  ・データの始まりより前の受講（レポートの期間には入っているが、データが始まる前の分）
 *  ・日付の残らない講座（MSP・MSアドオンの「受講済」）
 * 名前は、前の月のレポートと同じ人なら、前の月の書き方に合わせる（月をまたいだ推移が途切れないように）。
 */
export function carryForwardFromPrevious(people: EventPerson[], previous: PreviousRow[], periodFrom: string): CarryResult {
  const prevByKey = new Map(previous.map((r) => [matchKey(r.rawName), r]));
  let carriedCells = 0;
  const seen = new Set<string>();
  const rows = people.map((p) => {
    const mk = matchKey(p.rawName);
    seen.add(mk);
    const prev = prevByKey.get(mk);
    const cells = { ...p.cells };
    if (prev) {
      for (const k of TRAINING_KEYS) {
        if (cells[k] !== "none" || !isTaken(prev.cells[k])) continue;
        const d = cellDate(prev.cells[k]);
        if (d === null || d >= periodFrom) { cells[k] = prev.cells[k]; carriedCells++; }
      }
    }
    return { rawName: prev ? prev.rawName : p.rawName, cells, printedCount: null };
  });
  const missingPeople = previous.filter((r) => !seen.has(matchKey(r.rawName))).map((r) => r.rawName);
  return { rows, carriedCells, missingPeople };
}

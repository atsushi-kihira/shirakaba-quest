// =============================================================
// アドバイス観点 ⇔ Excel（表）の変換
// 管理画面の「Excelに書き出す」「Excelから取り込む」で使う。ここは、表（文字の行×列）と観点の入力内容を、行き来させるだけ。
// Excelファイルそのものの読み書きは、フロントエンド側（xlsx-write.ts / xlsx-parse.ts）が行う。
// =============================================================
import {
  TARGET_LABEL, VIEWPOINT_KINDS, VIEWPOINT_LIMITS, conditionsOf, varsOf,
  type AdviceDomain, type AdviceViewpoint, type AdviceViewpointInput, type ViewpointKind, type ViewpointTarget, type ViewpointVisibility,
} from "./advice-viewpoints.ts";

/** Excelのシート名（書き出し・取り込みとも、この名前のシートを使う） */
export const SHEET_NAME: Record<AdviceDomain, string> = { mtlr: "MTLRのアドバイス観点", training: "トレーニングのアドバイス観点" };
/** 選択肢の一覧シート（取り込みでは読まない） */
export const OPTIONS_SHEET_NAME = "選択肢と書き方";

export const VISIBILITY_SHEET_LABEL: Record<ViewpointVisibility, string> = { member: "本人にも見せる", admin: "運営だけに見せる" };
export const ENABLED_LABELS = { on: "はい", off: "いいえ" } as const;

type ColKey = "id" | "enabled" | "icon" | "title" | "body" | "kind" | "visibility" | "condition" | "threshold" | "target" | "scoreMin" | "scoreMax" | "note";
type Col = { key: ColKey; /** 見出しの先頭（取り込みでは、この部分で列を見つける） */ name: string; /** 見出しに添える説明 */ hint?: string; width: number };

function columnsOf(domain: AdviceDomain): Col[] {
  const cols: Col[] = [
    { key: "id", name: "ID", hint: "変更しないでください。新しく足す行は空欄に", width: 12 },
    { key: "enabled", name: "使う", hint: "はい／いいえ", width: 8 },
    { key: "icon", name: "アイコン", hint: "絵文字", width: 9 },
    { key: "title", name: "見出し", width: 36 },
    { key: "body", name: "本文", hint: "改行できます。{…}の差し込みは「選択肢と書き方」シートを見てください", width: 70 },
    { key: "kind", name: "分類", width: 20 },
    { key: "visibility", name: "誰に見せるか", width: 18 },
    { key: "condition", name: "どんな人に出すか", hint: "条件", width: 44 },
    { key: "threshold", name: "条件の数値", hint: "条件によっては不要", width: 12 },
    { key: "target", name: "対象の人", width: 30 },
  ];
  if (domain === "mtlr") {
    cols.push({ key: "scoreMin", name: "スコア以上", hint: "空欄なら絞らない", width: 12 });
    cols.push({ key: "scoreMax", name: "スコア未満", hint: "空欄なら絞らない", width: 12 });
  }
  cols.push({ key: "note", name: "運営メモ", hint: "本人には見えません", width: 40 });
  return cols;
}

/** 列の一覧（キーと見出しの名前）。Excel・テキスト（.md）の両方が、同じ項目名を使う */
export function sheetColumns(domain: AdviceDomain): { key: ColKey; name: string }[] {
  return columnsOf(domain).map((c) => ({ key: c.key, name: c.name }));
}

export type SheetColKey = ColKey;

/** 列の幅（Excelの文字数の目安）。書き出しの見た目用 */
export function sheetColumnWidths(domain: AdviceDomain): number[] {
  return columnsOf(domain).map((c) => c.width);
}

/** 書き出した表で、選択肢（ドロップダウン）を付ける列の番号（0始まり） */
export function sheetColumnIndex(domain: AdviceDomain, key: ColKey): number {
  return columnsOf(domain).findIndex((c) => c.key === key);
}

export const KIND_SHEET_LABELS: string[] = VIEWPOINT_KINDS.map((k) => k.label);

export function targetSheetLabels(domain: AdviceDomain): string[] {
  return (["all", "new", "veteran"] as ViewpointTarget[]).map((t) => TARGET_LABEL[domain][t]);
}

export function conditionSheetLabels(domain: AdviceDomain): string[] {
  return conditionsOf(domain).map((c) => c.label);
}

const numText = (n: number | null): string => (n === null ? "" : String(n));

/** 観点の一覧 → 表（1行目が見出し） */
export function viewpointsToTable(domain: AdviceDomain, list: AdviceViewpoint[]): string[][] {
  const cols = columnsOf(domain);
  const header = cols.map((c) => (c.hint ? `${c.name}（${c.hint}）` : c.name));
  const conds = conditionsOf(domain);
  const rows = [...list].sort((a, b) => a.sortOrder - b.sortOrder).map((v) =>
    cols.map((c): string => {
      switch (c.key) {
        case "id": return v.id;
        case "enabled": return v.enabled ? ENABLED_LABELS.on : ENABLED_LABELS.off;
        case "icon": return v.icon;
        case "title": return v.title;
        case "body": return v.body;
        case "kind": return VIEWPOINT_KINDS.find((k) => k.key === v.kind)?.label ?? v.kind;
        case "visibility": return VISIBILITY_SHEET_LABEL[v.visibility];
        case "condition": return conds.find((d) => d.key === v.condition)?.label ?? v.condition;
        case "threshold": return numText(v.threshold);
        case "target": return TARGET_LABEL[domain][v.target];
        case "scoreMin": return numText(v.scoreMin);
        case "scoreMax": return numText(v.scoreMax);
        case "note": return v.note;
      }
    }));
  return [header, ...rows];
}

/** 「選択肢と書き方」シートの中身。条件の一覧は、2行目から始める（A列を、ドロップダウンの元にするため） */
export function optionsTable(domain: AdviceDomain): { rows: string[][]; conditionCount: number } {
  const conds = conditionsOf(domain);
  const rows: string[][] = [["どんな人に出すか（条件）", "説明", "条件の数値の意味（範囲）"]];
  for (const c of conds) {
    rows.push([c.label, c.description, c.threshold ? `${c.threshold.label}◯${c.threshold.unit}（${c.threshold.min}〜${c.threshold.max}。空欄なら${c.threshold.default}）` : "（数値は使いません）"]);
  }
  rows.push([], ["本文に入れられる差し込み", "その人の数字に、自動で置き換わります", "例"]);
  for (const v of varsOf(domain)) rows.push([`{${v.key}}`, v.label, v.example]);
  rows.push([], ["書き方のメモ"]);
  rows.push(["・ID：変更しないでください。空欄にした行は、新しい観点として追加されます。"]);
  rows.push(["・行の順番が、画面での並び順になります（上から順）。"]);
  rows.push(["・分類・誰に見せるか・条件・対象の人は、ドロップダウンから選べます（この一覧と同じ言葉で書いてください）。"]);
  rows.push(["・リンクを入れるときは、本文に「[表示したい名前](https://…)」の形で書きます。"]);
  return { rows, conditionCount: conds.length };
}

// ---------------- 表 → 観点（取り込み） ----------------

export type ParsedViewpointRow = {
  /** Excelの行番号（1始まり。見出し行が1） */
  rowNumber: number;
  /** エラーの文章で、この行を指す言い方（空なら「◯行目」）。テキスト（.md）の取り込みでは「◯番目の観点」 */
  label?: string;
  /** 空なら、新しい観点として追加 */
  id: string | null;
  input: AdviceViewpointInput;
};

export type ParsedSheet = { rows: ParsedViewpointRow[]; errors: string[] };

const norm = (s: string): string => s.replace(/[\s　]+/g, "").replace(/[（(].*$/, "");
const clean = (s: string | undefined): string => (s ?? "").replace(/\r\n?/g, "\n").trim();

function parseNumber(text: string): number | null | "bad" {
  const t = text.trim().replace(/[０-９．]/g, (c) => (c === "．" ? "." : String.fromCharCode(c.charCodeAt(0) - 0xfee0))).replace(/[%％点件名,，]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : "bad";
}

function parseEnabled(text: string): boolean | null {
  const t = text.trim().toLowerCase();
  if (t === "") return true;
  if (["はい", "○", "〇", "有効", "使う", "true", "1", "yes", "y"].includes(t)) return true;
  if (["いいえ", "×", "✕", "無効", "お休み", "使わない", "false", "0", "no", "n"].includes(t)) return false;
  return null;
}

/** 表（1行目が見出し）→ 観点の入力内容。間違いは、行番号つきの文章で返す。rowLabel を渡すと、「◯行目」の言い方を変えられる */
export function tableToViewpoints(domain: AdviceDomain, table: string[][], rowLabel?: (rowNumber: number) => string): ParsedSheet {
  const cols = columnsOf(domain);
  const errors: string[] = [];
  const rows: ParsedViewpointRow[] = [];
  if (table.length === 0) return { rows, errors: ["表が空です。見出し行のある表を選んでください"] };

  // 見出しから、列の位置を見つける
  const header = table[0].map((h) => norm(h ?? ""));
  const pos = new Map<ColKey, number>();
  for (const c of cols) {
    const i = header.indexOf(norm(c.name));
    if (i >= 0) pos.set(c.key, i);
  }
  const required: ColKey[] = ["title", "body", "kind", "condition"];
  const missing = required.filter((k) => !pos.has(k)).map((k) => cols.find((c) => c.key === k)!.name);
  if (missing.length > 0) return { rows, errors: [`見出し行に、次の列が見つかりません：${missing.join("、")}。書き出したファイルの見出し行を、そのまま残してください`] };

  const conds = conditionsOf(domain);
  const targets = TARGET_LABEL[domain];
  for (let r = 1; r < table.length; r++) {
    const line = table[r];
    const cell = (k: ColKey): string => (pos.has(k) ? clean(line[pos.get(k)!]) : "");
    if (line.every((v) => clean(v) === "")) continue;
    const rowNumber = r + 1;
    const label = rowLabel ? rowLabel(rowNumber) : undefined;
    const where = label ?? `${rowNumber}行目`;
    const rowErrors: string[] = [];

    const title = cell("title");
    const body = cell("body");
    if (!title) rowErrors.push("見出しが空です");
    else if (title.length > VIEWPOINT_LIMITS.title) rowErrors.push(`見出しが長すぎます（${VIEWPOINT_LIMITS.title}文字まで）`);
    if (!body) rowErrors.push("本文が空です");
    else if (body.length > VIEWPOINT_LIMITS.body) rowErrors.push(`本文が長すぎます（${VIEWPOINT_LIMITS.body}文字まで）`);
    const note = cell("note");
    if (note.length > VIEWPOINT_LIMITS.note) rowErrors.push(`運営メモが長すぎます（${VIEWPOINT_LIMITS.note}文字まで）`);

    const kindText = cell("kind");
    const kind = VIEWPOINT_KINDS.find((k) => k.label === kindText || k.key === kindText)?.key as ViewpointKind | undefined;
    if (!kind) rowErrors.push(`分類「${kindText}」が分かりません（${KIND_SHEET_LABELS.join("・")}から選んでください）`);

    const visText = cell("visibility");
    let visibility: ViewpointVisibility = "member";
    if (visText !== "") {
      const hit = (Object.keys(VISIBILITY_SHEET_LABEL) as ViewpointVisibility[]).find((v) => visText === VISIBILITY_SHEET_LABEL[v] || visText === v || visText.startsWith(VISIBILITY_SHEET_LABEL[v]));
      if (!hit) rowErrors.push(`「誰に見せるか」の「${visText}」が分かりません（${Object.values(VISIBILITY_SHEET_LABEL).join("・")}から選んでください）`);
      else visibility = hit;
    }

    const condText = cell("condition");
    const cond = conds.find((c) => c.label === condText || c.key === condText);
    if (!cond) rowErrors.push(`条件「${condText}」が分かりません。ファイルの「選択肢と書き方」にある言葉から選んでください`);

    let threshold: number | null = null;
    const tNum = parseNumber(cell("threshold"));
    if (tNum === "bad") rowErrors.push("条件の数値は、数字で入れてください");
    else threshold = tNum;
    if (cond?.threshold && threshold !== null && (threshold < cond.threshold.min || threshold > cond.threshold.max)) {
      rowErrors.push(`条件の数値は、${cond.threshold.min}〜${cond.threshold.max}の間で入れてください`);
    }
    if (cond && !cond.threshold) threshold = null; // 数値を使わない条件では、入っていても無視する

    const targetText = cell("target");
    let target: ViewpointTarget = "all";
    if (targetText !== "") {
      const hit = (["all", "new", "veteran"] as ViewpointTarget[]).find((t) => targetText === targets[t] || targetText === t);
      if (!hit) rowErrors.push(`「対象の人」の「${targetText}」が分かりません（${targetSheetLabels(domain).join("／")}から選んでください）`);
      else target = hit;
    }

    const enabledText = cell("enabled");
    const enabled = parseEnabled(enabledText);
    if (enabled === null) rowErrors.push(`「使う」は、はい／いいえで入れてください（「${enabledText}」が分かりません）`);

    let scoreMin: number | null = null;
    let scoreMax: number | null = null;
    if (domain === "mtlr") {
      const lo = parseNumber(cell("scoreMin"));
      const hi = parseNumber(cell("scoreMax"));
      if (lo === "bad" || hi === "bad") rowErrors.push("スコアの範囲は、数字で入れてください");
      else {
        scoreMin = lo === null ? null : Math.round(lo);
        scoreMax = hi === null ? null : Math.round(hi);
        if ((scoreMin !== null && (scoreMin < 0 || scoreMin > 100)) || (scoreMax !== null && (scoreMax < 0 || scoreMax > 100))) rowErrors.push("スコアの範囲は、0〜100の間で入れてください");
        else if (scoreMin !== null && scoreMax !== null && scoreMin >= scoreMax) rowErrors.push("スコアの範囲は、「以上」より「未満」を大きくしてください");
      }
    }

    const icon = cell("icon");
    if ([...icon].length > VIEWPOINT_LIMITS.icon) rowErrors.push("アイコンは、絵文字1〜2個にしてください");

    if (rowErrors.length > 0) {
      for (const e of rowErrors) errors.push(`${where}：${e}`);
      continue;
    }
    rows.push({
      rowNumber,
      label,
      id: cell("id") || null,
      input: { title, body, icon: icon || "💡", kind: kind!, condition: cond!.key, threshold, target, scoreMin, scoreMax, visibility, note, enabled: enabled! },
    });
  }
  if (rows.length === 0 && errors.length === 0) errors.push("取り込める行がありません（見出し行の下に、観点を入れてください）");
  return { rows, errors };
}

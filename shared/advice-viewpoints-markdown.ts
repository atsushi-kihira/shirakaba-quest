// =============================================================
// アドバイス観点 ⇔ テキスト（Markdown、.md）の変換
// 管理画面の「テキスト（.md）に書き出す」「…から取り込む」で使う。Excelの表と同じ項目・同じ言葉で、メモ帳などでも直せる読み物の形にする。
//
// 書き方（1つの観点）：
//   ## 見出し
//   - ID：…           ← 変更しない。新しい観点は、空欄（または行ごと省く）
//   - 使う：はい
//   - アイコン：🧱
//   - 分類：次の一歩
//   - 誰に見せるか：本人にも見せる
//   - どんな人に出すか：…（条件）
//   - 条件の数値：
//   - 対象の人：全員
//   - スコア以上： / スコア未満：   （MTLRだけ）
//   **本文**
//   > 本文（行の頭に「> 」。改行も、そのまま）
//   **運営メモ（本人には見えません）**
//   > メモ
// 「# 」（見出し1）で、分野ごとに区切る。観点の並び順 = 画面での並び順。
// 変換の中身は、Excelと同じ検査（tableToViewpoints）を通すので、間違いの言い方もそろう。
// =============================================================
import { conditionsOf, varsOf, type AdviceDomain, type AdviceViewpoint } from "./advice-viewpoints.ts";
import { KIND_SHEET_LABELS, SHEET_NAME, sheetColumns, tableToViewpoints, targetSheetLabels, viewpointsToTable, VISIBILITY_SHEET_LABEL, type ParsedSheet, type SheetColKey } from "./advice-viewpoints-sheet.ts";

const BODY_MARK = "**本文**";
const NOTE_MARK = "**運営メモ（本人には見えません）**";
const GUIDE_TITLE: Record<AdviceDomain, string> = { mtlr: "選択肢と書き方（MTLR）", training: "選択肢と書き方（トレーニング）" };

/** 「項目名：値」の行で使う項目（見出し・本文・運営メモは、別の形で書く） */
function fieldColumns(domain: AdviceDomain): { key: SheetColKey; name: string }[] {
  return sheetColumns(domain).filter((c) => c.key !== "title" && c.key !== "body" && c.key !== "note");
}

const quote = (text: string): string[] => (text === "" ? [">"] : text.replace(/\r\n?/g, "\n").split("\n").map((l) => (l === "" ? ">" : `> ${l}`)));

function guideLines(domain: AdviceDomain): string[] {
  const out: string[] = [`# ${GUIDE_TITLE[domain]}`, ""];
  out.push("## 書き方のメモ", "");
  out.push("- 観点ひとつは、「## 見出し」から、次の「## 」の手前までです。見出しの文字が、観点の見出しになります。");
  out.push("- 「- 項目名：値」の行で、使う・アイコン・分類・誰に見せるか・条件・対象の人などを書きます。項目名は、変えないでください。");
  out.push("- 「**本文**」と「**運営メモ（本人には見えません）**」の下に、行の頭へ「> 」を付けて書きます（改行も、そのまま反映されます）。");
  out.push("- ID：変更しないでください。新しい観点は、「- ID：」を空欄にするか、ID の行ごと省きます。");
  out.push("- 観点を並べた順番が、画面での並び順になります。");
  out.push("- リンクを入れるときは、本文に「[表示したい名前](https://…)」の形で書きます。");
  out.push("- 分類・誰に見せるか・どんな人に出すか・対象の人は、下の一覧と同じ言葉で書いてください。", "");
  out.push("## 分類", "", ...KIND_SHEET_LABELS.map((l) => `- ${l}`), "");
  out.push("## 誰に見せるか", "", ...Object.values(VISIBILITY_SHEET_LABEL).map((l) => `- ${l}`), "");
  out.push("## 対象の人", "", ...targetSheetLabels(domain).map((l) => `- ${l}`), "");
  out.push("## どんな人に出すか（条件）", "");
  for (const c of conditionsOf(domain)) {
    const t = c.threshold ? `　〔条件の数値：${c.threshold.label}◯${c.threshold.unit}（${c.threshold.min}〜${c.threshold.max}。空欄なら${c.threshold.default}）〕` : "";
    out.push(`- ${c.label}${t}`);
    if (c.description) out.push(`  - ${c.description}`);
  }
  out.push("", "## 本文に入れられる差し込み（その人の数字に、自動で置き換わります）", "");
  for (const v of varsOf(domain)) out.push(`- {${v.key}}：${v.label}（例：${v.example}）`);
  out.push("");
  return out;
}

/** 1つの分野の観点 → Markdownの文章（見出し1つ分。続けて、書き方のメモも付く） */
export function viewpointsToMarkdownSection(domain: AdviceDomain, list: AdviceViewpoint[]): string {
  const table = viewpointsToTable(domain, list);
  const cols = sheetColumns(domain);
  const idx = (k: SheetColKey): number => cols.findIndex((c) => c.key === k);
  const out: string[] = [`# ${SHEET_NAME[domain]}`, ""];
  if (list.length === 0) out.push("（まだ観点がありません。「## 見出し」から書き足してください）", "");
  for (const row of table.slice(1)) {
    out.push(`## ${row[idx("title")].replace(/\s*\n\s*/g, " ").trim()}`, "");
    for (const c of fieldColumns(domain)) out.push(`- ${c.name}：${row[idx(c.key)]}`.trimEnd());
    out.push("", BODY_MARK, "", ...quote(row[idx("body")]), "");
    const note = row[idx("note")];
    out.push(NOTE_MARK, "", ...(note === "" ? [">"] : quote(note)), "");
  }
  out.push(...guideLines(domain));
  return out.join("\n");
}

// ---------------- Markdown → 観点（取り込み） ----------------

type Block = { title: string; fields: Map<SheetColKey, string>; body: string[]; note: string[]; extraErrors: string[] };

const normKey = (s: string): string => s.replace(/[\s　]+/g, "").replace(/[（(].*$/, "");
const headingOf = (line: string, level: 1 | 2): string | null => {
  const m = (level === 1 ? /^#(?!#)\s+(.*)$/ : /^##(?!#)\s+(.*)$/).exec(line);
  return m ? m[1].trim() : null;
};

/** ファイル全体を、「# 」ごとの区画に分け、この分野の区画の行を返す */
function sectionLines(domain: AdviceDomain, text: string): { lines: string[] } | { error: string } {
  const all = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  const sections: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }];
  for (const line of all) {
    const h = headingOf(line, 1);
    if (h !== null) sections.push({ title: h, lines: [] });
    else sections[sections.length - 1].lines.push(line);
  }
  const mine = sections.find((s) => s.title === SHEET_NAME[domain]);
  if (mine) return { lines: mine.lines };
  const otherName = SHEET_NAME[domain === "mtlr" ? "training" : "mtlr"];
  if (sections.some((s) => s.title === otherName)) return { error: `「${SHEET_NAME[domain]}」の区画（「# ${SHEET_NAME[domain]}」の行）が見つかりません。別の分野のファイルではありませんか？` };
  // 分野の見出しがないファイル：先頭から読む（「## 見出し」で始まるものとして扱う）
  const first = sections.filter((s) => s.title === null || !/^選択肢と書き方/.test(s.title));
  return { lines: first.flatMap((s) => s.lines) };
}

/** Markdownの文章 → 観点の入力内容。間違いは、何番目の観点かを添えた文章で返す */
export function markdownToViewpoints(domain: AdviceDomain, text: string): ParsedSheet {
  const section = sectionLines(domain, text);
  if ("error" in section) return { rows: [], errors: [section.error] };

  const fieldCols = fieldColumns(domain);
  const keyOf = new Map(fieldCols.map((c) => [normKey(c.name), c.key]));
  const blocks: Block[] = [];
  let cur: Block | null = null;
  let mode: "fields" | "body" | "note" = "fields";

  for (const raw of section.lines) {
    const title = headingOf(raw, 2);
    if (title !== null) {
      cur = { title, fields: new Map(), body: [], note: [], extraErrors: [] };
      blocks.push(cur);
      mode = "fields";
      continue;
    }
    if (!cur) continue; // 最初の「## 」より前は、説明として読み飛ばす
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (trimmed.startsWith("**本文")) { mode = "body"; continue; }
    if (trimmed.startsWith("**運営メモ")) { mode = "note"; continue; }
    if (trimmed === "---") continue;

    // 「- 項目名：値」の行（分かっている項目名のときだけ。本文の途中に出てきても、項目として読む）
    const field = /^[-*+]\s*([^:：]+?)\s*[:：]\s*(.*)$/.exec(trimmed);
    if (field) {
      const key = keyOf.get(normKey(field[1]));
      if (key) { cur.fields.set(key, field[2].trim()); mode = "fields"; continue; }
      if (mode === "fields") {
        cur.extraErrors.push(`「${field[1]}」という項目は分かりません（${fieldCols.map((c) => c.name).join("・")}から選んでください）`);
        continue;
      }
    }
    if (mode === "fields") {
      if (trimmed === "") continue;
      if (!trimmed.startsWith(">")) {
        cur.extraErrors.push(`「${trimmed.slice(0, 20)}」は読み取れません。「- 項目名：値」の形で書いてください（本文は「**本文**」の下に、「> 」を付けて書きます）`);
        continue;
      }
      mode = "body"; // 「**本文**」の印を忘れて、いきなり「> 」で書いた本文は、本文として読む
    }
    // 本文・運営メモ：「> 」の行を集める（先頭の「> 」1つだけを外す）。「> 」を付け忘れた行も、そのまま読む
    const target = mode === "note" ? cur.note : cur.body;
    if (trimmed === "") { if (target.length > 0) target.push(""); continue; } // 引用の外の空行は、段落の区切り
    const q = /^>\s?(.*)$/.exec(line);
    target.push(q ? q[1] : line);
  }

  if (blocks.length === 0) return { rows: [], errors: ["観点が見つかりません。「## 見出し」から始まる観点を書いてください"] };

  // 表に直して、Excelと同じ検査にかける
  const cols = sheetColumns(domain);
  const table: string[][] = [cols.map((c) => c.name)];
  const join = (lines: string[]): string => lines.join("\n").replace(/^\n+|\n+$/g, "");
  const blockErrors: string[] = [];
  blocks.forEach((b, i) => {
    for (const e of b.extraErrors) blockErrors.push(`${i + 1}番目の観点（${b.title}）：${e}`);
    table.push(cols.map((c) => {
      if (c.key === "title") return b.title;
      if (c.key === "body") return join(b.body);
      if (c.key === "note") return join(b.note);
      return b.fields.get(c.key) ?? "";
    }));
  });
  const parsed = tableToViewpoints(domain, table, (n) => `${n - 1}番目の観点（${blocks[n - 2]?.title ?? ""}）`);
  const errors = [...blockErrors, ...parsed.errors];
  return { rows: errors.length > 0 ? [] : parsed.rows, errors };
}

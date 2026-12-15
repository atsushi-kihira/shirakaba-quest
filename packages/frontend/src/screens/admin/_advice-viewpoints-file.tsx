// =============================================================
// アドバイス観点の ファイル書き出し／取り込み（管理画面「アドバイス観点」の上のボタン）
//  ・書き出し：いまの観点をすべて、Excelの表、または、テキスト（.md）にして保存する（並び順どおり）
//  ・取り込み：直したExcel（.xlsx）かテキスト（.md）を選ぶと、まず「追加・変更・削除がそれぞれ何件か」を見せて、確認のあとで反映する
//    ID が入っている観点は更新。ID が空欄の観点は、新しい観点として追加。並んでいる順番が、画面での並び順になる。
// =============================================================
import { useRef, useState } from "react";
import { Download, FileText, Loader2, Upload } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { adminViewpointsKey, memberViewpointsKey } from "@/hooks/use-advice-viewpoints";
import { downloadBytes, XLSX_MIME } from "@/lib/xlsx-write";
import { buildViewpointWorkbook, DOMAIN_FILE_LABEL } from "@/lib/advice-viewpoints-xlsx";
import { parseXlsxSheets } from "@/lib/xlsx-parse";
import { markdownToViewpoints, viewpointsToMarkdownSection } from "@shared/advice-viewpoints-markdown";
import { OPTIONS_SHEET_NAME, SHEET_NAME, tableToViewpoints, type ParsedSheet, type ParsedViewpointRow } from "@shared/advice-viewpoints-sheet";
import type { AdviceDomain, AdviceViewpoint } from "@shared/advice-viewpoints";

type Summary = { added: string[]; updated: string[]; unchanged: number; removed: string[]; kept: number };

type Props = {
  domain: AdviceDomain;
  viewpoints: AdviceViewpoint[];
  /** 見るだけの管理者（書き出しだけできる） */
  readOnly: boolean;
};

function todayText(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function exportMarkdown(domain: AdviceDomain, viewpoints: AdviceViewpoint[]): void {
  downloadBytes(new TextEncoder().encode(viewpointsToMarkdownSection(domain, viewpoints)), `アドバイス観点_${DOMAIN_FILE_LABEL[domain]}_${todayText()}.md`, "text/markdown;charset=utf-8");
}

function exportExcel(domain: AdviceDomain, viewpoints: AdviceViewpoint[]): void {
  downloadBytes(buildViewpointWorkbook(domain, viewpoints), `アドバイス観点_${DOMAIN_FILE_LABEL[domain]}_${todayText()}.xlsx`, XLSX_MIME);
}

export function ViewpointFileTools({ domain, viewpoints, readOnly }: Props) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [rows, setRows] = useState<ParsedViewpointRow[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [deleteMissing, setDeleteMissing] = useState(false);
  const [plan, setPlan] = useState<Summary | null>(null);

  const base = `/admin/${domain}/advice-viewpoints/import`;
  const payload = (items: ParsedViewpointRow[], del: boolean, dryRun: boolean) => ({
    items: items.map((r) => ({ rowNumber: r.rowNumber, label: r.label, id: r.id, input: r.input })), deleteMissing: del, dryRun,
  });
  const errorText = (e: unknown): string => (e instanceof ApiError ? e.message : "うまくいきませんでした。もう一度お試しください");

  function reset() {
    setRows(null); setPlan(null); setDeleteMissing(false); setFileName("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onPick(file: File | undefined) {
    if (!file) return;
    setMessage(null); setPlan(null); setRows(null);
    setBusy(true);
    try {
      const isMd = /\.(md|markdown|txt)$/i.test(file.name);
      if (!isMd && !/\.xlsx$/i.test(file.name)) { setMessage({ tone: "error", text: "Excelファイル（.xlsx）か、テキストファイル（.md）を選んでください" }); return; }
      let parsed: ParsedSheet;
      if (isMd) {
        parsed = markdownToViewpoints(domain, await file.text());
      } else {
        const sheets = await parseXlsxSheets(await file.arrayBuffer());
        const sheet = sheets.find((s) => s.name === SHEET_NAME[domain])
          ?? sheets.find((s) => s.name !== OPTIONS_SHEET_NAME && s.name !== SHEET_NAME[domain === "mtlr" ? "training" : "mtlr"])
          ?? null;
        if (!sheet) { setMessage({ tone: "error", text: `「${SHEET_NAME[domain]}」のシートが見つかりません。この画面から書き出したファイルを使ってください` }); return; }
        parsed = tableToViewpoints(domain, sheet.rows);
      }
      if (parsed.errors.length > 0) {
        const shown = parsed.errors.slice(0, 10).join("\n") + (parsed.errors.length > 10 ? `\n…ほか${parsed.errors.length - 10}件` : "");
        setMessage({ tone: "error", text: `取り込めませんでした。ファイルを直して、もう一度選んでください。\n${shown}` });
        return;
      }
      const res = await api.post<{ data: Summary }>(base, payload(parsed.rows, false, true));
      setRows(parsed.rows); setFileName(file.name); setPlan(res.data);
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof ApiError ? `取り込めませんでした。\n${e.message}` : "ファイルを読み込めませんでした。書き出したファイルを直して、保存し直したものを選んでください" });
    } finally {
      setBusy(false);
    }
  }

  async function onToggleDelete(v: boolean) {
    if (!rows) return;
    setDeleteMissing(v);
    setBusy(true); setMessage(null);
    try {
      setPlan((await api.post<{ data: Summary }>(base, payload(rows, v, true))).data);
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!rows) return;
    setBusy(true); setMessage(null);
    try {
      const res = await api.post<{ data: Summary }>(base, payload(rows, deleteMissing, false));
      qc.invalidateQueries({ queryKey: adminViewpointsKey(domain) });
      qc.invalidateQueries({ queryKey: memberViewpointsKey(domain) });
      const s = res.data;
      reset();
      setMessage({ tone: "ok", text: `反映しました（追加${s.added.length}件・変更${s.updated.length}件${s.removed.length > 0 ? `・削除${s.removed.length}件` : ""}）` });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const changes = plan ? plan.added.length + plan.updated.length + plan.removed.length : 0;
  const list = (title: string, items: string[]) => items.length === 0 ? null : (
    <li><span className="font-medium">{title}（{items.length}件）</span>
      <ul className="list-disc pl-5 mt-0.5">{items.slice(0, 20).map((t, i) => <li key={i}>{t}</li>)}{items.length > 20 && <li>…ほか{items.length - 20}件</li>}</ul>
    </li>
  );

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => exportExcel(domain, viewpoints)} disabled={viewpoints.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border disabled:opacity-50"
          style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-800)" }}>
          <Download size={16} />Excelに書き出す
        </button>
        <button type="button" onClick={() => exportMarkdown(domain, viewpoints)} disabled={viewpoints.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border disabled:opacity-50"
          style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-800)" }}>
          <FileText size={16} />テキスト（.md）に書き出す
        </button>
        {!readOnly && (
          <>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border disabled:opacity-50"
              style={{ borderColor: "var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-800)" }}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}ファイルから取り込む（Excel／.md）
            </button>
            <input ref={fileRef} type="file" accept=".xlsx,.md,.markdown,.txt" className="hidden" onChange={(e) => { void onPick(e.target.files?.[0]); }} />
          </>
        )}
      </div>

      {message && (
        <p className="text-sm mt-2 whitespace-pre-line" role="alert" style={{ color: message.tone === "ok" ? "var(--color-success-dk)" : "var(--color-brand)" }}>{message.text}</p>
      )}

      {plan && rows && (
        <div className="mt-3 rounded-xl p-4 text-sm" style={{ background: "var(--color-paper-100)", border: "1px solid var(--color-paper-300)", color: "var(--color-ink-800)" }}>
          <p className="font-medium mb-1">📥 「{fileName}」を取り込むと、こうなります（まだ反映していません）</p>
          <ul className="space-y-1.5 text-xs leading-relaxed" style={{ color: "var(--color-ink-700)" }}>
            {list("➕ 追加される観点", plan.added)}
            {list("✏️ 内容が変わる観点", plan.updated)}
            {list("🗑️ 削除される観点", plan.removed)}
            <li>変更なし：{plan.unchanged}件{plan.kept > 0 ? `／ファイルにないので、そのまま残る観点：${plan.kept}件` : ""}</li>
          </ul>
          <label className="flex items-start gap-2 mt-3 text-xs cursor-pointer" style={{ color: "var(--color-ink-700)" }}>
            <input type="checkbox" checked={deleteMissing} disabled={busy} onChange={(e) => { void onToggleDelete(e.target.checked); }} className="mt-0.5" />
            <span>ファイルにない観点は、削除する（チェックしないと、ファイルにない観点は、そのまま残ります）</span>
          </label>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={() => { void apply(); }} disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: "var(--color-brand)" }}>
              {busy && <Loader2 size={16} className="animate-spin" />}この内容で反映する
            </button>
            <button type="button" onClick={reset} disabled={busy} className="px-4 py-2 rounded-xl text-sm border" style={{ borderColor: "var(--color-paper-300)", color: "var(--color-ink-700)" }}>やめる</button>
          </div>
          {changes === 0 && <p className="text-xs mt-2" style={{ color: "var(--color-ink-500)" }}>文章や条件に変わるところはありません（反映すると、並び順だけ、ファイルの順になります）。</p>}
        </div>
      )}
    </div>
  );
}

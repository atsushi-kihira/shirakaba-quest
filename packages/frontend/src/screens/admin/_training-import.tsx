// =============================================================
// 管理画面「トレーニングレポート」— レポートの取り込み
//   ①BNIのPDFレポート ②表の文字の貼り付け ③生の受講データ（Excel・CSV）のどれかを選ぶ → 確認 → 取り込む
// =============================================================
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { extractPdfLines } from "@/lib/mtlr-pdf";
import { readTableFile, TABLE_FILE_ACCEPT } from "@/lib/csv-parse";
import { mtlrDisplayName, mtlrYmLabel, mtlrYmOf } from "@shared/mtlr";
import { COUNTED_KEYS, countTaken, footerMatches, parseTrainingLines, type ParsedTraining } from "@shared/training";
import { carryForwardFromPrevious, looksLikeEventTable, parseTrainingEvents } from "@shared/training-events";
import { fmtImportedAt } from "./_stats-shared";
import { TRAINING_QUERY_KEY, useTrainingData } from "./_training-shared";

type PersonMatch = {
  personKey: string;
  displayName: string;
  memberId: string | null;
  memberName: string | null;
  via: "link" | "auto" | "excluded" | "none";
};
type PreviewResult = { people: PersonMatch[]; existing: { ym: string; rowCount: number; importedAt: number } | null };
type ImportResult = { ym: string; rowCount: number; replaced: boolean; unmatched: string[] };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** 生の受講データから取り込んだときの、確認用のメモ */
type EventNote = {
  eventCount: number;
  unmapped: { type: string; count: number }[];
  skippedRows: number;
  carriedCells: number;
  previousYm: string | null;
  missingPeople: string[];
};

const VIA_LABEL: Record<PersonMatch["via"], string> = {
  link: "✅ ひも付け済み",
  auto: "✅ 名前が一致",
  excluded: "－ メンバーではない",
  none: "❓ 見つかりません（登録前の人は、登録後に自動で結びつきます）",
};

export function TrainingImportPanel({ onImported }: { onImported: (ym: string) => void }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [parsed, setParsed] = useState<ParsedTraining | null>(null);
  const [parseId, setParseId] = useState(0);
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [done, setDone] = useState<ImportResult | null>(null);
  const [eventNote, setEventNote] = useState<EventNote | null>(null);
  const trainingData = useTrainingData();

  function accept(p: ParsedTraining, name: string, note: EventNote | null = null) {
    setError(null);
    setEventNote(note);
    setDone(null);
    setConfirmReplace(false);
    if (p.rows.length === 0) {
      setParsed(null);
      setError("表の内容が読み取れませんでした。BNIのトレーニングレポート（PDF）か、生の受講データ（Excel）かどうか確認してください。PDFが画像だけのときは、表の文字をコピーして、下の欄に貼り付けてください。");
      return;
    }
    setParsed(p);
    setFileName(name);
    setPeriodFrom(p.periodFrom ?? "");
    setPeriodTo(p.periodTo ?? "");
    setParseId((n) => n + 1);
  }

  /** 生の受講データ（Excel・CSV）：1行が1人の1回の受講。講座ごとに最新の受講日にまとめ、前の月のレポートから足りない分を引き継ぐ */
  async function readEvents(file: File) {
    setParsing(true);
    setError(null);
    try {
      const table = await readTableFile(file);
      if (!looksLikeEventTable(table)) {
        setParsed(null);
        setError("生の受講データとして読み取れませんでした。「姓」「名」「イベント日」「イベントタイプ」の列がある表か確認してください。");
        return;
      }
      const ev = parseTrainingEvents(table);
      if (!ev || ev.people.length === 0 || !ev.periodFrom || !ev.periodTo) {
        setParsed(null);
        setError("受講の記録が読み取れませんでした。日付が入っているか確認してください。");
        return;
      }
      const ym = mtlrYmOf(ev.periodTo);
      const previous = [...(trainingData.data?.reports ?? [])].filter((r) => r.ym < ym).sort((a, b) => b.ym.localeCompare(a.ym))[0] ?? null;
      const carry = carryForwardFromPrevious(ev.people, previous?.rows ?? [], ev.periodFrom);
      accept(
        { periodFrom: ev.periodFrom, periodTo: ev.periodTo, rows: carry.rows, footer: null, skipped: [] },
        file.name,
        { eventCount: ev.eventCount, unmapped: ev.unmapped, skippedRows: ev.skippedRows, carriedCells: carry.carriedCells, previousYm: previous?.ym ?? null, missingPeople: carry.missingPeople },
      );
    } catch (e) {
      setParsed(null);
      setError(e instanceof Error && e.message ? e.message : "ファイルを読み取れませんでした。ファイルが壊れていないか確認してください。");
    } finally {
      setParsing(false);
    }
  }

  async function readFile(file: File) {
    if (/\.(xlsx|xls|csv|tsv|txt)$/i.test(file.name)) {
      await readEvents(file);
      return;
    }
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      setError("PDFファイル、または生の受講データ（Excel）を選んでください。");
      return;
    }
    setParsing(true);
    setError(null);
    try {
      accept(parseTrainingLines(await extractPdfLines(file)), file.name);
    } catch {
      setParsed(null);
      setError("PDFを読み取れませんでした。ファイルが壊れていないか確認するか、表の文字をコピーして、下の欄に貼り付けてください。");
    } finally {
      setParsing(false);
    }
  }

  function readPaste() {
    accept(parseTrainingLines(pasteText.split(/\r?\n/)), "貼り付けたテキスト");
  }

  const rows = parsed?.rows ?? [];
  const periodOk = ISO.test(periodFrom) && ISO.test(periodTo) && periodFrom <= periodTo;

  const preview = useQuery({
    queryKey: ["admin", "training", "preview", parseId, periodOk ? periodTo : ""],
    queryFn: async () => (await api.post<{ data: PreviewResult }>("/admin/training/preview", { rows, periodTo: periodOk ? periodTo : undefined })).data,
    enabled: rows.length > 0,
    staleTime: Infinity,
  });
  const existing = preview.data?.existing ?? null;

  // 読み取りの確認：各人の「受講済数」と、レポートの末尾の合計
  const hasPrinted = rows.some((r) => r.printedCount !== null);
  const countMismatch = rows.filter((r) => r.printedCount !== null && countTaken(r.cells) !== r.printedCount);
  const total = rows.reduce((s, r) => s + countTaken(r.cells), 0);
  const footer = parsed?.footer ?? null;
  const footerCheck = footerMatches(rows.map((r) => r.cells), footer);
  const footerOk = footerCheck ? footerCheck.ok : null;
  const unmatched = (preview.data?.people ?? []).filter((p) => p.via === "none");

  const importMutation = useMutation({
    mutationFn: async () => (await api.post<{ data: ImportResult }>("/admin/training/import", {
      periodFrom, periodTo, sourceFilename: fileName, overwrite: Boolean(existing), footer, rows,
    })).data,
    onSuccess: (r) => {
      setDone(r);
      setParsed(null);
      setPasteText("");
      setConfirmReplace(false);
      qc.invalidateQueries({ queryKey: TRAINING_QUERY_KEY });
      onImported(r.ym);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "取り込めませんでした。時間をおいて、もう一度お試しください。"),
  });

  return (
    <div className="space-y-4">
      <div className="card-paper p-5">
        <h2 className="font-semibold text-base mb-1" style={{ color: "var(--color-ink-800)" }}>📥 レポートを取り込む</h2>
        <p className="text-sm mb-4" style={{ color: "var(--color-ink-600)" }}>
          BNIのトレーニングレポート（PDF）、または、BNIコネクトから出力した生の受講データ（Excel）を選んでください。毎月取り込むと、受講率の推移が見られます。同じ月をもう一度取り込むと、置き換わります。
          生の受講データ（1行が1人の1回の受講）を選んだときは、講座ごとに、いちばん新しい受講日を使います。
        </p>

        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) void readFile(f); }}
          className="flex flex-col items-center justify-center gap-2 rounded-2xl py-8 px-4 cursor-pointer text-center transition"
          style={{ border: `2px dashed ${dragging ? "var(--color-brand)" : "var(--color-paper-400)"}`, background: dragging ? "var(--color-paper-200)" : "var(--color-paper-100)" }}
        >
          {parsing ? <Loader2 size={28} className="animate-spin" style={{ color: "var(--color-ink-400)" }} /> : <FileUp size={28} style={{ color: "var(--color-ink-500)" }} />}
          <span className="text-sm font-medium" style={{ color: "var(--color-ink-800)" }}>{parsing ? "読み取っています…" : "ここにPDF・Excelをドラッグ、またはクリックして選ぶ"}</span>
          <input ref={fileRef} type="file" accept={`application/pdf,.pdf,${TABLE_FILE_ACCEPT}`} className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} />
        </label>

        <details className="mt-3">
          <summary className="text-xs cursor-pointer" style={{ color: "var(--color-ink-500)" }}>PDFがうまく読み取れないとき：表の文字を貼り付ける</summary>
          <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={5}
            placeholder={"PDFを開いて表の部分をコピーし、ここに貼り付けてください。\n（例）小堀 貴弘 12 受講済 受講済 26/1/30 未受講 25/12/10 …"}
            className="w-full mt-2 rounded-xl px-3 py-2 text-sm" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)" }} />
          <button type="button" onClick={readPaste} disabled={!pasteText.trim()}
            className="mt-2 px-4 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-40" style={{ background: "var(--color-ink-700)" }}>
            貼り付けた文字を読み取る
          </button>
        </details>

        {error && (
          <div className="mt-4 flex gap-2 rounded-xl px-3 py-2.5 text-sm" style={{ background: "#fdecec", color: "var(--color-brand-dk)" }} role="alert">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        )}
        {done && (
          <div className="mt-4 flex gap-2 rounded-xl px-3 py-2.5 text-sm" style={{ background: "#e8f4e8", color: "var(--color-success-dk)" }} role="status">
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
            <span>
              {mtlrYmLabel(done.ym)}のレポート（{done.rowCount}人）を{done.replaced ? "置き換えて" : ""}取り込みました。
              {done.unmatched.length > 0 && `メンバーと結びつかなかった人が${done.unmatched.length}人います（登録前の人は、登録後に自動で結びつきます。名前が違う場合は、下の「名前のひも付け」で設定できます）。`}
            </span>
          </div>
        )}
      </div>

      {parsed && rows.length > 0 && (
        <div className="card-paper p-5 space-y-4">
          <div>
            <h2 className="font-semibold text-base" style={{ color: "var(--color-ink-800)" }}>✅ 読み取れた内容の確認</h2>
            <p className="text-sm mt-1" style={{ color: "var(--color-ink-600)" }}>{fileName}から、<b>{rows.length}人</b>の受講状況を読み取りました。内容を確認して、取り込んでください。</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {([["期間の始まり（From）", periodFrom, setPeriodFrom], ["期間の終わり（To）", periodTo, setPeriodTo]] as const).map(([label, value, set]) => (
              <label key={label} className="block text-xs" style={{ color: "var(--color-ink-600)" }}>
                {label}
                <input type="date" value={value} onChange={(e) => { set(e.target.value); setConfirmReplace(false); }}
                  className="mt-1 w-full rounded-xl px-3 py-2 text-sm" style={{ border: "1px solid var(--color-paper-300)", background: "var(--color-paper-50)", color: "var(--color-ink-900)" }} />
              </label>
            ))}
          </div>
          {!periodOk && <p className="text-sm" style={{ color: "var(--color-brand-dk)" }}>期間が読み取れませんでした。レポートの上にある「25/11/1 〜 26/10/31」のような期間を、日付で入力してください。</p>}
          {periodOk && <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>この表は <b>{mtlrYmLabel(mtlrYmOf(periodTo))}</b> のレポートとして保存されます。</p>}

          {parsed.skipped.length > 0 && (
            <div className="rounded-xl px-3 py-2.5 text-sm" style={{ background: "#fff6e0", color: "var(--color-ink-800)" }}>
              <p className="font-medium">⚠️ 読み取れなかった行が{parsed.skipped.length}行あります</p>
              <ul className="mt-1 text-xs list-disc pl-5">{parsed.skipped.slice(0, 5).map((s) => <li key={s}>{s}</li>)}</ul>
            </div>
          )}
          {eventNote && (
            <div className="rounded-xl px-3 py-2.5 text-sm space-y-1" style={{ background: "var(--color-paper-100)", color: "var(--color-ink-800)" }}>
              <p className="font-medium">📋 生の受講データ（{eventNote.eventCount}件の受講の記録）から作りました</p>
              <p className="text-xs">講座ごとに、いちばん新しい受講日を使っています。期間は、記録のいちばん新しい月までの12か月にしています（下で直せます）。</p>
              {eventNote.carriedCells > 0 && (
                <p className="text-xs">
                  📎 {eventNote.carriedCells}マスは、{eventNote.previousYm ? mtlrYmLabel(eventNote.previousYm) : "前の月"}のレポートから引き継ぎました。
                  生の受講データに入らない分（データが始まる前の受講や、日付が残らないMSP・MSアドオンの「受講済」）です。
                </p>
              )}
              {!eventNote.previousYm && (
                <p className="text-xs" style={{ color: "var(--color-brand-dk)" }}>
                  ⚠️ 前の月のレポートがないため、引き継ぎはしていません。MSP・MSアドオンの「受講済」は、記録にある分だけになります。
                </p>
              )}
              {eventNote.unmapped.length > 0 && (
                <p className="text-xs" style={{ color: "var(--color-brand-dk)" }}>
                  ⚠️ どの講座にも当てはめられず、レポートに入れていないイベントがあります：{eventNote.unmapped.map((u) => `${u.type}（${u.count}件）`).join("、")}
                </p>
              )}
              {eventNote.skippedRows > 0 && <p className="text-xs" style={{ color: "var(--color-brand-dk)" }}>⚠️ 名前・日付・イベントタイプが読めず、飛ばした行が{eventNote.skippedRows}行あります。</p>}
              {eventNote.missingPeople.length > 0 && (
                <p className="text-xs">
                  ℹ️ 前の月のレポートにいて、今回の受講の記録がない人が{eventNote.missingPeople.length}人います（{eventNote.missingPeople.slice(0, 6).map((n) => mtlrDisplayName(n)).join("、")}{eventNote.missingPeople.length > 6 ? " ほか" : ""}）。
                  この人たちは、今回のレポートには入りません。
                </p>
              )}
            </div>
          )}
          {!hasPrinted ? null : countMismatch.length > 0 ? (
            <div className="rounded-xl px-3 py-2.5 text-sm" style={{ background: "#fff6e0", color: "var(--color-ink-800)" }}>
              <p className="font-medium">⚠️ 数えた受講済数と、レポートの受講済数が違う人が{countMismatch.length}人います</p>
              <p className="text-xs mt-1">読み取りに間違いがあるかもしれません。&emsp;{countMismatch.slice(0, 5).map((r) => mtlrDisplayName(r.rawName)).join("、")}{countMismatch.length > 5 ? " ほか" : ""}</p>
            </div>
          ) : (
            <p className="text-sm" style={{ color: "var(--color-success-dk)" }}>✅ 全員、数えた受講済数がレポートの「受講済数」と一致しました（読み取りに間違いはなさそうです）。</p>
          )}
          {footer && (
            <p className="text-sm" style={{ color: footerOk ? "var(--color-success-dk)" : "var(--color-brand-dk)" }}>
              {footerOk
                ? `✅ レポートの末尾の合計（${footer.headcount}人・受講件数${footer.total}件・受講率${footer.rate}%）とも一致しました。${footerCheck?.includesLast ? "（この月のレポートは、最後の列「その他」の受講も合計に含めて数えています）" : ""}`
                : `⚠️ レポートの末尾の合計（${footer.headcount}人・受講件数${footer.total}件）と、読み取った数（${rows.length}人・${total}件）が違います。`}
            </p>
          )}

          {existing && (
            <div className="rounded-xl px-3 py-2.5 text-sm" style={{ background: "#fdecec", color: "var(--color-brand-dk)" }}>
              <p className="font-medium">🔁 {mtlrYmLabel(existing.ym)}のレポートは、すでに取り込まれています</p>
              <p className="text-xs mt-1">{fmtImportedAt(existing.importedAt)}に取り込んだ{existing.rowCount}人分があります。取り込むと、そちらは新しい内容に置き換わります。</p>
            </div>
          )}

          {preview.isLoading ? (
            <p className="text-sm" style={{ color: "var(--color-ink-500)" }}>メンバーとの照合中…</p>
          ) : unmatched.length > 0 ? (
            <p className="text-sm" style={{ color: "var(--color-ink-700)" }}>
              ❓ メンバーと結びつかない人が{unmatched.length}人います（{unmatched.slice(0, 6).map((p) => p.displayName).join("、")}{unmatched.length > 6 ? " ほか" : ""}）。
              アカウント登録がまだの人は、そのままで大丈夫です。数字は先に保存され、あとで登録・承認されて名前が同じなら、自動で結びつきます。
              ただし、結びつくまでは、入会からの期間を使った判断（入会初期の推奨期間など）はできません。
            </p>
          ) : null}

          <div className="overflow-x-auto rounded-xl" style={{ border: "1px solid var(--color-paper-300)", maxHeight: 320 }}>
            <table className="w-full text-sm border-collapse">
              <thead className="sticky top-0" style={{ background: "var(--color-paper-100)" }}>
                <tr className="text-xs text-left" style={{ color: "var(--color-ink-600)" }}>
                  <th className="px-3 py-2">名前</th><th className="px-3 py-2 text-center">受講済数</th><th className="px-3 py-2">メンバーとの照合</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const m = preview.data?.people[i];
                  const n = countTaken(r.cells);
                  const ng = r.printedCount !== null && n !== r.printedCount;
                  return (
                    <tr key={r.rawName} style={{ borderTop: "1px solid var(--color-paper-300)" }}>
                      <td className="px-3 py-1.5">{mtlrDisplayName(r.rawName)}</td>
                      <td className="px-3 py-1.5 text-center tabular-nums" style={{ color: ng ? "var(--color-brand-dk)" : undefined, fontWeight: ng ? 700 : 400 }}>
                        {n} / {COUNTED_KEYS.length}{ng ? ` ⚠️（レポートは${r.printedCount}）` : ""}
                      </td>
                      <td className="px-3 py-1.5 text-xs" style={{ color: m?.via === "none" ? "var(--color-brand-dk)" : "var(--color-ink-600)" }}>
                        {m ? `${VIA_LABEL[m.via]}${m.memberName ? `（${m.memberName}）` : ""}` : "…"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {existing && !confirmReplace ? (
            <button type="button" disabled={!periodOk} onClick={() => setConfirmReplace(true)}
              className="px-5 py-2.5 rounded-2xl text-sm font-medium text-white disabled:opacity-40" style={{ background: "var(--color-brand)" }}>
              置き換えて取り込む…
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              {existing && <p className="text-sm font-medium" style={{ color: "var(--color-brand-dk)" }}>本当に置き換えますか？（元には戻せません）</p>}
              <button type="button" disabled={!periodOk || importMutation.isPending} onClick={() => importMutation.mutate()}
                className="px-5 py-2.5 rounded-2xl text-sm font-medium text-white disabled:opacity-40 inline-flex items-center gap-2" style={{ background: "var(--color-brand)" }}>
                {importMutation.isPending && <Loader2 size={15} className="animate-spin" />}
                {existing ? "はい、置き換える" : `${rows.length}人ぶんを取り込む`}
              </button>
              {existing && !importMutation.isPending && (
                <button type="button" onClick={() => setConfirmReplace(false)} className="px-4 py-2.5 rounded-2xl text-sm" style={{ color: "var(--color-ink-600)" }}>やめる</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =============================================================
// アドバイス観点の Excel ファイルの中身を作る（書き出し用）
//  1枚目：観点の一覧（分類・誰に見せるか・条件・対象の人は、ドロップダウンで選べる）／2枚目：選択肢と書き方
// =============================================================
import { buildXlsx, type XlsxSheet } from "./xlsx-write";
import {
  ENABLED_LABELS, KIND_SHEET_LABELS, OPTIONS_SHEET_NAME, SHEET_NAME, VISIBILITY_SHEET_LABEL, optionsTable, sheetColumnIndex, sheetColumnWidths,
  targetSheetLabels, viewpointsToTable,
} from "@shared/advice-viewpoints-sheet";
import type { AdviceDomain, AdviceViewpoint } from "@shared/advice-viewpoints";

export const DOMAIN_FILE_LABEL: Record<AdviceDomain, string> = { mtlr: "MTLR", training: "トレーニング" };

const colLetter = (i: number): string => String.fromCharCode(65 + i);

export function buildViewpointWorkbook(domain: AdviceDomain, viewpoints: AdviceViewpoint[]): Uint8Array {
  const table = viewpointsToTable(domain, viewpoints);
  const opts = optionsTable(domain);
  const last = 201; // 追加する行の分も、ドロップダウンを付けておく
  const range = (key: Parameters<typeof sheetColumnIndex>[1]): string => {
    const c = colLetter(sheetColumnIndex(domain, key));
    return `${c}2:${c}${last}`;
  };
  const sheets: XlsxSheet[] = [
    {
      name: SHEET_NAME[domain], rows: table, widths: sheetColumnWidths(domain), header: true,
      validations: [
        { range: range("enabled"), list: [ENABLED_LABELS.on, ENABLED_LABELS.off] },
        { range: range("kind"), list: KIND_SHEET_LABELS },
        { range: range("visibility"), list: [VISIBILITY_SHEET_LABEL.member, VISIBILITY_SHEET_LABEL.admin] },
        { range: range("target"), list: targetSheetLabels(domain) },
        { range: range("condition"), source: `'${OPTIONS_SHEET_NAME}'!$A$2:$A$${opts.conditionCount + 1}` },
      ],
    },
    { name: OPTIONS_SHEET_NAME, rows: opts.rows, widths: [52, 70, 56], header: true },
  ];
  return buildXlsx(sheets);
}

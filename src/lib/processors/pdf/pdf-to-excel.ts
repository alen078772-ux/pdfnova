import JSZip from "jszip";
import {
  createBrowserOcrBackend,
  validateOcrLanguage,
  validateOcrPdfInput,
  type OcrBackend,
  type OcrLanguageCode,
} from "@/lib/processors/pdf/ocr-pdf";
import {
  createBrowserPdfToWordBackend,
  escapeXml,
  groupItemsIntoRows,
  type PdfTextItem,
  type PdfToWordBackend,
} from "@/lib/processors/pdf/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const MAX_PDF_EXCEL_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PDF_EXCEL_PAGES = 200;
export const MAX_ITEMS_PER_PAGE = 25000;

export const PDF_TO_EXCEL_LIMITATIONS: readonly string[] = [
  "Complex multi-level merged headers, nested grids, and irregular magazine layouts may split or shift columns.",
  "Scanned/image-only PDFs contain no selectable text; optional local Tesseract OCR can extract text but may misread low-resolution scans.",
  "Cell values starting with =, +, -, or @ are always stored as literal text to prevent formula injection.",
];

export interface DetectedPdfTable {
  readonly id: string;
  readonly pageStart: number;
  readonly pageEnd: number;
  readonly rows: readonly (readonly string[])[];
  readonly columnCount: number;
  readonly continuedAcrossPages: boolean;
}

export interface PlainTextFallbackLine {
  readonly pageNumber: number;
  readonly text: string;
  readonly isOcrDerived?: boolean;
}

export interface PdfToExcelOptions {
  readonly pageNumbers?: readonly number[];
  readonly detectNumbersSafely?: boolean;
  readonly includePlainTextSheet?: boolean;
  readonly includeSummarySheet?: boolean;
  readonly mergeContinuedTables?: boolean;
  readonly enableOcrFallback?: boolean;
  readonly ocrLanguage?: OcrLanguageCode;
  readonly maxPages?: number;
  readonly signal?: AbortSignal;
}

export interface PdfToExcelProgressUpdate {
  readonly stage:
    | "validating"
    | "extracting"
    | "ocr"
    | "detecting"
    | "building-xlsx"
    | "done";
  readonly currentPage: number;
  readonly totalPages: number;
  readonly percent: number;
  readonly message: string;
}

export interface ExcelWorksheetInput {
  readonly name: string;
  readonly rows: readonly (readonly string[])[];
  readonly isTableSheet: boolean;
  readonly freezeHeaderRow?: boolean;
  readonly enableAutoFilter?: boolean;
}

export interface PdfToExcelExtractionData {
  readonly status: "ready" | "scanned_needs_ocr";
  readonly filename: string;
  readonly totalPagesInPdf: number;
  readonly processedPagesCount: number;
  readonly tables: readonly DetectedPdfTable[];
  readonly plainTextLines: readonly PlainTextFallbackLine[];
  readonly ocrNeededPages: readonly number[];
  readonly ocrProcessedPages: readonly number[];
  readonly warnings: readonly string[];
}

export interface PdfToExcelExecutionResult {
  readonly status: "ready" | "scanned_needs_ocr";
  readonly xlsxResult: ProcessingResult | null;
  readonly extraction: PdfToExcelExtractionData;
  readonly worksheetNames: readonly string[];
}

interface PositionedRowCell {
  readonly x: number;
  readonly endX: number;
  readonly text: string;
}

/**
 * Sanitize a worksheet name for Excel: strip invalid chars (\ / ? * [ ] :), trim quotes,
 * enforce 31-char limit, and guarantee uniqueness across all sheets in the workbook.
 */
export function sanitizeWorksheetName(
  rawName: string,
  usedNames: Set<string>,
  fallback = "Sheet"
): string {
  const cleaned = rawName
    .replace(/[\\/?*[\]:]/g, " ")
    .replace(/^'+|'+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const base = (cleaned || fallback).slice(0, 31).trim() || fallback;
  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }

  let counter = 2;
  while (counter < 1000) {
    const suffix = ` (${counter})`;
    const candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }

  const fallbackUnique = `${fallback.slice(0, 24)}-${usedNames.size + 1}`;
  usedNames.add(fallbackUnique.toLowerCase());
  return fallbackUnique;
}

/**
 * Convert 1-based column index to Excel column letters (1 -> A, 27 -> AA).
 */
export function columnIndexToLetter(colIndex1Based: number): string {
  let n = colIndex1Based;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || "A";
}

/**
 * Check if a string is a formula-injection risk (=, +, -, @, or leading tab/CR followed by those).
 */
export function isFormulaInjectionRisk(value: string): boolean {
  const trimmedStart = value.replace(/^[\t\r\n ]+/, "");
  return /^[=+\-@]/.test(trimmedStart);
}

/**
 * Parse a cell string into a safe numeric string for Excel `<c t="n"><v>...</v></c>`,
 * supporting negative numbers and comma-grouped thousands while preserving leading zeros,
 * dates, and rejecting formula-injection payloads.
 */
export function parseSafeNumericValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Reject formula-injection prefixes except a pure negative number like "-123.45"
  if (/^[\t\r\n ]*[=+@]/.test(trimmed)) {
    return null;
  }
  // Preserve leading zeros like "00123" or "-00123" as text
  if (/^-?0\d+/.test(trimmed)) {
    return null;
  }
  // Match plain numbers or properly comma-grouped numbers (e.g. 1,234.56 or -1,234)
  const plainMatch = /^-?\d{1,12}(\.\d{1,6})?$/.test(trimmed);
  const commaMatch = /^-?\d{1,3}(,\d{3})+(\.\d{1,6})?$/.test(trimmed);
  if (!plainMatch && !commaMatch) {
    return null;
  }
  const normalized = commaMatch ? trimmed.replace(/,/g, "") : trimmed;
  const num = Number(normalized);
  return Number.isFinite(num) ? normalized : null;
}

/**
 * Determine if a cell string can be safely stored as an Excel numeric value without corrupting
 * leading zeros, IDs, dates, or formulas.
 */
export function isSafeNumericCell(value: string): boolean {
  return parseSafeNumericValue(value) !== null;
}

/**
 * Build an RFC 4180-compliant CSV string from worksheet rows with formula-injection neutralization.
 */
export function buildCsvFromRows(
  rows: readonly (readonly string[])[],
  includeUtf8Bom = true
): string {
  const lines = rows.map((row) =>
    row
      .map((cell) => {
        const raw = (cell ?? "").normalize("NFC");
        const safe =
          isFormulaInjectionRisk(raw) && parseSafeNumericValue(raw) === null
            ? `'${raw}`
            : raw;
        if (/[",\r\n]/.test(safe)) {
          return `"${safe.replace(/"/g, '""')}"`;
        }
        return safe;
      })
      .join(",")
  );
  const csv = lines.join("\r\n");
  return includeUtf8Bom ? `\uFEFF${csv}` : csv;
}

function splitRowIntoPositionedSegments(
  items: readonly PdfTextItem[],
  avgHeight: number
): PositionedRowCell[] {
  if (items.length === 0) return [];
  const gapThreshold = Math.max(18, avgHeight * 1.6);
  const segments: PositionedRowCell[] = [];

  let curStart = items[0].x;
  let curEnd = items[0].x + Math.max(items[0].width, items[0].text.length * 4);
  let curText = items[0].text.trim();

  for (let i = 1; i < items.length; i += 1) {
    const item = items[i];
    const txt = item.text.trim();
    if (!txt) continue;
    const gap = item.x - curEnd;
    if (gap >= gapThreshold) {
      if (curText) {
        segments.push({ x: curStart, endX: curEnd, text: curText });
      }
      curStart = item.x;
      curEnd = item.x + Math.max(item.width, txt.length * 4);
      curText = txt;
    } else {
      curText = curText ? `${curText}${gap > 1.5 ? " " : ""}${txt}` : txt;
      curEnd = Math.max(curEnd, item.x + Math.max(item.width, txt.length * 4));
    }
  }
  if (curText) {
    segments.push({ x: curStart, endX: curEnd, text: curText });
  }
  return segments;
}

function alignTableClusterRows(
  cluster: readonly (readonly PositionedRowCell[])[],
  tolerance = 22
): string[][] {
  // Build column x-anchors by clustering x-positions across all rows in the table
  const allXs = cluster
    .flat()
    .map((cell) => cell.x)
    .sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of allXs) {
    const matchIdx = anchors.findIndex((a) => Math.abs(a - x) <= tolerance);
    if (matchIdx === -1) {
      anchors.push(x);
    }
  }
  anchors.sort((a, b) => a - b);

  return cluster.map((row) => {
    const aligned = Array.from({ length: anchors.length }, () => "");
    for (const cell of row) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i += 1) {
        const d = Math.abs(anchors[i] - cell.x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const normalizedText = cell.text.normalize("NFC");
      aligned[bestIdx] = aligned[bestIdx]
        ? `${aligned[bestIdx]} ${normalizedText}`.trim()
        : normalizedText;
    }
    return aligned;
  });
}

function areRowSegmentsCompatible(
  prevSegments: readonly PositionedRowCell[],
  currSegments: readonly PositionedRowCell[],
  tolerance: number
): boolean {
  // If column counts differ dramatically and X-anchors don't overlap, treat as separate tables
  if (
    Math.abs(prevSegments.length - currSegments.length) >= 3 &&
    Math.min(prevSegments.length, currSegments.length) <= 2
  ) {
    return false;
  }
  const matched = currSegments.filter((c) =>
    prevSegments.some((p) => Math.abs(p.x - c.x) <= tolerance * 1.5)
  ).length;
  return matched >= 1;
}

/**
 * Detect likely tables and non-tabular plain-text fallback lines on a single PDF page.
 */
export function detectTablesAndTextOnPage(
  items: readonly PdfTextItem[],
  pageNumber: number
): {
  readonly tables: DetectedPdfTable[];
  readonly plainLines: PlainTextFallbackLine[];
} {
  const rows = groupItemsIntoRows(items);
  if (rows.length === 0) {
    return { tables: [], plainLines: [] };
  }

  const tables: DetectedPdfTable[] = [];
  const plainLines: PlainTextFallbackLine[] = [];
  let activeCluster: PositionedRowCell[][] = [];
  let activePrevY: number | null = null;
  let activeAvgHeight = 11;
  let tableCounter = 0;

  const flushCluster = () => {
    if (activeCluster.length >= 2) {
      const tolerance = Math.max(14, Math.min(28, activeAvgHeight * 2.1));
      const alignedRows = alignTableClusterRows(activeCluster, tolerance);
      const colCount = alignedRows[0]?.length ?? 0;
      if (colCount >= 2) {
        tableCounter += 1;
        tables.push({
          id: `p${pageNumber}-t${tableCounter}`,
          pageStart: pageNumber,
          pageEnd: pageNumber,
          rows: alignedRows,
          columnCount: colCount,
          continuedAcrossPages: false,
        });
      } else {
        for (const r of activeCluster) {
          plainLines.push({
            pageNumber,
            text: r.map((c) => c.text).join(" "),
          });
        }
      }
    } else if (activeCluster.length === 1) {
      plainLines.push({
        pageNumber,
        text: activeCluster[0].map((c) => c.text).join(" "),
      });
    }
    activeCluster = [];
  };

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const segments = splitRowIntoPositionedSegments(row.items, row.avgHeight);
    if (segments.length >= 2) {
      const tolerance = Math.max(14, Math.min(28, row.avgHeight * 2.1));
      const largeVerticalGap =
        activePrevY !== null &&
        Math.abs(activePrevY - row.y) > Math.max(38, row.avgHeight * 3.4);
      const incompatible =
        activeCluster.length > 0 &&
        !areRowSegmentsCompatible(
          activeCluster[activeCluster.length - 1],
          segments,
          tolerance
        );
      if (activeCluster.length > 0 && (largeVerticalGap || incompatible)) {
        flushCluster();
      }
      activeCluster.push(segments);
      activePrevY = row.y;
      activeAvgHeight = row.avgHeight;
    } else {
      flushCluster();
      activePrevY = null;
      const singleText = segments
        .map((s) => s.text)
        .join(" ")
        .trim()
        .normalize("NFC");
      if (singleText) {
        plainLines.push({ pageNumber, text: singleText });
      }
    }
  }
  flushCluster();

  return { tables, plainLines };
}

/**
 * Merge consecutive tables across adjacent pages when column counts match (stripping repeated header row).
 */
export function mergeContinuedPageTables(
  tables: readonly DetectedPdfTable[]
): DetectedPdfTable[] {
  if (tables.length <= 1) return [...tables];
  const merged: DetectedPdfTable[] = [];

  for (const current of tables) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      current.pageStart === prev.pageEnd + 1 &&
      current.columnCount === prev.columnCount &&
      prev.rows.length > 0 &&
      current.rows.length > 0
    ) {
      const prevHeader = prev.rows[0].map((c) => c.trim().toLowerCase());
      const curFirst = current.rows[0].map((c) => c.trim().toLowerCase());
      const sameHeader =
        prevHeader.length === curFirst.length &&
        prevHeader.every((val, idx) => val === curFirst[idx]);

      const rowsToAppend = sameHeader ? current.rows.slice(1) : current.rows;
      if (sameHeader || current.columnCount >= 2) {
        merged[merged.length - 1] = {
          ...prev,
          pageEnd: current.pageEnd,
          rows: [...prev.rows, ...rowsToAppend],
          continuedAcrossPages: true,
        };
        continue;
      }
    }
    merged.push(current);
  }

  return merged;
}

/**
 * Build a spec-compliant .xlsx ZIP archive in browser memory using JSZip.
 */
export async function buildXlsxZipBytes(
  sheets: readonly ExcelWorksheetInput[],
  options: { readonly detectNumbersSafely?: boolean } = {}
): Promise<Uint8Array> {
  if (sheets.length === 0) {
    throw new ProcessingError("Cannot build an Excel workbook with 0 worksheets.");
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();
  const resolvedSheets = sheets.map((s, idx) => ({
    ...s,
    safeName: sanitizeWorksheetName(s.name, usedNames, `Sheet${idx + 1}`),
  }));

  const sheetOverrides = resolvedSheets
    .map(
      (_s, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join("");

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${resolvedSheets
    .map(
      (_s, idx) =>
        `<Relationship Id="rIdSheet${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join("")}
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${resolvedSheets
      .map(
        (s, idx) =>
          `<sheet name="${escapeXml(s.safeName)}" sheetId="${idx + 1}" r:id="rIdSheet${idx + 1}"/>`
      )
      .join("")}
  </sheets>
</workbook>`;

  // Styles: xf 0 = default text (@), xf 1 = bold header with fill & border, xf 2 = bordered text cell (@)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;

  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", rootRelsXml);
  zip.file("xl/_rels/workbook.xml.rels", workbookRelsXml);
  zip.file("xl/workbook.xml", workbookXml);
  zip.file("xl/styles.xml", stylesXml);

  resolvedSheets.forEach((sheet, sheetIdx) => {
    const maxCols = Math.max(1, ...sheet.rows.map((r) => r.length));
    const colWidths = Array.from({ length: maxCols }, (_, colIdx) => {
      let maxLen = 10;
      for (const row of sheet.rows) {
        const val = row[colIdx] ?? "";
        maxLen = Math.max(maxLen, Math.min(50, val.length + 3));
      }
      return maxLen;
    });

    const colsXml = `<cols>${colWidths
      .map(
        (w, idx) =>
          `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
      )
      .join("")}</cols>`;

    const sheetViewsXml =
      sheet.freezeHeaderRow && sheet.rows.length > 1
        ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
        : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const cellsXml = row
          .map((rawCell, cIdx) => {
            const cellRef = `${columnIndexToLetter(cIdx + 1)}${rowNum}`;
            const styleIdx = sheet.isTableSheet ? (rIdx === 0 ? 1 : 2) : rIdx === 0 ? 1 : 0;
            const cellStr = rawCell ?? "";

            // Always store formula-risk prefixes (=, +, -, @) and leading zeros as literal inline strings
            const numericVal =
              options.detectNumbersSafely && rIdx > 0
                ? parseSafeNumericValue(cellStr)
                : null;
            if (numericVal !== null) {
              return `<c r="${cellRef}" s="${styleIdx}" t="n"><v>${numericVal}</v></c>`;
            }

            return `<c r="${cellRef}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cellStr)}</t></is></c>`;
          })
          .join("");
        return `<row r="${rowNum}">${cellsXml}</row>`;
      })
      .join("");

    const lastColLetter = columnIndexToLetter(maxCols);
    const autoFilterXml =
      sheet.enableAutoFilter && sheet.rows.length > 1
        ? `<autoFilter ref="A1:${lastColLetter}${sheet.rows.length}"/>`
        : "";

    const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViewsXml}
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${autoFilterXml}
</worksheet>`;

    zip.file(`xl/worksheets/sheet${sheetIdx + 1}.xml`, worksheetXml);
  });

  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/**
 * Extract tables and plain-text fallback from PDF bytes, optionally running local OCR on scanned pages.
 */
export async function extractPdfToExcelData(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToExcelOptions = {},
  backend: PdfToWordBackend = createBrowserPdfToWordBackend(),
  onProgress?: (update: PdfToExcelProgressUpdate) => void
): Promise<PdfToExcelExtractionData> {
  if (options.signal?.aborted) {
    throw new ProcessingError("PDF to Excel conversion was cancelled.");
  }
  if (pdfBytes.byteLength > MAX_PDF_EXCEL_BYTES) {
    throw new ProcessingError(
      `"${filename}" exceeds the 50 MB maximum PDF size limit.`
    );
  }

  onProgress?.({
    stage: "validating",
    currentPage: 0,
    totalPages: 0,
    percent: 5,
    message: "Validating PDF structure...",
  });

  const pdfDoc = await validateOcrPdfInput(pdfBytes, filename);
  const totalPagesInPdf = pdfDoc.getPageCount();
  if (totalPagesInPdf === 0) {
    throw new ProcessingError(`"${filename}" contains 0 pages.`);
  }

  const maxPages = options.maxPages ?? MAX_PDF_EXCEL_PAGES;
  if (totalPagesInPdf > maxPages) {
    throw new ProcessingError(
      `"${filename}" has ${totalPagesInPdf} pages, exceeding the ${maxPages}-page safety limit.`
    );
  }

  const targetPages =
    options.pageNumbers && options.pageNumbers.length > 0
      ? [...new Set(options.pageNumbers)]
          .filter((p) => p >= 1 && p <= totalPagesInPdf)
          .sort((a, b) => a - b)
      : Array.from({ length: totalPagesInPdf }, (_, idx) => idx + 1);

  if (targetPages.length === 0) {
    throw new ProcessingError("No valid pages selected for extraction.");
  }

  onProgress?.({
    stage: "extracting",
    currentPage: 0,
    totalPages: targetPages.length,
    percent: 15,
    message: `Extracting text items from ${targetPages.length} page(s)...`,
  });

  const extracted = await backend.extractPageItems(
    pdfBytes,
    targetPages,
    (p) => {
      const idx = targetPages.indexOf(p) + 1;
      onProgress?.({
        stage: "extracting",
        currentPage: idx,
        totalPages: targetPages.length,
        percent: 15 + Math.round((idx / targetPages.length) * 40),
        message: `Scanning page ${p} (${idx} of ${targetPages.length})...`,
      });
    }
  );

  const pageTables: DetectedPdfTable[] = [];
  const plainTextLines: PlainTextFallbackLine[] = [];
  const ocrNeededPages: number[] = [];
  const ocrProcessedPages: number[] = [];
  const warnings: string[] = [];

  for (const pageEntry of extracted.pages) {
    if (pageEntry.items.length > MAX_ITEMS_PER_PAGE) {
      throw new ProcessingError(
        `Page ${pageEntry.pageNumber} exceeds the ${MAX_ITEMS_PER_PAGE} text-item safety limit.`
      );
    }
    const { tables, plainLines } = detectTablesAndTextOnPage(
      pageEntry.items,
      pageEntry.pageNumber
    );
    if (tables.length === 0 && plainLines.length === 0) {
      ocrNeededPages.push(pageEntry.pageNumber);
    } else {
      pageTables.push(...tables);
      plainTextLines.push(...plainLines);
    }
  }

  // Optional local OCR fallback for scanned pages
  if (ocrNeededPages.length > 0 && options.enableOcrFallback) {
    const ocrBackend: OcrBackend =
      backend.ocrBackend ?? createBrowserOcrBackend();
    const ocrLang = validateOcrLanguage(options.ocrLanguage ?? "eng");

    onProgress?.({
      stage: "ocr",
      currentPage: 0,
      totalPages: ocrNeededPages.length,
      percent: 60,
      message: `Running ${ocrLang} OCR on ${ocrNeededPages.length} scanned page(s)...`,
    });

    const worker = await ocrBackend.createWorker(ocrLang);
    const rendered = await ocrBackend.renderPdfPages(
      pdfBytes,
      ocrNeededPages,
      2.0
    );

    try {
      for (let i = 0; i < rendered.pages.length; i += 1) {
        if (options.signal?.aborted) {
          throw new ProcessingError("PDF to Excel conversion was cancelled.");
        }
        const item = rendered.pages[i];
        onProgress?.({
          stage: "ocr",
          currentPage: i + 1,
          totalPages: rendered.pages.length,
          percent: 60 + Math.round(((i + 1) / rendered.pages.length) * 25),
          message: `OCR reading page ${item.pageNumber} (${i + 1} of ${rendered.pages.length})...`,
        });

        try {
          const rec = await worker.recognize(item.canvas);
          if (rec.text.trim().length > 0) {
            ocrProcessedPages.push(item.pageNumber);
            if (rec.confidence > 0 && rec.confidence < 60) {
              warnings.push(
                `Page ${item.pageNumber} OCR confidence is low (${rec.confidence.toFixed(1)}%).`
              );
            }
            for (const line of rec.text.split(/\r?\n/)) {
              const trimmed = line.trim();
              if (trimmed) {
                plainTextLines.push({
                  pageNumber: item.pageNumber,
                  text: trimmed,
                  isOcrDerived: true,
                });
              }
            }
          }
        } finally {
          item.release();
        }
      }
    } finally {
      rendered.pages.forEach((p) => p.release());
      await worker.terminate();
    }
  }

  const remainingOcrPages = ocrNeededPages.filter(
    (p) => !ocrProcessedPages.includes(p)
  );
  if (remainingOcrPages.length > 0) {
    warnings.push(
      `Page(s) ${remainingOcrPages.join(", ")} appear to be scanned or image-only and require OCR.`
    );
  }

  const finalTables =
    options.mergeContinuedTables !== false
      ? mergeContinuedPageTables(pageTables)
      : pageTables;

  if (finalTables.length === 0 && plainTextLines.length === 0) {
    return {
      status: "scanned_needs_ocr",
      filename,
      totalPagesInPdf,
      processedPagesCount: targetPages.length,
      tables: [],
      plainTextLines: [],
      ocrNeededPages: remainingOcrPages,
      ocrProcessedPages,
      warnings,
    };
  }

  return {
    status: "ready",
    filename,
    totalPagesInPdf,
    processedPagesCount: targetPages.length,
    tables: finalTables,
    plainTextLines,
    ocrNeededPages: remainingOcrPages,
    ocrProcessedPages,
    warnings,
  };
}

/**
 * Build an editable .xlsx workbook from extracted PDF tables and plain-text fallback data.
 */
export async function buildWorkbookFromExtraction(
  extraction: PdfToExcelExtractionData,
  options: PdfToExcelOptions = {},
  selectedTableIds?: readonly string[]
): Promise<{
  readonly xlsxResult: ProcessingResult;
  readonly worksheetNames: readonly string[];
}> {
  if (extraction.status === "scanned_needs_ocr") {
    throw new ProcessingError(
      "This PDF appears to be scanned or image-only with no selectable text. Enable local OCR fallback or run OCR PDF first."
    );
  }

  const chosenTables = selectedTableIds
    ? extraction.tables.filter((t) => selectedTableIds.includes(t.id))
    : extraction.tables;

  const sheets: ExcelWorksheetInput[] = [];

  chosenTables.forEach((tbl, idx) => {
    const pageTag =
      tbl.pageStart === tbl.pageEnd
        ? `P${tbl.pageStart}`
        : `P${tbl.pageStart}-${tbl.pageEnd}`;
    sheets.push({
      name: `${pageTag} Table ${idx + 1}`,
      rows: tbl.rows,
      isTableSheet: true,
      freezeHeaderRow: true,
      enableAutoFilter: true,
    });
  });

  if (
    extraction.plainTextLines.length > 0 &&
    (options.includePlainTextSheet !== false || sheets.length === 0)
  ) {
    sheets.push({
      name: sheets.length === 0 ? "Extracted Text" : "Other Text",
      rows: [
        ["Page", "Source", "Extracted Line"],
        ...extraction.plainTextLines.map((l) => [
          String(l.pageNumber),
          l.isOcrDerived ? "OCR" : "Selectable PDF",
          l.text,
        ]),
      ],
      isTableSheet: false,
      freezeHeaderRow: true,
      enableAutoFilter: true,
    });
  }

  if (options.includeSummarySheet) {
    sheets.push({
      name: "Summary",
      rows: [
        ["Metric", "Value"],
        ["Source File", extraction.filename],
        ["Total PDF Pages", String(extraction.totalPagesInPdf)],
        ["Processed Pages", String(extraction.processedPagesCount)],
        ["Detected Tables", String(chosenTables.length)],
        ["OCR Processed Pages", extraction.ocrProcessedPages.join(", ") || "None"],
        ["Pages Needing OCR", extraction.ocrNeededPages.join(", ") || "None"],
      ],
      isTableSheet: false,
      freezeHeaderRow: true,
      enableAutoFilter: false,
    });
  }

  if (sheets.length === 0) {
    throw new ProcessingError(
      "Select at least one table or include extracted text before exporting."
    );
  }

  const xlsxBytes = await buildXlsxZipBytes(sheets, {
    detectNumbersSafely: options.detectNumbersSafely,
  });
  const blob = createBlob(xlsxBytes, XLSX_MIME_TYPE);
  const outFilename = buildOutputFilename(
    extraction.filename,
    "tables",
    "xlsx"
  );

  const usedNames = new Set<string>();
  const worksheetNames = sheets.map((s, idx) =>
    sanitizeWorksheetName(s.name, usedNames, `Sheet${idx + 1}`)
  );

  return {
    xlsxResult: {
      filename: outFilename,
      blob,
    },
    worksheetNames,
  };
}

/**
 * End-to-end conversion from PDF bytes to an Excel (.xlsx) workbook.
 */
export async function convertPdfBytesToExcel(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToExcelOptions = {},
  backend?: PdfToWordBackend,
  onProgress?: (update: PdfToExcelProgressUpdate) => void
): Promise<PdfToExcelExecutionResult> {
  const extraction = await extractPdfToExcelData(
    pdfBytes,
    filename,
    options,
    backend,
    onProgress
  );

  if (extraction.status === "scanned_needs_ocr") {
    return {
      status: "scanned_needs_ocr",
      xlsxResult: null,
      extraction,
      worksheetNames: [],
    };
  }

  onProgress?.({
    stage: "building-xlsx",
    currentPage: extraction.processedPagesCount,
    totalPages: extraction.processedPagesCount,
    percent: 92,
    message: "Generating Excel (.xlsx) workbook...",
  });

  const { xlsxResult, worksheetNames } = await buildWorkbookFromExtraction(
    extraction,
    options
  );

  onProgress?.({
    stage: "done",
    currentPage: extraction.processedPagesCount,
    totalPages: extraction.processedPagesCount,
    percent: 100,
    message: "Excel (.xlsx) export ready.",
  });

  return {
    status: "ready",
    xlsxResult,
    extraction,
    worksheetNames,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPdfFileToExcel(
  file: File,
  options: PdfToExcelOptions = {},
  backend?: PdfToWordBackend,
  onProgress?: (update: PdfToExcelProgressUpdate) => void
): Promise<PdfToExcelExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToExcel(bytes, file.name, options, backend, onProgress);
}


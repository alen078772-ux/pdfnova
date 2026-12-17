import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  decodeHtmlEntities,
  normalizeHexColor,
  resolvePageDimensionsPt,
  type HtmlPdfOrientation,
  type HtmlPdfPageSize,
  type PageDimensionPt,
} from "@/lib/processors/pdf/html-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const MAX_XLSX_COMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_XLSX_DECOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_XLSX_ENTRY_COUNT = 2000;
export const MAX_XLSX_COMPRESSION_RATIO = 120;
export const MAX_WORKSHEET_COUNT = 100;
export const MAX_ROWS_PER_SHEET = 5000;
export const MAX_COLS_PER_SHEET = 150;

const MM_TO_PT = 72 / 25.4;

export const UNSUPPORTED_EXCEL_DISCLOSURE: readonly string[] = [
  "Supports .xlsx (OpenXML) workbooks locally; legacy binary .xls and password-protected or encrypted workbooks cannot be opened.",
  "VBA macros, external workbook links, pivot caches, charts, and live formula recalculation are never executed (safe cached values or literal formula text are displayed).",
  "Browser Canvas2D renders Bengali, Hindi, and English Unicode via locally available system fonts; exact Microsoft Excel print-layout parity is not guaranteed.",
];

export type ExcelScalingMode = "fit-to-width" | "fit-to-page" | "actual-size";

export interface ExcelCellStyle {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly fontSizePt: number;
  readonly fontColor: string;
  readonly fillColor?: string;
  readonly hasBorder: boolean;
  readonly alignH: "left" | "center" | "right";
  readonly hasExplicitAlign?: boolean;
  readonly alignV: "top" | "middle" | "bottom";
  readonly isDateFormat: boolean;
  readonly numFmtId?: number;
  readonly numFmtCode?: string;
}

export interface ExcelCellData {
  readonly row: number; // 0-based
  readonly col: number; // 0-based
  readonly displayText: string;
  readonly style: ExcelCellStyle;
  readonly hadFormula?: boolean;
}

export interface ExcelMergedRange {
  readonly startRow: number;
  readonly endRow: number;
  readonly startCol: number;
  readonly endCol: number;
}

export interface ParsedExcelWorksheet {
  readonly id: string;
  readonly name: string;
  readonly hidden: boolean;
  readonly rowCount: number;
  readonly colCount: number;
  readonly colWidthsPt: readonly number[];
  readonly rowHeightsPt: readonly number[];
  readonly hiddenCols: ReadonlySet<number>;
  readonly hiddenRows: ReadonlySet<number>;
  readonly mergedRanges: readonly ExcelMergedRange[];
  readonly printArea?: ExcelMergedRange;
  readonly repeatTitleRows?: { readonly startRow: number; readonly endRow: number };
  readonly pageOrientation?: "portrait" | "landscape";
  readonly cells: ReadonlyMap<string, ExcelCellData>; // key: `${row}:${col}`
  readonly isEmpty: boolean;
}

export interface ParsedExcelWorkbook {
  readonly filename: string;
  readonly worksheets: readonly ParsedExcelWorksheet[];
  readonly warnings: readonly string[];
}

export interface ExcelToPdfOptions {
  readonly selectedSheetIds?: readonly string[];
  readonly pageSize: HtmlPdfPageSize;
  readonly orientation: HtmlPdfOrientation;
  readonly marginsMm: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly scaling: ExcelScalingMode;
  readonly repeatHeaderRow: boolean;
  readonly respectPrintArea?: boolean;
  readonly includeHiddenRowsCols: boolean;
  readonly includeSheetHeader: boolean;
  readonly includePageNumbers: boolean;
  readonly footerText: string;
  readonly signal?: AbortSignal;
}

export const DEFAULT_EXCEL_TO_PDF_OPTIONS: ExcelToPdfOptions = {
  pageSize: "a4",
  orientation: "landscape",
  marginsMm: { top: 12, right: 12, bottom: 12, left: 12 },
  scaling: "fit-to-width",
  repeatHeaderRow: true,
  respectPrintArea: true,
  includeHiddenRowsCols: false,
  includeSheetHeader: true,
  includePageNumbers: true,
  footerText: "",
};

export interface SpreadsheetRenderPage {
  readonly sheetName: string;
  readonly pageIndexInSheet: number;
  readonly totalPagesInSheet: number;
  readonly colIndices: readonly number[];
  readonly rowIndices: readonly number[];
  readonly scale: number;
  readonly worksheet: ParsedExcelWorksheet;
}

export interface SpreadsheetRenderBackend {
  renderPagesToPngBytes(
    pages: readonly SpreadsheetRenderPage[],
    options: ExcelToPdfOptions,
    dimensions: PageDimensionPt,
    onProgress?: (pct: number) => void
  ): Promise<readonly Uint8Array[]>;
}

export interface ExcelToPdfExecutionResult {
  readonly pdfResult: ProcessingResult;
  readonly pageCount: number;
  readonly renderedSheetsCount: number;
  readonly warnings: readonly string[];
}

const DEFAULT_CELL_STYLE: ExcelCellStyle = {
  bold: false,
  italic: false,
  underline: false,
  fontSizePt: 10,
  fontColor: "#0f172a",
  hasBorder: true,
  alignH: "left",
  alignV: "middle",
  isDateFormat: false,
};

/**
 * Convert Excel column letters (e.g. "A", "AA") to 0-based column index.
 */
export function colLettersToIndex(letters: string): number {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

/**
 * Parse an A1 cell reference like "C12" into 0-based { row, col }.
 */
export function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const col = colLettersToIndex(m[1]);
  const row = Number(m[2]) - 1;
  if (!Number.isInteger(row) || row < 0 || col < 0) return null;
  return { row, col };
}

/**
 * Format an Excel numeric cell according to built-in numFmtId or custom formatCode.
 */
export function formatExcelNumber(
  rawVal: string,
  numFmtId = 0,
  formatCode?: string
): string {
  const num = Number(rawVal);
  if (!Number.isFinite(num)) return rawVal;

  const code = (formatCode ?? "").replace(/\[[^\]]*\]/g, "");
  const isPercent =
    numFmtId === 9 || numFmtId === 10 || code.includes("%");
  if (isPercent) {
    const decimals =
      numFmtId === 10 || /\.0+%/.test(code) ? 2 : /\.0%/.test(code) ? 1 : 0;
    return `${(num * 100).toFixed(decimals)}%`;
  }

  const currencyMatch = /([$€£¥₹৳])/.exec(code);
  const currencyPrefix = currencyMatch
    ? currencyMatch[1]
    : numFmtId >= 5 && numFmtId <= 8
      ? "$"
      : numFmtId === 44
        ? "$"
        : "";

  const useGrouping =
    numFmtId === 3 ||
    numFmtId === 4 ||
    (numFmtId >= 5 && numFmtId <= 8) ||
    numFmtId === 44 ||
    code.includes("#,##0");

  const decimalMatch = /\.([0#]+)/.exec(code);
  const decimals =
    numFmtId === 1 || numFmtId === 3 || numFmtId === 5 || numFmtId === 6
      ? 0
      : numFmtId === 2 ||
          numFmtId === 4 ||
          numFmtId === 7 ||
          numFmtId === 8 ||
          numFmtId === 44
        ? 2
        : decimalMatch
          ? Math.min(4, decimalMatch[1].length)
          : null;

  if (decimals !== null || useGrouping || currencyPrefix) {
    const absFormatted = Math.abs(num).toLocaleString("en-US", {
      useGrouping,
      minimumFractionDigits: decimals ?? 0,
      maximumFractionDigits: decimals ?? 6,
    });
    return `${num < 0 ? "-" : ""}${currencyPrefix}${absFormatted}`;
  }

  return rawVal;
}

/**
 * Format an Excel 1900-epoch serial date number into YYYY-MM-DD safely.
 */
export function formatExcelSerialDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) {
    return null;
  }
  // Excel treats 1900 as a leap year; adjust serial >= 60
  const adjusted = serial >= 60 ? serial - 1 : serial;
  const utcMs = Date.UTC(1899, 11, 31) + Math.floor(adjusted) * 86400000;
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return null;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getAttr(attrs: string, name: string): string | undefined {
  const m = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i"
  ).exec(attrs);
  return m ? (m[1] ?? m[2]) : undefined;
}

async function readZipEntrySafe(
  entry: JSZip.JSZipObject,
  tracker: { totalDecompressed: number }
): Promise<Uint8Array> {
  const internal = entry as unknown as {
    _data?: { compressedSize?: number };
  };
  const compressedSize = internal._data?.compressedSize ?? 0;
  const bytes = await entry.async("uint8array");
  tracker.totalDecompressed += bytes.byteLength;
  if (tracker.totalDecompressed > MAX_XLSX_DECOMPRESSED_BYTES) {
    throw new ProcessingError(
      "Workbook exceeds safe decompressed size limit (potential ZIP bomb)."
    );
  }
  if (
    compressedSize > 0 &&
    bytes.byteLength > 1024 * 1024 &&
    bytes.byteLength / compressedSize > MAX_XLSX_COMPRESSION_RATIO
  ) {
    throw new ProcessingError(
      `Workbook entry "${entry.name}" has an unsafe compression ratio (potential ZIP bomb).`
    );
  }
  return bytes;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si\s*>/gi;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const tMatches = [...siMatch[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t\s*>/gi)];
    const joined = tMatches.map((m) => decodeHtmlEntities(m[1])).join("");
    strings.push(joined);
  }
  return strings;
}

function parseRgbHex(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^#/, "");
  if (cleaned.length === 8) {
    return normalizeHexColor(`#${cleaned.slice(2)}`, fallback);
  }
  if (cleaned.length === 6) {
    return normalizeHexColor(`#${cleaned}`, fallback);
  }
  return fallback;
}

function parseStylesXml(xml: string): ExcelCellStyle[] {
  const fonts: Array<{
    bold: boolean;
    italic: boolean;
    underline: boolean;
    sizePt: number;
    color: string;
  }> = [];

  const fontsBlock = /<fonts\b[^>]*>([\s\S]*?)<\/fonts\s*>/i.exec(xml)?.[1] ?? "";
  for (const fm of fontsBlock.matchAll(/<font\b[^>]*>([\s\S]*?)<\/font\s*>/gi)) {
    const body = fm[1];
    const bold = /<b(?:\s+val\s*=\s*["'](?:1|true)["'])?\s*\/?>/i.test(body);
    const italic = /<i(?:\s+val\s*=\s*["'](?:1|true)["'])?\s*\/?>/i.test(body);
    const underline = /<u(?:\s+val\s*=\s*["'](?!none)[^"']*["'])?\s*\/?>/i.test(body);
    const szMatch = /<sz\b[^>]*val\s*=\s*["']([\d.]+)["']/i.exec(body);
    const colorMatch = /<color\b[^>]*rgb\s*=\s*["']([0-9a-fA-F]{6,8})["']/i.exec(body);
    fonts.push({
      bold,
      italic,
      underline,
      sizePt: szMatch ? Math.max(7, Math.min(24, Number(szMatch[1]))) : 10,
      color: colorMatch ? parseRgbHex(colorMatch[1], "#0f172a") : "#0f172a",
    });
  }

  const fills: Array<string | undefined> = [];
  const fillsBlock = /<fills\b[^>]*>([\s\S]*?)<\/fills\s*>/i.exec(xml)?.[1] ?? "";
  for (const fm of fillsBlock.matchAll(/<fill\b[^>]*>([\s\S]*?)<\/fill\s*>/gi)) {
    const body = fm[1];
    if (/patternType\s*=\s*["']solid["']/i.test(body)) {
      const fgMatch = /<fgColor\b[^>]*rgb\s*=\s*["']([0-9a-fA-F]{6,8})["']/i.exec(body);
      fills.push(fgMatch ? parseRgbHex(fgMatch[1], "#ffffff") : undefined);
    } else {
      fills.push(undefined);
    }
  }

  const customDateNumFmts = new Set<number>([14, 15, 16, 17, 18, 19, 20, 21, 22]);
  const customFormatCodes = new Map<number, string>();
  const numFmtsBlock = /<numFmts\b[^>]*>([\s\S]*?)<\/numFmts\s*>/i.exec(xml)?.[1] ?? "";
  for (const nfm of numFmtsBlock.matchAll(/<numFmt\b([^>]*)\/?>/gi)) {
    const id = Number(getAttr(nfm[1], "numFmtId"));
    const rawCode = getAttr(nfm[1], "formatCode") ?? "";
    const code = rawCode.toLowerCase();
    if (Number.isInteger(id)) {
      customFormatCodes.set(id, decodeHtmlEntities(rawCode));
      if (/[ymd]/.test(code) && !/\[h\]/.test(code)) {
        customDateNumFmts.add(id);
      }
    }
  }

  const cellXfsBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs\s*>/i.exec(xml)?.[1] ?? "";
  const styles: ExcelCellStyle[] = [];
  for (const xm of cellXfsBlock.matchAll(/<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf\s*>)/gi)) {
    const attrs = xm[1] ?? "";
    const inner = xm[2] ?? "";
    const fontId = Number(getAttr(attrs, "fontId") ?? 0);
    const fillId = Number(getAttr(attrs, "fillId") ?? 0);
    const numFmtId = Number(getAttr(attrs, "numFmtId") ?? 0);
    const alignMatch = /<alignment\b([^>]*)\/?>/i.exec(inner);
    const hRaw = alignMatch ? getAttr(alignMatch[1], "horizontal")?.toLowerCase() : undefined;
    const vRaw = alignMatch ? getAttr(alignMatch[1], "vertical")?.toLowerCase() : undefined;

    const font = fonts[fontId] ?? {
      bold: false,
      italic: false,
      underline: false,
      sizePt: 10,
      color: "#0f172a",
    };

    styles.push({
      bold: font.bold,
      italic: font.italic,
      underline: font.underline,
      fontSizePt: font.sizePt,
      fontColor: font.color,
      fillColor: fills[fillId],
      hasBorder: true,
      alignH:
        hRaw === "center" || hRaw === "right" ? hRaw : "left",
      hasExplicitAlign: hRaw === "left" || hRaw === "center" || hRaw === "right",
      alignV:
        vRaw === "top" || vRaw === "bottom" ? vRaw : "middle",
      isDateFormat: customDateNumFmts.has(numFmtId),
      numFmtId,
      numFmtCode: customFormatCodes.get(numFmtId),
    });
  }

  return styles.length > 0 ? styles : [DEFAULT_CELL_STYLE];
}

/**
 * Validate and parse an .xlsx workbook (rejecting legacy .xls, encrypted, malformed, or ZIP-bomb files).
 */
export async function validateAndParseExcelBytes(
  bytes: Uint8Array,
  filename: string
): Promise<ParsedExcelWorkbook> {
  if (bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  if (bytes.byteLength > MAX_XLSX_COMPRESSED_BYTES) {
    throw new ProcessingError(
      `"${filename}" exceeds the 50 MB maximum workbook size.`
    );
  }

  // Check OLE2 / BIFF8 magic bytes (D0 CF 11 E0 A1 B1 1A E1): used by legacy .xls AND encrypted .xlsx
  const isOle2 =
    bytes.byteLength >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  if (isOle2) {
    if (filename.toLowerCase().endsWith(".xls")) {
      throw new ProcessingError(
        `"${filename}" uses legacy binary .xls format, which is not supported in the browser. Please save the workbook as .xlsx in Excel or LibreOffice and upload the .xlsx file.`
      );
    }
    throw new ProcessingError(
      `"${filename}" appears to be password-protected or encrypted and cannot be opened in the browser.`
    );
  }

  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new ProcessingError(
      `"${filename}" is not a valid .xlsx (ZIP/OpenXML) workbook.`
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ProcessingError(
      `"${filename}" is corrupted or unreadable as an .xlsx archive.`
    );
  }

  const allEntries = Object.values(zip.files);
  if (allEntries.length > MAX_XLSX_ENTRY_COUNT) {
    throw new ProcessingError(
      `"${filename}" contains too many archive entries (${allEntries.length}).`
    );
  }

  const workbookEntry = zip.file("xl/workbook.xml");
  const contentTypesEntry = zip.file("[Content_Types].xml");
  if (!workbookEntry || !contentTypesEntry) {
    throw new ProcessingError(
      `"${filename}" is missing required .xlsx entries (xl/workbook.xml or [Content_Types].xml).`
    );
  }

  const warnings: string[] = [];
  const tracker = { totalDecompressed: 0 };

  if (zip.file(/vbaProject\.bin/i).length > 0) {
    warnings.push(
      "Embedded VBA macros (vbaProject.bin) were detected and ignored for security."
    );
  }

  const wbRelsEntry = zip.file("xl/_rels/workbook.xml.rels");
  const relTargetMap = new Map<string, string>();
  if (wbRelsEntry) {
    const relBytes = await readZipEntrySafe(wbRelsEntry, tracker);
    const relXml = new TextDecoder("utf-8").decode(relBytes);
    for (const rm of relXml.matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
      const id = getAttr(rm[1], "Id");
      const target = getAttr(rm[1], "Target");
      const mode = getAttr(rm[1], "TargetMode");
      if (mode?.toLowerCase() === "external") {
        warnings.push(
          `Blocked external workbook relationship "${target ?? ""}" for security.`
        );
        continue;
      }
      if (id && target) {
        const cleanTarget = target.replace(/^\/+/, "");
        relTargetMap.set(
          id,
          cleanTarget.startsWith("xl/") ? cleanTarget : `xl/${cleanTarget}`
        );
      }
    }
  }

  const sharedStringsEntry = zip.file("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsEntry
    ? parseSharedStrings(
        new TextDecoder("utf-8").decode(
          await readZipEntrySafe(sharedStringsEntry, tracker)
        )
      )
    : [];

  const stylesEntry = zip.file("xl/styles.xml");
  const cellStyles = stylesEntry
    ? parseStylesXml(
        new TextDecoder("utf-8").decode(
          await readZipEntrySafe(stylesEntry, tracker)
        )
      )
    : [DEFAULT_CELL_STYLE];

  const wbXml = new TextDecoder("utf-8").decode(
    await readZipEntrySafe(workbookEntry, tracker)
  );
  const sheetEntries = [...wbXml.matchAll(/<sheet\b([^>]*)\/?>/gi)];
  if (sheetEntries.length === 0) {
    throw new ProcessingError(`"${filename}" contains 0 worksheets.`);
  }
  if (sheetEntries.length > MAX_WORKSHEET_COUNT) {
    throw new ProcessingError(
      `"${filename}" contains ${sheetEntries.length} worksheets, exceeding the ${MAX_WORKSHEET_COUNT}-sheet safety limit.`
    );
  }

  // Parse definedNames for _xlnm.Print_Area and _xlnm.Print_Titles per localSheetId
  const printAreasBySheetIdx = new Map<number, ExcelMergedRange>();
  const printTitleRowsBySheetIdx = new Map<
    number,
    { readonly startRow: number; readonly endRow: number }
  >();
  for (const dm of wbXml.matchAll(
    /<definedName\b([^>]*)>([\s\S]*?)<\/definedName\s*>/gi
  )) {
    const dAttrs = dm[1];
    const dName = getAttr(dAttrs, "name") ?? "";
    const localIdx = Number(getAttr(dAttrs, "localSheetId"));
    const body = decodeHtmlEntities(dm[2]).trim();
    if (!Number.isInteger(localIdx) || localIdx < 0) continue;

    if (dName === "_xlnm.Print_Area") {
      const rangePart = body.split(",").pop() ?? body;
      const cellRange = rangePart.includes("!")
        ? rangePart.split("!").pop() ?? ""
        : rangePart;
      const [sRef, eRef] = cellRange.replace(/\$/g, "").split(":");
      const start = sRef ? parseCellRef(sRef) : null;
      const end = eRef ? parseCellRef(eRef) : start;
      if (start && end) {
        printAreasBySheetIdx.set(localIdx, {
          startRow: Math.min(start.row, end.row),
          endRow: Math.max(start.row, end.row),
          startCol: Math.min(start.col, end.col),
          endCol: Math.max(start.col, end.col),
        });
      }
    } else if (dName === "_xlnm.Print_Titles") {
      const rowMatch = /\$(\d+):\$(\d+)/.exec(body);
      if (rowMatch) {
        const r1 = Math.max(0, Number(rowMatch[1]) - 1);
        const r2 = Math.max(0, Number(rowMatch[2]) - 1);
        printTitleRowsBySheetIdx.set(localIdx, {
          startRow: Math.min(r1, r2),
          endRow: Math.max(r1, r2),
        });
      }
    }
  }

  const worksheets: ParsedExcelWorksheet[] = [];

  for (let sIdx = 0; sIdx < sheetEntries.length; sIdx += 1) {
    const attrs = sheetEntries[sIdx][1];
    const name = decodeHtmlEntities(
      getAttr(attrs, "name") ?? `Sheet${sIdx + 1}`
    );
    const sheetId = getAttr(attrs, "sheetId") ?? String(sIdx + 1);
    const rId = getAttr(attrs, "r:id");
    const state = (getAttr(attrs, "state") ?? "visible").toLowerCase();
    const hidden = state === "hidden" || state === "veryhidden";

    const targetPath =
      (rId ? relTargetMap.get(rId) : undefined) ??
      `xl/worksheets/sheet${sIdx + 1}.xml`;
    const sheetZipEntry = zip.file(targetPath);
    if (!sheetZipEntry) {
      warnings.push(`Worksheet "${name}" target "${targetPath}" was missing.`);
      continue;
    }

    const sheetXml = new TextDecoder("utf-8").decode(
      await readZipEntrySafe(sheetZipEntry, tracker)
    );

    const hiddenCols = new Set<number>();
    const colWidthOverrides = new Map<number, number>();
    for (const cm of sheetXml.matchAll(/<col\b([^>]*)\/?>/gi)) {
      const cAttrs = cm[1];
      const minC = Math.max(0, Number(getAttr(cAttrs, "min") ?? 1) - 1);
      const maxC = Math.min(
        MAX_COLS_PER_SHEET - 1,
        Number(getAttr(cAttrs, "max") ?? minC + 1) - 1
      );
      const widthChars = Number(getAttr(cAttrs, "width") ?? 10);
      const isColHidden =
        getAttr(cAttrs, "hidden") === "1" ||
        getAttr(cAttrs, "hidden")?.toLowerCase() === "true";

      for (let c = minC; c <= maxC; c += 1) {
        if (isColHidden) hiddenCols.add(c);
        if (Number.isFinite(widthChars) && widthChars > 0) {
          colWidthOverrides.set(
            c,
            Math.max(36, Math.min(260, widthChars * 6.2))
          );
        }
      }
    }

    const mergedRanges: ExcelMergedRange[] = [];
    for (const mm of sheetXml.matchAll(/<mergeCell\b([^>]*)\/?>/gi)) {
      const ref = getAttr(mm[1], "ref");
      if (!ref || !ref.includes(":")) continue;
      const [startRef, endRef] = ref.split(":");
      const start = parseCellRef(startRef);
      const end = parseCellRef(endRef);
      if (start && end) {
        mergedRanges.push({
          startRow: Math.min(start.row, end.row),
          endRow: Math.max(start.row, end.row),
          startCol: Math.min(start.col, end.col),
          endCol: Math.max(start.col, end.col),
        });
      }
    }

    const hiddenRows = new Set<number>();
    const rowHeightOverrides = new Map<number, number>();
    const cells = new Map<string, ExcelCellData>();
    let maxRow = 0;
    let maxCol = 0;
    let rowCounter = 0;

    const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row\s*>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRegex.exec(sheetXml)) !== null) {
      rowCounter += 1;
      if (rowCounter > MAX_ROWS_PER_SHEET) {
        throw new ProcessingError(
          `Worksheet "${name}" exceeds the ${MAX_ROWS_PER_SHEET}-row safety limit.`
        );
      }
      const rAttrs = rm[1];
      const rIndexAttr = Number(getAttr(rAttrs, "r"));
      const rowIdx =
        Number.isInteger(rIndexAttr) && rIndexAttr >= 1
          ? rIndexAttr - 1
          : rowCounter - 1;
      const isRowHidden =
        getAttr(rAttrs, "hidden") === "1" ||
        getAttr(rAttrs, "hidden")?.toLowerCase() === "true";
      if (isRowHidden) hiddenRows.add(rowIdx);

      const ht = Number(getAttr(rAttrs, "ht"));
      if (Number.isFinite(ht) && ht > 0) {
        rowHeightOverrides.set(rowIdx, Math.max(16, Math.min(120, ht)));
      }

      const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c\s*>)/gi;
      let cm: RegExpExecArray | null;
      let fallbackCol = 0;
      while ((cm = cellRegex.exec(rm[2])) !== null) {
        const cAttrs = cm[1];
        const cBody = cm[2] ?? "";
        const refAttr = getAttr(cAttrs, "r");
        const parsedRef = refAttr ? parseCellRef(refAttr) : null;
        const colIdx = parsedRef ? parsedRef.col : fallbackCol;
        const actualRowIdx = parsedRef ? parsedRef.row : rowIdx;
        fallbackCol = colIdx + 1;

        if (colIdx >= MAX_COLS_PER_SHEET) {
          throw new ProcessingError(
            `Worksheet "${name}" exceeds the ${MAX_COLS_PER_SHEET}-column safety limit.`
          );
        }

        const styleIdx = Number(getAttr(cAttrs, "s") ?? 0);
        const style = cellStyles[styleIdx] ?? DEFAULT_CELL_STYLE;
        const cellType = (getAttr(cAttrs, "t") ?? "n").toLowerCase();

        const formulaMatch = /<f\b[^>]*>([\s\S]*?)<\/f\s*>/i.exec(cBody);
        const valueMatch = /<v\b[^>]*>([\s\S]*?)<\/v\s*>/i.exec(cBody);
        const inlineStrMatch =
          /<is\b[^>]*>[\s\S]*?<t\b[^>]*>([\s\S]*?)<\/t\s*>[\s\S]*?<\/is\s*>/i.exec(
            cBody
          );

        let displayText = "";
        const hadFormula = Boolean(formulaMatch);
        let isNumericValue = false;

        if (cellType === "s" && valueMatch) {
          const ssi = Number(valueMatch[1]);
          displayText = (sharedStrings[ssi] ?? "").normalize("NFC");
        } else if (cellType === "inlinestr" && inlineStrMatch) {
          displayText = decodeHtmlEntities(inlineStrMatch[1]).normalize("NFC");
        } else if (cellType === "b" && valueMatch) {
          displayText = valueMatch[1].trim() === "1" ? "TRUE" : "FALSE";
        } else if (cellType === "str" && valueMatch) {
          displayText = decodeHtmlEntities(valueMatch[1]).normalize("NFC");
        } else if (valueMatch) {
          const rawVal = valueMatch[1].trim();
          if (style.isDateFormat && /^\d+(\.\d+)?$/.test(rawVal)) {
            displayText =
              formatExcelSerialDate(Number(rawVal)) ?? rawVal;
          } else if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(rawVal)) {
            isNumericValue = true;
            displayText = formatExcelNumber(
              rawVal,
              style.numFmtId,
              style.numFmtCode
            );
          } else {
            displayText = decodeHtmlEntities(rawVal).normalize("NFC");
          }
        } else if (formulaMatch) {
          // Never execute formulas; show literal formula text if no cached <v> exists
          displayText = `=${decodeHtmlEntities(formulaMatch[1])}`;
        }

        const resolvedStyle: ExcelCellStyle =
          isNumericValue && !style.hasExplicitAlign
            ? { ...style, alignH: "right" }
            : style;

        if (displayText.length > 0 || resolvedStyle.fillColor) {
          maxRow = Math.max(maxRow, actualRowIdx + 1);
          maxCol = Math.max(maxCol, colIdx + 1);
          cells.set(`${actualRowIdx}:${colIdx}`, {
            row: actualRowIdx,
            col: colIdx,
            displayText,
            style: resolvedStyle,
            hadFormula,
          });
        }
      }
    }

    const colCount = Math.max(maxCol, 1);
    const rowCount = Math.max(maxRow, 1);

    const colWidthsPt = Array.from({ length: colCount }, (_, c) => {
      if (colWidthOverrides.has(c)) return colWidthOverrides.get(c)!;
      let maxChars = 6;
      for (let r = 0; r < Math.min(rowCount, 100); r += 1) {
        const cell = cells.get(`${r}:${c}`);
        if (cell) {
          maxChars = Math.max(maxChars, Math.min(36, cell.displayText.length));
        }
      }
      return Math.max(46, Math.min(200, maxChars * 6.5 + 12));
    });

    const rowHeightsPt = Array.from({ length: rowCount }, (_, r) => {
      return rowHeightOverrides.get(r) ?? 20;
    });

    const pageSetupMatch = /<pageSetup\b([^>]*)\/?>/i.exec(sheetXml);
    const orientRaw = pageSetupMatch
      ? getAttr(pageSetupMatch[1], "orientation")?.toLowerCase()
      : undefined;
    const pageOrientation: "portrait" | "landscape" | undefined =
      orientRaw === "portrait" || orientRaw === "landscape"
        ? orientRaw
        : undefined;

    worksheets.push({
      id: `${sheetId}-${sIdx}`,
      name,
      hidden,
      rowCount,
      colCount,
      colWidthsPt,
      rowHeightsPt,
      hiddenCols,
      hiddenRows,
      mergedRanges,
      printArea: printAreasBySheetIdx.get(sIdx),
      repeatTitleRows: printTitleRowsBySheetIdx.get(sIdx),
      pageOrientation,
      cells,
      isEmpty: cells.size === 0,
    });
  }

  return { filename, worksheets, warnings };
}

/**
 * Paginate selected worksheets into printable SpreadsheetRenderPage objects.
 */
export function paginateWorkbookSheets(
  workbook: ParsedExcelWorkbook,
  options: ExcelToPdfOptions,
  dimensions: PageDimensionPt
): {
  readonly pages: SpreadsheetRenderPage[];
  readonly warnings: string[];
  readonly renderedSheetsCount: number;
} {
  const warnings: string[] = [...workbook.warnings];
  const selectedIds = options.selectedSheetIds
    ? new Set(options.selectedSheetIds)
    : null;

  const targetSheets = workbook.worksheets.filter((ws) => {
    if (selectedIds) return selectedIds.has(ws.id);
    return !ws.hidden;
  });

  if (targetSheets.length === 0) {
    throw new ProcessingError("Select at least one worksheet to convert.");
  }

  const marginLeftPt = options.marginsMm.left * MM_TO_PT;
  const marginRightPt = options.marginsMm.right * MM_TO_PT;
  const marginTopPt = options.marginsMm.top * MM_TO_PT;
  const marginBottomPt = options.marginsMm.bottom * MM_TO_PT;

  const headerReservePt = options.includeSheetHeader ? 20 : 0;
  const footerReservePt =
    options.includePageNumbers || options.footerText.trim() ? 20 : 0;

  const availW = dimensions.widthPt - marginLeftPt - marginRightPt;
  const availH =
    dimensions.heightPt -
    marginTopPt -
    marginBottomPt -
    headerReservePt -
    footerReservePt;

  if (availW < 72 || availH < 72) {
    throw new ProcessingError(
      "Margins leave too little printable space on the selected page size."
    );
  }

  const allPages: SpreadsheetRenderPage[] = [];

  for (const sheet of targetSheets) {
    if (sheet.isEmpty) {
      warnings.push(`Worksheet "${sheet.name}" is empty (rendered 1 blank page notice).`);
      allPages.push({
        sheetName: sheet.name,
        pageIndexInSheet: 1,
        totalPagesInSheet: 1,
        colIndices: [],
        rowIndices: [],
        scale: 1,
        worksheet: sheet,
      });
      continue;
    }

    const usePrintArea =
      options.respectPrintArea !== false && sheet.printArea !== undefined;
    const minCol = usePrintArea ? sheet.printArea!.startCol : 0;
    const maxColLimit = usePrintArea
      ? Math.min(sheet.colCount - 1, sheet.printArea!.endCol)
      : sheet.colCount - 1;
    const minRow = usePrintArea ? sheet.printArea!.startRow : 0;
    const maxRowLimit = usePrintArea
      ? Math.min(sheet.rowCount - 1, sheet.printArea!.endRow)
      : sheet.rowCount - 1;

    const visibleCols = Array.from(
      { length: Math.max(0, maxColLimit - minCol + 1) },
      (_, idx) => minCol + idx
    ).filter((c) => options.includeHiddenRowsCols || !sheet.hiddenCols.has(c));

    const visibleRows = Array.from(
      { length: Math.max(0, maxRowLimit - minRow + 1) },
      (_, idx) => minRow + idx
    ).filter((r) => options.includeHiddenRowsCols || !sheet.hiddenRows.has(r));

    const totalTableW = visibleCols.reduce(
      (acc, c) => acc + sheet.colWidthsPt[c],
      0
    );
    const totalTableH = visibleRows.reduce(
      (acc, r) => acc + sheet.rowHeightsPt[r],
      0
    );

    let scale = 1;
    if (options.scaling === "fit-to-width") {
      scale = totalTableW > availW ? availW / totalTableW : 1;
      if (scale < 0.55) {
        warnings.push(
          `Worksheet "${sheet.name}" is very wide (scaled to ${Math.round(scale * 100)}%). Consider Landscape orientation or Actual Size column-tiling for better legibility.`
        );
      }
    } else if (options.scaling === "fit-to-page") {
      const sx = totalTableW > availW ? availW / totalTableW : 1;
      const sy = totalTableH > availH ? availH / totalTableH : 1;
      scale = Math.min(sx, sy);
      if (scale < 0.5) {
        warnings.push(
          `Worksheet "${sheet.name}" was scaled to ${Math.round(scale * 100)}% to fit on 1 page.`
        );
      }
    }

    // Column groups (1 group for fit-to-width/fit-to-page; tiled groups for actual-size)
    const colGroups: number[][] = [];
    if (options.scaling === "actual-size") {
      let curGroup: number[] = [];
      let curW = 0;
      for (const c of visibleCols) {
        const cw = sheet.colWidthsPt[c] * scale;
        if (curGroup.length > 0 && curW + cw > availW) {
          colGroups.push(curGroup);
          curGroup = [c];
          curW = cw;
        } else {
          curGroup.push(c);
          curW += cw;
        }
      }
      if (curGroup.length > 0) colGroups.push(curGroup);
    } else {
      colGroups.push(visibleCols);
    }

    // Row groups (1 group for fit-to-page; paginated vertically otherwise)
    const rowGroups: number[][] = [];
    if (options.scaling === "fit-to-page") {
      rowGroups.push(visibleRows);
    } else {
      const headerRowIndices: number[] = [];
      if (options.repeatHeaderRow && visibleRows.length > 1) {
        if (sheet.repeatTitleRows) {
          for (const vr of visibleRows) {
            if (
              vr >= sheet.repeatTitleRows.startRow &&
              vr <= sheet.repeatTitleRows.endRow
            ) {
              headerRowIndices.push(vr);
            }
          }
        }
        if (headerRowIndices.length === 0) {
          headerRowIndices.push(visibleRows[0]);
        }
      }
      const headerRowSet = new Set(headerRowIndices);
      const headerH = headerRowIndices.reduce(
        (acc, r) => acc + sheet.rowHeightsPt[r] * scale,
        0
      );

      let curRows: number[] = [];
      let curH = 0;
      for (let i = 0; i < visibleRows.length; i += 1) {
        const r = visibleRows[i];
        const rh = sheet.rowHeightsPt[r] * scale;
        if (curRows.length > 0 && curH + rh > availH) {
          rowGroups.push(curRows);
          if (headerRowIndices.length > 0 && !headerRowSet.has(r)) {
            curRows = [...headerRowIndices, r];
            curH = headerH + rh;
          } else {
            curRows = [r];
            curH = rh;
          }
        } else {
          curRows.push(r);
          curH += rh;
        }
      }
      if (curRows.length > 0) rowGroups.push(curRows);
    }

    const totalPagesInSheet = rowGroups.length * colGroups.length;
    let sheetPageCounter = 0;
    for (const rGroup of rowGroups) {
      for (const cGroup of colGroups) {
        sheetPageCounter += 1;
        allPages.push({
          sheetName: sheet.name,
          pageIndexInSheet: sheetPageCounter,
          totalPagesInSheet,
          colIndices: cGroup,
          rowIndices: rGroup,
          scale,
          worksheet: sheet,
        });
      }
    }
  }

  return {
    pages: allPages,
    warnings,
    renderedSheetsCount: targetSheets.length,
  };
}

/**
 * Deterministic Node/Vitest backend producing minimal valid PNGs per page.
 */
export function createDeterministicSpreadsheetBackend(): SpreadsheetRenderBackend {
  const oneByOnePng = Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
    0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
    156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
    174, 66, 96, 130,
  ]);
  return {
    async renderPagesToPngBytes(pages, _options, _dimensions, onProgress) {
      const out: Uint8Array[] = [];
      for (let i = 0; i < pages.length; i += 1) {
        out.push(oneByOnePng);
        onProgress?.(Math.round(((i + 1) / pages.length) * 60) + 25);
      }
      return out;
    },
  };
}

/**
 * Browser Canvas2D backend rendering spreadsheet grids, fills, borders, merged cells, and Unicode text.
 */
export function createBrowserCanvasSpreadsheetBackend(): SpreadsheetRenderBackend {
  return {
    async renderPagesToPngBytes(pages, options, dimensions, onProgress) {
      const dpiScale = 2;
      const results: Uint8Array[] = [];
      const totalPages = pages.length;
      const marginLeftPt = options.marginsMm.left * MM_TO_PT;
      const marginRightPt = options.marginsMm.right * MM_TO_PT;
      const marginTopPt = options.marginsMm.top * MM_TO_PT;
      const marginBottomPt = options.marginsMm.bottom * MM_TO_PT;
      const headerReservePt = options.includeSheetHeader ? 20 : 0;

      for (let pIdx = 0; pIdx < totalPages; pIdx += 1) {
        if (options.signal?.aborted) {
          throw new ProcessingError("Excel to PDF conversion was cancelled.");
        }
        const page = pages[pIdx];
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(dimensions.widthPt * dpiScale);
        canvas.height = Math.round(dimensions.heightPt * dpiScale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new ProcessingError("Failed to allocate 2D canvas for Excel page.");
        }

        ctx.scale(dpiScale, dpiScale);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, dimensions.widthPt, dimensions.heightPt);

        if (options.includeSheetHeader) {
          ctx.font =
            '600 10px "Noto Sans Bengali", "Nirmala UI", "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = "#334155";
          ctx.textBaseline = "top";
          ctx.fillText(
            `${page.sheetName}${page.totalPagesInSheet > 1 ? ` (${page.pageIndexInSheet}/${page.totalPagesInSheet})` : ""}`,
            marginLeftPt,
            marginTopPt
          );
        }

        const startX = marginLeftPt;
        let curY = marginTopPt + headerReservePt;

        if (page.worksheet.isEmpty) {
          ctx.font =
            'italic 10px "Noto Sans Bengali", "Nirmala UI", "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = "#64748b";
          ctx.fillText("(Empty worksheet)", startX, curY + 8);
        } else {
          const colPositions = new Map<number, { x: number; w: number }>();
          let runX = startX;
          for (const c of page.colIndices) {
            const w = page.worksheet.colWidthsPt[c] * page.scale;
            colPositions.set(c, { x: runX, w });
            runX += w;
          }

          const coveredByMerge = new Set<string>();

          for (const r of page.rowIndices) {
            const rh = page.worksheet.rowHeightsPt[r] * page.scale;
            for (const c of page.colIndices) {
              if (coveredByMerge.has(`${r}:${c}`)) continue;
              const pos = colPositions.get(c);
              if (!pos) continue;

              // Check if this cell starts a horizontal/vertical merge visible on this page
              const merge = page.worksheet.mergedRanges.find(
                (m) => m.startRow === r && m.startCol === c
              );
              let cellW = pos.w;
              let cellH = rh;
              if (merge) {
                cellW = 0;
                for (let mc = merge.startCol; mc <= merge.endCol; mc += 1) {
                  const mp = colPositions.get(mc);
                  if (mp) cellW += mp.w;
                }
                cellH = 0;
                for (let mr = merge.startRow; mr <= merge.endRow; mr += 1) {
                  if (page.rowIndices.includes(mr)) {
                    cellH += page.worksheet.rowHeightsPt[mr] * page.scale;
                  }
                }
                for (let mr = merge.startRow; mr <= merge.endRow; mr += 1) {
                  for (let mc = merge.startCol; mc <= merge.endCol; mc += 1) {
                    if (mr !== r || mc !== c) {
                      coveredByMerge.add(`${mr}:${mc}`);
                    }
                  }
                }
                cellW = Math.max(cellW, pos.w);
                cellH = Math.max(cellH, rh);
              }

              const cell = page.worksheet.cells.get(`${r}:${c}`);
              const style = cell?.style ?? DEFAULT_CELL_STYLE;

              if (style.fillColor) {
                ctx.fillStyle = style.fillColor;
                ctx.fillRect(pos.x, curY, cellW, cellH);
              }

              if (style.hasBorder) {
                ctx.strokeStyle = "#cbd5e1";
                ctx.lineWidth = 0.6;
                ctx.strokeRect(pos.x, curY, cellW, cellH);
              }

              if (cell && cell.displayText) {
                const fontSize = Math.max(5.5, style.fontSizePt * page.scale);
                const weight = style.bold ? "700" : "400";
                const fStyle = style.italic ? "italic" : "normal";
                ctx.font = `${fStyle} ${weight} ${fontSize}px "Noto Sans Bengali", "Nirmala UI", "Segoe UI", system-ui, sans-serif`;
                ctx.fillStyle = style.fontColor;

                ctx.save();
                ctx.beginPath();
                ctx.rect(pos.x + 2, curY + 1, Math.max(1, cellW - 4), Math.max(1, cellH - 2));
                ctx.clip();

                let textX = pos.x + 4 * page.scale;
                if (style.alignH === "center") {
                  textX = pos.x + cellW / 2;
                  ctx.textAlign = "center";
                } else if (style.alignH === "right") {
                  textX = pos.x + cellW - 4 * page.scale;
                  ctx.textAlign = "right";
                } else {
                  ctx.textAlign = "left";
                }

                let textY = curY + cellH / 2;
                ctx.textBaseline = "middle";
                if (style.alignV === "top") {
                  textY = curY + 3 * page.scale;
                  ctx.textBaseline = "top";
                } else if (style.alignV === "bottom") {
                  textY = curY + cellH - 3 * page.scale;
                  ctx.textBaseline = "bottom";
                }

                ctx.fillText(cell.displayText, textX, textY);
                ctx.restore();
              }
            }
            curY += rh;
          }
        }

        // Footer & Page Numbers
        const footerY = dimensions.heightPt - Math.max(10, marginBottomPt) - 10;
        ctx.font =
          '400 8.5px "Noto Sans Bengali", "Nirmala UI", "Segoe UI", system-ui, sans-serif';
        ctx.fillStyle = "#64748b";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        if (options.footerText.trim()) {
          ctx.fillText(options.footerText.trim(), marginLeftPt, footerY);
        }
        if (options.includePageNumbers) {
          const label = `Page ${pIdx + 1} of ${totalPages}`;
          ctx.textAlign = "right";
          ctx.fillText(label, dimensions.widthPt - marginRightPt, footerY);
        }

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png")
        );
        if (!blob) {
          throw new ProcessingError("Failed to encode rendered Excel PDF page.");
        }
        results.push(new Uint8Array(await blob.arrayBuffer()));
        canvas.width = 0;
        canvas.height = 0;

        onProgress?.(Math.round(((pIdx + 1) / totalPages) * 60) + 25);
      }

      return results;
    },
  };
}

/**
 * Convert Excel (.xlsx) bytes into a multi-page PDF entirely in browser memory.
 */
export async function convertExcelBytesToPdf(
  bytes: Uint8Array,
  filename: string,
  options: ExcelToPdfOptions = DEFAULT_EXCEL_TO_PDF_OPTIONS,
  backend: SpreadsheetRenderBackend = typeof document !== "undefined"
    ? createBrowserCanvasSpreadsheetBackend()
    : createDeterministicSpreadsheetBackend(),
  onProgress?: (pct: number) => void
): Promise<ExcelToPdfExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("Excel to PDF conversion was cancelled.");
  }
  onProgress?.(5);
  const dimensions = resolvePageDimensionsPt(
    options.pageSize,
    options.orientation
  );
  const workbook = await validateAndParseExcelBytes(bytes, filename);
  onProgress?.(20);

  const { pages, warnings, renderedSheetsCount } = paginateWorkbookSheets(
    workbook,
    options,
    dimensions
  );

  const pngPages = await backend.renderPagesToPngBytes(
    pages,
    options,
    dimensions,
    onProgress
  );

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeBaseName(filename));
  pdfDoc.setCreator("KagojKit Excel to PDF");
  pdfDoc.setProducer("KagojKit Browser Engine");
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pngPages.length; i += 1) {
    const page = pdfDoc.addPage([dimensions.widthPt, dimensions.heightPt]);
    const embeddedPng = await pdfDoc.embedPng(pngPages[i]);
    page.drawImage(embeddedPng, {
      x: 0,
      y: 0,
      width: dimensions.widthPt,
      height: dimensions.heightPt,
    });
    if (i === 0) {
      page.drawText("", {
        x: 0,
        y: 0,
        size: 1,
        font: helvetica,
        color: rgb(1, 1, 1),
      });
    }
  }

  const outBytes = await pdfDoc.save();
  const blob = createBlob(outBytes, "application/pdf");
  const outFilename = buildOutputFilename(filename, "converted", "pdf");

  onProgress?.(100);

  return {
    pdfResult: {
      filename: outFilename,
      blob,
    },
    pageCount: pages.length,
    renderedSheetsCount,
    warnings,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertExcelFileToPdf(
  file: File,
  options: ExcelToPdfOptions = DEFAULT_EXCEL_TO_PDF_OPTIONS,
  backend?: SpreadsheetRenderBackend,
  onProgress?: (pct: number) => void
): Promise<ExcelToPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertExcelBytesToPdf(bytes, file.name, options, backend, onProgress);
}


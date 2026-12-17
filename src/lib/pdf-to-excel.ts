import {
  PDF_TO_EXCEL_LIMITATIONS,
  XLSX_MIME_TYPE,
  buildCsvFromRows,
  buildXlsxZipBytes,
  extractPdfToExcelData,
  parseSafeNumericValue,
  sanitizeWorksheetName,
  type PdfToExcelExtractionData,
  type PdfToExcelOptions,
  type PdfToExcelProgressUpdate,
} from "@/lib/processors/pdf/pdf-to-excel";
import type { PdfToWordBackend } from "@/lib/processors/pdf/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export {
  PDF_TO_EXCEL_LIMITATIONS,
  XLSX_MIME_TYPE,
  buildCsvFromRows,
  extractPdfToExcelData,
  parseSafeNumericValue,
  type PdfToExcelExtractionData,
  type PdfToExcelOptions,
  type PdfToExcelProgressUpdate,
};

export interface SheetPreviewData {
  readonly id: string;
  readonly name: string;
  readonly rows: readonly (readonly string[])[];
  readonly isTableSheet: boolean;
}

export interface SheetJsExcelResult {
  readonly status: "ready" | "scanned_needs_ocr";
  readonly xlsxResult: ProcessingResult | null;
  readonly extraction: PdfToExcelExtractionData;
  readonly worksheets: readonly SheetPreviewData[];
}

/**
 * Build structured worksheet previews from extracted PDF tables and plain-text fallback data.
 */
export function buildWorksheetPreviews(
  extraction: PdfToExcelExtractionData,
  options: PdfToExcelOptions = {},
  selectedTableIds?: readonly string[]
): SheetPreviewData[] {
  if (extraction.status === "scanned_needs_ocr") {
    return [];
  }

  const chosenTables = selectedTableIds
    ? extraction.tables.filter((t) => selectedTableIds.includes(t.id))
    : extraction.tables;

  const usedNames = new Set<string>();
  const sheets: SheetPreviewData[] = [];

  chosenTables.forEach((tbl, idx) => {
    const pageTag =
      tbl.pageStart === tbl.pageEnd
        ? `P${tbl.pageStart}`
        : `P${tbl.pageStart}-${tbl.pageEnd}`;
    const name = sanitizeWorksheetName(
      `${pageTag} Table ${idx + 1}`,
      usedNames,
      `Table${idx + 1}`
    );
    sheets.push({
      id: tbl.id,
      name,
      rows: tbl.rows,
      isTableSheet: true,
    });
  });

  if (
    extraction.plainTextLines.length > 0 &&
    (options.includePlainTextSheet !== false || sheets.length === 0)
  ) {
    const name = sanitizeWorksheetName(
      sheets.length === 0 ? "Extracted Text" : "Other Text",
      usedNames,
      "Extracted Text"
    );
    sheets.push({
      id: "plain-text-fallback",
      name,
      rows: [
        ["Page", "Source", "Extracted Line"],
        ...extraction.plainTextLines.map((l) => [
          String(l.pageNumber),
          l.isOcrDerived ? "OCR" : "Selectable PDF",
          l.text,
        ]),
      ],
      isTableSheet: false,
    });
  }

  if (options.includeSummarySheet) {
    const name = sanitizeWorksheetName("Summary", usedNames, "Summary");
    sheets.push({
      id: "workbook-summary",
      name,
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
    });
  }

  return sheets;
}

/**
 * Generate a valid .xlsx workbook locally using JSZip + OOXML while preserving leading zeros
 * and preventing formula injection (=, +, -, @ stored as literal string cells).
 */
export async function buildSheetJsWorkbookBytes(
  worksheets: readonly SheetPreviewData[],
  options: { readonly detectNumbersSafely?: boolean } = {}
): Promise<Uint8Array> {
  if (worksheets.length === 0) {
    throw new ProcessingError(
      "Select at least one table or include extracted text before exporting."
    );
  }

  return buildXlsxZipBytes(
    worksheets.map((sheet) => ({
      name: sheet.name,
      rows: sheet.rows.map((r) => [...r]),
      isTableSheet: sheet.isTableSheet,
      freezeHeaderRow: sheet.isTableSheet,
      enableAutoFilter: sheet.isTableSheet,
    })),
    { detectNumbersSafely: options.detectNumbersSafely }
  );
}

/**
 * Build a downloadable SheetJS ProcessingResult from extracted PDF data.
 */
export async function buildSheetJsResultFromExtraction(
  extraction: PdfToExcelExtractionData,
  options: PdfToExcelOptions = {},
  selectedTableIds?: readonly string[]
): Promise<{
  readonly xlsxResult: ProcessingResult;
  readonly worksheets: readonly SheetPreviewData[];
}> {
  if (extraction.status === "scanned_needs_ocr") {
    throw new ProcessingError(
      "This PDF appears to be scanned or image-only with no selectable text. OCR is not guaranteed; enable local OCR fallback or run OCR PDF first."
    );
  }

  const worksheets = buildWorksheetPreviews(
    extraction,
    options,
    selectedTableIds
  );
  const xlsxBytes = await buildSheetJsWorkbookBytes(worksheets, {
    detectNumbersSafely: options.detectNumbersSafely,
  });
  const blob = createBlob(xlsxBytes, XLSX_MIME_TYPE);
  const outFilename = buildOutputFilename(
    extraction.filename,
    "tables",
    "xlsx"
  );

  return {
    xlsxResult: {
      filename: outFilename,
      blob,
    },
    worksheets,
  };
}

/**
 * End-to-end PDF-to-Excel conversion using pdfjs-dist extraction and SheetJS (xlsx) export.
 */
export async function convertPdfBytesToSheetJsExcel(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToExcelOptions = {},
  backend?: PdfToWordBackend,
  onProgress?: (update: PdfToExcelProgressUpdate) => void
): Promise<SheetJsExcelResult> {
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
      worksheets: [],
    };
  }

  onProgress?.({
    stage: "building-xlsx",
    currentPage: extraction.processedPagesCount,
    totalPages: extraction.processedPagesCount,
    percent: 92,
    message: "Generating Excel (.xlsx) workbook via SheetJS...",
  });

  const { xlsxResult, worksheets } = await buildSheetJsResultFromExtraction(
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
    worksheets,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPdfFileToSheetJsExcel(
  file: File,
  options: PdfToExcelOptions = {},
  backend?: PdfToWordBackend,
  onProgress?: (update: PdfToExcelProgressUpdate) => void
): Promise<SheetJsExcelResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToSheetJsExcel(
    bytes,
    file.name,
    options,
    backend,
    onProgress
  );
}


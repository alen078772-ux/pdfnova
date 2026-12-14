"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FileSpreadsheet,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Table2,
  XCircle,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  OCR_LANGUAGE_OPTIONS,
  type OcrLanguageCode,
} from "@/lib/processors/pdf/ocr-pdf";
import {
  PDF_TO_EXCEL_LIMITATIONS,
  buildWorkbookFromExtraction,
  extractPdfToExcelData,
  type PdfToExcelExtractionData,
  type PdfToExcelOptions,
  type PdfToExcelProgressUpdate,
} from "@/lib/processors/pdf/pdf-to-excel";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface PdfToExcelWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

function parsePageRangeInput(raw: string): number[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const pages = new Set<number>();
  for (const part of trimmed.split(",")) {
    const token = part.trim();
    if (!token) continue;
    if (token.includes("-")) {
      const [startStr, endStr] = token.split("-").map((s) => s.trim());
      const start = Number(startStr);
      const end = Number(endStr);
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 1 &&
        end >= start &&
        end - start <= 500
      ) {
        for (let p = start; p <= end; p += 1) {
          pages.add(p);
        }
      }
    } else {
      const p = Number(token);
      if (Number.isInteger(p) && p >= 1) {
        pages.add(p);
      }
    }
  }
  return pages.size > 0 ? [...pages].sort((a, b) => a - b) : undefined;
}

export function PdfToExcelWorkspace({
  toolName,
  uploadConfig,
}: PdfToExcelWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [detectNumbersSafely, setDetectNumbersSafely] = useState<boolean>(false);
  const [mergeContinuedTables, setMergeContinuedTables] =
    useState<boolean>(true);
  const [includePlainTextSheet, setIncludePlainTextSheet] =
    useState<boolean>(true);
  const [includeSummarySheet, setIncludeSummarySheet] =
    useState<boolean>(false);
  const [enableOcrFallback, setEnableOcrFallback] = useState<boolean>(false);
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguageCode>("eng");
  const [pageScope, setPageScope] = useState<"all" | "custom">("all");
  const [customRange, setCustomRange] = useState<string>("");

  const [progress, setProgress] = useState<PdfToExcelProgressUpdate | null>(
    null
  );
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [extraction, setExtraction] = useState<PdfToExcelExtractionData | null>(
    null
  );
  const [selectedTableIds, setSelectedTableIds] = useState<string[]>([]);
  const [xlsxResult, setXlsxResult] = useState<ProcessingResult | null>(null);
  const [worksheetNames, setWorksheetNames] = useState<readonly string[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFilesChange = useCallback((files: readonly SelectedFileItem[]) => {
    setSelectedFiles([...files]);
    setExtraction(null);
    setSelectedTableIds([]);
    setXlsxResult(null);
    setWorksheetNames([]);
    setProgress(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  }, []);

  const buildCurrentOptions = useCallback(
    (signal?: AbortSignal): PdfToExcelOptions => ({
      pageNumbers:
        pageScope === "custom" ? parsePageRangeInput(customRange) : undefined,
      detectNumbersSafely,
      mergeContinuedTables,
      includePlainTextSheet,
      includeSummarySheet,
      enableOcrFallback,
      ocrLanguage,
      signal,
    }),
    [
      customRange,
      detectNumbersSafely,
      enableOcrFallback,
      includePlainTextSheet,
      includeSummarySheet,
      mergeContinuedTables,
      ocrLanguage,
      pageScope,
    ]
  );

  const handleExtract = async (overrideOcr?: boolean) => {
    if (!pdfFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExtraction(null);
    setSelectedTableIds([]);
    setXlsxResult(null);
    setWorksheetNames([]);
    setProcessingState("processing");
    setStatusMessage("Scanning PDF pages and detecting tables locally...");
    setProgress({
      stage: "validating",
      currentPage: 0,
      totalPages: 0,
      percent: 5,
      message: "Validating PDF...",
    });

    try {
      const bytes = await readFileAsBytes(pdfFile);
      const opts = buildCurrentOptions(controller.signal);
      if (overrideOcr !== undefined) {
        setEnableOcrFallback(overrideOcr);
      }
      const effectiveOpts: PdfToExcelOptions =
        overrideOcr !== undefined
          ? { ...opts, enableOcrFallback: overrideOcr }
          : opts;

      const data = await extractPdfToExcelData(
        bytes,
        pdfFile.name,
        effectiveOpts,
        undefined,
        (update) => {
          setProgress(update);
          setStatusMessage(update.message);
        }
      );

      setExtraction(data);

      if (data.status === "scanned_needs_ocr") {
        setProcessingState("error");
        setStatusMessage(
          `No selectable text found on ${data.ocrNeededPages.length} page(s). This appears to be a scanned/image-only PDF — enable local OCR fallback to extract text.`
        );
        return;
      }

      const initialTableIds = data.tables.map((t) => t.id);
      setSelectedTableIds(initialTableIds);

      const built = await buildWorkbookFromExtraction(
        data,
        effectiveOpts,
        initialTableIds
      );
      setXlsxResult(built.xlsxResult);
      setWorksheetNames(built.worksheetNames);
      setProcessingState("success");
      setStatusMessage(
        `Detected ${data.tables.length} table(s) across ${data.processedPagesCount} page(s) (${built.worksheetNames.length} worksheet(s) ready).`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to convert ${toolName} to Excel.`)
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleRebuildSelection = async (nextIds: string[]) => {
    setSelectedTableIds(nextIds);
    if (!extraction || extraction.status !== "ready") return;
    try {
      const built = await buildWorkbookFromExtraction(
        extraction,
        buildCurrentOptions(),
        nextIds
      );
      setXlsxResult(built.xlsxResult);
      setWorksheetNames(built.worksheetNames);
      setProcessingState("success");
      setStatusMessage(
        `Updated workbook: ${nextIds.length} table(s), ${built.worksheetNames.length} worksheet(s).`
      );
    } catch (error) {
      setXlsxResult(null);
      setWorksheetNames([]);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, "Unable to build workbook with current selection.")
      );
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setProcessingState("error");
    setStatusMessage("Extraction cancelled by user.");
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    setSelectedFiles([]);
    setExtraction(null);
    setSelectedTableIds([]);
    setXlsxResult(null);
    setWorksheetNames([]);
    setProgress(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    setCustomRange("");
    setPageScope("all");
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          100% browser-side PDF to Excel (.xlsx) extraction. Leading zeros and
          formulas are safely preserved as literal text; nothing leaves your
          device.
        </span>
      </div>

      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={processingState === "processing"}
      />

      {pdfFile && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">{pdfFile.name}</span>
            <span className="text-xs text-muted-foreground">
              {formatFileSize(pdfFile.size)}
            </span>
          </div>

          <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2">
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Table &amp; Workbook Options
              </span>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={mergeContinuedTables}
                  onChange={(e) => setMergeContinuedTables(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Merge continued tables across pages
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={includePlainTextSheet}
                  onChange={(e) => setIncludePlainTextSheet(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Include non-tabular text fallback worksheet
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={detectNumbersSafely}
                  onChange={(e) => setDetectNumbersSafely(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Store unambiguous numbers as numeric cells (preserves leading zeros)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={includeSummarySheet}
                  onChange={(e) => setIncludeSummarySheet(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Include workbook summary worksheet
              </label>
            </div>

            <div className="space-y-3">
              <div>
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Page Selection
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="excel-page-scope"
                      checked={pageScope === "all"}
                      onChange={() => setPageScope("all")}
                      disabled={processingState === "processing"}
                    />
                    All pages
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="excel-page-scope"
                      checked={pageScope === "custom"}
                      onChange={() => setPageScope("custom")}
                      disabled={processingState === "processing"}
                    />
                    Custom range
                  </label>
                </div>
                {pageScope === "custom" && (
                  <input
                    type="text"
                    aria-label="Custom page range"
                    value={customRange}
                    onChange={(e) => setCustomRange(e.target.value)}
                    disabled={processingState === "processing"}
                    placeholder="e.g. 1-3, 5"
                    className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
                  />
                )}
              </div>

              <div className="border-t border-border pt-2.5">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    id="pdf-to-excel-ocr-toggle"
                    type="checkbox"
                    checked={enableOcrFallback}
                    onChange={(e) => setEnableOcrFallback(e.target.checked)}
                    disabled={processingState === "processing"}
                  />
                  Enable local OCR fallback for scanned pages
                </label>
                {enableOcrFallback && (
                  <select
                    aria-label="OCR Language"
                    value={ocrLanguage}
                    onChange={(e) =>
                      setOcrLanguage(e.target.value as OcrLanguageCode)
                    }
                    disabled={processingState === "processing"}
                    className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
                  >
                    {OCR_LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleExtract()}
              disabled={processingState === "processing"}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Extracting...
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-4 w-4" />
                  Extract Tables to Excel
                </>
              )}
            </button>

            {processingState === "processing" && (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive hover:bg-destructive/15"
              >
                <XCircle className="h-4 w-4" />
                Cancel
              </button>
            )}

            <button
              type="button"
              onClick={handleReset}
              disabled={processingState === "processing"}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" />
              Reset
            </button>
          </div>
        </div>
      )}

      {progress && processingState === "processing" && (
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-foreground">
            <span>{progress.message}</span>
            <span>{progress.percent}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      <ProcessingStatus state={processingState} message={statusMessage} />

      {/* Scanned PDF Guidance Banner */}
      {extraction?.status === "scanned_needs_ocr" && (
        <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-950 dark:text-amber-200">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>OCR Required — No Selectable Text Detected</span>
          </div>
          <p className="text-xs">
            Pages {extraction.ocrNeededPages.join(", ")} contain scanned images
            without embedded text. No empty workbook was exported. You can run
            local Tesseract OCR fallback right here in your browser:
          </p>
          <button
            type="button"
            onClick={() => void handleExtract(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Retry with Local OCR Fallback
          </button>
        </div>
      )}

      {/* Extraction Preview & Export */}
      {extraction && extraction.status === "ready" && (
        <div className="space-y-5 rounded-xl border border-border bg-muted/10 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid grid-cols-3 gap-4 text-xs sm:text-sm">
              <div>
                <span className="block text-muted-foreground">Pages</span>
                <span className="font-semibold text-foreground">
                  {extraction.processedPagesCount} / {extraction.totalPagesInPdf}
                </span>
              </div>
              <div>
                <span className="block text-muted-foreground">
                  Detected Tables
                </span>
                <span className="font-semibold text-foreground">
                  {extraction.tables.length}
                </span>
              </div>
              <div>
                <span className="block text-muted-foreground">Worksheets</span>
                <span className="font-semibold text-foreground">
                  {worksheetNames.length}
                </span>
              </div>
            </div>

            {xlsxResult && (
              <DownloadButton
                result={xlsxResult}
                label="Download Excel (.xlsx)"
              />
            )}
          </div>

          {extraction.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Extraction Notices
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {extraction.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Detected Tables Preview */}
          {extraction.tables.length > 0 && (
            <div className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Table2 className="h-3.5 w-3.5" />
                Detected Tables Preview
              </h3>
              {extraction.tables.map((tbl, idx) => {
                const isSelected = selectedTableIds.includes(tbl.id);
                return (
                  <div
                    key={tbl.id}
                    className="space-y-2 rounded-xl border border-border bg-background p-3"
                  >
                    <label className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...selectedTableIds, tbl.id]
                              : selectedTableIds.filter((id) => id !== tbl.id);
                            void handleRebuildSelection(next);
                          }}
                        />
                        Table {idx + 1} (Pages{" "}
                        {tbl.pageStart === tbl.pageEnd
                          ? tbl.pageStart
                          : `${tbl.pageStart}–${tbl.pageEnd}`}
                        {tbl.continuedAcrossPages ? " • Continued" : ""})
                      </span>
                      <span className="text-muted-foreground">
                        {tbl.rows.length} rows × {tbl.columnCount} cols
                      </span>
                    </label>
                    <div className="max-h-48 overflow-auto rounded-lg border border-border">
                      <table className="w-full border-collapse text-xs">
                        <tbody>
                          {tbl.rows.slice(0, 8).map((row, rIdx) => (
                            <tr
                              key={`${tbl.id}-r${rIdx}`}
                              className={
                                rIdx === 0 ? "bg-muted/60 font-semibold" : ""
                              }
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={`${tbl.id}-r${rIdx}-c${cIdx}`}
                                  className="border border-border px-2 py-1 text-left"
                                >
                                  {cell || "\u00A0"}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Non-Tabular Plain-Text Fallback Preview */}
          {extraction.plainTextLines.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Non-Tabular Text Fallback ({extraction.plainTextLines.length}{" "}
                line(s))
              </h3>
              <div className="max-h-40 overflow-auto rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground">
                {extraction.plainTextLines.slice(0, 20).map((line, i) => (
                  <div key={`pt-${i}`}>
                    [P{line.pageNumber}
                    {line.isOcrDerived ? " OCR" : ""}] {line.text}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          Table Detection &amp; Security Disclosures
        </div>
        <ul className="list-disc space-y-1 pl-4">
          {PDF_TO_EXCEL_LIMITATIONS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}


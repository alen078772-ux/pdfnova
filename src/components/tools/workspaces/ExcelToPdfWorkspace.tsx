"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  DEFAULT_EXCEL_TO_PDF_OPTIONS,
  UNSUPPORTED_EXCEL_DISCLOSURE,
  convertExcelFileToPdf,
  validateAndParseExcelBytes,
  type ExcelScalingMode,
  type ExcelToPdfExecutionResult,
  type ExcelToPdfOptions,
  type ParsedExcelWorkbook,
} from "@/lib/processors/pdf/excel-to-pdf";
import type {
  HtmlPdfOrientation,
  HtmlPdfPageSize,
} from "@/lib/processors/pdf/html-to-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface ExcelToPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function ExcelToPdfWorkspace({
  toolName,
  uploadConfig,
}: ExcelToPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const excelFile = selectedFiles[0]?.file ?? null;

  const [workbook, setWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [selectedSheetIds, setSelectedSheetIds] = useState<string[]>([]);
  const [options, setOptions] = useState<ExcelToPdfOptions>(
    DEFAULT_EXCEL_TO_PDF_OPTIONS
  );
  const [progress, setProgress] = useState<number>(0);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] = useState<ExcelToPdfExecutionResult | null>(
    null
  );
  const [pdfPreviewPage, setPdfPreviewPage] = useState<number>(1);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const canvas = previewCanvasRef.current;
    if (!execution || !canvas) return;

    const renderPreview = async () => {
      try {
        const bytes = new Uint8Array(
          await execution.pdfResult.blob.arrayBuffer()
        );
        if (cancelled) return;
        const pdfjs = await getPdfJs();
        const loadingTask = pdfjs.getDocument({
          data: bytes,
          useWorkerFetch: false,
        });
        try {
          const pdf = await loadingTask.promise;
          if (cancelled) return;
          const safePage = Math.max(1, Math.min(pdf.numPages, pdfPreviewPage));
          const page = await pdf.getPage(safePage);
          const viewport = page.getViewport({ scale: 1.0 });
          const targetWidth = Math.min(720, Math.max(300, viewport.width));
          const scale = targetWidth / viewport.width;
          const scaledViewport = page.getViewport({ scale });
          canvas.width = Math.round(scaledViewport.width);
          canvas.height = Math.round(scaledViewport.height);
          const ctx = canvas.getContext("2d");
          if (ctx) {
            await page.render({
              canvasContext: ctx,
              canvas,
              viewport: scaledViewport,
            }).promise;
          }
          page.cleanup();
        } finally {
          await loadingTask.destroy();
        }
      } catch {
        // Non-fatal preview error
      }
    };

    void renderPreview();
    return () => {
      cancelled = true;
    };
  }, [execution, pdfPreviewPage]);

  const handleFilesChange = useCallback(
    async (files: readonly SelectedFileItem[]) => {
      setSelectedFiles([...files]);
      setWorkbook(null);
      setSelectedSheetIds([]);
      setExecution(null);
      setProgress(0);
      setProcessingState("idle");
      setStatusMessage(undefined);

      const file = files[0]?.file;
      if (!file) return;

      try {
        const bytes = await readFileAsBytes(file);
        const parsed = await validateAndParseExcelBytes(bytes, file.name);
        setWorkbook(parsed);
        const visibleIds = parsed.worksheets
          .filter((ws) => !ws.hidden)
          .map((ws) => ws.id);
        setSelectedSheetIds(
          visibleIds.length > 0
            ? visibleIds
            : parsed.worksheets.map((ws) => ws.id)
        );
      } catch (err) {
        setProcessingState("error");
        setStatusMessage(
          getErrorMessage(err, `Failed to inspect "${file.name}".`)
        );
      }
    },
    []
  );

  const updateMargin = (
    side: keyof ExcelToPdfOptions["marginsMm"],
    rawValue: string
  ) => {
    const parsed = Number(rawValue);
    const safeVal = Number.isFinite(parsed)
      ? Math.max(0, Math.min(60, parsed))
      : 0;
    setOptions((prev) => ({
      ...prev,
      marginsMm: {
        ...prev.marginsMm,
        [side]: safeVal,
      },
    }));
  };

  const handleConvert = async () => {
    if (!excelFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setPdfPreviewPage(1);
    setProgress(0);
    setProcessingState("processing");
    setStatusMessage("Rendering selected worksheets to PDF locally...");

    try {
      const result = await convertExcelFileToPdf(
        excelFile,
        {
          ...options,
          selectedSheetIds,
          signal: controller.signal,
        },
        undefined,
        (pct) => setProgress(pct)
      );
      setExecution(result);
      setPdfPreviewPage(1);
      setProcessingState("success");
      setStatusMessage(
        `Converted ${result.renderedSheetsCount} worksheet(s) into ${result.pageCount} PDF page(s) (${options.pageSize.toUpperCase()} ${options.orientation}).`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to convert ${toolName} to PDF.`)
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setProcessingState("error");
    setStatusMessage("Conversion cancelled by user.");
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    if (previewCanvasRef.current) {
      previewCanvasRef.current.width = 0;
      previewCanvasRef.current.height = 0;
    }
    setSelectedFiles([]);
    setWorkbook(null);
    setSelectedSheetIds([]);
    setOptions(DEFAULT_EXCEL_TO_PDF_OPTIONS);
    setExecution(null);
    setPdfPreviewPage(1);
    setProgress(0);
    setProcessingState("idle");
    setStatusMessage(undefined);
  };

  const previewSheet = workbook?.worksheets.find((ws) =>
    selectedSheetIds.includes(ws.id)
  );
  const allWarnings = execution?.warnings ?? workbook?.warnings ?? [];

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          100% browser-side Excel (.xlsx) to PDF conversion. Macros, formulas,
          and external links are never executed; nothing leaves your device.
        </span>
      </div>

      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={processingState === "processing"}
      />

      {excelFile && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm">
          <span className="font-medium text-foreground">{excelFile.name}</span>
          <span className="text-xs text-muted-foreground">
            {formatFileSize(excelFile.size)}
          </span>
        </div>
      )}

      {workbook && (
        <div className="space-y-5">
          {/* Worksheet Selection */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Worksheets ({selectedSheetIds.length} of{" "}
                {workbook.worksheets.length} selected)
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSheetIds(workbook.worksheets.map((w) => w.id))
                  }
                  className="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-muted"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSheetIds([])}
                  className="rounded-md border border-border bg-background px-2.5 py-1 hover:bg-muted"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {workbook.worksheets.map((ws) => {
                const checked = selectedSheetIds.includes(ws.id);
                return (
                  <label
                    key={ws.id}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedSheetIds((prev) =>
                          e.target.checked
                            ? [...prev, ws.id]
                            : prev.filter((id) => id !== ws.id)
                        );
                      }}
                    />
                    <span>{ws.name}</span>
                    {ws.hidden && (
                      <span className="text-[10px] text-muted-foreground">
                        (hidden)
                      </span>
                    )}
                    {ws.isEmpty && (
                      <span className="text-[10px] text-amber-600">
                        (empty)
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </div>

          {/* Preview of first selected worksheet */}
          {previewSheet && !previewSheet.isEmpty && (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Preview: {previewSheet.name} ({previewSheet.rowCount} rows ×{" "}
                {previewSheet.colCount} cols)
              </span>
              <div
                id="excel-to-pdf-preview"
                className="max-h-52 overflow-auto rounded-xl border border-border bg-white text-xs text-slate-900"
              >
                <table className="w-full border-collapse">
                  <tbody>
                    {Array.from(
                      { length: Math.min(previewSheet.rowCount, 10) },
                      (_, r) => (
                        <tr key={`prev-r-${r}`}>
                          {Array.from(
                            { length: Math.min(previewSheet.colCount, 10) },
                            (_, c) => {
                              const cell = previewSheet.cells.get(`${r}:${c}`);
                              return (
                                <td
                                  key={`prev-c-${r}-${c}`}
                                  className="border border-slate-300 px-2 py-1"
                                  style={{
                                    backgroundColor: cell?.style.fillColor,
                                    color: cell?.style.fontColor,
                                    fontWeight: cell?.style.bold ? 700 : 400,
                                  }}
                                >
                                  {cell?.displayText || "\u00A0"}
                                </td>
                              );
                            }
                          )}
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Page Setup & Scaling Controls */}
          <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="excel-page-size"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Page Size
              </label>
              <select
                id="excel-page-size"
                value={options.pageSize}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    pageSize: e.target.value as HtmlPdfPageSize,
                  }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="a4">A4 (210 × 297 mm)</option>
                <option value="letter">Letter (8.5 × 11 in)</option>
                <option value="legal">Legal (8.5 × 14 in)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="excel-orientation"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Orientation
              </label>
              <select
                id="excel-orientation"
                value={options.orientation}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    orientation: e.target.value as HtmlPdfOrientation,
                  }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="landscape">Landscape (Recommended)</option>
                <option value="portrait">Portrait</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="excel-scaling"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Scaling Mode
              </label>
              <select
                id="excel-scaling"
                value={options.scaling}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    scaling: e.target.value as ExcelScalingMode,
                  }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="fit-to-width">Fit Sheet Width to Page</option>
                <option value="fit-to-page">Fit Entire Sheet on 1 Page</option>
                <option value="actual-size">
                  Actual Size (Split Wide Columns)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="excel-footer-text"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Footer Text (Optional)
              </label>
              <input
                id="excel-footer-text"
                type="text"
                value={options.footerText}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    footerText: e.target.value,
                  }))
                }
                placeholder="e.g., Confidential"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="excel-margin-top"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Top Margin (mm)
              </label>
              <input
                id="excel-margin-top"
                type="number"
                min={0}
                max={60}
                value={options.marginsMm.top}
                onChange={(e) => updateMargin("top", e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label
                htmlFor="excel-margin-right"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Right Margin (mm)
              </label>
              <input
                id="excel-margin-right"
                type="number"
                min={0}
                max={60}
                value={options.marginsMm.right}
                onChange={(e) => updateMargin("right", e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label
                htmlFor="excel-margin-bottom"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Bottom Margin (mm)
              </label>
              <input
                id="excel-margin-bottom"
                type="number"
                min={0}
                max={60}
                value={options.marginsMm.bottom}
                onChange={(e) => updateMargin("bottom", e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label
                htmlFor="excel-margin-left"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Left Margin (mm)
              </label>
              <input
                id="excel-margin-left"
                type="number"
                min={0}
                max={60}
                value={options.marginsMm.left}
                onChange={(e) => updateMargin("left", e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.repeatHeaderRow}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      repeatHeaderRow: e.target.checked,
                    }))
                  }
                />
                Repeat first row as header on multi-page sheets
              </label>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.includeSheetHeader}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      includeSheetHeader: e.target.checked,
                    }))
                  }
                />
                Show worksheet title header
              </label>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.includePageNumbers}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      includePageNumbers: e.target.checked,
                    }))
                  }
                />
                Include page numbers
              </label>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={options.includeHiddenRowsCols}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      includeHiddenRowsCols: e.target.checked,
                    }))
                  }
                />
                Include hidden rows/columns
              </label>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConvert}
              disabled={
                processingState === "processing" ||
                selectedSheetIds.length === 0
              }
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Converting ({progress}%)...
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-4 w-4" />
                  Convert Excel to PDF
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

            {execution && (
              <DownloadButton
                result={execution.pdfResult}
                label="Download PDF"
              />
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

      {processingState === "processing" && (
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-foreground">
            <span>Rendering worksheets to PDF...</span>
            <span>{progress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {execution && (
        <div className="space-y-3 rounded-xl border border-border bg-muted/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Generated PDF Preview (Page {pdfPreviewPage} of{" "}
              {execution.pageCount})
            </span>
            {execution.pageCount > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous PDF page"
                  disabled={pdfPreviewPage <= 1}
                  onClick={() => setPdfPreviewPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  aria-label="Next PDF page"
                  disabled={pdfPreviewPage >= execution.pageCount}
                  onClick={() =>
                    setPdfPreviewPage((p) =>
                      Math.min(execution.pageCount, p + 1)
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
          <div className="flex justify-center overflow-auto rounded-lg border border-border bg-slate-100 p-3 dark:bg-slate-900">
            <canvas
              id="excel-generated-pdf-preview"
              ref={previewCanvasRef}
              className="max-w-full rounded shadow-sm"
            />
          </div>
        </div>
      )}

      {allWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" />
            Workbook &amp; Scaling Notices
          </div>
          <ul className="list-disc space-y-0.5 pl-4">
            {allWarnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <ProcessingStatus state={processingState} message={statusMessage} />

      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          Security &amp; Rendering Disclosures
        </div>
        <ul className="list-disc space-y-1 pl-4">
          {UNSUPPORTED_EXCEL_DISCLOSURE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}


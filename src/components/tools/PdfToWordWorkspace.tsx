"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FileText,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  convertPdfFileToDocxWithLibrary,
  type PdfToWordExecutionResult,
  type PdfToWordProgressUpdate,
} from "@/lib/pdf-to-word";
import {
  OCR_LANGUAGE_OPTIONS,
  validateOcrPdfInput,
  type OcrLanguageCode,
} from "@/lib/processors/pdf/ocr-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface PdfToWordWorkspaceProps {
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

export function PdfToWordWorkspace({
  toolName,
  uploadConfig,
}: PdfToWordWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;
  const [detectedPageCount, setDetectedPageCount] = useState<number | null>(
    null
  );

  const [detectHeadings, setDetectHeadings] = useState<boolean>(true);
  const [reconstructTables, setReconstructTables] = useState<boolean>(true);
  const [includePageBreaks, setIncludePageBreaks] = useState<boolean>(true);
  const [enableOcrFallback, setEnableOcrFallback] = useState<boolean>(false);
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguageCode>("eng");
  const [pageScope, setPageScope] = useState<"all" | "custom">("all");
  const [customRange, setCustomRange] = useState<string>("");

  const [progress, setProgress] = useState<PdfToWordProgressUpdate | null>(
    null
  );
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] = useState<PdfToWordExecutionResult | null>(
    null
  );

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFilesChange = useCallback(
    async (files: readonly SelectedFileItem[]) => {
      setSelectedFiles([...files]);
      setDetectedPageCount(null);
      setExecution(null);
      setProgress(null);
      setProcessingState("idle");
      setStatusMessage(undefined);
      // Schedule state reset after a microtask to allow state sync,
      // especially important on WebKit where synchronous state updates
      // can race with component renders and button enablement checks.
      void Promise.resolve().then(() => setDetectedPageCount(null));

      const file = files[0]?.file;
      if (!file) return;

      try {
        const bytes = await readFileAsBytes(file);
        const doc = await validateOcrPdfInput(bytes, file.name);
        // Schedule page count update after a microtask to allow state sync,
        // especially important on WebKit where synchronous state updates
        // can race with component renders and button enablement checks.
        void Promise.resolve().then(() => setDetectedPageCount(doc.getPageCount()));
      } catch (error) {
        setProcessingState("error");
        setStatusMessage(
          getErrorMessage(error, `Failed to inspect "${file.name}".`)
        );
      }
    },
    []
  );

  const handleConvert = async () => {
    if (!pdfFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setProcessingState("processing");
    setStatusMessage("Extracting PDF text and building Word (.docx)...");
    setProgress({
      stage: "validating",
      currentPage: 0,
      totalPages: detectedPageCount ?? 0,
      percent: 5,
      message: "Validating PDF...",
    });

    try {
      const pageNumbers =
        pageScope === "custom" ? parsePageRangeInput(customRange) : undefined;

      const result = await convertPdfFileToDocxWithLibrary(
        pdfFile,
        {
          pageNumbers,
          detectHeadings,
          reconstructTables,
          includePageBreaks,
          enableOcrFallback,
          ocrLanguage,
          signal: controller.signal,
        },
        undefined,
        (update) => {
          setProgress(update);
          setStatusMessage(update.message);
        }
      );

      setExecution(result);
      setProcessingState("success");
      setStatusMessage(
        `Converted ${result.processedPagesCount} page(s) to editable DOCX${result.ocrPagesCount > 0 ? ` (${result.ocrPagesCount} via OCR)` : ""}.`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to convert ${toolName} to DOCX.`)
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
    setSelectedFiles([]);
    setDetectedPageCount(null);
    setExecution(null);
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
          100% browser-side PDF to Word (.docx) conversion. Your PDF and
          extracted text never leave your device.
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
              {detectedPageCount !== null
                ? `${detectedPageCount} page(s) • `
                : ""}
              {formatFileSize(pdfFile.size)}
            </span>
          </div>

          <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2">
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Formatting &amp; Structure
              </span>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={detectHeadings}
                  onChange={(e) => setDetectHeadings(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Detect headings automatically
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={reconstructTables}
                  onChange={(e) => setReconstructTables(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Reconstruct basic multi-column tables
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={includePageBreaks}
                  onChange={(e) => setIncludePageBreaks(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Insert page breaks between PDF pages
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
                      name="word-page-scope"
                      checked={pageScope === "all"}
                      onChange={() => setPageScope("all")}
                      disabled={processingState === "processing"}
                    />
                    All pages
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="word-page-scope"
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
                    id="pdf-to-word-ocr-toggle"
                    type="checkbox"
                    checked={enableOcrFallback}
                    onChange={(e) => setEnableOcrFallback(e.target.checked)}
                    disabled={processingState === "processing"}
                  />
                  Best-effort local OCR for scanned pages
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
              onClick={handleConvert}
              disabled={
                processingState === "processing" || detectedPageCount === null
              }
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Converting...
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" />
                  Convert to Word (.docx)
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

      {execution && (
        <div className="space-y-4 rounded-xl border border-border bg-muted/10 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-foreground">
              <span className="font-semibold">
                {execution.processedPagesCount}
              </span>{" "}
              of {execution.totalPagesInPdf} page(s) exported •{" "}
              {formatFileSize(execution.docxResult.blob.size)}
            </div>
            <DownloadButton
              result={execution.docxResult}
              label="Download Word (.docx)"
            />
          </div>

          {execution.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Extraction &amp; OCR Notices
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {execution.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <label
              htmlFor="pdf-to-word-preview"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Extracted Content Preview
            </label>
            <textarea
              id="pdf-to-word-preview"
              readOnly
              rows={8}
              value={execution.extractedTextPreview}
              className="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground"
            />
          </div>
        </div>
      )}

      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          Conversion Scope &amp; Limitations
        </div>
        <p>
          Provides best-effort reconstruction of headings, paragraphs, basic
          tables, and Unicode text (English, Bengali, Hindi) into editable
          `.docx` format. Complex multi-column magazine layouts and exact PDF
          visual positioning cannot be guaranteed in reflowable Word documents.
          Scanned/image-only PDFs without a text layer require opt-in OCR, whose
          accuracy depends on scan quality.
        </p>
      </div>
    </section>
  );
}


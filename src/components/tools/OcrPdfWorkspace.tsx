"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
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
  OCR_LANGUAGE_OPTIONS,
  OCR_QUALITY_PRESETS,
  runEnhancedOcrPdfFile,
  validateOcrPdfInput,
  type OcrLanguageCode,
  type OcrPdfExecutionResult,
  type OcrProgressUpdate,
  type OcrQualityPreset,
} from "@/lib/ocr-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface OcrPdfWorkspaceProps {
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

export function OcrPdfWorkspace({
  toolName,
  uploadConfig,
}: OcrPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;
  const [detectedPageCount, setDetectedPageCount] = useState<number | null>(
    null
  );

  const [language, setLanguage] = useState<OcrLanguageCode>("eng");
  const [qualityPreset, setQualityPreset] = useState<OcrQualityPreset>("high");
  const [skipPagesWithText, setSkipPagesWithText] = useState<boolean>(true);
  const [pageScope, setPageScope] = useState<"all" | "custom">("all");
  const [customRange, setCustomRange] = useState<string>("");
  const [progress, setProgress] = useState<OcrProgressUpdate | null>(null);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] = useState<OcrPdfExecutionResult | null>(null);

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

      const file = files[0]?.file;
      if (!file) return;

      try {
        const bytes = await readFileAsBytes(file);
        const doc = await validateOcrPdfInput(bytes, file.name);
        setDetectedPageCount(doc.getPageCount());
      } catch (error) {
        setProcessingState("error");
        setStatusMessage(
          getErrorMessage(error, `Failed to inspect "${file.name}".`)
        );
      }
    },
    []
  );

  const handleRunOcr = async () => {
    if (!pdfFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setProcessingState("processing");
    setStatusMessage("Starting local Tesseract WASM OCR...");
    setProgress({
      stage: "loading-pdf",
      currentPage: 0,
      totalPages: detectedPageCount ?? 0,
      overallPercent: 2,
      pagePercent: 0,
      message: "Preparing PDF...",
    });

    try {
      const pageNumbers =
        pageScope === "custom" ? parsePageRangeInput(customRange) : undefined;

      const result = await runEnhancedOcrPdfFile(
        pdfFile,
        {
          language,
          qualityPreset,
          skipPagesWithText,
          pageNumbers,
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
        `OCR completed for ${result.processedPagesCount} page(s) (avg confidence ${result.averageConfidence}%).`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to run ${toolName} on this PDF.`)
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setProcessingState("error");
    setStatusMessage("OCR processing cancelled by user.");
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
      <div className="space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2 font-medium">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            100% browser-side OCR using locally bundled Tesseract.js WASM &amp;
            language models. Your PDF never leaves your device.
          </span>
        </div>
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
            <div>
              <label
                htmlFor="ocr-language-select"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                OCR Language
              </label>
              <select
                id="ocr-language-select"
                value={language}
                disabled={processingState === "processing"}
                onChange={(e) =>
                  setLanguage(e.target.value as OcrLanguageCode)
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                {OCR_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <label
                htmlFor="ocr-quality-select"
                className="mb-1.5 mt-3 block text-xs font-medium text-muted-foreground"
              >
                OCR Quality &amp; DPI
              </label>
              <select
                id="ocr-quality-select"
                value={qualityPreset}
                disabled={processingState === "processing"}
                onChange={(e) =>
                  setQualityPreset(e.target.value as OcrQualityPreset)
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                {OCR_QUALITY_PRESETS.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3">
              <div>
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Page Selection
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="ocr-page-scope"
                      checked={pageScope === "all"}
                      onChange={() => setPageScope("all")}
                      disabled={processingState === "processing"}
                    />
                    All pages
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      name="ocr-page-scope"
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

              <label className="flex items-center gap-2 border-t border-border pt-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={skipPagesWithText}
                  onChange={(e) => setSkipPagesWithText(e.target.checked)}
                  disabled={processingState === "processing"}
                />
                Preserve pages that already have selectable text (mixed PDFs)
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRunOcr}
              disabled={
                processingState === "processing" || detectedPageCount === null
              }
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running OCR...
                </>
              ) : (
                <>
                  <FileSearch className="h-4 w-4" />
                  Run OCR &amp; Make Searchable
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
            <span>{progress.overallPercent}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progress.overallPercent}%` }}
            />
          </div>
          {progress.totalPages > 0 && (
            <p className="text-xs text-muted-foreground">
              Page {progress.currentPage} of {progress.totalPages} (Page
              progress: {progress.pagePercent}%)
            </p>
          )}
        </div>
      )}

      <ProcessingStatus state={processingState} message={statusMessage} />

      {execution && (
        <div className="space-y-5 rounded-xl border border-border bg-muted/10 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-xs text-muted-foreground">Pages OCR&apos;d</div>
              <div className="mt-1 text-lg font-semibold text-foreground">
                {execution.processedPagesCount} / {execution.totalPagesInPdf}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-xs text-muted-foreground">
                Average Confidence
              </div>
              <div className="mt-1 text-lg font-semibold text-foreground">
                {execution.averageConfidence}%
              </div>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-xs text-muted-foreground">
                Searchable Layer
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                {execution.verifiedSearchable ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Verified
                  </>
                ) : (
                  <>
                    <Info className="h-4 w-4 text-amber-600" />
                    TXT Preserved
                  </>
                )}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <div className="text-xs text-muted-foreground">Output Size</div>
              <div className="mt-1 text-lg font-semibold text-foreground">
                {formatFileSize(execution.searchablePdf.blob.size)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <DownloadButton
              result={execution.searchablePdf}
              label="Download Searchable PDF"
            />
            <DownloadButton
              result={execution.extractedTextFile}
              label="Download Extracted TXT"
            />
          </div>

          {execution.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                OCR Accuracy &amp; Compatibility Notices
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {execution.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Per-Page Summary
            </h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {execution.pageSummaries.map((p) => (
                <div
                  key={p.pageNumber}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-xs",
                    p.status === "failed"
                      ? "border-destructive/40 bg-destructive/10"
                      : p.status === "low_confidence" || p.status === "no_text"
                        ? "border-amber-500/40 bg-amber-500/10"
                        : "border-border bg-background"
                  )}
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>Page {p.pageNumber}</span>
                    <span>{p.confidence.toFixed(1)}%</span>
                  </div>
                  <div className="mt-0.5 text-muted-foreground">
                    {p.wordCount} word(s) • {p.characterCount} char(s)
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="ocr-extracted-preview"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Extracted Text Preview
            </label>
            <textarea
              id="ocr-extracted-preview"
              readOnly
              rows={8}
              value={execution.extractedText}
              className="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground"
            />
          </div>
        </div>
      )}
    </section>
  );
}


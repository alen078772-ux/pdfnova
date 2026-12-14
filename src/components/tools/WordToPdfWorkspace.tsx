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
import type {
  HtmlPdfOrientation,
  HtmlPdfPageSize,
} from "@/lib/processors/pdf/html-to-pdf";
import {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  UNSUPPORTED_DOCX_DISCLOSURE,
  convertWordFileToPdf,
  validateAndParseDocxBytes,
  type WordToPdfExecutionResult,
  type WordToPdfOptions,
} from "@/lib/word-to-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface WordToPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function WordToPdfWorkspace({
  toolName,
  uploadConfig,
}: WordToPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const docxFile = selectedFiles[0]?.file ?? null;

  const [options, setOptions] = useState<WordToPdfOptions>(
    DEFAULT_WORD_TO_PDF_OPTIONS
  );
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewWarnings, setPreviewWarnings] = useState<readonly string[]>([]);
  const [progress, setProgress] = useState<number>(0);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] = useState<WordToPdfExecutionResult | null>(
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
      setExecution(null);
      setPreviewHtml(null);
      setPreviewWarnings([]);
      setProgress(0);
      setProcessingState("idle");
      setStatusMessage(undefined);

      const file = files[0]?.file;
      if (!file) return;

      try {
        const bytes = await readFileAsBytes(file);
        const parsed = await validateAndParseDocxBytes(bytes, file.name);
        setPreviewHtml(parsed.previewHtml);
        setPreviewWarnings(parsed.warnings);
      } catch (err) {
        setProcessingState("error");
        setStatusMessage(
          getErrorMessage(err, `Failed to read "${file.name}" as DOCX.`)
        );
      }
    },
    []
  );

  const updateMargin = (
    side: keyof WordToPdfOptions["marginsMm"],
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
    if (!docxFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setProgress(0);
    setProcessingState("processing");
    setStatusMessage("Converting DOCX to PDF locally in your browser...");

    try {
      const result = await convertWordFileToPdf(
        docxFile,
        {
          ...options,
          signal: controller.signal,
        },
        undefined,
        (pct) => setProgress(pct)
      );
      setExecution(result);
      setPreviewHtml(result.previewHtml);
      setPreviewWarnings(result.parsedSummary.warnings);
      setProcessingState("success");
      setStatusMessage(
        `Converted ${docxFile.name} into ${result.pageCount} PDF page(s) (${options.pageSize.toUpperCase()} ${options.orientation}).`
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
    setSelectedFiles([]);
    setOptions(DEFAULT_WORD_TO_PDF_OPTIONS);
    setPreviewHtml(null);
    setPreviewWarnings([]);
    setExecution(null);
    setProgress(0);
    setProcessingState("idle");
    setStatusMessage(undefined);
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          100% browser-side Word (.docx) to PDF conversion. Macros and external
          links are blocked; your document never leaves your device.
        </span>
      </div>

      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={processingState === "processing"}
      />

      {docxFile && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">{docxFile.name}</span>
            <span className="text-xs text-muted-foreground">
              {formatFileSize(docxFile.size)}
            </span>
          </div>

          {previewWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Security &amp; Parsing Notices
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {previewWarnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {previewHtml && (
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Sanitized Document Preview
              </span>
              <div
                id="word-to-pdf-preview"
                className="max-h-[300px] overflow-auto rounded-xl border border-border bg-white p-4 text-sm text-slate-900 shadow-inner [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          )}

          <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="word-pdf-page-size"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Page Size
              </label>
              <select
                id="word-pdf-page-size"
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
                htmlFor="word-pdf-orientation"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Orientation
              </label>
              <select
                id="word-pdf-orientation"
                value={options.orientation}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    orientation: e.target.value as HtmlPdfOrientation,
                  }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="word-pdf-font-size"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Base Font Size (pt)
              </label>
              <input
                id="word-pdf-font-size"
                type="number"
                min={7}
                max={36}
                value={options.fontSizePt}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    fontSizePt: Number(e.target.value) || 11,
                  }))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={options.includePageNumbers}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      includePageNumbers: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-border"
                />
                Include Page Numbers
              </label>
            </div>

            <div>
              <label
                htmlFor="word-margin-top"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Top Margin (mm)
              </label>
              <input
                id="word-margin-top"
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
                htmlFor="word-margin-right"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Right Margin (mm)
              </label>
              <input
                id="word-margin-right"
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
                htmlFor="word-margin-bottom"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Bottom Margin (mm)
              </label>
              <input
                id="word-margin-bottom"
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
                htmlFor="word-margin-left"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Left Margin (mm)
              </label>
              <input
                id="word-margin-left"
                type="number"
                min={0}
                max={60}
                value={options.marginsMm.left}
                onChange={(e) => updateMargin("left", e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="word-header-text"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Custom Header (Optional — overrides DOCX header)
              </label>
              <input
                id="word-header-text"
                type="text"
                value={options.headerText}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    headerText: e.target.value,
                  }))
                }
                placeholder="Leave blank to use DOCX header if present"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="word-footer-text"
                className="mb-1 block text-xs font-medium text-muted-foreground"
              >
                Custom Footer (Optional — overrides DOCX footer)
              </label>
              <input
                id="word-footer-text"
                type="text"
                value={options.footerText}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    footerText: e.target.value,
                  }))
                }
                placeholder="Leave blank to use DOCX footer if present"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConvert}
              disabled={processingState === "processing"}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Converting ({progress}%)...
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" />
                  Convert DOCX to PDF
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
            <span>Rendering DOCX pages to PDF...</span>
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

      <ProcessingStatus state={processingState} message={statusMessage} />

      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          Security &amp; Layout Disclosures
        </div>
        <ul className="list-disc space-y-1 pl-4">
          {UNSUPPORTED_DOCX_DISCLOSURE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}


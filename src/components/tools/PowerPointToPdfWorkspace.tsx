"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Info,
  Loader2,
  Presentation,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  PPTX_TO_PDF_DISCLOSURE,
  convertPptxFileToPdf,
  validateAndParsePptxBytes,
  type ParsedPptxPresentation,
  type PowerPointToPdfExecutionResult,
  type PowerPointToPdfProgress,
} from "@/lib/powerpoint-to-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface PowerPointToPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function PowerPointToPdfWorkspace({
  toolName,
  uploadConfig,
}: PowerPointToPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pptxFile = selectedFiles[0]?.file ?? null;

  const [presentation, setPresentation] =
    useState<ParsedPptxPresentation | null>(null);
  const [progress, setProgress] = useState<PowerPointToPdfProgress | null>(
    null
  );
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] =
    useState<PowerPointToPdfExecutionResult | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFilesChange = useCallback(
    async (files: readonly SelectedFileItem[]) => {
      setSelectedFiles([...files]);
      setPresentation(null);
      setExecution(null);
      setProgress(null);
      setProcessingState("idle");
      setStatusMessage(undefined);

      const file = files[0]?.file;
      if (!file) return;

      try {
        const bytes = await readFileAsBytes(file);
        const parsed = await validateAndParsePptxBytes(bytes, file.name);
        setPresentation(parsed);
      } catch (err) {
        setProcessingState("error");
        setStatusMessage(
          getErrorMessage(err, `Failed to inspect "${file.name}".`)
        );
      }
    },
    []
  );

  const handleConvert = async () => {
    if (!pptxFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setProcessingState("processing");
    setStatusMessage("Rendering slides and building PDF locally...");
    setProgress({
      stage: "validating",
      currentSlide: 0,
      totalSlides: presentation?.slides.length ?? 0,
      percent: 5,
      message: "Validating presentation...",
    });

    try {
      const result = await convertPptxFileToPdf(
        pptxFile,
        { signal: controller.signal },
        undefined,
        (update) => {
          setProgress(update);
          setStatusMessage(update.message);
        }
      );

      setExecution(result);
      setProcessingState("success");
      setStatusMessage(
        `Converted ${result.slideCount} slide(s) to PDF (${Math.round(result.slideWidthPt)} × ${Math.round(result.slideHeightPt)} pt).`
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
    setPresentation(null);
    setExecution(null);
    setProgress(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  };

  const warnings = execution?.warnings ?? presentation?.warnings ?? [];

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          100% browser-side PowerPoint (.pptx) to PDF conversion. Macros and
          external links are blocked; nothing leaves your device.
        </span>
      </div>

      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={processingState === "processing"}
      />

      {pptxFile && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">{pptxFile.name}</span>
            <span className="text-xs text-muted-foreground">
              {presentation
                ? `${presentation.slides.length} slide(s) • ${Math.round(presentation.slideWidthPt)}×${Math.round(presentation.slideHeightPt)} pt • `
                : ""}
              {formatFileSize(pptxFile.size)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConvert}
              disabled={processingState === "processing" || !presentation}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Converting...
                </>
              ) : (
                <>
                  <Presentation className="h-4 w-4" />
                  Convert PowerPoint to PDF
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

      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" />
            Presentation Notices
          </div>
          <ul className="list-disc space-y-0.5 pl-4">
            {warnings.map((w) => (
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
          {PPTX_TO_PDF_DISCLOSURE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}


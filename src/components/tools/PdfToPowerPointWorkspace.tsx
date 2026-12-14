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
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  PDF_TO_PPTX_DISCLOSURE,
  convertPdfFileToPowerPoint,
  type PdfToPowerPointExecutionResult,
  type PdfToPowerPointProgress,
} from "@/lib/pdf-to-powerpoint";
import { validateOcrPdfInput } from "@/lib/processors/pdf/ocr-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface PdfToPowerPointWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function PdfToPowerPointWorkspace({
  toolName,
  uploadConfig,
}: PdfToPowerPointWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [detectedPageCount, setDetectedPageCount] = useState<number | null>(
    null
  );
  const [renderScale, setRenderScale] = useState<number>(2.0);
  const [progress, setProgress] = useState<PdfToPowerPointProgress | null>(
    null
  );
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] =
    useState<PdfToPowerPointExecutionResult | null>(null);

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

  const handleConvert = async () => {
    if (!pdfFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setProcessingState("processing");
    setStatusMessage("Rendering PDF pages and building PowerPoint (.pptx)...");
    setProgress({
      stage: "validating",
      currentPage: 0,
      totalPages: detectedPageCount ?? 0,
      percent: 5,
      message: "Validating PDF...",
    });

    try {
      const result = await convertPdfFileToPowerPoint(
        pdfFile,
        { renderScale, signal: controller.signal },
        undefined,
        (update) => {
          setProgress(update);
          setStatusMessage(update.message);
        }
      );

      setExecution(result);
      setProcessingState("success");
      setStatusMessage(
        `Converted ${result.slideCount} page(s) to PowerPoint (.pptx) (${result.slideWidthIn} × ${result.slideHeightIn} in).`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to convert ${toolName} to PowerPoint.`)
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
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch
          toolName={toolName}
          mode={workMode}
          onChange={setWorkMode}
          disabled={processingState === "processing"}
        />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-powerpoint-decks"
          uploadConfig={uploadConfig}
          concurrency={1}
          renderOptionsPanel={(disabled) => (
            <div className="rounded-xl border border-border bg-muted/20 p-4">
              <label
                htmlFor="batch-pptx-render-quality"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                Slide Image Quality
              </label>
              <select
                id="batch-pptx-render-quality"
                value={String(renderScale)}
                disabled={disabled}
                onChange={(e) => setRenderScale(Number(e.target.value))}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground sm:max-w-xs"
              >
                <option value="1.5">Standard (1.5x — faster, smaller PPTX)</option>
                <option value="2">High (2.0x — recommended)</option>
                <option value="2.5">Ultra (2.5x — sharpest text)</option>
              </select>
            </div>
          )}
          processFile={async (file, { signal, reportProgress }) => {
            const res = await convertPdfFileToPowerPoint(
              file,
              { renderScale, signal },
              undefined,
              (update) => reportProgress(update.percent)
            );
            return res.pptxResult;
          }}
        />
      ) : (
        <>
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              100% browser-side PDF to PowerPoint (.pptx) conversion. Your PDF pages
              are rendered locally with zero server uploads.
            </span>
          </div>

          <FileUploadZone
            config={uploadConfig}
            files={selectedFiles}
            onFilesChange={handleFilesChange}
            disabled={processingState === "processing"}
          />

      {pdfFile && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">{pdfFile.name}</span>
            <span className="text-xs text-muted-foreground">
              {detectedPageCount !== null
                ? `${detectedPageCount} page(s) • `
                : ""}
              {formatFileSize(pdfFile.size)}
            </span>
          </div>

          <div className="rounded-xl border border-border bg-muted/20 p-4">
            <label
              htmlFor="pptx-render-quality"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Slide Image Quality
            </label>
            <select
              id="pptx-render-quality"
              value={renderScale}
              disabled={processingState === "processing"}
              onChange={(e) => setRenderScale(Number(e.target.value))}
              className="w-full max-w-xs rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value={1.5}>Standard (1.5× — Faster, smaller PPTX)</option>
              <option value={2.0}>High (2.0× — Recommended)</option>
            </select>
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
                  <Presentation className="h-4 w-4" />
                  Convert PDF to PowerPoint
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
                result={execution.pptxResult}
                label="Download PowerPoint (.pptx)"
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

      <ProcessingStatus state={processingState} message={statusMessage} />

      {execution && execution.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" />
            Slide Conversion Notices
          </div>
          <ul className="list-disc space-y-0.5 pl-4">
            {execution.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          Conversion &amp; Fidelity Disclosures
        </div>
        <ul className="list-disc space-y-1 pl-4">
          {PDF_TO_PPTX_DISCLOSURE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
        </>
      )}
    </section>
  );
}


"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Play, RotateCcw, XCircle } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface ActiveToolShellProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
  readonly actionLabel: string;
  readonly minFiles?: number;
  readonly disabled?: boolean;
  readonly onProcess: (files: readonly File[]) => Promise<ProcessingResult>;
  readonly renderControls?: (ctx: {
    readonly files: readonly SelectedFileItem[];
    readonly isProcessing: boolean;
  }) => ReactNode;
  readonly className?: string;
}

/**
 * Shared client-side execution shell for active tools with real Blob output and memory cleanup.
 */
export function ActiveToolShell({
  toolName,
  uploadConfig,
  actionLabel,
  minFiles = 1,
  disabled = false,
  onProcess,
  renderControls,
  className,
}: ActiveToolShellProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const runIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      runIdRef.current += 1;
      setSelectedFiles([]);
      setResult(null);
    };
  }, []);

  const isProcessing = processingState === "processing";
  const hasEnoughFiles = selectedFiles.length >= minFiles;

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setResult(null);
    // Reset processing state after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates
    // can race with component renders and button enablement checks.
    void Promise.resolve().then(() => setProcessingState("idle"));
    setStatusMessage(undefined);
  };

  const handleReset = () => {
    if (isProcessing) {
      return;
    }
    setSelectedFiles([]);
    setResult(null);
    // Reset processing state after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates
    // can race with component renders and button enablement checks.
    void Promise.resolve().then(() => setProcessingState("idle"));
    setStatusMessage(undefined);
  };

  const handleCancel = () => {
    if (!isProcessing) {
      return;
    }
    runIdRef.current += 1;
    setResult(null);
    setProcessingState("idle");
    setStatusMessage(
      "Processing cancelled. You can adjust options or try again."
    );
  };

  const handleRun = async () => {
    if (isProcessing || !hasEnoughFiles || disabled) {
      return;
    }

    const currentRunId = ++runIdRef.current;
    setResult(null);
    setProcessingState("processing");
    setStatusMessage(`Processing ${toolName} locally in your browser...`);

    try {
      const output = await onProcess(selectedFiles.map((item) => item.file));
      if (!isMountedRef.current || runIdRef.current !== currentRunId) {
        return;
      }
      if (!(output.blob instanceof Blob) || output.blob.size === 0) {
        throw new Error("Processing did not produce a valid output file.");
      }
      setResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${formatFileSize(output.blob.size)})`
      );
    } catch (error) {
      if (!isMountedRef.current || runIdRef.current !== currentRunId) {
        return;
      }
      setResult(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to process ${toolName}.`)
      );
    }
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className={cn(
        "space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8",
        className
      )}
    >
      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={isProcessing}
      />

      {renderControls
        ? renderControls({ files: selectedFiles, isProcessing })
        : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleRun}
          disabled={isProcessing || !hasEnoughFiles || disabled}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isProcessing ? "Processing..." : actionLabel}</span>
        </button>

        {isProcessing ? (
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        ) : null}

        {selectedFiles.length > 0 || result ? (
          <button
            type="button"
            onClick={handleReset}
            disabled={isProcessing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}

        {result ? (
          <DownloadButton
            result={result}
            label={`Download (${formatFileSize(result.blob.size)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={processingState} message={statusMessage} />
    </section>
  );
}


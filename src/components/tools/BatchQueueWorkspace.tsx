"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FolderArchive,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import {
  buildBatchZipArchive,
  computeBatchSummary,
  createBatchQueueItems,
  resetFailedItemsForRetry,
  runBatchQueue,
  type BatchFileProcessor,
  type BatchQueueItem,
} from "@/lib/batch-queue";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, sanitizeDownloadFilename } from "@/lib/processors/shared/files";
import type { ToolUploadConfig } from "@/types/file-tool";
import { cn } from "@/lib/utils";

export type WorkspaceProcessMode = "single" | "batch";

export interface BatchModeSwitchProps {
  readonly toolName: string;
  readonly mode: WorkspaceProcessMode;
  readonly onChange: (mode: WorkspaceProcessMode) => void;
  readonly disabled?: boolean;
}

export function BatchModeSwitch({
  toolName,
  mode,
  onChange,
  disabled = false,
}: BatchModeSwitchProps) {
  return (
    <div
      role="tablist"
      aria-label={`${toolName} processing mode`}
      className="inline-flex rounded-xl border border-border bg-muted/40 p-1"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === "single"}
        disabled={disabled}
        onClick={() => onChange("single")}
        className={cn(
          "rounded-lg px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          mode === "single"
            ? "bg-background text-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        Single File
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "batch"}
        disabled={disabled}
        onClick={() => onChange("batch")}
        className={cn(
          "rounded-lg px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          mode === "batch"
            ? "bg-background text-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        )}
      >
        Batch Queue (ZIP)
      </button>
    </div>
  );
}

export interface BatchQueueWorkspaceProps {
  readonly toolName: string;
  readonly zipBaseName: string;
  readonly uploadConfig: ToolUploadConfig;
  readonly processFile: BatchFileProcessor;
  readonly renderOptionsPanel?: (disabled: boolean) => ReactNode;
  readonly validateBeforeStart?: () => string | null;
  readonly concurrency?: number;
  readonly onRunningChange?: (running: boolean) => void;
}

export function BatchQueueWorkspace({
  toolName,
  zipBaseName,
  uploadConfig,
  processFile,
  renderOptionsPanel,
  validateBeforeStart,
  concurrency = 2,
  onRunningChange,
}: BatchQueueWorkspaceProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<BatchQueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [zipProgress, setZipProgress] = useState<number | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  const itemsRef = useRef<BatchQueueItem[]>([]);
  const isPausedRef = useRef(false);
  const isRunningRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingDownloadsRef = useRef<Map<string, number>>(new Map());
  const zipTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const runIdRef = useRef(0);
  const isCancellingRef = useRef(false);

  const scheduleUrlRevocation = useCallback((url: string, delayMs = 10_000) => {
    const timer = window.setTimeout(() => {
      pendingDownloadsRef.current.delete(url);
      URL.revokeObjectURL(url);
    }, delayMs);
    pendingDownloadsRef.current.set(url, timer);
  }, []);

  const commitItems = useCallback((next: BatchQueueItem[]) => {
    itemsRef.current = next;
    if (mountedRef.current) {
      setItems(next);
    }
  }, []);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    mountedRef.current = true;
    const pendingDownloads = pendingDownloadsRef.current;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      for (const [url, timer] of pendingDownloads.entries()) {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      pendingDownloads.clear();
      if (zipTimerRef.current) {
        window.clearTimeout(zipTimerRef.current);
        zipTimerRef.current = null;
      }
    };
  }, []);

  const summary = useMemo(() => computeBatchSummary(items), [items]);

  const addFilesToQueue = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      const incoming = Array.from(fileList);
      const maxFiles = uploadConfig.maxFiles;
      const currentCount = itemsRef.current.length;
      if (maxFiles !== undefined && currentCount + incoming.length > maxFiles) {
        setBatchError(
          `Batch limit: a maximum of ${maxFiles} files can be queued at once.`
        );
        return;
      }
      setBatchError(null);
      const newItems = createBatchQueueItems(incoming, uploadConfig);
      commitItems([...itemsRef.current, ...newItems]);
    },
    [uploadConfig, commitItems]
  );

  const startQueue = async (queueToRun: readonly BatchQueueItem[]) => {
    if (isRunningRef.current || isCancellingRef.current) {
      return;
    }
    if (validateBeforeStart) {
      const validationMsg = validateBeforeStart();
      if (validationMsg) {
        setBatchError(validationMsg);
        return;
      }
    }

    setBatchError(null);
    setIsPaused(false);
    isPausedRef.current = false;
    isCancellingRef.current = false;
    setIsCancelling(false);
    isRunningRef.current = true;
    setIsRunning(true);
    onRunningChange?.(true);

    const runId = ++runIdRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const updated = await runBatchQueue(queueToRun, processFile, {
        concurrency,
        signal: controller.signal,
        isPaused: () => isPausedRef.current,
        onItemsChange: (nextItems) => {
          if (!mountedRef.current || runIdRef.current !== runId) return;
          commitItems(nextItems);
        },
      });
      if (mountedRef.current && runIdRef.current === runId) {
        commitItems(updated);
      }
    } catch (err) {
      if (mountedRef.current && runIdRef.current === runId) {
        setBatchError(
          getErrorMessage(err, `Batch ${toolName} encountered an error.`)
        );
      }
    } finally {
      if (runIdRef.current === runId) {
        isRunningRef.current = false;
        isCancellingRef.current = false;
        if (mountedRef.current) {
          setIsRunning(false);
          setIsCancelling(false);
        }
        abortControllerRef.current = null;
        onRunningChange?.(false);
      }
    }
  };

  const handleStart = () => {
    void startQueue(itemsRef.current);
  };

  const handlePause = () => {
    setIsPaused(true);
    isPausedRef.current = true;
  };

  const handleResume = () => {
    setIsPaused(false);
    isPausedRef.current = false;
    void startQueue(itemsRef.current);
  };

  const handleCancel = () => {
    if (!isRunningRef.current) return;
    setIsPaused(false);
    isPausedRef.current = false;
    isCancellingRef.current = true;
    if (mountedRef.current) {
      setIsCancelling(true);
    }
    abortControllerRef.current?.abort();
  };

  const handleRetryFailed = () => {
    if (isRunningRef.current) return;
    const reset = resetFailedItemsForRetry(itemsRef.current);
    commitItems(reset);
    void startQueue(reset);
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleClearAll = () => {
    if (isRunningRef.current) return;
    abortControllerRef.current?.abort();
    isRunningRef.current = false;
    setIsRunning(false);
    setIsPaused(false);
    setIsCancelling(false);
    commitItems([]);
    setBatchError(null);
    setZipProgress(null);
  };

  const triggerSingleDownload = (item: BatchQueueItem) => {
    if (!item.output) return;
    const url = URL.createObjectURL(item.output.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = sanitizeDownloadFilename(
      item.outputFilename ?? item.output.filename
    );
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    scheduleUrlRevocation(url, 10_000);
  };

  const handleDownloadZip = async () => {
    if (zipTimerRef.current) return;
    if (isRunningRef.current || isCancellingRef.current) return;
    setBatchError(null);
    setZipProgress(5);
    try {
      const archive = await buildBatchZipArchive(
        itemsRef.current,
        zipBaseName,
        (pct) => setZipProgress(pct)
      );
      const url = URL.createObjectURL(archive.zipResult.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = sanitizeDownloadFilename(archive.zipResult.filename);
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      scheduleUrlRevocation(url, 10_000);
    } catch (err) {
      setBatchError(getErrorMessage(err, "Failed to build ZIP archive."));
    } finally {
      zipTimerRef.current = window.setTimeout(() => {
        zipTimerRef.current = null;
        if (mountedRef.current) setZipProgress(null);
      }, 600);
    }
  };

  const acceptAttr = [
    ...uploadConfig.acceptMimeTypes,
    ...uploadConfig.acceptExtensions,
  ].join(",");

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Batch Mode ({toolName}): All {items.length > 0 ? `${items.length} ` : ""}files are processed locally in your browser (concurrency {concurrency}) and packaged into a ZIP without any server uploads.
        </span>
      </div>

      {/* Multi-file Dropzone */}
      <div
        role="button"
        tabIndex={isRunning || isCancelling ? -1 : 0}
        aria-label={`Select multiple files for batch ${toolName}`}
        aria-disabled={isRunning || isCancelling}
        onClick={() => {
          if (isRunning || isCancelling) return;
          fileInputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault();
          dragDepthRef.current += 1;
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragDepthRef.current = 0;
          setIsDragging(false);
          if (isRunning || isCancelling) return;
          addFilesToQueue(e.dataTransfer.files);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isDragging
            ? "border-primary bg-primary/10 ring-2 ring-primary/20"
            : isRunning || isCancelling
              ? "cursor-not-allowed border-border bg-muted/10 opacity-60"
              : "border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/30"
        )}
      >
        <Upload className="h-7 w-7 text-primary" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">
          Drop multiple files here or click to add to batch queue
        </p>
        <p className="text-xs text-muted-foreground">
          {uploadConfig.inputGuidance} • Multiple files supported
        </p>
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          tabIndex={-1}
          aria-label={`Select multiple files for batch ${toolName}`}
          multiple
          accept={acceptAttr}
          onChange={(e) => {
            addFilesToQueue(e.target.files);
            e.target.value = "";
          }}
          className="sr-only"
        />
      </div>

      {renderOptionsPanel && (
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          {renderOptionsPanel(isRunning)}
        </div>
      )}

      {batchError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{batchError}</span>
        </div>
      )}

      {/* Batch Controls & Progress */}
      {items.length > 0 && (
        <div className="space-y-4">
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-4"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm" aria-live="polite">
              <span className="font-semibold text-foreground">
                Total: {summary.total}
              </span>
              <span className="text-muted-foreground">
                Queued: {summary.queued}
              </span>
              <span className="text-blue-700 dark:text-blue-300">
                Processing: {summary.processing}
              </span>
              <span className="text-emerald-700 dark:text-emerald-300">
                Completed: {summary.completed}
              </span>
              {summary.failed > 0 && (
                <span className="text-destructive">
                  Failed: {summary.failed}
                </span>
              )}
              {summary.cancelled > 0 && (
                <span className="text-amber-700 dark:text-amber-300">
                  Cancelled: {summary.cancelled}
                </span>
              )}
              {isCancelling && (
                <span className="text-amber-700 dark:text-amber-300">
                  Cancelling...
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isRunning && !isCancelling && summary.queued > 0 && (
                <button
                  type="button"
                  onClick={handleStart}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95 sm:text-sm"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {isPaused ? "Resume Batch" : "Start Batch"}
                </button>
              )}

              {isRunning && !isPaused && !isCancelling && (
                <button
                  type="button"
                  onClick={handlePause}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted sm:text-sm"
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </button>
              )}

              {isPaused && !isRunning && !isCancelling && (
                <button
                  type="button"
                  onClick={handleResume}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground sm:text-sm"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Resume
                </button>
              )}

              {isRunning && (
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={isCancelling}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs font-medium text-destructive hover:bg-destructive/15 sm:text-sm"
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  {isCancelling ? "Cancelling..." : "Cancel"}
                </button>
              )}

              {!isRunning && !isCancelling && (summary.failed > 0 || summary.cancelled > 0) && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-500/20 dark:text-amber-200 sm:text-sm"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry Failed
                </button>
              )}

              {summary.completed > 0 && !isRunning && !isCancelling && (
                <button
                  type="button"
                  onClick={() => void handleDownloadZip()}
                  disabled={zipProgress !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60 sm:text-sm"
                >
                  {zipProgress !== null ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      Zipping ({zipProgress}%)...
                    </>
                  ) : (
                    <>
                      <FolderArchive className="h-3.5 w-3.5" aria-hidden="true" />
                      Download All as ZIP ({summary.completed})
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleClearAll}
                disabled={isRunning || isCancelling}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:text-sm"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            </div>
          </div>

          {/* Overall Progress */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Overall Batch Progress</span>
              <span>{summary.overallPercent}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Overall batch progress"
              aria-valuenow={summary.overallPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                style={{ width: `${summary.overallPercent}%` }}
              />
            </div>
          </div>

          {/* Queue List */}
          <ul
            aria-label="Batch file queue"
            className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-background"
          >
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="max-w-full truncate text-sm font-medium text-foreground">
                      {item.sourceFilename}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      ({formatFileSize(item.sizeBytes)})
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                        item.status === "completed" &&
                          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                        item.status === "processing" &&
                          "bg-blue-500/15 text-blue-700 dark:text-blue-300",
                        item.status === "failed" &&
                          "bg-destructive/15 text-destructive",
                        item.status === "cancelled" &&
                          "bg-amber-500/15 text-amber-700 dark:text-amber-300",
                        item.status === "queued" &&
                          "bg-muted text-muted-foreground"
                      )}
                    >
                      {item.status === "completed" && (
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      )}
                      {item.status === "processing" && (
                        <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                      )}
                      {item.status}
                    </span>
                  </div>

                  {item.status === "processing" && (
                    <div
                      role="progressbar"
                      aria-label={`Progress for ${item.sourceFilename}`}
                      aria-valuenow={item.progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted"
                    >
                      <div
                        className={cn(
                          "h-full bg-blue-600 transition-all motion-reduce:transition-none",
                          item.progress <= 0 && "w-1/3 animate-pulse motion-reduce:animate-none"
                        )}
                        style={item.progress > 0 ? { width: `${item.progress}%` } : undefined}
                      />
                    </div>
                  )}

                  {item.error && (
                    <p role="alert" className="text-xs text-destructive">
                      {item.error}
                    </p>
                  )}

                  {item.outputFilename && (
                    <p className="text-xs text-muted-foreground">
                      Output: {item.outputFilename}
                      {item.output
                        ? ` (${formatFileSize(item.output.blob.size)})`
                        : ""}
                    </p>
                  )}

                  {item.note && (
                    <p
                      className={
                        item.status === "completed"
                          ? "text-xs text-emerald-700 dark:text-emerald-300"
                          : "text-xs text-amber-700 dark:text-amber-300"
                      }
                    >
                      {item.note}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  {item.status === "completed" && item.output && (
                    <button
                      type="button"
                      onClick={() => triggerSingleDownload(item)}
                      aria-label={`Download ${item.outputFilename ?? item.sourceFilename}`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Save
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(item.id)}
                    disabled={isRunning || isCancelling || item.status === "processing"}
                    aria-label={`Remove ${item.sourceFilename} from queue`}
                    className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {items.length === 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Archive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Add one or more files above to process them together and download a
            single ZIP archive with a manifest.
          </span>
        </div>
      )}
    </div>
  );
}

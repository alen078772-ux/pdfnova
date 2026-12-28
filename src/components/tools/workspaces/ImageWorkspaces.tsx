"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Play, RotateCcw } from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import {
  convertImageFiles,
  type ConvertImageFormat,
} from "@/lib/processors/image/image-converter";
import {
  assertResizeTargetReached,
  resizeImageToKb,
  validateResizeImageKbOptions,
  type ResizeImageFormat,
  type ResizeImageKbOptions,
  type ResizeImageKbResult,
} from "@/lib/processors/image/resize-image-kb";
import { decodeImageFile } from "@/lib/processors/shared/canvas";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface ImageWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const KB_PRESETS = [20, 50, 100, 200, 500] as const;

function useBlobPreviewUrl(blob: Blob | null): string | null {
  const [entry, setEntry] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    if (!blob) {
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    const frameId = requestAnimationFrame(() => {
      setEntry({ blob, url: objectUrl });
    });

    return () => {
      cancelAnimationFrame(frameId);
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  return blob && entry?.blob === blob ? entry.url : null;
}

export function ResizeImageKbWorkspace({
  toolName,
  uploadConfig,
}: ImageWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [originalDims, setOriginalDims] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const [targetValue, setTargetValue] = useState(50);
  const [sizeUnit, setSizeUnit] = useState<"KB" | "MB">("KB");
  const [outputFormat, setOutputFormat] =
    useState<ResizeImageFormat>("image/jpeg");
  const [customWidth, setCustomWidth] = useState<string>("");
  const [customHeight, setCustomHeight] = useState<string>("");
  const [preserveAspect, setPreserveAspect] = useState(true);
  const [maxQuality, setMaxQuality] = useState(0.95);

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] = useState<ResizeImageKbResult | null>(
    null
  );

  const sourceFile = selectedFiles[0]?.file ?? null;
  const beforePreview = useBlobPreviewUrl(sourceFile);
  const afterPreview = useBlobPreviewUrl(lastResult?.blob ?? null);

  useEffect(() => {
    if (!sourceFile) {
      return;
    }

    let cancelled = false;
    decodeImageFile(sourceFile)
      .then((decoded) => {
        if (!cancelled) {
          setOriginalDims({ width: decoded.width, height: decoded.height });
          setCustomWidth(String(decoded.width));
          setCustomHeight(String(decoded.height));
        }
        decoded.release();
      })
      .catch(() => {
        if (!cancelled) {
          setOriginalDims(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sourceFile]);

  const isProcessing = processingState === "processing";
  const targetKb = sizeUnit === "MB" ? targetValue * 1024 : targetValue;

  const singleFileConfig: ToolUploadConfig = {
    ...uploadConfig,
    multiple: false,
    inputGuidance:
      "Accepted formats: JPG, PNG, WebP up to 20 MB. Switch to Batch Queue for multiple files.",
  };

  const buildResizeOptions = (
    signal?: AbortSignal,
    onProgress?: (percent: number) => void
  ): ResizeImageKbOptions => {
    const parsedW = Number(customWidth);
    const parsedH = Number(customHeight);
    return {
      targetKb,
      outputFormat,
      targetWidth:
        Number.isFinite(parsedW) && parsedW > 0 ? parsedW : undefined,
      targetHeight:
        Number.isFinite(parsedH) && parsedH > 0 ? parsedH : undefined,
      maxQuality,
      preserveAspect,
      signal,
      onProgress,
    };
  };

  const validateBatchSettings = (): string | null => {
    try {
      validateResizeImageKbOptions({ targetKb, outputFormat, maxQuality });
    } catch (error) {
      return getErrorMessage(error, "Invalid resize settings.");
    }
    for (const [label, raw] of [
      ["Max width", customWidth],
      ["Max height", customHeight],
    ] as const) {
      if (raw.trim() === "") continue;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 8000) {
        return `${label} must be a number between 1 and 8000 px.`;
      }
    }
    return null;
  };

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setLastResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    if (nextFiles.length === 0) {
      setOriginalDims(null);
      setCustomWidth("");
      setCustomHeight("");
    }
  };

  const handleWidthChange = (raw: string) => {
    setCustomWidth(raw);
    if (preserveAspect && originalDims && originalDims.width > 0) {
      const w = Number(raw);
      if (Number.isFinite(w) && w > 0) {
        setCustomHeight(
          String(Math.max(1, Math.round((w * originalDims.height) / originalDims.width)))
        );
      }
    }
  };

  const handleHeightChange = (raw: string) => {
    setCustomHeight(raw);
    if (preserveAspect && originalDims && originalDims.height > 0) {
      const h = Number(raw);
      if (Number.isFinite(h) && h > 0) {
        setCustomWidth(
          String(Math.max(1, Math.round((h * originalDims.width) / originalDims.height)))
        );
      }
    }
  };

  const handleReset = () => {
    if (isProcessing) {
      return;
    }
    handleFilesChange([]);
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }

    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Compressing ${sourceFile.name} locally...`);

    try {
      const output = await resizeImageToKb(
        sourceFile,
        buildResizeOptions()
      );
      setLastResult(output);
      if (output.targetReached) {
        setProcessingState("success");
        setStatusMessage(
          `Ready: ${output.filename} (${formatFileSize(output.actualBytes)})`
        );
      } else {
        setProcessingState("error");
        setStatusMessage(
          `Target not reached: output is ${formatFileSize(output.actualBytes)} (target ${formatFileSize(output.targetBytes)}).`
        );
      }
    } catch (error) {
      setLastResult(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to process ${toolName}.`)
      );
    }
  };

  const renderSettings = (disabled: boolean) => (
      <div className="space-y-4 rounded-xl border border-border bg-background p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Quick presets:
          </span>
          {KB_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={disabled}
              onClick={() => {
                setSizeUnit("KB");
                setTargetValue(preset);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                sizeUnit === "KB" && targetValue === preset
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-foreground hover:bg-secondary"
              }`}
            >
              {preset} KB
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5">
            <label
              htmlFor="resize-target-kb"
              className="text-sm font-medium text-foreground"
            >
              Target Size
            </label>
            <div className="flex gap-2">
              <input
                id="resize-target-kb"
                type="number"
                step="any"
                min={sizeUnit === "KB" ? 5 : 0.05}
                value={targetValue}
                disabled={disabled}
                onChange={(e) => setTargetValue(Number(e.target.value) || 50)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <select
                aria-label="Target size unit"
                value={sizeUnit}
                disabled={disabled}
                onChange={(e) => setSizeUnit(e.target.value as "KB" | "MB")}
                className="h-10 w-24 shrink-0 rounded-lg border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="KB">KB</option>
                <option value="MB">MB</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="resize-format"
              className="text-sm font-medium text-foreground"
            >
              Output Format
            </label>
            <select
              id="resize-format"
              value={outputFormat}
              disabled={disabled}
              onChange={(e) =>
                setOutputFormat(e.target.value as ResizeImageFormat)
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="image/jpeg">JPG (Best for exact KB)</option>
              <option value="image/webp">
                WebP (Small size + transparency)
              </option>
              <option value="image/png">
                PNG (Lossless + transparency)
              </option>
            </select>
          </div>

          {outputFormat !== "image/png" ? (
            <div className="space-y-1.5">
              <label
                htmlFor="resize-max-quality"
                className="text-sm font-medium text-foreground"
              >
                Max Quality ({Math.round(maxQuality * 100)}%)
              </label>
              <input
                id="resize-max-quality"
                type="range"
                min={0.3}
                max={0.98}
                step={0.02}
                value={maxQuality}
                disabled={disabled}
                onChange={(e) => setMaxQuality(Number(e.target.value))}
                className="h-10 w-full accent-primary"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="resize-width"
              className="text-sm font-medium text-foreground"
            >
              Max Width (px)
            </label>
            <input
              id="resize-width"
              type="number"
              min={16}
              max={8000}
              value={customWidth}
              disabled={disabled}
              onChange={(e) => handleWidthChange(e.target.value)}
              placeholder="Auto"
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="resize-height"
              className="text-sm font-medium text-foreground"
            >
              Max Height (px)
            </label>
            <input
              id="resize-height"
              type="number"
              min={16}
              max={8000}
              value={customHeight}
              disabled={disabled}
              onChange={(e) => handleHeightChange(e.target.value)}
              placeholder="Auto"
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={preserveAspect}
                disabled={disabled}
                onChange={(e) => setPreserveAspect(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Preserve aspect ratio</span>
            </label>
          </div>
        </div>
      </div>
  );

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
          disabled={isProcessing}
        />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-resized-images"
          uploadConfig={uploadConfig}
          concurrency={1}
          renderOptionsPanel={renderSettings}
          validateBeforeStart={validateBatchSettings}
          processFile={async (file, { signal, reportProgress }) => {
            reportProgress(5);
            const output = await resizeImageToKb(
              file,
              buildResizeOptions(signal, reportProgress)
            );
            assertResizeTargetReached(output);
            reportProgress(100);
            return output;
          }}
        />
      ) : (
        <>
      <FileUploadZone
        config={singleFileConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={isProcessing}
      />

      {sourceFile && originalDims ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground sm:text-sm">
          <span>
            Original size:{" "}
            <strong className="text-foreground">
              {formatFileSize(sourceFile.size)}
            </strong>
          </span>
          <span>
            Dimensions:{" "}
            <strong className="text-foreground">
              {originalDims.width} × {originalDims.height} px
            </strong>
          </span>
        </div>
      ) : null}

{renderSettings(isProcessing)}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleRun}
          disabled={isProcessing || !sourceFile}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isProcessing ? "Compressing..." : "Resize to Target KB"}</span>
        </button>

        {sourceFile || lastResult ? (
          <button
            type="button"
            onClick={handleReset}
            disabled={isProcessing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}

        {lastResult ? (
          <DownloadButton
            result={lastResult}
            label={`Download (${formatFileSize(lastResult.actualBytes)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={processingState} message={statusMessage} />

      {lastResult ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            lastResult.targetReached
              ? "border-success/30 bg-success/10 text-success"
              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}
        >
          {lastResult.targetReached ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
          )}
          <span>{lastResult.note}</span>
        </div>
      ) : null}

      {(beforePreview || afterPreview) ? (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
          <div className="space-y-2 text-center">
            <p className="text-xs font-semibold text-muted-foreground">
              Before ({sourceFile ? formatFileSize(sourceFile.size) : ""}
              {originalDims
                ? ` • ${originalDims.width}×${originalDims.height}`
                : ""}
              )
            </p>
            {beforePreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={beforePreview}
                alt="Original image preview"
                className="mx-auto max-h-48 rounded-lg border border-border object-contain"
              />
            ) : null}
          </div>

          <div className="space-y-2 text-center">
            <p className="text-xs font-semibold text-muted-foreground">
              {lastResult
                ? `After (${formatFileSize(lastResult.actualBytes)} • ${lastResult.finalWidth}×${lastResult.finalHeight})`
                : "After (Run compression to preview)"}
            </p>
            {afterPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={afterPreview}
                alt="Compressed image preview"
                className="mx-auto max-h-48 rounded-lg border border-border object-contain"
              />
            ) : (
              <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                No output yet
              </div>
            )}
          </div>
        </div>
      ) : null}
        </>
      )}
    </section>
  );
}

export function ImageConverterWorkspace({
  toolName,
  uploadConfig,
}: ImageWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [outputFormat, setOutputFormat] =
    useState<ConvertImageFormat>("image/webp");
  const [quality, setQuality] = useState(0.9);

  const renderControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label
          htmlFor="convert-format"
          className="text-sm font-medium text-foreground"
        >
          Target Format
        </label>
        <select
          id="convert-format"
          value={outputFormat}
          disabled={isProcessing}
          onChange={(e) =>
            setOutputFormat(e.target.value as ConvertImageFormat)
          }
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="image/webp">WebP</option>
          <option value="image/jpeg">JPG / JPEG</option>
          <option value="image/png">PNG (Preserves transparency)</option>
        </select>
      </div>

      {outputFormat !== "image/png" ? (
        <div className="space-y-1.5">
          <label
            htmlFor="convert-quality"
            className="text-sm font-medium text-foreground"
          >
            Quality ({Math.round(quality * 100)}%)
          </label>
          <input
            id="convert-quality"
            type="range"
            min={0.3}
            max={1}
            step={0.05}
            value={quality}
            disabled={isProcessing}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="h-10 w-full accent-primary"
          />
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch toolName={toolName} mode={workMode} onChange={setWorkMode} />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-converted-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderControls}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await convertImageFiles([file], { outputFormat, quality });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Convert Images"
          onProcess={(files) =>
            convertImageFiles(files, { outputFormat, quality })
          }
          renderControls={({ isProcessing }) => renderControls(isProcessing)}
        />
      )}
    </div>
  );
}

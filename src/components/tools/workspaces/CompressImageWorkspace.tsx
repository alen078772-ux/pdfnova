"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Play, RotateCcw } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  compressImage,
  type CompressImageMode,
  type CompressImageResult,
} from "@/lib/processors/image/compress-image";
import type { ImageOutputFormat } from "@/lib/processors/image/image-output";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import {
  useBlobPreviewUrl,
  useImageDimensions,
} from "@/components/tools/workspaces/image-workspace-utils";

const MODE_OPTIONS: readonly { value: CompressImageMode; label: string }[] = [
  { value: "recommended", label: "Recommended" },
  { value: "high-quality", label: "High Quality" },
  { value: "balanced", label: "Balanced" },
  { value: "maximum", label: "Maximum Compression" },
  { value: "custom-quality", label: "Custom Quality" },
  { value: "target-size", label: "Target File Size" },
];

const KB_PRESETS = [20, 50, 100, 200, 500] as const;

export function CompressImageWorkspace({
  toolName,
  uploadConfig,
}: {
  toolName: string;
  uploadConfig: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [mode, setMode] = useState<CompressImageMode>("recommended");
  const [targetKb, setTargetKb] = useState(50);
  const [sizeUnit, setSizeUnit] = useState<"KB" | "MB">("KB");
  const [outputFormat, setOutputFormat] =
    useState<ImageOutputFormat>("image/jpeg");
  const [customQuality, setCustomQuality] = useState(0.8);
  const [maxQuality, setMaxQuality] = useState(0.95);
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] = useState<CompressImageResult | null>(
    null
  );

  const sourceFile = selectedFiles[0]?.file ?? null;
  const originalDims = useImageDimensions(sourceFile);
  const beforePreview = useBlobPreviewUrl(sourceFile);
  const afterPreview = useBlobPreviewUrl(lastResult?.blob ?? null);

  const isProcessing = processingState === "processing";
  const targetKbValue =
    mode === "target-size" && sizeUnit === "MB" ? targetKb * 1024 : targetKb;

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setLastResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  };

  const buildOptions = () => ({
    mode,
    outputFormat,
    customQuality: mode === "custom-quality" ? customQuality : undefined,
    targetKb: mode === "target-size" ? targetKbValue : undefined,
    maxQuality: mode === "target-size" ? maxQuality : undefined,
  });

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Compressing ${sourceFile.name} locally...`);
    try {
      const output = await compressImage(sourceFile, buildOptions());
      setLastResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${formatFileSize(output.outputBytes)})`
      );
    } catch (error) {
      setLastResult(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to process ${toolName}.`)
      );
    }
  };

  const handleReset = () => {
    if (isProcessing) {
      return;
    }
    handleFilesChange([]);
  };

  const renderOptions = (disabled: boolean) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Compression Mode:
        </span>
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => setMode(option.value)}
            aria-pressed={mode === option.value}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              mode === option.value
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:bg-secondary"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label
            htmlFor="compress-format"
            className="text-sm font-medium text-foreground"
          >
            Output Format
          </label>
          <select
            id="compress-format"
            value={outputFormat}
            disabled={disabled}
            onChange={(e) =>
              setOutputFormat(e.target.value as ImageOutputFormat)
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="image/jpeg">
              JPG (Best for exact KB, flattens transparency)
            </option>
            <option value="image/webp">
              WebP (Small size + transparency)
            </option>
            <option value="image/png">PNG (Lossless + transparency)</option>
          </select>
        </div>

        {mode === "custom-quality" ? (
          <div className="space-y-1.5">
            <label
              htmlFor="compress-custom-quality"
              className="text-sm font-medium text-foreground"
            >
              Quality ({Math.round(customQuality * 100)}%)
            </label>
            <input
              id="compress-custom-quality"
              type="range"
              min={0.1}
              max={1}
              step={0.02}
              value={customQuality}
              disabled={disabled || outputFormat === "image/png"}
              onChange={(e) => setCustomQuality(Number(e.target.value))}
              className="h-10 w-full accent-primary"
            />
          </div>
        ) : null}

        {mode === "target-size" ? (
          <>
            <div className="space-y-1.5">
              <label
                htmlFor="compress-target-kb"
                className="text-sm font-medium text-foreground"
              >
                Target Size
              </label>
              <div className="flex gap-2">
                <input
                  id="compress-target-kb"
                  type="number"
                  step="any"
                  min={sizeUnit === "KB" ? 5 : 0.05}
                  value={targetKb}
                  disabled={disabled}
                  onChange={(e) => setTargetKb(Number(e.target.value) || 50)}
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
              <div className="flex flex-wrap gap-1.5 pt-1">
                {KB_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSizeUnit("KB");
                      setTargetKb(preset);
                    }}
                    className="rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-secondary"
                  >
                    {preset} KB
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="compress-max-quality"
                className="text-sm font-medium text-foreground"
              >
                Max Quality ({Math.round(maxQuality * 100)}%)
              </label>
              <input
                id="compress-max-quality"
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
          </>
        ) : null}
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
          zipBaseName="kagojkit-compressed-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderOptions}
          processFile={(file) => compressImage(file, buildOptions())}
        />
      ) : (
        <>
          <FileUploadZone
            config={uploadConfig}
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

          <div className="space-y-4 rounded-xl border border-border bg-background p-4">
            {renderOptions(isProcessing)}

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
                <span>{isProcessing ? "Compressing..." : "Compress Image"}</span>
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
                  label={`Download (${formatFileSize(lastResult.outputBytes)})`}
                />
              ) : null}
            </div>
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
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{lastResult.note}</span>
            </div>
          ) : null}

          {beforePreview || afterPreview ? (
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
                    ? `After (${formatFileSize(lastResult.outputBytes)} • ${lastResult.finalWidth}×${lastResult.finalHeight})`
                    : "After (run compression to preview)"}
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

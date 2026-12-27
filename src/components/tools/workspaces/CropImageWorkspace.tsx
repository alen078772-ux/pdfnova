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
  computeAspectCropRect,
  cropImage,
  type CropImageResult,
  type NormalizedCropRect,
} from "@/lib/processors/image/crop-image";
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

const ASPECT_PRESETS = [
  { label: "Original", value: "original" },
  { label: "1:1", value: "1:1" },
  { label: "3:2", value: "3:2" },
  { label: "2:3", value: "2:3" },
  { label: "4:3", value: "4:3" },
  { label: "3:4", value: "3:4" },
  { label: "5:4", value: "5:4" },
  { label: "4:5", value: "4:5" },
  { label: "16:9", value: "16:9" },
  { label: "9:16", value: "9:16" },
  { label: "Custom", value: "custom" },
] as const;

const FULL_CROP: NormalizedCropRect = { x: 0, y: 0, width: 1, height: 1 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toPercent(value: number): number {
  return Math.round(value * 1000) / 10;
}

function parsePresetAspect(value: string): number | null {
  if (value === "original" || value === "custom") {
    return null;
  }
  const [w, h] = value.split(":").map(Number);
  if (!w || !h || !Number.isFinite(w) || !Number.isFinite(h)) {
    return null;
  }
  return w / h;
}

export function CropImageWorkspace({
  toolName,
  uploadConfig,
}: {
  toolName: string;
  uploadConfig: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [crop, setCrop] = useState<NormalizedCropRect>(FULL_CROP);
  const [aspectKey, setAspectKey] = useState<string>("original");
  const [outputWidth, setOutputWidth] = useState("");
  const [outputHeight, setOutputHeight] = useState("");
  const [preserveAspect, setPreserveAspect] = useState(true);
  const [format, setFormat] = useState<ImageOutputFormat>("image/jpeg");
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] = useState<CropImageResult | null>(null);

  const sourceFile = selectedFiles[0]?.file ?? null;
  const originalDims = useImageDimensions(sourceFile);
  const beforePreview = useBlobPreviewUrl(sourceFile);
  const afterPreview = useBlobPreviewUrl(lastResult?.blob ?? null);
  const isProcessing = processingState === "processing";

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setLastResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    if (nextFiles.length === 0) {
      setCrop(FULL_CROP);
      setAspectKey("original");
      setOutputWidth("");
      setOutputHeight("");
    }
  };

  const updateCropField = (
    field: keyof NormalizedCropRect,
    percentValue: number
  ) => {
    if (!Number.isFinite(percentValue)) {
      return;
    }
    const normalized = clamp(percentValue / 100, 0.01, 1);
    setAspectKey("custom");
    setCrop((previous) => {
      if (field === "width") {
        return {
          ...previous,
          width: clamp(normalized, 0.01, 1 - previous.x),
        };
      }
      if (field === "height") {
        return {
          ...previous,
          height: clamp(normalized, 0.01, 1 - previous.y),
        };
      }
      if (field === "x") {
        return {
          ...previous,
          x: clamp(normalized, 0, 1 - previous.width),
        };
      }
      return {
        ...previous,
        y: clamp(normalized, 0, 1 - previous.height),
      };
    });
  };

  const handleAspectChange = (value: string) => {
    setAspectKey(value);
    if (value === "original") {
      setCrop(FULL_CROP);
      return;
    }
    if (value === "custom") {
      return;
    }
    const ratio = parsePresetAspect(value);
    if (ratio === null) {
      return;
    }
    if (originalDims) {
      setCrop(
        computeAspectCropRect(ratio, originalDims.width, originalDims.height)
      );
    } else {
      setCrop(FULL_CROP);
    }
  };

  const buildOptions = () => {
    const parsedW = Number(outputWidth);
    const parsedH = Number(outputHeight);
    const presetRatio = parsePresetAspect(aspectKey);
    return {
      format,
      crop,
      aspectRatio: presetRatio ?? undefined,
      outputWidth:
        outputWidth.trim() !== "" && Number.isFinite(parsedW) && parsedW > 0
          ? parsedW
          : undefined,
      outputHeight:
        outputHeight.trim() !== "" && Number.isFinite(parsedH) && parsedH > 0
          ? parsedH
          : undefined,
      preserveAspect,
    };
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Cropping ${sourceFile.name} locally...`);
    try {
      const output = await cropImage(sourceFile, buildOptions());
      setLastResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${formatFileSize(output.blob.size)})`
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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label
            htmlFor="crop-aspect"
            className="text-sm font-medium text-foreground"
          >
            Aspect Ratio
          </label>
          <select
            id="crop-aspect"
            value={aspectKey}
            disabled={disabled}
            onChange={(e) => handleAspectChange(e.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {ASPECT_PRESETS.map((preset) => (
              <option key={preset.value} value={preset.value}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="crop-x"
            className="text-sm font-medium text-foreground"
          >
            Crop X ({toPercent(crop.x)}%)
          </label>
          <input
            id="crop-x"
            type="number"
            min={0}
            max={toPercent(1 - crop.width)}
            step={0.1}
            value={toPercent(crop.x)}
            disabled={disabled}
            onChange={(e) => updateCropField("x", Number(e.target.value))}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="crop-y"
            className="text-sm font-medium text-foreground"
          >
            Crop Y ({toPercent(crop.y)}%)
          </label>
          <input
            id="crop-y"
            type="number"
            min={0}
            max={toPercent(1 - crop.height)}
            step={0.1}
            value={toPercent(crop.y)}
            disabled={disabled}
            onChange={(e) => updateCropField("y", Number(e.target.value))}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="crop-width"
            className="text-sm font-medium text-foreground"
          >
            Crop Width ({toPercent(crop.width)}%)
          </label>
          <input
            id="crop-width"
            type="number"
            min={1}
            max={toPercent(1 - crop.x)}
            step={0.1}
            value={toPercent(crop.width)}
            disabled={disabled}
            onChange={(e) => updateCropField("width", Number(e.target.value))}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="crop-height"
            className="text-sm font-medium text-foreground"
          >
            Crop Height ({toPercent(crop.height)}%)
          </label>
          <input
            id="crop-height"
            type="number"
            min={1}
            max={toPercent(1 - crop.y)}
            step={0.1}
            value={toPercent(crop.height)}
            disabled={disabled}
            onChange={(e) => updateCropField("height", Number(e.target.value))}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {originalDims ? (
          <div className="flex items-end pb-1 text-xs text-muted-foreground">
            Selected region ≈{" "}
            {Math.max(1, Math.round(crop.width * originalDims.width))} ×{" "}
            {Math.max(1, Math.round(crop.height * originalDims.height))} px
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="crop-output-w"
            className="text-sm font-medium text-foreground"
          >
            Output Width (px, optional)
          </label>
          <input
            id="crop-output-w"
            type="number"
            min={1}
            value={outputWidth}
            disabled={disabled}
            onChange={(e) => setOutputWidth(e.target.value)}
            placeholder="Auto (cropped size)"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="crop-output-h"
            className="text-sm font-medium text-foreground"
          >
            Output Height (px, optional)
          </label>
          <input
            id="crop-output-h"
            type="number"
            min={1}
            value={outputHeight}
            disabled={disabled}
            onChange={(e) => setOutputHeight(e.target.value)}
            placeholder="Auto (cropped size)"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="crop-format"
            className="text-sm font-medium text-foreground"
          >
            Output Format
          </label>
          <select
            id="crop-format"
            value={format}
            disabled={disabled}
            onChange={(e) => setFormat(e.target.value as ImageOutputFormat)}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="image/jpeg">JPG / JPEG</option>
            <option value="image/png">PNG (preserves transparency)</option>
            <option value="image/webp">WebP</option>
          </select>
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
            <span>Preserve cropped aspect ratio</span>
          </label>
        </div>
      </div>
      {workMode === "batch" ? (
        <p className="text-xs text-muted-foreground">
          Aspect presets are applied to each image individually; custom X/Y/Width/Height
          percentages apply to every file in the queue.
        </p>
      ) : null}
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
          zipBaseName="kagojkit-cropped-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderOptions}
          processFile={(file) => cropImage(file, buildOptions())}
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
                disabled={isProcessing || !sourceFile || !originalDims}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{isProcessing ? "Cropping..." : "Crop Image"}</span>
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
                  label={`Download (${formatFileSize(lastResult.blob.size)})`}
                />
              ) : null}
            </div>
          </div>

          <ProcessingStatus state={processingState} message={statusMessage} />

          {lastResult ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
            >
              {lastResult.dimensionsChanged ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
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
                    ? `After (${formatFileSize(lastResult.blob.size)} • ${lastResult.outputWidth}×${lastResult.outputHeight})`
                    : "After (run crop to preview)"}
                </p>
                {afterPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={afterPreview}
                    alt="Cropped image preview"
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

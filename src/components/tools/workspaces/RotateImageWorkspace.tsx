"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Play, RotateCcw } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  rotateImage,
  type RotateImageResult,
} from "@/lib/processors/image/rotate-image";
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

const ANGLE_PRESETS = [
  { value: 90, label: "90° clockwise" },
  { value: 180, label: "180°" },
  { value: 270, label: "270° clockwise" },
  { value: -90, label: "90° counterclockwise" },
  { value: 0, label: "No rotation" },
] as const;

export function RotateImageWorkspace({
  toolName,
  uploadConfig,
}: {
  toolName: string;
  uploadConfig: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [angle, setAngle] = useState(90);
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const [flipVertical, setFlipVertical] = useState(false);
  const [background, setBackground] = useState("");
  const [outputFormat, setOutputFormat] =
    useState<ImageOutputFormat>("image/jpeg");
  const [quality, setQuality] = useState(0.92);
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] = useState<RotateImageResult | null>(null);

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
  };

  const buildOptions = () => {
    const trimmedBackground = background.trim();
    return {
      outputFormat,
      angle,
      flipHorizontal,
      flipVertical,
      backgroundColor:
        trimmedBackground.length > 0
          ? trimmedBackground.startsWith("#")
            ? trimmedBackground
            : `#${trimmedBackground}`
          : undefined,
      quality,
    };
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Transforming ${sourceFile.name} locally...`);
    try {
      const output = await rotateImage(sourceFile, buildOptions());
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
    setSelectedFiles([]);
    setLastResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    setAngle(90);
    setFlipHorizontal(false);
    setFlipVertical(false);
    setBackground("");
    setOutputFormat("image/jpeg");
    setQuality(0.92);
  };

  const renderOptions = (disabled: boolean) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Quick rotation:
        </span>
        {ANGLE_PRESETS.map((preset) => (
          <button
            key={preset.value}
            type="button"
            disabled={disabled}
            aria-pressed={angle === preset.value}
            onClick={() => setAngle(preset.value)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              angle === preset.value
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:bg-secondary"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label
            htmlFor="rotate-angle"
            className="text-sm font-medium text-foreground"
          >
            Rotation Angle (degrees clockwise)
          </label>
          <input
            id="rotate-angle"
            type="number"
            step={1}
            value={angle}
            disabled={disabled}
            onChange={(e) => {
              const value = Number(e.target.value);
              if (Number.isFinite(value)) {
                setAngle(value);
              }
            }}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="rotate-format"
            className="text-sm font-medium text-foreground"
          >
            Output Format
          </label>
          <select
            id="rotate-format"
            value={outputFormat}
            disabled={disabled}
            onChange={(e) =>
              setOutputFormat(e.target.value as ImageOutputFormat)
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="image/jpeg">JPG / JPEG</option>
            <option value="image/png">PNG (preserves transparency)</option>
            <option value="image/webp">WebP</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="rotate-background"
            className="text-sm font-medium text-foreground"
          >
            Background Color (hex, optional)
          </label>
          <input
            id="rotate-background"
            value={background}
            disabled={disabled}
            onChange={(e) => setBackground(e.target.value)}
            placeholder="FFFFFF or leave blank"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {outputFormat !== "image/png" ? (
          <div className="space-y-1.5">
            <label
              htmlFor="rotate-quality"
              className="text-sm font-medium text-foreground"
            >
              Quality ({Math.round(quality * 100)}%)
            </label>
            <input
              id="rotate-quality"
              type="range"
              min={0.3}
              max={1}
              step={0.02}
              value={quality}
              disabled={disabled}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="h-10 w-full accent-primary"
            />
          </div>
        ) : null}

        <div className="flex items-end gap-6 pb-2">
          <label className="inline-flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={flipHorizontal}
              disabled={disabled}
              onChange={(e) => setFlipHorizontal(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Flip horizontal</span>
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={flipVertical}
              disabled={disabled}
              onChange={(e) => setFlipVertical(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Flip vertical</span>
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
          zipBaseName="kagojkit-rotated-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderOptions}
          processFile={(file) => rotateImage(file, buildOptions())}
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
                <span>{isProcessing ? "Processing..." : "Rotate Image"}</span>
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
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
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
                    : "After (run transform to preview)"}
                </p>
                {afterPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={afterPreview}
                    alt="Transformed image preview"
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

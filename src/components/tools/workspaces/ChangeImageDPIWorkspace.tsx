"use client";

import { useEffect, useState } from "react";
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
  changeImageDPI,
  DPI_PRESETS,
  extractDPIMetadata,
  validateTargetDPI,
  type ChangeImageDPIResult,
  type ChangeImageDPIOptions,
  type DPIMetadata,
} from "@/lib/processors/image/change-image-dpi";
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

type TargetUnits = NonNullable<ChangeImageDPIOptions["units"]>;

const UNIT_OPTIONS: readonly { value: TargetUnits; label: string }[] = [
  { value: "inches", label: "Inches" },
  { value: "millimeters", label: "Millimeters" },
  { value: "centimeters", label: "Centimeters" },
];

export function ChangeImageDPIWorkspace({
  toolName,
  uploadConfig,
}: {
  toolName: string;
  uploadConfig: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [mode, setMode] = useState<ChangeImageDPIOptions["mode"]>(
    "change-resolution"
  );
  const [targetDPI, setTargetDPI] = useState(300);
  const [unit, setUnit] = useState<TargetUnits>("inches");
  const [targetWidth, setTargetWidth] = useState("6");
  const [targetHeight, setTargetHeight] = useState("4");
  const [outputFormat, setOutputFormat] =
    useState<ImageOutputFormat>("image/jpeg");
  const [quality, setQuality] = useState(0.92);
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");

  const [dpiEntry, setDpiEntry] = useState<{
    file: File;
    hasDPI: boolean;
    dpi: DPIMetadata | null;
  } | null>(null);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] =
    useState<ChangeImageDPIResult | null>(null);

  const sourceFile = selectedFiles[0]?.file ?? null;
  const originalDims = useImageDimensions(sourceFile);
  const beforePreview = useBlobPreviewUrl(sourceFile);
  const afterPreview = useBlobPreviewUrl(lastResult?.blob ?? null);
  const isProcessing = processingState === "processing";
  const originalDpiInfo =
    sourceFile && dpiEntry?.file === sourceFile ? dpiEntry : null;

  useEffect(() => {
    if (!sourceFile) {
      return;
    }
    let cancelled = false;
    extractDPIMetadata(sourceFile)
      .then((result) => {
        if (!cancelled) {
          setDpiEntry({
            file: sourceFile,
            hasDPI: result.hasDPI,
            dpi: result.dpi,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDpiEntry({ file: sourceFile, hasDPI: false, dpi: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sourceFile]);

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setLastResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  };

  const buildOptions = () => {
    const parsedWidth = Number(targetWidth);
    const parsedHeight = Number(targetHeight);
    return {
      mode,
      targetDPI,
      targetWidthIn:
        mode === "resample" && Number.isFinite(parsedWidth)
          ? parsedWidth
          : undefined,
      targetHeightIn:
        mode === "resample" && Number.isFinite(parsedHeight)
          ? parsedHeight
          : undefined,
      units: unit,
      outputFormat,
      quality,
    };
  };

  const validateOptions = (): string | null => {
    try {
      validateTargetDPI(targetDPI);
    } catch (error) {
      return getErrorMessage(error, "Invalid target DPI.");
    }
    if (mode === "resample") {
      const w = Number(targetWidth);
      const h = Number(targetHeight);
      if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) {
        return "Target width and height must be positive numbers for resample mode.";
      }
    }
    return null;
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Adjusting DPI for ${sourceFile.name} locally...`);
    try {
      const output = await changeImageDPI(sourceFile, buildOptions());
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
    setDpiEntry(null);
    setMode("change-resolution");
    setTargetDPI(300);
    setUnit("inches");
    setTargetWidth("6");
    setTargetHeight("4");
    setOutputFormat("image/jpeg");
    setQuality(0.92);
  };

  const renderOptions = (disabled: boolean) => (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5 sm:col-span-2">
          <label
            htmlFor="dpi-mode"
            className="text-sm font-medium text-foreground"
          >
            DPI Mode
          </label>
          <select
            id="dpi-mode"
            value={mode}
            disabled={disabled}
            onChange={(e) =>
              setMode(e.target.value as ChangeImageDPIOptions["mode"])
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="change-resolution">
              Change resolution metadata (keep pixel dimensions)
            </option>
            <option value="resample">
              Resample pixels to a print size at the chosen DPI
            </option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="dpi-target"
            className="text-sm font-medium text-foreground"
          >
            Target DPI
          </label>
          <input
            id="dpi-target"
            type="number"
            min={1}
            max={10000}
            value={targetDPI}
            disabled={disabled}
            onChange={(e) => setTargetDPI(Number(e.target.value) || 300)}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <div className="flex flex-wrap gap-1.5 pt-1">
            {DPI_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={disabled}
                onClick={() => setTargetDPI(preset)}
                aria-pressed={targetDPI === preset}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                  targetDPI === preset
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-foreground hover:bg-secondary"
                }`}
              >
                {preset} DPI
              </button>
            ))}
          </div>
        </div>

        {mode === "resample" ? (
          <>
            <div className="space-y-1.5">
              <label
                htmlFor="dpi-width"
                className="text-sm font-medium text-foreground"
              >
                Print Width
              </label>
              <input
                id="dpi-width"
                type="number"
                min={0.01}
                step="any"
                value={targetWidth}
                disabled={disabled}
                onChange={(e) => setTargetWidth(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dpi-height"
                className="text-sm font-medium text-foreground"
              >
                Print Height
              </label>
              <input
                id="dpi-height"
                type="number"
                min={0.01}
                step="any"
                value={targetHeight}
                disabled={disabled}
                onChange={(e) => setTargetHeight(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dpi-units"
                className="text-sm font-medium text-foreground"
              >
                Print Size Units
              </label>
              <select
                id="dpi-units"
                value={unit}
                disabled={disabled}
                onChange={(e) => setUnit(e.target.value as TargetUnits)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {UNIT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="dpi-format"
            className="text-sm font-medium text-foreground"
          >
            Output Format
          </label>
          <select
            id="dpi-format"
            value={outputFormat}
            disabled={disabled}
            onChange={(e) =>
              setOutputFormat(e.target.value as ImageOutputFormat)
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="image/jpeg">JPG / JPEG</option>
            <option value="image/png">PNG</option>
            <option value="image/webp">WebP</option>
          </select>
        </div>

        {outputFormat !== "image/png" ? (
          <div className="space-y-1.5">
            <label
              htmlFor="dpi-quality"
              className="text-sm font-medium text-foreground"
            >
              Quality ({Math.round(quality * 100)}%)
            </label>
            <input
              id="dpi-quality"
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
      </div>

      <p className="text-xs text-muted-foreground">
        {mode === "change-resolution"
          ? "Pixel dimensions stay exactly the same. The target DPI is written into the image's JFIF / pHYs / EXIF metadata (losslessly when the output format matches the source). WebP stores DPI in EXIF; some print apps ignore it."
          : "Pixels are resampled to match the requested print size at the target DPI, then the matching DPI metadata is written. Upscaling does not add detail."}
      </p>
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
          zipBaseName="kagojkit-dpi-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderOptions}
          validateBeforeStart={validateOptions}
          processFile={(file) => changeImageDPI(file, buildOptions())}
        />
      ) : (
        <>
          <FileUploadZone
            config={uploadConfig}
            files={selectedFiles}
            onFilesChange={handleFilesChange}
            disabled={isProcessing}
          />

          {sourceFile ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground sm:text-sm">
              <span>
                Original size:{" "}
                <strong className="text-foreground">
                  {formatFileSize(sourceFile.size)}
                </strong>
              </span>
              {originalDims ? (
                <span>
                  Dimensions:{" "}
                  <strong className="text-foreground">
                    {originalDims.width} × {originalDims.height} px
                  </strong>
                </span>
              ) : null}
              {originalDpiInfo ? (
                <span>
                  Embedded DPI:{" "}
                  <strong className="text-foreground">
                    {originalDpiInfo.hasDPI && originalDpiInfo.dpi
                      ? `${originalDpiInfo.dpi.dpiX} × ${originalDpiInfo.dpi.dpiY}`
                      : "None (assumed 72)"}
                  </strong>
                </span>
              ) : null}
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
                <span>{isProcessing ? "Adjusting DPI..." : "Change DPI"}</span>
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
                    ? `After (${formatFileSize(lastResult.blob.size)} • ${lastResult.outputWidth}×${lastResult.outputHeight}, ${lastResult.outputDPI.dpiX} DPI)`
                    : "After (run DPI change to preview)"}
                </p>
                {afterPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={afterPreview}
                    alt="DPI-adjusted image preview"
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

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
  watermarkImage,
  type WatermarkImageResult,
  type WatermarkPlacement,
  type WatermarkType,
} from "@/lib/processors/image/watermark-image";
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

const PLACEMENT_OPTIONS: readonly { value: WatermarkPlacement; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-center", label: "Top center" },
  { value: "top-right", label: "Top right" },
  { value: "center-left", label: "Center left" },
  { value: "center", label: "Center" },
  { value: "center-right", label: "Center right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-center", label: "Bottom center" },
  { value: "bottom-right", label: "Bottom right" },
];

export function WatermarkImageWorkspace({
  toolName,
  uploadConfig,
}: {
  toolName: string;
  uploadConfig: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [watermarkType, setWatermarkType] = useState<WatermarkType>("text");
  const [text, setText] = useState("KagojKit");
  const [fontSize, setFontSize] = useState(48);
  const [color, setColor] = useState("#ffffff");
  const [logo, setLogo] = useState<File | null>(null);
  const [logoWidth, setLogoWidth] = useState(160);
  const [placement, setPlacement] =
    useState<WatermarkPlacement>("bottom-right");
  const [opacity, setOpacity] = useState(0.5);
  const [rotation, setRotation] = useState(-30);
  const [margin, setMargin] = useState(24);
  const [tile, setTile] = useState(false);
  const [outputFormat, setOutputFormat] =
    useState<ImageOutputFormat>("image/jpeg");
  const [quality, setQuality] = useState(0.92);
  const [logoInputKey, setLogoInputKey] = useState(0);
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] =
    useState<WatermarkImageResult | null>(null);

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

  const buildOptions = () => ({
    type: watermarkType,
    outputFormat,
    placement,
    opacity,
    rotation,
    margin,
    tile,
    quality,
    text,
    fontSize,
    color,
    logo: watermarkType === "image" ? logo : null,
    logoWidth,
  });

  const validateOptions = (): string | null => {
    if (watermarkType === "text" && text.trim().length === 0) {
      return "Enter watermark text before processing.";
    }
    if (watermarkType === "image" && !logo) {
      return "Select a logo image for an image watermark.";
    }
    return null;
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    const validationMessage = validateOptions();
    if (validationMessage) {
      setLastResult(null);
      setProcessingState("error");
      setStatusMessage(validationMessage);
      return;
    }
    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Adding watermark to ${sourceFile.name} locally...`);
    try {
      const output = await watermarkImage(sourceFile, buildOptions());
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
    setWatermarkType("text");
    setText("KagojKit");
    setFontSize(48);
    setColor("#ffffff");
    setLogo(null);
    setLogoWidth(160);
    setPlacement("bottom-right");
    setOpacity(0.5);
    setRotation(-30);
    setMargin(24);
    setTile(false);
    setOutputFormat("image/jpeg");
    setQuality(0.92);
    setLogoInputKey((key) => key + 1);
  };

  const renderOptions = (disabled: boolean) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Watermark type:
        </span>
        {(["text", "image"] as const).map((type) => (
          <button
            key={type}
            type="button"
            disabled={disabled}
            aria-pressed={watermarkType === type}
            onClick={() => setWatermarkType(type)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              watermarkType === type
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-foreground hover:bg-secondary"
            }`}
          >
            {type === "text" ? "Text watermark" : "Image / Logo watermark"}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {watermarkType === "text" ? (
          <>
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="watermark-text"
                className="text-sm font-medium text-foreground"
              >
                Watermark Text
              </label>
              <input
                id="watermark-text"
                type="text"
                maxLength={200}
                value={text}
                disabled={disabled}
                onChange={(e) => setText(e.target.value)}
                placeholder="Enter watermark text"
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="watermark-font-size"
                className="text-sm font-medium text-foreground"
              >
                Font Size ({fontSize}px)
              </label>
              <input
                id="watermark-font-size"
                type="number"
                min={8}
                max={400}
                value={fontSize}
                disabled={disabled}
                onChange={(e) => setFontSize(Number(e.target.value) || 48)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="watermark-color"
                className="text-sm font-medium text-foreground"
              >
                Text Color
              </label>
              <div className="flex gap-2">
                <input
                  type="color"
                  aria-label="Pick text color"
                  value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : "#ffffff"}
                  disabled={disabled}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-input bg-card p-1"
                />
                <input
                  id="watermark-color"
                  value={color}
                  disabled={disabled}
                  onChange={(e) => setColor(e.target.value)}
                  placeholder="#ffffff"
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="watermark-logo"
                className="text-sm font-medium text-foreground"
              >
                Logo Image (PNG, JPG, or WebP)
              </label>
              <input
                key={logoInputKey}
                id="watermark-logo"
                type="file"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                disabled={disabled}
                onChange={(e) => setLogo(e.target.files?.[0] ?? null)}
                className="block w-full cursor-pointer rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-xs file:font-medium file:text-foreground"
              />
              <p className="text-xs text-muted-foreground">
                {logo
                  ? `Selected logo: ${logo.name} (${formatFileSize(logo.size)})`
                  : "Choose a logo image to overlay. It never leaves your browser."}
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="watermark-logo-width"
                className="text-sm font-medium text-foreground"
              >
                Logo Width (px)
              </label>
              <input
                id="watermark-logo-width"
                type="number"
                min={16}
                max={4000}
                value={logoWidth}
                disabled={disabled}
                onChange={(e) => setLogoWidth(Number(e.target.value) || 160)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="watermark-placement"
            className="text-sm font-medium text-foreground"
          >
            Placement
          </label>
          <select
            id="watermark-placement"
            value={placement}
            disabled={disabled || tile}
            onChange={(e) => setPlacement(e.target.value as WatermarkPlacement)}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {PLACEMENT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="watermark-opacity"
            className="text-sm font-medium text-foreground"
          >
            Opacity ({Math.round(opacity * 100)}%)
          </label>
          <input
            id="watermark-opacity"
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            value={opacity}
            disabled={disabled}
            onChange={(e) => setOpacity(Number(e.target.value))}
            className="h-10 w-full accent-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="watermark-rotation"
            className="text-sm font-medium text-foreground"
          >
            Rotation ({rotation}°)
          </label>
          <input
            id="watermark-rotation"
            type="number"
            min={-180}
            max={180}
            step={5}
            value={rotation}
            disabled={disabled}
            onChange={(e) => setRotation(Number(e.target.value) || 0)}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="watermark-margin"
            className="text-sm font-medium text-foreground"
          >
            Margin ({margin}px)
          </label>
          <input
            id="watermark-margin"
            type="number"
            min={0}
            max={2000}
            value={margin}
            disabled={disabled}
            onChange={(e) => setMargin(Number(e.target.value) || 0)}
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="watermark-format"
            className="text-sm font-medium text-foreground"
          >
            Output Format
          </label>
          <select
            id="watermark-format"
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

        {outputFormat !== "image/png" ? (
          <div className="space-y-1.5">
            <label
              htmlFor="watermark-quality"
              className="text-sm font-medium text-foreground"
            >
              Quality ({Math.round(quality * 100)}%)
            </label>
            <input
              id="watermark-quality"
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

        <div className="flex items-end pb-2">
          <label className="inline-flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={tile}
              disabled={disabled}
              onChange={(e) => setTile(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Tile watermark across the image</span>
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
          zipBaseName="kagojkit-watermarked-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderOptions}
          validateBeforeStart={validateOptions}
          processFile={(file) => watermarkImage(file, buildOptions())}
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
                <span>{isProcessing ? "Adding watermark..." : "Add Watermark"}</span>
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
                    : "After (run watermark to preview)"}
                </p>
                {afterPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={afterPreview}
                    alt="Watermarked image preview"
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

"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Play, RotateCcw, ShieldCheck } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  inspectImageMetadata,
  removeImageMetadata,
  type ImageMetadataInspection,
  type RemoveImageMetadataResult,
} from "@/lib/processors/image/remove-image-metadata";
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

function detectedLabels(inspection: ImageMetadataInspection): string[] {
  const labels: string[] = [];
  if (inspection.hasExif) labels.push("EXIF");
  if (inspection.hasGps) labels.push("GPS location");
  if (inspection.hasXmp) labels.push("XMP");
  if (inspection.hasIptc) labels.push("IPTC");
  if (inspection.hasIccProfile) labels.push("ICC profile");
  if (inspection.textChunkCount > 0) {
    labels.push(`Text chunks (${inspection.textChunkCount})`);
  }
  if (inspection.hasComment) labels.push("Comments");
  if (inspection.hasEmbeddedThumbnail) labels.push("Embedded thumbnail");
  return labels;
}

export function RemoveImageMetadataWorkspace({
  toolName,
  uploadConfig,
}: {
  toolName: string;
  uploadConfig: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [outputFormat, setOutputFormat] = useState<ImageOutputFormat | "auto">(
    "auto"
  );
  const [quality, setQuality] = useState(0.92);
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [inspectionEntry, setInspectionEntry] = useState<{
    file: File;
    inspection: ImageMetadataInspection;
  } | null>(null);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] =
    useState<RemoveImageMetadataResult | null>(null);

  const sourceFile = selectedFiles[0]?.file ?? null;
  const originalDims = useImageDimensions(sourceFile);
  const beforePreview = useBlobPreviewUrl(sourceFile);
  const afterPreview = useBlobPreviewUrl(lastResult?.blob ?? null);
  const isProcessing = processingState === "processing";
  const inspection =
    sourceFile && inspectionEntry?.file === sourceFile
      ? inspectionEntry.inspection
      : null;

  useEffect(() => {
    if (!sourceFile) {
      return;
    }
    let cancelled = false;
    inspectImageMetadata(sourceFile)
      .then((result) => {
        if (!cancelled) {
          setInspectionEntry({ file: sourceFile, inspection: result });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setInspectionEntry(null);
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

  const buildOptions = () => ({
    outputFormat: outputFormat === "auto" ? undefined : outputFormat,
    quality,
  });

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    setLastResult(null);
    setProcessingState("processing");
    setStatusMessage(`Removing metadata from ${sourceFile.name} locally...`);
    try {
      const output = await removeImageMetadata(sourceFile, buildOptions());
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
    setInspectionEntry(null);
  };

  const labels = inspection ? detectedLabels(inspection) : [];

  const renderOptions = (disabled: boolean) => (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <label
            htmlFor="strip-metadata-format"
            className="text-sm font-medium text-foreground"
          >
            Output Format
          </label>
          <select
            id="strip-metadata-format"
            value={outputFormat}
            disabled={disabled}
            onChange={(e) =>
              setOutputFormat(e.target.value as ImageOutputFormat | "auto")
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="auto">Keep original format</option>
            <option value="image/jpeg">JPG / JPEG</option>
            <option value="image/png">PNG</option>
            <option value="image/webp">WebP</option>
          </select>
        </div>

        {(outputFormat === "image/jpeg" ||
          outputFormat === "image/webp" ||
          outputFormat === "auto") ? (
          <div className="space-y-1.5">
            <label
              htmlFor="strip-metadata-quality"
              className="text-sm font-medium text-foreground"
            >
              Quality ({Math.round(quality * 100)}%)
            </label>
            <input
              id="strip-metadata-quality"
              type="range"
              min={0.3}
              max={1}
              step={0.02}
              value={quality}
              disabled={disabled}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="h-10 w-full accent-primary"
            />
            <p className="text-[11px] text-muted-foreground">
              Applies to JPEG and WebP output; PNG output is lossless.
            </p>
          </div>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground">
        The image is redrawn to a fresh canvas and re-encoded in your browser,
        which removes EXIF, GPS, XMP, IPTC, comments, text chunks, and embedded
        thumbnails from the decoded image. JPEG and WebP output may be lossy
        and ICC color profiles are not carried over, so colors can shift
        slightly. Proprietary metadata outside these containers is not
        separately inspected. Nothing is uploaded.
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
          zipBaseName="kagojkit-metadata-removed-images"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderOptions}
          processFile={(file) => removeImageMetadata(file, buildOptions())}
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
            </div>
          ) : null}

          {sourceFile && inspection ? (
            <div
              role="status"
              className="space-y-2 rounded-xl border border-border bg-background p-4 text-sm"
            >
              <div className="flex items-center gap-2 font-medium text-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>Metadata found locally in this image:</span>
              </div>
              {labels.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {labels.map((label) => (
                    <li
                      key={label}
                      className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
                    >
                      {label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No EXIF, GPS, XMP, IPTC, or text metadata chunks were detected.
                  Re-encoding still writes a freshly generated output file
                  without appended metadata, and may change colors or compression.
                </p>
              )}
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
                <span>{isProcessing ? "Removing..." : "Remove Metadata"}</span>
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
                  Before ({sourceFile ? formatFileSize(sourceFile.size) : ""})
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
                    ? `After (${formatFileSize(lastResult.blob.size)} • ${lastResult.width}×${lastResult.height})`
                    : "After (run removal to preview)"}
                </p>
                {afterPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={afterPreview}
                    alt="Metadata-free image preview"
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

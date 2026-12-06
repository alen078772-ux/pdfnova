"use client";

import { useEffect, useState } from "react";
import { Loader2, Play, RotateCcw } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  convertWebpOrHeicFile,
  detectSourceFormatLabel,
  isHeicFile,
  type TargetImageFormat,
  type WebpHeicConvertResult,
} from "@/lib/processors/image/webp-heic-converter";
import { decodeImageFile } from "@/lib/processors/shared/canvas";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

const CONVERTER_UPLOAD_CONFIG: ToolUploadConfig = {
  acceptMimeTypes: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
  ],
  acceptExtensions: [".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"],
  multiple: false,
  maxFileSizeBytes: 25 * 1024 * 1024,
  uploadInstruction:
    "Select or drop a JPG, PNG, WebP, or HEIC/HEIF image to convert locally.",
  inputGuidance:
    "Accepted formats: JPG, PNG, WebP, HEIC, HEIF up to 25 MB. HEIC decoding runs in your browser via heic2any.",
};

function useBlobUrl(blob: Blob | null): string | null {
  const [entry, setEntry] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    if (!blob) return;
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

export function WebpHeicConverterWorkspace() {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [sourceInfo, setSourceInfo] = useState<{
    format: string;
    dims: string;
  } | null>(null);

  const [outputFormat, setOutputFormat] =
    useState<TargetImageFormat>("image/webp");
  const [quality, setQuality] = useState(0.9);

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [result, setResult] = useState<WebpHeicConvertResult | null>(null);

  const sourceFile = selectedFiles[0]?.file ?? null;
  const isHeic = sourceFile ? isHeicFile(sourceFile) : false;
  const sourcePreview = useBlobUrl(sourceFile && !isHeic ? sourceFile : null);
  const outputPreview = useBlobUrl(result?.blob ?? null);

  useEffect(() => {
    if (!sourceFile) return;
    const format = detectSourceFormatLabel(sourceFile);
    if (isHeicFile(sourceFile)) {
      const frame = requestAnimationFrame(() => {
        setSourceInfo({
          format,
          dims: "Decoded on convert",
        });
      });
      return () => cancelAnimationFrame(frame);
    }

    let cancelled = false;
    decodeImageFile(sourceFile)
      .then((decoded) => {
        if (!cancelled) {
          setSourceInfo({
            format,
            dims: `${decoded.width} × ${decoded.height} px`,
          });
        }
        decoded.release();
      })
      .catch(() => {
        if (!cancelled) {
          setSourceInfo({ format, dims: "Unknown" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sourceFile]);

  const isProcessing = processingState === "processing";

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    if (nextFiles.length === 0) {
      setSourceInfo(null);
    }
  };

  const handleReset = () => {
    if (isProcessing) return;
    handleFilesChange([]);
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) return;
    setResult(null);
    setProcessingState("processing");
    setStatusMessage(
      isHeic
        ? "Decoding HEIC and converting locally in your browser..."
        : "Converting image locally in your browser..."
    );

    try {
      const output = await convertWebpOrHeicFile(sourceFile, {
        outputFormat,
        quality,
      });
      setResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${formatFileSize(output.outputBytes)})`
      );
    } catch (error) {
      setResult(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, "Failed to convert image.")
      );
    }
  };

  return (
    <section
      aria-label="WebP and HEIC Converter workspace"
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <FileUploadZone
        config={CONVERTER_UPLOAD_CONFIG}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={isProcessing}
      />

      {sourceFile && sourceInfo ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground sm:text-sm">
          <span>
            Source format:{" "}
            <strong className="text-foreground">{sourceInfo.format}</strong>
          </span>
          <span>
            Dimensions:{" "}
            <strong className="text-foreground">{sourceInfo.dims}</strong>
          </span>
          <span>
            Size:{" "}
            <strong className="text-foreground">
              {formatFileSize(sourceFile.size)}
            </strong>
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="wh-format"
            className="text-sm font-medium text-foreground"
          >
            Target Format
          </label>
          <select
            id="wh-format"
            value={outputFormat}
            disabled={isProcessing}
            onChange={(e) =>
              setOutputFormat(e.target.value as TargetImageFormat)
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="image/webp">WebP (Small + Transparency)</option>
            <option value="image/jpeg">JPG / JPEG</option>
            <option value="image/png">PNG (Lossless + Transparency)</option>
          </select>
        </div>

        {outputFormat !== "image/png" ? (
          <div className="space-y-1.5">
            <label
              htmlFor="wh-quality"
              className="text-sm font-medium text-foreground"
            >
              Quality ({Math.round(quality * 100)}%)
            </label>
            <input
              id="wh-quality"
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

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleRun}
          disabled={isProcessing || !sourceFile}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isProcessing ? "Converting..." : "Convert Image"}</span>
        </button>

        {sourceFile || result ? (
          <button
            type="button"
            onClick={handleReset}
            disabled={isProcessing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-secondary"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        ) : null}

        {result ? (
          <DownloadButton
            result={result}
            label={`Download (${formatFileSize(result.outputBytes)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={processingState} message={statusMessage} />

      {(sourcePreview || outputPreview) ? (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
          <div className="space-y-2 text-center">
            <p className="text-xs font-semibold text-muted-foreground">
              Original ({sourceInfo?.format ?? "Image"})
            </p>
            {sourcePreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={sourcePreview}
                alt="Original image preview"
                className="mx-auto max-h-48 rounded-lg border border-border object-contain"
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                HEIC preview appears after conversion
              </p>
            )}
          </div>

          <div className="space-y-2 text-center">
            <p className="text-xs font-semibold text-muted-foreground">
              {result
                ? `Converted (${result.outputFormat.replace("image/", "").toUpperCase()} • ${formatFileSize(result.outputBytes)})`
                : "Converted Preview"}
            </p>
            {outputPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={outputPreview}
                alt="Converted image preview"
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
    </section>
  );
}


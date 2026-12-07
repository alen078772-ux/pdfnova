"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Play, RotateCcw } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  convertWebpOrHeicBatch,
  convertWebpOrHeicFile,
  detectSourceFormatLabel,
  isHeicFile,
  type BatchConvertProgress,
  type BatchConvertSummary,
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

export function WebpHeicConverterWorkspace({
  uploadConfig,
}: {
  readonly uploadConfig: ToolUploadConfig;
}) {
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
  const [batchSummary, setBatchSummary] = useState<BatchConvertSummary | null>(
    null
  );
  const [batchProgress, setBatchProgress] =
    useState<BatchConvertProgress | null>(null);

  const isBatchMode = selectedFiles.length > 1;
  const sourceFile = !isBatchMode ? (selectedFiles[0]?.file ?? null) : null;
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
    setBatchSummary(null);
    setBatchProgress(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    if (nextFiles.length !== 1) {
      setSourceInfo(null);
    }
  };

  const handleReset = () => {
    if (isProcessing) return;
    handleFilesChange([]);
  };

  const handleRun = async () => {
    if (isProcessing || selectedFiles.length === 0) return;
    setResult(null);
    setBatchSummary(null);
    setBatchProgress(null);
    setProcessingState("processing");

    if (selectedFiles.length === 1 && sourceFile) {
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
      return;
    }

    const files = selectedFiles.map((item) => item.file);
    setStatusMessage(`Converting 0 of ${files.length} images locally...`);

    try {
      const summary = await convertWebpOrHeicBatch(files, {
        outputFormat,
        quality,
        maxFiles: uploadConfig.maxFiles,
        maxFileSizeBytes: uploadConfig.maxFileSizeBytes,
        onProgress: (progress) => {
          setBatchProgress(progress);
          if (progress.currentFile) {
            setStatusMessage(
              `Converting ${progress.completed + 1} of ${progress.total}: ${progress.currentFile}`
            );
          }
        },
      });
      setBatchSummary(summary);
      if (summary.succeeded === 0) {
        setProcessingState("error");
        setStatusMessage(
          `All ${summary.total} files failed to convert. Review individual file errors below.`
        );
      } else if (summary.failed > 0) {
        setProcessingState("success");
        setStatusMessage(
          `Converted ${summary.succeeded} of ${summary.total} images (${summary.failed} failed). Download the ZIP or individual files below.`
        );
      } else {
        setProcessingState("success");
        setStatusMessage(
          `Converted all ${summary.succeeded} images. Ready for ZIP or individual download.`
        );
      }
    } catch (error) {
      setBatchSummary(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, "Failed to convert batch images.")
      );
    }
  };

  return (
    <section
      aria-label="WebP and HEIC Converter workspace"
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <FileUploadZone
        config={uploadConfig}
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
          disabled={isProcessing || selectedFiles.length === 0}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {isProcessing
              ? isBatchMode && batchProgress
                ? `Converting (${batchProgress.completed}/${batchProgress.total})...`
                : "Converting..."
              : isBatchMode
                ? `Convert ${selectedFiles.length} Images`
                : "Convert Image"}
          </span>
        </button>

        {selectedFiles.length > 0 || result || batchSummary ? (
          <button
            type="button"
            onClick={handleReset}
            disabled={isProcessing}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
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

        {batchSummary?.zipResult ? (
          <DownloadButton
            result={batchSummary.zipResult}
            label={`Download ZIP (${batchSummary.succeeded} ${batchSummary.succeeded === 1 ? "file" : "files"} • ${formatFileSize(batchSummary.zipResult.blob.size)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={processingState} message={statusMessage} />

      {batchSummary ? (
        <div className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground sm:text-sm">
            <span>
              Total: <strong className="text-foreground">{batchSummary.total}</strong>
            </span>
            <span>
              Completed:{" "}
              <strong className="text-foreground">{batchSummary.succeeded}</strong>
            </span>
            <span>
              Failed:{" "}
              <strong className="text-foreground">{batchSummary.failed}</strong>
            </span>
          </div>

          <ul className="space-y-2">
            {batchSummary.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    {item.status === "success" ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-accent-privacy"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertCircle
                        className="h-4 w-4 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate text-sm font-medium text-foreground">
                      {item.sourceName}
                    </span>
                  </div>
                  {item.status === "success" && item.result ? (
                    <p className="text-xs text-muted-foreground">
                      {item.result.filename} ({formatFileSize(item.sourceBytes)} &rarr;{" "}
                      {formatFileSize(item.result.outputBytes)})
                    </p>
                  ) : (
                    <p className="text-xs text-destructive">
                      {item.error ?? "Conversion failed."}
                    </p>
                  )}
                </div>

                {item.status === "success" && item.result ? (
                  <DownloadButton
                    result={item.result}
                    label="Download"
                    className="h-8 shrink-0 px-3 text-xs"
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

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


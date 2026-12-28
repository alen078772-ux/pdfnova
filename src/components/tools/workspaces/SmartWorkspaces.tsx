"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Play,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import {
  COMPRESSION_PRESETS,
  assertCompressTargetReached,
  compressPdfToKb,
  estimateCompressedSizeRange,
  type CompressPdfKbResult,
  type CompressPdfProgress,
  type CompressionPresetId,
  type CustomCompressionStrategy,
} from "@/lib/processors/smart/compress-pdf-kb";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import { readFileAsBytes } from "@/lib/processors/shared/files";
import {
  combineIdCardToPdf,
  type IdCardArrangement,
  type IdCardPageOrientation,
} from "@/lib/processors/smart/id-card-combiner";
import {
  computePassportSheetGrid,
  createPassportPhotoSheet,
  type PaperSizePreset,
  type PassportExportFormat,
} from "@/lib/processors/smart/passport-photo-sheet";
import {
  processPhotoAndSignature,
  type DimensionUnit,
  type PhotoSigFormat,
} from "@/lib/processors/smart/photo-signature-maker";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface SmartWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const PDF_KB_PRESETS = [
  { label: "100 KB", kb: 100 },
  { label: "200 KB", kb: 200 },
  { label: "500 KB", kb: 500 },
  { label: "1 MB", kb: 1024 },
  { label: "2 MB", kb: 2048 },
] as const;

export function CompressPdfKbWorkspace({
  toolName,
  uploadConfig,
}: SmartWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [preset, setPreset] = useState<CompressionPresetId>("recommended");
  const [useTargetSize, setUseTargetSize] = useState(false);
  const [targetValue, setTargetValue] = useState(200);
  const [sizeUnit, setSizeUnit] = useState<"KB" | "MB">("KB");
  const [customStrategy, setCustomStrategy] =
    useState<CustomCompressionStrategy>("reencode");
  const [jpegQuality, setJpegQuality] = useState(0.7);
  const [renderScale, setRenderScale] = useState(1.25);
  const [stripMetadata, setStripMetadata] = useState(true);
  const [progress, setProgress] = useState<CompressPdfProgress | null>(null);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [lastResult, setLastResult] = useState<CompressPdfKbResult | null>(
    null
  );
  const abortControllerRef = useRef<AbortController | null>(null);

  const sourceFile = selectedFiles[0]?.file ?? null;
  const isProcessing = processingState === "processing";
  const targetKb = useTargetSize
    ? sizeUnit === "MB"
      ? targetValue * 1024
      : targetValue
    : null;

  const singleUploadConfig: ToolUploadConfig = {
    ...uploadConfig,
    multiple: false,
    inputGuidance:
      "Accepted format: Single PDF up to 50 MB. Switch to Batch Queue for multiple files.",
  };

  const validateBatchSettings = (): string | null => {
    if (
      targetKb !== null &&
      (!Number.isFinite(targetKb) || targetKb < 10 || targetKb > 51200)
    ) {
      return "Target size must be between 10 KB and 51,200 KB (50 MB).";
    }
    return null;
  };

  const estimatedRange = useMemo(
    () =>
      sourceFile ? estimateCompressedSizeRange(sourceFile.size, preset) : null,
    [sourceFile, preset]
  );

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!sourceFile) {
      return;
    }

    let cancelled = false;
    readFileAsBytes(sourceFile)
      .then((bytes) => loadPdfDocument(bytes, sourceFile.name))
      .then((doc) => {
        if (!cancelled) {
          setPageCount(doc.getPageCount());
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPageCount(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sourceFile]);

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setLastResult(null);
    setProgress(null);
    // Reset processing state after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates
    // can race with component renders.
    void Promise.resolve().then(() => setProcessingState("idle"));
    setStatusMessage(undefined);
    if (nextFiles.length === 0) {
      setPageCount(null);
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setProcessingState("error");
    setProgress(null);
    setStatusMessage("Compression cancelled by user.");
  };

  const handleReset = () => {
    if (isProcessing) {
      return;
    }
    handleFilesChange([]);
  };

  const buildCompressOptions = (signal?: AbortSignal) => ({
    preset,
    targetKb,
    customStrategy,
    jpegQuality,
    renderScale,
    stripMetadata: preset === "high_quality" ? false : stripMetadata,
    signal,
  });

  const handleRun = async () => {
    if (isProcessing || !sourceFile) {
      return;
    }
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLastResult(null);
    setProgress({ percent: 0, message: "Starting compression..." });
    setProcessingState("processing");
    setStatusMessage(`Compressing ${sourceFile.name} locally...`);

    try {
      const result = await compressPdfToKb(sourceFile, {
        ...buildCompressOptions(controller.signal),
        onProgress: setProgress,
      });
      setLastResult(result);
      const targetMissed =
        result.targetBytes !== null && !result.targetReached;
      setProcessingState(targetMissed ? "error" : "success");
      setStatusMessage(
        targetMissed
          ? `Target not reached: closest output is ${formatFileSize(result.actualBytes)} (${result.reductionPercent}% reduction).`
          : result.noSavings
            ? `No savings found: kept original (${formatFileSize(result.actualBytes)})`
            : `Ready: ${result.filename} (${formatFileSize(result.actualBytes)}, ${result.reductionPercent}% smaller)`
      );
    } catch (error) {
      setLastResult(null);
      setProgress(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to process ${toolName}.`)
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  const renderCompressionControls = (disabled: boolean) => {
    const activePreset = COMPRESSION_PRESETS.find((p) => p.id === preset)!;
    return (
      <div className="space-y-4 rounded-xl border border-border bg-background p-4">
        <div className="space-y-2">
          <span className="text-sm font-medium text-foreground">
            Compression Preset
          </span>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {COMPRESSION_PRESETS.map((item) => {
              const selected = preset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setPreset(item.id)}
                  aria-pressed={selected}
                  className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                    selected
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/60"
                  }`}
                >
                  <span className="text-sm font-semibold">{item.label}</span>
                  <span className="mt-0.5 text-xs text-muted-foreground">
                    {item.summary}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            <strong className="text-foreground">{activePreset.label}:</strong>{" "}
            {activePreset.tradeOff}
          </p>
        </div>

        {preset === "custom" ? (
          <div className="grid gap-4 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label
                htmlFor="compress-custom-strategy"
                className="text-xs font-medium text-muted-foreground"
              >
                Optimization Strategy
              </label>
              <select
                id="compress-custom-strategy"
                value={customStrategy}
                disabled={disabled}
                onChange={(e) =>
                  setCustomStrategy(e.target.value as CustomCompressionStrategy)
                }
                className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm text-foreground"
              >
                <option value="reencode">Re-encode Pages (JPEG)</option>
                <option value="structural">
                  Lossless Structural Only (Preserve Vectors)
                </option>
              </select>
            </div>

            {customStrategy === "reencode" ? (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="compress-jpeg-quality"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    JPEG Quality ({Math.round(jpegQuality * 100)}%)
                  </label>
                  <input
                    id="compress-jpeg-quality"
                    type="range"
                    min={0.25}
                    max={0.95}
                    step={0.05}
                    value={jpegQuality}
                    disabled={disabled}
                    onChange={(e) => setJpegQuality(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="compress-render-scale"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Resolution Scale ({renderScale.toFixed(2)}x)
                  </label>
                  <input
                    id="compress-render-scale"
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.15}
                    value={renderScale}
                    disabled={disabled}
                    onChange={(e) => setRenderScale(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
              </>
            ) : null}

            <div className="flex items-center pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={stripMetadata}
                  disabled={disabled}
                  onChange={(e) => setStripMetadata(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span>Strip PDF metadata</span>
              </label>
            </div>
          </div>
        ) : null}

        <div className="space-y-3 border-t border-border pt-3">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={useTargetSize}
              disabled={disabled}
              onChange={(e) => setUseTargetSize(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Enforce optional target file size (KB / MB)</span>
          </label>

          {useTargetSize ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Quick targets:
                </span>
                {PDF_KB_PRESETS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSizeUnit("KB");
                      setTargetValue(item.kb);
                    }}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      sizeUnit === "KB" && targetValue === item.kb
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-foreground hover:bg-secondary"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex max-w-xs gap-2">
                <input
                  id="compress-pdf-target"
                  aria-label="Target size"
                  type="number"
                  step="any"
                  min={sizeUnit === "KB" ? 10 : 0.05}
                  value={targetValue}
                  disabled={disabled}
                  onChange={(e) =>
                    setTargetValue(Number(e.target.value) || 200)
                  }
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
          ) : null}
        </div>

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            100% browser-local compression. If a PDF is already compact and
            compression would increase size, KagojKit preserves your original
            file unchanged. In Batch Queue, an item that cannot reach the
            requested target is reported as failed with its actual output size
            and is excluded from the successful ZIP archive.
          </span>
        </p>
      </div>
    );
  };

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
          zipBaseName="kagojkit-compressed-pdfs"
          uploadConfig={uploadConfig}
          concurrency={1}
          validateBeforeStart={validateBatchSettings}
          renderOptionsPanel={renderCompressionControls}
          processFile={async (file, { signal, reportProgress }) => {
            const result = await compressPdfToKb(file, {
              ...buildCompressOptions(signal),
              onProgress: (p) => reportProgress(p.percent),
            });
            assertCompressTargetReached(result);
            return result;
          }}
        />
      ) : (
        <>
          <FileUploadZone
            config={singleUploadConfig}
            files={selectedFiles}
            onFilesChange={handleFilesChange}
            disabled={isProcessing}
          />

          {sourceFile ? (
            <div className="grid gap-2 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-xs text-muted-foreground sm:grid-cols-3 sm:text-sm">
              <span>
                Original size:{" "}
                <strong className="text-foreground">
                  {formatFileSize(sourceFile.size)}
                </strong>
              </span>
              <span>
                Estimated output:{" "}
                <strong className="text-foreground">
                  {estimatedRange
                    ? `${formatFileSize(estimatedRange.minBytes)} – ${formatFileSize(estimatedRange.maxBytes)}`
                    : "—"}
                </strong>
              </span>
              <span>
                Page count:{" "}
                <strong className="text-foreground">
                  {pageCount !== null ? pageCount : "Reading..."}
                </strong>
              </span>
            </div>
          ) : null}

          {renderCompressionControls(isProcessing)}

          {isProcessing && progress ? (
            <div className="space-y-1.5 rounded-xl border border-border bg-background p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{progress.message}</span>
                <span>{progress.percent}%</span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full bg-primary transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          ) : null}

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
              <span>{isProcessing ? "Compressing..." : "Compress PDF"}</span>
            </button>

            {isProcessing ? (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 text-sm font-medium text-destructive hover:bg-destructive/15"
              >
                <XCircle className="h-4 w-4" aria-hidden="true" />
                <span>Cancel</span>
              </button>
            ) : null}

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
              className={`space-y-2 rounded-xl border px-4 py-3 text-sm ${
                !lastResult.noSavings &&
                lastResult.targetReached &&
                !lastResult.qualityLossWarning
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {!lastResult.noSavings &&
                lastResult.targetReached &&
                !lastResult.qualityLossWarning ? (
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
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs sm:grid-cols-5">
                <span>
                  Before:{" "}
                  <strong>{formatFileSize(lastResult.originalBytes)}</strong>
                </span>
                <span>
                  Actual:{" "}
                  <strong>{formatFileSize(lastResult.actualBytes)}</strong>
                </span>
                <span>
                  Saved: <strong>{formatFileSize(lastResult.bytesSaved)}</strong>
                </span>
                <span>
                  Reduction: <strong>{lastResult.reductionPercent}%</strong>
                </span>
                <span>
                  Method:{" "}
                  <strong>
                    {lastResult.optimizationKind === "structural"
                      ? "Lossless structural"
                      : lastResult.optimizationKind === "reencoded"
                        ? "JPEG re-encoded"
                        : "Original kept"}
                  </strong>
                </span>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

const SINGLE_IMAGE_CONFIG: ToolUploadConfig = {
  acceptMimeTypes: ["image/jpeg", "image/png", "image/webp"],
  acceptExtensions: [".jpg", ".jpeg", ".png", ".webp"],
  multiple: false,
  maxFileSizeBytes: 15 * 1024 * 1024,
  uploadInstruction: "Select or drop an image.",
  inputGuidance: "JPG, PNG, or WebP up to 15 MB.",
};

function useObjectPreviewUrl(file: File | null): string | null {
  const [entry, setEntry] = useState<{ file: File; url: string } | null>(null);

  useEffect(() => {
    if (!file) {
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const frameId = requestAnimationFrame(() => {
      setEntry({ file, url: objectUrl });
    });

    return () => {
      cancelAnimationFrame(frameId);
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  return file && entry?.file === file ? entry.url : null;
}

export function PhotoSignatureMakerWorkspace({
  toolName,
}: SmartWorkspaceProps) {
  const [photoFiles, setPhotoFiles] = useState<SelectedFileItem[]>([]);
  const [sigFiles, setSigFiles] = useState<SelectedFileItem[]>([]);
  const [unit, setUnit] = useState<DimensionUnit>("px");
  const [dpi, setDpi] = useState(200);
  const [photoW, setPhotoW] = useState(200);
  const [photoH, setPhotoH] = useState(230);
  const [sigW, setSigW] = useState(140);
  const [sigH, setSigH] = useState(60);
  const [whiteBg, setWhiteBg] = useState(true);
  const [cropToFill, setCropToFill] = useState(true);
  const [stripText, setStripText] = useState("");
  const [outputFormat, setOutputFormat] = useState<PhotoSigFormat>("image/jpeg");
  const [quality, setQuality] = useState(0.92);

  const [state, setState] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [result, setResult] = useState<ProcessingResult | null>(null);

  const photoFile = photoFiles[0]?.file ?? null;
  const sigFile = sigFiles[0]?.file ?? null;
  const photoPreview = useObjectPreviewUrl(photoFile);
  const sigPreview = useObjectPreviewUrl(sigFile);

  const isProcessing = state === "processing";

  const applyPreset = (
    pW: number,
    pH: number,
    sW: number,
    sH: number,
    nextUnit: DimensionUnit
  ) => {
    setUnit(nextUnit);
    setPhotoW(pW);
    setPhotoH(pH);
    setSigW(sW);
    setSigH(sH);
  };

  const handleReset = () => {
    if (isProcessing) {
      return;
    }
    setPhotoFiles([]);
    setSigFiles([]);
    setResult(null);
    setState("idle");
    setStatusMessage(undefined);
  };

  const handleRun = async () => {
    if (isProcessing || (!photoFile && !sigFile)) {
      return;
    }
    setResult(null);
    setState("processing");
    setStatusMessage("Processing photo and signature locally...");

    try {
      const output = await processPhotoAndSignature({
        photoFile,
        signatureFile: sigFile,
        photoWidth: photoW,
        photoHeight: photoH,
        signatureWidth: sigW,
        signatureHeight: sigH,
        unit,
        dpi,
        whiteBackground: whiteBg,
        cropToFill,
        stripText,
        outputFormat,
        quality,
      });
      setResult(output);
      setState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${formatFileSize(output.blob.size)})`
      );
    } catch (error) {
      setResult(null);
      setState("error");
      setStatusMessage(getErrorMessage(error, `Failed to process ${toolName}.`));
    }
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            1. Passport / Application Photo
          </h2>
          <FileUploadZone
            config={{
              ...SINGLE_IMAGE_CONFIG,
              uploadInstruction: "Select or drop your photo.",
            }}
            files={photoFiles}
            onFilesChange={(next) => {
              setPhotoFiles(next);
              setResult(null);
            }}
            disabled={isProcessing}
          />
        </div>

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            2. Signature Image
          </h2>
          <FileUploadZone
            config={{
              ...SINGLE_IMAGE_CONFIG,
              uploadInstruction: "Select or drop your signature.",
            }}
            files={sigFiles}
            onFilesChange={(next) => {
              setSigFiles(next);
              setResult(null);
            }}
            disabled={isProcessing}
          />
        </div>
      </div>

      {(photoPreview || sigPreview) ? (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
          <div className="space-y-2 text-center">
            <p className="text-xs font-medium text-muted-foreground">
              Photo Preview
            </p>
            {photoPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoPreview}
                alt="Selected application photo preview"
                className="mx-auto max-h-40 rounded-lg border border-border object-contain"
              />
            ) : (
              <p className="text-xs text-muted-foreground">No photo selected</p>
            )}
          </div>
          <div className="space-y-2 text-center">
            <p className="text-xs font-medium text-muted-foreground">
              Signature Preview
            </p>
            {sigPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={sigPreview}
                alt="Selected signature preview"
                className="mx-auto max-h-40 rounded-lg border border-border object-contain"
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                No signature selected
              </p>
            )}
          </div>
        </div>
      ) : null}

      <div className="space-y-4 rounded-xl border border-border bg-background p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Dimension templates:
          </span>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => applyPreset(200, 230, 140, 60, "px")}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-secondary"
          >
            200×230 px / 140×60 px
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => applyPreset(35, 45, 35, 15, "mm")}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-secondary"
          >
            35×45 mm / 35×15 mm
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => applyPreset(2.5, 2.5, 4.0, 2.0, "cm")}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-secondary"
          >
            2.5×2.5 cm / 4×2 cm
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label htmlFor="ps-unit" className="text-sm font-medium">
              Unit
            </label>
            <select
              id="ps-unit"
              value={unit}
              disabled={isProcessing}
              onChange={(e) => setUnit(e.target.value as DimensionUnit)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="px">Pixels (px)</option>
              <option value="mm">Millimeters (mm)</option>
              <option value="cm">Centimeters (cm)</option>
            </select>
          </div>

          {unit !== "px" ? (
            <div className="space-y-1.5">
              <label htmlFor="ps-dpi" className="text-sm font-medium">
                DPI
              </label>
              <input
                id="ps-dpi"
                type="number"
                min={72}
                max={600}
                value={dpi}
                disabled={isProcessing}
                onChange={(e) => setDpi(Number(e.target.value) || 200)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="ps-pw" className="text-sm font-medium">
              Photo Width ({unit})
            </label>
            <input
              id="ps-pw"
              type="number"
              step="any"
              value={photoW}
              disabled={isProcessing}
              onChange={(e) => setPhotoW(Number(e.target.value) || 200)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ps-ph" className="text-sm font-medium">
              Photo Height ({unit})
            </label>
            <input
              id="ps-ph"
              type="number"
              step="any"
              value={photoH}
              disabled={isProcessing}
              onChange={(e) => setPhotoH(Number(e.target.value) || 230)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ps-sw" className="text-sm font-medium">
              Signature Width ({unit})
            </label>
            <input
              id="ps-sw"
              type="number"
              step="any"
              value={sigW}
              disabled={isProcessing}
              onChange={(e) => setSigW(Number(e.target.value) || 140)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ps-sh" className="text-sm font-medium">
              Signature Height ({unit})
            </label>
            <input
              id="ps-sh"
              type="number"
              step="any"
              value={sigH}
              disabled={isProcessing}
              onChange={(e) => setSigH(Number(e.target.value) || 60)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ps-format" className="text-sm font-medium">
              Export Format
            </label>
            <select
              id="ps-format"
              value={outputFormat}
              disabled={isProcessing}
              onChange={(e) =>
                setOutputFormat(e.target.value as PhotoSigFormat)
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="image/jpeg">JPG</option>
              <option value="image/png">PNG</option>
            </select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="ps-strip" className="text-sm font-medium">
              Optional Name &amp; Date Strip (on Photo)
            </label>
            <input
              id="ps-strip"
              type="text"
              value={stripText}
              disabled={isProcessing}
              onChange={(e) => setStripText(e.target.value)}
              placeholder="e.g. A. SHARMA • 06-12-2026"
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          {outputFormat === "image/jpeg" ? (
            <div className="space-y-1.5">
              <label htmlFor="ps-quality" className="text-sm font-medium">
                JPG Quality ({Math.round(quality * 100)}%)
              </label>
              <input
                id="ps-quality"
                type="range"
                min={0.5}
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

        <div className="flex flex-wrap gap-6 text-sm">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={whiteBg}
              disabled={isProcessing}
              onChange={(e) => setWhiteBg(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>White background</span>
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={cropToFill}
              disabled={isProcessing}
              onChange={(e) => setCropToFill(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Center-crop photo to fill dimensions</span>
          </label>
        </div>

        <p className="text-xs text-muted-foreground">
          Verify your target portal&apos;s exact pixel, DPI, and KB
          specifications before submitting.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleRun}
          disabled={isProcessing || (!photoFile && !sigFile)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isProcessing ? "Processing..." : "Generate Output"}</span>
        </button>

        {photoFile || sigFile || result ? (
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
            label={`Download (${formatFileSize(result.blob.size)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={state} message={statusMessage} />
    </section>
  );
}

export function IdCardCombinerWorkspace({ toolName }: SmartWorkspaceProps) {
  const [frontFiles, setFrontFiles] = useState<SelectedFileItem[]>([]);
  const [backFiles, setBackFiles] = useState<SelectedFileItem[]>([]);
  const [orientation, setOrientation] =
    useState<IdCardPageOrientation>("portrait");
  const [arrangement, setArrangement] =
    useState<IdCardArrangement>("vertical");
  const [cardWidthMm, setCardWidthMm] = useState(86);
  const [spacingMm, setSpacingMm] = useState(12);
  const [showLabels, setShowLabels] = useState(true);

  const [state, setState] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [result, setResult] = useState<ProcessingResult | null>(null);

  const frontFile = frontFiles[0]?.file ?? null;
  const backFile = backFiles[0]?.file ?? null;
  const frontPreview = useObjectPreviewUrl(frontFile);
  const backPreview = useObjectPreviewUrl(backFile);

  const isProcessing = state === "processing";

  const handleReset = () => {
    if (isProcessing) {
      return;
    }
    setFrontFiles([]);
    setBackFiles([]);
    setResult(null);
    setState("idle");
    setStatusMessage(undefined);
  };

  const handleRun = async () => {
    if (isProcessing || !frontFile || !backFile) {
      return;
    }
    setResult(null);
    setState("processing");
    setStatusMessage("Combining ID card sides onto an A4 PDF locally...");

    try {
      const output = await combineIdCardToPdf({
        frontFile,
        backFile,
        orientation,
        arrangement,
        cardWidthMm,
        spacingMm,
        showLabels,
      });
      setResult(output);
      setState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${formatFileSize(output.blob.size)})`
      );
    } catch (error) {
      setResult(null);
      setState("error");
      setStatusMessage(getErrorMessage(error, `Failed to process ${toolName}.`));
    }
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            1. Front Side
          </h2>
          <FileUploadZone
            config={{
              ...SINGLE_IMAGE_CONFIG,
              uploadInstruction: "Select or drop the front side image.",
            }}
            files={frontFiles}
            onFilesChange={(next) => {
              setFrontFiles(next);
              setResult(null);
            }}
            disabled={isProcessing}
          />
        </div>

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            2. Back Side
          </h2>
          <FileUploadZone
            config={{
              ...SINGLE_IMAGE_CONFIG,
              uploadInstruction: "Select or drop the back side image.",
            }}
            files={backFiles}
            onFilesChange={(next) => {
              setBackFiles(next);
              setResult(null);
            }}
            disabled={isProcessing}
          />
        </div>
      </div>

      {(frontPreview || backPreview) ? (
        <div className="rounded-xl border border-border bg-background p-4">
          <p className="mb-3 text-xs font-medium text-muted-foreground">
            A4 {orientation === "portrait" ? "Portrait (210 × 297 mm)" : "Landscape (297 × 210 mm)"} Preview ({arrangement})
          </p>
          <div
            className={`mx-auto flex items-center justify-center rounded-lg border border-border bg-white p-4 text-slate-800 shadow-xs ${
              orientation === "portrait" ? "max-w-xs aspect-[210/297]" : "max-w-md aspect-[297/210]"
            }`}
          >
            <div
              className={`flex items-center justify-center gap-3 ${
                arrangement === "vertical" ? "flex-col" : "flex-row"
              }`}
            >
              <div className="space-y-1 text-center">
                {showLabels ? (
                  <p className="text-[10px] font-semibold text-slate-500">
                    FRONT
                  </p>
                ) : null}
                {frontPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={frontPreview}
                    alt="ID card front preview"
                    className="max-h-28 max-w-full rounded border border-slate-200 object-contain"
                  />
                ) : (
                  <p className="text-[10px] text-slate-400">Missing front</p>
                )}
              </div>

              <div className="space-y-1 text-center">
                {showLabels ? (
                  <p className="text-[10px] font-semibold text-slate-500">
                    BACK
                  </p>
                ) : null}
                {backPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={backPreview}
                    alt="ID card back preview"
                    className="max-h-28 max-w-full rounded border border-slate-200 object-contain"
                  />
                ) : (
                  <p className="text-[10px] text-slate-400">Missing back</p>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <label htmlFor="id-orientation" className="text-sm font-medium">
            A4 Orientation
          </label>
          <select
            id="id-orientation"
            value={orientation}
            disabled={isProcessing}
            onChange={(e) =>
              setOrientation(e.target.value as IdCardPageOrientation)
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
          >
            <option value="portrait">Portrait (210 × 297 mm)</option>
            <option value="landscape">Landscape (297 × 210 mm)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="id-arrangement" className="text-sm font-medium">
            Arrangement
          </label>
          <select
            id="id-arrangement"
            value={arrangement}
            disabled={isProcessing}
            onChange={(e) =>
              setArrangement(e.target.value as IdCardArrangement)
            }
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
          >
            <option value="vertical">Vertical (Top &amp; Bottom)</option>
            <option value="horizontal">Horizontal (Side by Side)</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="id-width" className="text-sm font-medium">
            Card Width ({cardWidthMm} mm)
          </label>
          <input
            id="id-width"
            type="range"
            min={55}
            max={170}
            step={1}
            value={cardWidthMm}
            disabled={isProcessing}
            onChange={(e) => setCardWidthMm(Number(e.target.value))}
            className="h-10 w-full accent-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="id-spacing" className="text-sm font-medium">
            Spacing ({spacingMm} mm)
          </label>
          <input
            id="id-spacing"
            type="range"
            min={4}
            max={36}
            step={2}
            value={spacingMm}
            disabled={isProcessing}
            onChange={(e) => setSpacingMm(Number(e.target.value))}
            className="h-10 w-full accent-primary"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-4">
          <input
            type="checkbox"
            checked={showLabels}
            disabled={isProcessing}
            onChange={(e) => setShowLabels(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span>Include FRONT and BACK labels</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleRun}
          disabled={isProcessing || !frontFile || !backFile}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isProcessing ? "Generating..." : "Create A4 PDF"}</span>
        </button>

        {frontFile || backFile || result ? (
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
            label={`Download PDF (${formatFileSize(result.blob.size)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={state} message={statusMessage} />
    </section>
  );
}

const PASSPORT_PRESETS = [
  { label: "35 × 45 mm (India / UK / EU)", w: 35, h: 45 },
  { label: "35 × 35 mm (India Visa / PAN)", w: 35, h: 35 },
  { label: "51 × 51 mm (US 2 × 2 in)", w: 51, h: 51 },
] as const;

export function PassportPhotoSheetWorkspace({
  toolName,
  uploadConfig,
}: SmartWorkspaceProps) {
  const [paperPreset, setPaperPreset] = useState<PaperSizePreset>("a4");
  const [customPaperW, setCustomPaperW] = useState(210);
  const [customPaperH, setCustomPaperH] = useState(297);

  const [photoW, setPhotoW] = useState(35);
  const [photoH, setPhotoH] = useState(45);
  const [rows, setRows] = useState(2);
  const [columns, setColumns] = useState(4);
  const [marginMm, setMarginMm] = useState(10);
  const [hSpacingMm, setHSpacingMm] = useState(5);
  const [vSpacingMm, setVSpacingMm] = useState(5);
  const [cropToFill, setCropToFill] = useState(true);
  const [showCutGuides, setShowCutGuides] = useState(true);
  const [outputFormat, setOutputFormat] = useState<PassportExportFormat>("pdf");

  const gridValidation = useMemo(() => {
    try {
      const plan = computePassportSheetGrid({
        paperPreset,
        customPaperWidthMm: customPaperW,
        customPaperHeightMm: customPaperH,
        photoWidthMm: photoW,
        photoHeightMm: photoH,
        rows,
        columns,
        marginMm,
        horizontalSpacingMm: hSpacingMm,
        verticalSpacingMm: vSpacingMm,
      });
      return { plan, error: null as string | null };
    } catch (err) {
      return {
        plan: null,
        error: getErrorMessage(err, "Layout exceeds paper bounds."),
      };
    }
  }, [
    paperPreset,
    customPaperW,
    customPaperH,
    photoW,
    photoH,
    rows,
    columns,
    marginMm,
    hSpacingMm,
    vSpacingMm,
  ]);

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Generate Passport Sheet"
      onProcess={(files) =>
        createPassportPhotoSheet(files[0], {
          paperPreset,
          customPaperWidthMm: customPaperW,
          customPaperHeightMm: customPaperH,
          photoWidthMm: photoW,
          photoHeightMm: photoH,
          rows,
          columns,
          marginMm,
          horizontalSpacingMm: hSpacingMm,
          verticalSpacingMm: vSpacingMm,
          cropToFill,
          showCutGuides,
          outputFormat,
        })
      }
      renderControls={({ isProcessing }) => (
        <div className="space-y-4 rounded-xl border border-border bg-background p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Size presets:
            </span>
            {PASSPORT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={isProcessing}
                onClick={() => {
                  setPhotoW(preset.w);
                  setPhotoH(preset.h);
                }}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  photoW === preset.w && photoH === preset.h
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-foreground hover:bg-secondary"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label htmlFor="pp-paper" className="text-sm font-medium">
                Paper Size
              </label>
              <select
                id="pp-paper"
                value={paperPreset}
                disabled={isProcessing}
                onChange={(e) =>
                  setPaperPreset(e.target.value as PaperSizePreset)
                }
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="a4">A4 (210 × 297 mm)</option>
                <option value="4x6">4 × 6 in (101.6 × 152.4 mm)</option>
                <option value="custom">Custom (mm)</option>
              </select>
            </div>

            {paperPreset === "custom" ? (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="pp-paper-w" className="text-sm font-medium">
                    Paper Width (mm)
                  </label>
                  <input
                    id="pp-paper-w"
                    type="number"
                    min={40}
                    max={500}
                    value={customPaperW}
                    disabled={isProcessing}
                    onChange={(e) =>
                      setCustomPaperW(Number(e.target.value) || 210)
                    }
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="pp-paper-h" className="text-sm font-medium">
                    Paper Height (mm)
                  </label>
                  <input
                    id="pp-paper-h"
                    type="number"
                    min={40}
                    max={500}
                    value={customPaperH}
                    disabled={isProcessing}
                    onChange={(e) =>
                      setCustomPaperH(Number(e.target.value) || 297)
                    }
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                  />
                </div>
              </>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="pp-width" className="text-sm font-medium">
                Photo Width (mm)
              </label>
              <input
                id="pp-width"
                type="number"
                min={10}
                max={180}
                value={photoW}
                disabled={isProcessing}
                onChange={(e) => setPhotoW(Number(e.target.value) || 35)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-height" className="text-sm font-medium">
                Photo Height (mm)
              </label>
              <input
                id="pp-height"
                type="number"
                min={10}
                max={250}
                value={photoH}
                disabled={isProcessing}
                onChange={(e) => setPhotoH(Number(e.target.value) || 45)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-rows" className="text-sm font-medium">
                Rows
              </label>
              <input
                id="pp-rows"
                type="number"
                min={1}
                max={15}
                value={rows}
                disabled={isProcessing}
                onChange={(e) =>
                  setRows(Math.max(1, Math.round(Number(e.target.value) || 1)))
                }
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-cols" className="text-sm font-medium">
                Columns
              </label>
              <input
                id="pp-cols"
                type="number"
                min={1}
                max={15}
                value={columns}
                disabled={isProcessing}
                onChange={(e) =>
                  setColumns(
                    Math.max(1, Math.round(Number(e.target.value) || 1))
                  )
                }
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-hgap" className="text-sm font-medium">
                H Spacing ({hSpacingMm} mm)
              </label>
              <input
                id="pp-hgap"
                type="number"
                min={0}
                max={30}
                value={hSpacingMm}
                disabled={isProcessing}
                onChange={(e) => setHSpacingMm(Math.max(0, Number(e.target.value)))}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-vgap" className="text-sm font-medium">
                V Spacing ({vSpacingMm} mm)
              </label>
              <input
                id="pp-vgap"
                type="number"
                min={0}
                max={30}
                value={vSpacingMm}
                disabled={isProcessing}
                onChange={(e) => setVSpacingMm(Math.max(0, Number(e.target.value)))}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-margin" className="text-sm font-medium">
                Margin ({marginMm} mm)
              </label>
              <input
                id="pp-margin"
                type="number"
                min={0}
                max={30}
                value={marginMm}
                disabled={isProcessing}
                onChange={(e) => setMarginMm(Math.max(0, Number(e.target.value)))}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-format" className="text-sm font-medium">
                Export Format
              </label>
              <select
                id="pp-format"
                value={outputFormat}
                disabled={isProcessing}
                onChange={(e) =>
                  setOutputFormat(e.target.value as PassportExportFormat)
                }
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="pdf">Print-ready PDF</option>
                <option value="jpg">Print-ready JPG</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={cropToFill}
                disabled={isProcessing}
                onChange={(e) => setCropToFill(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Center-crop photo to match exact aspect ratio</span>
            </label>

            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={showCutGuides}
                disabled={isProcessing}
                onChange={(e) => setShowCutGuides(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Include cut guides</span>
            </label>
          </div>

          {gridValidation.error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive sm:text-sm"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{gridValidation.error}</span>
            </div>
          ) : gridValidation.plan ? (
            <div className="space-y-2 rounded-xl border border-border bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Photos per sheet:{" "}
                  <strong className="text-foreground">
                    {gridValidation.plan.totalPhotos} ({gridValidation.plan.rows} × {gridValidation.plan.columns})
                  </strong>
                </span>
                <span>
                  Paper:{" "}
                  <strong className="text-foreground">
                    {gridValidation.plan.paperWidthMm} × {gridValidation.plan.paperHeightMm} mm
                  </strong>
                </span>
              </div>
              <div
                className="mx-auto grid max-w-44 gap-1 rounded border border-border bg-white p-2"
                style={{
                  gridTemplateColumns: `repeat(${gridValidation.plan.columns}, minmax(0, 1fr))`,
                }}
                aria-label="Live sheet grid preview"
              >
                {Array.from({ length: gridValidation.plan.totalPhotos }).map(
                  (_, idx) => (
                    <div
                      key={idx}
                      className={`aspect-[35/45] rounded-[2px] bg-primary/20 ${
                        showCutGuides ? "border border-slate-400" : ""
                      }`}
                    />
                  )
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}
    />
  );
}


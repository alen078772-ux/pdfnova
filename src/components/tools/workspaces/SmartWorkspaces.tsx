"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Play,
  RotateCcw,
} from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import {
  compressPdfToKb,
  type CompressPdfKbResult,
} from "@/lib/processors/smart/compress-pdf-kb";
import {
  combineIdCardToPdf,
  type IdCardArrangement,
} from "@/lib/processors/smart/id-card-combiner";
import {
  computePassportSheetLayout,
  createPassportPhotoSheet,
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
  { label: "50 KB", kb: 50 },
  { label: "100 KB", kb: 100 },
  { label: "200 KB", kb: 200 },
  { label: "500 KB", kb: 500 },
  { label: "1 MB", kb: 1024 },
] as const;

export function CompressPdfKbWorkspace({
  toolName,
  uploadConfig,
}: SmartWorkspaceProps) {
  const [targetKb, setTargetKb] = useState(200);
  const [lastResult, setLastResult] = useState<CompressPdfKbResult | null>(
    null
  );

  return (
    <div className="space-y-4">
      <ActiveToolShell
        toolName={toolName}
        uploadConfig={uploadConfig}
        actionLabel="Compress PDF"
        onProcess={async (files) => {
          setLastResult(null);
          const result = await compressPdfToKb(files[0], { targetKb });
          setLastResult(result);
          return result;
        }}
        renderControls={({ isProcessing }) => (
          <div className="space-y-4 rounded-xl border border-border bg-background p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Quick presets:
              </span>
              {PDF_KB_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setTargetKb(preset.kb)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    targetKb === preset.kb
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-foreground hover:bg-secondary"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="compress-pdf-target"
                className="text-sm font-medium text-foreground"
              >
                Target Size (KB)
              </label>
              <input
                id="compress-pdf-target"
                type="number"
                min={10}
                max={51200}
                value={targetKb}
                disabled={isProcessing}
                onChange={(e) => setTargetKb(Number(e.target.value) || 200)}
                className="h-10 w-full max-w-xs rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Scanned or image-heavy PDFs typically compress much further than
                vector-heavy documents. Pages are re-encoded locally as
                optimized JPEG pages.
              </span>
            </p>
          </div>
        )}
      />

      {lastResult ? (
        <div
          role="status"
          className={`space-y-2 rounded-xl border px-4 py-3 text-sm ${
            lastResult.targetReached && !lastResult.qualityLossWarning
              ? "border-success/30 bg-success/10 text-success"
              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {lastResult.targetReached && !lastResult.qualityLossWarning ? (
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
          <p className="text-xs opacity-90">
            Original: {formatFileSize(lastResult.originalBytes)} • Final:{" "}
            {formatFileSize(lastResult.actualBytes)} • Target:{" "}
            {formatFileSize(lastResult.targetBytes)} • Reduction:{" "}
            {lastResult.reductionPercent}%
          </p>
        </div>
      ) : null}
    </div>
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
  const [arrangement, setArrangement] =
    useState<IdCardArrangement>("vertical");
  const [marginPt, setMarginPt] = useState(36);
  const [spacingPt, setSpacingPt] = useState(24);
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
        arrangement,
        marginPt,
        spacingPt,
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
            A4 Layout Preview ({arrangement})
          </p>
          <div
            className={`grid gap-4 ${
              arrangement === "horizontal" ? "sm:grid-cols-2" : "grid-cols-1"
            }`}
          >
            <div className="space-y-1 text-center">
              {showLabels ? (
                <p className="text-xs font-semibold text-muted-foreground">
                  FRONT
                </p>
              ) : null}
              {frontPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={frontPreview}
                  alt="ID card front preview"
                  className="mx-auto max-h-40 rounded-lg border border-border object-contain"
                />
              ) : (
                <p className="text-xs text-muted-foreground">Missing front</p>
              )}
            </div>

            <div className="space-y-1 text-center">
              {showLabels ? (
                <p className="text-xs font-semibold text-muted-foreground">
                  BACK
                </p>
              ) : null}
              {backPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={backPreview}
                  alt="ID card back preview"
                  className="mx-auto max-h-40 rounded-lg border border-border object-contain"
                />
              ) : (
                <p className="text-xs text-muted-foreground">Missing back</p>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-3">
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
          <label htmlFor="id-margin" className="text-sm font-medium">
            Page Margin ({marginPt}pt)
          </label>
          <input
            id="id-margin"
            type="range"
            min={16}
            max={72}
            step={4}
            value={marginPt}
            disabled={isProcessing}
            onChange={(e) => setMarginPt(Number(e.target.value))}
            className="h-10 w-full accent-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="id-spacing" className="text-sm font-medium">
            Spacing ({spacingPt}pt)
          </label>
          <input
            id="id-spacing"
            type="range"
            min={12}
            max={72}
            step={4}
            value={spacingPt}
            disabled={isProcessing}
            onChange={(e) => setSpacingPt(Number(e.target.value))}
            className="h-10 w-full accent-primary"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-sm sm:col-span-3">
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
  { label: "51 × 51 mm (US 2 × 2 in)", w: 51, h: 51 },
  { label: "35 × 35 mm (Square)", w: 35, h: 35 },
] as const;

export function PassportPhotoSheetWorkspace({
  toolName,
  uploadConfig,
}: SmartWorkspaceProps) {
  const [photoW, setPhotoW] = useState(35);
  const [photoH, setPhotoH] = useState(45);
  const [copies, setCopies] = useState(8);
  const [marginMm, setMarginMm] = useState(10);
  const [spacingMm, setSpacingMm] = useState(4);
  const [cropToFill, setCropToFill] = useState(true);
  const [outputFormat, setOutputFormat] = useState<PassportExportFormat>("pdf");

  const layoutInfo = useMemo(() => {
    try {
      return computePassportSheetLayout(
        photoW,
        photoH,
        marginMm,
        spacingMm,
        copies
      );
    } catch {
      return null;
    }
  }, [photoW, photoH, marginMm, spacingMm, copies]);

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Generate Passport Sheet"
      onProcess={(files) =>
        createPassportPhotoSheet(files[0], {
          photoWidthMm: photoW,
          photoHeightMm: photoH,
          copies,
          marginMm,
          spacingMm,
          cropToFill,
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

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              <label htmlFor="pp-copies" className="text-sm font-medium">
                Copies (A4 max: {layoutInfo?.maxFit ?? 0})
              </label>
              <input
                id="pp-copies"
                type="number"
                min={1}
                max={layoutInfo?.maxFit ?? 40}
                value={copies}
                disabled={isProcessing}
                onChange={(e) => setCopies(Number(e.target.value) || 1)}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-margin" className="text-sm font-medium">
                Margin ({marginMm} mm)
              </label>
              <input
                id="pp-margin"
                type="range"
                min={5}
                max={25}
                value={marginMm}
                disabled={isProcessing}
                onChange={(e) => setMarginMm(Number(e.target.value))}
                className="h-10 w-full accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pp-spacing" className="text-sm font-medium">
                Spacing ({spacingMm} mm)
              </label>
              <input
                id="pp-spacing"
                type="range"
                min={1}
                max={15}
                value={spacingMm}
                disabled={isProcessing}
                onChange={(e) => setSpacingMm(Number(e.target.value))}
                className="h-10 w-full accent-primary"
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
                <option value="pdf">Printable A4 PDF</option>
                <option value="jpg">Printable A4 JPG</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={cropToFill}
              disabled={isProcessing}
              onChange={(e) => setCropToFill(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Center-crop photo to match exact passport aspect ratio</span>
          </label>
        </div>
      )}
    />
  );
}


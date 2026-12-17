"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Play, RotateCcw } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { decodeImageFile } from "@/lib/processors/shared/canvas";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import {
  renderExamPhoto,
  type ExamPhotoFormat,
  type ExamPhotoResult,
  type NormalizedCropRect,
} from "@/lib/processors/smart/exam-photo-maker";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

const EXAM_UPLOAD_CONFIG: ToolUploadConfig = {
  acceptMimeTypes: ["image/jpeg", "image/png"],
  acceptExtensions: [".jpg", ".jpeg", ".png"],
  multiple: false,
  maxFileSizeBytes: 15 * 1024 * 1024,
  uploadInstruction:
    "Select or drop your portrait photo (JPG, JPEG, or PNG).",
  inputGuidance: "Accepted formats: JPG, JPEG, PNG up to 15 MB.",
};

const ASPECT_PRESETS = [
  { label: "3.5 : 4.5 (Exam)", ratio: 3.5 / 4.5, outW: 350, outH: 450 },
  { label: "200 × 230 px", ratio: 200 / 230, outW: 200, outH: 230 },
  { label: "1 : 1 (Square)", ratio: 1, outW: 300, outH: 300 },
  { label: "Free", ratio: null, outW: 350, outH: 450 },
] as const;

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

export function ExamPhotoMakerWorkspace({
  uploadConfig = EXAM_UPLOAD_CONFIG,
}: {
  readonly uploadConfig?: ToolUploadConfig;
}) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [originalDims, setOriginalDims] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const [aspectLabel, setAspectLabel] = useState<string>("3.5 : 4.5 (Exam)");
  const [crop, setCrop] = useState<NormalizedCropRect>({
    x: 0.1,
    y: 0.05,
    width: 0.8,
    height: 0.9,
  });

  const [outputWidth, setOutputWidth] = useState(350);
  const [outputHeight, setOutputHeight] = useState(450);

  const [includeStrip, setIncludeStrip] = useState(true);
  const [candidateName, setCandidateName] = useState("");
  const [photoDate, setPhotoDate] = useState("");
  const [stripBgColor, setStripBgColor] = useState("#ffffff");
  const [stripTextColor, setStripTextColor] = useState("#0f172a");
  const [stripFontSize, setStripFontSize] = useState(16);

  const [outputFormat, setOutputFormat] =
    useState<ExamPhotoFormat>("image/jpeg");
  const [quality, setQuality] = useState(0.92);

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>();
  const [result, setResult] = useState<ExamPhotoResult | null>(null);

  const dragRef = useRef<{
    mode: "move" | "resize";
    startX: number;
    startY: number;
    startCrop: NormalizedCropRect;
    boxW: number;
    boxH: number;
  } | null>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);

  const sourceFile = selectedFiles[0]?.file ?? null;
  const sourcePreview = useBlobUrl(sourceFile);
  const outputPreview = useBlobUrl(result?.blob ?? null);

  useEffect(() => {
    if (!sourceFile) return;
    let cancelled = false;
    decodeImageFile(sourceFile)
      .then((decoded) => {
        if (!cancelled) {
          setOriginalDims({ width: decoded.width, height: decoded.height });
        }
        decoded.release();
      })
      .catch(() => {
        if (!cancelled) setOriginalDims(null);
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
      setOriginalDims(null);
    }
  };

  const applyAspectPreset = (preset: (typeof ASPECT_PRESETS)[number]) => {
    setAspectLabel(preset.label);
    setOutputWidth(preset.outW);
    setOutputHeight(preset.outH);
    if (preset.ratio && originalDims) {
      const targetRatio = preset.ratio;
      const imgRatio = originalDims.width / originalDims.height;
      let w = 0.8;
      let h = (w * imgRatio) / targetRatio;
      if (h > 0.9) {
        h = 0.9;
        w = (h * targetRatio) / imgRatio;
      }
      setCrop({
        x: Math.max(0, (1 - w) / 2),
        y: Math.max(0, (1 - h) / 2),
        width: Math.min(1, w),
        height: Math.min(1, h),
      });
    }
  };

  const handlePointerDown = (
    mode: "move" | "resize",
    event: React.PointerEvent
  ) => {
    if (!previewBoxRef.current || isProcessing) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = previewBoxRef.current.getBoundingClientRect();
    dragRef.current = {
      mode,
      startX: event.clientX,
      startY: event.clientY,
      startCrop: crop,
      boxW: Math.max(1, rect.width),
      boxH: Math.max(1, rect.height),
    };
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startX) / drag.boxW;
    const dy = (event.clientY - drag.startY) / drag.boxH;

    if (drag.mode === "move") {
      const nextX = Math.min(
        1 - drag.startCrop.width,
        Math.max(0, drag.startCrop.x + dx)
      );
      const nextY = Math.min(
        1 - drag.startCrop.height,
        Math.max(0, drag.startCrop.y + dy)
      );
      setCrop({ ...drag.startCrop, x: nextX, y: nextY });
    } else {
      const nextW = Math.min(
        1 - drag.startCrop.x,
        Math.max(0.15, drag.startCrop.width + dx)
      );
      const nextH = Math.min(
        1 - drag.startCrop.y,
        Math.max(0.15, drag.startCrop.height + dy)
      );
      setCrop({ ...drag.startCrop, width: nextW, height: nextH });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleReset = () => {
    if (isProcessing) return;
    handleFilesChange([]);
  };

  const handleRun = async () => {
    if (isProcessing || !sourceFile) return;
    setResult(null);
    setProcessingState("processing");
    setStatusMessage("Rendering exam photo on HTML5 Canvas...");

    try {
      const output = await renderExamPhoto(sourceFile, {
        crop,
        outputWidth,
        outputHeight,
        includeStrip,
        candidateName,
        photoDate,
        stripBgColor,
        stripTextColor,
        stripFontSize,
        outputFormat,
        quality,
      });
      setResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Ready: ${output.filename} (${output.outputWidth}×${output.outputHeight} px • ${formatFileSize(output.blob.size)})`
      );
    } catch (error) {
      setResult(null);
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, "Failed to render exam photo.")
      );
    }
  };

  return (
    <section
      aria-label="Exam Photo Maker workspace"
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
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
            Original dimensions:{" "}
            <strong className="text-foreground">
              {originalDims.width} × {originalDims.height} px
            </strong>
          </span>
        </div>
      ) : null}

      {sourcePreview ? (
        <div className="grid gap-6 rounded-xl border border-border bg-background p-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Interactive Crop Area (drag box to move, drag corner handle to
              resize)
            </p>
            <div
              ref={previewBoxRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="relative mx-auto inline-block max-w-full select-none overflow-hidden rounded-lg border border-border"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={sourcePreview}
                alt="Original portrait photo for cropping"
                draggable={false}
                className="block max-h-72 w-auto object-contain"
              />
              <div
                role="presentation"
                onPointerDown={(e) => handlePointerDown("move", e)}
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.width * 100}%`,
                  height: `${crop.height * 100}%`,
                }}
                className="absolute cursor-move touch-none border-2 border-primary bg-primary/15"
              >
                <div
                  role="presentation"
                  onPointerDown={(e) => handlePointerDown("resize", e)}
                  className="absolute -right-1.5 -bottom-1.5 h-4 w-4 cursor-nwse-resize touch-none rounded-xs border border-white bg-primary"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 text-center">
            <p className="text-xs font-semibold text-muted-foreground">
              {result
                ? `Final Output (${result.outputWidth} × ${result.outputHeight} px • ${formatFileSize(result.blob.size)})`
                : "Final Preview (Click Generate Exam Photo)"}
            </p>
            {outputPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={outputPreview}
                alt="Rendered exam photo preview"
                className="mx-auto max-h-72 rounded-lg border border-border object-contain"
              />
            ) : (
              <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                No rendered preview yet
              </div>
            )}
          </div>
        </div>
      ) : null}

      <div className="space-y-4 rounded-xl border border-border bg-background p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Aspect &amp; size presets:
          </span>
          {ASPECT_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={isProcessing}
              onClick={() => applyAspectPreset(preset)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                aspectLabel === preset.label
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
            <label htmlFor="exam-out-w" className="text-sm font-medium">
              Output Width (px)
            </label>
            <input
              id="exam-out-w"
              type="number"
              min={40}
              max={4000}
              value={outputWidth}
              disabled={isProcessing}
              onChange={(e) => setOutputWidth(Number(e.target.value) || 350)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exam-out-h" className="text-sm font-medium">
              Output Height (px)
            </label>
            <input
              id="exam-out-h"
              type="number"
              min={40}
              max={4000}
              value={outputHeight}
              disabled={isProcessing}
              onChange={(e) => setOutputHeight(Number(e.target.value) || 450)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exam-format" className="text-sm font-medium">
              Format
            </label>
            <select
              id="exam-format"
              value={outputFormat}
              disabled={isProcessing}
              onChange={(e) =>
                setOutputFormat(e.target.value as ExamPhotoFormat)
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="image/jpeg">JPG</option>
              <option value="image/png">PNG</option>
            </select>
          </div>

          {outputFormat === "image/jpeg" ? (
            <div className="space-y-1.5">
              <label htmlFor="exam-quality" className="text-sm font-medium">
                JPG Quality ({Math.round(quality * 100)}%)
              </label>
              <input
                id="exam-quality"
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

        <div className="space-y-3 border-t border-border pt-4">
          <label className="inline-flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={includeStrip}
              disabled={isProcessing}
              onChange={(e) => setIncludeStrip(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>Add Name &amp; Date strip below photo</span>
          </label>

          {includeStrip ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1.5 lg:col-span-2">
                <label htmlFor="exam-name" className="text-xs font-medium">
                  Candidate Name
                </label>
                <input
                  id="exam-name"
                  type="text"
                  value={candidateName}
                  disabled={isProcessing}
                  onChange={(e) => setCandidateName(e.target.value)}
                  placeholder="e.g. RAHUL SHARMA"
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exam-date" className="text-xs font-medium">
                  Date on Photo
                </label>
                <input
                  id="exam-date"
                  type="text"
                  value={photoDate}
                  disabled={isProcessing}
                  onChange={(e) => setPhotoDate(e.target.value)}
                  placeholder="e.g. 06-12-2026"
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exam-bg" className="text-xs font-medium">
                  Strip Background
                </label>
                <input
                  id="exam-bg"
                  type="color"
                  value={stripBgColor}
                  disabled={isProcessing}
                  onChange={(e) => setStripBgColor(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-lg border border-input bg-card p-1"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exam-text-color" className="text-xs font-medium">
                  Text Color &amp; Size ({stripFontSize}px)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="exam-text-color"
                    type="color"
                    value={stripTextColor}
                    disabled={isProcessing}
                    onChange={(e) => setStripTextColor(e.target.value)}
                    className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-input bg-card p-1"
                  />
                  <input
                    aria-label="Strip font size"
                    type="range"
                    min={10}
                    max={28}
                    value={stripFontSize}
                    disabled={isProcessing}
                    onChange={(e) => setStripFontSize(Number(e.target.value))}
                    className="h-10 w-full accent-primary"
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>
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
          <span>{isProcessing ? "Rendering..." : "Generate Exam Photo"}</span>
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
            label={`Download (${formatFileSize(result.blob.size)})`}
          />
        ) : null}
      </div>

      <ProcessingStatus state={processingState} message={statusMessage} />
    </section>
  );
}


"use client";

import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
  type DecodedImage,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  formatFileSize,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type ResizeImageFormat = "image/jpeg" | "image/webp" | "image/png";

export interface ResizeImageKbOptions {
  readonly targetKb: number;
  readonly outputFormat: ResizeImageFormat;
  readonly targetWidth?: number;
  readonly targetHeight?: number;
  readonly maxQuality?: number;
  readonly preserveAspect?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (percent: number) => void;
}

export interface ResizeImageKbDependencies {
  readonly decode?: (file: File) => Promise<DecodedImage>;
  readonly encode?: (
    source: CanvasImageSource,
    width: number,
    height: number,
    format: ResizeImageFormat,
    quality?: number
  ) => Promise<Blob>;
}

export interface ResizeImageKbResult extends ProcessingResult {
  readonly originalBytes: number;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly targetBytes: number;
  readonly actualBytes: number;
  readonly targetReached: boolean;
  readonly finalWidth: number;
  readonly finalHeight: number;
  readonly note: string;
}

const FORMAT_EXTENSION: Record<ResizeImageFormat, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
};

const MAX_TARGET_KB = 51200;
const MIN_TARGET_KB = 5;
const MAX_OUTPUT_DIMENSION = 8000;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ProcessingError("Resized image cancelled.");
  }
}

/**
 * Validate resize options and resolve the target byte budget and quality ceiling.
 */
export function validateResizeImageKbOptions(
  options: Pick<
    ResizeImageKbOptions,
    "targetKb" | "outputFormat" | "maxQuality"
  >
): { targetBytes: number; maxQuality: number } {
  if (
    !Number.isFinite(options.targetKb) ||
    options.targetKb < MIN_TARGET_KB ||
    options.targetKb > MAX_TARGET_KB
  ) {
    throw new ProcessingError(
      "Target size must be between 5 KB and 51,200 KB (50 MB)."
    );
  }
  if (
    options.outputFormat !== "image/jpeg" &&
    options.outputFormat !== "image/webp" &&
    options.outputFormat !== "image/png"
  ) {
    throw new ProcessingError(
      `Unsupported output format "${String(options.outputFormat)}".`
    );
  }
  return {
    targetBytes: Math.round(options.targetKb * 1024),
    maxQuality: Math.min(0.98, Math.max(0.2, options.maxQuality ?? 0.95)),
  };
}

/**
 * Resolve initial output dimensions from optional shared bounds, preserving
 * aspect ratio per image when requested.
 */
export function computeResizeStartDimensions(
  originalWidth: number,
  originalHeight: number,
  targetWidth: number | undefined,
  targetHeight: number | undefined,
  preserveAspect = true
): { width: number; height: number } {
  const safeWidth = Math.max(1, Math.round(originalWidth));
  const safeHeight = Math.max(1, Math.round(originalHeight));
  const tw =
    Number.isFinite(targetWidth) && (targetWidth ?? 0) > 0
      ? Math.min(MAX_OUTPUT_DIMENSION, Math.round(targetWidth as number))
      : undefined;
  const th =
    Number.isFinite(targetHeight) && (targetHeight ?? 0) > 0
      ? Math.min(MAX_OUTPUT_DIMENSION, Math.round(targetHeight as number))
      : undefined;

  if (!preserveAspect) {
    return { width: tw ?? safeWidth, height: th ?? safeHeight };
  }

  if (tw !== undefined && th !== undefined) {
    const scale = Math.min(tw / safeWidth, th / safeHeight);
    return {
      width: Math.max(1, Math.round(safeWidth * scale)),
      height: Math.max(1, Math.round(safeHeight * scale)),
    };
  }
  if (tw !== undefined) {
    return {
      width: tw,
      height: Math.max(1, Math.round((safeHeight * tw) / safeWidth)),
    };
  }
  if (th !== undefined) {
    return {
      width: Math.max(1, Math.round((safeWidth * th) / safeHeight)),
      height: th,
    };
  }
  return { width: safeWidth, height: safeHeight };
}

async function encodeAtDimensions(
  source: CanvasImageSource,
  width: number,
  height: number,
  format: ResizeImageFormat,
  quality?: number
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    disposeCanvas(canvas);
    throw new ProcessingError("Canvas 2D context is unavailable.");
  }

  if (format === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  try {
    const blob = await canvasToBlob(canvas, format, quality);
    if (blob.type && blob.type !== format) {
      throw new ProcessingError(
        `This browser does not support encoding "${format}" images.`
      );
    }
    return blob;
  } finally {
    disposeCanvas(canvas);
  }
}

/**
 * Iteratively compress and/or resize an image in the browser to meet or approach a target KB size.
 */
export async function resizeImageToKb(
  file: File,
  options: ResizeImageKbOptions,
  dependencies?: ResizeImageKbDependencies
): Promise<ResizeImageKbResult> {
  const { targetBytes, maxQuality } = validateResizeImageKbOptions(options);
  throwIfAborted(options.signal);

  const decode = dependencies?.decode ?? decodeImageFile;
  const encode = dependencies?.encode ?? encodeAtDimensions;

  options.onProgress?.(5);
  const decoded = await decode(file);

  try {
    throwIfAborted(options.signal);
    const start = computeResizeStartDimensions(
      decoded.width,
      decoded.height,
      options.targetWidth,
      options.targetHeight,
      options.preserveAspect ?? true
    );
    const startWidth = start.width;
    const startHeight = start.height;

    let bestBlob: Blob | null = null;
    let bestWidth = startWidth;
    let bestHeight = startHeight;

    const minDim = 48;
    let scale = 1;

    if (options.outputFormat === "image/png") {
      for (let step = 0; step < 12; step += 1) {
        throwIfAborted(options.signal);
        const w = Math.max(1, Math.round(startWidth * scale));
        const h = Math.max(1, Math.round(startHeight * scale));
        const blob = await encode(
          decoded.source,
          w,
          h,
          "image/png"
        );
        throwIfAborted(options.signal);
        options.onProgress?.(Math.min(95, 10 + Math.round(((step + 1) / 12) * 85)));
        bestBlob = blob;
        bestWidth = w;
        bestHeight = h;

        if (blob.size <= targetBytes) {
          break;
        }
        if (w <= minDim || h <= minDim) {
          break;
        }
        scale *= 0.82;
      }
    } else {
      for (let dimStep = 0; dimStep < 8; dimStep += 1) {
        throwIfAborted(options.signal);
        const w = Math.max(1, Math.round(startWidth * scale));
        const h = Math.max(1, Math.round(startHeight * scale));

        let low = 0.08;
        let high = maxQuality;
        let candidateUnderTarget: Blob | null = null;
        let smallestAtDim: Blob | null = null;

        for (let iter = 0; iter < 7; iter += 1) {
          throwIfAborted(options.signal);
          const mid = (low + high) / 2;
          const blob = await encode(
            decoded.source,
            w,
            h,
            options.outputFormat,
            mid
          );
          throwIfAborted(options.signal);
          const attempt = dimStep * 7 + iter + 1;
          options.onProgress?.(
            Math.min(95, 10 + Math.round((attempt / 56) * 85))
          );

          if (!smallestAtDim || blob.size < smallestAtDim.size) {
            smallestAtDim = blob;
          }

          if (blob.size <= targetBytes) {
            candidateUnderTarget = blob;
            low = mid;
          } else {
            high = mid;
          }
        }

        if (candidateUnderTarget) {
          bestBlob = candidateUnderTarget;
          bestWidth = w;
          bestHeight = h;
          break;
        }

        bestBlob = smallestAtDim;
        bestWidth = w;
        bestHeight = h;

        if (w <= minDim || h <= minDim) {
          break;
        }
        scale *= 0.82;
      }
    }

    if (!bestBlob) {
      throw new ProcessingError("Failed to generate compressed image output.");
    }

    const targetReached = bestBlob.size <= targetBytes;
    const ext = FORMAT_EXTENSION[options.outputFormat];
    const filename = buildOutputFilename(
      file.name,
      `${Math.round(options.targetKb)}kb`,
      ext
    );

    const note = targetReached
      ? `Target reached: ${formatFileSize(bestBlob.size)} (target ${formatFileSize(targetBytes)}) at ${bestWidth}×${bestHeight}px.`
      : `Closest achievable output is ${formatFileSize(bestBlob.size)} (target was ${formatFileSize(targetBytes)}). Further reduction would require smaller dimensions or a lossy format like JPG/WebP.`;

    options.onProgress?.(95);

    return {
      blob: bestBlob,
      filename,
      originalBytes: file.size,

      originalWidth: decoded.width,
      originalHeight: decoded.height,
      targetBytes,
      actualBytes: bestBlob.size,
      targetReached,
      finalWidth: bestWidth,
      finalHeight: bestHeight,
      note,
    };
  } finally {
    decoded.release();
  }
}

/**
 * Enforce honest target-KB success for batch processing: when the smallest
 * achievable output still exceeds the target, fail with the actual output size
 * instead of reporting the item as completed.
 */
export function assertResizeTargetReached(result: ResizeImageKbResult): void {
  if (!result.targetReached) {
    throw new ProcessingError(
      `Target ${formatFileSize(result.targetBytes)} not reached. Closest achievable output was ${formatFileSize(result.actualBytes)} at ${result.finalWidth}×${result.finalHeight}px.`
    );
  }
}

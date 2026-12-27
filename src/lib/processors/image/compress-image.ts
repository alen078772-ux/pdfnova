"use client";

import {
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  formatFileSize,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";
import {
  assertImageOutputFormat,
  encodeCanvasToFormat,
  fillCanvasBackground,
  IMAGE_FORMAT_EXTENSION,
  IMAGE_FORMAT_LABEL,
  type ImageOutputFormat,
} from "@/lib/processors/image/image-output";

export type CompressImageMode =
  | "recommended"
  | "high-quality"
  | "balanced"
  | "maximum"
  | "custom-quality"
  | "target-size";

export interface CompressImageOptions {
  readonly mode: CompressImageMode;
  readonly outputFormat: ImageOutputFormat;
  readonly customQuality?: number;
  readonly targetKb?: number;
  readonly maxQuality?: number;
}

export interface CompressImageResult extends ProcessingResult {
  readonly originalBytes: number;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly outputBytes: number;
  readonly finalWidth: number;
  readonly finalHeight: number;
  readonly compressionPercentage: number;
  readonly outputFormat: ImageOutputFormat;
  readonly outputFormatLabel: string;
  readonly targetReached: boolean;
  readonly targetBytes?: number;
  readonly note: string;
}

const PRESET_QUALITY: Record<
  Exclude<CompressImageMode, "custom-quality" | "target-size">,
  number
> = {
  recommended: 0.85,
  "high-quality": 0.95,
  balanced: 0.78,
  maximum: 0.6,
};

const MIN_TARGET_KB = 5;
const MAX_TARGET_KB = 51200;
const MIN_DIMENSION = 48;

/**
 * Resolve the effective quality/target settings for a compression mode.
 * Exported for deterministic unit testing of validation and preset selection.
 */
export function resolveCompressionSettings(options: CompressImageOptions): {
  quality?: number;
  targetBytes?: number;
} {
  switch (options.mode) {
    case "recommended":
    case "high-quality":
    case "balanced":
    case "maximum":
      return { quality: PRESET_QUALITY[options.mode] };
    case "custom-quality": {
      const q = options.customQuality;
      if (q === undefined || !Number.isFinite(q) || q < 0.1 || q > 1) {
        throw new ProcessingError(
          "Custom quality must be a number between 10% and 100%."
        );
      }
      return { quality: q };
    }
    case "target-size": {
      const kb = options.targetKb;
      if (kb === undefined || !Number.isFinite(kb)) {
        throw new ProcessingError("Target size is required.");
      }
      if (kb < MIN_TARGET_KB || kb > MAX_TARGET_KB) {
        throw new ProcessingError(
          "Target size must be between 5 KB and 51,200 KB (50 MB)."
        );
      }
      return { targetBytes: Math.round(kb * 1024) };
    }
    default:
      throw new ProcessingError("Invalid compression mode selected.");
  }
}

async function encodeCompressed(
  source: CanvasImageSource,
  width: number,
  height: number,
  format: ImageOutputFormat,
  quality?: number
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }
    if (format === "image/jpeg") {
      fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
    }
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return await encodeCanvasToFormat(canvas, format, quality);
  } finally {
    disposeCanvas(canvas);
  }
}

/**
 * Compress an image locally using a quality preset, a custom quality, or an
 * iterative target-KB search that trades quality and dimensions if needed.
 */
export async function compressImage(
  file: File,
  options: CompressImageOptions
): Promise<CompressImageResult> {
  assertImageOutputFormat(options.outputFormat);
  const { quality, targetBytes } = resolveCompressionSettings(options);
  const decoded = await decodeImageFile(file);

  try {
    let bestBlob: Blob | null = null;
    let bestWidth = decoded.width;
    let bestHeight = decoded.height;

    if (targetBytes === undefined) {
      bestBlob = await encodeCompressed(
        decoded.source,
        decoded.width,
        decoded.height,
        options.outputFormat,
        quality
      );
    } else if (options.outputFormat === "image/png") {
      // PNG ignores quality; reduce dimensions only.
      let scale = 1;
      for (let step = 0; step < 16; step += 1) {
        const w = Math.max(1, Math.round(decoded.width * scale));
        const h = Math.max(1, Math.round(decoded.height * scale));
        const blob = await encodeCompressed(
          decoded.source,
          w,
          h,
          options.outputFormat
        );
        bestBlob = blob;
        bestWidth = w;
        bestHeight = h;
        if (blob.size <= targetBytes || w <= 1 || h <= 1) {
          break;
        }
        scale *= 0.82;
      }
    } else {
      const maxQuality = Math.min(
        0.98,
        Math.max(0.2, options.maxQuality ?? 0.95)
      );
      let scale = 1;
      let achieved = false;

      for (let dimStep = 0; dimStep < 10 && !achieved; dimStep += 1) {
        const w = Math.max(1, Math.round(decoded.width * scale));
        const h = Math.max(1, Math.round(decoded.height * scale));

        let low = 0.08;
        let high = maxQuality;
        let candidateUnderTarget: Blob | null = null;
        let smallestAtDimension: Blob | null = null;

        const consider = (blob: Blob) => {
          if (!smallestAtDimension || blob.size < smallestAtDimension.size) {
            smallestAtDimension = blob;
          }
          if (
            blob.size <= targetBytes &&
            (!candidateUnderTarget || blob.size >= candidateUnderTarget.size)
          ) {
            candidateUnderTarget = blob;
          }
        };

        // Sample the low endpoint too, so a non-monotonic encoder response
        // still leaves us with the best observed candidate under the target.
        consider(
          await encodeCompressed(
            decoded.source,
            w,
            h,
            options.outputFormat,
            low
          )
        );
        consider(
          await encodeCompressed(
            decoded.source,
            w,
            h,
            options.outputFormat,
            high
          )
        );

        for (let iter = 0; iter < 7; iter += 1) {
          const mid = (low + high) / 2;
          const blob = await encodeCompressed(
            decoded.source,
            w,
            h,
            options.outputFormat,
            mid
          );
          consider(blob);
          if (blob.size <= targetBytes) {
            low = mid;
          } else {
            high = mid;
          }
        }

        bestWidth = w;
        bestHeight = h;

        if (candidateUnderTarget) {
          bestBlob = candidateUnderTarget;
          achieved = true;
          break;
        }
        bestBlob = smallestAtDimension;

        if (w <= MIN_DIMENSION || h <= MIN_DIMENSION) {
          break;
        }
        scale *= 0.82;
      }
    }

    if (!bestBlob) {
      throw new ProcessingError("Failed to generate compressed image output.");
    }

    const ext = IMAGE_FORMAT_EXTENSION[options.outputFormat];
    const label = IMAGE_FORMAT_LABEL[options.outputFormat];
    const outputBytes = bestBlob.size;
    const compressionPercentage = Number(
      (((file.size - outputBytes) / Math.max(1, file.size)) * 100).toFixed(1)
    );
    const targetReached = targetBytes === undefined || outputBytes <= targetBytes;
    const dimensionsChanged =
      bestWidth !== decoded.width || bestHeight !== decoded.height;

    const filename = buildOutputFilename(
      file.name,
      options.mode === "target-size" && options.targetKb
        ? `compressed-${Math.round(options.targetKb)}kb`
        : "compressed",
      ext
    );

    let note: string;
    if (targetBytes !== undefined) {
      note = targetReached
        ? `Target reached: ${formatFileSize(outputBytes)} (target ${formatFileSize(targetBytes)}) at ${bestWidth}×${bestHeight}px.`
        : `Target not reached. Closest achievable output is ${formatFileSize(outputBytes)} (target was ${formatFileSize(targetBytes)}) at ${bestWidth}×${bestHeight}px.`;
    } else {
      const direction =
        outputBytes <= file.size
          ? `${compressionPercentage}% reduction`
          : `output is ${formatFileSize(outputBytes - file.size)} larger than the original`;
      note = `Compressed to ${formatFileSize(outputBytes)} (was ${formatFileSize(file.size)}, ${direction}) as ${label}.`;
    }
    if (dimensionsChanged) {
      note += ` Dimensions changed from ${decoded.width}×${decoded.height}px to ${bestWidth}×${bestHeight}px.`;
    }
    if (options.outputFormat === "image/jpeg") {
      note += " Transparency is flattened onto a white background for JPEG.";
    }

    return {
      blob: bestBlob,
      filename,
      originalBytes: file.size,
      originalWidth: decoded.width,
      originalHeight: decoded.height,
      outputBytes,
      finalWidth: bestWidth,
      finalHeight: bestHeight,
      compressionPercentage,
      outputFormat: options.outputFormat,
      outputFormatLabel: label,
      targetReached,
      targetBytes,
      note,
    };
  } finally {
    decoded.release();
  }
}

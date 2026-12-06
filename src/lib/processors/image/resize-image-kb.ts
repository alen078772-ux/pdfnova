"use client";

import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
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
  options: ResizeImageKbOptions
): Promise<ResizeImageKbResult> {
  if (
    !Number.isFinite(options.targetKb) ||
    options.targetKb < 5 ||
    options.targetKb > 51200
  ) {
    throw new ProcessingError(
      "Target size must be between 5 KB and 51,200 KB (50 MB)."
    );
  }

  const targetBytes = Math.round(options.targetKb * 1024);
  const maxQuality = Math.min(0.98, Math.max(0.2, options.maxQuality ?? 0.95));
  const decoded = await decodeImageFile(file);

  const startWidth =
    options.targetWidth && options.targetWidth > 0
      ? Math.min(8000, Math.round(options.targetWidth))
      : decoded.width;
  const startHeight =
    options.targetHeight && options.targetHeight > 0
      ? Math.min(8000, Math.round(options.targetHeight))
      : decoded.height;

  try {
    let bestBlob: Blob | null = null;
    let bestWidth = startWidth;
    let bestHeight = startHeight;

    const minDim = 48;
    let scale = 1;

    if (options.outputFormat === "image/png") {
      for (let step = 0; step < 12; step += 1) {
        const w = Math.max(1, Math.round(startWidth * scale));
        const h = Math.max(1, Math.round(startHeight * scale));
        const blob = await encodeAtDimensions(
          decoded.source,
          w,
          h,
          "image/png"
        );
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
        const w = Math.max(1, Math.round(startWidth * scale));
        const h = Math.max(1, Math.round(startHeight * scale));

        let low = 0.08;
        let high = maxQuality;
        let candidateUnderTarget: Blob | null = null;
        let smallestAtDim: Blob | null = null;

        for (let iter = 0; iter < 7; iter += 1) {
          const mid = (low + high) / 2;
          const blob = await encodeAtDimensions(
            decoded.source,
            w,
            h,
            options.outputFormat,
            mid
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

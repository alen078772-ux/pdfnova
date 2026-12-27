"use client";

import { canvasToBlob } from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";

export type ImageOutputFormat = "image/jpeg" | "image/png" | "image/webp";

export const IMAGE_OUTPUT_FORMATS: readonly ImageOutputFormat[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const IMAGE_FORMAT_EXTENSION: Record<ImageOutputFormat, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const IMAGE_FORMAT_LABEL: Record<ImageOutputFormat, string> = {
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/webp": "WebP",
};

export function assertImageOutputFormat(
  format: string
): asserts format is ImageOutputFormat {
  if (!IMAGE_OUTPUT_FORMATS.includes(format as ImageOutputFormat)) {
    throw new ProcessingError(`Unsupported output format: "${format}".`);
  }
}

/**
 * Normalize a user supplied hex color ("fff", "#fff", "rrggbb") to "#rrggbb".
 * Falls back to the supplied default if the value is not valid.
 */
export function normalizeHexColor(value: string | undefined, fallback: string): string {
  if (!value) {
    return fallback;
  }
  const cleaned = value.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned
      .split("")
      .map((char) => char + char)
      .join("")}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned}`;
  }
  return fallback;
}

/**
 * Fill the entire canvas with an opaque background color.
 */
export function fillCanvasBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * Encode a canvas in the requested image format and reject when the browser
 * silently falls back to a different MIME type (for example WebP -> PNG).
 */
export async function encodeCanvasToFormat(
  canvas: HTMLCanvasElement,
  format: ImageOutputFormat,
  quality?: number
): Promise<Blob> {
  const effectiveQuality =
    format === "image/png"
      ? undefined
      : Math.min(1, Math.max(0.05, quality ?? 0.92));
  const blob = await canvasToBlob(canvas, format, effectiveQuality);
  if (blob.type && blob.type !== format) {
    throw new ProcessingError(
      `This browser does not support encoding "${format}" images.`
    );
  }
  return blob;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

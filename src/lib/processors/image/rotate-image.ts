"use client";

import {
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  assertSafeImageDimensions,
  buildOutputFilename,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";
import {
  assertImageOutputFormat,
  encodeCanvasToFormat,
  fillCanvasBackground,
  IMAGE_FORMAT_EXTENSION,
  IMAGE_FORMAT_LABEL,
  normalizeHexColor,
  type ImageOutputFormat,
} from "@/lib/processors/image/image-output";

export interface RotateImageOptions {
  readonly outputFormat: ImageOutputFormat;
  /** Clockwise rotation angle in degrees. Any finite value is accepted. */
  readonly angle: number;
  readonly flipHorizontal?: boolean;
  readonly flipVertical?: boolean;
  /** Optional background color (hex); defaults to white for JPEG and transparent otherwise. */
  readonly backgroundColor?: string;
  readonly quality?: number;
}

export interface RotateImageResult extends ProcessingResult {
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly angle: number;
  readonly flipHorizontal: boolean;
  readonly flipVertical: boolean;
  readonly outputFormat: ImageOutputFormat;
  readonly outputFormatLabel: string;
  readonly dimensionsChanged: boolean;
  readonly note: string;
}

/** Normalize any angle into the [0, 360) range. */
export function normalizeRotationAngle(angle: number): number {
  if (!Number.isFinite(angle)) {
    throw new ProcessingError("Rotation angle must be a finite number.");
  }
  const normalized = ((angle % 360) + 360) % 360;
  return Object.is(normalized, -0) ? 0 : normalized;
}

/**
 * Compute the bounding-box dimensions of an image after clockwise rotation.
 * Exact right angles swap width/height without floating-point drift.
 */
export function computeRotationDimensions(
  width: number,
  height: number,
  angle: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    throw new ProcessingError("Source image dimensions must be positive.");
  }
  const normalized = normalizeRotationAngle(angle);
  if (normalized === 0) {
    return { width, height };
  }
  if (normalized === 90 || normalized === 270) {
    return { width: height, height: width };
  }
  if (normalized === 180) {
    return { width, height };
  }
  const rad = (normalized * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  return {
    width: Math.max(1, Math.round(width * cos + height * sin)),
    height: Math.max(1, Math.round(width * sin + height * cos)),
  };
}

/**
 * Rotate (clockwise) and/or flip an image in the browser.
 */
export async function rotateImage(
  file: File,
  options: RotateImageOptions
): Promise<RotateImageResult> {
  assertImageOutputFormat(options.outputFormat);
  const angle = normalizeRotationAngle(options.angle);
  const flipHorizontal = Boolean(options.flipHorizontal);
  const flipVertical = Boolean(options.flipVertical);
  const decoded = await decodeImageFile(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    const { width: outW, height: outH } = computeRotationDimensions(
      decoded.width,
      decoded.height,
      angle
    );
    assertSafeImageDimensions(outW, outH, file.name);

    canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }

    const backgroundColor = options.backgroundColor
      ? normalizeHexColor(options.backgroundColor, "")
      : "";
    if (backgroundColor) {
      fillCanvasBackground(ctx, canvas.width, canvas.height, backgroundColor);
    } else if (options.outputFormat === "image/jpeg") {
      fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
    }

    ctx.save();
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((angle * Math.PI) / 180);
    ctx.scale(flipHorizontal ? -1 : 1, flipVertical ? -1 : 1);
    ctx.drawImage(
      decoded.source,
      -decoded.width / 2,
      -decoded.height / 2,
      decoded.width,
      decoded.height
    );
    ctx.restore();

    const blob = await encodeCanvasToFormat(canvas, options.outputFormat, options.quality);
    const label = IMAGE_FORMAT_LABEL[options.outputFormat];
    const dimensionsChanged =
      outW !== decoded.width || outH !== decoded.height;
    const transforms: string[] = [];
    if (angle !== 0) {
      transforms.push(`rotated ${angle}° clockwise`);
    }
    if (flipHorizontal) {
      transforms.push("flipped horizontally");
    }
    if (flipVertical) {
      transforms.push("flipped vertically");
    }
    const transformDescription =
      transforms.length > 0 ? transforms.join(" and ") : "left unchanged";

    return {
      blob,
      filename: buildOutputFilename(
        file.name,
        `rotated-${Math.round(angle)}deg`,
        IMAGE_FORMAT_EXTENSION[options.outputFormat]
      ),
      originalWidth: decoded.width,
      originalHeight: decoded.height,
      outputWidth: outW,
      outputHeight: outH,
      angle,
      flipHorizontal,
      flipVertical,
      outputFormat: options.outputFormat,
      outputFormatLabel: label,
      dimensionsChanged,
      note: `Image ${transformDescription}; output ${outW}×${outH}px ${label} (original ${decoded.width}×${decoded.height}px).`,
    };
  } finally {
    if (canvas) {
      disposeCanvas(canvas);
    }
    decoded.release();
  }
}

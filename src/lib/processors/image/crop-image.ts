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
  type ImageOutputFormat,
} from "@/lib/processors/image/image-output";

export interface NormalizedCropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CropImageOptions {
  readonly format: ImageOutputFormat;
  readonly crop: NormalizedCropRect;
  /**
   * Optional aspect ratio (width / height). When set and finite/positive it
   * overrides `crop` with a centered crop of that ratio for each source image,
   * which is required for batch processing across differently-shaped images.
   */
  readonly aspectRatio?: number;
  readonly outputWidth?: number;
  readonly outputHeight?: number;
  /** When true (default), an explicit width/height preserves the crop ratio. */
  readonly preserveAspect?: boolean;
  readonly quality?: number;
}

export interface CropImageResult extends ProcessingResult {
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly cropX: number;
  readonly cropY: number;
  readonly cropWidth: number;
  readonly cropHeight: number;
  readonly outputFormat: ImageOutputFormat;
  readonly outputFormatLabel: string;
  readonly dimensionsChanged: boolean;
  readonly note: string;
}

/**
 * Compute the largest centered normalised crop rectangle with the requested
 * aspect ratio (width / height) inside an image of the given dimensions.
 */
export function computeAspectCropRect(
  aspectRatio: number,
  originalWidth: number,
  originalHeight: number
): NormalizedCropRect {
  if (
    !Number.isFinite(aspectRatio) ||
    aspectRatio <= 0 ||
    !Number.isFinite(originalWidth) ||
    !Number.isFinite(originalHeight) ||
    originalWidth <= 0 ||
    originalHeight <= 0
  ) {
    throw new ProcessingError("Aspect ratio and image dimensions must be positive.");
  }
  const originalRatio = originalWidth / originalHeight;
  let width = 1;
  let height = 1;
  if (aspectRatio > originalRatio) {
    width = 1;
    height = originalRatio / aspectRatio;
  } else {
    height = 1;
    width = aspectRatio / originalRatio;
  }
  return {
    x: (1 - width) / 2,
    y: (1 - height) / 2,
    width,
    height,
  };
}

/**
 * Convert a normalized (0..1) crop rectangle into a validated pixel rectangle
 * clamped inside the source image bounds.
 */
export function computePixelCropRect(
  sourceWidth: number,
  sourceHeight: number,
  crop: NormalizedCropRect
): { sx: number; sy: number; sw: number; sh: number } {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    throw new ProcessingError("Source image dimensions must be positive.");
  }
  if (
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y) ||
    !Number.isFinite(crop.width) ||
    !Number.isFinite(crop.height)
  ) {
    throw new ProcessingError("Crop values must be finite numbers.");
  }

  const x = Math.min(0.99, Math.max(0, crop.x));
  const y = Math.min(0.99, Math.max(0, crop.y));
  const maxWidth = 1 - x;
  const maxHeight = 1 - y;
  const width = Math.min(maxWidth, Math.max(0.01, crop.width));
  const height = Math.min(maxHeight, Math.max(0.01, crop.height));

  const sx = Math.min(Math.round(sourceWidth - 1), Math.round(x * sourceWidth));
  const sy = Math.min(
    Math.round(sourceHeight - 1),
    Math.round(y * sourceHeight)
  );
  const sw = Math.max(1, Math.min(sourceWidth - sx, Math.round(width * sourceWidth)));
  const sh = Math.max(
    1,
    Math.min(sourceHeight - sy, Math.round(height * sourceHeight))
  );

  return { sx, sy, sw, sh };
}

/**
 * Resolve output pixel dimensions from an optional width/height pair while
 * preserving the cropped region's aspect ratio when only one side is given.
 */
export function resolveCropOutputDimensions(
  cropWidth: number,
  cropHeight: number,
  outputWidth?: number,
  outputHeight?: number,
  preserveAspect = true
): { width: number; height: number } {
  const hasW = outputWidth !== undefined && Number.isFinite(outputWidth) && outputWidth > 0;
  const hasH =
    outputHeight !== undefined && Number.isFinite(outputHeight) && outputHeight > 0;

  if (hasW && hasH) {
    const w = Math.max(1, Math.round(outputWidth as number));
    if (preserveAspect) {
      return {
        width: w,
        height: Math.max(1, Math.round((w * cropHeight) / cropWidth)),
      };
    }
    return { width: w, height: Math.max(1, Math.round(outputHeight as number)) };
  }
  if (hasW) {
    return {
      width: Math.max(1, Math.round(outputWidth as number)),
      height: Math.max(1, Math.round(((outputWidth as number) * cropHeight) / cropWidth)),
    };
  }
  if (hasH) {
    return {
      width: Math.max(1, Math.round(((outputHeight as number) * cropWidth) / cropHeight)),
      height: Math.max(1, Math.round(outputHeight as number)),
    };
  }
  return { width: Math.max(1, cropWidth), height: Math.max(1, cropHeight) };
}

/**
 * Crop an image in the browser using normalized coordinates and export the
 * selected region, optionally resizing it to explicit pixel dimensions.
 */
export async function cropImage(
  file: File,
  options: CropImageOptions
): Promise<CropImageResult> {
  assertImageOutputFormat(options.format);

  const decoded = await decodeImageFile(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    const effectiveCrop =
      options.aspectRatio !== undefined
        ? computeAspectCropRect(
            options.aspectRatio,
            decoded.width,
            decoded.height
          )
        : options.crop;
    const { sx, sy, sw, sh } = computePixelCropRect(
      decoded.width,
      decoded.height,
      effectiveCrop
    );
    const { width: outW, height: outH } = resolveCropOutputDimensions(
      sw,
      sh,
      options.outputWidth,
      options.outputHeight,
      options.preserveAspect !== false
    );
    assertSafeImageDimensions(outW, outH, file.name);

    canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }
    if (options.format === "image/jpeg") {
      fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
    }
    ctx.drawImage(decoded.source, sx, sy, sw, sh, 0, 0, outW, outH);

    const blob = await encodeCanvasToFormat(canvas, options.format, options.quality);
    const label = IMAGE_FORMAT_LABEL[options.format];
    const dimensionsChanged = outW !== decoded.width || outH !== decoded.height;

    return {
      blob,
      filename: buildOutputFilename(
        file.name,
        `cropped-${outW}x${outH}`,
        IMAGE_FORMAT_EXTENSION[options.format]
      ),
      originalWidth: decoded.width,
      originalHeight: decoded.height,
      outputWidth: outW,
      outputHeight: outH,
      cropX: sx,
      cropY: sy,
      cropWidth: sw,
      cropHeight: sh,
      outputFormat: options.format,
      outputFormatLabel: label,
      dimensionsChanged,
      note: `Cropped region (${sx}, ${sy}) ${sw}×${sh}px from ${decoded.width}×${decoded.height}px to ${outW}×${outH}px ${label}.`,
    };
  } finally {
    if (canvas) {
      disposeCanvas(canvas);
    }
    decoded.release();
  }
}

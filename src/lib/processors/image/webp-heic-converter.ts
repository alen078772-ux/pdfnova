"use client";

import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type TargetImageFormat = "image/webp" | "image/jpeg" | "image/png";

export interface WebpHeicConvertOptions {
  readonly outputFormat: TargetImageFormat;
  readonly quality: number;
}

export interface WebpHeicConvertResult extends ProcessingResult {
  readonly originalFormat: string;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly originalBytes: number;
  readonly outputFormat: TargetImageFormat;
  readonly outputBytes: number;
}

const FORMAT_EXT: Record<TargetImageFormat, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/**
 * Determine whether a File looks like a HEIC/HEIF image based on extension or MIME type.
 */
export function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const mime = file.type.toLowerCase();
  return (
    name.endsWith(".heic") ||
    name.endsWith(".heif") ||
    mime === "image/heic" ||
    mime === "image/heif"
  );
}

/**
 * Detect a readable source format label for display.
 */
export function detectSourceFormatLabel(file: File): string {
  const name = file.name.toLowerCase();
  if (name.endsWith(".heic") || file.type === "image/heic") return "HEIC";
  if (name.endsWith(".heif") || file.type === "image/heif") return "HEIF";
  if (name.endsWith(".webp") || file.type === "image/webp") return "WebP";
  if (name.endsWith(".png") || file.type === "image/png") return "PNG";
  if (
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    file.type === "image/jpeg"
  ) {
    return "JPG";
  }
  return file.type || "Image";
}

async function decodeHeicToBlob(file: File): Promise<Blob> {
  try {
    const heic2anyModule = await import("heic2any");
    const heic2any = heic2anyModule.default;
    const converted = await heic2any({
      blob: file,
      toType: "image/png",
    });
    const resultBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!(resultBlob instanceof Blob) || resultBlob.size === 0) {
      throw new Error("Empty HEIC conversion output.");
    }
    return resultBlob;
  } catch {
    throw new ProcessingError(
      `This browser could not decode "${file.name}" as a supported HEIC/HEIF image. Try exporting as JPG or PNG on your device if it uses an unsupported HEIC variant.`
    );
  }
}

/**
 * Convert JPG, PNG, WebP, or HEIC/HEIF images locally to WebP, JPG, or PNG.
 */
export async function convertWebpOrHeicFile(
  file: File,
  options: WebpHeicConvertOptions
): Promise<WebpHeicConvertResult> {
  if (file.size === 0) {
    throw new ProcessingError(`"${file.name}" is empty (0 bytes).`);
  }

  const originalFormat = detectSourceFormatLabel(file);
  let decodableFile: File = file;

  if (isHeicFile(file)) {
    const pngBlob = await decodeHeicToBlob(file);
    decodableFile = new File([pngBlob], `${file.name}.png`, {
      type: "image/png",
    });
  }

  const decoded = await decodeImageFile(decodableFile);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, decoded.width);
  canvas.height = Math.max(1, decoded.height);

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }

    if (options.outputFormat === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);

    const quality =
      options.outputFormat === "image/png"
        ? undefined
        : Math.min(1, Math.max(0.1, options.quality));

    const blob = await canvasToBlob(canvas, options.outputFormat, quality);
    if (blob.type && blob.type !== options.outputFormat) {
      throw new ProcessingError(
        `This browser does not support encoding "${options.outputFormat}" images.`
      );
    }

    return {
      blob,
      filename: buildOutputFilename(
        file.name,
        "converted",
        FORMAT_EXT[options.outputFormat]
      ),
      originalFormat,
      originalWidth: decoded.width,
      originalHeight: decoded.height,
      originalBytes: file.size,
      outputFormat: options.outputFormat,
      outputBytes: blob.size,
    };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}


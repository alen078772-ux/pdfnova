"use client";

import JSZip from "jszip";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type ConvertImageFormat = "image/jpeg" | "image/png" | "image/webp";

export interface ImageConverterOptions {
  readonly outputFormat: ConvertImageFormat;
  readonly quality: number;
}

const FORMAT_EXTENSION: Record<ConvertImageFormat, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

async function convertSingleImage(
  file: File,
  options: ImageConverterOptions
): Promise<ProcessingResult> {
  const decoded = await decodeImageFile(file);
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
        FORMAT_EXTENSION[options.outputFormat]
      ),
    };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Convert one or multiple images between JPG, PNG, and WebP locally in the browser.
 * Returns a single image Blob for 1 file or a ZIP archive for batch conversions.
 */
export async function convertImageFiles(
  files: readonly File[],
  options: ImageConverterOptions
): Promise<ProcessingResult> {
  if (files.length === 0) {
    throw new ProcessingError("Select at least one image to convert.");
  }

  if (files.length === 1) {
    return convertSingleImage(files[0], options);
  }

  const zip = new JSZip();
  const ext = FORMAT_EXTENSION[options.outputFormat];

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    const converted = await convertSingleImage(file, options);
    const buffer = await converted.blob.arrayBuffer();
    const base = sanitizeBaseName(file.name, `image-${i + 1}`);
    zip.file(`${base}-${i + 1}.${ext}`, buffer);
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  if (zipBlob.size === 0) {
    throw new ProcessingError("Generated ZIP archive was empty.");
  }

  return {
    blob: zipBlob,
    filename: `kagojkit-converted-images-${ext}.zip`,
  };
}


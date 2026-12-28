"use client";

import JSZip from "jszip";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError, getErrorMessage } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  sanitizeBaseName,
  sanitizeDownloadFilename,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type TargetImageFormat = "image/webp" | "image/jpeg" | "image/png";

export interface WebpHeicConvertOptions {
  readonly outputFormat: TargetImageFormat;
  readonly quality: number;
  readonly signal?: AbortSignal;
}

export interface WebpHeicConvertResult extends ProcessingResult {
  readonly originalFormat: string;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly originalBytes: number;
  readonly outputFormat: TargetImageFormat;
  readonly outputBytes: number;
}

export interface BatchItemResult {
  readonly id: string;
  readonly sourceName: string;
  readonly sourceBytes: number;
  readonly status: "success" | "error";
  readonly result?: WebpHeicConvertResult;
  readonly zipFilename?: string;
  readonly error?: string;
}

export interface BatchConvertProgress {
  readonly completed: number;
  readonly total: number;
  readonly currentFile: string;
}

export interface BatchConvertOptions extends WebpHeicConvertOptions {
  readonly maxFiles?: number;
  readonly maxFileSizeBytes?: number;
  readonly onProgress?: (progress: BatchConvertProgress) => void;
  readonly convertFile?: (
    file: File,
    options: WebpHeicConvertOptions
  ) => Promise<WebpHeicConvertResult>;
}

export interface BatchConvertSummary {
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly items: readonly BatchItemResult[];
  readonly zipResult: ProcessingResult | null;
}

const FORMAT_EXT: Record<TargetImageFormat, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

const SUPPORTED_INPUT_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
]);

const SUPPORTED_INPUT_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

/**
 * Validate whether a target MIME type is supported for conversion output.
 */
export function isTargetImageFormat(value: string): value is TargetImageFormat {
  return (
    value === "image/webp" || value === "image/jpeg" || value === "image/png"
  );
}

/**
 * Validate whether a file has a supported input extension or MIME type.
 */
export function isSupportedWebpHeicInput(file: {
  readonly name: string;
  readonly type: string;
}): boolean {
  const lowerName = file.name.toLowerCase();
  const dotIndex = lowerName.lastIndexOf(".");
  const ext = dotIndex >= 0 ? lowerName.slice(dotIndex) : "";
  const mime = file.type.toLowerCase();
  return SUPPORTED_INPUT_EXTENSIONS.has(ext) || SUPPORTED_INPUT_MIMES.has(mime);
}

/**
 * Generate a unique, predictable filename for batch outputs and ZIP entries.
 */
export function buildUniqueBatchOutputFilename(
  originalFilename: string,
  targetFormat: TargetImageFormat,
  usedNames: Set<string>
): string {
  const ext = FORMAT_EXT[targetFormat];
  const baseCandidate = buildOutputFilename(originalFilename, "converted", ext);
  const lowerBase = baseCandidate.toLowerCase();

  if (!usedNames.has(lowerBase)) {
    usedNames.add(lowerBase);
    return baseCandidate;
  }

  const cleanBase = sanitizeBaseName(originalFilename);
  let counter = 2;
  while (true) {
    const candidate = `${cleanBase}-converted-${counter}.${ext}`;
    const lowerCandidate = candidate.toLowerCase();
    if (!usedNames.has(lowerCandidate)) {
      usedNames.add(lowerCandidate);
      return candidate;
    }
    counter += 1;
  }
}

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
  if (!isSupportedWebpHeicInput(file)) {
    throw new ProcessingError(
      `"${file.name}" is not a supported JPG, PNG, WebP, or HEIC/HEIF image.`
    );
  }
  if (!isTargetImageFormat(options.outputFormat)) {
    throw new ProcessingError(
      `Unsupported target format "${String(options.outputFormat)}".`
    );
  }
  if (!Number.isFinite(options.quality)) {
    throw new ProcessingError("Image quality must be a finite number.");
  }
  if (options.signal?.aborted) {
    throw new ProcessingError("Image conversion cancelled.");
  }

  const originalFormat = detectSourceFormatLabel(file);
  let decoded;

  if (isHeicFile(file)) {
    // Prefer native HEIC decoding (macOS/iOS Safari) to avoid unnecessary WASM memory overhead.
    try {
      decoded = await decodeImageFile(file);
    } catch (err) {
      if (err instanceof ProcessingError && options.signal?.aborted) {
        throw err;
      }
      if (options.signal?.aborted) {
        throw new ProcessingError("Image conversion cancelled.");
      }
      const pngBlob = await decodeHeicToBlob(file);
      if (options.signal?.aborted) {
        throw new ProcessingError("Image conversion cancelled.");
      }
      const decodableFile = new File([pngBlob], `${file.name}.png`, {
        type: "image/png",
      });
      decoded = await decodeImageFile(decodableFile);
    }
  } else {
    decoded = await decodeImageFile(file);
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, decoded.width);
  canvas.height = Math.max(1, decoded.height);

  try {
    if (options.signal?.aborted) {
      throw new ProcessingError("Image conversion cancelled.");
    }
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
    if (options.signal?.aborted) {
      throw new ProcessingError("Image conversion cancelled.");
    }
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

/**
 * Package successful non-empty batch conversion results into a single ZIP archive.
 * Returns null if no successful outputs exist.
 */
export async function createZipFromBatchResults(
  items: readonly BatchItemResult[],
  targetFormat: TargetImageFormat
): Promise<ProcessingResult | null> {
  const successfulItems = items.filter(
    (item): item is BatchItemResult & { result: WebpHeicConvertResult } =>
      item.status === "success" &&
      Boolean(item.result) &&
      (item.result?.blob.size ?? 0) > 0
  );

  if (successfulItems.length === 0) {
    return null;
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const item of successfulItems) {
    const safeZipName = item.zipFilename
      ? sanitizeDownloadFilename(
          item.zipFilename,
          `${sanitizeBaseName(item.sourceName)}-converted.${FORMAT_EXT[targetFormat]}`
        )
      : null;
    const entryName =
      safeZipName && !usedNames.has(safeZipName.toLowerCase())
        ? (usedNames.add(safeZipName.toLowerCase()), safeZipName)
        : buildUniqueBatchOutputFilename(
            item.sourceName,
            targetFormat,
            usedNames
          );

    const buffer = await item.result.blob.arrayBuffer();
    if (buffer.byteLength > 0) {
      zip.file(entryName, buffer);
    }
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  if (zipBlob.size === 0) {
    return null;
  }

  const ext = FORMAT_EXT[targetFormat];
  return {
    blob: zipBlob,
    filename: `kagojkit-webp-heic-converted-${ext}.zip`,
  };
}

/**
 * Convert multiple JPG, PNG, WebP, or HEIC/HEIF images sequentially in the browser.
 * Failed files are recorded individually without invalidating successful conversions.
 */
export async function convertWebpOrHeicBatch(
  files: readonly File[],
  options: BatchConvertOptions
): Promise<BatchConvertSummary> {
  if (files.length === 0) {
    throw new ProcessingError("Select at least one image to convert.");
  }

  if (!isTargetImageFormat(options.outputFormat)) {
    throw new ProcessingError(
      `Unsupported target format "${options.outputFormat}".`
    );
  }

  if (options.maxFiles && files.length > options.maxFiles) {
    throw new ProcessingError(
      `You can convert up to ${options.maxFiles} files in one batch.`
    );
  }
  if (options.signal?.aborted) {
    throw new ProcessingError("Batch conversion cancelled.");
  }

  const convertSingle = options.convertFile ?? convertWebpOrHeicFile;
  const usedNames = new Set<string>();
  const items: BatchItemResult[] = [];

  for (let i = 0; i < files.length; i += 1) {
    if (options.signal?.aborted) {
      throw new ProcessingError("Batch conversion cancelled.");
    }
    const file = files[i];
    const id = `${i}-${file.name}`;
    options.onProgress?.({
      completed: i,
      total: files.length,
      currentFile: file.name,
    });

    try {
      if (!isSupportedWebpHeicInput(file)) {
        throw new ProcessingError(
          `"${file.name}" is not a supported JPG, PNG, WebP, or HEIC/HEIF image.`
        );
      }
      if (file.size === 0) {
        throw new ProcessingError(`"${file.name}" is empty (0 bytes).`);
      }
      if (options.maxFileSizeBytes && file.size > options.maxFileSizeBytes) {
        throw new ProcessingError(
          `"${file.name}" exceeds the per-file size limit.`
        );
      }

      const result = await convertSingle(file, {
        outputFormat: options.outputFormat,
        quality: options.quality,
        signal: options.signal,
      });

      const uniqueName = buildUniqueBatchOutputFilename(
        file.name,
        options.outputFormat,
        usedNames
      );

      items.push({
        id,
        sourceName: file.name,
        sourceBytes: file.size,
        status: "success",
        result: {
          ...result,
          filename: uniqueName,
        },
        zipFilename: uniqueName,
      });
    } catch (error) {
      if (options.signal?.aborted) {
        throw new ProcessingError("Batch conversion cancelled.");
      }
      items.push({
        id,
        sourceName: file.name,
        sourceBytes: file.size,
        status: "error",
        error: getErrorMessage(error, `Failed to convert "${file.name}".`),
      });
    }
  }

  options.onProgress?.({
    completed: files.length,
    total: files.length,
    currentFile: "",
  });

  const succeeded = items.filter((item) => item.status === "success").length;
  const failed = items.length - succeeded;
  const zipResult =
    items.length > 1 && succeeded > 0
      ? await createZipFromBatchResults(items, options.outputFormat)
      : null;

  return {
    total: items.length,
    succeeded,
    failed,
    items,
    zipResult,
  };
}


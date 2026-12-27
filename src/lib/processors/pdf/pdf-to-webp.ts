"use client";

import JSZip from "jszip";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  canvasToBlob,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import { parsePageRanges } from "@/lib/processors/shared/pdf";
import { fillCanvasBackground } from "@/lib/processors/image/image-output";
import type { ProcessingResult } from "@/types/file-tool";

export type WebpQualityPreset = "high" | "balanced" | "small" | "custom";

export interface PdfToWebpOptions {
  readonly qualityPreset: WebpQualityPreset;
  readonly customQuality?: number; // 0.1 - 1.0
  readonly scale: number; // 1.0 - 3.0
  readonly pageSelectionMode: "all" | "range";
  readonly pageRange?: string;
}

const QUALITY_PRESET_MAP: Record<WebpQualityPreset, number> = {
  high: 0.92,
  balanced: 0.75,
  small: 0.5,
  custom: 0.8,
};

export async function pdfFileToWebp(
  file: File,
  options: PdfToWebpOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  const pdfjs = await getPdfJs();

  const scale = Math.min(3, Math.max(0.5, options.scale));
  const quality =
    options.qualityPreset === "custom"
      ? Math.min(1, Math.max(0.05, options.customQuality ?? 0.8))
      : QUALITY_PRESET_MAP[options.qualityPreset];

  const loadingTask = pdfjs.getDocument({ data: bytes });
  let pdfDocument: Awaited<typeof loadingTask.promise>;

  try {
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => {});
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("password")) {
      throw new ProcessingError(`"${file.name}" is password-protected and cannot be converted.`);
    }
    throw new ProcessingError(`"${file.name}" could not be parsed as a valid PDF.`);
  }

  const totalPages = pdfDocument.numPages;
  if (totalPages === 0) {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
    throw new ProcessingError("This PDF contains no pages to convert.");
  }

  let targetIndices: number[];
  if (options.pageSelectionMode === "range" && options.pageRange) {
    try {
      targetIndices = Array.from(new Set(parsePageRanges(options.pageRange, totalPages))).sort(
        (a, b) => a - b
      );
    } catch (err) {
      await pdfDocument.cleanup().catch(() => {});
      await loadingTask.destroy().catch(() => {});
      throw err;
    }
  } else {
    targetIndices = Array.from({ length: totalPages }, (_, i) => i);
  }

  if (targetIndices.length === 0) {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
    throw new ProcessingError("No pages matched the selected range.");
  }

  const baseName = sanitizeBaseName(file.name);

  try {
    if (targetIndices.length === 1) {
      const pageNum = targetIndices[0] + 1;
      const page = await pdfDocument.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        disposeCanvas(canvas);
        page.cleanup();
        throw new ProcessingError("Canvas 2D context is unavailable.");
      }

      try {
        fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
        await page.render({ canvas, viewport }).promise;

        const blob = await canvasToBlob(canvas, "image/webp", quality);
        if (blob.type && blob.type !== "image/webp") {
          throw new ProcessingError(
            "This browser does not support WebP encoding or silently fell back to another format."
          );
        }

        return {
          blob,
          filename: `${baseName}-page-${String(pageNum).padStart(3, "0")}.webp`,
        };
      } finally {
        disposeCanvas(canvas);
        page.cleanup();
      }
    }

    const zip = new JSZip();
    for (const idx of targetIndices) {
      const pageNum = idx + 1;
      const page = await pdfDocument.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        disposeCanvas(canvas);
        page.cleanup();
        throw new ProcessingError("Canvas 2D context is unavailable.");
      }

      let imageBlob: Blob;
      try {
        fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
        await page.render({ canvas, viewport }).promise;
        imageBlob = await canvasToBlob(canvas, "image/webp", quality);
      } finally {
        disposeCanvas(canvas);
        page.cleanup();
      }

      const buffer = await imageBlob.arrayBuffer();
      zip.file(`${baseName}-page-${String(pageNum).padStart(3, "0")}.webp`, buffer);
    }

    const zipBlob = await zip.generateAsync({ type: "blob" });
    if (zipBlob.size === 0) {
      throw new ProcessingError("Generated WebP ZIP archive was empty.");
    }

    return {
      blob: zipBlob,
      filename: buildOutputFilename(file.name, "webp-pages", "zip"),
    };
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

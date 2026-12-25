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
import type { ProcessingResult } from "@/types/file-tool";

export interface PdfToImageOptions {
  readonly scale: number;
  readonly quality: number;
  readonly format: "jpeg" | "png";
}

/**
 * Render all pages of a browser PDF File into JPEG or PNG images (or a ZIP archive for multi-page PDFs).
 */
export async function pdfFileToImage(
  file: File,
  options: PdfToImageOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  const pdfjs = await getPdfJs();

  const scale = Math.min(3, Math.max(0.5, options.scale));
  const quality = Math.min(1, Math.max(0.1, options.quality));

  const loadingTask = pdfjs.getDocument({ data: bytes });
  let pdfDocument: Awaited<typeof loadingTask.promise>;
  try {
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => {});
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("password")) {
      throw new ProcessingError(
        `"${file.name}" is password-protected and cannot be rendered.`
      );
    }
    throw new ProcessingError(
      `"${file.name}" could not be rendered as a valid PDF.`
    );
  }

  const totalPages = pdfDocument.numPages;
  const baseName = sanitizeBaseName(file.name);

  try {
    if (totalPages === 0) {
      throw new ProcessingError("This PDF contains no pages to convert.");
    }
    if (totalPages === 1) {
      const page = await pdfDocument.getPage(1);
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
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvas, viewport }).promise;
        const format = options.format === "png" ? "image/png" : "image/jpeg";
        const imageBlob = await canvasToBlob(canvas, format, options.quality);

        return {
          blob: imageBlob,
          filename: buildOutputFilename(file.name, `page-1`, options.format),
        };
      } finally {
        disposeCanvas(canvas);
        page.cleanup();
      }
    }

    const zip = new JSZip();

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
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
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvas, viewport }).promise;
        const format = options.format === "png" ? "image/png" : "image/jpeg";
        imageBlob = await canvasToBlob(canvas, format, options.quality);
      } finally {
        disposeCanvas(canvas);
        page.cleanup();
      }

      const imageBuffer = await imageBlob.arrayBuffer();
      zip.file(`${baseName}-page-${pageNum}.${options.format}`, imageBuffer);
    }

    const zipBlob = await zip.generateAsync({ type: "blob" });
    if (zipBlob.size === 0) {
      throw new ProcessingError(`Generated ${options.format.toUpperCase()} ZIP archive was empty.`);
    }

    return {
      blob: zipBlob,
      filename: buildOutputFilename(file.name, ` ${options.format.toUpperCase()}-pages`, "zip"),
    };
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}
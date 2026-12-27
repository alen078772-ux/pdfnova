"use client";

import JSZip from "jszip";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
  sanitizeBaseName,
  createBlob,
} from "@/lib/processors/shared/files";
import { parsePageRanges } from "@/lib/processors/shared/pdf";
import { fillCanvasBackground } from "@/lib/processors/image/image-output";
import type { ProcessingResult } from "@/types/file-tool";

export interface PdfToSvgOptions {
  readonly pageSelectionMode: "all" | "range";
  readonly pageRange?: string;
}

export async function pdfFileToSvg(
  file: File,
  options: PdfToSvgOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  const pdfjs = await getPdfJs();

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
      const svg = await renderPdfPageAsRasterSvg(pdfDocument, pageNum);
      
      return {
        blob: createBlob(new TextEncoder().encode(svg), "image/svg+xml"),
        filename: `${baseName}-page-${String(pageNum).padStart(3, "0")}.svg`,
      };
    }

    const zip = new JSZip();
    for (const idx of targetIndices) {
      const pageNum = idx + 1;
      const svg = await renderPdfPageAsRasterSvg(pdfDocument, pageNum);
      zip.file(`${baseName}-page-${String(pageNum).padStart(3, "0")}.svg`, svg);
    }

    const zipBlob = await zip.generateAsync({ type: "blob" });
    if (zipBlob.size === 0) {
      throw new ProcessingError("Generated SVG ZIP archive was empty.");
    }

    return {
      blob: zipBlob,
      filename: buildOutputFilename(file.name, "svg-pages", "zip"),
    };
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function renderPdfPageAsRasterSvg(pdfDocument: any, pageNum: number): Promise<string> {
  const page = await pdfDocument.getPage(pageNum);
  const viewport = page.getViewport({ scale: 2.0 }); // Use high scale for quality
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
    
    const dataUrl = canvas.toDataURL("image/png");
    
    // Construct sanitized raster-backed SVG
    return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<svg width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <image width="${canvas.width}" height="${canvas.height}" xlink:href="${dataUrl}" />
</svg>`;
  } finally {
    disposeCanvas(canvas);
    page.cleanup();
  }
}

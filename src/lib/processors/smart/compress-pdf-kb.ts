"use client";

import { PDFDocument } from "pdf-lib";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  canvasToBlob,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  formatFileSize,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export interface CompressPdfProgress {
  readonly percent: number;
  readonly message: string;
}

export interface CompressPdfKbOptions {
  readonly targetKb: number;
  readonly onProgress?: (progress: CompressPdfProgress) => void;
}

export interface CompressPdfKbResult extends ProcessingResult {
  readonly pageCount: number;
  readonly originalBytes: number;
  readonly actualBytes: number;
  readonly targetBytes: number;
  readonly reductionPercent: number;
  readonly targetReached: boolean;
  readonly qualityLossWarning: boolean;
  readonly note: string;
}

interface RenderedPage {
  readonly widthPt: number;
  readonly heightPt: number;
  readonly canvas: HTMLCanvasElement;
}

/**
 * Render PDF pages via pdfjs-dist and iteratively adjust JPEG quality and resolution
 * to approach a target KB size while preserving page dimensions and order.
 */
export async function compressPdfToKb(
  file: File,
  options: CompressPdfKbOptions
): Promise<CompressPdfKbResult> {
  if (
    !Number.isFinite(options.targetKb) ||
    options.targetKb < 10 ||
    options.targetKb > 51200
  ) {
    throw new ProcessingError(
      "Target size must be between 10 KB and 51,200 KB (50 MB)."
    );
  }

  const bytes = await readFileAsBytes(file);
  const originalBytes = bytes.byteLength;
  const targetBytes = Math.round(options.targetKb * 1024);

  options.onProgress?.({ percent: 5, message: "Reading PDF structure..." });

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: bytes });
  let pdfDocument: Awaited<typeof loadingTask.promise>;

  try {
    pdfDocument = await loadingTask.promise;
  } catch (error) {
    await loadingTask.destroy().catch(() => {});
    const msg = error instanceof Error ? error.message.toLowerCase() : "";
    if (msg.includes("password")) {
      throw new ProcessingError(
        `"${file.name}" is password-protected and cannot be compressed.`
      );
    }
    throw new ProcessingError(
      `"${file.name}" could not be parsed as a valid PDF.`
    );
  }

  const totalPages = pdfDocument.numPages;
  if (totalPages === 0) {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
    throw new ProcessingError("This PDF contains no pages.");
  }

  const attempts: ReadonlyArray<{
    readonly scale: number;
    readonly quality: number;
  }> = [
    { scale: 1.5, quality: 0.78 },
    { scale: 1.25, quality: 0.65 },
    { scale: 1.0, quality: 0.55 },
    { scale: 0.85, quality: 0.45 },
    { scale: 0.7, quality: 0.35 },
    { scale: 0.55, quality: 0.25 },
  ];

  let bestBlob: Blob | null = null;
  let usedLowQuality = false;

  try {
    for (let attemptIdx = 0; attemptIdx < attempts.length; attemptIdx += 1) {
      const attempt = attempts[attemptIdx];
      const renderedPages: RenderedPage[] = [];

      const basePercent = 10 + Math.round((attemptIdx / attempts.length) * 85);
      options.onProgress?.({
        percent: basePercent,
        message: `Pass ${attemptIdx + 1}/${attempts.length} (${Math.round(attempt.quality * 100)}% quality)...`,
      });

      try {
        for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
          const page = await pdfDocument.getPage(pageNum);
          const baseViewport = page.getViewport({ scale: 1 });
          const renderViewport = page.getViewport({ scale: attempt.scale });

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));

          const ctx = canvas.getContext("2d");
          if (!ctx) {
            disposeCanvas(canvas);
            throw new ProcessingError("Canvas 2D context is unavailable.");
          }

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvas, viewport: renderViewport }).promise;
          page.cleanup();

          renderedPages.push({
            widthPt: baseViewport.width,
            heightPt: baseViewport.height,
            canvas,
          });
        }

        const outDoc = await PDFDocument.create();
        for (const item of renderedPages) {
          const jpgBlob = await canvasToBlob(
            item.canvas,
            "image/jpeg",
            attempt.quality
          );
          const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
          const embedded = await outDoc.embedJpg(jpgBytes);
          const outPage = outDoc.addPage([item.widthPt, item.heightPt]);
          outPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: item.widthPt,
            height: item.heightPt,
          });
        }

        const candidateBlob = await savePdfBlob(outDoc);
        if (!bestBlob || candidateBlob.size < bestBlob.size) {
          bestBlob = candidateBlob;
          usedLowQuality = attempt.quality <= 0.45;
        }

        if (candidateBlob.size <= targetBytes) {
          bestBlob = candidateBlob;
          usedLowQuality = attempt.quality <= 0.45;
          break;
        }
      } finally {
        for (const item of renderedPages) {
          disposeCanvas(item.canvas);
        }
      }
    }
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }

  options.onProgress?.({ percent: 100, message: "Compression complete." });

  if (!bestBlob) {
    throw new ProcessingError("Failed to generate compressed PDF output.");
  }

  const actualBytes = bestBlob.size;
  const targetReached = actualBytes <= targetBytes;
  const reductionPercent =
    originalBytes > 0
      ? Math.round(((originalBytes - actualBytes) / originalBytes) * 100)
      : 0;

  let note: string;
  if (targetReached) {
    note = `Compressed to ${formatFileSize(actualBytes)} (target ${formatFileSize(targetBytes)}).${
      usedLowQuality
        ? " Note: Aggressive quality/resolution reduction was required to meet this target."
        : ""
    }`;
  } else {
    note = `Target ${formatFileSize(targetBytes)} could not be reached without unacceptable readability loss. Closest output is ${formatFileSize(actualBytes)}.`;
  }

  return {
    blob: bestBlob,
    filename: buildOutputFilename(
      file.name,
      `compressed-${Math.round(options.targetKb)}kb`,
      "pdf"
    ),
    pageCount: totalPages,
    originalBytes,
    actualBytes,
    targetBytes,
    reductionPercent,
    targetReached,
    qualityLossWarning: usedLowQuality || !targetReached,
    note,
  };
}

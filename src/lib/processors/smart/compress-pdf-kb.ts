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
  createBlob,
  formatFileSize,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type CompressionPresetId =
  | "recommended"
  | "maximum"
  | "high_quality"
  | "custom";

export type CustomCompressionStrategy = "structural" | "reencode";

export type OptimizationKind = "structural" | "reencoded" | "none";

export interface CompressionPresetDefinition {
  readonly id: CompressionPresetId;
  readonly label: string;
  readonly summary: string;
  readonly tradeOff: string;
  readonly preservesVectors: boolean;
}

export const COMPRESSION_PRESETS: readonly CompressionPresetDefinition[] = [
  {
    id: "recommended",
    label: "Recommended",
    summary: "Balanced size and quality",
    tradeOff:
      "Applies lossless structural optimization first; re-encodes image-heavy pages only when it achieves meaningful savings.",
    preservesVectors: true,
  },
  {
    id: "maximum",
    label: "Maximum Compression",
    summary: "Smallest file size",
    tradeOff:
      "Aggressively downscales and re-encodes pages as JPEG. Reduces text sharpness and vector editability.",
    preservesVectors: false,
  },
  {
    id: "high_quality",
    label: "High Quality",
    summary: "Zero visual quality loss",
    tradeOff:
      "Uses lossless structural and object-stream optimization only. Already-compact PDFs may show minimal or no reduction.",
    preservesVectors: true,
  },
  {
    id: "custom",
    label: "Custom",
    summary: "Manual controls",
    tradeOff:
      "Configure strategy, JPEG quality, render scale, metadata removal, and an optional KB target.",
    preservesVectors: false,
  },
];

export interface CompressPdfProgress {
  readonly percent: number;
  readonly message: string;
}

export interface CompressPdfKbOptions {
  readonly preset?: CompressionPresetId;
  readonly targetKb?: number | null;
  readonly customStrategy?: CustomCompressionStrategy;
  readonly jpegQuality?: number;
  readonly renderScale?: number;
  readonly stripMetadata?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: CompressPdfProgress) => void;
}

export interface CompressPdfKbResult extends ProcessingResult {
  readonly preset: CompressionPresetId;
  readonly optimizationKind: OptimizationKind;
  readonly pageCount: number;
  readonly originalBytes: number;
  readonly actualBytes: number;
  readonly bytesSaved: number;
  readonly targetBytes: number | null;
  readonly reductionPercent: number;
  readonly targetReached: boolean;
  readonly noSavings: boolean;
  readonly qualityLossWarning: boolean;
  readonly preservesVectors: boolean;
  readonly note: string;
}

/**
 * Enforce truthful target-KB behavior for batch processing: when a target was
 * requested and the actual output bytes exceed it, fail the item with the real
 * achievable size instead of reporting success or adding it to a success ZIP.
 */
export function assertCompressTargetReached(
  result: CompressPdfKbResult
): void {
  if (result.targetBytes === null || result.targetReached) {
    return;
  }
  throw new ProcessingError(
    `Target ${formatFileSize(result.targetBytes)} not reached. Closest achievable output was ${formatFileSize(result.actualBytes)} (${result.reductionPercent}% reduction, ${result.pageCount} pages).`
  );
}

interface RenderedPage {
  readonly widthPt: number;
  readonly heightPt: number;
  readonly canvas: HTMLCanvasElement;
}

interface ReencodeAttempt {
  readonly scale: number;
  readonly quality: number;
}

const MAX_COMPRESS_BYTES = 100 * 1024 * 1024; // 100 MB safety cap

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ProcessingError("PDF compression cancelled by user.");
  }
}

/**
 * Apply lossless structural / object-stream optimization via pdf-lib without rasterizing pages.
 */
async function tryStructuralOptimization(
  bytes: Uint8Array,
  stripMetadata: boolean
): Promise<{ blob: Blob; pageCount: number; isEncrypted: boolean }> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    if (msg.includes("encrypt") || msg.includes("password")) {
      return {
        blob: createBlob(bytes, "application/pdf"),
        pageCount: 0,
        isEncrypted: true,
      };
    }
    throw err;
  }

  const pageCount = doc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  if (stripMetadata) {
    doc.setTitle("");
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    doc.setCreator("");
    doc.setProducer("");
  }

  const outBytes = await doc.save({
    useObjectStreams: true,
    addDefaultPage: false,
    updateFieldAppearances: false,
  });

  return {
    blob: createBlob(outBytes, "application/pdf"),
    pageCount,
    isEncrypted: false,
  };
}

/**
 * Estimate output size before running full compression (non-binding heuristic).
 */
export function estimateCompressedSizeRange(
  originalBytes: number,
  preset: CompressionPresetId
): { minBytes: number; maxBytes: number } {
  if (originalBytes <= 0) return { minBytes: 0, maxBytes: 0 };
  switch (preset) {
    case "high_quality":
      return {
        minBytes: Math.round(originalBytes * 0.75),
        maxBytes: originalBytes,
      };
    case "recommended":
      return {
        minBytes: Math.round(originalBytes * 0.3),
        maxBytes: Math.round(originalBytes * 0.85),
      };
    case "maximum":
      return {
        minBytes: Math.round(originalBytes * 0.12),
        maxBytes: Math.round(originalBytes * 0.55),
      };
    case "custom":
    default:
      return {
        minBytes: Math.round(originalBytes * 0.2),
        maxBytes: originalBytes,
      };
  }
}

/**
 * Compress a PDF locally in the browser using smart presets or an optional KB target.
 * Always preserves page count, dimensions, and orientation, and never returns an output larger than the input.
 */
export async function compressPdfToKb(
  file: File,
  options: CompressPdfKbOptions = {}
): Promise<CompressPdfKbResult> {
  const preset: CompressionPresetId = options.preset ?? "recommended";
  const targetKb =
    options.targetKb !== undefined && options.targetKb !== null
      ? options.targetKb
      : null;

  if (
    targetKb !== null &&
    (!Number.isFinite(targetKb) || targetKb < 10 || targetKb > 51200)
  ) {
    throw new ProcessingError(
      "Target size must be between 10 KB and 51,200 KB (50 MB)."
    );
  }

  if (file.size === 0) {
    throw new ProcessingError(`"${file.name}" is empty (0 bytes).`);
  }
  if (file.size > MAX_COMPRESS_BYTES) {
    throw new ProcessingError(
      `"${file.name}" exceeds the 100 MB client-side compression limit.`
    );
  }

  throwIfAborted(options.signal);
  const bytes = await readFileAsBytes(file);
  const originalBytes = bytes.byteLength;
  const targetBytes = targetKb !== null ? Math.round(targetKb * 1024) : null;
  const stripMetadata = options.stripMetadata ?? preset !== "high_quality";

  options.onProgress?.({ percent: 5, message: "Inspecting PDF structure..." });
  throwIfAborted(options.signal);

  let structuralBlob: Blob | null = null;
  let totalPages = 0;

  try {
    const structural = await tryStructuralOptimization(bytes, stripMetadata);
    if (structural.isEncrypted) {
      throw new ProcessingError(
        `"${file.name}" is password-protected and cannot be compressed.`
      );
    }
    structuralBlob = structural.blob;
    totalPages = structural.pageCount;
  } catch (error) {
    if (error instanceof ProcessingError) {
      throw error;
    }
    // Fall through to pdfjs-dist inspection if pdf-lib failed on quirks
  }

  // Determine if lossless structural optimization alone is the right path
  const customStrategy: CustomCompressionStrategy =
    options.customStrategy ?? "reencode";
  const structuralOnly =
    preset === "high_quality" ||
    (preset === "custom" && customStrategy === "structural");

  if (structuralOnly && structuralBlob && totalPages > 0) {
    options.onProgress?.({ percent: 100, message: "Optimization complete." });
    const hasSavings = structuralBlob.size < originalBytes;
    const finalBlob = hasSavings
      ? structuralBlob
      : createBlob(bytes, "application/pdf");
    const actualBytes = finalBlob.size;
    const bytesSaved = Math.max(0, originalBytes - actualBytes);
    const reductionPercent =
      originalBytes > 0 ? Math.round((bytesSaved / originalBytes) * 100) : 0;
    const targetReached =
      targetBytes === null ? true : actualBytes <= targetBytes;

    return {
      blob: finalBlob,
      filename: buildOutputFilename(
        file.name,
        hasSavings ? `compressed-${preset}` : "original",
        "pdf"
      ),
      preset,
      optimizationKind: hasSavings ? "structural" : "none",
      pageCount: totalPages,
      originalBytes,
      actualBytes,
      bytesSaved,
      targetBytes,
      reductionPercent,
      targetReached,
      noSavings: !hasSavings,
      qualityLossWarning: false,
      preservesVectors: true,
      note: hasSavings
        ? `Lossless structural optimization saved ${formatFileSize(bytesSaved)} (${reductionPercent}%) with zero visual quality loss.`
        : `No further lossless savings found (${formatFileSize(originalBytes)} is already compact). Returned original file unchanged.`,
    };
  }

  // For Recommended preset: if structural optimization already reduced size >= 15% and meets any target, keep lossless!
  if (
    preset === "recommended" &&
    structuralBlob &&
    totalPages > 0 &&
    structuralBlob.size <= originalBytes * 0.85 &&
    (targetBytes === null || structuralBlob.size <= targetBytes)
  ) {
    options.onProgress?.({ percent: 100, message: "Compression complete." });
    const actualBytes = structuralBlob.size;
    const bytesSaved = Math.max(0, originalBytes - actualBytes);
    const reductionPercent = Math.round((bytesSaved / originalBytes) * 100);
    return {
      blob: structuralBlob,
      filename: buildOutputFilename(file.name, "compressed-recommended", "pdf"),
      preset,
      optimizationKind: "structural",
      pageCount: totalPages,
      originalBytes,
      actualBytes,
      bytesSaved,
      targetBytes,
      reductionPercent,
      targetReached: true,
      noSavings: false,
      qualityLossWarning: false,
      preservesVectors: true,
      note: `Lossless structural optimization achieved ${reductionPercent}% reduction (${formatFileSize(bytesSaved)} saved) while preserving crisp vector text.`,
    };
  }

  // Otherwise run controlled pdfjs-dist re-encoding passes
  // Pass a copy to pdfjs-dist because its worker transfers/detaches the underlying ArrayBuffer.
  throwIfAborted(options.signal);
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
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

  totalPages = pdfDocument.numPages;
  if (totalPages === 0) {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
    throw new ProcessingError("This PDF contains no pages.");
  }

  // Build attempt schedule based on preset & optional targetBytes
  let attempts: ReencodeAttempt[];
  if (preset === "maximum") {
    attempts =
      targetBytes !== null
        ? [
            { scale: 1.0, quality: 0.55 },
            { scale: 0.85, quality: 0.45 },
            { scale: 0.7, quality: 0.35 },
            { scale: 0.55, quality: 0.25 },
          ]
        : [
            { scale: 1.0, quality: 0.52 },
            { scale: 0.75, quality: 0.38 },
          ];
  } else if (preset === "custom") {
    const baseScale = Math.max(0.5, Math.min(2.0, options.renderScale ?? 1.25));
    const baseQuality = Math.max(
      0.2,
      Math.min(0.95, options.jpegQuality ?? 0.7)
    );
    attempts =
      targetBytes !== null
        ? [
            { scale: baseScale, quality: baseQuality },
            {
              scale: Math.max(0.65, baseScale * 0.8),
              quality: Math.max(0.35, baseQuality - 0.18),
            },
            { scale: 0.6, quality: 0.28 },
          ]
        : [{ scale: baseScale, quality: baseQuality }];
  } else {
    // recommended
    attempts =
      targetBytes !== null
        ? [
            { scale: 1.5, quality: 0.78 },
            { scale: 1.25, quality: 0.65 },
            { scale: 1.0, quality: 0.55 },
            { scale: 0.85, quality: 0.45 },
            { scale: 0.7, quality: 0.35 },
          ]
        : [{ scale: 1.35, quality: 0.72 }];
  }

  let bestReencodedBlob: Blob | null = null;
  let usedLowQuality = false;

  try {
    for (let attemptIdx = 0; attemptIdx < attempts.length; attemptIdx += 1) {
      throwIfAborted(options.signal);
      const attempt = attempts[attemptIdx];
      const renderedPages: RenderedPage[] = [];

      const basePercent = 12 + Math.round((attemptIdx / attempts.length) * 82);
      options.onProgress?.({
        percent: basePercent,
        message: `Pass ${attemptIdx + 1}/${attempts.length} (${Math.round(attempt.quality * 100)}% quality, ${attempt.scale.toFixed(2)}x scale)...`,
      });

      try {
        for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
          throwIfAborted(options.signal);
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
          throwIfAborted(options.signal);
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
        if (!bestReencodedBlob || candidateBlob.size < bestReencodedBlob.size) {
          bestReencodedBlob = candidateBlob;
          usedLowQuality = attempt.quality <= 0.45;
        }

        if (targetBytes !== null && candidateBlob.size <= targetBytes) {
          bestReencodedBlob = candidateBlob;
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

  // Pick the smallest among [original, structuralBlob, bestReencodedBlob]
  // Never return a larger file than originalBytes.
  let chosenBlob: Blob = createBlob(bytes, "application/pdf");
  let optimizationKind: OptimizationKind = "none";

  if (structuralBlob && structuralBlob.size < chosenBlob.size) {
    chosenBlob = structuralBlob;
    optimizationKind = "structural";
  }

  if (bestReencodedBlob && bestReencodedBlob.size < chosenBlob.size) {
    chosenBlob = bestReencodedBlob;
    optimizationKind = "reencoded";
  }

  const actualBytes = chosenBlob.size;
  const noSavings = optimizationKind === "none" || actualBytes >= originalBytes;
  const bytesSaved = Math.max(0, originalBytes - actualBytes);
  const reductionPercent =
    originalBytes > 0 ? Math.round((bytesSaved / originalBytes) * 100) : 0;
  const targetReached =
    targetBytes === null ? !noSavings : actualBytes <= targetBytes;

  let note: string;
  if (noSavings) {
    note = `No size reduction possible — "${file.name}" (${formatFileSize(originalBytes)}) is already smaller than any re-encoded or structurally optimized output. Returned original file unchanged.`;
  } else if (optimizationKind === "structural") {
    note = `Lossless structural optimization reduced size to ${formatFileSize(actualBytes)} (${reductionPercent}% saved) while preserving vector content.${
      targetBytes !== null && !targetReached
        ? ` Target ${formatFileSize(targetBytes)} could not be met without bloating or unacceptable quality loss.`
        : ""
    }`;
  } else if (targetBytes !== null) {
    note = targetReached
      ? `Compressed to ${formatFileSize(actualBytes)} (${reductionPercent}% saved, target ${formatFileSize(targetBytes)}).${
          usedLowQuality
            ? " Note: Aggressive quality/resolution reduction was applied."
            : ""
        }`
      : `Target ${formatFileSize(targetBytes)} could not be reached without unacceptable readability loss. Best output is ${formatFileSize(actualBytes)} (${reductionPercent}% saved).`;
  } else {
    note = `Compressed to ${formatFileSize(actualBytes)} (${reductionPercent}% smaller, ${formatFileSize(bytesSaved)} saved).${
      usedLowQuality ? " Aggressive JPEG re-encoding was applied." : ""
    }`;
  }

  const suffix =
    noSavings
      ? "original"
      : targetKb !== null
        ? `compressed-${Math.round(targetKb)}kb`
        : `compressed-${preset}`;

  return {
    blob: chosenBlob,
    filename: buildOutputFilename(file.name, suffix, "pdf"),
    preset,
    optimizationKind,
    pageCount: totalPages,
    originalBytes,
    actualBytes,
    bytesSaved,
    targetBytes,
    reductionPercent,
    targetReached,
    noSavings,
    qualityLossWarning:
      !noSavings &&
      optimizationKind === "reencoded" &&
      (usedLowQuality || preset === "maximum" || (targetBytes !== null && !targetReached)),
    preservesVectors: optimizationKind !== "reencoded",
    note,
  };
}

"use client";

import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { readFileAsBytes, sanitizeBaseName, createBlob } from "@/lib/processors/shared/files";
import { parsePageRanges } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type TextExtractionMode = "layout" | "raw";

export interface PdfToTextOptions {
  readonly extractionMode: TextExtractionMode;
  readonly pageSelectionMode: "all" | "range";
  readonly pageRange?: string;
}

export async function pdfFileToText(
  file: File,
  options: PdfToTextOptions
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

  try {
    const textLines: string[] = [];
    textLines.push(`--- Extraction: ${file.name} ---`);
    textLines.push(`--- Date: ${new Date().toISOString()} ---\n`);

    for (const idx of targetIndices) {
      const pageNum = idx + 1;
      const page = await pdfDocument.getPage(pageNum);
      
      textLines.push(`\n[--- Page ${pageNum} ---]\n`);
      
      const content = await page.getTextContent();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const items = content.items as readonly any[];
      
      if (options.extractionMode === "layout") {
        const sortedItems = [...items].sort(
          (a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]
        );
        
        let lastY: number | null = null;
        for (const item of sortedItems) {
          if (lastY !== null && Math.abs(lastY - item.transform[5]) > 5) {
            textLines.push("");
          }
          textLines.push(item.str);
          lastY = item.transform[5];
        }
      } else {
        textLines.push(items.map((i) => i.str).join(" "));
      }
      
      page.cleanup();
    }

    const text = textLines.join("\n");
    const blob = createBlob(new TextEncoder().encode(text), "text/plain;charset=utf-8");
    const baseName = sanitizeBaseName(file.name);

    return {
      blob,
      filename: `${baseName}-extracted.txt`,
    };
  } finally {
    await pdfDocument.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

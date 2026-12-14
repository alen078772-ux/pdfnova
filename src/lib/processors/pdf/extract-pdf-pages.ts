import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import {
  loadPdfDocument,
  parsePageRanges,
  savePdfBlob,
} from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type ExtractSelectionMode =
  | "selected"
  | "exclude"
  | "all"
  | "odd"
  | "even"
  | "range";

export type ExtractExportMode = "single-pdf" | "individual-pdfs" | "zip";

export interface ExtractPdfPagesOptions {
  readonly selectionMode: ExtractSelectionMode;
  readonly exportMode: ExtractExportMode;
  readonly selectedIndices?: readonly number[];
  readonly pageRange?: string;
}

export interface ExtractPdfPagesResult {
  readonly extractedPageNumbers: readonly number[];
  readonly exportMode: ExtractExportMode;
  readonly primaryResult: ProcessingResult | null;
  readonly individualResults: readonly ProcessingResult[];
}

/**
 * Resolve 0-based page indices in original ascending order for all extraction modes.
 */
export function resolveExtractPageIndices(
  totalPages: number,
  options: Pick<
    ExtractPdfPagesOptions,
    "selectionMode" | "selectedIndices" | "pageRange"
  >
): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  switch (options.selectionMode) {
    case "all":
      return Array.from({ length: totalPages }, (_, i) => i);

    case "odd":
      return Array.from({ length: totalPages }, (_, i) => i).filter(
        (i) => (i + 1) % 2 === 1
      );

    case "even": {
      const evens = Array.from({ length: totalPages }, (_, i) => i).filter(
        (i) => (i + 1) % 2 === 0
      );
      if (evens.length === 0) {
        throw new ProcessingError(
          "This PDF has only 1 page, so there are no even pages to extract."
        );
      }
      return evens;
    }

    case "range": {
      const indices = Array.from(
        new Set(parsePageRanges(options.pageRange ?? "", totalPages))
      ).sort((a, b) => a - b);
      if (indices.length === 0) {
        throw new ProcessingError("No pages matched the specified range.");
      }
      return indices;
    }

    case "selected": {
      const raw = options.selectedIndices ?? [];
      if (raw.length === 0) {
        throw new ProcessingError("Select at least one page to extract.");
      }
      const uniqueSorted = Array.from(new Set(raw)).sort((a, b) => a - b);
      for (const idx of uniqueSorted) {
        if (!Number.isInteger(idx) || idx < 0 || idx >= totalPages) {
          throw new ProcessingError(
            `Page ${idx + 1} is outside the document's ${totalPages} pages.`
          );
        }
      }
      return uniqueSorted;
    }

    case "exclude": {
      const excluded = new Set(options.selectedIndices ?? []);
      for (const idx of excluded) {
        if (!Number.isInteger(idx) || idx < 0 || idx >= totalPages) {
          throw new ProcessingError(
            `Excluded page ${idx + 1} is outside the document's ${totalPages} pages.`
          );
        }
      }
      const remaining = Array.from({ length: totalPages }, (_, i) => i).filter(
        (i) => !excluded.has(i)
      );
      if (remaining.length === 0) {
        throw new ProcessingError(
          "All pages are excluded. Deselect at least one page to extract."
        );
      }
      return remaining;
    }
  }
}

/**
 * Extract selected pages from PDF bytes as a single PDF, individual PDFs, or a ZIP archive.
 * Preserves page content, mixed dimensions, rotation metadata, and original source bytes.
 */
export async function extractPdfPagesBytes(
  bytes: Uint8Array,
  filename: string,
  options: ExtractPdfPagesOptions
): Promise<ExtractPdfPagesResult> {
  const srcDoc = await loadPdfDocument(bytes, filename);
  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const targetIndices = resolveExtractPageIndices(totalPages, options);
  const extractedPageNumbers = targetIndices.map((idx) => idx + 1);
  const baseName = sanitizeBaseName(filename);

  if (options.exportMode === "single-pdf") {
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, targetIndices);
    for (const page of copied) {
      outDoc.addPage(page);
    }
    const blob = await savePdfBlob(outDoc);
    return {
      extractedPageNumbers,
      exportMode: "single-pdf",
      primaryResult: {
        blob,
        filename: buildOutputFilename(filename, "extracted", "pdf"),
      },
      individualResults: [],
    };
  }

  if (options.exportMode === "individual-pdfs") {
    const individualResults: ProcessingResult[] = [];
    for (const pageIndex of targetIndices) {
      const pageDoc = await PDFDocument.create();
      const [copiedPage] = await pageDoc.copyPages(srcDoc, [pageIndex]);
      pageDoc.addPage(copiedPage);
      const blob = await savePdfBlob(pageDoc);
      individualResults.push({
        blob,
        filename: `${baseName}-page-${pageIndex + 1}.pdf`,
      });
    }
    return {
      extractedPageNumbers,
      exportMode: "individual-pdfs",
      primaryResult: null,
      individualResults,
    };
  }

  const zip = new JSZip();
  for (const pageIndex of targetIndices) {
    const pageDoc = await PDFDocument.create();
    const [copiedPage] = await pageDoc.copyPages(srcDoc, [pageIndex]);
    pageDoc.addPage(copiedPage);
    const pageBytes = await pageDoc.save();
    zip.file(`${baseName}-page-${pageIndex + 1}.pdf`, pageBytes);
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  if (zipBlob.size === 0) {
    throw new ProcessingError("Generated ZIP archive was empty.");
  }

  return {
    extractedPageNumbers,
    exportMode: "zip",
    primaryResult: {
      blob: zipBlob,
      filename: buildOutputFilename(filename, "extracted-pages", "zip"),
    },
    individualResults: [],
  };
}

/**
 * Extract selected pages from a browser PDF File.
 */
export async function extractPdfPagesFile(
  file: File,
  options: ExtractPdfPagesOptions
): Promise<ExtractPdfPagesResult> {
  const bytes = await readFileAsBytes(file);
  return extractPdfPagesBytes(bytes, file.name, options);
}

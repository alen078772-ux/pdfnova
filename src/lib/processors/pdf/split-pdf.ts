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

export type SplitMode = "range-single" | "range-separate" | "all-pages";

export interface SplitPdfOptions {
  readonly mode: SplitMode;
  readonly pageRange?: string;
}

/**
 * Split a PDF from raw bytes into either a single extracted PDF or a ZIP of individual page PDFs.
 */
export async function splitPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: SplitPdfOptions
): Promise<ProcessingResult> {
  const srcDoc = await loadPdfDocument(bytes, filename);
  const totalPages = srcDoc.getPageCount();

  if (totalPages === 0) {
    throw new ProcessingError("This PDF has no pages to split.");
  }

  const targetIndices =
    options.mode === "all-pages"
      ? srcDoc.getPageIndices()
      : parsePageRanges(options.pageRange ?? "", totalPages);

  if (targetIndices.length === 0) {
    throw new ProcessingError("No pages matched the requested range.");
  }

  if (options.mode === "range-single" || targetIndices.length === 1) {
    const outDoc = await PDFDocument.create();
    const copied = await outDoc.copyPages(srcDoc, targetIndices);
    for (const page of copied) {
      outDoc.addPage(page);
    }
    const blob = await savePdfBlob(outDoc);
    return {
      blob,
      filename: buildOutputFilename(filename, "split", "pdf"),
    };
  }

  const zip = new JSZip();
  const baseName = sanitizeBaseName(filename);

  for (let i = 0; i < targetIndices.length; i += 1) {
    const pageIndex = targetIndices[i];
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
    blob: zipBlob,
    filename: buildOutputFilename(filename, "split-pages", "zip"),
  };
}

/**
 * Split a browser PDF File according to the selected mode and page range.
 */
export async function splitPdfFile(
  file: File,
  options: SplitPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return splitPdfBytes(bytes, file.name, options);
}


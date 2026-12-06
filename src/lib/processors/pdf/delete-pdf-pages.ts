import { PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import {
  loadPdfDocument,
  parsePageRanges,
  savePdfBlob,
} from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

/**
 * Remove selected pages from a PDF byte array while preventing an empty PDF result.
 */
export async function deletePdfPagesBytes(
  bytes: Uint8Array,
  filename: string,
  pageRange: string
): Promise<ProcessingResult> {
  const srcDoc = await loadPdfDocument(bytes, filename);
  const totalPages = srcDoc.getPageCount();

  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const pagesToDelete = new Set(parsePageRanges(pageRange, totalPages));
  const remainingIndices = srcDoc
    .getPageIndices()
    .filter((idx) => !pagesToDelete.has(idx));

  if (remainingIndices.length === 0) {
    throw new ProcessingError(
      "Cannot delete all pages from the PDF. At least one page must remain."
    );
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(srcDoc, remainingIndices);
  for (const page of copied) {
    outDoc.addPage(page);
  }

  const blob = await savePdfBlob(outDoc);
  return {
    blob,
    filename: buildOutputFilename(filename, "edited", "pdf"),
  };
}

/**
 * Remove selected pages from a browser PDF File.
 */
export async function deletePdfPagesFile(
  file: File,
  pageRange: string
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return deletePdfPagesBytes(bytes, file.name, pageRange);
}


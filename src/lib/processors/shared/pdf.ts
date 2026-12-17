import { PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { createBlob, validateMagicSignature } from "@/lib/processors/shared/files";

/**
 * Load a PDFDocument from raw bytes, surfacing clear errors for empty, non-PDF, corrupt, or encrypted files.
 */
export async function loadPdfDocument(
  bytes: Uint8Array,
  filename = "PDF"
): Promise<PDFDocument> {
  if (bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  if (!validateMagicSignature(bytes, "pdf")) {
    throw new ProcessingError(
      `"${filename}" does not appear to be a valid PDF document (missing %PDF- header).`
    );
  }
  try {
    const doc = await PDFDocument.load(bytes);
    if (doc.getPageCount() === 0) {
      throw new ProcessingError(`"${filename}" contains no pages.`);
    }
    return doc;
  } catch (error) {
    if (error instanceof ProcessingError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("encrypt")) {
      throw new ProcessingError(
        `"${filename}" is password-protected or encrypted and cannot be opened here.`
      );
    }
    throw new ProcessingError(
      `"${filename}" could not be parsed as a valid PDF document.`
    );
  }
}

/**
 * Save a PDFDocument to a valid application/pdf Blob.
 */
export async function savePdfBlob(doc: PDFDocument): Promise<Blob> {
  const bytes = await doc.save();
  if (bytes.byteLength === 0) {
    throw new ProcessingError("Generated PDF output was empty.");
  }
  return createBlob(bytes, "application/pdf");
}

/**
 * Parse a 1-based page range string (e.g. "1-3, 5") into 0-based page indices.
 * Rejects malformed tokens, out-of-bounds pages, and inverted ranges.
 */
export function parsePageRanges(
  input: string,
  totalPages: number
): number[] {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new ProcessingError("Enter at least one page number or range.");
  }

  const parts = trimmed
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new ProcessingError("Enter at least one valid page number or range.");
  }

  const indices: number[] = [];

  for (const part of parts) {
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        throw new ProcessingError(
          `Page range "${part}" is outside the document's ${totalPages} pages.`
        );
      }
      if (start > end) {
        throw new ProcessingError(
          `Invalid page range "${part}": start page cannot exceed end page.`
        );
      }
      for (let page = start; page <= end; page += 1) {
        indices.push(page - 1);
      }
      continue;
    }

    if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (page < 1 || page > totalPages) {
        throw new ProcessingError(
          `Page ${page} does not exist (document has ${totalPages} pages).`
        );
      }
      indices.push(page - 1);
      continue;
    }

    throw new ProcessingError(
      `Invalid page specification "${part}". Use numbers or ranges like "1-3, 5".`
    );
  }

  return indices;
}


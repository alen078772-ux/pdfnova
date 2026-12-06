import { degrees } from "pdf-lib";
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

export type RotationAngle = 90 | 180 | 270;

export interface RotatePdfOptions {
  readonly angle: RotationAngle;
  readonly scope: "all" | "selected";
  readonly pageRange?: string;
}

/**
 * Rotate all or selected pages of a PDF byte array by 90, 180, or 270 degrees.
 */
export async function rotatePdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: RotatePdfOptions
): Promise<ProcessingResult> {
  const doc = await loadPdfDocument(bytes, filename);
  const totalPages = doc.getPageCount();

  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages to rotate.");
  }

  const targetIndices =
    options.scope === "all"
      ? doc.getPageIndices()
      : Array.from(new Set(parsePageRanges(options.pageRange ?? "", totalPages)));

  for (const index of targetIndices) {
    const page = doc.getPage(index);
    const currentAngle = page.getRotation().angle;
    page.setRotation(degrees((currentAngle + options.angle) % 360));
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, `rotated-${options.angle}`, "pdf"),
  };
}

/**
 * Rotate pages of a browser PDF File.
 */
export async function rotatePdfFile(
  file: File,
  options: RotatePdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return rotatePdfBytes(bytes, file.name, options);
}


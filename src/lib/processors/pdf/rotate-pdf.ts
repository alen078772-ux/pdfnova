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
  readonly signal?: AbortSignal;
}

export interface RotatePdfResult extends ProcessingResult {
  readonly angle: RotationAngle;
  readonly totalPages: number;
  readonly rotatedPageCount: number;
  readonly note: string;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ProcessingError("PDF rotation cancelled by user.");
  }
}

function normalizeRotationDegrees(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) {
    return mod;
  }
  return 0;
}

/**
 * Rotate all or selected pages of a PDF byte array by 90, 180, or 270 degrees.
 * Only page rotation metadata is changed; page content, dimensions, and boxes
 * are preserved by pdf-lib without rasterizing.
 */
export async function rotatePdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: RotatePdfOptions
): Promise<RotatePdfResult> {
  if (options.angle !== 90 && options.angle !== 180 && options.angle !== 270) {
    throw new ProcessingError(
      "Rotation angle must be 90, 180, or 270 degrees."
    );
  }
  if (options.scope !== "all" && options.scope !== "selected") {
    throw new ProcessingError(
      'Rotation scope must be either "all" or "selected".'
    );
  }
  throwIfAborted(options.signal);

  const doc = await loadPdfDocument(bytes, filename);
  const totalPages = doc.getPageCount();

  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages to rotate.");
  }
  throwIfAborted(options.signal);

  const targetIndices =
    options.scope === "all"
      ? doc.getPageIndices()
      : Array.from(new Set(parsePageRanges(options.pageRange ?? "", totalPages)));

  if (targetIndices.length === 0) {
    throw new ProcessingError("No pages matched the selected page range.");
  }

  for (const index of targetIndices) {
    throwIfAborted(options.signal);
    const page = doc.getPage(index);
    const currentAngle = normalizeRotationDegrees(page.getRotation().angle);
    page.setRotation(degrees(normalizeRotationDegrees(currentAngle + options.angle)));
  }

  throwIfAborted(options.signal);
  const blob = await savePdfBlob(doc);
  throwIfAborted(options.signal);

  return {
    blob,
    filename: buildOutputFilename(filename, `rotated-${options.angle}`, "pdf"),
    angle: options.angle,
    totalPages,
    rotatedPageCount: targetIndices.length,
    note: `Rotated ${targetIndices.length} of ${totalPages} page(s) by ${options.angle}° clockwise locally; page content and boxes preserved.`,
  };
}

/**
 * Rotate pages of a browser PDF File.
 */
export async function rotatePdfFile(
  file: File,
  options: RotatePdfOptions
): Promise<RotatePdfResult> {
  throwIfAborted(options.signal);
  const bytes = await readFileAsBytes(file);
  throwIfAborted(options.signal);
  return rotatePdfBytes(bytes, file.name, options);
}


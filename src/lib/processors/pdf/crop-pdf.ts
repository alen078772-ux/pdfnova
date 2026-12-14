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

export type CropScope = "all" | "current" | "selected" | "range";

export type CropPreset = "a4" | "a5" | "letter" | "square" | "custom";

export interface CropMargins {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface CropPdfOptions {
  readonly scope: CropScope;
  readonly pageRange?: string;
  readonly preset?: CropPreset;
  readonly customDimensions?: { readonly width: number; readonly height: number };
  readonly margins: CropMargins;
  readonly currentPageIndex?: number;
  readonly selectedIndices?: readonly number[];
}

const PT_PER_INCH = 72;
const MM_TO_PT = PT_PER_INCH / 25.4;

const PRESET_DIMENSIONS: Record<CropPreset, { width: number; height: number }> = {
  a4: { width: 210 * MM_TO_PT, height: 297 * MM_TO_PT },
  a5: { width: 148 * MM_TO_PT, height: 210 * MM_TO_PT },
  letter: { width: 8.5 * PT_PER_INCH, height: 11 * PT_PER_INCH },
  square: { width: 210 * MM_TO_PT, height: 210 * MM_TO_PT },
  custom: { width: 0, height: 0 },
};

function resolveCropPageIndices(
  totalPages: number,
  scope: CropScope,
  pageRange?: string,
  currentPageIndex?: number,
  selectedIndices?: readonly number[]
): number[] {
  if (totalPages < 1) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  switch (scope) {
    case "all":
      return Array.from({ length: totalPages }, (_, i) => i);
    case "current": {
      const idx = currentPageIndex ?? 0;
      if (!Number.isInteger(idx) || idx < 0 || idx >= totalPages) {
        throw new ProcessingError(
          `Page ${idx + 1} is outside the document's ${totalPages} pages.`
        );
      }
      return [idx];
    }
    case "selected": {
      const raw = selectedIndices ?? [];
      if (raw.length === 0) {
        throw new ProcessingError("Select at least one page to crop.");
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
    case "range":
      return Array.from(new Set(parsePageRanges(pageRange ?? "", totalPages))).sort(
        (a, b) => a - b
      );
  }
}

export function validateCropBox(
  pageWidth: number,
  pageHeight: number,
  cropBox: { x: number; y: number; width: number; height: number }
): void {
  if (cropBox.width <= 0 || cropBox.height <= 0) {
    throw new ProcessingError(
      "Crop box results in zero or negative dimensions. Adjust margins or preset."
    );
  }
  if (cropBox.x < 0 || cropBox.y < 0) {
    throw new ProcessingError("Crop box extends beyond page boundaries (negative origin).");
  }
  if (cropBox.x + cropBox.width > pageWidth) {
    throw new ProcessingError("Crop box exceeds page width. Reduce right margin or width.");
  }
  if (cropBox.y + cropBox.height > pageHeight) {
    throw new ProcessingError("Crop box exceeds page height. Reduce top margin or height.");
  }
}

function mapMarginsForRotation(
  margins: CropMargins,
  rotationAngle: number
): CropMargins {
  const normalized = ((rotationAngle % 360) + 360) % 360;
  switch (normalized) {
    case 90:
      return {
        top: margins.right,
        right: margins.bottom,
        bottom: margins.left,
        left: margins.top,
      };
    case 180:
      return {
        top: margins.bottom,
        right: margins.left,
        bottom: margins.top,
        left: margins.right,
      };
    case 270:
      return {
        top: margins.left,
        right: margins.top,
        bottom: margins.right,
        left: margins.bottom,
      };
    default:
      return margins;
  }
}

function computeCropBox(
  pageWidth: number,
  pageHeight: number,
  options: CropPdfOptions,
  presetDims: { width: number; height: number },
  rotationAngle = 0
): { x: number; y: number; width: number; height: number } {
  const { margins, preset, customDimensions } = options;
  const pdfMargins = mapMarginsForRotation(margins, rotationAngle);

  let targetWidth: number;
  let targetHeight: number;

  if (preset === "custom" && customDimensions) {
    targetWidth = customDimensions.width;
    targetHeight = customDimensions.height;
    if (!Number.isFinite(targetWidth) || !Number.isFinite(targetHeight) || targetWidth <= 0 || targetHeight <= 0) {
      throw new ProcessingError("Custom dimensions must be positive numbers.");
    }
  } else {
    targetWidth = presetDims.width;
    targetHeight = presetDims.height;
  }

  const left = Math.max(0, pdfMargins.left);
  const right = Math.max(0, pdfMargins.right);
  const bottom = Math.max(0, pdfMargins.bottom);
  const top = Math.max(0, pdfMargins.top);

  const cropWidth = pageWidth - left - right;
  const cropHeight = pageHeight - bottom - top;

  if (cropWidth <= 0 || cropHeight <= 0) {
    throw new ProcessingError(
      "Crop margins exceed page dimensions, resulting in zero or negative crop area. Reduce margins."
    );
  }

  let cropX = left;
  let cropY = bottom;

  if (preset === "custom" && customDimensions) {
    const finalWidth = Math.min(targetWidth, cropWidth);
    const finalHeight = Math.min(targetHeight, cropHeight);
    cropX = left + (cropWidth - finalWidth) / 2;
    cropY = bottom + (cropHeight - finalHeight) / 2;
    return { x: cropX, y: cropY, width: finalWidth, height: finalHeight };
  }

  if (cropWidth > targetWidth || cropHeight > targetHeight) {
    const scaleX = targetWidth / cropWidth;
    const scaleY = targetHeight / cropHeight;
    const scale = Math.min(scaleX, scaleY, 1);

    if (scale < 1) {
      const scaledWidth = cropWidth * scale;
      const scaledHeight = cropHeight * scale;
      cropX = left + (cropWidth - scaledWidth) / 2;
      cropY = bottom + (cropHeight - scaledHeight) / 2;
      return { x: cropX, y: cropY, width: scaledWidth, height: scaledHeight };
    }
  }

  return { x: cropX, y: cropY, width: cropWidth, height: cropHeight };
}

/**
 * Crop selected pages of a PDF byte array using pdf-lib page.setCropBox.
 * Preserves original source bytes, page rotation, and vector content.
 */
export async function cropPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: CropPdfOptions
): Promise<ProcessingResult> {
  if (
    options.margins.top < 0 ||
    options.margins.bottom < 0 ||
    options.margins.left < 0 ||
    options.margins.right < 0
  ) {
    throw new ProcessingError("Crop margins cannot be negative.");
  }

  const doc = await loadPdfDocument(bytes, filename);
  const totalPages = doc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const targetIndices = resolveCropPageIndices(
    totalPages,
    options.scope,
    options.pageRange,
    options.currentPageIndex,
    options.selectedIndices
  );

  const presetDims = PRESET_DIMENSIONS[options.preset ?? "a4"];

  for (const index of targetIndices) {
    const page = doc.getPage(index);
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const rotationAngle = page.getRotation().angle;

    const cropBox = computeCropBox(pageWidth, pageHeight, options, presetDims, rotationAngle);
    validateCropBox(pageWidth, pageHeight, cropBox);

    page.setCropBox(cropBox.x, cropBox.y, cropBox.width, cropBox.height);
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "cropped", "pdf"),
  };
}

/**
 * Crop pages of a browser PDF File.
 */
export async function cropPdfFile(
  file: File,
  options: CropPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return cropPdfBytes(bytes, file.name, options);
}

export function getPresetDimensions(preset: CropPreset): { width: number; height: number } {
  return PRESET_DIMENSIONS[preset];
}

export function formatDimension(pt: number, unit: "pt" | "mm" | "in"): string {
  switch (unit) {
    case "pt":
      return `${Math.round(pt)} pt`;
    case "mm":
      return `${(pt / MM_TO_PT).toFixed(1)} mm`;
    case "in":
      return `${(pt / PT_PER_INCH).toFixed(2)} in`;
  }
}

export function parseDimension(value: string, unit: "pt" | "mm" | "in"): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  switch (unit) {
    case "pt":
      return num;
    case "mm":
      return num * MM_TO_PT;
    case "in":
      return num * PT_PER_INCH;
  }
}
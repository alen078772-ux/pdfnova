import { rgb, StandardFonts } from "pdf-lib";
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

export type VerticalPosition = "top" | "bottom";
export type HorizontalPosition = "left" | "center" | "right";

export interface PageNumbersOptions {
  readonly verticalPosition: VerticalPosition;
  readonly horizontalPosition: HorizontalPosition;
  readonly startNumber: number;
  readonly fontSize: number;
  readonly colorHex: string;
  readonly format?: string;
  readonly marginPt?: number;
  readonly scope: "all" | "selected";
  readonly pageRange?: string;
}

function parseHexColor(hex: string) {
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!match) {
    return rgb(0.06, 0.09, 0.16);
  }
  return rgb(
    parseInt(match[1], 16) / 255,
    parseInt(match[2], 16) / 255,
    parseInt(match[3], 16) / 255
  );
}

/**
 * Add customizable page numbers to a PDF byte array while preserving page content.
 */
export async function addPageNumbersBytes(
  bytes: Uint8Array,
  filename: string,
  options: PageNumbersOptions
): Promise<ProcessingResult> {
  if (!Number.isInteger(options.startNumber) || options.startNumber < 1) {
    throw new ProcessingError("Starting page number must be 1 or greater.");
  }

  const doc = await loadPdfDocument(bytes, filename);
  const totalPages = doc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const targetIndices =
    options.scope === "all"
      ? doc.getPageIndices()
      : Array.from(new Set(parsePageRanges(options.pageRange ?? "", totalPages)));

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontSize = Math.min(36, Math.max(8, options.fontSize));
  const margin = Math.max(12, options.marginPt ?? 28);
  const color = parseHexColor(options.colorHex);
  const formatTemplate =
    options.format && options.format.trim().length > 0
      ? options.format.trim()
      : "{n}";

  for (let i = 0; i < targetIndices.length; i += 1) {
    const pageIndex = targetIndices[i];
    const page = doc.getPage(pageIndex);
    const { width, height } = page.getSize();
    const displayNum = options.startNumber + i;
    const label = formatTemplate
      .replaceAll("{n}", String(displayNum))
      .replaceAll("{total}", String(totalPages));

    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const textHeight = font.heightAtSize(fontSize);

    let x = (width - textWidth) / 2;
    if (options.horizontalPosition === "left") {
      x = margin;
    } else if (options.horizontalPosition === "right") {
      x = Math.max(margin, width - margin - textWidth);
    }

    const y =
      options.verticalPosition === "top"
        ? Math.max(margin, height - margin - textHeight)
        : margin;

    page.drawText(label, {
      x,
      y,
      size: fontSize,
      font,
      color,
    });
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "numbered", "pdf"),
  };
}

/**
 * Add page numbers to a browser PDF File.
 */
export async function addPageNumbersFile(
  file: File,
  options: PageNumbersOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return addPageNumbersBytes(bytes, file.name, options);
}


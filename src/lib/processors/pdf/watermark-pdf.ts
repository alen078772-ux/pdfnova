import { degrees, rgb, StandardFonts } from "pdf-lib";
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

export type WatermarkPlacement = "diagonal" | "horizontal";

export interface WatermarkPdfOptions {
  readonly text: string;
  readonly fontSize: number;
  readonly opacity: number;
  readonly colorHex: string;
  readonly placement: WatermarkPlacement;
  readonly scope: "all" | "selected";
  readonly pageRange?: string;
}

function parseHexColor(hex: string) {
  const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!match) {
    return rgb(0.31, 0.27, 0.9);
  }
  return rgb(
    parseInt(match[1], 16) / 255,
    parseInt(match[2], 16) / 255,
    parseInt(match[3], 16) / 255
  );
}

/**
 * Stamp a text watermark across all or selected pages of a PDF byte array.
 */
export async function watermarkPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: WatermarkPdfOptions
): Promise<ProcessingResult> {
  const watermarkText = options.text.trim();
  if (!watermarkText) {
    throw new ProcessingError("Enter watermark text before processing.");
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

  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontSize = Math.min(120, Math.max(12, options.fontSize));
  const opacity = Math.min(1, Math.max(0.05, options.opacity));
  const color = parseHexColor(options.colorHex);
  const angle = options.placement === "diagonal" ? 45 : 0;

  for (const index of targetIndices) {
    const page = doc.getPage(index);
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
    const textHeight = font.heightAtSize(fontSize);

    const rad = (angle * Math.PI) / 180;
    const x =
      width / 2 -
      (textWidth / 2) * Math.cos(rad) +
      (textHeight / 2) * Math.sin(rad);
    const y =
      height / 2 -
      (textWidth / 2) * Math.sin(rad) -
      (textHeight / 2) * Math.cos(rad);

    page.drawText(watermarkText, {
      x,
      y,
      size: fontSize,
      font,
      color,
      opacity,
      rotate: degrees(angle),
    });
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "watermarked", "pdf"),
  };
}

/**
 * Add a text watermark to a browser PDF File.
 */
export async function watermarkPdfFile(
  file: File,
  options: WatermarkPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return watermarkPdfBytes(bytes, file.name, options);
}


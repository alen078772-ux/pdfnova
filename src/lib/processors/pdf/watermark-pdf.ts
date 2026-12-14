import { degrees, type PDFImage, rgb, StandardFonts } from "pdf-lib";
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

export type WatermarkMode = "text" | "image";
export type WatermarkPlacement = "diagonal" | "horizontal" | "center" | "tiled";
export type WatermarkFontFamily =
  | "helvetica"
  | "helvetica-bold"
  | "times"
  | "courier";
export type WatermarkHorizontalPosition = "left" | "center" | "right";
export type WatermarkVerticalPosition = "top" | "middle" | "bottom";
export type WatermarkPageScope =
  | "all"
  | "first"
  | "last"
  | "odd"
  | "even"
  | "selected";

export interface WatermarkPdfOptions {
  readonly mode?: WatermarkMode;
  readonly text: string;
  readonly fontSize: number;
  readonly fontFamily?: WatermarkFontFamily;
  readonly opacity: number;
  readonly colorHex: string;
  readonly placement: WatermarkPlacement;
  readonly rotation?: number;
  readonly horizontalPosition?: WatermarkHorizontalPosition;
  readonly verticalPosition?: WatermarkVerticalPosition;
  readonly marginPt?: number;
  readonly scope: WatermarkPageScope;
  readonly pageRange?: string;
  readonly imageBytes?: Uint8Array;
  readonly imageMime?: "image/png" | "image/jpeg";
  readonly imageScale?: number;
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

function resolveStandardFont(family?: WatermarkFontFamily): StandardFonts {
  switch (family) {
    case "helvetica":
      return StandardFonts.Helvetica;
    case "times":
      return StandardFonts.TimesRomanBold;
    case "courier":
      return StandardFonts.CourierBold;
    case "helvetica-bold":
    default:
      return StandardFonts.HelveticaBold;
  }
}

/**
 * Resolve 0-based target page indices for all supported watermark page scopes.
 */
export function resolveWatermarkPageIndices(
  totalPages: number,
  scope: WatermarkPageScope,
  pageRange?: string
): number[] {
  if (totalPages < 1) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  switch (scope) {
    case "all":
      return Array.from({ length: totalPages }, (_, i) => i);
    case "first":
      return [0];
    case "last":
      return [totalPages - 1];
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
          "This PDF has only 1 page, so there are no even pages to watermark."
        );
      }
      return evens;
    }
    case "selected":
      return Array.from(new Set(parsePageRanges(pageRange ?? "", totalPages)));
  }
}

function computeCenterAnchor(
  pageWidth: number,
  pageHeight: number,
  boxWidth: number,
  boxHeight: number,
  horizontal: WatermarkHorizontalPosition,
  vertical: WatermarkVerticalPosition,
  marginPt: number
): { cx: number; cy: number } {
  let cx = pageWidth / 2;
  if (horizontal === "left") {
    cx = Math.min(pageWidth / 2, marginPt + boxWidth / 2);
  } else if (horizontal === "right") {
    cx = Math.max(pageWidth / 2, pageWidth - marginPt - boxWidth / 2);
  }

  let cy = pageHeight / 2;
  if (vertical === "bottom") {
    cy = Math.min(pageHeight / 2, marginPt + boxHeight / 2);
  } else if (vertical === "top") {
    cy = Math.max(pageHeight / 2, pageHeight - marginPt - boxHeight / 2);
  }

  return { cx, cy };
}

function rotatedOriginFromCenter(
  cx: number,
  cy: number,
  boxWidth: number,
  boxHeight: number,
  angleDeg: number
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx - (boxWidth / 2) * Math.cos(rad) + (boxHeight / 2) * Math.sin(rad),
    y: cy - (boxWidth / 2) * Math.sin(rad) - (boxHeight / 2) * Math.cos(rad),
  };
}

function buildTiledCenters(
  pageWidth: number,
  pageHeight: number,
  marginPt: number
): Array<{ cx: number; cy: number }> {
  const usableW = Math.max(80, pageWidth - marginPt * 2);
  const usableH = Math.max(80, pageHeight - marginPt * 2);
  const cols = 3;
  const rows = 3;
  const points: Array<{ cx: number; cy: number }> = [];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      points.push({
        cx: marginPt + ((c + 0.5) / cols) * usableW,
        cy: marginPt + ((r + 0.5) / rows) * usableH,
      });
    }
  }
  return points;
}

/**
 * Stamp a text or image watermark across selected pages of a PDF byte array.
 * Preserves original source bytes and page dimensions.
 */
export async function watermarkPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: WatermarkPdfOptions
): Promise<ProcessingResult> {
  const mode: WatermarkMode = options.mode ?? "text";
  const watermarkText = options.text.trim();

  if (mode === "text" && !watermarkText) {
    throw new ProcessingError("Enter watermark text before processing.");
  }
  if (mode === "image" && (!options.imageBytes || options.imageBytes.byteLength === 0)) {
    throw new ProcessingError("Select a PNG or JPG watermark image before processing.");
  }

  const doc = await loadPdfDocument(bytes, filename);
  const totalPages = doc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const targetIndices = resolveWatermarkPageIndices(
    totalPages,
    options.scope,
    options.pageRange
  );

  const opacity = Math.min(1, Math.max(0.05, options.opacity));
  const marginPt = Math.min(200, Math.max(0, options.marginPt ?? 36));
  const defaultAngle =
    options.placement === "diagonal" || options.placement === "tiled" ? 45 : 0;
  const angle =
    typeof options.rotation === "number" && Number.isFinite(options.rotation)
      ? Math.max(-180, Math.min(180, options.rotation))
      : defaultAngle;
  const horizontal: WatermarkHorizontalPosition =
    options.placement === "center" || options.placement === "diagonal"
      ? options.horizontalPosition ?? "center"
      : options.horizontalPosition ?? "center";
  const vertical: WatermarkVerticalPosition =
    options.placement === "center" || options.placement === "diagonal"
      ? options.verticalPosition ?? "middle"
      : options.verticalPosition ?? "middle";

  const font =
    mode === "text"
      ? await doc.embedFont(resolveStandardFont(options.fontFamily))
      : null;
  const fontSize = Math.min(120, Math.max(10, options.fontSize));
  const color = parseHexColor(options.colorHex);

  let embeddedImage: PDFImage | null = null;
  if (mode === "image" && options.imageBytes) {
    try {
      embeddedImage =
        options.imageMime === "image/png"
          ? await doc.embedPng(options.imageBytes)
          : await doc.embedJpg(options.imageBytes);
    } catch {
      throw new ProcessingError(
        "The selected watermark image could not be embedded. Use a valid PNG or JPG file."
      );
    }
  }

  for (const index of targetIndices) {
    const page = doc.getPage(index);
    const { width, height } = page.getSize();

    if (mode === "text" && font) {
      const effectiveSize =
        options.placement === "tiled" ? Math.min(fontSize, 28) : fontSize;
      const textWidth = font.widthOfTextAtSize(watermarkText, effectiveSize);
      const textHeight = font.heightAtSize(effectiveSize);

      const centers =
        options.placement === "tiled"
          ? buildTiledCenters(width, height, marginPt)
          : [
              computeCenterAnchor(
                width,
                height,
                textWidth,
                textHeight,
                horizontal,
                vertical,
                marginPt
              ),
            ];

      for (const { cx, cy } of centers) {
        const { x, y } = rotatedOriginFromCenter(
          cx,
          cy,
          textWidth,
          textHeight,
          angle
        );
        page.drawText(watermarkText, {
          x,
          y,
          size: effectiveSize,
          font,
          color,
          opacity,
          rotate: degrees(angle),
        });
      }
    } else if (mode === "image" && embeddedImage) {
      const scaleRatio = Math.min(0.9, Math.max(0.05, options.imageScale ?? 0.35));
      const maxUsableW = Math.max(24, width - marginPt * 2);
      const baseW =
        options.placement === "tiled"
          ? Math.min(maxUsableW * 0.28, width * scaleRatio * 0.5)
          : Math.min(maxUsableW, width * scaleRatio);
      const aspect = embeddedImage.height / Math.max(1, embeddedImage.width);
      const drawW = Math.max(16, baseW);
      const drawH = Math.max(16, drawW * aspect);

      const centers =
        options.placement === "tiled"
          ? buildTiledCenters(width, height, marginPt)
          : [
              computeCenterAnchor(
                width,
                height,
                drawW,
                drawH,
                horizontal,
                vertical,
                marginPt
              ),
            ];

      for (const { cx, cy } of centers) {
        const { x, y } = rotatedOriginFromCenter(cx, cy, drawW, drawH, angle);
        page.drawImage(embeddedImage, {
          x,
          y,
          width: drawW,
          height: drawH,
          opacity,
          rotate: degrees(angle),
        });
      }
    }
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "watermarked", "pdf"),
  };
}

/**
 * Add a text or image watermark to a browser PDF File.
 */
export async function watermarkPdfFile(
  file: File,
  options: WatermarkPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return watermarkPdfBytes(bytes, file.name, options);
}

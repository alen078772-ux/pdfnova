import { degrees, type PDFFont, rgb, StandardFonts } from "pdf-lib";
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
export type PageNumberStyle = "arabic" | "roman-upper" | "roman-lower";
export type PageNumberFontFamily =
  | "helvetica"
  | "helvetica-bold"
  | "times"
  | "courier";
export type PageNumberScope =
  | "all"
  | "first"
  | "last"
  | "odd"
  | "even"
  | "selected";

export const MIN_PAGE_NUMBER_FONT_SIZE = 6;

export interface PageNumbersOptions {
  readonly verticalPosition: VerticalPosition;
  readonly horizontalPosition: HorizontalPosition;
  readonly startNumber: number;
  readonly fontSize: number;
  readonly colorHex: string;
  readonly fontFamily?: PageNumberFontFamily;
  readonly numberStyle?: PageNumberStyle;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly includeTotal?: boolean;
  readonly format?: string;
  readonly marginPt?: number;
  readonly offsetXPt?: number;
  readonly offsetYPt?: number;
  readonly backgroundPill?: boolean;
  readonly skipFirstPage?: boolean;
  readonly skipLastPage?: boolean;
  readonly scope: PageNumberScope;
  readonly pageRange?: string;
}

export interface ComputedPageNumberPlacement {
  readonly label: string;
  readonly fontSize: number;
  readonly vx: number;
  readonly vy: number;
  readonly visW: number;
  readonly visH: number;
  readonly textWidth: number;
  readonly textHeight: number;
  readonly rotationAngle: 0 | 90 | 180 | 270;
  readonly rawX: number;
  readonly rawY: number;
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

function resolveStandardFont(family?: PageNumberFontFamily): StandardFonts {
  switch (family) {
    case "helvetica-bold":
      return StandardFonts.HelveticaBold;
    case "times":
      return StandardFonts.TimesRoman;
    case "courier":
      return StandardFonts.Courier;
    case "helvetica":
    default:
      return StandardFonts.Helvetica;
  }
}

/**
 * Normalize an arbitrary PDF /Rotate angle to 0, 90, 180, or 270 degrees.
 */
export function normalizeRotationAngle(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) {
    return mod;
  }
  return 0;
}

/**
 * Convert visual (viewer bottom-left origin) coordinates to raw PDF page coordinates
 * for a page with /Rotate = 0, 90, 180, or 270.
 */
export function visualToRawPoint(
  vx: number,
  vy: number,
  rawW: number,
  rawH: number,
  rotationAngle: 0 | 90 | 180 | 270
): { x: number; y: number } {
  switch (rotationAngle) {
    case 90:
      return { x: rawW - vy, y: vx };
    case 180:
      return { x: rawW - vx, y: rawH - vy };
    case 270:
      return { x: vy, y: rawH - vx };
    case 0:
    default:
      return { x: vx, y: vy };
  }
}

/**
 * Fit a label and font size inside `maxWidth` with a minimum readable font size of 6pt,
 * truncating with an ellipsis if even at minimum size the label exceeds `maxWidth`.
 */
export function fitLabelToWidth(
  label: string,
  font: PDFFont,
  requestedSize: number,
  preferredMaxWidth: number,
  hardMaxWidth: number
): { label: string; fontSize: number; textWidth: number; textHeight: number } {
  let size = Math.min(36, Math.max(MIN_PAGE_NUMBER_FONT_SIZE, requestedSize));
  const targetWidth = Math.max(12, Math.min(preferredMaxWidth, hardMaxWidth));

  let textWidth = font.widthOfTextAtSize(label, size);
  if (textWidth > targetWidth && size > MIN_PAGE_NUMBER_FONT_SIZE) {
    const scaled = Math.max(
      MIN_PAGE_NUMBER_FONT_SIZE,
      Math.floor(size * (targetWidth / textWidth) * 2) / 2
    );
    size = scaled;
    textWidth = font.widthOfTextAtSize(label, size);
    while (textWidth > hardMaxWidth && size > MIN_PAGE_NUMBER_FONT_SIZE) {
      size = Math.max(MIN_PAGE_NUMBER_FONT_SIZE, size - 0.5);
      textWidth = font.widthOfTextAtSize(label, size);
    }
  }

  let fittedLabel = label;
  if (textWidth > hardMaxWidth) {
    const ellipsis = "...";
    let low = 0;
    let high = label.length;
    let best = "";
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = mid > 0 ? `${label.slice(0, mid)}${ellipsis}` : ellipsis;
      if (font.widthOfTextAtSize(candidate, size) <= hardMaxWidth) {
        best = candidate;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    fittedLabel = best || ellipsis;
    textWidth = font.widthOfTextAtSize(fittedLabel, size);
  }

  const textHeight = font.heightAtSize(size);
  return { label: fittedLabel, fontSize: size, textWidth, textHeight };
}

/**
 * Compute visual & raw PDF coordinates for a page number label, respecting page rotation
 * and clamping strictly within [4, visW - 4] x [4, visH - 4].
 */
export function computePageNumberPlacement(
  label: string,
  font: PDFFont,
  rawW: number,
  rawH: number,
  pageRotationDeg: number,
  options: Pick<
    PageNumbersOptions,
    | "verticalPosition"
    | "horizontalPosition"
    | "fontSize"
    | "marginPt"
    | "offsetXPt"
    | "offsetYPt"
  >
): ComputedPageNumberPlacement {
  const rotationAngle = normalizeRotationAngle(pageRotationDeg);
  const visW = rotationAngle === 90 || rotationAngle === 270 ? rawH : rawW;
  const visH = rotationAngle === 90 || rotationAngle === 270 ? rawW : rawH;

  const padding = 4;
  const hardMaxWidth = Math.max(12, visW - padding * 2);
  const rawMargin = Math.min(180, Math.max(8, options.marginPt ?? 28));
  const effectiveMargin = Math.min(rawMargin, Math.max(padding, Math.floor((visW - 16) / 2)));
  const preferredMaxWidth = Math.max(12, visW - effectiveMargin * 2);

  const fitted = fitLabelToWidth(
    label,
    font,
    options.fontSize,
    preferredMaxWidth,
    hardMaxWidth
  );

  const offsetX = Math.min(120, Math.max(-120, options.offsetXPt ?? 0));
  const offsetY = Math.min(120, Math.max(-120, options.offsetYPt ?? 0));

  let vx = (visW - fitted.textWidth) / 2;
  if (options.horizontalPosition === "left") {
    vx = effectiveMargin;
  } else if (options.horizontalPosition === "right") {
    vx = visW - effectiveMargin - fitted.textWidth;
  }
  const maxVx = Math.max(padding, visW - fitted.textWidth - padding);
  vx = Math.max(padding, Math.min(maxVx, vx + offsetX));

  const effectiveVMargin = Math.min(
    rawMargin,
    Math.max(padding, Math.floor((visH - fitted.textHeight) / 2))
  );
  const baseVy =
    options.verticalPosition === "top"
      ? visH - effectiveVMargin - fitted.textHeight
      : effectiveVMargin;
  const maxVy = Math.max(padding, visH - fitted.textHeight - padding);
  const vy = Math.max(padding, Math.min(maxVy, baseVy + offsetY));

  const raw = visualToRawPoint(vx, vy, rawW, rawH, rotationAngle);
  return {
    label: fitted.label,
    fontSize: fitted.fontSize,
    vx,
    vy,
    visW,
    visH,
    textWidth: fitted.textWidth,
    textHeight: fitted.textHeight,
    rotationAngle,
    rawX: raw.x,
    rawY: raw.y,
  };
}

/**
 * Convert a positive integer (1..3999) to a Roman numeral string.
 */
export function toRomanNumeral(num: number, uppercase = true): string {
  if (!Number.isInteger(num) || num < 1 || num > 3999) {
    return String(num);
  }

  const table: ReadonlyArray<readonly [number, string]> = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];

  let remaining = num;
  let result = "";
  for (const [value, symbol] of table) {
    while (remaining >= value) {
      result += symbol;
      remaining -= value;
    }
  }
  return uppercase ? result : result.toLowerCase();
}

/**
 * Format a page number label with Roman/Arabic style, optional total-page template, prefix, and suffix.
 */
export function formatPageNumberLabel(
  displayNumber: number,
  totalPages: number,
  options: Pick<
    PageNumbersOptions,
    "format" | "numberStyle" | "prefix" | "suffix" | "includeTotal"
  >
): string {
  const style: PageNumberStyle = options.numberStyle ?? "arabic";
  const formatNum = (n: number): string => {
    if (style === "roman-upper") return toRomanNumeral(n, true);
    if (style === "roman-lower") return toRomanNumeral(n, false);
    return String(n);
  };

  const formattedNum = formatNum(displayNumber);
  const formattedTotal = formatNum(totalPages);

  const rawTemplate = options.format?.trim();
  let core: string;
  if (rawTemplate && rawTemplate.length > 0) {
    core = rawTemplate
      .replaceAll("{n}", formattedNum)
      .replaceAll("{total}", formattedTotal);
  } else if (options.includeTotal) {
    core = `${formattedNum} / ${formattedTotal}`;
  } else {
    core = formattedNum;
  }

  const prefix = options.prefix ?? "";
  const suffix = options.suffix ?? "";
  return `${prefix}${core}${suffix}`;
}

/**
 * Resolve 0-based target page indices for all supported page-number scopes and skip options.
 */
export function resolvePageNumberIndices(
  totalPages: number,
  scope: PageNumberScope,
  pageRange?: string,
  skipFirstPage = false,
  skipLastPage = false
): number[] {
  if (totalPages < 1) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  let indices: number[];
  switch (scope) {
    case "all":
      indices = Array.from({ length: totalPages }, (_, i) => i);
      break;
    case "first":
      indices = [0];
      break;
    case "last":
      indices = [totalPages - 1];
      break;
    case "odd":
      indices = Array.from({ length: totalPages }, (_, i) => i).filter(
        (i) => (i + 1) % 2 === 1
      );
      break;
    case "even":
      indices = Array.from({ length: totalPages }, (_, i) => i).filter(
        (i) => (i + 1) % 2 === 0
      );
      if (indices.length === 0) {
        throw new ProcessingError(
          "This PDF has only 1 page, so there are no even pages to number."
        );
      }
      break;
    case "selected":
      indices = Array.from(new Set(parsePageRanges(pageRange ?? "", totalPages)));
      break;
  }

  if (skipFirstPage) {
    indices = indices.filter((idx) => idx !== 0);
  }
  if (skipLastPage) {
    indices = indices.filter((idx) => idx !== totalPages - 1);
  }

  if (indices.length === 0) {
    if (skipFirstPage && skipLastPage) {
      throw new ProcessingError(
        "No pages remain to number after skipping the first and last pages."
      );
    }
    if (skipLastPage) {
      throw new ProcessingError(
        "No pages remain to number after skipping the last page."
      );
    }
    throw new ProcessingError(
      "No pages remain to number after skipping the first page."
    );
  }

  return indices;
}

/**
 * Add customizable page numbers to a PDF byte array while preserving page content,
 * dimensions, and existing /Rotate metadata.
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

  const targetIndices = resolvePageNumberIndices(
    totalPages,
    options.scope,
    options.pageRange,
    Boolean(options.skipFirstPage),
    Boolean(options.skipLastPage)
  );

  const font = await doc.embedFont(resolveStandardFont(options.fontFamily));
  const color = parseHexColor(options.colorHex);

  for (let i = 0; i < targetIndices.length; i += 1) {
    const pageIndex = targetIndices[i];
    const page = doc.getPage(pageIndex);
    const { width: rawW, height: rawH } = page.getSize();
    const pageRotationDeg = page.getRotation().angle;
    const displayNum = options.startNumber + i;
    const rawLabel = formatPageNumberLabel(displayNum, totalPages, options);

    const placement = computePageNumberPlacement(
      rawLabel,
      font,
      rawW,
      rawH,
      pageRotationDeg,
      options
    );

    if (options.backgroundPill) {
      const padX = Math.min(6, Math.max(1, placement.vx - 2));
      const padY = Math.min(3, Math.max(1, placement.vy - 2));
      const pillRaw = visualToRawPoint(
        placement.vx - padX,
        placement.vy - padY,
        rawW,
        rawH,
        placement.rotationAngle
      );
      page.drawRectangle({
        x: pillRaw.x,
        y: pillRaw.y,
        width: placement.textWidth + padX * 2,
        height: placement.textHeight + padY * 2,
        color: rgb(1, 1, 1),
        opacity: 0.85,
        borderColor: rgb(0.85, 0.88, 0.92),
        borderWidth: 0.5,
        rotate: degrees(placement.rotationAngle),
      });
    }

    page.drawText(placement.label, {
      x: placement.rawX,
      y: placement.rawY,
      size: placement.fontSize,
      font,
      color,
      rotate: degrees(placement.rotationAngle),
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

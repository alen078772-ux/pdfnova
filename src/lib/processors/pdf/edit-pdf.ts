import {
  degrees,
  rgb,
  StandardFonts,
  type PDFDocument,
  type PDFFont,
  type PDFImage,
  type RGB,
} from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument, savePdfBlob } from "@/lib/processors/shared/pdf";
import {
  clampNormalizedPlacement,
  detectSignatureFormat,
  validateSignatureImageFile,
  visualNormToPdfRect,
  type SignatureSourceFormat,
} from "@/lib/processors/pdf/sign-pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type EditFontFamily = "sans" | "serif" | "mono";
export type ShapeKind = "rectangle" | "ellipse";

export interface NormalizedPoint {
  readonly xNorm: number;
  readonly yNorm: number;
}

interface BaseBoxAnnotation {
  readonly id: string;
  readonly pageIndex: number;
  readonly xNorm: number;
  readonly yNorm: number;
  readonly widthNorm: number;
  readonly heightNorm: number;
}

export interface TextAnnotation extends BaseBoxAnnotation {
  readonly type: "text";
  readonly text: string;
  readonly fontSize: number;
  readonly color: string;
  readonly fontFamily: EditFontFamily;
}

export interface ShapeAnnotation extends BaseBoxAnnotation {
  readonly type: "shape";
  readonly shapeKind: ShapeKind;
  readonly strokeColor: string;
  readonly fillColor: string | null;
  readonly strokeWidth: number;
  readonly opacity: number;
}

export interface HighlightAnnotation extends BaseBoxAnnotation {
  readonly type: "highlight";
  readonly color: string;
  readonly opacity: number;
}

export interface WhiteoutAnnotation extends BaseBoxAnnotation {
  readonly type: "whiteout";
}

export interface ImageAnnotation extends BaseBoxAnnotation {
  readonly type: "image";
  readonly imageBytes: Uint8Array;
  readonly format: SignatureSourceFormat;
  readonly opacity: number;
}

export interface FreehandAnnotation {
  readonly id: string;
  readonly type: "freehand";
  readonly pageIndex: number;
  readonly points: readonly NormalizedPoint[];
  readonly color: string;
  readonly strokeWidth: number;
  readonly opacity: number;
}

export type PdfAnnotation =
  | TextAnnotation
  | ShapeAnnotation
  | HighlightAnnotation
  | WhiteoutAnnotation
  | ImageAnnotation
  | FreehandAnnotation;

export interface EditPdfOptions {
  readonly annotations: readonly PdfAnnotation[];
}

export interface HistoryState<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

export const EDIT_FONT_CSS: Record<EditFontFamily, string> = {
  sans: "system-ui, -apple-system, 'Segoe UI', Arial, sans-serif",
  serif: "'Times New Roman', Georgia, serif",
  mono: "'Courier New', Courier, monospace",
};

export const EDIT_PDF_DISCLOSURE: readonly string[] = [
  "Edit PDF adds flattened overlay text, shapes, highlights, whiteouts, freehand strokes, and images onto pages; it does not rewrite existing PDF text runs natively.",
  "Whiteout boxes are opaque visual covers only and do not remove underlying selectable text; use Redact PDF for irreversible content removal.",
  "Standard PDF fonts (Helvetica, Times Roman, Courier) support WinAnsi characters; non-WinAnsi Unicode text is rasterized as a transparent overlay in the browser or replaced with '?' in headless mode.",
];

/**
 * Return true if text contains characters outside WinAnsi (ASCII + Latin-1) that Standard14 PDF fonts cannot encode.
 */
export function hasNonWinAnsiCharacters(text: string): boolean {
  return /[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/.test(text);
}

/**
 * Render Unicode text onto an offscreen browser Canvas2D and return transparent PNG bytes for PDF embedding.
 */
function renderUnicodeTextToPngBytes(
  text: string,
  fontSizePt: number,
  colorHex: string,
  fontFamily: EditFontFamily
): { pngBytes: Uint8Array; widthPt: number; heightPt: number } | null {
  if (typeof document === "undefined") {
    return null;
  }
  const scale = 2;
  const lines = text.split(/\r?\n/);
  const lineHeightPt = fontSizePt * 1.25;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const fontSpec = `${fontSizePt * scale}px ${EDIT_FONT_CSS[fontFamily]}`;
  ctx.font = fontSpec;
  const maxLineW = Math.max(
    12,
    ...lines.map((l) => Math.ceil(ctx.measureText(l || " ").width / scale))
  );
  const widthPt = maxLineW + 4;
  const heightPt = Math.max(fontSizePt * 1.4, lines.length * lineHeightPt + 4);

  canvas.width = Math.ceil(widthPt * scale);
  canvas.height = Math.ceil(heightPt * scale);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = fontSpec;
  ctx.fillStyle = /^#[0-9a-fA-F]{6}$/.test(colorHex.trim())
    ? colorHex.trim()
    : "#0f172a";
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  lines.forEach((line, idx) => {
    ctx.fillText(line, 2 * scale, (2 + idx * lineHeightPt) * scale);
  });

  const dataUrl = canvas.toDataURL("image/png");
  canvas.width = 0;
  canvas.height = 0;
  const b64 = dataUrl.split(",")[1];
  if (!b64) return null;
  const bin = atob(b64);
  const pngBytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    pngBytes[i] = bin.charCodeAt(i);
  }
  return { pngBytes, widthPt, heightPt };
}

/**
 * Convert a #RRGGBB hex string to a pdf-lib RGB color, falling back safely to dark slate.
 */
export function hexToRgb(hex: string): RGB {
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = parseInt(cleaned.slice(0, 2), 16) / 255;
    const g = parseInt(cleaned.slice(2, 4), 16) / 255;
    const b = parseInt(cleaned.slice(4, 6), 16) / 255;
    return rgb(r, g, b);
  }
  return rgb(0.06, 0.09, 0.16);
}

/**
 * Clamp a normalized 2D point to [0, 1] page coordinates.
 */
export function clampPoint(point: NormalizedPoint): NormalizedPoint {
  return {
    xNorm: Number.isFinite(point.xNorm)
      ? Math.max(0, Math.min(1, point.xNorm))
      : 0,
    yNorm: Number.isFinite(point.yNorm)
      ? Math.max(0, Math.min(1, point.yNorm))
      : 0,
  };
}

/**
 * Map client pointer coordinates inside a scaled preview stage to normalized [0, 1] coordinates.
 */
export function pointerOffsetToNormalized(
  clientX: number,
  clientY: number,
  stageRect: { left: number; top: number; width: number; height: number }
): NormalizedPoint {
  if (stageRect.width <= 0 || stageRect.height <= 0) {
    return { xNorm: 0, yNorm: 0 };
  }
  return clampPoint({
    xNorm: (clientX - stageRect.left) / stageRect.width,
    yNorm: (clientY - stageRect.top) / stageRect.height,
  });
}

/**
 * Convert a normalized visual top-left point (0..1) to unrotated pdf-lib user-space coordinates,
 * accounting for /Rotate metadata (0, 90, 180, 270).
 */
export function visualPointToPdfPoint(
  xNorm: number,
  yNorm: number,
  mediaWidth: number,
  mediaHeight: number,
  rotationAngle: number
): { x: number; y: number } {
  const pt = clampPoint({ xNorm, yNorm });
  const rot = (((rotationAngle % 360) + 360) % 360) as 0 | 90 | 180 | 270;

  switch (rot) {
    case 90:
      return {
        x: pt.yNorm * mediaWidth,
        y: pt.xNorm * mediaHeight,
      };
    case 180:
      return {
        x: mediaWidth * (1 - pt.xNorm),
        y: pt.yNorm * mediaHeight,
      };
    case 270:
      return {
        x: mediaWidth * (1 - pt.yNorm),
        y: mediaHeight * (1 - pt.xNorm),
      };
    default:
      return {
        x: pt.xNorm * mediaWidth,
        y: mediaHeight * (1 - pt.yNorm),
      };
  }
}

/**
 * Move any annotation by normalized delta while keeping it within [0, 1] page bounds.
 */
export function moveAnnotation(
  annotation: PdfAnnotation,
  dxNorm: number,
  dyNorm: number
): PdfAnnotation {
  if (annotation.type === "freehand") {
    if (annotation.points.length === 0) return annotation;
    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (const p of annotation.points) {
      if (p.xNorm < minX) minX = p.xNorm;
      if (p.xNorm > maxX) maxX = p.xNorm;
      if (p.yNorm < minY) minY = p.yNorm;
      if (p.yNorm > maxY) maxY = p.yNorm;
    }
    const clampedDx = Math.max(-minX, Math.min(1 - maxX, dxNorm));
    const clampedDy = Math.max(-minY, Math.min(1 - maxY, dyNorm));
    return {
      ...annotation,
      points: annotation.points.map((p) =>
        clampPoint({ xNorm: p.xNorm + clampedDx, yNorm: p.yNorm + clampedDy })
      ),
    };
  }

  const clamped = clampNormalizedPlacement({
    xNorm: annotation.xNorm + dxNorm,
    yNorm: annotation.yNorm + dyNorm,
    widthNorm: annotation.widthNorm,
    heightNorm: annotation.heightNorm,
  });
  return { ...annotation, ...clamped };
}

/**
 * Resize a box annotation while keeping it inside [0, 1] page bounds.
 */
export function resizeAnnotation(
  annotation: Exclude<PdfAnnotation, FreehandAnnotation>,
  nextWidthNorm: number,
  nextHeightNorm: number
): Exclude<PdfAnnotation, FreehandAnnotation> {
  const w = Math.max(0.03, Math.min(1 - annotation.xNorm, nextWidthNorm));
  const h = Math.max(0.025, Math.min(1 - annotation.yNorm, nextHeightNorm));
  const clamped = clampNormalizedPlacement({
    xNorm: annotation.xNorm,
    yNorm: annotation.yNorm,
    widthNorm: w,
    heightNorm: h,
  });
  return { ...annotation, ...clamped };
}

/**
 * Pure undo/redo history helpers for annotation state.
 */
export function pushHistoryState<T>(
  state: HistoryState<T>,
  nextPresent: T,
  maxPast = 30
): HistoryState<T> {
  return {
    past: [...state.past.slice(-(maxPast - 1)), state.present],
    present: nextPresent,
    future: [],
  };
}

export function undoHistoryState<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function redoHistoryState<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present],
    present: next,
    future: state.future.slice(1),
  };
}

/**
 * Validate an uploaded PNG/JPEG image for insertion into the PDF.
 */
export async function validateAnnotationImageFile(
  file: File
): Promise<{ bytes: Uint8Array; format: SignatureSourceFormat }> {
  return validateSignatureImageFile(file);
}

function sanitizeWinAnsiText(text: string): string {
  return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

async function getEmbeddedFont(
  doc: PDFDocument,
  cache: Map<EditFontFamily, PDFFont>,
  family: EditFontFamily
): Promise<PDFFont> {
  const existing = cache.get(family);
  if (existing) return existing;
  const standard =
    family === "serif"
      ? StandardFonts.TimesRoman
      : family === "mono"
        ? StandardFonts.Courier
        : StandardFonts.Helvetica;
  const font = await doc.embedFont(standard);
  cache.set(family, font);
  return font;
}

/**
 * Flatten visual annotations directly into the PDF document in memory.
 * Note: Whiteout annotations are opaque visual covers only, not cryptographic or permanent redaction.
 */
export async function editPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: EditPdfOptions
): Promise<ProcessingResult> {
  if (!options.annotations || options.annotations.length === 0) {
    throw new ProcessingError(
      "Add at least one annotation before exporting the PDF."
    );
  }

  const doc = await loadPdfDocument(bytes, filename);
  const pageCount = doc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const fontCache = new Map<EditFontFamily, PDFFont>();
  const imageCache = new Map<Uint8Array, PDFImage>();

  for (const ann of options.annotations) {
    if (
      !Number.isInteger(ann.pageIndex) ||
      ann.pageIndex < 0 ||
      ann.pageIndex >= pageCount
    ) {
      throw new ProcessingError(
        `Annotation page ${ann.pageIndex + 1} is outside the ${pageCount}-page document.`
      );
    }

    const page = doc.getPage(ann.pageIndex);
    const { width: mediaW, height: mediaH } = page.getSize();
    if (
      !Number.isFinite(mediaW) ||
      !Number.isFinite(mediaH) ||
      mediaW <= 0 ||
      mediaH <= 0
    ) {
      throw new ProcessingError(
        `Page ${ann.pageIndex + 1} has invalid dimensions.`
      );
    }
    const rot = (((page.getRotation().angle % 360) + 360) % 360) as
      | 0
      | 90
      | 180
      | 270;

    if (ann.type === "text") {
      const rawTrimmed = ann.text.trim();
      if (!rawTrimmed) continue;
      const fontSize = Number.isFinite(ann.fontSize)
        ? Math.max(8, Math.min(72, ann.fontSize))
        : 14;

      if (hasNonWinAnsiCharacters(rawTrimmed)) {
        const rendered = renderUnicodeTextToPngBytes(
          rawTrimmed,
          fontSize,
          ann.color,
          ann.fontFamily
        );
        if (rendered) {
          const embeddedTextImg = await doc.embedPng(rendered.pngBytes);
          const visW = rot === 90 || rot === 270 ? mediaH : mediaW;
          const visH = rot === 90 || rot === 270 ? mediaW : mediaH;
          const clampedPt = clampPoint({ xNorm: ann.xNorm, yNorm: ann.yNorm });
          const rect = visualNormToPdfRect(
            {
              xNorm: clampedPt.xNorm,
              yNorm: clampedPt.yNorm,
              widthNorm: Math.min(1 - clampedPt.xNorm, rendered.widthPt / visW),
              heightNorm: Math.min(1 - clampedPt.yNorm, rendered.heightPt / visH),
            },
            mediaW,
            mediaH,
            rot
          );
          page.drawImage(embeddedTextImg, {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            rotate: degrees(rect.rotateDegrees),
          });
          continue;
        }
      }

      const text = sanitizeWinAnsiText(rawTrimmed);
      if (!text) continue;
      const font = await getEmbeddedFont(doc, fontCache, ann.fontFamily);
      const lineHeight = fontSize * 1.25;
      const lines = text.split(/\r?\n/);
      const color = hexToRgb(ann.color);

      const visH = rot === 90 || rot === 270 ? mediaW : mediaH;
      const lineStepNorm = lineHeight / visH;
      const baselineOffsetNorm = fontSize / visH;

      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i];
        if (!lineText) continue;
        const baselineYNorm =
          ann.yNorm + baselineOffsetNorm + i * lineStepNorm;
        const origin = visualPointToPdfPoint(
          ann.xNorm,
          baselineYNorm,
          mediaW,
          mediaH,
          rot
        );
        page.drawText(lineText, {
          x: origin.x,
          y: origin.y,
          size: fontSize,
          font,
          color,
          rotate: degrees(rot),
        });
      }
      continue;
    }

    if (ann.type === "highlight") {
      const rect = visualNormToPdfRect(ann, mediaW, mediaH, rot);
      const safeOpacity = Number.isFinite(ann.opacity)
        ? Math.max(0.05, Math.min(0.9, ann.opacity))
        : 0.35;
      page.drawRectangle({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        rotate: degrees(rect.rotateDegrees),
        color: hexToRgb(ann.color),
        opacity: safeOpacity,
        borderWidth: 0,
      });
      continue;
    }

    if (ann.type === "whiteout") {
      const rect = visualNormToPdfRect(ann, mediaW, mediaH, rot);
      page.drawRectangle({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        rotate: degrees(rect.rotateDegrees),
        color: rgb(1, 1, 1),
        opacity: 1,
        borderWidth: 0,
      });
      continue;
    }

    if (ann.type === "shape") {
      const opacity = Number.isFinite(ann.opacity)
        ? Math.max(0.05, Math.min(1, ann.opacity))
        : 1;
      const strokeWidth = Number.isFinite(ann.strokeWidth)
        ? Math.max(0.5, Math.min(16, ann.strokeWidth))
        : 2;
      if (ann.shapeKind === "rectangle") {
        const rect = visualNormToPdfRect(ann, mediaW, mediaH, rot);
        page.drawRectangle({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          rotate: degrees(rect.rotateDegrees),
          borderColor: hexToRgb(ann.strokeColor),
          borderWidth: strokeWidth,
          borderOpacity: opacity,
          ...(ann.fillColor
            ? { color: hexToRgb(ann.fillColor), opacity }
            : {}),
        });
      } else {
        const rect = visualNormToPdfRect(ann, mediaW, mediaH, rot);
        const center = visualPointToPdfPoint(
          ann.xNorm + ann.widthNorm / 2,
          ann.yNorm + ann.heightNorm / 2,
          mediaW,
          mediaH,
          rot
        );
        page.drawEllipse({
          x: center.x,
          y: center.y,
          xScale: rect.width / 2,
          yScale: rect.height / 2,
          rotate: degrees(rect.rotateDegrees),
          borderColor: hexToRgb(ann.strokeColor),
          borderWidth: strokeWidth,
          borderOpacity: opacity,
          ...(ann.fillColor
            ? { color: hexToRgb(ann.fillColor), opacity }
            : {}),
        });
      }
      continue;
    }

    if (ann.type === "freehand") {
      if (ann.points.length === 0) continue;
      const color = hexToRgb(ann.color);
      const thickness = Number.isFinite(ann.strokeWidth)
        ? Math.max(0.5, Math.min(16, ann.strokeWidth))
        : 2;
      const opacity = Number.isFinite(ann.opacity)
        ? Math.max(0.05, Math.min(1, ann.opacity))
        : 1;

      if (ann.points.length === 1) {
        const pt = visualPointToPdfPoint(
          ann.points[0].xNorm,
          ann.points[0].yNorm,
          mediaW,
          mediaH,
          rot
        );
        page.drawCircle({
          x: pt.x,
          y: pt.y,
          size: thickness / 2,
          color,
          opacity,
        });
        continue;
      }

      for (let i = 1; i < ann.points.length; i += 1) {
        const start = visualPointToPdfPoint(
          ann.points[i - 1].xNorm,
          ann.points[i - 1].yNorm,
          mediaW,
          mediaH,
          rot
        );
        const end = visualPointToPdfPoint(
          ann.points[i].xNorm,
          ann.points[i].yNorm,
          mediaW,
          mediaH,
          rot
        );
        page.drawLine({
          start,
          end,
          thickness,
          color,
          opacity,
        });
      }
      continue;
    }

    if (ann.type === "image") {
      const format = detectSignatureFormat(ann.imageBytes, ann.format);
      let embedded = imageCache.get(ann.imageBytes);
      if (!embedded) {
        embedded =
          format === "png"
            ? await doc.embedPng(ann.imageBytes)
            : await doc.embedJpg(ann.imageBytes);
        imageCache.set(ann.imageBytes, embedded);
      }
      const rect = visualNormToPdfRect(ann, mediaW, mediaH, rot);
      const safeOpacity = Number.isFinite(ann.opacity)
        ? Math.max(0.05, Math.min(1, ann.opacity))
        : 1;
      page.drawImage(embedded, {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        rotate: degrees(rect.rotateDegrees),
        opacity: safeOpacity,
      });
    }
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "edited", "pdf"),
  };
}

/**
 * Edit a browser PDF File locally without uploading bytes to any server.
 */
export async function editPdfFile(
  file: File,
  options: EditPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return editPdfBytes(bytes, file.name, options);
}


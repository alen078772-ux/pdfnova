"use client";

import {
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";
import {
  assertImageOutputFormat,
  encodeCanvasToFormat,
  fillCanvasBackground,
  IMAGE_FORMAT_EXTENSION,
  IMAGE_FORMAT_LABEL,
  normalizeHexColor,
  type ImageOutputFormat,
} from "@/lib/processors/image/image-output";

export type WatermarkType = "text" | "image";

export type WatermarkPlacement =
  | "top-left"
  | "top-center"
  | "top-right"
  | "center-left"
  | "center"
  | "center-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export interface WatermarkImageOptions {
  readonly type: WatermarkType;
  readonly outputFormat: ImageOutputFormat;
  readonly placement: WatermarkPlacement;
  readonly opacity?: number;
  readonly rotation?: number;
  readonly margin?: number;
  readonly tile?: boolean;
  readonly quality?: number;
  // Text watermark options
  readonly text?: string;
  readonly fontFamily?: string;
  readonly fontSize?: number;
  readonly color?: string;
  // Image watermark options
  readonly logo?: File | null;
  readonly logoWidth?: number;
}

export interface WatermarkImageResult extends ProcessingResult {
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly watermarkType: WatermarkType;
  readonly outputFormat: ImageOutputFormat;
  readonly outputFormatLabel: string;
  readonly note: string;
}

const PLACEMENTS: readonly WatermarkPlacement[] = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

/**
 * Compute the top-left position of a watermark box according to a 9-point
 * placement grid, using a uniform margin in pixels.
 */
export function computeWatermarkPosition(
  containerWidth: number,
  containerHeight: number,
  markWidth: number,
  markHeight: number,
  placement: WatermarkPlacement,
  margin: number
): { x: number; y: number } {
  const safeMargin = Math.max(0, margin);
  const left = safeMargin;
  const centerX = (containerWidth - markWidth) / 2;
  const right = containerWidth - markWidth - safeMargin;
  const top = safeMargin;
  const centerY = (containerHeight - markHeight) / 2;
  const bottom = containerHeight - markHeight - safeMargin;

  switch (placement) {
    case "top-left":
      return { x: left, y: top };
    case "top-center":
      return { x: centerX, y: top };
    case "top-right":
      return { x: right, y: top };
    case "center-left":
      return { x: left, y: centerY };
    case "center":
      return { x: centerX, y: centerY };
    case "center-right":
      return { x: right, y: centerY };
    case "bottom-left":
      return { x: left, y: bottom };
    case "bottom-center":
      return { x: centerX, y: bottom };
    case "bottom-right":
      return { x: right, y: bottom };
  }
}

function assertPlacement(placement: string): asserts placement is WatermarkPlacement {
  if (!PLACEMENTS.includes(placement as WatermarkPlacement)) {
    throw new ProcessingError(`Invalid watermark placement: "${placement}".`);
  }
}

/**
 * Create an offscreen canvas containing the text watermark.
 */
function createTextWatermarkCanvas(
  options: WatermarkImageOptions,
  baseWidth: number
): HTMLCanvasElement {
  const text = (options.text ?? "").trim();
  if (!text) {
    throw new ProcessingError("Enter watermark text before processing.");
  }
  if (text.length > 200) {
    throw new ProcessingError("Watermark text must be 200 characters or fewer.");
  }
  const fontSize = Math.max(
    8,
    Math.min(
      400,
      options.fontSize && Number.isFinite(options.fontSize)
        ? Math.round(options.fontSize)
        : Math.max(18, Math.min(120, Math.round(baseWidth / 16)))
    )
  );
  const fontFamily = (options.fontFamily ?? "Arial").replace(/["']/g, "");
  const color = normalizeHexColor(options.color, "#ffffff");

  const measureCanvas = document.createElement("canvas");
  measureCanvas.width = 1;
  measureCanvas.height = 1;
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) {
    disposeCanvas(measureCanvas);
    throw new ProcessingError("Canvas 2D context is unavailable.");
  }
  const font = `600 ${fontSize}px ${fontFamily}, sans-serif`;
  measureCtx.font = font;
  const metrics = measureCtx.measureText(text);
  const padding = Math.max(4, Math.round(fontSize * 0.15));
  const width = Math.max(1, Math.ceil(metrics.width) + padding * 2);
  const height = Math.max(1, Math.ceil(fontSize * 1.35) + padding * 2);
  disposeCanvas(measureCanvas);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    disposeCanvas(canvas);
    throw new ProcessingError("Canvas 2D context is unavailable.");
  }
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, width / 2, height / 2);
  return canvas;
}

/**
 * Draw a prepared watermark canvas onto the target canvas at the requested
 * placement (single or tiled), applying opacity and rotation around each mark.
 */
function compositeWatermark(
  ctx: CanvasRenderingContext2D,
  mark: HTMLCanvasElement,
  placement: WatermarkPlacement,
  margin: number,
  opacity: number,
  rotationDegrees: number,
  tile: boolean
): void {
  const markW = mark.width;
  const markH = mark.height;
  const drawAt = (centerX: number, centerY: number) => {
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate((rotationDegrees * Math.PI) / 180);
    ctx.globalAlpha = opacity;
    ctx.drawImage(mark, -markW / 2, -markH / 2, markW, markH);
    ctx.restore();
  };

  if (!tile) {
    const { x, y } = computeWatermarkPosition(
      ctx.canvas.width,
      ctx.canvas.height,
      markW,
      markH,
      placement,
      margin
    );
    drawAt(x + markW / 2, y + markH / 2);
    return;
  }

  const gap = Math.max(8, margin);
  const stepX = markW + gap * 2;
  const stepY = markH + gap * 2;
  for (let y = gap; y < ctx.canvas.height; y += stepY) {
    for (let x = gap; x < ctx.canvas.width; x += stepX) {
      drawAt(x + markW / 2, y + markH / 2);
    }
  }
}

/**
 * Add a text or image watermark to an image entirely in the browser.
 */
export async function watermarkImage(
  file: File,
  options: WatermarkImageOptions
): Promise<WatermarkImageResult> {
  assertImageOutputFormat(options.outputFormat);
  assertPlacement(options.placement);
  if (options.type !== "text" && options.type !== "image") {
    throw new ProcessingError("Watermark type must be text or image.");
  }
  if (options.type === "image" && !options.logo) {
    throw new ProcessingError("Select a logo image for an image watermark.");
  }

  const opacity = Math.min(
    1,
    Math.max(0.05, options.opacity ?? 0.5)
  );
  const rotation = Number.isFinite(options.rotation) ? (options.rotation as number) : 0;
  const margin = Math.max(0, options.margin ?? 24);

  const decoded = await decodeImageFile(file);
  let logoDecoded: Awaited<ReturnType<typeof decodeImageFile>> | null = null;

  try {
    const baseWidth = decoded.width;
    const baseHeight = decoded.height;

    let mark: HTMLCanvasElement;
    if (options.type === "text") {
      mark = createTextWatermarkCanvas(options, baseWidth);
    } else {
      logoDecoded = await decodeImageFile(options.logo as File);
      const targetWidth = Math.max(
        1,
        Math.min(
          baseWidth,
          Math.round(
            options.logoWidth && options.logoWidth > 0
              ? options.logoWidth
              : Math.max(32, baseWidth * 0.2)
          )
        )
      );
      const targetHeight = Math.max(
        1,
        Math.round((logoDecoded.height * targetWidth) / logoDecoded.width)
      );
      mark = document.createElement("canvas");
      mark.width = targetWidth;
      mark.height = targetHeight;
      const markCtx = mark.getContext("2d");
      if (!markCtx) {
        disposeCanvas(mark);
        throw new ProcessingError("Canvas 2D context is unavailable.");
      }
      markCtx.drawImage(
        logoDecoded.source,
        0,
        0,
        logoDecoded.width,
        logoDecoded.height,
        0,
        0,
        targetWidth,
        targetHeight
      );
    }

    const canvas = document.createElement("canvas");
    canvas.width = baseWidth;
    canvas.height = baseHeight;
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new ProcessingError("Canvas 2D context is unavailable.");
      }
      if (options.outputFormat === "image/jpeg") {
        fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
      }
      ctx.drawImage(decoded.source, 0, 0, baseWidth, baseHeight);
      compositeWatermark(
        ctx,
        mark,
        options.placement,
        margin,
        opacity,
        rotation,
        Boolean(options.tile)
      );

      const blob = await encodeCanvasToFormat(
        canvas,
        options.outputFormat,
        options.quality ?? 0.92
      );
      const label = IMAGE_FORMAT_LABEL[options.outputFormat];
      const description =
        options.type === "text"
          ? `text "${(options.text ?? "").trim().slice(0, 40)}"`
          : "image logo";
      const note = `Added ${description} watermark (${options.placement}${options.tile ? ", tiled" : ""}, opacity ${Math.round(opacity * 100)}%${rotation ? `, rotated ${Math.round(rotation)}°` : ""}). Output: ${baseWidth}×${baseHeight}px ${label}.`;

      return {
        blob,
        filename: buildOutputFilename(
          file.name,
          "watermarked",
          IMAGE_FORMAT_EXTENSION[options.outputFormat]
        ),
        originalWidth: baseWidth,
        originalHeight: baseHeight,
        outputWidth: baseWidth,
        outputHeight: baseHeight,
        watermarkType: options.type,
        outputFormat: options.outputFormat,
        outputFormatLabel: label,
        note,
      };
    } finally {
      disposeCanvas(canvas);
      disposeCanvas(mark);
    }
  } finally {
    decoded.release();
    logoDecoded?.release();
  }
}

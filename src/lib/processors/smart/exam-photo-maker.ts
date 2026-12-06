"use client";

import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type ExamPhotoFormat = "image/jpeg" | "image/png";

export interface NormalizedCropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ExamPhotoOptions {
  readonly crop: NormalizedCropRect;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly includeStrip: boolean;
  readonly candidateName: string;
  readonly photoDate: string;
  readonly stripBgColor: string;
  readonly stripTextColor: string;
  readonly stripFontSize: number;
  readonly outputFormat: ExamPhotoFormat;
  readonly quality: number;
}

export interface ExamPhotoResult extends ProcessingResult {
  readonly outputWidth: number;
  readonly outputHeight: number;
}

/**
 * Convert normalized (0..1) crop coordinates into clamped pixel source rectangle.
 */
export function computePixelCropRect(
  sourceWidth: number,
  sourceHeight: number,
  crop: NormalizedCropRect
): { sx: number; sy: number; sw: number; sh: number } {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new ProcessingError("Source image dimensions must be positive.");
  }

  const clampedX = Math.min(0.95, Math.max(0, crop.x));
  const clampedY = Math.min(0.95, Math.max(0, crop.y));
  const clampedW = Math.min(1 - clampedX, Math.max(0.05, crop.width));
  const clampedH = Math.min(1 - clampedY, Math.max(0.05, crop.height));

  const sx = Math.round(clampedX * sourceWidth);
  const sy = Math.round(clampedY * sourceHeight);
  const sw = Math.max(1, Math.round(clampedW * sourceWidth));
  const sh = Math.max(1, Math.round(clampedH * sourceHeight));

  return { sx, sy, sw, sh };
}

/**
 * Render a cropped Indian exam-ready photo with an optional Name & Date strip onto HTML5 Canvas.
 */
export async function renderExamPhoto(
  file: File,
  options: ExamPhotoOptions
): Promise<ExamPhotoResult> {
  if (
    !Number.isFinite(options.outputWidth) ||
    !Number.isFinite(options.outputHeight) ||
    options.outputWidth < 40 ||
    options.outputHeight < 40 ||
    options.outputWidth > 4000 ||
    options.outputHeight > 4000
  ) {
    throw new ProcessingError(
      "Output width and height must be between 40 px and 4000 px."
    );
  }

  const outW = Math.round(options.outputWidth);
  const outH = Math.round(options.outputHeight);

  const decoded = await decodeImageFile(file);
  const { sx, sy, sw, sh } = computePixelCropRect(
    decoded.width,
    decoded.height,
    options.crop
  );

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);

    const namePart = options.candidateName.trim();
    const datePart = options.photoDate.trim();
    const stripLines: string[] = [];
    if (namePart) stripLines.push(namePart);
    if (datePart) stripLines.push(datePart);

    const hasStrip = options.includeStrip && stripLines.length > 0;
    const requestedFont = Math.min(36, Math.max(9, options.stripFontSize));
    const stripHeight = hasStrip
      ? Math.min(
          Math.round(outH * 0.3),
          Math.max(22, stripLines.length * (requestedFont + 6) + 8)
        )
      : 0;

    const photoAreaH = Math.max(20, outH - stripHeight);

    ctx.drawImage(decoded.source, sx, sy, sw, sh, 0, 0, outW, photoAreaH);

    if (hasStrip && stripHeight > 0) {
      ctx.fillStyle = options.stripBgColor || "#ffffff";
      ctx.fillRect(0, photoAreaH, outW, stripHeight);

      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, photoAreaH);
      ctx.lineTo(outW, photoAreaH);
      ctx.stroke();

      const maxTextWidth = Math.max(20, outW - 10);
      let fontSize = Math.min(
        requestedFont,
        Math.floor((stripHeight - 6) / stripLines.length)
      );
      fontSize = Math.max(8, fontSize);

      ctx.fillStyle = options.stripTextColor || "#0f172a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      // Shrink font size if needed so text is never clipped horizontally
      while (fontSize > 8) {
        ctx.font = `600 ${fontSize}px sans-serif`;
        const widest = Math.max(
          ...stripLines.map((line) => ctx.measureText(line).width)
        );
        if (widest <= maxTextWidth) {
          break;
        }
        fontSize -= 1;
      }

      ctx.font = `600 ${fontSize}px sans-serif`;
      const lineStep = stripHeight / stripLines.length;
      stripLines.forEach((line, idx) => {
        const y = photoAreaH + lineStep * idx + lineStep / 2;
        ctx.fillText(line, outW / 2, y, maxTextWidth);
      });
    }

    const ext = options.outputFormat === "image/png" ? "png" : "jpg";
    const quality =
      options.outputFormat === "image/png" ? undefined : options.quality;
    const blob = await canvasToBlob(canvas, options.outputFormat, quality);

    return {
      blob,
      filename: buildOutputFilename(file.name, `exam-${outW}x${outH}`, ext),
      outputWidth: outW,
      outputHeight: outH,
    };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}


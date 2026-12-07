"use client";

import JSZip from "jszip";
import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type PhotoSigFormat = "image/jpeg" | "image/png";
export type DimensionUnit = "px" | "mm" | "cm";

export interface PhotoSignatureOptions {
  readonly photoFile: File | null;
  readonly signatureFile: File | null;
  readonly photoWidth: number;
  readonly photoHeight: number;
  readonly signatureWidth: number;
  readonly signatureHeight: number;
  readonly unit: DimensionUnit;
  readonly dpi: number;
  readonly whiteBackground: boolean;
  readonly cropToFill: boolean;
  readonly stripText?: string;
  readonly outputFormat: PhotoSigFormat;
  readonly quality: number;
}

/**
 * Convert a physical or pixel dimension into integer canvas pixels.
 */
export function toCanvasPixels(
  value: number,
  unit: DimensionUnit,
  dpi: number
): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new ProcessingError("Dimensions must be greater than zero.");
  }
  const safeDpi = Math.min(600, Math.max(72, dpi));
  if (unit === "px") {
    return Math.min(4000, Math.max(20, Math.round(value)));
  }
  const inches = unit === "mm" ? value / 25.4 : value / 2.54;
  return Math.min(4000, Math.max(20, Math.round(inches * safeDpi)));
}

async function renderProcessedImage(
  file: File,
  targetW: number,
  targetH: number,
  options: {
    whiteBackground: boolean;
    cropToFill: boolean;
    stripText?: string;
    outputFormat: PhotoSigFormat;
    quality: number;
  }
): Promise<Blob> {
  const decoded = await decodeImageFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }

    if (options.whiteBackground || options.outputFormat === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
    }

    const stripHeight =
      options.stripText && options.stripText.trim().length > 0
        ? Math.max(18, Math.round(targetH * 0.14))
        : 0;
    const drawAreaH = Math.max(10, targetH - stripHeight);

    const scale = options.cropToFill
      ? Math.max(targetW / decoded.width, drawAreaH / decoded.height)
      : Math.min(targetW / decoded.width, drawAreaH / decoded.height);

    const drawW = decoded.width * scale;
    const drawH = decoded.height * scale;
    const dx = (targetW - drawW) / 2;
    const dy = (drawAreaH - drawH) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, targetW, drawAreaH);
    ctx.clip();
    ctx.drawImage(decoded.source, dx, dy, drawW, drawH);
    ctx.restore();

    if (stripHeight > 0 && options.stripText) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, drawAreaH, targetW, stripHeight);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, drawAreaH);
      ctx.lineTo(targetW, drawAreaH);
      ctx.stroke();

      const fontSize = Math.max(10, Math.round(stripHeight * 0.52));
      ctx.fillStyle = "#0f172a";
      ctx.font = `600 ${fontSize}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        options.stripText.trim(),
        targetW / 2,
        drawAreaH + stripHeight / 2,
        targetW - 8
      );
    }

    const quality =
      options.outputFormat === "image/png" ? undefined : options.quality;
    return await canvasToBlob(canvas, options.outputFormat, quality);
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Process photo and/or signature images locally with custom dimensions, white background,
 * optional name/date strip, and JPG/PNG or ZIP export.
 */
export async function processPhotoAndSignature(
  options: PhotoSignatureOptions
): Promise<ProcessingResult> {
  if (!options.photoFile && !options.signatureFile) {
    throw new ProcessingError(
      "Upload at least a photo or a signature image to process."
    );
  }

  const ext = options.outputFormat === "image/png" ? "png" : "jpg";
  let photoBlob: Blob | null = null;
  let sigBlob: Blob | null = null;

  if (options.photoFile) {
    const pw = toCanvasPixels(options.photoWidth, options.unit, options.dpi);
    const ph = toCanvasPixels(options.photoHeight, options.unit, options.dpi);
    photoBlob = await renderProcessedImage(options.photoFile, pw, ph, {
      whiteBackground: options.whiteBackground,
      cropToFill: options.cropToFill,
      stripText: options.stripText,
      outputFormat: options.outputFormat,
      quality: options.quality,
    });
  }

  if (options.signatureFile) {
    const sw = toCanvasPixels(
      options.signatureWidth,
      options.unit,
      options.dpi
    );
    const sh = toCanvasPixels(
      options.signatureHeight,
      options.unit,
      options.dpi
    );
    sigBlob = await renderProcessedImage(options.signatureFile, sw, sh, {
      whiteBackground: options.whiteBackground,
      cropToFill: false,
      outputFormat: options.outputFormat,
      quality: options.quality,
    });
  }

  if (photoBlob && !sigBlob && options.photoFile) {
    return {
      blob: photoBlob,
      filename: buildOutputFilename(options.photoFile.name, "photo", ext),
    };
  }

  if (sigBlob && !photoBlob && options.signatureFile) {
    return {
      blob: sigBlob,
      filename: buildOutputFilename(
        options.signatureFile.name,
        "signature",
        ext
      ),
    };
  }

  const zip = new JSZip();
  if (photoBlob) {
    zip.file(`photo.${ext}`, await photoBlob.arrayBuffer());
  }
  if (sigBlob) {
    zip.file(`signature.${ext}`, await sigBlob.arrayBuffer());
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  if (zipBlob.size === 0) {
    throw new ProcessingError("Generated ZIP archive was empty.");
  }

  return {
    blob: zipBlob,
    filename: "kagojkit-photo-signature.zip",
  };
}


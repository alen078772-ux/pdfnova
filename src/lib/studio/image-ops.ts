"use client";

import {
  canvasToBlob,
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import type {
  EnhanceSettings,
  PaperPresetId,
  Point2D,
  QuadCorners,
} from "@/types/studio";

export const PAPER_PRESETS_MM: Record<
  Exclude<PaperPresetId, "custom">,
  { readonly label: string; readonly widthMm: number; readonly heightMm: number }
> = {
  a4: { label: "A4 (210 × 297 mm)", widthMm: 210, heightMm: 297 },
  a3: { label: "A3 (297 × 420 mm)", widthMm: 297, heightMm: 420 },
  a5: { label: "A5 (148 × 210 mm)", widthMm: 148, heightMm: 210 },
  letter: { label: "Letter (215.9 × 279.4 mm)", widthMm: 215.9, heightMm: 279.4 },
  legal: { label: "Legal (215.9 × 355.6 mm)", widthMm: 215.9, heightMm: 355.6 },
};

/**
 * Resolve paper dimensions in mm accounting for orientation and custom sizes.
 */
export function resolvePaperSizeMm(params: {
  paperPreset: PaperPresetId;
  customWidthMm: number;
  customHeightMm: number;
  orientation: "portrait" | "landscape";
}): { widthMm: number; heightMm: number } {
  const base =
    params.paperPreset === "custom"
      ? {
          w: Math.min(1000, Math.max(40, params.customWidthMm || 210)),
          h: Math.min(1000, Math.max(40, params.customHeightMm || 297)),
        }
      : {
          w: PAPER_PRESETS_MM[params.paperPreset].widthMm,
          h: PAPER_PRESETS_MM[params.paperPreset].heightMm,
        };

  return params.orientation === "landscape"
    ? { widthMm: Math.max(base.w, base.h), heightMm: Math.min(base.w, base.h) }
    : { widthMm: Math.min(base.w, base.h), heightMm: Math.max(base.w, base.h) };
}

/**
 * Solve 8x8 linear system for planar homography mapping (u,v) -> (x,y).
 */
export function solveHomography(
  src: QuadCorners,
  dstW: number,
  dstH: number
): number[] {
  const dst: readonly Point2D[] = [
    { x: 0, y: 0 },
    { x: dstW, y: 0 },
    { x: dstW, y: dstH },
    { x: 0, y: dstH },
  ];

  // Map dst -> src for inverse bilinear sampling
  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i += 1) {
    const sx = dst[i].x;
    const sy = dst[i].y;
    const dx = src[i].x;
    const dy = src[i].y;

    a.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    a.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  for (let col = 0; col < n; col += 1) {
    let maxRow = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[maxRow][col])) {
        maxRow = row;
      }
    }
    [a[col], a[maxRow]] = [a[maxRow], a[col]];
    [b[col], b[maxRow]] = [b[maxRow], b[col]];

    const pivot = a[col][col];
    if (Math.abs(pivot) < 1e-10) {
      return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    }

    for (let j = col; j < n; j += 1) {
      a[col][j] /= pivot;
    }
    b[col] /= pivot;

    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row][col];
      for (let j = col; j < n; j += 1) {
        a[row][j] -= factor * a[col][j];
      }
      b[row] -= factor * b[col];
    }
  }

  return [...b, 1];
}

/**
 * Decode a Blob into dimensions + PNG-ready canvas for studio editing.
 */
export async function getBlobImageDimensions(
  blob: Blob,
  name = "image"
): Promise<{ width: number; height: number }> {
  const file = new File([blob], name, { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  try {
    return { width: decoded.width, height: decoded.height };
  } finally {
    decoded.release();
  }
}

/**
 * Automatically detect document boundary corners (0..1 normalized) using edge contrast.
 * Falls back to a safe inset rectangle when document edges are ambiguous.
 */
export async function detectDocumentCorners(
  blob: Blob
): Promise<{ corners: QuadCorners; detected: boolean }> {
  const file = new File([blob], "scan.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const maxDim = 220;
  const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
  const w = Math.max(16, Math.round(decoded.width * scale));
  const h = Math.max(16, Math.round(decoded.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return {
        corners: [
          { x: 0.05, y: 0.05 },
          { x: 0.95, y: 0.05 },
          { x: 0.95, y: 0.95 },
          { x: 0.05, y: 0.95 },
        ],
        detected: false,
      };
    }

    ctx.drawImage(decoded.source, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const luma = new Float32Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const idx = i * 4;
      luma[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    // Track extreme corner candidates from strong edge pixels
    let tl = { x: w * 0.05, y: h * 0.05, score: Infinity };
    let tr = { x: w * 0.95, y: h * 0.05, score: -Infinity };
    let br = { x: w * 0.95, y: h * 0.95, score: -Infinity };
    let bl = { x: w * 0.05, y: h * 0.95, score: -Infinity };
    let edgeHits = 0;

    for (let y = 2; y < h - 2; y += 1) {
      for (let x = 2; x < w - 2; x += 1) {
        const idx = y * w + x;
        const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
        const gy = Math.abs(luma[idx + w] - luma[idx - w]);
        if (gx + gy > 65) {
          edgeHits += 1;
          if (x + y < tl.score) tl = { x, y, score: x + y };
          if (x - y > tr.score) tr = { x, y, score: x - y };
          if (x + y > br.score) br = { x, y, score: x + y };
          if (y - x > bl.score) bl = { x, y, score: y - x };
        }
      }
    }

    const areaOk =
      edgeHits > 20 &&
      tr.x - tl.x > w * 0.25 &&
      br.x - bl.x > w * 0.25 &&
      bl.y - tl.y > h * 0.25 &&
      br.y - tr.y > h * 0.25;

    if (!areaOk) {
      return {
        corners: [
          { x: 0.05, y: 0.05 },
          { x: 0.95, y: 0.05 },
          { x: 0.95, y: 0.95 },
          { x: 0.05, y: 0.95 },
        ],
        detected: false,
      };
    }

    const clamp = (v: number) => Math.min(0.99, Math.max(0.01, v));
    return {
      corners: [
        { x: clamp(tl.x / w), y: clamp(tl.y / h) },
        { x: clamp(tr.x / w), y: clamp(tr.y / h) },
        { x: clamp(br.x / w), y: clamp(br.y / h) },
        { x: clamp(bl.x / w), y: clamp(bl.y / h) },
      ],
      detected: true,
    };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Warp a 4-corner quadrilateral region into a rectified rectangular PNG Blob.
 */
export async function applyPerspectiveCrop(
  blob: Blob,
  corners: QuadCorners,
  rotation: 0 | 90 | 180 | 270 = 0
): Promise<{ blob: Blob; width: number; height: number }> {
  const file = new File([blob], "crop.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const srcW = decoded.width;
  const srcH = decoded.height;

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const dstCanvas = document.createElement("canvas");
  const rotCanvas = document.createElement("canvas");

  try {
    const srcCtx = srcCanvas.getContext("2d");
    if (!srcCtx) throw new ProcessingError("Canvas 2D context unavailable.");
    srcCtx.drawImage(decoded.source, 0, 0, srcW, srcH);
    const srcImg = srcCtx.getImageData(0, 0, srcW, srcH);
    const srcData = srcImg.data;

    const pxCorners: QuadCorners = [
      { x: corners[0].x * srcW, y: corners[0].y * srcH },
      { x: corners[1].x * srcW, y: corners[1].y * srcH },
      { x: corners[2].x * srcW, y: corners[2].y * srcH },
      { x: corners[3].x * srcW, y: corners[3].y * srcH },
    ];

    const dist = (p1: Point2D, p2: Point2D) =>
      Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const outW = Math.max(
      16,
      Math.round(Math.max(dist(pxCorners[0], pxCorners[1]), dist(pxCorners[3], pxCorners[2])))
    );
    const outH = Math.max(
      16,
      Math.round(Math.max(dist(pxCorners[0], pxCorners[3]), dist(pxCorners[1], pxCorners[2])))
    );

    dstCanvas.width = outW;
    dstCanvas.height = outH;
    const dstCtx = dstCanvas.getContext("2d");
    if (!dstCtx) throw new ProcessingError("Canvas 2D context unavailable.");

    const hMatrix = solveHomography(pxCorners, outW, outH);
    const dstImg = dstCtx.createImageData(outW, outH);
    const dstData = dstImg.data;

    for (let y = 0; y < outH; y += 1) {
      for (let x = 0; x < outW; x += 1) {
        const denom = hMatrix[6] * x + hMatrix[7] * y + hMatrix[8];
        const u = (hMatrix[0] * x + hMatrix[1] * y + hMatrix[2]) / denom;
        const v = (hMatrix[3] * x + hMatrix[4] * y + hMatrix[5]) / denom;

        const x0 = Math.min(srcW - 1, Math.max(0, Math.floor(u)));
        const y0 = Math.min(srcH - 1, Math.max(0, Math.floor(v)));
        const x1 = Math.min(srcW - 1, x0 + 1);
        const y1 = Math.min(srcH - 1, y0 + 1);
        const fx = Math.max(0, Math.min(1, u - x0));
        const fy = Math.max(0, Math.min(1, v - y0));

        const i00 = (y0 * srcW + x0) * 4;
        const i10 = (y0 * srcW + x1) * 4;
        const i01 = (y1 * srcW + x0) * 4;
        const i11 = (y1 * srcW + x1) * 4;
        const outIdx = (y * outW + x) * 4;

        for (let c = 0; c < 4; c += 1) {
          const top = srcData[i00 + c] * (1 - fx) + srcData[i10 + c] * fx;
          const bot = srcData[i01 + c] * (1 - fx) + srcData[i11 + c] * fx;
          dstData[outIdx + c] = Math.round(top * (1 - fy) + bot * fy);
        }
      }
    }

    dstCtx.putImageData(dstImg, 0, 0);

    if (rotation === 0) {
      const outBlob = await canvasToBlob(dstCanvas, "image/png");
      return { blob: outBlob, width: outW, height: outH };
    }

    const swap = rotation === 90 || rotation === 270;
    rotCanvas.width = swap ? outH : outW;
    rotCanvas.height = swap ? outW : outH;
    const rotCtx = rotCanvas.getContext("2d");
    if (!rotCtx) throw new ProcessingError("Canvas 2D context unavailable.");
    rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
    rotCtx.rotate((rotation * Math.PI) / 180);
    rotCtx.drawImage(dstCanvas, -outW / 2, -outH / 2);

    const outBlob = await canvasToBlob(rotCanvas, "image/png");
    return {
      blob: outBlob,
      width: rotCanvas.width,
      height: rotCanvas.height,
    };
  } finally {
    disposeCanvas(srcCanvas);
    disposeCanvas(dstCanvas);
    disposeCanvas(rotCanvas);
    decoded.release();
  }
}

/**
 * Rotate a page Blob by 90 degrees clockwise in-browser.
 */
export async function rotateBlob90(
  blob: Blob
): Promise<{ blob: Blob; width: number; height: number }> {
  const file = new File([blob], "rot.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = decoded.height;
  canvas.height = decoded.width;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ProcessingError("Canvas 2D context unavailable.");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(decoded.source, -decoded.width / 2, -decoded.height / 2);
    const outBlob = await canvasToBlob(canvas, "image/png");
    return { blob: outBlob, width: canvas.width, height: canvas.height };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Apply brightness, contrast, saturation, sharpness, and document filters locally on Canvas.
 */
export async function applyEnhanceSettings(
  blob: Blob,
  settings: EnhanceSettings
): Promise<Blob> {
  const file = new File([blob], "enhance.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const w = decoded.width;
  const h = decoded.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ProcessingError("Canvas 2D context unavailable.");
    ctx.drawImage(decoded.source, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;

    let brightnessOffset = (settings.brightness / 100) * 128;
    let contrastFactor = Math.pow((settings.contrast + 100) / 100, 2);
    const satFactor = (settings.saturation + 100) / 100;

    if (settings.preset === "auto") {
      contrastFactor *= 1.2;
      brightnessOffset += 8;
    } else if (settings.preset === "scan") {
      contrastFactor *= 1.55;
      brightnessOffset += 18;
    } else if (settings.preset === "bg-clean") {
      contrastFactor *= 1.3;
      brightnessOffset += 24;
    }

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      r = Math.min(255, Math.max(0, (r - 128) * contrastFactor + 128 + brightnessOffset));
      g = Math.min(255, Math.max(0, (g - 128) * contrastFactor + 128 + brightnessOffset));
      b = Math.min(255, Math.max(0, (b - 128) * contrastFactor + 128 + brightnessOffset));

      const gray = 0.299 * r + 0.587 * g + 0.114 * b;

      if (settings.preset === "grayscale") {
        r = g = b = gray;
      } else if (settings.preset === "bw") {
        const bw = gray > 135 ? 255 : 0;
        r = g = b = bw;
      } else if (settings.preset === "scan" && gray > 195) {
        r = g = b = 255;
      } else if (settings.preset === "bg-clean" && gray > 205) {
        r = g = b = 255;
      } else if (satFactor !== 1) {
        r = Math.min(255, Math.max(0, gray + (r - gray) * satFactor));
        g = Math.min(255, Math.max(0, gray + (g - gray) * satFactor));
        b = Math.min(255, Math.max(0, gray + (b - gray) * satFactor));
      }

      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }

    // Optional unsharp-like crispness pass
    if (settings.sharpness > 0) {
      const amount = (settings.sharpness / 100) * 0.8;
      const copy = new Uint8ClampedArray(d);
      for (let y = 1; y < h - 1; y += 1) {
        for (let x = 1; x < w - 1; x += 1) {
          const idx = (y * w + x) * 4;
          for (let c = 0; c < 3; c += 1) {
            const center = copy[idx + c];
            const avg =
              (copy[idx - 4 + c] +
                copy[idx + 4 + c] +
                copy[idx - w * 4 + c] +
                copy[idx + w * 4 + c]) /
              4;
            d[idx + c] = Math.min(
              255,
              Math.max(0, Math.round(center + amount * (center - avg)))
            );
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    return await canvasToBlob(canvas, "image/png");
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Local border-sampled background replacement (white, blue, or custom color)
 * with zero external AI calls.
 */
export async function replacePhotoBackgroundLocal(
  blob: Blob,
  bgColorHex: string,
  tolerance = 52
): Promise<Blob> {
  const file = new File([blob], "portrait.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const w = decoded.width;
  const h = decoded.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ProcessingError("Canvas 2D context unavailable.");
    ctx.drawImage(decoded.source, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;

    // Sample top & side border pixels to estimate uniform backdrop
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    for (let x = 0; x < w; x += 2) {
      const i = x * 4;
      sumR += d[i];
      sumG += d[i + 1];
      sumB += d[i + 2];
      count += 1;
    }
    for (let y = 0; y < Math.floor(h * 0.6); y += 2) {
      for (const x of [0, w - 1]) {
        const i = (y * w + x) * 4;
        sumR += d[i];
        sumG += d[i + 1];
        sumB += d[i + 2];
        count += 1;
      }
    }

    const bgR = sumR / Math.max(1, count);
    const bgG = sumG / Math.max(1, count);
    const bgB = sumB / Math.max(1, count);

    const cleanHex = bgColorHex.replace("#", "");
    const targetR = parseInt(cleanHex.slice(0, 2) || "ff", 16);
    const targetG = parseInt(cleanHex.slice(2, 4) || "ff", 16);
    const targetB = parseInt(cleanHex.slice(4, 6) || "ff", 16);

    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.hypot(d[i] - bgR, d[i + 1] - bgG, d[i + 2] - bgB);
      if (dist < tolerance) {
        d[i] = targetR;
        d[i + 1] = targetG;
        d[i + 2] = targetB;
      } else if (dist < tolerance + 20) {
        const blend = (dist - tolerance) / 20;
        d[i] = Math.round(targetR * (1 - blend) + d[i] * blend);
        d[i + 1] = Math.round(targetG * (1 - blend) + d[i + 1] * blend);
        d[i + 2] = Math.round(targetB * (1 - blend) + d[i + 2] * blend);
      }
    }

    ctx.putImageData(img, 0, 0);
    return await canvasToBlob(canvas, "image/png");
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

/**
 * Apply an opaque visual mask bar to obscure the lower Aadhaar number region
 * without OCR, extraction, or storage.
 */
export async function applyAadhaarVisualMask(
  blob: Blob,
  maskYRatio = 0.72,
  maskHeightRatio = 0.14
): Promise<Blob> {
  const file = new File([blob], "id.png", { type: blob.type || "image/png" });
  const decoded = await decodeImageFile(file);
  const w = decoded.width;
  const h = decoded.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ProcessingError("Canvas 2D context unavailable.");
    ctx.drawImage(decoded.source, 0, 0, w, h);
    ctx.fillStyle = "#111827";
    ctx.fillRect(
      Math.round(w * 0.12),
      Math.round(h * maskYRatio),
      Math.round(w * 0.56),
      Math.max(8, Math.round(h * maskHeightRatio))
    );
    return await canvasToBlob(canvas, "image/png");
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

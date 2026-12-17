import { degrees, type PDFImage } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument, savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type SignatureSourceFormat = "png" | "jpeg";

export interface SignaturePlacement {
  readonly id: string;
  readonly pageIndex: number;
  /** Normalized 0..1 from visual left edge of rendered page */
  readonly xNorm: number;
  /** Normalized 0..1 from visual top edge of rendered page */
  readonly yNorm: number;
  /** Normalized 0..1 relative to visual page width */
  readonly widthNorm: number;
  /** Normalized 0..1 relative to visual page height */
  readonly heightNorm: number;
  readonly imageBytes: Uint8Array;
  readonly format: SignatureSourceFormat;
}

export interface SignPdfOptions {
  readonly placements: readonly SignaturePlacement[];
  readonly preserveAspectRatio?: boolean;
}

export const SIGN_PDF_DISCLOSURE: readonly string[] = [
  "Sign PDF inserts and flattens a visual signature graphic (drawn, typed, or uploaded PNG/JPEG) onto the PDF page.",
  "Visual signature placement does NOT apply a cryptographic X.509 / PKCS#7 digital certificate or tamper-evident signature dictionary.",
];

export interface PdfDrawRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotateDegrees: 0 | 90 | 180 | 270;
}

export interface SignatureFontOption {
  readonly id: string;
  readonly label: string;
  readonly cssFamily: string;
}

export const SIGNATURE_FONTS: readonly SignatureFontOption[] = [
  {
    id: "cursive-classic",
    label: "Classic Script",
    cssFamily: "'Brush Script MT', 'Segoe Script', 'Apple Chancery', cursive",
  },
  {
    id: "script-clean",
    label: "Handwriting",
    cssFamily: "'Lucida Handwriting', 'Segoe Print', cursive",
  },
  {
    id: "serif-elegant",
    label: "Formal Serif",
    cssFamily: "'Palatino Linotype', 'Book Antiqua', Georgia, serif",
  },
  {
    id: "sans-modern",
    label: "Clean Sans",
    cssFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
];

const MAX_SIGNATURE_BYTES = 10 * 1024 * 1024; // 10 MB

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpegBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

/**
 * Validate raw signature image bytes and detect PNG or JPEG format.
 */
export function detectSignatureFormat(
  bytes: Uint8Array,
  declaredMimeOrExt?: string
): SignatureSourceFormat {
  if (bytes.byteLength === 0) {
    throw new ProcessingError("Signature image is empty.");
  }
  if (bytes.byteLength > MAX_SIGNATURE_BYTES) {
    throw new ProcessingError("Signature image exceeds the 10 MB size limit.");
  }
  if (isPngBytes(bytes)) {
    return "png";
  }
  if (isJpegBytes(bytes)) {
    return "jpeg";
  }
  const hint = (declaredMimeOrExt ?? "").toLowerCase();
  throw new ProcessingError(
    `Unsupported signature image${hint ? ` (${hint})` : ""}. Please provide a valid PNG or JPEG image.`
  );
}

/**
 * Validate an uploaded browser File for use as a signature image.
 */
export async function validateSignatureImageFile(
  file: File
): Promise<{ bytes: Uint8Array; format: SignatureSourceFormat }> {
  const nameLower = file.name.toLowerCase();
  const mimeLower = file.type.toLowerCase();
  const validExt =
    nameLower.endsWith(".png") ||
    nameLower.endsWith(".jpg") ||
    nameLower.endsWith(".jpeg");
  const validMime =
    mimeLower === "" ||
    mimeLower === "image/png" ||
    mimeLower === "image/jpeg" ||
    mimeLower === "image/jpg";

  if (!validExt || !validMime) {
    throw new ProcessingError(
      `"${file.name}" is not a supported PNG or JPEG signature image.`
    );
  }
  if (file.size === 0) {
    throw new ProcessingError(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_SIGNATURE_BYTES) {
    throw new ProcessingError(
      `"${file.name}" exceeds the 10 MB signature image limit.`
    );
  }

  const bytes = await readFileAsBytes(file);
  const format = detectSignatureFormat(bytes, file.type || file.name);
  return { bytes, format };
}

/**
 * Decode a PNG/JPEG data URL produced by canvas drawing or typed signature rendering.
 */
export function decodeSignatureDataUrl(dataUrl: string): {
  bytes: Uint8Array;
  format: SignatureSourceFormat;
} {
  const match = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) {
    throw new ProcessingError("Signature data URL is empty or invalid.");
  }
  const rawBin = atob(match[2]);
  const bytes = new Uint8Array(rawBin.length);
  for (let i = 0; i < rawBin.length; i += 1) {
    bytes[i] = rawBin.charCodeAt(i);
  }
  const format = detectSignatureFormat(bytes, match[1]);
  return { bytes, format };
}

/**
 * Clamp normalized placement coordinates so the signature stays inside [0, 1] page bounds.
 */
export function clampNormalizedPlacement(placement: {
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  heightNorm: number;
}): {
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  heightNorm: number;
} {
  const w = Number.isFinite(placement.widthNorm)
    ? Math.max(0.02, Math.min(1, placement.widthNorm))
    : 0.25;
  const h = Number.isFinite(placement.heightNorm)
    ? Math.max(0.02, Math.min(1, placement.heightNorm))
    : 0.1;
  const x = Number.isFinite(placement.xNorm)
    ? Math.max(0, Math.min(1 - w, placement.xNorm))
    : 0;
  const y = Number.isFinite(placement.yNorm)
    ? Math.max(0, Math.min(1 - h, placement.yNorm))
    : 0;
  return { xNorm: x, yNorm: y, widthNorm: w, heightNorm: h };
}

/**
 * Compute new normalized width/height while preserving the signature's visual aspect ratio.
 */
export function resizePlacementKeepingAspect(
  current: {
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
  },
  targetWidthNorm: number,
  signatureAspectRatio: number,
  pageVisualAspectRatio: number
): {
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  heightNorm: number;
} {
  const safeAspect =
    Number.isFinite(signatureAspectRatio) && signatureAspectRatio > 0
      ? signatureAspectRatio
      : 2.5;
  const safePageAspect =
    Number.isFinite(pageVisualAspectRatio) && pageVisualAspectRatio > 0
      ? pageVisualAspectRatio
      : 0.707;

  let widthNorm = Math.max(0.03, Math.min(1 - current.xNorm, targetWidthNorm));
  let heightNorm = (widthNorm * safePageAspect) / safeAspect;

  if (current.yNorm + heightNorm > 1) {
    heightNorm = Math.max(0.02, 1 - current.yNorm);
    widthNorm = Math.max(0.03, (heightNorm * safeAspect) / safePageAspect);
  }

  return clampNormalizedPlacement({
    xNorm: current.xNorm,
    yNorm: current.yNorm,
    widthNorm,
    heightNorm,
  });
}

/**
 * Convert normalized visual top-left coordinates (0..1) to pdf-lib unrotated user-space
 * coordinates, accounting for PDF /Rotate metadata (0, 90, 180, 270).
 */
export function visualNormToPdfRect(
  placement: {
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
  },
  mediaWidth: number,
  mediaHeight: number,
  rotationAngle: number
): PdfDrawRect {
  if (
    !Number.isFinite(mediaWidth) ||
    !Number.isFinite(mediaHeight) ||
    mediaWidth <= 0 ||
    mediaHeight <= 0
  ) {
    throw new ProcessingError("PDF page has invalid dimensions.");
  }
  const clamped = clampNormalizedPlacement(placement);
  const rawRot = Number.isFinite(rotationAngle)
    ? ((rotationAngle % 360) + 360) % 360
    : 0;
  const rot = ((Math.round(rawRot / 90) * 90) % 360) as 0 | 90 | 180 | 270;

  if (rot === 90) {
    const visW = mediaHeight;
    const visH = mediaWidth;
    const vx = clamped.xNorm * visW;
    const vy = clamped.yNorm * visH;
    const vw = clamped.widthNorm * visW;
    const vh = clamped.heightNorm * visH;
    return {
      x: vy + vh,
      y: vx,
      width: vw,
      height: vh,
      rotateDegrees: 90,
    };
  }

  if (rot === 180) {
    const vx = clamped.xNorm * mediaWidth;
    const vy = clamped.yNorm * mediaHeight;
    const vw = clamped.widthNorm * mediaWidth;
    const vh = clamped.heightNorm * mediaHeight;
    return {
      x: mediaWidth - vx,
      y: vy + vh,
      width: vw,
      height: vh,
      rotateDegrees: 180,
    };
  }

  if (rot === 270) {
    const visW = mediaHeight;
    const visH = mediaWidth;
    const vx = clamped.xNorm * visW;
    const vy = clamped.yNorm * visH;
    const vw = clamped.widthNorm * visW;
    const vh = clamped.heightNorm * visH;
    return {
      x: mediaWidth - vy - vh,
      y: mediaHeight - vx,
      width: vw,
      height: vh,
      rotateDegrees: 270,
    };
  }

  // 0 degrees
  const vx = clamped.xNorm * mediaWidth;
  const vy = clamped.yNorm * mediaHeight;
  const vw = clamped.widthNorm * mediaWidth;
  const vh = clamped.heightNorm * mediaHeight;
  return {
    x: vx,
    y: mediaHeight - vy - vh,
    width: vw,
    height: vh,
    rotateDegrees: 0,
  };
}

/**
 * Render typed signature text onto an HTML5 Canvas and return a transparent PNG data URL.
 * Uses locally available font families only (no external font fetches).
 */
export function renderTypedSignatureToDataUrl(
  text: string,
  options: {
    fontFamily: string;
    color: string;
    fontSizePx?: number;
  }
): { dataUrl: string; width: number; height: number } {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new ProcessingError("Enter your name to generate a typed signature.");
  }
  if (typeof document === "undefined") {
    throw new ProcessingError("Typed signature rendering requires a browser canvas.");
  }

  const fontSize = Math.max(24, Math.min(96, options.fontSizePx ?? 56));
  const paddingX = 24;
  const paddingY = 18;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new ProcessingError("Canvas 2D context is unavailable.");
  }

  const fontSpec = `${fontSize}px ${options.fontFamily}`;
  ctx.font = fontSpec;
  const metrics = ctx.measureText(trimmed);
  const width = Math.max(120, Math.ceil(metrics.width + paddingX * 2));
  const height = Math.max(64, Math.ceil(fontSize * 1.6 + paddingY * 2));

  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.font = fontSpec;
  ctx.fillStyle = options.color || "#0f172a";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(trimmed, width / 2, height / 2);

  const dataUrl = canvas.toDataURL("image/png");
  canvas.width = 0;
  canvas.height = 0;
  return { dataUrl, width, height };
}

/**
 * Embed and flatten one or more signature graphics into a PDF document entirely in memory.
 */
export async function signPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: SignPdfOptions
): Promise<ProcessingResult> {
  if (!options.placements || options.placements.length === 0) {
    throw new ProcessingError(
      "Place at least one signature on the PDF before exporting."
    );
  }

  const doc = await loadPdfDocument(bytes, filename);
  const pageCount = doc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const embeddedCache = new Map<Uint8Array, PDFImage>();

  for (const placement of options.placements) {
    if (
      !Number.isInteger(placement.pageIndex) ||
      placement.pageIndex < 0 ||
      placement.pageIndex >= pageCount
    ) {
      throw new ProcessingError(
        `Signature placement page ${placement.pageIndex + 1} is outside the ${pageCount}-page document.`
      );
    }

    const detectedFormat = detectSignatureFormat(
      placement.imageBytes,
      placement.format
    );

    let embedded = embeddedCache.get(placement.imageBytes);
    if (!embedded) {
      embedded =
        detectedFormat === "png"
          ? await doc.embedPng(placement.imageBytes)
          : await doc.embedJpg(placement.imageBytes);
      embeddedCache.set(placement.imageBytes, embedded);
    }

    const page = doc.getPage(placement.pageIndex);
    const { width: mediaW, height: mediaH } = page.getSize();
    const rot = page.getRotation().angle;
    const rect = visualNormToPdfRect(placement, mediaW, mediaH, rot);

    let drawWidth = rect.width;
    let drawHeight = rect.height;
    if (
      options.preserveAspectRatio &&
      embedded.width > 0 &&
      embedded.height > 0
    ) {
      const imgAspect = embedded.width / embedded.height;
      const boxAspect = rect.width / Math.max(1, rect.height);
      if (boxAspect > imgAspect) {
        drawWidth = rect.height * imgAspect;
      } else {
        drawHeight = rect.width / imgAspect;
      }
    }

    page.drawImage(embedded, {
      x: rect.x,
      y: rect.y,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(rect.rotateDegrees),
    });
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "signed", "pdf"),
  };
}

/**
 * Sign a browser PDF File locally without uploading bytes to any server.
 */
export async function signPdfFile(
  file: File,
  options: SignPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return signPdfBytes(bytes, file.name, options);
}


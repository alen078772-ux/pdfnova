import { ProcessingError } from "@/lib/processors/shared/errors";

/**
 * Format byte count into a human-readable B / KB / MB string.
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

const MAX_SAFE_BASE_LENGTH = 120;
const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export const MAX_SAFE_IMAGE_DIMENSION = 16384;
export const MAX_SAFE_IMAGE_PIXELS = 100_000_000;
export const MAX_SAFE_PDF_PAGES = 2000;

export type ExpectedFileSignature = "pdf" | "png" | "jpeg" | "zip" | "webp" | "ole2";

/**
 * Strip directory components, extension, control chars, and unsafe characters from a filename
 * to produce a clean base name, clamping length and avoiding Windows reserved device names.
 */
export function sanitizeBaseName(filename: string, fallback = "document"): string {
  const leafName = (filename.split(/[/\\]/).pop() ?? filename).replace(
    /[\x00-\x1f\x7f]/g,
    ""
  );
  const withoutExt = leafName.replace(/\.[^.]+$/, "");
  const cleaned = withoutExt
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, MAX_SAFE_BASE_LENGTH)
    .replace(/^[.-]+|[.-]+$/g, "");
  if (cleaned.length === 0) {
    return fallback;
  }
  if (WINDOWS_RESERVED_NAME_RE.test(cleaned)) {
    return `${cleaned}-file`;
  }
  return cleaned;
}

/**
 * Sanitize a full download filename (preserving extension) against path traversal,
 * control characters, Windows-illegal characters, and reserved device names.
 */
export function sanitizeDownloadFilename(
  filename: string,
  fallback = "kagojkit-output.bin"
): string {
  const leaf = (filename.split(/[/\\]/).pop() ?? filename)
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "")
    .trim();
  if (!leaf) {
    return fallback;
  }
  const lastDot = leaf.lastIndexOf(".");
  if (lastDot > 0 && lastDot < leaf.length - 1) {
    const ext = leaf
      .slice(lastDot + 1)
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(0, 12);
    const base = sanitizeBaseName(leaf.slice(0, lastDot), "kagojkit-output");
    return ext ? `${base}.${ext}` : base;
  }
  return sanitizeBaseName(leaf, fallback);
}

/**
 * Verify that raw file bytes match the expected magic-byte signature.
 */
export function validateMagicSignature(
  bytes: Uint8Array,
  expected: ExpectedFileSignature
): boolean {
  if (bytes.byteLength === 0) {
    return false;
  }
  switch (expected) {
    case "pdf": {
      const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
      return header.includes("%PDF-");
    }
    case "png":
      return (
        bytes.byteLength >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "jpeg":
      return (
        bytes.byteLength >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    case "zip":
      return (
        bytes.byteLength >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        ((bytes[2] === 0x03 && bytes[3] === 0x04) ||
          (bytes[2] === 0x05 && bytes[3] === 0x06) ||
          (bytes[2] === 0x07 && bytes[3] === 0x08))
      );
    case "webp":
      return (
        bytes.byteLength >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case "ole2":
      return (
        bytes.byteLength >= 8 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0 &&
        bytes[4] === 0xa1 &&
        bytes[5] === 0xb1 &&
        bytes[6] === 0x1a &&
        bytes[7] === 0xe1
      );
  }
}

/**
 * Reject images with zero, non-finite, or bomb-sized dimensions before allocating canvases.
 */
export function assertSafeImageDimensions(
  width: number,
  height: number,
  filename = "image",
  maxDimension = MAX_SAFE_IMAGE_DIMENSION,
  maxPixels = MAX_SAFE_IMAGE_PIXELS
): void {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new ProcessingError(`"${filename}" has invalid image dimensions.`);
  }
  if (width > maxDimension || height > maxDimension || width * height > maxPixels) {
    throw new ProcessingError(
      `"${filename}" (${width}×${height}) exceeds safe image dimension limits (${maxDimension}px max side).`
    );
  }
}

/**
 * Generate a safe output filename with a suffix and target extension.
 */
export function buildOutputFilename(
  originalFilename: string,
  suffix: string,
  extension: string
): string {
  const base = sanitizeBaseName(originalFilename);
  const cleanExt = extension.startsWith(".") ? extension.slice(1) : extension;
  return `${base}-${suffix}.${cleanExt}`;
}

/**
 * Create a browser Blob from raw bytes and a MIME type.
 */
export function createBlob(bytes: Uint8Array, mimeType: string): Blob {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return new Blob([bytes.buffer], { type: mimeType });
  }
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Blob(
      [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)],
      { type: mimeType }
    );
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: mimeType });
}

/**
 * Read a File into a Uint8Array in browser memory.
 */
export async function readFileAsBytes(file: File): Promise<Uint8Array> {
  if (file.size === 0) {
    throw new ProcessingError(`"${file.name}" is empty (0 bytes).`);
  }
  const buffer = await file.arrayBuffer();
  return new Uint8Array(buffer);
}


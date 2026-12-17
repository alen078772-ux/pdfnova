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

/**
 * Strip extension and unsafe characters from a filename to produce a clean base name,
 * clamping length so output suffixes never exceed OS path component limits.
 */
export function sanitizeBaseName(filename: string, fallback = "document"): string {
  const withoutExt = filename.replace(/\.[^.]+$/, "");
  const cleaned = withoutExt
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SAFE_BASE_LENGTH)
    .replace(/-+$/g, "");
  return cleaned.length > 0 ? cleaned : fallback;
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


"use client";

import { decodeImageFile, disposeCanvas } from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  assertSafeImageDimensions,
  buildOutputFilename,
  createBlob,
  formatFileSize,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";
import {
  assertImageOutputFormat,
  clampNumber,
  encodeCanvasToFormat,
  fillCanvasBackground,
  IMAGE_FORMAT_EXTENSION,
  IMAGE_FORMAT_LABEL,
  type ImageOutputFormat,
} from "@/lib/processors/image/image-output";

export type DPIAwareFormat = ImageOutputFormat;

export interface DPIMetadata {
  readonly dpiX: number;
  readonly dpiY: number;
  readonly units: "dpi" | "unknown";
}

export interface ChangeImageDPIOptions {
  /**
   * "change-resolution" keeps pixel dimensions and only changes the embedded
   * print resolution metadata. "resample" changes pixel dimensions so the
   * image prints at the requested size and DPI.
   */
  readonly mode: "change-resolution" | "resample";
  /** Target DPI (for example 72, 96, 150, 300, 600). */
  readonly targetDPI: number;
  /** Target print width in the selected `units` (used by resample mode). */
  readonly targetWidthIn?: number;
  /** Target print height in the selected `units` (used by resample mode). */
  readonly targetHeightIn?: number;
  /** Units for targetWidthIn / targetHeightIn. Defaults to inches. */
  readonly units?: "inches" | "millimeters" | "centimeters";
  /** When true (default) resample mode fits the image inside the target box. */
  readonly preserveAspect?: boolean;
  readonly outputFormat: DPIAwareFormat;
  readonly quality?: number;
}

export interface ChangeImageDPIResult extends ProcessingResult {
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly originalDPI: DPIMetadata;
  readonly originalHadDPI: boolean;
  readonly outputDPI: DPIMetadata;
  readonly mode: "change-resolution" | "resample";
  readonly dimensionsChanged: boolean;
  readonly printSizeInInches: { readonly width: number; readonly height: number };
  readonly printSizeInMM: { readonly width: number; readonly height: number };
  readonly outputFormat: string;
  readonly outputFormatLabel: string;
  readonly note: string;
}

export type DetectedImageFormat = "jpeg" | "png" | "webp" | "unknown";

export const DPI_PRESETS = [72, 96, 150, 200, 300, 600] as const;

const MIN_DPI = 1;
const MAX_DPI = 10000;

export function validateTargetDPI(value: number): number {
  if (!Number.isFinite(value) || value < MIN_DPI || value > MAX_DPI) {
    throw new ProcessingError(
      `Target DPI must be a number between ${MIN_DPI} and ${MAX_DPI}.`
    );
  }
  return Math.round(value);
}

export function detectImageFormat(bytes: Uint8Array): DetectedImageFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 4) === "WEBP"
  ) {
    return "webp";
  }
  return "unknown";
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  const end = Math.min(bytes.length, start + length);
  let out = "";
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function writeU32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function writeU32LE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/**
 * Update existing XResolution/YResolution/ResolutionUnit tags inside a TIFF
 * block in place so EXIF and JFIF/container density metadata do not disagree.
 */
function patchTiffResolutionInPlace(
  target: Uint8Array,
  tiffStart: number,
  tiffLength: number,
  dpiX: number,
  dpiY: number
): boolean {
  const end = Math.min(target.length, tiffStart + tiffLength);
  if (tiffStart < 0 || tiffStart + 8 > end) {
    return false;
  }
  let littleEndian: boolean;
  if (target[tiffStart] === 0x49 && target[tiffStart + 1] === 0x49) {
    littleEndian = true;
  } else if (target[tiffStart] === 0x4d && target[tiffStart + 1] === 0x4d) {
    littleEndian = false;
  } else {
    return false;
  }
  const u16 = (offset: number) =>
    littleEndian
      ? target[offset] | (target[offset + 1] << 8)
      : (target[offset] << 8) | target[offset + 1];
  const u32 = (offset: number) =>
    (littleEndian
      ? target[offset] |
        (target[offset + 1] << 8) |
        (target[offset + 2] << 16) |
        (target[offset + 3] << 24)
      : (target[offset] << 24) |
        (target[offset + 1] << 16) |
        (target[offset + 2] << 8) |
        target[offset + 3]) >>> 0;
  const w16 = (offset: number, value: number) => {
    if (littleEndian) {
      target[offset] = value & 0xff;
      target[offset + 1] = (value >>> 8) & 0xff;
    } else {
      target[offset] = (value >>> 8) & 0xff;
      target[offset + 1] = value & 0xff;
    }
  };
  const w32 = (offset: number, value: number) => {
    if (littleEndian) {
      target[offset] = value & 0xff;
      target[offset + 1] = (value >>> 8) & 0xff;
      target[offset + 2] = (value >>> 16) & 0xff;
      target[offset + 3] = (value >>> 24) & 0xff;
    } else {
      target[offset] = (value >>> 24) & 0xff;
      target[offset + 1] = (value >>> 16) & 0xff;
      target[offset + 2] = (value >>> 8) & 0xff;
      target[offset + 3] = value & 0xff;
    }
  };
  if (u16(tiffStart + 2) !== 42) {
    return false;
  }
  const ifdOffset = u32(tiffStart + 4);
  const ifd = tiffStart + ifdOffset;
  if (ifd < tiffStart || ifd + 2 > end) {
    return false;
  }
  const entryCount = u16(ifd);
  let changed = false;
  for (let i = 0; i < Math.min(entryCount, 512); i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) {
      break;
    }
    const tag = u16(entry);
    const type = u16(entry + 2);
    const count = u32(entry + 4);
    if ((tag === 0x011a || tag === 0x011b) && count === 1) {
      const value = tag === 0x011a ? dpiX : dpiY;
      if (type === 5) {
        const valueOffset = tiffStart + u32(entry + 8);
        if (valueOffset + 8 <= end) {
          w32(valueOffset, Math.max(1, Math.round(value * 100)));
          w32(valueOffset + 4, 100);
          changed = true;
        }
      } else if (type === 3) {
        w16(entry + 8, clampNumber(Math.round(value), 1, 65535));
        changed = true;
      }
    } else if (tag === 0x0128 && type === 3 && count === 1) {
      w16(entry + 8, 2); // inches
      changed = true;
    }
  }
  return changed;
}

function buildExifTiff(dpiX: number, dpiY: number): Uint8Array {
  const buffer = new ArrayBuffer(66);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  bytes[0] = 0x49; // "II" little-endian
  bytes[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true); // IFD0 offset

  view.setUint16(8, 3, true); // entry count
  const writeEntry = (
    offset: number,
    tag: number,
    type: number,
    count: number,
    valueOrOffset: number,
    inlineShort?: number
  ) => {
    view.setUint16(offset, tag, true);
    view.setUint16(offset + 2, type, true);
    view.setUint32(offset + 4, count, true);
    if (inlineShort !== undefined) {
      view.setUint16(offset + 8, inlineShort, true);
      view.setUint16(offset + 10, 0, true);
    } else {
      view.setUint32(offset + 8, valueOrOffset, true);
    }
  };
  writeEntry(10, 0x011a, 5, 1, 50); // XResolution RATIONAL
  writeEntry(22, 0x011b, 5, 1, 58); // YResolution RATIONAL
  writeEntry(34, 0x0128, 3, 1, 0, 2); // ResolutionUnit = inch
  view.setUint32(46, 0, true); // next IFD

  view.setUint32(50, Math.max(1, Math.round(dpiX * 100)), true);
  view.setUint32(54, 100, true);
  view.setUint32(58, Math.max(1, Math.round(dpiY * 100)), true);
  view.setUint32(62, 100, true);
  return bytes;
}

/**
 * Read X/Y resolution from a TIFF/EXIF payload. Returns null when the payload
 * is not a valid TIFF structure or contains no resolution tags.
 */
export function readDpiFromExifTiff(
  payload: Uint8Array
): { dpiX: number; dpiY: number } | null {
  let start = 0;
  if (ascii(payload, 0, 6) === "Exif\u0000\u0000") {
    start = 6;
  }
  if (payload.length < start + 8) {
    return null;
  }
  let littleEndian: boolean;
  if (payload[start] === 0x49 && payload[start + 1] === 0x49) {
    littleEndian = true;
  } else if (payload[start] === 0x4d && payload[start + 1] === 0x4d) {
    littleEndian = false;
  } else {
    return null;
  }
  const view = new DataView(
    payload.buffer,
    payload.byteOffset + start,
    payload.byteLength - start
  );
  const u16 = (offset: number) => view.getUint16(offset, littleEndian);
  const u32 = (offset: number) => view.getUint32(offset, littleEndian);
  if (u16(2) !== 42) {
    return null;
  }
  const ifdOffset = u32(4);
  if (ifdOffset + 2 > view.byteLength) {
    return null;
  }
  const entries = u16(ifdOffset);
  let dpiX: number | null = null;
  let dpiY: number | null = null;
  let unit = 2; // inches by default
  for (let i = 0; i < entries; i += 1) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > view.byteLength) {
      break;
    }
    const tag = u16(entry);
    const type = u16(entry + 2);
    const count = u32(entry + 4);
    if (tag === 0x011a || tag === 0x011b) {
      if (type === 5 && count >= 1) {
        const valueOffset = u32(entry + 8);
        if (valueOffset + 8 <= view.byteLength) {
          const numerator = u32(valueOffset);
          const denominator = u32(valueOffset + 4);
          if (denominator > 0 && numerator > 0) {
            const value = numerator / denominator;
            if (tag === 0x011a) {
              dpiX = value;
            } else {
              dpiY = value;
            }
          }
        }
      }
    } else if (tag === 0x0128 && type === 3 && count >= 1) {
      unit = u16(entry + 8);
    }
  }
  if (dpiX === null && dpiY === null) {
    return null;
  }
  const x = dpiX ?? dpiY ?? 72;
  const y = dpiY ?? dpiX ?? 72;
  // ResolutionUnit: 2 = inch, 3 = centimetre.
  const factor = unit === 3 ? 2.54 : 1;
  return {
    dpiX: Math.max(1, Math.round(x * factor)),
    dpiY: Math.max(1, Math.round(y * factor)),
  };
}

// ---------------------------------------------------------------------------
// JPEG DPI (JFIF APP0)
// ---------------------------------------------------------------------------

interface JpegJfifLocation {
  readonly segmentStart: number;
  readonly payloadStart: number;
}

function findJpegJfif(bytes: Uint8Array): JpegJfifLocation | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      break;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) {
      break;
    }
    if (offset + 4 > bytes.length) {
      break;
    }
    const length = readU16BE(bytes, offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) {
      break;
    }
    const payloadStart = offset + 4;
    if (marker === 0xe0 && ascii(bytes, payloadStart, 5) === "JFIF\u0000") {
      return { segmentStart: offset, payloadStart };
    }
    offset += 2 + length;
  }
  return null;
}

export function readJpegDpi(bytes: Uint8Array): DPIMetadata | null {
  const location = findJpegJfif(bytes);
  if (!location) {
    return null;
  }
  const p = location.payloadStart;
  if (p + 12 > bytes.length) {
    return null;
  }
  const units = bytes[p + 7];
  const xDensity = readU16BE(bytes, p + 8);
  const yDensity = readU16BE(bytes, p + 10);
  if (units === 0) {
    // Aspect ratio only, no absolute resolution.
    return null;
  }
  const factor = units === 2 ? 2.54 : 1;
  if (xDensity <= 0 || yDensity <= 0) {
    return null;
  }
  return {
    dpiX: Math.max(1, Math.round(xDensity * factor)),
    dpiY: Math.max(1, Math.round(yDensity * factor)),
    units: "dpi",
  };
}

export function patchJpegDpi(
  bytes: Uint8Array,
  dpiX: number,
  dpiY: number
): Uint8Array {
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new ProcessingError("Invalid JPEG data for DPI metadata patching.");
  }
  const x = clampNumber(Math.round(dpiX), 1, 65535);
  const y = clampNumber(Math.round(dpiY), 1, 65535);
  const location = findJpegJfif(bytes);
  let out: Uint8Array;
  if (location) {
    out = new Uint8Array(bytes);
    const p = location.payloadStart;
    out[p + 7] = 1; // units = pixels per inch
    out[p + 8] = (x >> 8) & 0xff;
    out[p + 9] = x & 0xff;
    out[p + 10] = (y >> 8) & 0xff;
    out[p + 11] = y & 0xff;
  } else {
    const app0 = new Uint8Array([
      0xff, 0xe0, 0x00, 0x10,
      0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
      0x01, 0x01, // version 1.1
      0x01, // units = DPI
      (x >> 8) & 0xff, x & 0xff,
      (y >> 8) & 0xff, y & 0xff,
      0x00, 0x00,
    ]);
    out = concatBytes([bytes.subarray(0, 2), app0, bytes.subarray(2)]);
  }

  // Keep an existing EXIF APP1 resolution in sync with JFIF to avoid conflicts.
  let scan = 2;
  while (scan + 4 <= out.length) {
    if (out[scan] !== 0xff) {
      break;
    }
    const marker = out[scan + 1];
    if (marker === 0xff) {
      scan += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      scan += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) {
      break;
    }
    const length = readU16BE(out, scan + 2);
    if (length < 2 || scan + 2 + length > out.length) {
      break;
    }
    const payloadStart = scan + 4;
    if (marker === 0xe1 && ascii(out, payloadStart, 6) === "Exif\u0000\u0000") {
      patchTiffResolutionInPlace(
        out,
        payloadStart + 6,
        length - 2 - 6,
        x,
        y
      );
    }
    scan += 2 + length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// PNG DPI (pHYs chunk)
// ---------------------------------------------------------------------------

let crcTable: Uint32Array | null = null;

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface PngChunk {
  readonly type: string;
  readonly data: Uint8Array;
}

function parsePngChunks(bytes: Uint8Array): PngChunk[] {
  const chunks: PngChunk[] = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const type = ascii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    if (length > 0x7fffffff || dataStart + length + 4 > bytes.length) {
      break;
    }
    chunks.push({
      type,
      data: bytes.slice(dataStart, dataStart + length),
    });
    offset = dataStart + length + 4;
    if (type === "IEND") {
      break;
    }
  }
  return chunks;
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i += 1) {
    out[4 + i] = type.charCodeAt(i);
  }
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

export function readPngDpi(bytes: Uint8Array): DPIMetadata | null {
  if (detectImageFormat(bytes) !== "png") {
    return null;
  }
  for (const chunk of parsePngChunks(bytes)) {
    if (chunk.type === "pHYs" && chunk.data.length >= 9) {
      const xPpm = readU32BE(chunk.data, 0);
      const yPpm = readU32BE(chunk.data, 4);
      const unit = chunk.data[8];
      if (unit !== 1 || xPpm === 0 || yPpm === 0) {
        return null;
      }
      return {
        dpiX: Math.max(1, Math.round(xPpm * 0.0254)),
        dpiY: Math.max(1, Math.round(yPpm * 0.0254)),
        units: "dpi",
      };
    }
  }
  return null;
}

export function patchPngDpi(
  bytes: Uint8Array,
  dpiX: number,
  dpiY: number
): Uint8Array {
  if (detectImageFormat(bytes) !== "png") {
    throw new ProcessingError("Invalid PNG data for DPI metadata patching.");
  }
  const x = clampNumber(Math.round(dpiX), 1, 65535);
  const y = clampNumber(Math.round(dpiY), 1, 65535);
  const xPpm = Math.max(1, Math.round(x / 0.0254));
  const yPpm = Math.max(1, Math.round(y / 0.0254));
  const physData = new Uint8Array(9);
  writeU32BE(physData, 0, xPpm);
  writeU32BE(physData, 4, yPpm);
  physData[8] = 1; // metres

  const chunks = parsePngChunks(bytes);
  const parts: Uint8Array[] = [bytes.slice(0, 8)];
  let inserted = false;
  for (const chunk of chunks) {
    // Drop every stale pHYs and insert exactly one before the first IDAT
    // (or before IEND for an image without IDAT).
    if (chunk.type === "pHYs") {
      continue;
    }
    if (chunk.type === "IDAT" && !inserted) {
      parts.push(buildPngChunk("pHYs", physData));
      inserted = true;
    }
    if (chunk.type === "IEND" && !inserted) {
      parts.push(buildPngChunk("pHYs", physData));
      inserted = true;
    }
    parts.push(buildPngChunk(chunk.type, chunk.data));
  }
  return concatBytes(parts);
}

// ---------------------------------------------------------------------------
// WebP DPI (EXIF chunk + VP8X flag)
// ---------------------------------------------------------------------------

interface WebpChunk {
  readonly fourcc: string;
  readonly data: Uint8Array;
}

function parseWebpChunks(bytes: Uint8Array): WebpChunk[] {
  const chunks: WebpChunk[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourcc = ascii(bytes, offset, 4);
    const size = readU32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    if (dataStart + size > bytes.length) {
      break;
    }
    chunks.push({ fourcc, data: bytes.slice(dataStart, dataStart + size) });
    offset = dataStart + size + (size % 2);
  }
  return chunks;
}

export function readWebpDpi(bytes: Uint8Array): DPIMetadata | null {
  if (detectImageFormat(bytes) !== "webp") {
    return null;
  }
  for (const chunk of parseWebpChunks(bytes)) {
    if (chunk.fourcc === "EXIF") {
      const dpi = readDpiFromExifTiff(chunk.data);
      if (dpi) {
        return { dpiX: dpi.dpiX, dpiY: dpi.dpiY, units: "dpi" };
      }
    }
  }
  return null;
}

function buildWebpChunk(fourcc: string, data: Uint8Array): Uint8Array {
  const padded = data.length % 2 === 1;
  const out = new Uint8Array(8 + data.length + (padded ? 1 : 0));
  for (let i = 0; i < 4; i += 1) {
    out[i] = fourcc.charCodeAt(i);
  }
  writeU32LE(out, 4, data.length);
  out.set(data, 8);
  return out;
}

export function patchWebpDpi(
  bytes: Uint8Array,
  dpiX: number,
  dpiY: number,
  width: number,
  height: number
): Uint8Array {
  if (detectImageFormat(bytes) !== "webp") {
    throw new ProcessingError("Invalid WebP data for DPI metadata patching.");
  }
  const x = clampNumber(Math.round(dpiX), 1, 65535);
  const y = clampNumber(Math.round(dpiY), 1, 65535);
  const chunks = parseWebpChunks(bytes);
  let exif = buildExifTiff(x, y);
  // Preserve other EXIF metadata when the existing EXIF already carries
  // resolution tags by updating those tags in place.
  const existingExif = chunks.find((chunk) => chunk.fourcc === "EXIF");
  if (existingExif) {
    const candidate = new Uint8Array(existingExif.data);
    const prefix = ascii(candidate, 0, 6) === "Exif\u0000\u0000" ? 6 : 0;
    if (
      patchTiffResolutionInPlace(
        candidate,
        prefix,
        candidate.length - prefix,
        x,
        y
      )
    ) {
      exif = candidate;
    }
  }

  const rebuilt: Uint8Array[] = [];
  let hasVp8x = false;

  for (const chunk of chunks) {
    if (chunk.fourcc === "EXIF") {
      continue;
    }
    if (chunk.fourcc === "VP8X") {
      hasVp8x = true;
      const data = new Uint8Array(chunk.data);
      if (data.length >= 1) {
        data[0] = (data[0] | 0x08) & 0xff; // EXIF flag
      }
      rebuilt.push(buildWebpChunk("VP8X", data));
      continue;
    }
    rebuilt.push(buildWebpChunk(chunk.fourcc, chunk.data));
  }

  if (!hasVp8x) {
    if (width <= 0 || height <= 0) {
      throw new ProcessingError(
        "Image dimensions are required to add DPI metadata to this WebP."
      );
    }
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x08; // EXIF flag
    const w = clampNumber(Math.round(width), 1, 16777216) - 1;
    const h = clampNumber(Math.round(height), 1, 16777216) - 1;
    vp8x[4] = w & 0xff;
    vp8x[5] = (w >> 8) & 0xff;
    vp8x[6] = (w >> 16) & 0xff;
    vp8x[7] = h & 0xff;
    vp8x[8] = (h >> 8) & 0xff;
    vp8x[9] = (h >> 16) & 0xff;
    rebuilt.unshift(buildWebpChunk("VP8X", vp8x));
  }

  rebuilt.push(buildWebpChunk("EXIF", exif));

  let payloadSize = 4; // "WEBP"
  for (const part of rebuilt) {
    payloadSize += part.byteLength;
  }
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  writeU32LE(header, 4, payloadSize);
  header.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  return concatBytes([header, ...rebuilt]);
}

// ---------------------------------------------------------------------------
// Unified read / patch
// ---------------------------------------------------------------------------

export interface ReadImageDpiResult {
  readonly format: DetectedImageFormat;
  readonly hasDPI: boolean;
  readonly dpi: DPIMetadata | null;
}

export function readImageDPI(bytes: Uint8Array): ReadImageDpiResult {
  const format = detectImageFormat(bytes);
  let dpi: DPIMetadata | null = null;
  if (format === "jpeg") {
    dpi = readJpegDpi(bytes);
  } else if (format === "png") {
    dpi = readPngDpi(bytes);
  } else if (format === "webp") {
    dpi = readWebpDpi(bytes);
  }
  return { format, hasDPI: dpi !== null, dpi };
}

export function patchImageDPI(
  bytes: Uint8Array,
  format: DetectedImageFormat,
  dpiX: number,
  dpiY: number,
  width = 0,
  height = 0
): Uint8Array {
  switch (format) {
    case "jpeg":
      return patchJpegDpi(bytes, dpiX, dpiY);
    case "png":
      return patchPngDpi(bytes, dpiX, dpiY);
    case "webp":
      return patchWebpDpi(bytes, dpiX, dpiY, width, height);
    default:
      throw new ProcessingError(
        "DPI metadata can only be written to JPEG, PNG, or WebP images."
      );
  }
}

function formatNameForMime(format: ImageOutputFormat): DetectedImageFormat {
  switch (format) {
    case "image/jpeg":
      return "jpeg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
  }
}

/**
 * Extract embedded DPI metadata from an image file without modifying it.
 */
export async function extractDPIMetadata(
  file: File
): Promise<{ hasDPI: boolean; dpi: DPIMetadata | null; format: DetectedImageFormat }> {
  const bytes = await readFileAsBytes(file);
  const result = readImageDPI(bytes);
  return { hasDPI: result.hasDPI, dpi: result.dpi, format: result.format };
}

function convertToInches(value: number, units: ChangeImageDPIOptions["units"]): number {
  switch (units) {
    case "millimeters":
      return value / 25.4;
    case "centimeters":
      return value / 2.54;
    default:
      return value;
  }
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

async function encodeResampledCanvas(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  outputWidth: number,
  outputHeight: number,
  outputFormat: ImageOutputFormat,
  quality: number
): Promise<Uint8Array> {
  assertSafeImageDimensions(outputWidth, outputHeight);
  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }
    if (outputFormat === "image/jpeg") {
      fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      source,
      0,
      0,
      sourceWidth,
      sourceHeight,
      0,
      0,
      outputWidth,
      outputHeight
    );
    const blob = await encodeCanvasToFormat(canvas, outputFormat, quality);
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    disposeCanvas(canvas);
  }
}

/**
 * Main entry point for DPI adjustment.
 * - change-resolution: preserves pixel dimensions, writes DPI metadata.
 * - resample: resamples pixels to the requested print size at target DPI and
 *   writes matching DPI metadata.
 */
export async function changeImageDPI(
  file: File,
  options: ChangeImageDPIOptions
): Promise<ChangeImageDPIResult> {
  assertImageOutputFormat(options.outputFormat);
  const targetDPI = validateTargetDPI(options.targetDPI);
  const quality = clampNumber(options.quality ?? 0.92, 0.05, 1);
  const resolvedMode = options.mode;
  if (resolvedMode !== "change-resolution" && resolvedMode !== "resample") {
    throw new ProcessingError(`Invalid DPI mode: "${String(resolvedMode)}".`);
  }

  const sourceBytes = await readFileAsBytes(file);
  const sourceRead = readImageDPI(sourceBytes);
  const originalDPI: DPIMetadata = sourceRead.dpi ?? {
    dpiX: 72,
    dpiY: 72,
    units: "dpi",
  };

  const decoded = await decodeImageFile(file);
  const originalWidth = decoded.width;
  const originalHeight = decoded.height;

  try {
    let outputWidth = originalWidth;
    let outputHeight = originalHeight;
    let outputBytes: Uint8Array;
    let resizeNote = "";

    if (resolvedMode === "change-resolution") {
      const targetFormat = formatNameForMime(options.outputFormat);
      if (sourceRead.format === targetFormat) {
        // Lossless metadata-only patch: pixel data is preserved untouched.
        outputBytes = patchImageDPI(
          sourceBytes,
          sourceRead.format,
          targetDPI,
          targetDPI,
          originalWidth,
          originalHeight
        );
      } else {
        const encoded = await encodeResampledCanvas(
          decoded.source,
          originalWidth,
          originalHeight,
          originalWidth,
          originalHeight,
          options.outputFormat,
          quality
        );
        outputBytes = patchImageDPI(
          encoded,
          targetFormat,
          targetDPI,
          targetDPI,
          originalWidth,
          originalHeight
        );
      }
    } else {
      const rawWidth = options.targetWidthIn;
      const rawHeight = options.targetHeightIn;
      if (
        rawWidth === undefined ||
        rawHeight === undefined ||
        !Number.isFinite(rawWidth) ||
        !Number.isFinite(rawHeight) ||
        rawWidth <= 0 ||
        rawHeight <= 0
      ) {
        throw new ProcessingError(
          "Target width and height are required for resample mode."
        );
      }
      const targetWidthIn = convertToInches(rawWidth, options.units);
      const targetHeightIn = convertToInches(rawHeight, options.units);
      const targetWidthPx = Math.max(1, Math.round(targetWidthIn * targetDPI));
      const targetHeightPx = Math.max(1, Math.round(targetHeightIn * targetDPI));

      const preserveAspect = options.preserveAspect !== false;
      if (preserveAspect) {
        const scale = Math.min(
          targetWidthPx / originalWidth,
          targetHeightPx / originalHeight
        );
        outputWidth = Math.max(1, Math.round(originalWidth * scale));
        outputHeight = Math.max(1, Math.round(originalHeight * scale));
        if (
          outputWidth !== targetWidthPx ||
          outputHeight !== targetHeightPx
        ) {
          resizeNote = `Aspect ratio preserved to fit within ${targetWidthIn.toFixed(2)}″ × ${targetHeightIn.toFixed(2)}″. `;
        }
      } else {
        outputWidth = targetWidthPx;
        outputHeight = targetHeightPx;
      }

      if (outputWidth > originalWidth || outputHeight > originalHeight) {
        resizeNote +=
          "Upscaling does not create additional original detail. ";
      }

      const targetFormat = formatNameForMime(options.outputFormat);
      const encoded = await encodeResampledCanvas(
        decoded.source,
        originalWidth,
        originalHeight,
        outputWidth,
        outputHeight,
        options.outputFormat,
        quality
      );
      outputBytes = patchImageDPI(
        encoded,
        targetFormat,
        targetDPI,
        targetDPI,
        outputWidth,
        outputHeight
      );
    }

    const blob = createBlob(outputBytes, options.outputFormat);
    const printWidthIn = outputWidth / targetDPI;
    const printHeightIn = outputHeight / targetDPI;
    const printSizeInInches = {
      width: round2(printWidthIn),
      height: round2(printHeightIn),
    };
    const printSizeInMM = {
      width: round2(printWidthIn * 25.4),
      height: round2(printHeightIn * 25.4),
    };

    const dimensionsChanged =
      outputWidth !== originalWidth || outputHeight !== originalHeight;
    const ext = IMAGE_FORMAT_EXTENSION[options.outputFormat];
    const label = IMAGE_FORMAT_LABEL[options.outputFormat];
    const filename = buildOutputFilename(
      file.name,
      resolvedMode === "resample"
        ? `resampled-${targetDPI}dpi`
        : `dpi-${targetDPI}`,
      ext
    );

    const originalDescription = sourceRead.hasDPI
      ? `${originalDPI.dpiX}×${originalDPI.dpiY} DPI`
      : "no embedded DPI (assumed 72 DPI)";

    const note =
      resolvedMode === "change-resolution"
        ? `DPI changed from ${originalDescription} to ${targetDPI} DPI with pixel dimensions preserved (${outputWidth}×${outputHeight}px). Print size: ${printSizeInInches.width}″ × ${printSizeInInches.height}″ (${printSizeInMM.width} × ${printSizeInMM.height} mm). Output: ${label}, ${formatFileSize(blob.size)}.`
        : `${resizeNote}Resampled from ${originalWidth}×${originalHeight}px to ${outputWidth}×${outputHeight}px at ${targetDPI} DPI. Print size: ${printSizeInInches.width}″ × ${printSizeInInches.height}″ (${printSizeInMM.width} × ${printSizeInMM.height} mm). Output: ${label}, ${formatFileSize(blob.size)}.`;

    return {
      blob,
      filename,
      originalWidth,
      originalHeight,
      outputWidth,
      outputHeight,
      originalDPI,
      originalHadDPI: sourceRead.hasDPI,
      outputDPI: { dpiX: targetDPI, dpiY: targetDPI, units: "dpi" },
      mode: resolvedMode,
      dimensionsChanged,
      printSizeInInches,
      printSizeInMM,
      outputFormat: options.outputFormat,
      outputFormatLabel: label,
      note,
    };
  } finally {
    decoded.release();
  }
}

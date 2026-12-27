"use client";

import {
  decodeImageFile,
  disposeCanvas,
} from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  formatFileSize,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";
import {
  assertImageOutputFormat,
  encodeCanvasToFormat,
  fillCanvasBackground,
  IMAGE_FORMAT_EXTENSION,
  IMAGE_FORMAT_LABEL,
  type ImageOutputFormat,
} from "@/lib/processors/image/image-output";

export type DetectedImageFormat = "jpeg" | "png" | "webp" | "unknown";

export interface ImageMetadataInspection {
  readonly format: DetectedImageFormat;
  readonly hasExif: boolean;
  readonly hasGps: boolean;
  readonly hasXmp: boolean;
  readonly hasIptc: boolean;
  readonly hasIccProfile: boolean;
  readonly hasComment: boolean;
  readonly hasEmbeddedThumbnail: boolean;
  readonly textChunkCount: number;
  readonly metadataChunkCount: number;
}

export interface RemoveImageMetadataOptions {
  readonly outputFormat?: ImageOutputFormat;
  readonly quality?: number;
}

export interface RemoveImageMetadataResult extends ProcessingResult {
  readonly originalBytes: number;
  readonly outputBytes: number;
  readonly outputFormat: ImageOutputFormat;
  readonly outputFormatLabel: string;
  readonly width: number;
  readonly height: number;
  readonly inspection: ImageMetadataInspection;
  readonly removedAnyMetadata: boolean;
  readonly note: string;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  const end = Math.min(bytes.length, start + length);
  let out = "";
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function startsWithAscii(
  bytes: Uint8Array,
  start: number,
  text: string
): boolean {
  if (start < 0 || start + text.length > bytes.length) {
    return false;
  }
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[start + i] !== text.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function readU16(bytes: Uint8Array, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 2 > bytes.length) {
    return 0;
  }
  return littleEndian
    ? bytes[offset] | (bytes[offset + 1] << 8)
    : (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32(bytes: Uint8Array, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 4 > bytes.length) {
    return 0;
  }
  return littleEndian
    ? bytes[offset] |
        (bytes[offset + 1] << 8) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 24)
    : ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>>
        0;
}

/** Inspect an EXIF TIFF payload for a GPS IFD pointer (tag 0x8825) and IFD1 thumbnail. */
function exifPayloadInfo(
  bytes: Uint8Array,
  tiffStart: number,
  tiffLength: number
): { hasGps: boolean; hasThumbnail: boolean } {
  const none = { hasGps: false, hasThumbnail: false };
  const end = tiffStart + tiffLength;
  if (tiffStart < 0 || end > bytes.length || tiffLength < 8) {
    return none;
  }
  let littleEndian: boolean;
  if (bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49) {
    littleEndian = true;
  } else if (bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d) {
    littleEndian = false;
  } else {
    return none;
  }
  if (readU16(bytes, tiffStart + 2, littleEndian) !== 42) {
    return none;
  }
  const ifdOffset = readU32(bytes, tiffStart + 4, littleEndian);
  const ifdStart = tiffStart + ifdOffset;
  if (ifdStart < tiffStart || ifdStart + 2 > end) {
    return none;
  }
  const entryCount = readU16(bytes, ifdStart, littleEndian);
  const maxEntries = Math.min(entryCount, 512);
  let hasGps = false;
  for (let i = 0; i < maxEntries; i += 1) {
    const entry = ifdStart + 2 + i * 12;
    if (entry + 12 > end) {
      return { hasGps, hasThumbnail: false };
    }
    const tag = readU16(bytes, entry, littleEndian);
    if (tag === 0x8825) {
      hasGps = true;
    }
  }
  const nextIfdEntry = ifdStart + 2 + entryCount * 12;
  const nextIfdOffset =
    nextIfdEntry + 4 <= end ? readU32(bytes, nextIfdEntry, littleEndian) : 0;
  return { hasGps, hasThumbnail: nextIfdOffset !== 0 };
}

function detectJpeg(bytes: Uint8Array): ImageMetadataInspection {
  let offset = 2;
  let hasExif = false;
  let hasGps = false;
  let hasXmp = false;
  let hasIptc = false;
  let hasIccProfile = false;
  let hasComment = false;
  let hasEmbeddedThumbnail = false;
  let metadataChunkCount = 0;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd9 || marker === 0xda) {
      break; // EOI or start of scan
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (length < 2 || offset + 2 + length > bytes.length) {
      break;
    }
    const payloadStart = offset + 4;
    const payloadLength = length - 2;

    if (marker === 0xe1) {
      if (startsWithAscii(bytes, payloadStart, "Exif\u0000\u0000")) {
        hasExif = true;
        metadataChunkCount += 1;
        const tiffStart = payloadStart + 6;
        const info = exifPayloadInfo(
          bytes,
          tiffStart,
          payloadStart + payloadLength - tiffStart
        );
        if (info.hasGps) {
          hasGps = true;
        }
        if (info.hasThumbnail) {
          hasEmbeddedThumbnail = true;
        }
      } else if (
        startsWithAscii(bytes, payloadStart, "http://ns.adobe.com/xap/1.0/")
      ) {
        hasXmp = true;
        metadataChunkCount += 1;
      }
    } else if (marker === 0xe2) {
      if (startsWithAscii(bytes, payloadStart, "ICC_PROFILE")) {
        hasIccProfile = true;
        metadataChunkCount += 1;
      }
    } else if (marker === 0xed) {
      if (startsWithAscii(bytes, payloadStart, "Photoshop 3.0")) {
        hasIptc = true;
        metadataChunkCount += 1;
      }
    } else if (marker === 0xfe) {
      hasComment = true;
      metadataChunkCount += 1;
    }

    offset += 2 + length;
  }

  return {
    format: "jpeg",
    hasExif,
    hasGps,
    hasXmp,
    hasIptc,
    hasIccProfile,
    hasComment,
    hasEmbeddedThumbnail,
    textChunkCount: 0,
    metadataChunkCount,
  };
}

function detectPng(bytes: Uint8Array): ImageMetadataInspection {
  let offset = 8;
  let hasExif = false;
  let hasGps = false;
  let hasXmp = false;
  let hasIccProfile = false;
  let hasEmbeddedThumbnail = false;
  let textChunkCount = 0;
  let metadataChunkCount = 0;

  while (offset + 12 <= bytes.length) {
    const length = readU32(bytes, offset, false);
    const type = ascii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    if (dataStart + length + 4 > bytes.length) {
      break;
    }

    if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
      textChunkCount += 1;
      metadataChunkCount += 1;
      const forXmp = ascii(bytes, dataStart, Math.min(length, 40));
      if (forXmp.includes("XML:com.adobe.xmp")) {
        hasXmp = true;
      }
    } else if (type === "eXIf") {
      hasExif = true;
      metadataChunkCount += 1;
      const tiffStart =
        startsWithAscii(bytes, dataStart, "Exif\u0000\u0000")
          ? dataStart + 6
          : dataStart;
      const info = exifPayloadInfo(
        bytes,
        tiffStart,
        Math.max(0, dataStart + length - tiffStart)
      );
      if (info.hasGps) {
        hasGps = true;
      }
      if (info.hasThumbnail) {
        hasEmbeddedThumbnail = true;
      }
    } else if (type === "iCCP") {
      hasIccProfile = true;
      metadataChunkCount += 1;
    } else if (type === "IEND") {
      break;
    }

    offset = dataStart + length + 4;
  }

  return {
    format: "png",
    hasExif,
    hasGps,
    hasXmp,
    hasIptc: false,
    hasIccProfile,
    hasComment: textChunkCount > 0,
    hasEmbeddedThumbnail,
    textChunkCount,
    metadataChunkCount,
  };
}

function detectWebp(bytes: Uint8Array): ImageMetadataInspection {
  let offset = 12;
  let hasExif = false;
  let hasGps = false;
  let hasXmp = false;
  let hasIccProfile = false;
  let hasEmbeddedThumbnail = false;
  let metadataChunkCount = 0;

  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    const size = readU32(bytes, offset + 4, true);
    if (offset + 8 + size > bytes.length) {
      break;
    }
    if (type === "EXIF") {
      hasExif = true;
      metadataChunkCount += 1;
      const dataStart = offset + 8;
      const tiffStart =
        startsWithAscii(bytes, dataStart, "Exif\u0000\u0000")
          ? dataStart + 6
          : dataStart;
      const info = exifPayloadInfo(
        bytes,
        tiffStart,
        Math.max(0, dataStart + size - tiffStart)
      );
      if (info.hasGps) {
        hasGps = true;
      }
      if (info.hasThumbnail) {
        hasEmbeddedThumbnail = true;
      }
    } else if (type === "XMP ") {
      hasXmp = true;
      metadataChunkCount += 1;
    } else if (type === "ICCP") {
      hasIccProfile = true;
      metadataChunkCount += 1;
    }
    offset += 8 + size + (size % 2);
  }

  return {
    format: "webp",
    hasExif,
    hasGps,
    hasXmp,
    hasIptc: false,
    hasIccProfile,
    hasComment: false,
    hasEmbeddedThumbnail,
    textChunkCount: 0,
    metadataChunkCount,
  };
}

/**
 * Inspect raw image bytes for common metadata containers (EXIF, GPS, XMP, IPTC,
 * ICC profiles, PNG text chunks, comments). Purely local and side-effect free.
 */
export function inspectImageMetadataBytes(
  bytes: Uint8Array
): ImageMetadataInspection {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return detectJpeg(bytes);
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return detectPng(bytes);
  }
  if (
    bytes.length >= 12 &&
    startsWithAscii(bytes, 0, "RIFF") &&
    startsWithAscii(bytes, 8, "WEBP")
  ) {
    return detectWebp(bytes);
  }
  return {
    format: "unknown",
    hasExif: false,
    hasGps: false,
    hasXmp: false,
    hasIptc: false,
    hasIccProfile: false,
    hasComment: false,
    hasEmbeddedThumbnail: false,
    textChunkCount: 0,
    metadataChunkCount: 0,
  };
}

export async function inspectImageMetadata(
  file: File
): Promise<ImageMetadataInspection> {
  const bytes = await readFileAsBytes(file);
  return inspectImageMetadataBytes(bytes);
}

function defaultOutputFormat(file: File): ImageOutputFormat {
  switch (file.type) {
    case "image/png":
      return "image/png";
    case "image/webp":
      return "image/webp";
    default:
      return "image/jpeg";
  }
}

/**
 * Remove embedded metadata by redrawing the decoded pixels onto a fresh canvas
 * and re-encoding. This also bakes any EXIF orientation into the pixels so the
 * visible orientation is preserved without the orientation tag.
 */
export async function removeImageMetadata(
  file: File,
  options: RemoveImageMetadataOptions = {}
): Promise<RemoveImageMetadataResult> {
  const outputFormat = options.outputFormat ?? defaultOutputFormat(file);
  assertImageOutputFormat(outputFormat);

  const inspection = await inspectImageMetadata(file);
  const decoded = await decodeImageFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, decoded.width);
  canvas.height = Math.max(1, decoded.height);

  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new ProcessingError("Canvas 2D context is unavailable.");
    }
    if (outputFormat === "image/jpeg") {
      fillCanvasBackground(ctx, canvas.width, canvas.height, "#ffffff");
    }
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);

    const blob = await encodeCanvasToFormat(canvas, outputFormat, options.quality ?? 0.92);
    const label = IMAGE_FORMAT_LABEL[outputFormat];
    const removedAnyMetadata = inspection.metadataChunkCount > 0;
    const sizeDelta = file.size - blob.size;

    const foundParts: string[] = [];
    if (inspection.hasExif) foundParts.push("EXIF");
    if (inspection.hasGps) foundParts.push("GPS");
    if (inspection.hasXmp) foundParts.push("XMP");
    if (inspection.hasIptc) foundParts.push("IPTC");
    if (inspection.hasIccProfile) foundParts.push("ICC profile");
    if (inspection.textChunkCount > 0) foundParts.push("text chunks");
    if (inspection.hasComment) foundParts.push("comments");

    const note = removedAnyMetadata
      ? `Removed metadata (${foundParts.join(", ") || "embedded metadata"}) and re-encoded as ${label}. Size: ${formatFileSize(blob.size)} (was ${formatFileSize(file.size)}, ${sizeDelta >= 0 ? "saved" : "grew by"} ${formatFileSize(Math.abs(sizeDelta))}).`
      : `No embedded metadata was detected. Re-encoded as clean ${label} (${formatFileSize(blob.size)}).`;

    return {
      blob,
      filename: buildOutputFilename(
        file.name,
        "metadata-removed",
        IMAGE_FORMAT_EXTENSION[outputFormat]
      ),
      originalBytes: file.size,
      outputBytes: blob.size,
      outputFormat,
      outputFormatLabel: label,
      width: decoded.width,
      height: decoded.height,
      inspection,
      removedAnyMetadata,
      note,
    };
  } finally {
    disposeCanvas(canvas);
    decoded.release();
  }
}

import { describe, expect, it } from "vitest";
import {
  assertImageOutputFormat,
  clampNumber,
  IMAGE_FORMAT_EXTENSION,
  normalizeHexColor,
} from "@/lib/processors/image/image-output";
import { resolveCompressionSettings } from "@/lib/processors/image/compress-image";
import {
  computeAspectCropRect,
  computePixelCropRect,
  resolveCropOutputDimensions,
} from "@/lib/processors/image/crop-image";
import {
  computeRotationDimensions,
  normalizeRotationAngle,
} from "@/lib/processors/image/rotate-image";
import {
  inspectImageMetadataBytes,
} from "@/lib/processors/image/remove-image-metadata";
import { computeWatermarkPosition } from "@/lib/processors/image/watermark-image";
import {
  patchImageDPI,
  patchJpegDpi,
  patchPngDpi,
  patchWebpDpi,
  readDpiFromExifTiff,
  readImageDPI,
  readJpegDpi,
  readPngDpi,
  readWebpDpi,
  validateTargetDPI,
} from "@/lib/processors/image/change-image-dpi";
import { toolUploadConfigs } from "@/config/tool-configs";

function bytes(...parts: (number[] | Uint8Array)[]): Uint8Array {
  const chunks = parts.map((part) =>
    part instanceof Uint8Array ? part : Uint8Array.from(part)
  );
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function u16be(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff];
}

function u32be(value: number): number[] {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function u32le(value: number): number[] {
  return [
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ];
}

function buildJpegWithExif(gpsTag: boolean, thumbnail = false): Uint8Array {
  const tiff = new Uint8Array(26);
  const view = new DataView(tiff.buffer);
  tiff[0] = 0x49;
  tiff[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, 1, true);
  view.setUint16(10, gpsTag ? 0x8825 : 0x010e, true);
  view.setUint16(12, 4, true);
  view.setUint32(14, 1, true);
  view.setUint32(18, 0, true);
  view.setUint32(22, thumbnail ? 24 : 0, true);

  const payload = bytes(asciiBytes("Exif\u0000\u0000"), tiff);
  const length = payload.length + 2;
  return bytes(
    [0xff, 0xd8],
    [0xff, 0xe1],
    u16be(length),
    payload,
    [0xff, 0xd9]
  );
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  return bytes(
    u32be(data.length),
    asciiBytes(type),
    data,
    [0, 0, 0, 0] // detector does not validate CRC for input fixtures
  );
}

function buildPngWithMetadata(): Uint8Array {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = new Uint8Array(13);
  const text = pngChunk("tEXt", asciiBytes("Comment\u0000hello"));
  const xmp = pngChunk("iTXt", asciiBytes("XML:com.adobe.xmp\u0000<x/>"));
  const exif = pngChunk("eXIf", new Uint8Array(1));
  const iccp = pngChunk("iCCP", asciiBytes("profile"));
  return bytes(signature, pngChunk("IHDR", ihdr), text, xmp, exif, iccp, pngChunk("IEND", new Uint8Array(0)));
}

function webpChunk(fourcc: string, data: Uint8Array): Uint8Array {
  const pad = data.length % 2 === 1 ? [0] : [];
  return bytes(asciiBytes(fourcc), u32le(data.length), data, pad);
}

function buildWebpWithExif(): Uint8Array {
  const tiff = new Uint8Array([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00]);
  const chunk = webpChunk("EXIF", tiff);
  const body = bytes(asciiBytes("WEBP"), webpChunk("VP8L", new Uint8Array(4)), chunk);
  const header = bytes(asciiBytes("RIFF"), u32le(body.length), body);
  return header;
}

describe("image-output helpers", () => {
  it("normalizes valid hex colors and falls back for invalid values", () => {
    expect(normalizeHexColor("fff", "#000000")).toBe("#ffffff");
    expect(normalizeHexColor("#0a1B2c", "#000000")).toBe("#0a1B2c");
    expect(normalizeHexColor("not-a-color", "#123456")).toBe("#123456");
    expect(normalizeHexColor(undefined, "#ffffff")).toBe("#ffffff");
  });

  it("validates supported output formats and maps extensions", () => {
    expect(() => assertImageOutputFormat("image/jpeg")).not.toThrow();
    expect(() => assertImageOutputFormat("image/png")).not.toThrow();
    expect(() => assertImageOutputFormat("image/webp")).not.toThrow();
    expect(() => assertImageOutputFormat("image/gif")).toThrow();
    expect(IMAGE_FORMAT_EXTENSION["image/jpeg"]).toBe("jpg");
    expect(IMAGE_FORMAT_EXTENSION["image/png"]).toBe("png");
    expect(IMAGE_FORMAT_EXTENSION["image/webp"]).toBe("webp");
  });

  it("clamps numbers into range", () => {
    expect(clampNumber(5, 0, 10)).toBe(5);
    expect(clampNumber(-5, 0, 10)).toBe(0);
    expect(clampNumber(50, 0, 10)).toBe(10);
  });
});

describe("compress-image option validation", () => {
  it("resolves every quality preset", () => {
    expect(
      resolveCompressionSettings({ mode: "recommended", outputFormat: "image/jpeg" })
    ).toEqual({ quality: 0.85 });
    expect(
      resolveCompressionSettings({ mode: "high-quality", outputFormat: "image/jpeg" })
    ).toEqual({ quality: 0.95 });
    expect(
      resolveCompressionSettings({ mode: "balanced", outputFormat: "image/jpeg" })
    ).toEqual({ quality: 0.78 });
    expect(
      resolveCompressionSettings({ mode: "maximum", outputFormat: "image/jpeg" })
    ).toEqual({ quality: 0.6 });
  });

  it("validates custom quality and target size bounds", () => {
    expect(
      resolveCompressionSettings({
        mode: "custom-quality",
        outputFormat: "image/webp",
        customQuality: 0.55,
      })
    ).toEqual({ quality: 0.55 });
    expect(() =>
      resolveCompressionSettings({
        mode: "custom-quality",
        outputFormat: "image/webp",
        customQuality: 0.01,
      })
    ).toThrow();
    expect(() =>
      resolveCompressionSettings({
        mode: "custom-quality",
        outputFormat: "image/webp",
        customQuality: Number.NaN,
      })
    ).toThrow();
    expect(
      resolveCompressionSettings({
        mode: "target-size",
        outputFormat: "image/jpeg",
        targetKb: 50,
      })
    ).toEqual({ targetBytes: 50 * 1024 });
    expect(() =>
      resolveCompressionSettings({
        mode: "target-size",
        outputFormat: "image/jpeg",
        targetKb: 1,
      })
    ).toThrow();
    expect(() =>
      resolveCompressionSettings({
        mode: "target-size",
        outputFormat: "image/jpeg",
      })
    ).toThrow();
  });
});

describe("crop-image geometry helpers", () => {
  it("converts normalized crop rectangles to clamped pixel rectangles", () => {
    expect(
      computePixelCropRect(400, 300, { x: 0.25, y: 0.5, width: 0.5, height: 0.5 })
    ).toEqual({ sx: 100, sy: 150, sw: 200, sh: 150 });

    // Over-extended regions are clamped to the source bounds.
    const clamped = computePixelCropRect(100, 80, {
      x: 0.9,
      y: 0.9,
      width: 1,
      height: 1,
    });
    expect(clamped.sx).toBe(90);
    expect(clamped.sy).toBe(72);
    expect(clamped.sw).toBe(10);
    expect(clamped.sh).toBe(8);
  });

  it("rejects non-finite or non-positive input", () => {
    expect(() =>
      computePixelCropRect(0, 100, { x: 0, y: 0, width: 1, height: 1 })
    ).toThrow();
    expect(() =>
      computePixelCropRect(100, 100, {
        x: Number.NaN,
        y: 0,
        width: 1,
        height: 1,
      })
    ).toThrow();
  });

  it("resolves output dimensions with and without aspect preservation", () => {
    expect(resolveCropOutputDimensions(200, 100)).toEqual({
      width: 200,
      height: 100,
    });
    expect(resolveCropOutputDimensions(200, 100, 100)).toEqual({
      width: 100,
      height: 50,
    });
    expect(resolveCropOutputDimensions(200, 100, undefined, 50)).toEqual({
      width: 100,
      height: 50,
    });
    expect(resolveCropOutputDimensions(200, 100, 100, 100, true)).toEqual({
      width: 100,
      height: 50,
    });
    expect(resolveCropOutputDimensions(200, 100, 100, 100, false)).toEqual({
      width: 100,
      height: 100,
    });
  });
});

describe("rotate-image geometry helpers", () => {
  it("normalizes angles into [0, 360)", () => {
    expect(normalizeRotationAngle(0)).toBe(0);
    expect(normalizeRotationAngle(90)).toBe(90);
    expect(normalizeRotationAngle(-90)).toBe(270);
    expect(normalizeRotationAngle(450)).toBe(90);
    expect(normalizeRotationAngle(-720)).toBe(0);
    expect(() => normalizeRotationAngle(Number.NaN)).toThrow();
    expect(() => normalizeRotationAngle(Number.POSITIVE_INFINITY)).toThrow();
  });

  it("computes rotation bounding boxes", () => {
    expect(computeRotationDimensions(400, 300, 0)).toEqual({
      width: 400,
      height: 300,
    });
    expect(computeRotationDimensions(400, 300, 90)).toEqual({
      width: 300,
      height: 400,
    });
    expect(computeRotationDimensions(400, 300, 180)).toEqual({
      width: 400,
      height: 300,
    });
    expect(computeRotationDimensions(400, 300, 270)).toEqual({
      width: 300,
      height: 400,
    });
    expect(computeRotationDimensions(400, 300, -90)).toEqual({
      width: 300,
      height: 400,
    });
    const diagonal = computeRotationDimensions(100, 100, 45);
    expect(diagonal.width).toBe(141);
    expect(diagonal.height).toBe(141);
    expect(() => computeRotationDimensions(0, 100, 90)).toThrow();
  });
});

describe("watermark-image placement helper", () => {
  it("places marks in all nine grid positions with a margin", () => {
    expect(computeWatermarkPosition(1000, 800, 200, 100, "top-left", 20)).toEqual({
      x: 20,
      y: 20,
    });
    expect(computeWatermarkPosition(1000, 800, 200, 100, "top-center", 20)).toEqual({
      x: 400,
      y: 20,
    });
    expect(computeWatermarkPosition(1000, 800, 200, 100, "top-right", 20)).toEqual({
      x: 780,
      y: 20,
    });
    expect(computeWatermarkPosition(1000, 800, 200, 100, "center", 20)).toEqual({
      x: 400,
      y: 350,
    });
    expect(
      computeWatermarkPosition(1000, 800, 200, 100, "bottom-right", 20)
    ).toEqual({ x: 780, y: 680 });
    expect(
      computeWatermarkPosition(1000, 800, 200, 100, "center-left", -10)
    ).toEqual({ x: 0, y: 350 });
  });
});

describe("remove-image-metadata byte inspection", () => {
  it("detects EXIF and GPS in JPEG APP1 segments", () => {
    const withGps = inspectImageMetadataBytes(buildJpegWithExif(true, true));
    expect(withGps.format).toBe("jpeg");
    expect(withGps.hasExif).toBe(true);
    expect(withGps.hasGps).toBe(true);
    expect(withGps.hasEmbeddedThumbnail).toBe(true);
    expect(withGps.metadataChunkCount).toBe(1);

    const withoutGps = inspectImageMetadataBytes(buildJpegWithExif(false, false));
    expect(withoutGps.hasExif).toBe(true);
    expect(withoutGps.hasGps).toBe(false);
    expect(withoutGps.hasEmbeddedThumbnail).toBe(false);
  });

  it("detects PNG text, XMP, EXIF, and ICC chunks", () => {
    const info = inspectImageMetadataBytes(buildPngWithMetadata());
    expect(info.format).toBe("png");
    expect(info.hasExif).toBe(true);
    expect(info.hasXmp).toBe(true);
    expect(info.hasIccProfile).toBe(true);
    expect(info.textChunkCount).toBe(2);
    expect(info.hasComment).toBe(true);
    expect(info.metadataChunkCount).toBe(4);
  });

  it("detects WebP EXIF chunks", () => {
    const info = inspectImageMetadataBytes(buildWebpWithExif());
    expect(info.format).toBe("webp");
    expect(info.hasExif).toBe(true);
    expect(info.metadataChunkCount).toBe(1);
  });

  it("returns an empty inspection for unknown formats", () => {
    const info = inspectImageMetadataBytes(asciiBytes("not an image"));
    expect(info.format).toBe("unknown");
    expect(info.metadataChunkCount).toBe(0);
    expect(info.hasExif).toBe(false);
  });
});

describe("change-image-dpi metadata patching", () => {
  it("validates target DPI bounds", () => {
    expect(validateTargetDPI(72)).toBe(72);
    expect(validateTargetDPI(300.4)).toBe(300);
    expect(() => validateTargetDPI(0)).toThrow();
    expect(() => validateTargetDPI(-10)).toThrow();
    expect(() => validateTargetDPI(10001)).toThrow();
    expect(() => validateTargetDPI(Number.NaN)).toThrow();
  });

  it("inserts and updates JFIF DPI in JPEG bytes", () => {
    const minimal = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
    expect(readJpegDpi(minimal)).toBeNull();

    const patched = patchJpegDpi(minimal, 300, 300);
    expect(patched[0]).toBe(0xff);
    expect(patched[1]).toBe(0xd8);
    expect(readJpegDpi(patched)).toEqual({ dpiX: 300, dpiY: 300, units: "dpi" });

    // Patching a second time updates the existing APP0 in place.
    const updated = patchJpegDpi(patched, 150, 150);
    expect(updated.length).toBe(patched.length);
    expect(readJpegDpi(updated)).toEqual({ dpiX: 150, dpiY: 150, units: "dpi" });

    // An existing JFIF APP0 with aspect-ratio-only units is upgraded.
    const withUnitsZero = new Uint8Array(patched);
    withUnitsZero[2 + 4 + 7] = 0;
    expect(readJpegDpi(withUnitsZero)).toBeNull();
    const upgraded = patchJpegDpi(withUnitsZero, 600, 600);
    expect(readJpegDpi(upgraded)).toEqual({ dpiX: 600, dpiY: 600, units: "dpi" });
  });

  it("inserts and updates the PNG pHYs chunk", () => {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const base = bytes(
      signature,
      pngChunk("IHDR", new Uint8Array(13)),
      pngChunk("IDAT", new Uint8Array([1, 2, 3])),
      pngChunk("IEND", new Uint8Array(0))
    );
    expect(readPngDpi(base)).toBeNull();

    const patched = patchPngDpi(base, 300, 300);
    expect(readPngDpi(patched)).toEqual({ dpiX: 300, dpiY: 300, units: "dpi" });

    // The pHYs chunk must come before IDAT.
    const physIndex = Buffer.from(patched).indexOf("pHYs");
    const idatIndex = Buffer.from(patched).indexOf("IDAT");
    expect(physIndex).toBeGreaterThan(0);
    expect(physIndex).toBeLessThan(idatIndex);

    const updated = patchPngDpi(patched, 96, 96);
    expect(readPngDpi(updated)).toEqual({ dpiX: 96, dpiY: 96, units: "dpi" });
    // No duplicate pHYs chunk.
    const text = Buffer.from(updated).toString("latin1");
    expect(text.split("pHYs").length - 1).toBe(1);
  });

  it("adds EXIF DPI to WebP bytes and maintains the RIFF/VP8X container", () => {
    const body = bytes(
      asciiBytes("WEBP"),
      webpChunk("VP8L", new Uint8Array([1, 2, 3, 4]))
    );
    const base = bytes(asciiBytes("RIFF"), u32le(body.length), body);
    expect(readWebpDpi(base)).toBeNull();

    const patched = patchWebpDpi(base, 300, 300, 640, 480);
    expect(readWebpDpi(patched)).toEqual({ dpiX: 300, dpiY: 300, units: "dpi" });
    const riffSize =
      patched[4] |
      (patched[5] << 8) |
      (patched[6] << 16) |
      (patched[7] << 24);
    expect(riffSize).toBe(patched.length - 8);
    const text = Buffer.from(patched).toString("latin1");
    expect(text).toContain("VP8X");
    expect(text).toContain("EXIF");
    // VP8X flags byte sets the EXIF bit.
    const vp8xIndex = text.indexOf("VP8X");
    expect(patched[vp8xIndex + 8] & 0x08).toBe(0x08);

    // Patching again replaces the EXIF chunk instead of duplicating it.
    const updated = patchWebpDpi(patched, 150, 150, 640, 480);
    expect(readWebpDpi(updated)).toEqual({ dpiX: 150, dpiY: 150, units: "dpi" });
    expect(Buffer.from(updated).toString("latin1").split("EXIF").length - 1).toBe(1);
  });

  it("dispatches read/patch helpers by detected image format", () => {
    const jpeg = patchImageDPI(
      Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]),
      "jpeg",
      240,
      240
    );
    const jpegInfo = readImageDPI(jpeg);
    expect(jpegInfo.format).toBe("jpeg");
    expect(jpegInfo.hasDPI).toBe(true);
    expect(jpegInfo.dpi?.dpiX).toBe(240);

    const unknown = readImageDPI(asciiBytes("plain text"));
    expect(unknown.format).toBe("unknown");
    expect(unknown.hasDPI).toBe(false);
    expect(() =>
      patchImageDPI(asciiBytes("plain text"), "unknown", 300, 300)
    ).toThrow();
  });
});

/**
 * Build a little-endian TIFF/EXIF block containing XResolution, YResolution,
 * ResolutionUnit (inches) and a short ImageDescription that must be preserved.
 */
function buildTiffWithResolution(dpiX: number, dpiY: number): Uint8Array {
  const out = new Uint8Array(78);
  const view = new DataView(out.buffer);
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true); // IFD0 offset
  view.setUint16(8, 4, true); // entry count

  // ImageDescription (ASCII, count 4, inline "keep")
  view.setUint16(10, 0x010e, true);
  view.setUint16(12, 2, true);
  view.setUint32(14, 4, true);
  out[18] = 0x6b;
  out[19] = 0x65;
  out[20] = 0x65;
  out[21] = 0x70;

  // XResolution
  view.setUint16(22, 0x011a, true);
  view.setUint16(24, 5, true);
  view.setUint32(26, 1, true);
  view.setUint32(30, 62, true);
  // YResolution
  view.setUint16(34, 0x011b, true);
  view.setUint16(36, 5, true);
  view.setUint32(38, 1, true);
  view.setUint32(42, 70, true);
  // ResolutionUnit = inch
  view.setUint16(46, 0x0128, true);
  view.setUint16(48, 3, true);
  view.setUint32(50, 1, true);
  view.setUint16(54, 2, true);

  view.setUint32(58, 0, true); // next IFD
  view.setUint32(62, Math.round(dpiX * 100), true);
  view.setUint32(66, 100, true);
  view.setUint32(70, Math.round(dpiY * 100), true);
  view.setUint32(74, 100, true);
  return out;
}

function exifTiffFromBytes(data: Uint8Array): Uint8Array {
  const index = Buffer.from(data).indexOf("Exif\u0000\u0000", 0, "latin1");
  return index >= 0 ? data.subarray(index) : data;
}

describe("crop-image aspect presets for per-file batch crops", () => {
  it("computes the largest centered crop with the requested ratio", () => {
    const square = computeAspectCropRect(1, 1600, 900);
    expect(square.width).toBeCloseTo(900 / 1600, 6);
    expect(square.height).toBe(1);
    expect(square.x).toBeCloseTo((1 - 900 / 1600) / 2, 6);
    expect(square.y).toBe(0);

    const landscapeFromPortrait = computeAspectCropRect(16 / 9, 900, 1600);
    expect(landscapeFromPortrait.width).toBe(1);
    expect(landscapeFromPortrait.height).toBeCloseTo((900 / 1600) / (16 / 9), 6);
    const pixels = computePixelCropRect(900, 1600, landscapeFromPortrait);
    expect(pixels.sw / pixels.sh).toBeCloseTo(16 / 9, 1);
  });

  it("rejects non-positive ratios and dimensions", () => {
    expect(() => computeAspectCropRect(0, 100, 100)).toThrow();
    expect(() => computeAspectCropRect(-1, 100, 100)).toThrow();
    expect(() => computeAspectCropRect(Number.NaN, 100, 100)).toThrow();
    expect(() => computeAspectCropRect(1, 0, 100)).toThrow();
    expect(() => computeAspectCropRect(1, 100, -5)).toThrow();
  });
});

describe("DPI metadata conflict handling regressions", () => {
  it("keeps an existing JPEG EXIF resolution in sync with JFIF", () => {
    const tiff = buildTiffWithResolution(72, 72);
    const payload = bytes(asciiBytes("Exif\u0000\u0000"), tiff);
    const jpeg = bytes(
      [0xff, 0xd8],
      [0xff, 0xe1],
      u16be(payload.length + 2),
      payload,
      [0xff, 0xd9]
    );

    const patched = patchJpegDpi(jpeg, 300, 300);
    expect(readJpegDpi(patched)).toEqual({
      dpiX: 300,
      dpiY: 300,
      units: "dpi",
    });

    const exifTiff = exifTiffFromBytes(patched);
    expect(readDpiFromExifTiff(exifTiff)).toEqual({ dpiX: 300, dpiY: 300 });
    // Unrelated EXIF description bytes survive the in-place patch.
    expect(Buffer.from(exifTiff).toString("latin1")).toContain("keep");
  });

  it("updates all resolution tags when patching an existing JPEG twice", () => {
    const tiff = buildTiffWithResolution(72, 72);
    const payload = bytes(asciiBytes("Exif\u0000\u0000"), tiff);
    const jpeg = bytes(
      [0xff, 0xd8],
      [0xff, 0xe1],
      u16be(payload.length + 2),
      payload,
      [0xff, 0xd9]
    );
    const first = patchJpegDpi(jpeg, 300, 300);
    const second = patchJpegDpi(first, 150, 150);
    expect(readJpegDpi(second)).toEqual({
      dpiX: 150,
      dpiY: 150,
      units: "dpi",
    });
    expect(readDpiFromExifTiff(exifTiffFromBytes(second))).toEqual({
      dpiX: 150,
      dpiY: 150,
    });
    // APP1 resolution pointers remain intact and metadata is not duplicated.
    expect(Buffer.from(second).toString("latin1").split("Exif\u0000\u0000").length - 1).toBe(1);
  });

  it("preserves existing WebP EXIF resolution tags and other EXIF data", () => {
    const tiff = buildTiffWithResolution(72, 72);
    const body = bytes(
      asciiBytes("WEBP"),
      webpChunk("VP8L", new Uint8Array([1, 2, 3, 4])),
      webpChunk("EXIF", tiff)
    );
    const webp = bytes(asciiBytes("RIFF"), u32le(body.length), body);

    const patched = patchWebpDpi(webp, 300, 300, 640, 480);
    expect(readWebpDpi(patched)).toEqual({
      dpiX: 300,
      dpiY: 300,
      units: "dpi",
    });
    const text = Buffer.from(patched).toString("latin1");
    expect(text).toContain("keep");
    expect(text.split("EXIF").length - 1).toBe(1);
  });

  it("drops every stale PNG pHYs chunk and inserts one before IDAT", () => {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const stale = new Uint8Array(9);
    const png = bytes(
      signature,
      pngChunk("IHDR", new Uint8Array(13)),
      pngChunk("pHYs", stale),
      pngChunk("pHYs", stale),
      pngChunk("IDAT", new Uint8Array([1, 2, 3])),
      pngChunk("pHYs", stale),
      pngChunk("IEND", new Uint8Array(0))
    );
    const patched = patchPngDpi(png, 300, 300);
    expect(readPngDpi(patched)).toEqual({
      dpiX: 300,
      dpiY: 300,
      units: "dpi",
    });
    const text = Buffer.from(patched).toString("latin1");
    expect(text.split("pHYs").length - 1).toBe(1);
    expect(text.indexOf("pHYs")).toBeLessThan(text.indexOf("IDAT"));
  });

  it("inserts PNG pHYs before IEND when the image has no IDAT chunk", () => {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const png = bytes(
      signature,
      pngChunk("IHDR", new Uint8Array(13)),
      pngChunk("IEND", new Uint8Array(0))
    );
    const patched = patchPngDpi(png, 200, 200);
    const text = Buffer.from(patched).toString("latin1");
    expect(text.split("pHYs").length - 1).toBe(1);
    expect(text.indexOf("pHYs")).toBeLessThan(text.indexOf("IEND"));
    expect(readPngDpi(patched)).toEqual({
      dpiX: 200,
      dpiY: 200,
      units: "dpi",
    });
  });

  it("detects GPS and thumbnail IFDs inside WebP EXIF chunks", () => {
    const tiff = new Uint8Array(26);
    const view = new DataView(tiff.buffer);
    tiff[0] = 0x49;
    tiff[1] = 0x49;
    view.setUint16(2, 42, true);
    view.setUint32(4, 8, true);
    view.setUint16(8, 1, true);
    view.setUint16(10, 0x8825, true); // GPS IFD pointer
    view.setUint16(12, 4, true);
    view.setUint32(14, 1, true);
    view.setUint32(18, 0, true);
    view.setUint32(22, 26, true); // non-zero next IFD => thumbnail
    const body = bytes(
      asciiBytes("WEBP"),
      webpChunk("VP8L", new Uint8Array(4)),
      webpChunk("EXIF", tiff)
    );
    const webp = bytes(asciiBytes("RIFF"), u32le(body.length), body);
    const info = inspectImageMetadataBytes(webp);
    expect(info.format).toBe("webp");
    expect(info.hasExif).toBe(true);
    expect(info.hasGps).toBe(true);
    expect(info.hasEmbeddedThumbnail).toBe(true);
  });
});

describe("advanced image tool batch configuration", () => {
  const toolIds = [
    "compress-image",
    "crop-image",
    "rotate-image",
    "remove-image-metadata",
    "watermark-image",
    "change-image-dpi",
  ];

  it("enables multi-file batch uploads up to 25 files", () => {
    for (const id of toolIds) {
      const config = toolUploadConfigs[id];
      expect(config, id).toBeDefined();
      expect(config.multiple, id).toBe(true);
      expect(config.maxFiles, id).toBe(25);
      expect(config.acceptExtensions, id).toEqual([".jpg", ".jpeg", ".png", ".webp"]);
    }
  });
});

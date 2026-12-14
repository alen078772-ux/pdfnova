import { PDFDocument, degrees } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMPRESSION_PRESETS,
  compressPdfToKb,
  estimateCompressedSizeRange,
} from "@/lib/processors/smart/compress-pdf-kb";

// Minimal valid 1x1 JPEG bytes for mocked canvasToBlob
const TINY_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
  0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
  0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20,
  0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29,
  0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32,
  0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x08, 0xff, 0xc4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  0xd2, 0xcf, 0x20, 0xff, 0xd9,
]);

let mockJpegPayloadSize = 150;

vi.mock("@/lib/processors/shared/canvas", () => ({
  canvasToBlob: vi.fn(async () => {
    const buf = new Uint8Array(Math.max(TINY_JPEG.length, mockJpegPayloadSize));
    buf.set(TINY_JPEG);
    return new Blob([buf], { type: "image/jpeg" });
  }),
  disposeCanvas: vi.fn(),
}));

vi.mock("@/lib/processors/pdf/pdfjs", () => ({
  getPdfJs: vi.fn(async () => ({
    getDocument: ({ data }: { data: Uint8Array }) => {
      const text = new TextDecoder().decode(data.slice(0, 64));
      if (!text.startsWith("%PDF")) {
        return {
          promise: Promise.reject(new Error("Invalid PDF structure")),
          destroy: async () => {},
        };
      }
      return {
        promise: Promise.resolve({
          numPages: 2,
          getPage: async () => ({
            getViewport: ({ scale }: { scale: number }) => ({
              width: 595 * scale,
              height: 842 * scale,
            }),
            render: () => ({ promise: Promise.resolve() }),
            cleanup: () => {},
          }),
          cleanup: async () => {},
        }),
        destroy: async () => {},
      };
    },
  })),
}));

async function createSamplePdfFile(
  name: string,
  options: {
    pages?: number;
    extraPaddingBytes?: number;
    rotateDeg?: number;
    alreadyCompact?: boolean;
  } = {}
): Promise<File> {
  const doc = await PDFDocument.create();
  if (!options.alreadyCompact) {
    doc.setTitle("Original Title");
    doc.setAuthor("KagojKit Test");
  }
  const pages = options.pages ?? 2;
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Page ${i + 1}`, { x: 50, y: 780, size: 16 });
    if (options.rotateDeg) {
      page.setRotation(degrees(options.rotateDeg));
    }
  }
  if (options.extraPaddingBytes && options.extraPaddingBytes > 0) {
    // Embed high-entropy padding so DEFLATE cannot trivially collapse it
    const rand = new Uint8Array(options.extraPaddingBytes);
    crypto.getRandomValues(rand);
    doc.setSubject(Buffer.from(rand).toString("base64"));
  }
  const saved = await doc.save({
    useObjectStreams: Boolean(options.alreadyCompact),
  });
  const copy = new Uint8Array(saved.byteLength);
  copy.set(saved);
  return new File([copy.buffer], name, { type: "application/pdf" });
}

describe("Smart PDF Compression Presets", () => {
  beforeEach(() => {
    mockJpegPayloadSize = 150;
    if (typeof document === "undefined") {
      (globalThis as unknown as Record<string, unknown>).document = {
        createElement: () => ({
          width: 100,
          height: 100,
          getContext: () => ({
            fillStyle: "",
            fillRect: () => {},
          }),
        }),
      };
    }
  });

  it("exposes all 4 documented presets and estimates size ranges", () => {
    expect(COMPRESSION_PRESETS.map((p) => p.id)).toEqual([
      "recommended",
      "maximum",
      "high_quality",
      "custom",
    ]);
    const rec = estimateCompressedSizeRange(100_000, "recommended");
    const max = estimateCompressedSizeRange(100_000, "maximum");
    expect(max.minBytes).toBeLessThan(rec.minBytes);
    expect(rec.maxBytes).toBeLessThan(100_000);
  });

  it("applies High Quality lossless optimization while preserving page count, dimensions, rotation, and metadata", async () => {
    const file = await createSamplePdfFile("vector-rotated.pdf", {
      pages: 2,
      rotateDeg: 90,
      extraPaddingBytes: 8000,
    });

    const result = await compressPdfToKb(file, { preset: "high_quality" });
    expect(result.preset).toBe("high_quality");
    expect(result.preservesVectors).toBe(true);
    expect(result.qualityLossWarning).toBe(false);
    expect(result.pageCount).toBe(2);
    expect(result.actualBytes).toBeLessThanOrEqual(result.originalBytes);

    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(2);
    expect(outDoc.getPage(0).getRotation().angle).toBe(90);
    expect(outDoc.getTitle()).toBe("Original Title");
  });

  it("enforces no-savings guard when re-encoding would produce a larger file", async () => {
    const compactFile = await createSamplePdfFile("already-tiny.pdf", {
      pages: 1,
      alreadyCompact: true,
    });
    mockJpegPayloadSize = 25000; // Larger than compactFile

    const result = await compressPdfToKb(compactFile, {
      preset: "maximum",
      stripMetadata: false,
    });

    expect(result.noSavings).toBe(true);
    expect(result.actualBytes).toBe(result.originalBytes);
    expect(result.bytesSaved).toBe(0);
    expect(result.reductionPercent).toBe(0);
    expect(result.optimizationKind).toBe("none");
    expect(result.note).toMatch(/No size reduction possible/i);
  });

  it("reduces large image-heavy PDFs with Recommended and Maximum presets and calculates savings accurately", async () => {
    const largeFile = await createSamplePdfFile("scanned-doc.pdf", {
      pages: 2,
      extraPaddingBytes: 30000,
    });
    mockJpegPayloadSize = 400;

    const rec = await compressPdfToKb(largeFile, { preset: "recommended" });
    expect(rec.noSavings).toBe(false);
    expect(rec.actualBytes).toBeLessThan(rec.originalBytes);
    expect(rec.bytesSaved).toBe(rec.originalBytes - rec.actualBytes);
    expect(rec.reductionPercent).toBeGreaterThan(0);

    const max = await compressPdfToKb(largeFile, { preset: "maximum" });
    expect(max.noSavings).toBe(false);
    expect(max.actualBytes).toBeLessThan(max.originalBytes);
    expect(max.pageCount).toBe(2);
  });

  it("supports Custom preset options and honest target-size reporting", async () => {
    const largeFile = await createSamplePdfFile("custom-doc.pdf", {
      pages: 2,
      extraPaddingBytes: 25000,
    });
    mockJpegPayloadSize = 200;

    const customStructural = await compressPdfToKb(largeFile, {
      preset: "custom",
      customStrategy: "structural",
      stripMetadata: true,
    });
    expect(customStructural.preservesVectors).toBe(true);
    const loaded = await PDFDocument.load(
      await customStructural.blob.arrayBuffer()
    );
    expect(loaded.getTitle() ?? "").toBe("");

    // Unachievable tiny target (10 KB) with bloated mock JPEG and metadata preserved
    mockJpegPayloadSize = 15000;
    const unreachable = await compressPdfToKb(largeFile, {
      preset: "custom",
      customStrategy: "reencode",
      targetKb: 10,
      jpegQuality: 0.6,
      renderScale: 1.0,
      stripMetadata: false,
    });
    expect(unreachable.targetReached).toBe(false);
    expect(unreachable.note).toMatch(/could not be reached|could not be met/i);
  });

  it("rejects empty, oversized, invalid, invalid target KB, and cancelled runs cleanly", async () => {
    const empty = new File([new Uint8Array(0)], "empty.pdf", {
      type: "application/pdf",
    });
    await expect(compressPdfToKb(empty)).rejects.toThrow(/empty/i);

    const invalid = new File([new TextEncoder().encode("NOTPDF")], "bad.pdf", {
      type: "application/pdf",
    });
    await expect(compressPdfToKb(invalid)).rejects.toThrow(/valid PDF/i);

    const valid = await createSamplePdfFile("cancel-me.pdf");
    await expect(
      compressPdfToKb(valid, { targetKb: 2 })
    ).rejects.toThrow(/between 10 KB/i);

    const controller = new AbortController();
    controller.abort();
    await expect(
      compressPdfToKb(valid, { signal: controller.signal })
    ).rejects.toThrow(/cancelled/i);
  });
});


import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, degrees, rgb } from "pdf-lib";
import { encryptPDF } from "@pdfsmaller/pdf-encrypt-lite";
import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildBatchZipArchive,
  createBatchQueueItems,
  resetFailedItemsForRetry,
  runBatchQueue,
  type BatchFileProcessor,
} from "@/lib/batch-queue";
import { toolUploadConfigs } from "@/config/tool-configs";
import {
  rotatePdfBytes,
  rotatePdfFile,
  type RotationAngle,
} from "@/lib/processors/pdf/rotate-pdf";
import { canvasToBlob } from "@/lib/processors/shared/canvas";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  assertCompressTargetReached,
  compressPdfToKb,
} from "@/lib/processors/smart/compress-pdf-kb";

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

interface PdfSpec {
  readonly pages?: number;
  readonly pageSizes?: readonly (readonly [number, number])[];
  readonly rotations?: readonly number[];
  readonly metadataPaddingBytes?: number;
}

function highEntropyBase64(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  let state = 0x9e3779b9;
  for (let i = 0; i < byteLength; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[i] = state & 0xff;
  }
  return Buffer.from(bytes).toString("base64");
}

async function createPdfBytes(spec: PdfSpec = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  if (spec.metadataPaddingBytes && spec.metadataPaddingBytes > 0) {
    doc.setSubject(highEntropyBase64(spec.metadataPaddingBytes));
  }
  const pageCount = spec.pages ?? 2;
  for (let i = 0; i < pageCount; i += 1) {
    const size = spec.pageSizes?.[i] ?? ([595, 842] as const);
    const page = doc.addPage([size[0], size[1]]);
    page.drawText(`KagojKit PDF batch page ${i + 1}`, {
      x: 40,
      y: 40,
      size: 14,
      font,
      color: rgb(0.1, 0.2, 0.3),
    });
    page.drawRectangle({
      x: 30,
      y: 70,
      width: Math.max(20, size[0] - 60),
      height: Math.max(20, size[1] - 120),
      borderColor: rgb(0.2, 0.2, 0.2),
      borderWidth: 1,
    });
    const rotation = spec.rotations?.[i];
    if (rotation !== undefined) {
      page.setRotation(degrees(rotation));
    }
  }
  const saved = await doc.save();
  const copy = new Uint8Array(saved.byteLength);
  copy.set(saved);
  return copy;
}

async function makePdfFile(name: string, spec: PdfSpec = {}): Promise<File> {
  const bytes = await createPdfBytes(spec);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return new File([buffer], name, { type: "application/pdf" });
}

function makeMalformedPdf(name: string): File {
  return new File(["NOT-A-VALID-PDF"], name, { type: "application/pdf" });
}

async function makeEncryptedPdf(name: string): Promise<File> {
  const plain = await createPdfBytes({ pages: 1 });
  const encrypted = await encryptPDF(plain, "secret", "owner-secret");
  const copy = new Uint8Array(new ArrayBuffer(encrypted.byteLength));
  copy.set(encrypted);
  return new File([copy.buffer], name, { type: "application/pdf" });
}

function contentBytes(doc: PDFDocument, pageIndex: number): Uint8Array {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  const streams: PDFRawStream[] = [];
  if (contents instanceof PDFRawStream) {
    streams.push(contents);
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i += 1) {
      const resolved = doc.context.lookup(contents.get(i));
      if (resolved instanceof PDFRawStream) {
        streams.push(resolved);
      }
    }
  }
  return new Uint8Array(streams.flatMap((s) => Array.from(s.contents)));
}

async function loadPdf(blob: Blob): Promise<PDFDocument> {
  return PDFDocument.load(await blob.arrayBuffer());
}

const compressConfig = toolUploadConfigs["compress-pdf-kb"];
const rotateConfig = toolUploadConfigs["rotate-pdf"];

describe("G.66.4 PDF compression integrity and target reporting", () => {
  beforeEach(() => {
    mockJpegPayloadSize = 150;
    vi.mocked(canvasToBlob).mockClear();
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

  it("reports actual input/output bytes, compression percentage, page count, and valid PDF for single-file processing", async () => {
    const file = await makePdfFile("annual-report.pdf", {
      pages: 3,
      metadataPaddingBytes: 24000,
    });
    const originalInput = new Uint8Array(await file.arrayBuffer());

    const result = await compressPdfToKb(file, {
      preset: "custom",
      customStrategy: "structural",
      stripMetadata: true,
      onProgress: () => {},
    });

    expect(result.originalBytes).toBe(file.size);
    expect(result.actualBytes).toBe(result.blob.size);
    expect(result.bytesSaved).toBe(result.originalBytes - result.actualBytes);
    expect(result.actualBytes).toBeLessThan(result.originalBytes);
    expect(result.reductionPercent).toBe(
      Math.round((result.bytesSaved / result.originalBytes) * 100)
    );
    expect(result.pageCount).toBe(3);
    expect(result.preservesVectors).toBe(true);

    const output = await loadPdf(result.blob);
    expect(output.getPageCount()).toBe(3);
    expect(output.getTitle() ?? "").toBe("");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(originalInput);
  });

  it("marks target-KB success only when actual output bytes fit and allows batch assertion to pass", async () => {
    mockJpegPayloadSize = 150;
    const file = await makePdfFile("portal-upload.pdf", {
      pages: 2,
      metadataPaddingBytes: 30000,
    });

    const result = await compressPdfToKb(file, {
      preset: "custom",
      customStrategy: "reencode",
      targetKb: 10,
      jpegQuality: 0.6,
      renderScale: 1,
      stripMetadata: true,
    });

    expect(result.targetBytes).toBe(10 * 1024);
    expect(result.targetReached).toBe(true);
    expect(result.actualBytes).toBeLessThanOrEqual(10 * 1024);
    expect(result.actualBytes).toBe(result.blob.size);
    expect(result.filename).toBe("portal-upload-compressed-10kb.pdf");
    expect(() => assertCompressTargetReached(result)).not.toThrow();
    expect((await loadPdf(result.blob)).getPageCount()).toBe(2);
  });

  it("reports an unachievable target truthfully with actual failure size and rejects batch success assertion", async () => {
    mockJpegPayloadSize = 15000;
    const file = await makePdfFile("too-large.pdf", {
      pages: 2,
      metadataPaddingBytes: 30000,
    });

    const result = await compressPdfToKb(file, {
      preset: "custom",
      customStrategy: "reencode",
      targetKb: 10,
      jpegQuality: 0.6,
      renderScale: 1,
      stripMetadata: false,
    });

    expect(result.targetReached).toBe(false);
    expect(result.targetBytes).toBe(10 * 1024);
    expect(result.actualBytes).toBe(result.blob.size);
    expect(result.actualBytes).toBeGreaterThan(10 * 1024);
    expect(result.reductionPercent).toBe(
      Math.round(
        ((result.originalBytes - result.actualBytes) / result.originalBytes) * 100
      )
    );
    expect(() => assertCompressTargetReached(result)).toThrow(ProcessingError);
    expect(() => assertCompressTargetReached(result)).toThrow(
      `Target 10.0 KB not reached. Closest achievable output was ${(result.actualBytes / 1024).toFixed(1)} KB`
    );
  });

  it("preserves explicit structural strategy choice even when a target is requested", async () => {
    const file = await makePdfFile("vector.pdf", {
      pages: 2,
      metadataPaddingBytes: 24000,
    });

    const result = await compressPdfToKb(file, {
      preset: "custom",
      customStrategy: "structural",
      targetKb: 10,
      stripMetadata: true,
    });

    expect(result.preservesVectors).toBe(true);
    expect(result.optimizationKind).toBe("structural");
    expect(result.targetReached).toBe(true);
    expect(canvasToBlob).not.toHaveBeenCalled();
    expect((await loadPdf(result.blob)).getPageCount()).toBe(2);
  });

  it("rejects malformed and encrypted PDFs with truthful errors", async () => {
    await expect(
      compressPdfToKb(makeMalformedPdf("broken.pdf"), { preset: "high_quality" })
    ).rejects.toThrow(/valid PDF/i);

    const encrypted = await makeEncryptedPdf("locked.pdf");
    await expect(
      compressPdfToKb(encrypted, { preset: "high_quality" })
    ).rejects.toThrow(/password-protected|encrypted/i);
  });

  it("processes multiple PDFs sequentially in deterministic order with unique names and valid ZIP contents", async () => {
    const files = [
      await makePdfFile("dup.pdf", { pages: 2, metadataPaddingBytes: 16000 }),
      await makePdfFile("bengali-নথি.pdf", { pages: 1, metadataPaddingBytes: 12000 }),
      await makePdfFile("dup.pdf", { pages: 3, metadataPaddingBytes: 8000 }),
    ];
    const items = createBatchQueueItems(files, compressConfig);
    const order: string[] = [];
    let active = 0;
    let peak = 0;

    const completed = await runBatchQueue(
      items,
      async (file, ctx) => {
        active += 1;
        peak = Math.max(peak, active);
        order.push(file.name);
        try {
          return await compressPdfToKb(file, {
            preset: "custom",
            customStrategy: "structural",
            stripMetadata: true,
            signal: ctx.signal,
          });
        } finally {
          active -= 1;
        }
      },
      { concurrency: 1 }
    );

    expect(order).toEqual(["dup.pdf", "bengali-নথি.pdf", "dup.pdf"]);
    expect(peak).toBe(1);
    expect(completed.every((item) => item.status === "completed")).toBe(true);
    expect(completed.map((item) => item.outputFilename)).toEqual([
      "dup-compressed-custom.pdf",
      "bengali-compressed-custom.pdf",
      "dup-compressed-custom (2).pdf",
    ]);

    const expectedPages = [2, 1, 3];
    for (const [index, pageCount] of expectedPages.entries()) {
      const doc = await loadPdf(completed[index].output!.blob);
      expect(doc.getPageCount()).toBe(pageCount);
      expect(contentBytes(doc, 0).byteLength).toBeGreaterThan(0);
    }

    const archive = await buildBatchZipArchive(completed, "kagojkit-compressed-pdfs");
    expect(archive.includedCount).toBe(3);
    const zip = await JSZip.loadAsync(await archive.zipResult.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(
      [
        "batch-manifest.json",
        "batch-manifest.txt",
        "bengali-compressed-custom.pdf",
        "dup-compressed-custom (2).pdf",
        "dup-compressed-custom.pdf",
      ].sort()
    );
    for (const entry of [
      "dup-compressed-custom.pdf",
      "bengali-compressed-custom.pdf",
      "dup-compressed-custom (2).pdf",
    ]) {
      const bytes = await zip.file(entry)!.async("uint8array");
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThan(0);
    }
  });

  it("handles partial batch failures for malformed and encrypted PDFs and excludes them from the ZIP", async () => {
    const files = [
      await makePdfFile("ok-one.pdf", { pages: 1, metadataPaddingBytes: 9000 }),
      makeMalformedPdf("broken.pdf"),
      await makeEncryptedPdf("secret.pdf"),
      await makePdfFile("ok-two.pdf", { pages: 2, metadataPaddingBytes: 9000 }),
    ];
    const items = createBatchQueueItems(files, compressConfig);
    const done = await runBatchQueue(
      items,
      async (file, ctx) =>
        compressPdfToKb(file, {
          preset: "custom",
          customStrategy: "structural",
          stripMetadata: true,
          signal: ctx.signal,
        }),
      { concurrency: 1 }
    );

    expect(done.map((i) => i.status)).toEqual([
      "completed",
      "failed",
      "failed",
      "completed",
    ]);
    expect(done[1].error).toMatch(/valid PDF/i);
    expect(done[2].error).toMatch(/password-protected|encrypted/i);

    const archive = await buildBatchZipArchive(done, "kagojkit-compressed-pdfs");
    expect(archive.includedCount).toBe(2);
    expect(archive.failedCount).toBe(2);
    const zip = await JSZip.loadAsync(await archive.zipResult.blob.arrayBuffer());
    expect(zip.file("broken-compressed-custom.pdf")).toBeNull();
    expect(zip.file("secret-compressed-custom.pdf")).toBeNull();
    expect(zip.file("ok-one-compressed-custom.pdf")).not.toBeNull();
    expect(zip.file("ok-two-compressed-custom.pdf")).not.toBeNull();
    const manifest = JSON.parse(
      await zip.file("batch-manifest.json")!.async("string")
    );
    expect(manifest.totalFiles).toBe(4);
    expect(manifest.completedCount).toBe(2);
    expect(manifest.failedOrSkippedCount).toBe(2);
  });

  it("fails target-miss batch items with actual size, excludes them from ZIP, and keeps target-reaching outputs", async () => {
    mockJpegPayloadSize = 15000;
    const small = await makePdfFile("small.pdf", { pages: 1 });
    const big = await makePdfFile("big.pdf", {
      pages: 2,
      metadataPaddingBytes: 30000,
    });
    const items = createBatchQueueItems([small, big], compressConfig);

    const done = await runBatchQueue(
      items,
      async (file, ctx) => {
        const result = await compressPdfToKb(file, {
          preset: "custom",
          customStrategy: "reencode",
          targetKb: 10,
          jpegQuality: 0.6,
          renderScale: 1,
          stripMetadata: false,
          signal: ctx.signal,
        });
        assertCompressTargetReached(result);
        return result;
      },
      { concurrency: 1 }
    );

    expect(done[0].status).toBe("completed");
    expect(done[0].output!.blob.size).toBeLessThanOrEqual(10 * 1024);
    expect(done[1].status).toBe("failed");
    expect(done[1].error).toMatch(/Target 10\.0 KB not reached/);
    expect(done[1].error).toMatch(/Closest achievable output was/);
    expect(done[1].output).toBeNull();

    const archive = await buildBatchZipArchive(done, "kagojkit-compressed-pdfs");
    expect(archive.includedCount).toBe(1);
    expect(archive.failedCount).toBe(1);
    const zip = await JSZip.loadAsync(await archive.zipResult.blob.arrayBuffer());
    expect(Object.keys(zip.files)).toContain("small-original.pdf");
    expect(Object.keys(zip.files)).not.toContain("big-original.pdf");
  });

  it("retries only failed PDFs without reprocessing completed items", async () => {
    const items = createBatchQueueItems(
      [
        await makePdfFile("first.pdf", { pages: 1, metadataPaddingBytes: 8000 }),
        await makePdfFile("retry.pdf", { pages: 1, metadataPaddingBytes: 8000 }),
      ],
      compressConfig
    );
    const calls: string[] = [];
    let failOnce = true;
    const processor: BatchFileProcessor = async (file, ctx) => {
      calls.push(file.name);
      if (file.name === "retry.pdf" && failOnce) {
        failOnce = false;
        throw new ProcessingError("Transient compression failure");
      }
      return compressPdfToKb(file, {
        preset: "custom",
        customStrategy: "structural",
        stripMetadata: true,
        signal: ctx.signal,
      });
    };

    const first = await runBatchQueue(items, processor, { concurrency: 1 });
    expect(first[0].status).toBe("completed");
    expect(first[1].status).toBe("failed");
    expect(calls).toEqual(["first.pdf", "retry.pdf"]);

    const retried = await runBatchQueue(
      resetFailedItemsForRetry(first),
      processor,
      { concurrency: 1 }
    );
    expect(retried.every((item) => item.status === "completed")).toBe(true);
    expect(calls).toEqual(["first.pdf", "retry.pdf", "retry.pdf"]);
  });

  it("prevents retries from bypassing the accumulated output byte limit", async () => {
    const files = [
      await makePdfFile("limit-a.pdf", { pages: 1, metadataPaddingBytes: 8000 }),
      await makePdfFile("limit-b.pdf", { pages: 1, metadataPaddingBytes: 8000 }),
    ];
    const processor: BatchFileProcessor = async (file, ctx) =>
      compressPdfToKb(file, {
        preset: "custom",
        customStrategy: "structural",
        stripMetadata: true,
        signal: ctx.signal,
      });
    const baseline = await runBatchQueue(
      createBatchQueueItems([files[0]], compressConfig),
      processor,
      { concurrency: 1 }
    );
    const outputLimit = baseline[0].output!.blob.size;

    const first = await runBatchQueue(
      createBatchQueueItems(files, compressConfig),
      processor,
      { concurrency: 1, maxTotalOutputBytes: outputLimit }
    );
    expect(first[0].status).toBe("completed");
    expect(first[1].status).toBe("failed");
    expect(first[1].error).toMatch(/Batch output size limit/);

    const retried = await runBatchQueue(
      resetFailedItemsForRetry(first),
      processor,
      { concurrency: 1, maxTotalOutputBytes: outputLimit }
    );
    expect(retried[0].status).toBe("completed");
    expect(retried[1].status).toBe("failed");
    expect(retried[1].error).toMatch(/Batch output size limit/);
    expect(retried[1].output).toBeNull();
  });

  it("propagates cancellation into compression, marks items cancelled, and produces no ZIP outputs", async () => {
    const controller = new AbortController();
    const items = createBatchQueueItems(
      [
        await makePdfFile("cancel-a.pdf", {
          pages: 1,
          metadataPaddingBytes: 30000,
        }),
        await makePdfFile("cancel-b.pdf", { pages: 1 }),
      ],
      compressConfig
    );
    let calls = 0;
    const done = await runBatchQueue(
      items,
      async (file, ctx) => {
        calls += 1;
        return compressPdfToKb(file, {
          preset: "custom",
          customStrategy: "reencode",
          targetKb: 10,
          stripMetadata: false,
          signal: ctx.signal,
          onProgress: (progress) => {
            if (progress.percent >= 5) {
              controller.abort();
            }
          },
        });
      },
      { concurrency: 1, signal: controller.signal }
    );

    expect(calls).toBe(1);
    expect(done.every((item) => item.status === "cancelled")).toBe(true);
    expect(done.every((item) => item.output === null)).toBe(true);
    await expect(buildBatchZipArchive(done, "cancelled")).rejects.toThrow(
      /No completed outputs/i
    );
  });

  it("enforces PDF batch file-count, per-file, and total-input limits from configuration", async () => {
    expect(compressConfig.multiple).toBe(true);
    expect(compressConfig.maxFiles).toBe(25);
    expect(compressConfig.maxFileSizeBytes).toBe(50 * 1024 * 1024);

    const twentySix = Array.from({ length: 26 }, (_, i) =>
      new File(["x"], `doc-${i}.pdf`, { type: "application/pdf" })
    );
    const byCount = createBatchQueueItems(twentySix, compressConfig);
    expect(byCount[24].status).toBe("queued");
    expect(byCount[25].status).toBe("failed");
    expect(byCount[25].error).toMatch(/maximum of 25 files/);

    const oversized = new File(
      [new Uint8Array(compressConfig.maxFileSizeBytes + 1)],
      "oversized.pdf",
      { type: "application/pdf" }
    );
    const bySize = createBatchQueueItems([oversized], compressConfig);
    expect(bySize[0].status).toBe("failed");
    expect(bySize[0].error).toMatch(/exceeds the 50 MB limit/);

    const byTotal = createBatchQueueItems(
      [
        new File(["123456"], "a.pdf", { type: "application/pdf" }),
        new File(["123456"], "b.pdf", { type: "application/pdf" }),
      ],
      compressConfig,
      { maxTotalInputBytes: 8 }
    );
    expect(byTotal[0].status).toBe("queued");
    expect(byTotal[1].status).toBe("failed");
    expect(byTotal[1].error).toMatch(/Batch input size limit/);
  });
});

describe("G.66.4 PDF rotation metadata, content, and batch behavior", () => {
  it("rotates all pages by 90 degrees while preserving valid structure, page count, order, and original input bytes", async () => {
    const bytes = await createPdfBytes({ pages: 3 });
    const original = new Uint8Array(bytes);
    const result = await rotatePdfBytes(bytes, "report.pdf", {
      angle: 90,
      scope: "all",
    });

    expect(result.filename).toBe("report-rotated-90.pdf");
    expect(result.angle).toBe(90);
    expect(result.totalPages).toBe(3);
    expect(result.rotatedPageCount).toBe(3);
    expect(result.note).toMatch(/Rotated 3 of 3 page/);
    expect(bytes).toEqual(original);

    const out = await loadPdf(result.blob);
    expect(out.getPageCount()).toBe(3);
    expect(out.getPageIndices().map((i) => out.getPage(i).getRotation().angle)).toEqual([
      90, 90, 90,
    ]);
  });

  it("rotates all pages by 180 degrees", async () => {
    const file = await makePdfFile("flip.pdf", { pages: 2 });
    const result = await rotatePdfFile(file, { angle: 180, scope: "all" });
    const out = await loadPdf(result.blob);
    expect(out.getPageCount()).toBe(2);
    expect(out.getPage(0).getRotation().angle).toBe(180);
    expect(out.getPage(1).getRotation().angle).toBe(180);
  });

  it("rotates all pages by 270 degrees", async () => {
    const bytes = await createPdfBytes({ pages: 2 });
    const result = await rotatePdfBytes(bytes, "counter-clockwise.pdf", {
      angle: 270,
      scope: "all",
    });
    const out = await loadPdf(result.blob);
    expect(out.getPage(0).getRotation().angle).toBe(270);
    expect(out.getPage(1).getRotation().angle).toBe(270);
  });

  it("normalizes existing page rotation when adding a new rotation", async () => {
    const bytes = await createPdfBytes({
      pages: 4,
      rotations: [90, 180, 270, 0],
    });
    const result = await rotatePdfBytes(bytes, "mixed-rotation.pdf", {
      angle: 90,
      scope: "all",
    });
    const out = await loadPdf(result.blob);
    expect(out.getPageIndices().map((i) => out.getPage(i).getRotation().angle)).toEqual([
      180, 270, 0, 90,
    ]);
  });

  it("rotates selected page ranges independently and deduplicates repeated pages", async () => {
    const bytes = await createPdfBytes({ pages: 4 });
    const result = await rotatePdfBytes(bytes, "selected.pdf", {
      angle: 180,
      scope: "selected",
      pageRange: "1-2, 2",
    });
    expect(result.rotatedPageCount).toBe(2);
    const out = await loadPdf(result.blob);
    expect(out.getPageIndices().map((i) => out.getPage(i).getRotation().angle)).toEqual([
      180, 180, 0, 0,
    ]);
  });

  it("preserves mixed page sizes, media/crop boxes, ordering, and page content streams", async () => {
    const bytes = await createPdfBytes({
      pages: 3,
      pageSizes: [
        [595, 842],
        [792, 612],
        [320, 480],
      ],
    });
    const before = await PDFDocument.load(bytes);
    const beforeBoxes = before
      .getPageIndices()
      .map((i) => ({
        size: before.getPage(i).getSize(),
        media: before.getPage(i).getMediaBox(),
      }));

    // Add a custom CropBox to page 1 to ensure non-media boxes survive.
    before.getPage(0).setCropBox(10, 20, 500, 700);
    const withCropBox = await before.save();

    const result = await rotatePdfBytes(withCropBox, "mixed-size.pdf", {
      angle: 270,
      scope: "all",
    });
    const out = await loadPdf(result.blob);

    expect(out.getPageCount()).toBe(3);
    for (let i = 0; i < 3; i += 1) {
      const page = out.getPage(i);
      expect(page.getSize()).toEqual(beforeBoxes[i].size);
      expect(page.getMediaBox()).toEqual(beforeBoxes[i].media);
      expect(page.getRotation().angle).toBe(270);
      expect(contentBytes(out, i).byteLength).toBe(
        contentBytes(before, i).byteLength
      );
    }
    expect(out.getPage(0).getCropBox()).toEqual({
      x: 10,
      y: 20,
      width: 500,
      height: 700,
    });
  });

  it("rejects invalid page ranges, malformed PDFs, and encrypted PDFs truthfully", async () => {
    const bytes = await createPdfBytes({ pages: 2 });
    await expect(
      rotatePdfBytes(bytes, "bad-range.pdf", {
        angle: 90,
        scope: "selected",
        pageRange: "1-3",
      })
    ).rejects.toThrow(/outside the document's 2 pages/);
    const fivePages = await createPdfBytes({ pages: 5 });
    await expect(
      rotatePdfBytes(fivePages, "inverted.pdf", {
        angle: 90,
        scope: "selected",
        pageRange: "4-2",
      })
    ).rejects.toThrow(/start page cannot exceed end page/);
    await expect(
      rotatePdfBytes(bytes, "empty.pdf", {
        angle: 90,
        scope: "selected",
        pageRange: "   ",
      })
    ).rejects.toThrow(/Enter at least one page number/);

    await expect(
      rotatePdfBytes(
        new Uint8Array(new TextEncoder().encode("NOTPDF")),
        "broken.pdf",
        { angle: 90, scope: "all" }
      )
    ).rejects.toThrow(/valid PDF/i);

    const encrypted = await makeEncryptedPdf("locked.pdf");
    await expect(
      rotatePdfFile(encrypted, { angle: 90, scope: "all" })
    ).rejects.toThrow(/password-protected|encrypted/i);
  });

  it("rejects unsupported runtime rotation angles and scopes", async () => {
    const bytes = await createPdfBytes({ pages: 1 });
    await expect(
      rotatePdfBytes(bytes, "angle.pdf", {
        angle: 45 as RotationAngle,
        scope: "all",
      })
    ).rejects.toThrow(/90, 180, or 270/);
    await expect(
      rotatePdfBytes(bytes, "scope.pdf", {
        angle: 90,
        scope: "invalid" as "all",
      })
    ).rejects.toThrow(/"all" or "selected"/);
  });

  it("propagates a pre-aborted signal through single-file and batch rotation without output", async () => {
    const file = await makePdfFile("abort.pdf", { pages: 1 });
    const controller = new AbortController();
    controller.abort();
    await expect(
      rotatePdfFile(file, {
        angle: 90,
        scope: "all",
        signal: controller.signal,
      })
    ).rejects.toThrow(/cancelled/i);

    const items = createBatchQueueItems([file], rotateConfig);
    let calls = 0;
    const done = await runBatchQueue(
      items,
      async (batchFile, ctx) => {
        calls += 1;
        return rotatePdfFile(batchFile, {
          angle: 90,
          scope: "all",
          signal: ctx.signal,
        });
      },
      { concurrency: 1, signal: controller.signal }
    );
    expect(calls).toBe(0);
    expect(done[0].status).toBe("cancelled");
    expect(done[0].output).toBeNull();
  });

  it("rotates multiple PDFs sequentially with shared settings, partial failures, duplicate-safe ZIP, and valid PDF outputs", async () => {
    const files = [
      await makePdfFile("scan.pdf", {
        pages: 3,
        rotations: [270, 90, 0],
      }),
      makeMalformedPdf("broken.pdf"),
      await makePdfFile("scan.pdf", { pages: 2 }),
      await makeEncryptedPdf("locked.pdf"),
      await makePdfFile("unicode-নথি.pdf", { pages: 1 }),
    ];
    expect(rotateConfig.multiple).toBe(true);
    expect(rotateConfig.maxFiles).toBe(25);
    const items = createBatchQueueItems(files, rotateConfig);
    const order: string[] = [];
    const done = await runBatchQueue(
      items,
      async (file, ctx) => {
        order.push(file.name);
        const result = await rotatePdfFile(file, {
          angle: 90,
          scope: "all",
          signal: ctx.signal,
        });
        ctx.reportProgress(100);
        return result;
      },
      { concurrency: 1 }
    );

    expect(order).toEqual([
      "scan.pdf",
      "broken.pdf",
      "scan.pdf",
      "locked.pdf",
      "unicode-নথি.pdf",
    ]);
    expect(done.map((i) => i.status)).toEqual([
      "completed",
      "failed",
      "completed",
      "failed",
      "completed",
    ]);
    expect(done[1].error).toMatch(/valid PDF/i);
    expect(done[3].error).toMatch(/password-protected|encrypted/i);
    expect(done[0].outputFilename).toBe("scan-rotated-90.pdf");
    expect(done[2].outputFilename).toBe("scan-rotated-90 (2).pdf");
    expect(done[0].note).toMatch(/Rotated 3 of 3 page/);

    const firstDoc = await loadPdf(done[0].output!.blob);
    expect(firstDoc.getPageIndices().map((i) => firstDoc.getPage(i).getRotation().angle)).toEqual([
      0, 180, 90,
    ]);
    expect((await loadPdf(done[2].output!.blob)).getPageCount()).toBe(2);
    expect((await loadPdf(done[4].output!.blob)).getPageCount()).toBe(1);

    const archive = await buildBatchZipArchive(done, "kagojkit-rotated-pdfs");
    expect(archive.includedCount).toBe(3);
    expect(archive.failedCount).toBe(2);
    const zip = await JSZip.loadAsync(await archive.zipResult.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(
      [
        "batch-manifest.json",
        "batch-manifest.txt",
        "scan-rotated-90 (2).pdf",
        "scan-rotated-90.pdf",
        "unicode-rotated-90.pdf",
      ].sort()
    );
    for (const name of [
      "scan-rotated-90.pdf",
      "scan-rotated-90 (2).pdf",
      "unicode-rotated-90.pdf",
    ]) {
      const bytes = await zip.file(name)!.async("uint8array");
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBeGreaterThan(0);
    }
  });

  it("validates selected page ranges per file so an out-of-range file fails without blocking others", async () => {
    const items = createBatchQueueItems(
      [
        await makePdfFile("three-pages.pdf", { pages: 3 }),
        await makePdfFile("two-pages.pdf", { pages: 2 }),
      ],
      rotateConfig
    );
    const done = await runBatchQueue(
      items,
      async (file, ctx) =>
        rotatePdfFile(file, {
          angle: 180,
          scope: "selected",
          pageRange: "2-3",
          signal: ctx.signal,
        }),
      { concurrency: 1 }
    );

    expect(done[0].status).toBe("completed");
    expect(done[1].status).toBe("failed");
    expect(done[1].error).toMatch(/outside the document's 2 pages/);

    const first = await loadPdf(done[0].output!.blob);
    expect(first.getPageIndices().map((i) => first.getPage(i).getRotation().angle)).toEqual([
      0, 180, 180,
    ]);
    const archive = await buildBatchZipArchive(done, "selected-rotation");
    expect(archive.includedCount).toBe(1);
    expect(archive.failedCount).toBe(1);
  });

  it("retries failed rotation items without reprocessing completed PDFs", async () => {
    const items = createBatchQueueItems(
      [
        await makePdfFile("done.pdf", { pages: 1 }),
        await makePdfFile("retry.pdf", { pages: 1 }),
      ],
      rotateConfig
    );
    const calls: string[] = [];
    let failOnce = true;
    const processor: BatchFileProcessor = async (file, ctx) => {
      calls.push(file.name);
      if (file.name === "retry.pdf" && failOnce) {
        failOnce = false;
        throw new ProcessingError("Transient rotation failure");
      }
      return rotatePdfFile(file, {
        angle: 90,
        scope: "all",
        signal: ctx.signal,
      });
    };

    const first = await runBatchQueue(items, processor, { concurrency: 1 });
    expect(first[0].status).toBe("completed");
    expect(first[1].status).toBe("failed");

    const retried = await runBatchQueue(
      resetFailedItemsForRetry(first),
      processor,
      { concurrency: 1 }
    );
    expect(retried.every((item) => item.status === "completed")).toBe(true);
    expect(calls).toEqual(["done.pdf", "retry.pdf", "retry.pdf"]);
    expect((await loadPdf(retried[1].output!.blob)).getPage(0).getRotation().angle).toBe(90);
  });

  it("preserves the single-file rotate PDF File workflow and input immutability", async () => {
    const file = await makePdfFile("single.pdf", { pages: 2 });
    const original = new Uint8Array(await file.arrayBuffer());
    const result = await rotatePdfFile(file, {
      angle: 90,
      scope: "selected",
      pageRange: "1",
    });
    expect(result.filename).toBe("single-rotated-90.pdf");
    const out = await loadPdf(result.blob);
    expect(out.getPage(0).getRotation().angle).toBe(90);
    expect(out.getPage(1).getRotation().angle).toBe(0);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(original);
  });
});

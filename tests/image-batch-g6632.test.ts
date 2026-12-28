import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_BATCH_TOTAL_OUTPUT_BYTES,
  buildBatchZipArchive,
  createBatchQueueItems,
  runBatchQueue,
  type BatchQueueItem,
} from "@/lib/batch-queue";
import {
  assertResizeTargetReached,
  computeResizeStartDimensions,
  resizeImageToKb,
  validateResizeImageKbOptions,
  type ResizeImageFormat,
} from "@/lib/processors/image/resize-image-kb";
import {
  convertWebpOrHeicBatch,
  convertWebpOrHeicFile,
  createZipFromBatchResults,
  type BatchItemResult,
  type TargetImageFormat,
  type WebpHeicConvertResult,
} from "@/lib/processors/image/webp-heic-converter";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type { DecodedImage } from "@/lib/processors/shared/canvas";
import type { ToolUploadConfig } from "@/types/file-tool";

const CFG: ToolUploadConfig = {
  acceptExtensions: [".webp"],
  acceptMimeTypes: ["image/webp"],
  multiple: true,
  maxFiles: 10,
  maxFileSizeBytes: 1024 * 1024,
  uploadInstruction: "Upload WebP files",
  inputGuidance: "Test WebP files",
};

function makeImageFile(name: string, size = 2048, type = "image/webp"): File {
  return new File([new Uint8Array(size).fill(1)], name, { type });
}

function makeDecoded(
  overrides: Partial<DecodedImage> = {}
): DecodedImage & { releaseSpy: ReturnType<typeof vi.fn> } {
  const releaseSpy = vi.fn();
  return {
    width: 100,
    height: 50,
    source: {} as CanvasImageSource,
    release: releaseSpy,
    releaseSpy,
    ...overrides,
  };
}

function makeQueueItem(
  id: string,
  name: string,
  status: BatchQueueItem["status"] = "queued",
  blobSize = 5
): BatchQueueItem {
  return {
    id,
    file: makeImageFile(name, blobSize),
    sourceFilename: name,
    sizeBytes: blobSize,
    status,
    progress: status === "completed" ? 100 : 0,
    output:
      status === "completed"
        ? { filename: name, blob: new Blob([new Uint8Array(blobSize)]) }
        : null,
    outputFilename: status === "completed" ? name : null,
    error: null,
    note: null,
  };
}

function makeConvertedResult(
  filename: string,
  format: TargetImageFormat,
  content = "converted-image-bytes"
): WebpHeicConvertResult {
  const blob = new Blob([content], { type: format });
  return {
    blob,
    filename,
    originalFormat: "PNG",
    originalWidth: 80,
    originalHeight: 60,
    originalBytes: 120,
    outputFormat: format,
    outputBytes: blob.size,
  };
}

describe("G.66.3.2 resize-image-kb target and dimension behavior", () => {
  it("returns a target-reached result with deterministic filename when quality fits", async () => {
    const file = makeImageFile("photo.png", 9000, "image/png");
    const decoded = makeDecoded();
    const qualities: number[] = [];
    const result = await resizeImageToKb(
      file,
      { targetKb: 5, outputFormat: "image/jpeg", maxQuality: 0.9 },
      {
        decode: async () => decoded,
        encode: async (source, width, height, format, quality) => {
          expect(format).toBe("image/jpeg");
          qualities.push(quality ?? 0);
          return new Blob([new Uint8Array(width * height * (quality ?? 1))], {
            type: "image/jpeg",
          });
        },
      }
    );

    expect(result.targetReached).toBe(true);
    expect(result.actualBytes).toBeLessThanOrEqual(result.targetBytes);
    expect(result.filename).toBe("photo-5kb.jpg");
    expect(result.finalWidth).toBe(100);
    expect(result.finalHeight).toBe(50);
    expect(qualities.length).toBeGreaterThan(0);
    expect(result.note).toMatch(/Target reached/);
    expect(decoded.releaseSpy).toHaveBeenCalledTimes(1);
  });

  it("reduces PNG dimensions while preserving aspect ratio until target is met", async () => {
    const file = makeImageFile("banner.png", 20000, "image/png");
    const decoded = makeDecoded({ width: 200, height: 100 });
    const result = await resizeImageToKb(
      file,
      { targetKb: 5, outputFormat: "image/png" },
      {
        decode: async () => decoded,
        encode: async (_source, width, height) =>
          new Blob([new Uint8Array(width * height)], { type: "image/png" }),
      }
    );

    expect(result.targetReached).toBe(true);
    expect(result.finalWidth).toBeLessThan(200);
    expect(result.finalHeight).toBeLessThan(100);
    expect(result.finalWidth / result.finalHeight).toBeCloseTo(2, 1);
    expect(result.filename).toMatch(/\.png$/);
  });

  it("reports the actual failure size and fails batch enforcement when target cannot be reached", async () => {
    const file = makeImageFile("huge.jpg", 9000, "image/jpeg");
    const decoded = makeDecoded();
    const result = await resizeImageToKb(
      file,
      { targetKb: 5, outputFormat: "image/jpeg" },
      {
        decode: async () => decoded,
        encode: async () => new Blob([new Uint8Array(6000)], { type: "image/jpeg" }),
      }
    );

    expect(result.targetReached).toBe(false);
    expect(result.actualBytes).toBe(6000);
    expect(result.note).toContain(formatFileSize(6000));
    expect(result.note).toContain("5.0 KB");
    expect(() => assertResizeTargetReached(result)).toThrow(ProcessingError);
    expect(() => assertResizeTargetReached(result)).toThrow(
      `Target 5.0 KB not reached. Closest achievable output was ${formatFileSize(6000)}`
    );
    expect(decoded.releaseSpy).toHaveBeenCalledTimes(1);
  });

  it("computes aspect-preserving bounds and clamps invalid quality", () => {
    expect(computeResizeStartDimensions(400, 200, 200, 400, true)).toEqual({
      width: 200,
      height: 100,
    });
    expect(computeResizeStartDimensions(400, 200, 300, 300, true)).toEqual({
      width: 300,
      height: 150,
    });
    expect(computeResizeStartDimensions(400, 200, 200, 100, false)).toEqual({
      width: 200,
      height: 100,
    });
    expect(validateResizeImageKbOptions({ targetKb: 50, outputFormat: "image/webp" })).toEqual({
      targetBytes: 51200,
      maxQuality: 0.95,
    });
    expect(
      validateResizeImageKbOptions({
        targetKb: 50,
        outputFormat: "image/webp",
        maxQuality: 1.5,
      }).maxQuality
    ).toBe(0.98);
  });

  it("rejects invalid target sizes and unsupported output formats", () => {
    expect(() =>
      validateResizeImageKbOptions({ targetKb: 4, outputFormat: "image/jpeg" })
    ).toThrow(/between 5 KB/);
    expect(() =>
      validateResizeImageKbOptions({ targetKb: Number.NaN, outputFormat: "image/png" })
    ).toThrow(/between 5 KB/);
    expect(() =>
      validateResizeImageKbOptions({
        targetKb: 50,
        outputFormat: "image/gif" as ResizeImageFormat,
      })
    ).toThrow(/Unsupported output format/);
  });

  it("propagates cancellation after an in-flight encode and releases the decoded bitmap", async () => {
    const file = makeImageFile("cancel.png", 4096, "image/png");
    const decoded = makeDecoded();
    const controller = new AbortController();
    const encodeCalls: number[] = [];

    await expect(
      resizeImageToKb(
        file,
        {
          targetKb: 5,
          outputFormat: "image/jpeg",
          signal: controller.signal,
        },
        {
          decode: async () => decoded,
          encode: async (_source, width, height) => {
            encodeCalls.push(width, height);
            controller.abort();
            return new Blob([new Uint8Array(100)], { type: "image/jpeg" });
          },
        }
      )
    ).rejects.toThrow(/cancelled/i);

    expect(encodeCalls.length).toBeGreaterThan(0);
    expect(decoded.releaseSpy).toHaveBeenCalledTimes(1);
  });
});

describe("G.66.3.2 shared batch memory and duplicate safeguards", () => {
  it("rejects files beyond maxFiles and beyond the total batch input byte limit", () => {
    const files = [
      makeImageFile("a.webp", 6),
      makeImageFile("b.webp", 6),
      makeImageFile("c.webp", 1),
    ];
    const limitedByFiles = createBatchQueueItems(files, {
      ...CFG,
      maxFiles: 1,
    });
    expect(limitedByFiles[0].status).toBe("queued");
    expect(limitedByFiles[1].status).toBe("failed");
    expect(limitedByFiles[1].error).toMatch(/maximum of 1 files/);
    expect(limitedByFiles[2].status).toBe("failed");

    const limitedByBytes = createBatchQueueItems(files, CFG, {
      maxTotalInputBytes: 10,
    });
    expect(limitedByBytes[0].status).toBe("queued");
    expect(limitedByBytes[1].status).toBe("failed");
    expect(limitedByBytes[1].error).toMatch(/Batch input size limit/);
    expect(limitedByBytes[2].status).toBe("queued");
  });

  it("enforces accumulated output byte limits while preserving earlier successes", async () => {
    const items = createBatchQueueItems(
      [makeImageFile("a.webp"), makeImageFile("b.webp")],
      CFG
    );
    const done = await runBatchQueue(
      items,
      async (file) => ({
        filename: file.name,
        blob: new Blob([new Uint8Array(6)]),
      }),
      { concurrency: 1, maxTotalOutputBytes: 10 }
    );

    expect(done[0].status).toBe("completed");
    expect(done[1].status).toBe("failed");
    expect(done[1].error).toMatch(/Batch output size limit/);
    expect(done[1].output).toBeNull();
  });

  it("counts already completed outputs toward the accumulated output limit", async () => {
    const alreadyCompleted = makeQueueItem("done", "done.webp", "completed", 8);
    const queued = makeQueueItem("next", "next.webp", "queued", 5);
    const done = await runBatchQueue(
      [alreadyCompleted, queued],
      async (file) => ({
        filename: file.name,
        blob: new Blob([new Uint8Array(5)]),
      }),
      { concurrency: 1, maxTotalOutputBytes: 10 }
    );

    expect(done[0].status).toBe("completed");
    expect(done[1].status).toBe("failed");
    expect(done[1].error).toMatch(/output size limit/);
  });

  it("uses a default output ceiling and refuses ZIP inputs above the configured limit", async () => {
    expect(MAX_BATCH_TOTAL_OUTPUT_BYTES).toBeGreaterThan(0);
    const items = [
      makeQueueItem("a", "a.webp", "completed", 6),
      makeQueueItem("b", "b.webp", "completed", 6),
    ];
    await expect(
      buildBatchZipArchive(items, "test", undefined, { maxZipInputBytes: 10 })
    ).rejects.toThrow(/ZIP archive input size/);
  });

  it("prevents concurrent duplicate execution of the same queue item IDs", async () => {
    const items = createBatchQueueItems([makeImageFile("dup.webp")], CFG);
    let releaseGate: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let calls = 0;

    const first = runBatchQueue(
      items,
      async (file) => {
        calls += 1;
        await gate;
        return { filename: file.name, blob: new Blob(["ok"]) };
      },
      { concurrency: 1 }
    );
    const second = await runBatchQueue(
      items,
      async (file) => {
        calls += 1;
        return { filename: file.name, blob: new Blob(["duplicate"]) };
      },
      { concurrency: 1 }
    );
    releaseGate();
    const firstDone = await first;

    expect(calls).toBe(1);
    expect(firstDone[0].status).toBe("completed");
    expect(second[0].status).toBe("queued");
    expect(second[0].output).toBeNull();
  });

  it("propagates mid-flight cancellation to processor signals and leaves no outputs", async () => {
    const items = createBatchQueueItems(
      [makeImageFile("one.webp"), makeImageFile("two.webp")],
      CFG
    );
    const controller = new AbortController();
    let calls = 0;
    let sawAbortedSignal = false;

    const done = await runBatchQueue(
      items,
      async (file, ctx) => {
        calls += 1;
        controller.abort();
        sawAbortedSignal = ctx.signal.aborted;
        return { filename: file.name, blob: new Blob(["late-output"]) };
      },
      { concurrency: 1, signal: controller.signal }
    );

    expect(calls).toBe(1);
    expect(sawAbortedSignal).toBe(true);
    expect(done.every((item) => item.status === "cancelled")).toBe(true);
    expect(done.every((item) => item.output === null)).toBe(true);
  });
});

describe("G.66.3.2 WebP/HEIC conversion validation and batch hardening", () => {
  it("rejects unsupported inputs, invalid target formats, and non-finite quality before decoding", async () => {
    const pdf = new File(["not-an-image"], "doc.pdf", {
      type: "application/pdf",
    });
    await expect(
      convertWebpOrHeicFile(pdf, { outputFormat: "image/webp", quality: 0.8 })
    ).rejects.toThrow(/not a supported/);

    const image = makeImageFile("photo.png", 16, "image/png");
    await expect(
      convertWebpOrHeicFile(image, {
        outputFormat: "image/heic" as TargetImageFormat,
        quality: 0.8,
      })
    ).rejects.toThrow(/Unsupported target format/);

    await expect(
      convertWebpOrHeicFile(image, {
        outputFormat: "image/webp",
        quality: Number.NaN,
      })
    ).rejects.toThrow(/quality must be a finite number/);
  });

  it("isolates per-file size failures, passes shared settings/signal, and never claims HEIC output", async () => {
    const controller = new AbortController();
    const files = [
      makeImageFile("small.png", 4, "image/png"),
      makeImageFile("large.png", 12, "image/png"),
    ];
    const captured: Array<{
      name: string;
      format: string;
      quality: number;
      signal?: AbortSignal;
    }> = [];

    const summary = await convertWebpOrHeicBatch(files, {
      outputFormat: "image/jpeg",
      quality: 0.75,
      maxFileSizeBytes: 8,
      signal: controller.signal,
      convertFile: async (file, opts) => {
        captured.push({
          name: file.name,
          format: opts.outputFormat,
          quality: opts.quality,
          signal: opts.signal,
        });
        return makeConvertedResult(`${file.name}.jpg`, opts.outputFormat, "jpeg-bytes");
      },
    });

    expect(summary.succeeded).toBe(1);
    expect(summary.failed).toBe(1);
    expect(summary.items[1].error).toMatch(/per-file size limit/);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      name: "small.png",
      format: "image/jpeg",
      quality: 0.75,
    });
    expect(captured[0].signal).toBe(controller.signal);
    expect(summary.zipResult?.filename).toBe("kagojkit-webp-heic-converted-jpg.zip");

    const zip = await JSZip.loadAsync(await summary.zipResult!.blob.arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(["small-converted.jpg"]);
  });

  it("rejects a pre-aborted batch with a cancellation error", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      convertWebpOrHeicBatch([makeImageFile("a.webp", 8, "image/webp")], {
        outputFormat: "image/webp",
        quality: 0.9,
        signal: controller.signal,
      })
    ).rejects.toThrow(/cancelled/i);
  });

  it("sanitizes traversal and duplicate ZIP entry names in the legacy batch ZIP builder", async () => {
    const items: BatchItemResult[] = [
      {
        id: "0",
        sourceName: "a.jpg",
        sourceBytes: 10,
        status: "success",
        zipFilename: "../../evil.jpg",
        result: makeConvertedResult("a.jpg", "image/jpeg", "first"),
      },
      {
        id: "1",
        sourceName: "b.jpg",
        sourceBytes: 10,
        status: "success",
        zipFilename: "evil.jpg",
        result: makeConvertedResult("b.jpg", "image/jpeg", "second"),
      },
    ];
    const zipResult = await createZipFromBatchResults(items, "image/jpeg");
    expect(zipResult).not.toBeNull();
    const zip = await JSZip.loadAsync(await zipResult!.blob.arrayBuffer());
    const entries = Object.keys(zip.files).sort();
    expect(entries).toEqual(["b-converted.jpg", "evil.jpg"]);
    expect(entries.some((entry) => entry.includes("..") || entry.includes("/"))).toBe(false);
    expect(await zip.file("evil.jpg")!.async("string")).toBe("first");
    expect(await zip.file("b-converted.jpg")!.async("string")).toBe("second");
  });
});

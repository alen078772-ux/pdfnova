import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  buildUniqueBatchOutputFilename,
  convertWebpOrHeicBatch,
  createZipFromBatchResults,
  isSupportedWebpHeicInput,
  isTargetImageFormat,
  type BatchItemResult,
  type TargetImageFormat,
  type WebpHeicConvertResult,
} from "@/lib/processors/image/webp-heic-converter";
import { ProcessingError } from "@/lib/processors/shared/errors";

function makeFakeResult(
  filename: string,
  format: TargetImageFormat,
  content = "converted-image-bytes"
): WebpHeicConvertResult {
  const blob = new Blob([content], { type: format });
  return {
    blob,
    filename,
    originalFormat: "HEIC",
    originalWidth: 800,
    originalHeight: 600,
    originalBytes: 1024,
    outputFormat: format,
    outputBytes: blob.size,
  };
}

describe("isSupportedWebpHeicInput & isTargetImageFormat", () => {
  it("validates supported input extensions and MIME types", () => {
    expect(
      isSupportedWebpHeicInput({ name: "photo.HEIC", type: "" })
    ).toBe(true);
    expect(
      isSupportedWebpHeicInput({ name: "shot.heif", type: "image/heif" })
    ).toBe(true);
    expect(
      isSupportedWebpHeicInput({ name: "banner.webp", type: "image/webp" })
    ).toBe(true);
    expect(
      isSupportedWebpHeicInput({ name: "doc.pdf", type: "application/pdf" })
    ).toBe(false);
  });

  it("validates supported target output formats", () => {
    expect(isTargetImageFormat("image/webp")).toBe(true);
    expect(isTargetImageFormat("image/jpeg")).toBe(true);
    expect(isTargetImageFormat("image/png")).toBe(true);
    expect(isTargetImageFormat("image/gif")).toBe(false);
  });
});

describe("buildUniqueBatchOutputFilename", () => {
  it("generates unique predictable filenames when duplicate input names exist", () => {
    const used = new Set<string>();
    expect(buildUniqueBatchOutputFilename("IMG_001.HEIC", "image/webp", used)).toBe(
      "IMG_001-converted.webp"
    );
    expect(buildUniqueBatchOutputFilename("IMG_001.HEIC", "image/webp", used)).toBe(
      "IMG_001-converted-2.webp"
    );
    expect(buildUniqueBatchOutputFilename("IMG_001.png", "image/webp", used)).toBe(
      "IMG_001-converted-3.webp"
    );
  });
});

describe("createZipFromBatchResults", () => {
  it("packages only successful non-empty items into a ZIP with unique entries", async () => {
    const items: BatchItemResult[] = [
      {
        id: "0",
        sourceName: "a.heic",
        sourceBytes: 100,
        status: "success",
        zipFilename: "a-converted.jpg",
        result: makeFakeResult("a-converted.jpg", "image/jpeg", "jpg-1"),
      },
      {
        id: "1",
        sourceName: "bad.heic",
        sourceBytes: 100,
        status: "error",
        error: "Decode failed",
      },
      {
        id: "2",
        sourceName: "empty.webp",
        sourceBytes: 100,
        status: "success",
        zipFilename: "empty-converted.jpg",
        result: makeFakeResult("empty-converted.jpg", "image/jpeg", ""),
      },
      {
        id: "3",
        sourceName: "b.webp",
        sourceBytes: 120,
        status: "success",
        zipFilename: "b-converted.jpg",
        result: makeFakeResult("b-converted.jpg", "image/jpeg", "jpg-2"),
      },
    ];

    const zipResult = await createZipFromBatchResults(items, "image/jpeg");
    expect(zipResult).not.toBeNull();
    expect(zipResult?.filename).toBe("kagojkit-webp-heic-converted-jpg.zip");

    const zip = await JSZip.loadAsync(await zipResult!.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual([
      "a-converted.jpg",
      "b-converted.jpg",
    ]);
  });

  it("returns null when no successful outputs exist", async () => {
    const items: BatchItemResult[] = [
      {
        id: "0",
        sourceName: "bad.heic",
        sourceBytes: 100,
        status: "error",
        error: "Decode failed",
      },
    ];
    expect(await createZipFromBatchResults(items, "image/png")).toBeNull();
  });
});

describe("convertWebpOrHeicBatch", () => {
  it("processes multiple files, isolates partial failures, and builds a ZIP for successful outputs", async () => {
    const files = [
      new File(["data-1"], "photo.heic", { type: "image/heic" }),
      new File(["data-2"], "photo.heic", { type: "image/heic" }),
      new File(["bad"], "corrupt.webp", { type: "image/webp" }),
      new File(["bad-ext"], "notes.txt", { type: "text/plain" }),
    ];

    const summary = await convertWebpOrHeicBatch(files, {
      outputFormat: "image/png",
      quality: 0.9,
      convertFile: async (file, opts) => {
        if (file.name === "corrupt.webp") {
          throw new ProcessingError("Corrupt WebP header");
        }
        return makeFakeResult(file.name, opts.outputFormat, `ok:${file.name}`);
      },
    });

    expect(summary.total).toBe(4);
    expect(summary.succeeded).toBe(2);
    expect(summary.failed).toBe(2);
    expect(summary.items[0].result?.filename).toBe("photo-converted.png");
    expect(summary.items[1].result?.filename).toBe("photo-converted-2.png");
    expect(summary.items[2].status).toBe("error");
    expect(summary.items[2].error).toContain("Corrupt WebP header");
    expect(summary.items[3].status).toBe("error");
    expect(summary.zipResult).not.toBeNull();

    const zip = await JSZip.loadAsync(await summary.zipResult!.blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual([
      "photo-converted-2.png",
      "photo-converted.png",
    ]);
  });

  it("returns zipResult = null when every file in the batch fails", async () => {
    const files = [
      new File(["a"], "one.heic", { type: "image/heic" }),
      new File(["b"], "two.webp", { type: "image/webp" }),
    ];

    const summary = await convertWebpOrHeicBatch(files, {
      outputFormat: "image/webp",
      quality: 0.9,
      convertFile: async () => {
        throw new ProcessingError("Decoder error");
      },
    });

    expect(summary.total).toBe(2);
    expect(summary.succeeded).toBe(0);
    expect(summary.failed).toBe(2);
    expect(summary.zipResult).toBeNull();
  });

  it("rejects empty file lists and exceeds maxFiles limits", async () => {
    await expect(
      convertWebpOrHeicBatch([], {
        outputFormat: "image/webp",
        quality: 0.9,
      })
    ).rejects.toThrow(ProcessingError);

    const twoFiles = [
      new File(["a"], "a.webp", { type: "image/webp" }),
      new File(["b"], "b.webp", { type: "image/webp" }),
    ];
    await expect(
      convertWebpOrHeicBatch(twoFiles, {
        outputFormat: "image/webp",
        quality: 0.9,
        maxFiles: 1,
      })
    ).rejects.toThrow(ProcessingError);
  });
});

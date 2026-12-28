import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  buildBatchZipArchive,
  computeBatchSummary,
  createBatchQueueItems,
  resetFailedItemsForRetry,
  runBatchQueue,
  type BatchQueueItem,
} from "@/lib/batch-queue";
import type { ToolUploadConfig as TUC } from "@/types/file-tool";

const CFG: TUC = {
  acceptExtensions: [".txt"],
  acceptMimeTypes: ["text/plain"],
  multiple: true,
  maxFiles: 10,
  maxFileSizeBytes: 1 * 1024 * 1024,
  uploadInstruction: "Upload text files",
  inputGuidance: "Small text files",
};

function makeFile(name: string, content: string | Uint8Array): File {
  const buf = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  return new File([copy.buffer], name, { type: "text/plain" });
}

/* ──────────────────────────────────────────────────────
 * BATCH ENGINE REGRESSION TESTS (15)
 * ────────────────────────────────────────────────────── */
describe("batch engine regression", () => {
  it("01 – empty input queue returns unchanged", async () => {
    const result = await runBatchQueue([], async () => ({ filename: "x", blob: new Blob([]) }));
    expect(result).toEqual([]);
    expect(computeBatchSummary(result).total).toBe(0);
  });

  it("02 – single-file successful processing", async () => {
    const files = [makeFile("single.txt", "hello")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => ({
      filename: `out-${f.name}`,
      blob: new Blob([await f.arrayBuffer()]),
    }));
    expect(done).toHaveLength(1);
    expect(done[0].status).toBe("completed");
    expect(done[0].outputFilename).toBe("out-single.txt");
    expect(done[0].progress).toBe(100);
  });

  it("03 – multiple-file deterministic processing order", async () => {
    const order: string[] = [];
    const files = ["a.txt", "b.txt", "c.txt", "d.txt"].map((n) => makeFile(n, n));
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => {
      order.push(f.name);
      return { filename: `out-${f.name}`, blob: new Blob([]) };
    }, { concurrency: 1 });
    expect(order).toEqual(["a.txt", "b.txt", "c.txt", "d.txt"]);
    expect(done.map((d) => d.sourceFilename)).toEqual(["a.txt", "b.txt", "c.txt", "d.txt"]);
  });

  it("04 – sequential processor execution with concurrency 1", async () => {
    const timeline: { name: string; start: number; end: number }[] = [];
    const files = ["a.txt", "b.txt"].map((n) => makeFile(n, n));
    const items = createBatchQueueItems(files, CFG);
    await runBatchQueue(items, async (f) => {
      const start = Date.now();
      await new Promise((r) => setTimeout(r, 25));
      const end = Date.now();
      timeline.push({ name: f.name, start, end });
      return { filename: f.name, blob: new Blob([]) };
    }, { concurrency: 1 });
    expect(timeline).toHaveLength(2);
    expect(timeline[1].start).toBeGreaterThanOrEqual(timeline[0].end);
  });

  it("05 – partial success with failed inputs", async () => {
    const files = [makeFile("ok.txt", "x"), makeFile("fail.txt", "y"), makeFile("ok2.txt", "z")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => {
      if (f.name === "fail.txt") throw new Error("boom");
      return { filename: f.name, blob: new Blob([f.name]) };
    });
    expect(done[0].status).toBe("completed");
    expect(done[1].status).toBe("failed");
    expect(done[1].error).toContain("boom");
    expect(done[2].status).toBe("completed");
  });

  it("06 – complete batch failure", async () => {
    const files = [makeFile("a.txt", "a"), makeFile("b.txt", "b")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async () => {
      throw new Error("always fails");
    });
    expect(done.every((d) => d.status === "failed")).toBe(true);
  });

  it("07 – processor exception handling captures message", async () => {
    const files = [makeFile("err.txt", "x")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => {
      throw new Error(`parse error in ${f.name}`);
    });
    expect(done[0].error).toMatch(/parse error/);
    expect(done[0].output).toBeNull();
  });

  it("08 – multiple outputs from one input (ZIP processor)", async () => {
    const zip = new JSZip();
    zip.file("page1.txt", "hello");
    zip.file("page2.txt", "world");
    const zipBlob = await zip.generateAsync({ type: "blob" });

    const files = [makeFile("multi.txt", "m")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async () => ({
      filename: "multi-pages.zip",
      blob: zipBlob,
    }));
    expect(done[0].status).toBe("completed");
    expect(done[0].output?.filename).toBe("multi-pages.zip");
  });

  it("09 – output-to-source association preserved", async () => {
    const files = [makeFile("src1.txt", "1"), makeFile("src2.txt", "2")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => ({
      filename: `out-${f.name}`,
      blob: new Blob([`out:${f.name}`]),
    }));
    expect(done[0].sourceFilename).toBe("src1.txt");
    expect(done[0].outputFilename).toBe("out-src1.txt");
    expect(done[1].sourceFilename).toBe("src2.txt");
    expect(done[1].outputFilename).toBe("out-src2.txt");
  });

  it("10 – retry failed items without reprocessing successes", async () => {
    let failFlag = true;
    const files = [makeFile("ok.txt", "ok"), makeFile("fail.txt", "fail")];
    const items = createBatchQueueItems(files, CFG);

    const first = await runBatchQueue(items, async (f) => {
      if (failFlag && f.name === "fail.txt") throw new Error("fail");
      return { filename: f.name, blob: new Blob([]) };
    });
    expect(first[1].status).toBe("failed");

    failFlag = false;
    const retryQueue = resetFailedItemsForRetry(first);
    expect(retryQueue[0].status).toBe("completed");
    expect(retryQueue[1].status).toBe("queued");

    const second = await runBatchQueue(retryQueue, async (f) => ({
      filename: f.name,
      blob: new Blob([]),
    }));
    expect(second.every((s) => s.status === "completed")).toBe(true);
  });

  it("11 – cancellation of queued items", async () => {
    const files = Array.from({ length: 4 }, (_, i) => makeFile(`${i}.txt`, `${i}`));
    const items = createBatchQueueItems(files, CFG);
    const ctrl = new AbortController();
    ctrl.abort();
    const done = await runBatchQueue(items, async () => ({ filename: "x", blob: new Blob([]) }), { signal: ctrl.signal });
    expect(done.every((d) => d.status === "cancelled")).toBe(true);
  });

  it("12 – already completed items are not re-processed in subsequent run", async () => {
    let callCount = 0;
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const first = await runBatchQueue(items, async () => {
      callCount++;
      return { filename: "x", blob: new Blob([]) };
    });
    expect(callCount).toBe(1);
    expect(first[0].status).toBe("completed");

    // Pass completed items to another runBatchQueue
    const second = await runBatchQueue(first, async () => {
      callCount++;
      return { filename: "y", blob: new Blob([]) };
    });
    expect(callCount).toBe(1);
    expect(second[0].status).toBe("completed");
  });

  it("13 – accurate progress calculation", async () => {
    const progressValues: number[] = [];
    const files = [makeFile("p.txt", "p")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f, ctx) => {
      ctx.reportProgress(10);
      progressValues.push(10);
      ctx.reportProgress(50);
      progressValues.push(50);
      ctx.reportProgress(90);
      progressValues.push(90);
      return { filename: f.name, blob: new Blob([]) };
    });
    expect(progressValues).toEqual([10, 50, 90]);
    expect(computeBatchSummary(done).overallPercent).toBe(100);
  });

  it("14 – invalid input validation (empty/oversized/wrong ext)", async () => {
    const empty = makeFile("empty.txt", new Uint8Array(0));
    const tooBig = new File([new Uint8Array(CFG.maxFileSizeBytes + 1)], "big.txt", { type: "text/plain" });
    const wrongExt = new File([new Uint8Array([1])], "photo.png", { type: "image/png" });
    const items = createBatchQueueItems([empty, tooBig, wrongExt], CFG);
    expect(items[0].status).toBe("failed");
    expect(items[0].error).toMatch(/empty/i);
    expect(items[1].status).toBe("failed");
    expect(items[1].error).toMatch(/exceeds/i);
    expect(items[2].status).toBe("failed");
    expect(items[2].error).toMatch(/unsupported/i);
  });

  it("15 – resource cleanup: completed items have correct terminal state", async () => {
    const files = [makeFile("c.txt", "c")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => ({
      filename: f.name, blob: new Blob([]),
    }));
    expect(done[0].status).toBe("completed");
    expect(done[0].progress).toBe(100);
    expect(done[0].error).toBeNull();
  });
});

/* ──────────────────────────────────────────────────────
 * ZIP SECURITY & INTEGRITY TESTS (15)
 * ────────────────────────────────────────────────────── */
describe("ZIP security and integrity", () => {
  it("16 – valid ZIP archive generation", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("a.txt", "hello"), sourceFilename: "a.txt", sizeBytes: 5, status: "completed", progress: 100, output: { filename: "out.txt", blob: new Blob(["hello"]) }, outputFilename: "out.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    expect(result.zipResult.filename).toBe("test-results.zip");
    expect(result.includedCount).toBe(1);
    expect(result.failedCount).toBe(0);
  });

  it("17 – exact binary output preservation", async () => {
    const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("img.png", payload), sourceFilename: "img.png", sizeBytes: 8, status: "completed", progress: 100, output: { filename: "img.png", blob: new Blob([payload]) }, outputFilename: "img.png", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const data = await zip.file("img.png")!.async("uint8array");
    expect(Array.from(data)).toEqual(Array.from(payload));
  });

  it("18 – Unicode text output preservation", async () => {
    const uni = "বাংলা ॐ 日本語 مرحبا 🎉";
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("uni.txt", uni), sourceFilename: "uni.txt", sizeBytes: uni.length, status: "completed", progress: 100, output: { filename: "uni.txt", blob: new Blob([uni]) }, outputFilename: "uni.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const text = await zip.file("uni.txt")!.async("string");
    expect(text).toBe(uni);
  });

  it("19 – duplicate output filename resolution", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("a.txt", "1"), sourceFilename: "a.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "same.txt", blob: new Blob(["1"]) }, outputFilename: "same.txt", error: null },
      { id: "i2", file: makeFile("b.txt", "2"), sourceFilename: "b.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "same.txt", blob: new Blob(["2"]) }, outputFilename: "same.txt", error: null },
      { id: "i3", file: makeFile("c.txt", "3"), sourceFilename: "c.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "same.txt", blob: new Blob(["3"]) }, outputFilename: "same.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    expect(zip.file("same.txt")).not.toBeNull();
    expect(zip.file("same (2).txt")).not.toBeNull();
    expect(zip.file("same (3).txt")).not.toBeNull();
  });

  it("20 – multiple outputs per source document (ZIP result)", async () => {
    const zip = new JSZip();
    zip.file("page-001.txt", "pg1");
    zip.file("page-002.txt", "pg2");
    const zipBlob = await zip.generateAsync({ type: "blob" });
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("multi.pdf", "m"), sourceFilename: "multi.pdf", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "multi-pages.zip", blob: zipBlob }, outputFilename: "multi-pages.zip", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const topZip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    expect(topZip.file("multi-pages.zip")).not.toBeNull();
  });

  it("21 – partial-success ZIP contents", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("ok.txt", "ok"), sourceFilename: "ok.txt", sizeBytes: 2, status: "completed", progress: 100, output: { filename: "ok.txt", blob: new Blob(["ok"]) }, outputFilename: "ok.txt", error: null },
      { id: "i2", file: makeFile("fail.txt", "f"), sourceFilename: "fail.txt", sizeBytes: 1, status: "failed", progress: 0, output: null, outputFilename: null, error: "fail" },
    ];
    const result = await buildBatchZipArchive(items, "test");
    expect(result.includedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    expect(zip.file("ok.txt")).not.toBeNull();
  });

  it("22 – empty archive rejection", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("fail.txt", "f"), sourceFilename: "fail.txt", sizeBytes: 1, status: "failed", progress: 0, output: null, outputFilename: null, error: "err" },
    ];
    await expect(buildBatchZipArchive(items, "empty")).rejects.toThrow(/No completed outputs/i);
  });

  it("23 – parent-directory traversal neutralization", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("x.txt", "x"), sourceFilename: "x.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "../../../etc/passwd", blob: new Blob(["hacked"]) }, outputFilename: "../../../etc/passwd", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const entries = Object.keys(zip.files).filter((e) => !e.startsWith("batch-manifest"));
    for (const entry of entries) {
      expect(entry).not.toContain("..");
      expect(entry.startsWith("/")).toBe(false);
    }
  });

  it("24 – absolute path neutralization", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("x.txt", "x"), sourceFilename: "x.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "/absolute/path/file.txt", blob: new Blob(["x"]) }, outputFilename: "/absolute/path/file.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const entries = Object.keys(zip.files).filter((e) => !e.startsWith("batch-manifest"));
    for (const entry of entries) {
      expect(entry.startsWith("/")).toBe(false);
    }
  });

  it("25 – Windows drive-prefixed path neutralization", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("x.txt", "x"), sourceFilename: "x.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "C:\\Windows\\System32\\file.txt", blob: new Blob(["x"]) }, outputFilename: "C:\\Windows\\System32\\file.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const entries = Object.keys(zip.files).filter((e) => !e.startsWith("batch-manifest"));
    for (const entry of entries) {
      expect(entry).not.toMatch(/^[A-Za-z]:/);
    }
  });

  it("26 – backslash path normalization", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("x.txt", "x"), sourceFilename: "x.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "sub\\folder\\file.txt", blob: new Blob(["x"]) }, outputFilename: "sub\\folder\\file.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const entries = Object.keys(zip.files).filter((e) => !e.startsWith("batch-manifest"));
    for (const entry of entries) {
      expect(entry).not.toContain("\\");
    }
  });

  it("27 – safe control-character handling in filenames", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("x.txt", "x"), sourceFilename: "x.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "file\x00name.txt", blob: new Blob(["x"]) }, outputFilename: "file\x00name.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const entries = Object.keys(zip.files).filter((e) => !e.startsWith("batch-manifest"));
    for (const entry of entries) {
      expect(entry).not.toContain("\x00");
    }
  });

  it("28 – Unicode filename handling in ZIP", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("文档.txt", "content"), sourceFilename: "文档.txt", sizeBytes: 7, status: "completed", progress: 100, output: { filename: "文档.txt", blob: new Blob(["content"]) }, outputFilename: "文档.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    expect(zip.file("文档.txt")).not.toBeNull();
  });

  it("29 – deterministic archive entry naming", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("a.txt", "a"), sourceFilename: "a.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "out.txt", blob: new Blob(["a"]) }, outputFilename: "out.txt", error: null },
      { id: "i2", file: makeFile("b.txt", "b"), sourceFilename: "b.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "out.txt", blob: new Blob(["b"]) }, outputFilename: "out.txt", error: null },
    ];
    const result = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    const entries = Object.keys(zip.files).filter((e) => !e.startsWith("batch-manifest"));
    expect(entries).toContain("out.txt");
    expect(entries).toContain("out (2).txt");
    expect(entries.length).toBe(2);
  });

  it("30 – exclusion of failed or cancelled outputs", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("ok.txt", "ok"), sourceFilename: "ok.txt", sizeBytes: 2, status: "completed", progress: 100, output: { filename: "ok.txt", blob: new Blob(["ok"]) }, outputFilename: "ok.txt", error: null },
      { id: "i2", file: makeFile("fail.txt", "f"), sourceFilename: "fail.txt", sizeBytes: 1, status: "failed", progress: 0, output: null, outputFilename: null, error: "err" },
      { id: "i3", file: makeFile("cancel.txt", "c"), sourceFilename: "cancel.txt", sizeBytes: 1, status: "cancelled", progress: 0, output: null, outputFilename: null, error: "cancelled" },
    ];
    const result = await buildBatchZipArchive(items, "test");
    expect(result.includedCount).toBe(1);
    expect(result.failedCount).toBe(2);
    const zip = await JSZip.loadAsync(await result.zipResult.blob.arrayBuffer());
    expect(zip.file("ok.txt")).not.toBeNull();
    expect(zip.file("fail.txt")).toBeNull();
    expect(zip.file("cancel.txt")).toBeNull();
  });
});

/* ──────────────────────────────────────────────────────
 * MEMORY & SIZE SAFEGUARD TESTS (5)
 * ────────────────────────────────────────────────────── */
describe("memory and size safeguards", () => {
  it("31 – empty files are validated and failed during queue creation", async () => {
    const empty = makeFile("empty.txt", new Uint8Array(0));
    const items = createBatchQueueItems([empty], CFG);
    expect(items[0].status).toBe("failed");
    expect(items[0].error).toMatch(/empty/i);
  });

  it("32 – per-file size limit enforcement", async () => {
    const strict: TUC = { ...CFG, maxFileSizeBytes: 10 };
    const big = makeFile("big.txt", "12345678901"); // 11 bytes
    const items = createBatchQueueItems([big], strict);
    expect(items[0].status).toBe("failed");
    expect(items[0].error).toMatch(/exceeds/i);
  });

  it("33 – valid files under size limit pass queue validation", async () => {
    const files = [makeFile("a.txt", "a"), makeFile("b.txt", "b")];
    const items = createBatchQueueItems(files, CFG);
    expect(items.every((i) => i.status === "queued")).toBe(true);
  });

  it("34 – cancelled items are excluded from ZIP", async () => {
    const files = [makeFile("a.txt", "a"), makeFile("b.txt", "b")];
    const items = createBatchQueueItems(files, CFG);
    const ctrl = new AbortController();
    ctrl.abort();
    const done = await runBatchQueue(items, async () => ({ filename: "x", blob: new Blob([]) }), { signal: ctrl.signal });
    await expect(buildBatchZipArchive(done, "cancelled")).rejects.toThrow(/No completed outputs/i);
  });

  it("35 – concurrency limit prevents unbounded parallelism", async () => {
    let peak = 0;
    let active = 0;
    const files = Array.from({ length: 6 }, (_, i) => makeFile(`${i}.txt`, `${i}`));
    const items = createBatchQueueItems(files, CFG);
    await runBatchQueue(items, async (f) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return { filename: f.name, blob: new Blob([]) };
    }, { concurrency: 2 });
    expect(peak).toBeLessThanOrEqual(2);
  });
});

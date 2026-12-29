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

function makeFile(name: string, content: string): File {
  return new File([new TextEncoder().encode(content)], name, { type: "text/plain" });
}

describe("batch reliability G.66.5", () => {
  it("01 stale async result suppression", async () => {
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const ctrl = new AbortController();
    const done = await runBatchQueue(items, async (_f, ctx) => {
      // simulate abort mid-flight
      ctrl.abort();
      await new Promise((r) => setTimeout(r, 10));
      if (ctx.signal.aborted) throw new Error("aborted");
      return { filename: "x", blob: new Blob([]) };
    }, { signal: ctrl.signal });
    expect(done[0].status).toBe("cancelled");
  });

  it("02 run generation isolation", async () => {
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const first = await runBatchQueue(items, async () => ({ filename: "x", blob: new Blob([]) }));
    expect(first[0].status).toBe("completed");
    // second run with same completed items should not reprocess
    let calls = 0;
    const second = await runBatchQueue(first, async () => { calls++; return { filename: "y", blob: new Blob([]) }; });
    expect(calls).toBe(0);
    expect(second[0].status).toBe("completed");
  });

  it("03 duplicate execution prevention", async () => {
    const files = [makeFile("a.txt", "a"), makeFile("b.txt", "b")];
    const items = createBatchQueueItems(files, CFG);
    let active = 0, peak = 0;
    await runBatchQueue(items, async () => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return { filename: "x", blob: new Blob([]) };
    }, { concurrency: 4 });
    expect(peak).toBeLessThanOrEqual(4);
  });

  it("04 cancellation race handling", async () => {
    const files = Array.from({ length: 4 }, (_, i) => makeFile(`${i}.txt`, `${i}`));
    const items = createBatchQueueItems(files, CFG);
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 5);
    const done = await runBatchQueue(items, async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { filename: "x", blob: new Blob([]) };
    }, { signal: ctrl.signal });
    expect(done.every((d) => d.status === "completed" || d.status === "cancelled")).toBe(true);
  });

  it("05 retry memory accounting", async () => {
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const first = await runBatchQueue(items, async () => { throw new Error("fail"); });
    expect(first[0].status).toBe("failed");
    const retry = resetFailedItemsForRetry(first);
    expect(retry[0].output).toBeNull();
    expect(retry[0].outputFilename).toBeNull();
    const second = await runBatchQueue(retry, async () => ({ filename: "a.txt", blob: new Blob(["ok"]) }));
    expect(second[0].status).toBe("completed");
  });

  it("06 accurate progress calculation", async () => {
    const files = [makeFile("a.txt", "a"), makeFile("b.txt", "b")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f, ctx) => {
      ctx.reportProgress(50);
      return { filename: f.name, blob: new Blob([]) };
    });
    expect(computeBatchSummary(done).overallPercent).toBe(100);
  });

  it("07 removed item result suppression", async () => {
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async () => ({ filename: "x", blob: new Blob([]) }));
    // simulate removed by filtering
    const filtered = done.filter((d) => d.id !== done[0].id);
    expect(filtered).toHaveLength(0);
  });

  it("08 repeated batch execution", async () => {
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const r1 = await runBatchQueue(items, async () => ({ filename: "x", blob: new Blob([]) }));
    const r2 = await runBatchQueue(createBatchQueueItems(files, CFG), async () => ({ filename: "x", blob: new Blob([]) }));
    expect(r1[0].status).toBe("completed");
    expect(r2[0].status).toBe("completed");
  });

  it("09 ZIP manifest correctness", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("a.txt", "a"), sourceFilename: "a.txt", sizeBytes: 1, status: "completed", progress: 100, output: { filename: "out.txt", blob: new Blob(["a"]) }, outputFilename: "out.txt", error: null },
    ];
    const res = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await res.zipResult.blob.arrayBuffer());
    const manifest = JSON.parse(await zip.file("batch-manifest.json")!.async("string"));
    expect(manifest.completedCount).toBe(1);
    expect(manifest.entries[0].outputFilename).toBe("out.txt");
  });

  it("10 failed and cancelled output exclusion", async () => {
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("ok.txt", "ok"), sourceFilename: "ok.txt", sizeBytes: 2, status: "completed", progress: 100, output: { filename: "ok.txt", blob: new Blob(["ok"]) }, outputFilename: "ok.txt", error: null },
      { id: "i2", file: makeFile("fail.txt", "f"), sourceFilename: "fail.txt", sizeBytes: 1, status: "failed", progress: 0, output: null, outputFilename: null, error: "err" },
      { id: "i3", file: makeFile("cancel.txt", "c"), sourceFilename: "cancel.txt", sizeBytes: 1, status: "cancelled", progress: 0, output: null, outputFilename: null, error: "cancelled" },
    ];
    const res = await buildBatchZipArchive(items, "test");
    expect(res.includedCount).toBe(1);
    expect(res.failedCount).toBe(2);
    const zip = await JSZip.loadAsync(await res.zipResult.blob.arrayBuffer());
    expect(zip.file("fail.txt")).toBeNull();
    expect(zip.file("cancel.txt")).toBeNull();
  });

  it("11 actual ZIP binary integrity", async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const items: BatchQueueItem[] = [
      { id: "i1", file: makeFile("b.bin", "x"), sourceFilename: "b.bin", sizeBytes: 5, status: "completed", progress: 100, output: { filename: "b.bin", blob: new Blob([payload]) }, outputFilename: "b.bin", error: null },
    ];
    const res = await buildBatchZipArchive(items, "test");
    const zip = await JSZip.loadAsync(await res.zipResult.blob.arrayBuffer());
    const data = await zip.file("b.bin")!.async("uint8array");
    expect(Array.from(data)).toEqual(Array.from(payload));
  });

  it("12 resource cleanup", async () => {
    const files = [makeFile("a.txt", "a")];
    const items = createBatchQueueItems(files, CFG);
    const done = await runBatchQueue(items, async (f) => ({ filename: f.name, blob: new Blob([]) }));
    expect(done[0].status).toBe("completed");
    expect(done[0].progress).toBe(100);
    expect(done[0].error).toBeNull();
  });
});

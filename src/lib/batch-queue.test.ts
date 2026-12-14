import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  buildBatchZipArchive,
  computeBatchSummary,
  createBatchQueueItems,
  ensureUniqueFilename,
  resetFailedItemsForRetry,
  runBatchQueue,
} from "@/lib/batch-queue";
import type { ToolUploadConfig } from "@/types/file-tool";

const PDF_UPLOAD_CONFIG: ToolUploadConfig = {
  acceptExtensions: [".pdf"],
  acceptMimeTypes: ["application/pdf"],
  multiple: true,
  maxFiles: 10,
  maxFileSizeBytes: 5 * 1024 * 1024,
  uploadInstruction: "Upload PDF files",
  inputGuidance: "PDF files up to 5 MB",
};

function makeFile(name: string, content: string | Uint8Array): File {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], name, { type: "application/pdf" });
}

describe("batch-queue engine", () => {
  it("generates collision-safe unique filenames while preserving extensions", () => {
    const used = new Set<string>();
    expect(ensureUniqueFilename("report.pdf", used)).toBe("report.pdf");
    expect(ensureUniqueFilename("report.pdf", used)).toBe("report (2).pdf");
    expect(ensureUniqueFilename("REPORT.PDF", used)).toBe("REPORT (3).PDF");
    expect(ensureUniqueFilename("notes", used)).toBe("notes");
    expect(ensureUniqueFilename("notes", used)).toBe("notes (2)");
  });

  it("validates empty, oversized, and unsupported files during queue creation", () => {
    const emptyFile = makeFile("empty.pdf", new Uint8Array(0));
    const wrongExt = new File([new Uint8Array([1, 2, 3])], "photo.png", {
      type: "image/png",
    });
    const tooBig = new File(
      [new Uint8Array(6 * 1024 * 1024)],
      "oversized.pdf",
      { type: "application/pdf" }
    );
    const valid = makeFile("valid.pdf", "%PDF-1.4\n%%EOF");

    const items = createBatchQueueItems(
      [emptyFile, wrongExt, tooBig, valid],
      PDF_UPLOAD_CONFIG
    );

    expect(items).toHaveLength(4);
    expect(items[0].status).toBe("failed");
    expect(items[0].error).toMatch(/empty/i);
    expect(items[1].status).toBe("failed");
    expect(items[1].error).toMatch(/unsupported/i);
    expect(items[2].status).toBe("failed");
    expect(items[2].error).toMatch(/exceeds/i);
    expect(items[3].status).toBe("queued");
    expect(items[3].error).toBeNull();
  });

  it("enforces bounded concurrency (default 2) and computes accurate summary progress", async () => {
    const files = [
      makeFile("a.pdf", "%PDF-a"),
      makeFile("b.pdf", "%PDF-b"),
      makeFile("c.pdf", "%PDF-c"),
      makeFile("d.pdf", "%PDF-d"),
    ];
    const items = createBatchQueueItems(files, PDF_UPLOAD_CONFIG);

    let activeCount = 0;
    let peakActive = 0;

    const finished = await runBatchQueue(items, async (file, ctx) => {
      activeCount += 1;
      peakActive = Math.max(peakActive, activeCount);
      ctx.reportProgress(50);
      await new Promise((r) => setTimeout(r, 15));
      activeCount -= 1;
      return {
        filename: `out-${file.name}`,
        blob: new Blob([`processed:${file.name}`], { type: "application/pdf" }),
      };
    });

    expect(peakActive).toBeLessThanOrEqual(2);
    expect(finished.every((it) => it.status === "completed")).toBe(true);
    const summary = computeBatchSummary(finished);
    expect(summary.total).toBe(4);
    expect(summary.completed).toBe(4);
    expect(summary.failed).toBe(0);
    expect(summary.overallPercent).toBe(100);
  });

  it("isolates partial failures, allows retry, and deduplicates output filenames in ZIP + manifest", async () => {
    const files = [
      makeFile("doc.pdf", "%PDF-1"),
      makeFile("doc.pdf", "%PDF-2"),
      makeFile("bad.pdf", "%PDF-bad"),
    ];
    const items = createBatchQueueItems(files, PDF_UPLOAD_CONFIG);
    let failBad = true;

    const firstPass = await runBatchQueue(items, async (file) => {
      if (file.name === "bad.pdf" && failBad) {
        throw new Error("Simulated corrupt stream");
      }
      return {
        filename: `rotated-${file.name}`,
        blob: new Blob([await file.arrayBuffer()], { type: "application/pdf" }),
      };
    });

    expect(firstPass[0].status).toBe("completed");
    expect(firstPass[1].status).toBe("completed");
    expect(firstPass[0].outputFilename).toBe("rotated-doc.pdf");
    expect(firstPass[1].outputFilename).toBe("rotated-doc (2).pdf");
    expect(firstPass[2].status).toBe("failed");
    expect(firstPass[2].error).toContain("Simulated corrupt stream");

    // Package partial success ZIP
    const zipPass1 = await buildBatchZipArchive(firstPass, "kagojkit-test");
    expect(zipPass1.includedCount).toBe(2);
    expect(zipPass1.failedCount).toBe(1);
    expect(zipPass1.zipResult.filename).toBe("kagojkit-test-results.zip");

    const loadedZip = await JSZip.loadAsync(
      await zipPass1.zipResult.blob.arrayBuffer()
    );
    expect(loadedZip.file("rotated-doc.pdf")).not.toBeNull();
    expect(loadedZip.file("rotated-doc (2).pdf")).not.toBeNull();
    const manifestJson = await loadedZip
      .file("batch-manifest.json")
      ?.async("string");
    expect(manifestJson).toBeTruthy();
    const parsedManifest = JSON.parse(manifestJson!);
    expect(parsedManifest.completedCount).toBe(2);
    expect(parsedManifest.failedOrSkippedCount).toBe(1);
    expect(loadedZip.file("batch-manifest.txt")).not.toBeNull();

    // Retry failed item
    failBad = false;
    const retryQueue = resetFailedItemsForRetry(firstPass);
    expect(retryQueue[2].status).toBe("queued");

    const secondPass = await runBatchQueue(retryQueue, async (file) => ({
      filename: `rotated-${file.name}`,
      blob: new Blob([await file.arrayBuffer()], { type: "application/pdf" }),
    }));
    expect(secondPass.every((it) => it.status === "completed")).toBe(true);
  });

  it("supports AbortSignal cancellation and rejects ZIP export when zero files succeeded", async () => {
    const files = [
      makeFile("one.pdf", "%PDF-1"),
      makeFile("two.pdf", "%PDF-2"),
    ];
    const items = createBatchQueueItems(files, PDF_UPLOAD_CONFIG);
    const controller = new AbortController();
    controller.abort();

    const cancelled = await runBatchQueue(
      items,
      async (file) => ({
        filename: file.name,
        blob: new Blob(["ok"]),
      }),
      { signal: controller.signal }
    );

    expect(cancelled.every((it) => it.status === "cancelled")).toBe(true);
    await expect(buildBatchZipArchive(cancelled, "empty")).rejects.toThrow(
      /No completed outputs/i
    );
  });
});


import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import {
  buildBatchZipArchive,
  createBatchQueueItems,
  ensureUniqueFilename,
  resetFailedItemsForRetry,
  runBatchQueue,
} from "@/lib/batch-queue";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import { validateIncomingFiles } from "@/lib/upload-validation";
import { getToolUploadConfig } from "@/config/tool-configs";
import { mergePdfBytes } from "@/lib/processors/pdf/merge-pdf";
import { splitPdfBytes } from "@/lib/processors/pdf/split-pdf";
import { protectPdfBytes } from "@/lib/processors/pdf/protect-pdf";

describe("Phase G.17: Real-World File & Batch Queue Reliability", () => {
  it("clamps very long filenames and safely handles Unicode filenames", () => {
    const longName = `${"a".repeat(300)}.pdf`;
    const out = buildOutputFilename(longName, "compressed", "pdf");
    expect(out.length).toBeLessThanOrEqual(140);
    expect(out.endsWith("-compressed.pdf")).toBe(true);

    const unicodeName = "নথি-২০২৬-📄.pdf";
    const unicodeOut = buildOutputFilename(unicodeName, "merged", "pdf");
    expect(unicodeOut).toBe("document-merged.pdf");

    const mixedUnicode = "নথি-2026-📄.pdf";
    expect(buildOutputFilename(mixedUnicode, "merged", "pdf")).toBe(
      "2026-merged.pdf"
    );

    const pureUnicode = "নথি.pdf";
    expect(sanitizeBaseName(pureUnicode)).toBe("document");

    const used = new Set<string>();
    const unique1 = ensureUniqueFilename(`${"x".repeat(260)}.pdf`, used);
    const unique2 = ensureUniqueFilename(`${"x".repeat(260)}.pdf`, used);
    expect(unique1.length).toBeLessThanOrEqual(200);
    expect(unique2.length).toBeLessThanOrEqual(200);
    expect(unique1).not.toBe(unique2);
    expect(unique2.endsWith(" (2).pdf")).toBe(true);
  });

  it("rejects empty files and duplicate files cleanly in upload validation and readFileAsBytes", async () => {
    const mergeConfig = getToolUploadConfig("merge-pdf");
    const emptyFile = new File([], "empty.pdf", { type: "application/pdf" });
    await expect(readFileAsBytes(emptyFile)).rejects.toThrow(/empty/i);

    const valid1 = new File([new Uint8Array([37, 80, 68, 70])], "doc.pdf", {
      type: "application/pdf",
      lastModified: 1000,
    });
    const dup = new File([new Uint8Array([37, 80, 68, 70])], "doc.pdf", {
      type: "application/pdf",
      lastModified: 1000,
    });

    const resEmpty = validateIncomingFiles([emptyFile], [], mergeConfig);
    expect(resEmpty.acceptedCount).toBe(0);
    expect(resEmpty.rejectedCount).toBe(1);

    const resDup = validateIncomingFiles([valid1, dup], [], mergeConfig);
    expect(resDup.acceptedCount).toBe(1);
    expect(resDup.duplicateCount).toBe(1);
  });

  it("rejects corrupted PDFs cleanly across merge, split, and protect processors", async () => {
    const corrupt = new TextEncoder().encode("not-a-pdf-content");
    await expect(
      mergePdfBytes([
        { name: "bad1.pdf", bytes: corrupt },
        { name: "bad2.pdf", bytes: corrupt },
      ])
    ).rejects.toThrow();

    await expect(
      splitPdfBytes(corrupt, "bad.pdf", { mode: "all-pages" })
    ).rejects.toThrow();

    await expect(
      protectPdfBytes(corrupt, "bad.pdf", {
        password: "secret",
        confirmPassword: "secret",
      })
    ).rejects.toThrow();
  });

  it("handles batch queue cancellation, individual failure recovery, and 25-file ZIP integrity", async () => {
    const files = Array.from({ length: 25 }, (_, i) => {
      const name = i % 5 === 0 ? "duplicate.pdf" : `file-${i}.pdf`;
      return new File([new Uint8Array([1, 2, 3, i])], name, {
        type: "application/pdf",
      });
    });

    const items = createBatchQueueItems(files);
    expect(items).toHaveLength(25);

    // 1. Simulate failure on item index 3, verify recovery on retry
    let failOnce = true;
    const firstRun = await runBatchQueue(
      items.slice(0, 6),
      async (file) => {
        if (file.name === "file-3.pdf" && failOnce) {
          failOnce = false;
          throw new Error("Simulated transient decode error");
        }
        return {
          filename: file.name.replace(".pdf", "-out.pdf"),
          blob: createBlob(new Uint8Array([37, 80, 68, 70]), "application/pdf"),
        };
      },
      { concurrency: 2 }
    );

    expect(firstRun.filter((it) => it.status === "failed")).toHaveLength(1);
    const retried = resetFailedItemsForRetry(firstRun);
    const secondRun = await runBatchQueue(
      retried,
      async (file) => ({
        filename: file.name.replace(".pdf", "-out.pdf"),
        blob: createBlob(new Uint8Array([37, 80, 68, 70]), "application/pdf"),
      }),
      { concurrency: 2 }
    );
    expect(secondRun.every((it) => it.status === "completed")).toBe(true);

    const zipArchive = await buildBatchZipArchive(secondRun, "g17-test");
    expect(zipArchive.includedCount).toBe(6);
    const zip = await JSZip.loadAsync(await zipArchive.zipResult.blob.arrayBuffer());
    expect(zip.file("batch-manifest.json")).toBeTruthy();
    expect(zip.file("batch-manifest.txt")).toBeTruthy();
    expect(zip.file("duplicate-out.pdf")).toBeTruthy();
    expect(zip.file("duplicate-out (2).pdf")).toBeTruthy();

    // 2. Verify AbortSignal cancellation marks remaining queued items cancelled
    const abortController = new AbortController();
    const cancelRun = await runBatchQueue(
      items,
      async (file) => {
        abortController.abort();
        return {
          filename: file.name,
          blob: createBlob(new Uint8Array([1]), "application/pdf"),
        };
      },
      { concurrency: 1, signal: abortController.signal }
    );
    expect(cancelRun.some((it) => it.status === "cancelled")).toBe(true);
  });
});


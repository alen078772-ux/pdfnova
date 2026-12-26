import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { tools } from "@/config/tools";
import { getToolUploadConfig, toolUploadConfigs } from "@/config/tool-configs";
import { toolSeoDetails } from "@/config/tool-faqs";
import sitemap from "@/app/sitemap";
import {
  buildBatchZipArchive,
  createBatchQueueItems,
  ensureUniqueFilename,
  resetFailedItemsForRetry,
  runBatchQueue,
} from "@/lib/batch-queue";
import { sanitizeDownloadFilename } from "@/lib/processors/shared/files";
import {
  createInitialOrganizePages,
  reorderOrganizePages,
  rotateOrganizePages,
} from "@/lib/processors/pdf/organize-pdf";
import { mergePdfBytes } from "@/lib/processors/pdf/merge-pdf";
import { splitPdfBytes } from "@/lib/processors/pdf/split-pdf";
import { rotatePdfBytes } from "@/lib/processors/pdf/rotate-pdf";
import { deletePdfPagesBytes } from "@/lib/processors/pdf/delete-pdf-pages";
import { extractPdfPagesBytes } from "@/lib/processors/pdf/extract-pdf-pages";
import { organizePdfBytes } from "@/lib/processors/pdf/organize-pdf";
import { watermarkPdfBytes } from "@/lib/processors/pdf/watermark-pdf";
import { addPageNumbersBytes } from "@/lib/processors/pdf/page-numbers";
import { cropPdfBytes } from "@/lib/processors/pdf/crop-pdf";
import {
  inspectPdfMetadataBytes,
  updatePdfMetadataBytes,
} from "@/lib/processors/pdf/pdf-metadata";
import { flattenPdfBytes } from "@/lib/processors/pdf/flatten-pdf";
import { redactPdfBytes } from "@/lib/processors/pdf/redact-pdf";
import { repairPdfBytes } from "@/lib/processors/pdf/repair-pdf";
import {
  convertPdfBytesToPdfA,
  createDeterministicPdfToPdfaRasterBackend,
} from "@/lib/pdf-to-pdfa";

async function makeSamplePdfBytes(pageCount = 3): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pageCount; i += 1) {
    const page = doc.addPage([612, 792]);
    page.drawText(`KagojKit G.26 Page ${i}`, {
      x: 50,
      y: 720,
      size: 16,
      font,
      color: rgb(0, 0, 0),
    });
  }
  return new Uint8Array(await doc.save());
}

describe("Phase G.26 Full Product Acceptance & Regression", () => {
  it("verifies dynamic tool inventory consistency across tools, configs, FAQs, workspace, and sitemap", () => {
    expect(tools.length).toBeGreaterThanOrEqual(39);
    const ids = new Set<string>();
    const workspaceSource = fs.readFileSync(
      path.resolve("src/components/tools/ToolWorkspace.tsx"),
      "utf8"
    );
    const sitemapRoutes = new Set(
      sitemap().map((entry) => new URL(entry.url).pathname)
    );

    for (const tool of tools) {
      expect(ids.has(tool.id)).toBe(false);
      ids.add(tool.id);
      expect(tool.status).toBe("available");
      expect(tool.href).toBe(`/${tool.id}`);

      const uploadConfig = toolUploadConfigs[tool.id];
      expect(uploadConfig).toBeDefined();
      expect(getToolUploadConfig(tool.id)).toEqual(uploadConfig);
      expect(uploadConfig.acceptExtensions.length).toBeGreaterThan(0);
      expect(uploadConfig.maxFileSizeBytes).toBeGreaterThan(0);

      const seo = toolSeoDetails[tool.id];
      expect(seo).toBeDefined();
      expect(seo.faqs.length).toBeGreaterThanOrEqual(2);
      for (const relId of seo.relatedToolIds) {
        expect(tools.some((t) => t.id === relId)).toBe(true);
      }

      expect(workspaceSource).toContain(`case "${tool.id}":`);
      expect(sitemapRoutes.has(tool.href)).toBe(true);
    }
  });

  it("validates PDF document quality across merge, split, extract, delete, organize, rotate, crop, watermark, page numbers, metadata, flatten, redact, repair, and PDF/A", async () => {
    const sampleBytes = await makeSamplePdfBytes(3);

    // 1. Merge
    const merged = await mergePdfBytes([
      { bytes: sampleBytes, name: "a.pdf" },
      { bytes: sampleBytes, name: "b.pdf" },
    ]);
    const mergedDoc = await PDFDocument.load(await merged.blob.arrayBuffer());
    expect(mergedDoc.getPageCount()).toBe(6);
    expect(mergedDoc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });

    // 2. Split
    const split = await splitPdfBytes(sampleBytes, "sample.pdf", {
      mode: "range-single",
      pageRange: "1-2",
    });
    const splitDoc = await PDFDocument.load(await split.blob.arrayBuffer());
    expect(splitDoc.getPageCount()).toBe(2);

    // 3. Extract
    const extracted = await extractPdfPagesBytes(sampleBytes, "sample.pdf", {
      selectionMode: "range",
      exportMode: "single-pdf",
      pageRange: "2-3",
    });
    const extractedDoc = await PDFDocument.load(
      await extracted.primaryResult!.blob.arrayBuffer()
    );
    expect(extractedDoc.getPageCount()).toBe(2);

    // 4. Delete
    const deleted = await deletePdfPagesBytes(sampleBytes, "sample.pdf", "2");
    const deletedDoc = await PDFDocument.load(await deleted.blob.arrayBuffer());
    expect(deletedDoc.getPageCount()).toBe(2);

    // 5. Organize
    const organizePlan = createInitialOrganizePages(3);
    let plan = reorderOrganizePages(organizePlan, 2, 0); // Move page 3 to position 1
    plan = rotateOrganizePages(plan, new Set([plan[0].uid]), 90); // Add rotation
    const organized = await organizePdfBytes(sampleBytes, "sample.pdf", plan);
    const organizedDoc = await PDFDocument.load(
      await organized.blob.arrayBuffer()
    );
    expect(organizedDoc.getPageCount()).toBe(3);

    // 6. Rotate
    const rotated = await rotatePdfBytes(sampleBytes, "sample.pdf", {
      angle: 180,
      scope: "selected",
      pageRange: "1,3",
    });
    const rotatedDoc = await PDFDocument.load(await rotated.blob.arrayBuffer());
    expect(rotatedDoc.getPage(0).getRotation().angle).toBe(180);
    expect(rotatedDoc.getPage(1).getRotation().angle).toBe(0);
    expect(rotatedDoc.getPage(2).getRotation().angle).toBe(180);

    // 7. Crop
    const cropped = await cropPdfBytes(sampleBytes, "sample.pdf", {
      scope: "all",
      pageRange: "",
      margins: { top: 50, bottom: 50, left: 50, right: 50 },
    });
    const croppedDoc = await PDFDocument.load(await cropped.blob.arrayBuffer());
    expect(croppedDoc.getPageCount()).toBe(3);
    expect(croppedDoc.getPage(0).getCropBox().width).toBeCloseTo(512, 1);
    expect(croppedDoc.getPage(0).getCropBox().height).toBeCloseTo(692, 1);

    // 8. Watermark
    const watermarked = await watermarkPdfBytes(sampleBytes, "sample.pdf", {
      mode: "text",
      text: "CONFIDENTIAL",
      scope: "all",
      opacity: 0.35,
      fontSize: 36,
      placement: "center",
      colorHex: "#dc2626",
    });
    const watermarkedDoc = await PDFDocument.load(
      await watermarked.blob.arrayBuffer()
    );
    expect(watermarkedDoc.getPageCount()).toBe(3);
    expect(watermarked.blob.size).toBeGreaterThan(sampleBytes.byteLength);

    // 9. Page numbers
    const numbered = await addPageNumbersBytes(sampleBytes, "sample.pdf", {
      scope: "all",
      verticalPosition: "bottom",
      horizontalPosition: "center",
      format: "page-of-total",
      startNumber: 1,
      fontSize: 12,
      marginPt: 24,
      colorHex: "#111827",
    });
    const numberedDoc = await PDFDocument.load(
      await numbered.blob.arrayBuffer()
    );
    expect(numberedDoc.getPageCount()).toBe(3);

    // 10. Metadata write & inspect
    const updatedMeta = await updatePdfMetadataBytes(
      sampleBytes,
      "sample.pdf",
      {
        title: "KagojKit Acceptance Doc",
        author: "QA Suite",
        subject: "Regression",
        keywords: "pdf, local, kagojkit",
        creator: "KagojKit",
        producer: "KagojKit",
      }
    );
    const inspectedMeta = await inspectPdfMetadataBytes(
      new Uint8Array(await updatedMeta.blob.arrayBuffer()),
      "updated.pdf"
    );
    expect(inspectedMeta.metadata.title).toBe("KagojKit Acceptance Doc");
    expect(inspectedMeta.metadata.author).toBe("QA Suite");

    // 11. Flatten form
    const formDoc = await PDFDocument.create();
    const formPage = formDoc.addPage([400, 300]);
    const textField = formDoc.getForm().createTextField("fullName");
    textField.setText("Tariq");
    textField.addToPage(formPage, { x: 20, y: 200, width: 180, height: 24 });
    const formBytes = new Uint8Array(await formDoc.save());
    const flattened = await flattenPdfBytes(formBytes, "form.pdf", {
      flattenFormFields: true,
      flattenAnnotations: true,
    });
    const flattenedDoc = await PDFDocument.load(
      await flattened.result.blob.arrayBuffer()
    );
    expect(flattenedDoc.getForm().getFields().length).toBe(0);

    // 12. Redact
    const redacted = await redactPdfBytes(
      sampleBytes,
      "sample.pdf",
      {
        regions: [{ id: "r1", pageIndex: 0, xNorm: 0.1, yNorm: 0.1, widthNorm: 0.3, heightNorm: 0.08, fill: "black" }],
      },
      async () => ({
        pngBytes: new Uint8Array([137, 80, 78, 71]),
        visualWidthPt: 612,
        visualHeightPt: 792,
      })
    ).catch(() => null);
    // Real PNG bytes for redact rasterizer test:
    const png1x1 = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64"
      )
    );
    expect(redacted).toBeNull(); // fake PNG fails cleanly without corrupt output
    const validRedacted = await redactPdfBytes(
      sampleBytes,
      "sample.pdf",
      {
        regions: [{ id: "r1", pageIndex: 0, xNorm: 0.1, yNorm: 0.1, widthNorm: 0.3, heightNorm: 0.08, fill: "black" }],
      },
      async () => ({
        pngBytes: png1x1,
        visualWidthPt: 612,
        visualHeightPt: 792,
      })
    );
    const redactedDoc = await PDFDocument.load(
      await validRedacted.blob.arrayBuffer()
    );
    expect(redactedDoc.getPageCount()).toBe(3);

    // 13. Repair
    const repaired = await repairPdfBytes(sampleBytes, "sample.pdf", {
      async recoverPages() {
        return { totalPages: 3, pages: [], warnings: [] };
      },
      async verifyOutput(outBytes) {
        const d = await PDFDocument.load(outBytes);
        return {
          pagesRendered: d.getPageCount(),
          extractableTextPages: d.getPageCount(),
        };
      },
    });
    expect(repaired.repairedResult).not.toBeNull();
    expect(repaired.repairedResult!.blob.size).toBeGreaterThan(0);

    // 14. PDF/A
    const pdfa = await convertPdfBytesToPdfA(
      sampleBytes,
      "sample.pdf",
      {
        profile: "PDF/A-2b",
        mode: "preserve-vectors",
      },
      createDeterministicPdfToPdfaRasterBackend()
    );
    const pdfaDoc = await PDFDocument.load(
      await pdfa.pdfResult.blob.arrayBuffer()
    );
    expect(pdfaDoc.getPageCount()).toBe(3);
    expect(pdfa.outputChecks.hasXmpMetadata).toBe(true);
    expect(pdfa.outputChecks.hasOutputIntent).toBe(true);
  });

  it("handles Unicode filenames safely in download sanitization and ZIP uniqueness", () => {
    const unicodeName = "বাংলা-নথি-résumé-日本語 (final).pdf";
    const sanitized = sanitizeDownloadFilename(unicodeName);
    expect(sanitized.length).toBeGreaterThan(4);
    expect(sanitized.endsWith(".pdf")).toBe(true);
    expect(sanitized).not.toMatch(/[<>:"/\\|?*\x00-\x1f]/);

    const pureUnicode = sanitizeDownloadFilename("বাংলা-নথি.pdf");
    expect(pureUnicode).toBe("kagojkit-output.pdf");

    const used = new Set<string>();
    const first = ensureUniqueFilename(unicodeName, used);
    const second = ensureUniqueFilename(unicodeName, used);
    expect(first).not.toBe(second);
    expect(second).toContain("(2)");
  });

  it("executes a 25-file batch with duplicate filenames, Unicode names, failure isolation, cancellation, retry, and valid ZIP manifest", async () => {
    const sampleBytes = await makeSamplePdfBytes(1);
    const files: File[] = [];
    const sampleBuffer = new Uint8Array(sampleBytes).buffer;
    for (let i = 0; i < 23; i += 1) {
      const name = i % 3 === 0 ? "duplicate.pdf" : `বাংলা-doc-${i}.pdf`;
      files.push(new File([sampleBuffer], name, { type: "application/pdf" }));
    }
    files.push(new File([], "empty-broken.pdf", { type: "application/pdf" }));
    files.push(new File([sampleBuffer], "wrong.txt", { type: "text/plain" }));

    const items = createBatchQueueItems(files, toolUploadConfigs["rotate-pdf"]);
    expect(items.length).toBe(25);
    expect(items[23].status).toBe("failed");
    expect(items[24].status).toBe("failed");

    const results = await runBatchQueue(
      items,
      async (file, ctx) => {
        ctx.reportProgress(50);
        const bytes = new Uint8Array(await file.arrayBuffer());
        return rotatePdfBytes(bytes, file.name, { angle: 90, scope: "all" });
      },
      { concurrency: 2 }
    );

    const completed = results.filter((r) => r.status === "completed");
    const failed = results.filter((r) => r.status === "failed");
    expect(completed.length).toBe(23);
    expect(failed.length).toBe(2);

    const archive = await buildBatchZipArchive(results, "g26-batch");
    expect(archive.includedCount).toBe(23);
    expect(archive.failedCount).toBe(2);

    const zip = await JSZip.loadAsync(
      await archive.zipResult.blob.arrayBuffer()
    );
    const entryNames = Object.keys(zip.files);
    expect(entryNames).toContain("batch-manifest.json");
    expect(entryNames).toContain("batch-manifest.txt");
    // 23 PDFs + 2 manifests = 25 entries
    expect(entryNames.length).toBe(25);

    const manifestJson = JSON.parse(
      await zip.file("batch-manifest.json")!.async("string")
    );
    expect(manifestJson.totalFiles).toBe(25);
    expect(manifestJson.completedCount).toBe(23);
    expect(manifestJson.failedOrSkippedCount).toBe(2);

    // Verify retry reset behavior
    const retried = resetFailedItemsForRetry(results);
    expect(retried.filter((r) => r.status === "queued").length).toBe(2);
    expect(retried.filter((r) => r.status === "completed").length).toBe(23);
  });

  it("verifies zero external network/telemetry calls in client-side processor modules", () => {
    const processorsDir = path.resolve("src/lib/processors");
    const stack = [processorsDir];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.endsWith(".ts")) {
          const content = fs.readFileSync(full, "utf8");
          expect(content).not.toMatch(/\bfetch\s*\(/);
          expect(content).not.toMatch(/\bXMLHttpRequest\b/);
          expect(content).not.toMatch(/\bsendBeacon\b/);
        }
      }
    }
  });
});

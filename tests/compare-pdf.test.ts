import { degrees, PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  alignDocumentPages,
  buildComparisonReport,
  comparePixelBuffers,
  computeLineDiff,
  computeTextSimilarity,
  inspectPdfForCompare,
  normalizeExtractedText,
} from "@/lib/processors/pdf/compare-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function makePdf(
  pages: Array<{ width: number; height: number; rotation?: 0 | 90 | 180 | 270 }>,
  title = ""
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (title) doc.setTitle(title);
  for (const p of pages) {
    const page = doc.addPage([p.width, p.height]);
    if (p.rotation) page.setRotation(degrees(p.rotation));
  }
  return doc.save();
}

describe("Compare PDF engine", () => {
  it("rejects empty and malformed PDFs gracefully", async () => {
    await expect(
      inspectPdfForCompare(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      inspectPdfForCompare(new Uint8Array([1, 2, 3, 4]), "corrupt.pdf")
    ).rejects.toThrow(ProcessingError);
  });

  it("extracts page dimensions, rotations, and metadata accurately", async () => {
    const bytes = await makePdf(
      [
        { width: 595, height: 842, rotation: 0 },
        { width: 612, height: 792, rotation: 90 },
      ],
      "Contract v1"
    );
    const summary = await inspectPdfForCompare(bytes, "v1.pdf");
    expect(summary.pageCount).toBe(2);
    expect(summary.title).toBe("Contract v1");
    expect(summary.pages[0]).toEqual({
      pageIndex: 0,
      width: 595,
      height: 842,
      rotation: 0,
    });
    expect(summary.pages[1]).toEqual({
      pageIndex: 1,
      width: 612,
      height: 792,
      rotation: 90,
    });
  });

  it("normalizes extracted text and computes line diffs and similarity", () => {
    expect(normalizeExtractedText("  Hello   world \r\n\r\n  Line  2\u200B ")).toBe(
      "Hello world\n\nLine 2"
    );

    const diff = computeLineDiff(
      "Clause 1\nOld line\nClause 3",
      "Clause 1\nNew line\nClause 3\nAdded line"
    );
    expect(diff.some((d) => d.kind === "removed" && d.text === "Old line")).toBe(
      true
    );
    expect(diff.some((d) => d.kind === "added" && d.text === "New line")).toBe(
      true
    );
    expect(diff.some((d) => d.kind === "added" && d.text === "Added line")).toBe(
      true
    );

    expect(computeTextSimilarity("Alpha Beta", "Alpha Beta")).toBe(1);
    expect(computeTextSimilarity("Alpha Beta", "Gamma Delta")).toBe(0);
  });

  it("identifies identical, modified, added, removed, and reordered pages", async () => {
    const bytesA = await makePdf([
      { width: 595, height: 842 },
      { width: 595, height: 842 },
      { width: 595, height: 842 },
    ]);
    const bytesB = await makePdf([
      { width: 595, height: 842 },
      { width: 595, height: 842 },
      { width: 595, height: 842 },
      { width: 595, height: 842 },
    ]);
    const sumA = await inspectPdfForCompare(bytesA, "A.pdf");
    const sumB = await inspectPdfForCompare(bytesB, "B.pdf");

    // Identical
    const identical = alignDocumentPages(
      sumA,
      ["Page One", "Page Two", "Page Three"],
      sumA,
      ["Page One", "Page Two", "Page Three"]
    );
    expect(identical.counts.unchanged).toBe(3);
    expect(identical.counts.modified).toBe(0);

    // Added, removed, modified, reordered (Page Three moves from index 2 to index 1)
    const aligned = alignDocumentPages(
      sumA,
      ["Page One\nOriginal", "Deleted Page Only", "Moved Page Three"],
      sumB,
      ["Page One\nEdited", "Moved Page Three", "Inserted Brand New", "Extra End"]
    );
    expect(aligned.counts.modified).toBeGreaterThanOrEqual(1);
    expect(aligned.counts.added).toBeGreaterThanOrEqual(1);
    expect(aligned.counts.removed).toBeGreaterThanOrEqual(1);
    expect(aligned.counts.reordered).toBeGreaterThanOrEqual(1);
  });

  it("detects dimension and rotation changes as modified pages", async () => {
    const sumA = await inspectPdfForCompare(
      await makePdf([{ width: 595, height: 842, rotation: 0 }]),
      "A.pdf"
    );
    const sumB = await inspectPdfForCompare(
      await makePdf([{ width: 612, height: 792, rotation: 90 }]),
      "B.pdf"
    );

    const res = alignDocumentPages(sumA, ["Same text"], sumB, ["Same text"]);
    expect(res.counts.modified).toBe(1);
    expect(res.pairs[0].dimensionChanged).toBe(true);
    expect(res.pairs[0].rotationChanged).toBe(true);
  });

  it("computes visual pixel differences and respects sensitivity thresholds", () => {
    const w = 10;
    const h = 10;
    const len = w * h * 4;
    const bufA = new Uint8ClampedArray(len).fill(255);
    const bufB = new Uint8ClampedArray(len).fill(255);

    // Identical buffers -> 0 diff pixels
    const zero = comparePixelBuffers(bufA, bufB, w, h, "medium");
    expect(zero.diffPixels).toBe(0);
    expect(zero.diffPercent).toBe(0);

    // Subtle 15-value anti-aliasing jitter on 1 pixel: caught by "high", ignored by "medium"
    bufB[0] = 240;
    expect(comparePixelBuffers(bufA, bufB, w, h, "medium").diffPixels).toBe(0);
    expect(comparePixelBuffers(bufA, bufB, w, h, "high").diffPixels).toBe(1);

    // Clear 100-value change on pixel 2: caught by all sensitivities
    bufB[4] = 150;
    expect(comparePixelBuffers(bufA, bufB, w, h, "low").diffPixels).toBe(1);
  });

  it("generates a downloadable Markdown comparison report", async () => {
    const sum = await inspectPdfForCompare(
      await makePdf([{ width: 595, height: 842 }]),
      "Contract.pdf"
    );
    const cmp = alignDocumentPages(sum, ["Line A"], sum, ["Line B"]);
    const report = buildComparisonReport(cmp);
    expect(report.filename).toBe("Contract-comparison-report.md");
    const text = await report.blob.text();
    expect(text).toContain("KagojKit PDF Comparison Report");
    expect(text).toContain("- Line A");
    expect(text).toContain("+ Line B");
  });
});


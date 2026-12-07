import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { deletePdfPagesBytes } from "@/lib/processors/pdf/delete-pdf-pages";
import { mergePdfBytes } from "@/lib/processors/pdf/merge-pdf";
import { rotatePdfBytes } from "@/lib/processors/pdf/rotate-pdf";
import { splitPdfBytes } from "@/lib/processors/pdf/split-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { buildOutputFilename } from "@/lib/processors/shared/files";
import { parsePageRanges } from "@/lib/processors/shared/pdf";
import { computePixelCropRect } from "@/lib/processors/smart/exam-photo-maker";
import { computeIdCardPlacement } from "@/lib/processors/smart/id-card-combiner";
import { computePassportSheetGrid } from "@/lib/processors/smart/passport-photo-sheet";

async function createSamplePdfBytes(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([200 + i * 10, 300]);
  }
  return doc.save();
}

describe("buildOutputFilename", () => {
  it("sanitizes unsafe characters and strips leading dot from extension", () => {
    expect(buildOutputFilename("my report (final).pdf", "merged", ".pdf")).toBe(
      "my-report-final-merged.pdf"
    );
  });

  it("falls back to 'document' when base name sanitizes to empty", () => {
    expect(buildOutputFilename("   !!!.jpg", "resized", "jpg")).toBe(
      "document-resized.jpg"
    );
  });
});

describe("parsePageRanges", () => {
  it("parses single pages and inclusive ranges into 0-based indices", () => {
    expect(parsePageRanges("1-3, 5", 6)).toEqual([0, 1, 2, 4]);
    expect(parsePageRanges("4", 4)).toEqual([3]);
  });

  it("rejects empty, malformed, inverted, and out-of-bounds ranges", () => {
    expect(() => parsePageRanges("   ", 5)).toThrow(ProcessingError);
    expect(() => parsePageRanges("1-a", 5)).toThrow(ProcessingError);
    expect(() => parsePageRanges("4-2", 5)).toThrow(ProcessingError);
    expect(() => parsePageRanges("0-2", 5)).toThrow(ProcessingError);
    expect(() => parsePageRanges("1-6", 5)).toThrow(ProcessingError);
  });
});

describe("mergePdfBytes", () => {
  it("merges multiple PDFs in order and preserves total page count", async () => {
    const pdfA = await createSamplePdfBytes(2);
    const pdfB = await createSamplePdfBytes(3);

    const result = await mergePdfBytes([
      { name: "first doc.pdf", bytes: pdfA },
      { name: "second.pdf", bytes: pdfB },
    ]);

    expect(result.filename).toBe("first-doc-merged.pdf");
    const mergedDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(mergedDoc.getPageCount()).toBe(5);
  });

  it("rejects fewer than 2 PDFs or invalid PDF bytes", async () => {
    const pdfA = await createSamplePdfBytes(1);
    await expect(mergePdfBytes([{ name: "only.pdf", bytes: pdfA }])).rejects.toThrow(
      ProcessingError
    );
    await expect(
      mergePdfBytes([
        { name: "a.pdf", bytes: pdfA },
        { name: "bad.pdf", bytes: new Uint8Array([1, 2, 3]) },
      ])
    ).rejects.toThrow(ProcessingError);
  });
});

describe("splitPdfBytes", () => {
  it("extracts a range into a single PDF when mode is range-single", async () => {
    const pdf = await createSamplePdfBytes(4);
    const result = await splitPdfBytes(pdf, "manual.pdf", {
      mode: "range-single",
      pageRange: "2-3",
    });

    expect(result.filename).toBe("manual-split.pdf");
    const splitDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(splitDoc.getPageCount()).toBe(2);
  });

  it("splits all pages into a ZIP archive of single-page PDFs", async () => {
    const pdf = await createSamplePdfBytes(3);
    const result = await splitPdfBytes(pdf, "deck.pdf", {
      mode: "all-pages",
    });

    expect(result.filename).toBe("deck-split-pages.zip");
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    const entryNames = Object.keys(zip.files).sort();
    expect(entryNames).toEqual([
      "deck-page-1.pdf",
      "deck-page-2.pdf",
      "deck-page-3.pdf",
    ]);
  });

  it("rejects out-of-range split specifications", async () => {
    const pdf = await createSamplePdfBytes(2);
    await expect(
      splitPdfBytes(pdf, "doc.pdf", { mode: "range-single", pageRange: "3" })
    ).rejects.toThrow(ProcessingError);
  });
});

describe("rotatePdfBytes", () => {
  it("rotates only selected pages when scope is selected", async () => {
    const pdf = await createSamplePdfBytes(3);
    const result = await rotatePdfBytes(pdf, "scan.pdf", {
      angle: 90,
      scope: "selected",
      pageRange: "1, 3",
    });

    expect(result.filename).toBe("scan-rotated-90.pdf");
    const rotated = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(rotated.getPage(0).getRotation().angle).toBe(90);
    expect(rotated.getPage(1).getRotation().angle).toBe(0);
    expect(rotated.getPage(2).getRotation().angle).toBe(90);
  });
});

describe("deletePdfPagesBytes", () => {
  it("deletes specified pages while keeping remaining pages", async () => {
    const pdf = await createSamplePdfBytes(4);
    const result = await deletePdfPagesBytes(pdf, "draft.pdf", "2, 4");

    expect(result.filename).toBe("draft-edited.pdf");
    const edited = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(edited.getPageCount()).toBe(2);
  });

  it("prevents deleting all pages from a PDF", async () => {
    const pdf = await createSamplePdfBytes(2);
    await expect(deletePdfPagesBytes(pdf, "draft.pdf", "1-2")).rejects.toThrow(
      ProcessingError
    );
  });
});

describe("computeIdCardPlacement", () => {
  it("computes centered A4 portrait vertical layout within page bounds", () => {
    const plan = computeIdCardPlacement({
      frontAspect: 0.63,
      backAspect: 0.63,
      orientation: "portrait",
      arrangement: "vertical",
      cardWidthMm: 85.6,
      spacingMm: 12,
      showLabels: true,
    });

    expect(plan.pageWidthMm).toBe(210);
    expect(plan.pageHeightMm).toBe(297);
    expect(plan.frontRect.w).toBeCloseTo(85.6, 5);
    expect(plan.backRect.y).toBeGreaterThan(plan.frontRect.y + plan.frontRect.h);
  });

  it("scales down card widths in horizontal arrangement to fit side-by-side", () => {
    const plan = computeIdCardPlacement({
      frontAspect: 0.63,
      backAspect: 0.63,
      orientation: "portrait",
      arrangement: "horizontal",
      cardWidthMm: 120,
      spacingMm: 10,
      showLabels: false,
    });

    expect(plan.frontRect.w).toBeLessThanOrEqual((210 - 24 - 10) / 2);
    expect(plan.backRect.x).toBeGreaterThan(plan.frontRect.x + plan.frontRect.w);
  });
});

describe("computePassportSheetGrid", () => {
  it("computes centered A4 grid placement for standard passport photos", () => {
    const grid = computePassportSheetGrid({
      paperPreset: "a4",
      photoWidthMm: 35,
      photoHeightMm: 45,
      rows: 4,
      columns: 4,
      marginMm: 10,
      horizontalSpacingMm: 5,
      verticalSpacingMm: 5,
    });

    expect(grid.paperWidthMm).toBe(210);
    expect(grid.paperHeightMm).toBe(297);
    expect(grid.totalPhotos).toBe(16);
    expect(grid.originXmm).toBeGreaterThan(10);
    expect(grid.originYmm).toBeGreaterThan(10);
  });

  it("rejects grids that overflow paper dimensions or have invalid sizes", () => {
    expect(() =>
      computePassportSheetGrid({
        paperPreset: "4x6",
        photoWidthMm: 35,
        photoHeightMm: 45,
        rows: 5,
        columns: 4,
        marginMm: 5,
        horizontalSpacingMm: 2,
        verticalSpacingMm: 2,
      })
    ).toThrow(ProcessingError);

    expect(() =>
      computePassportSheetGrid({
        paperPreset: "custom",
        customPaperWidthMm: 20,
        customPaperHeightMm: 20,
        photoWidthMm: 10,
        photoHeightMm: 10,
        rows: 1,
        columns: 1,
        marginMm: 0,
        horizontalSpacingMm: 0,
        verticalSpacingMm: 0,
      })
    ).toThrow(ProcessingError);
  });
});

describe("computePixelCropRect", () => {
  it("clamps normalized crop coordinates into valid pixel dimensions", () => {
    expect(
      computePixelCropRect(1000, 800, { x: 0.1, y: 0.2, width: 0.5, height: 0.5 })
    ).toEqual({ sx: 100, sy: 160, sw: 500, sh: 400 });

    const clamped = computePixelCropRect(500, 500, {
      x: -0.5,
      y: 0.99,
      width: 2,
      height: 0.001,
    });
    expect(clamped.sx).toBe(0);
    expect(clamped.sy).toBe(Math.round(0.95 * 500));
    expect(clamped.sw).toBe(500);
    expect(clamped.sh).toBe(Math.round(0.05 * 500));
  });

  it("throws ProcessingError when source dimensions are non-positive", () => {
    expect(() =>
      computePixelCropRect(0, 100, { x: 0, y: 0, width: 1, height: 1 })
    ).toThrow(ProcessingError);
  });
});

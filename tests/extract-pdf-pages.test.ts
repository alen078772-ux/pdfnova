import JSZip from "jszip";
import { degrees, PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  extractPdfPagesBytes,
  resolveExtractPageIndices,
} from "@/lib/processors/pdf/extract-pdf-pages";
import { protectPdfBytes } from "@/lib/processors/pdf/protect-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMixedRotatedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const specs: Array<{ w: number; h: number; rot: number }> = [
    { w: 200, h: 300, rot: 0 },
    { w: 400, h: 500, rot: 90 },
    { w: 300, h: 450, rot: 180 },
    { w: 250, h: 350, rot: 270 },
  ];
  specs.forEach((spec, idx) => {
    const page = doc.addPage([spec.w, spec.h]);
    page.setRotation(degrees(spec.rot));
    page.drawRectangle({
      x: 12,
      y: 12,
      width: 30 + idx * 5,
      height: 20,
      color: rgb(0.1, 0.4, 0.7),
    });
  });
  return doc.save();
}

describe("Extract PDF Pages processor", () => {
  it("resolves all, odd, even, selected, exclude, and custom range selections in original order", () => {
    expect(resolveExtractPageIndices(5, { selectionMode: "all" })).toEqual([
      0, 1, 2, 3, 4,
    ]);
    expect(resolveExtractPageIndices(5, { selectionMode: "odd" })).toEqual([
      0, 2, 4,
    ]);
    expect(resolveExtractPageIndices(5, { selectionMode: "even" })).toEqual([
      1, 3,
    ]);
    expect(
      resolveExtractPageIndices(5, {
        selectionMode: "selected",
        selectedIndices: [3, 1, 3],
      })
    ).toEqual([1, 3]);
    expect(
      resolveExtractPageIndices(5, {
        selectionMode: "exclude",
        selectedIndices: [0, 4],
      })
    ).toEqual([1, 2, 3]);
    expect(
      resolveExtractPageIndices(5, {
        selectionMode: "range",
        pageRange: "4-5, 2",
      })
    ).toEqual([1, 3, 4]);
  });

  it("rejects empty selections, all-excluded, even on 1-page PDF, and invalid page indices", () => {
    expect(() =>
      resolveExtractPageIndices(4, {
        selectionMode: "selected",
        selectedIndices: [],
      })
    ).toThrow(ProcessingError);

    expect(() =>
      resolveExtractPageIndices(2, {
        selectionMode: "exclude",
        selectedIndices: [0, 1],
      })
    ).toThrow(ProcessingError);

    expect(() =>
      resolveExtractPageIndices(1, { selectionMode: "even" })
    ).toThrow(ProcessingError);

    expect(() =>
      resolveExtractPageIndices(3, {
        selectionMode: "selected",
        selectedIndices: [5],
      })
    ).toThrow(ProcessingError);

    expect(() =>
      resolveExtractPageIndices(3, {
        selectionMode: "range",
        pageRange: "1-9",
      })
    ).toThrow(ProcessingError);
  });

  it("extracts single and multiple pages into one PDF while preserving dimensions, rotation, and source bytes", async () => {
    const src = await createMixedRotatedPdf();
    const snapshot = new Uint8Array(src);

    // Individual single-page extraction into one PDF
    const single = await extractPdfPagesBytes(src, "deck.pdf", {
      selectionMode: "selected",
      exportMode: "single-pdf",
      selectedIndices: [1],
    });
    expect(single.extractedPageNumbers).toEqual([2]);
    expect(single.primaryResult?.filename).toBe("deck-extracted.pdf");
    const singleDoc = await PDFDocument.load(
      await single.primaryResult!.blob.arrayBuffer()
    );
    expect(singleDoc.getPageCount()).toBe(1);
    expect(singleDoc.getPage(0).getSize()).toEqual({ width: 400, height: 500 });
    expect(singleDoc.getPage(0).getRotation().angle).toBe(90);

    // Exclusion extraction into one PDF
    const excluded = await extractPdfPagesBytes(src, "deck.pdf", {
      selectionMode: "exclude",
      exportMode: "single-pdf",
      selectedIndices: [0, 2],
    });
    expect(excluded.extractedPageNumbers).toEqual([2, 4]);
    const exclDoc = await PDFDocument.load(
      await excluded.primaryResult!.blob.arrayBuffer()
    );
    expect(exclDoc.getPageCount()).toBe(2);
    expect(exclDoc.getPage(0).getRotation().angle).toBe(90);
    expect(exclDoc.getPage(1).getRotation().angle).toBe(270);
    expect(src).toEqual(snapshot);
  });

  it("exports individual PDFs for each selected page", async () => {
    const src = await createMixedRotatedPdf();
    const res = await extractPdfPagesBytes(src, "handbook.pdf", {
      selectionMode: "odd",
      exportMode: "individual-pdfs",
    });

    expect(res.extractedPageNumbers).toEqual([1, 3]);
    expect(res.primaryResult).toBeNull();
    expect(res.individualResults).toHaveLength(2);
    expect(res.individualResults[0].filename).toBe("handbook-page-1.pdf");
    expect(res.individualResults[1].filename).toBe("handbook-page-3.pdf");

    const p3 = await PDFDocument.load(
      await res.individualResults[1].blob.arrayBuffer()
    );
    expect(p3.getPageCount()).toBe(1);
    expect(p3.getPage(0).getSize()).toEqual({ width: 300, height: 450 });
    expect(p3.getPage(0).getRotation().angle).toBe(180);
  });

  it("exports selected pages as a valid ZIP archive containing valid PDFs", async () => {
    const src = await createMixedRotatedPdf();
    const res = await extractPdfPagesBytes(src, "bundle.pdf", {
      selectionMode: "range",
      exportMode: "zip",
      pageRange: "2, 4",
    });

    expect(res.extractedPageNumbers).toEqual([2, 4]);
    expect(res.primaryResult?.filename).toBe("bundle-extracted-pages.zip");

    const zip = await JSZip.loadAsync(
      await res.primaryResult!.blob.arrayBuffer()
    );
    const names = Object.keys(zip.files).sort();
    expect(names).toEqual(["bundle-page-2.pdf", "bundle-page-4.pdf"]);

    const p4Bytes = await zip.file("bundle-page-4.pdf")!.async("uint8array");
    const p4Doc = await PDFDocument.load(p4Bytes);
    expect(p4Doc.getPageCount()).toBe(1);
    expect(p4Doc.getPage(0).getSize()).toEqual({ width: 250, height: 350 });
    expect(p4Doc.getPage(0).getRotation().angle).toBe(270);
  });

  it("handles corrupt and encrypted PDFs gracefully", async () => {
    await expect(
      extractPdfPagesBytes(new Uint8Array([1, 2, 3]), "bad.pdf", {
        selectionMode: "all",
        exportMode: "single-pdf",
      })
    ).rejects.toThrow(ProcessingError);

    const src = await createMixedRotatedPdf();
    const locked = await protectPdfBytes(src, "locked.pdf", {
      password: "secret",
      confirmPassword: "secret",
    });
    await expect(
      extractPdfPagesBytes(
        new Uint8Array(await locked.blob.arrayBuffer()),
        "locked.pdf",
        { selectionMode: "all", exportMode: "single-pdf" }
      )
    ).rejects.toThrow(ProcessingError);
  });
});

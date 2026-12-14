import { degrees, PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  inspectPdfStructure,
  repairPdfBytes,
  type PdfJsRecoveryBackend,
} from "@/lib/processors/pdf/repair-pdf";

const MINIMAL_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function createMultiPagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([595, 842]);
  p1.drawText("Page 1 Content", { x: 50, y: 750, size: 16, color: rgb(0, 0, 0) });

  const p2 = doc.addPage([612, 792]);
  p2.setRotation(degrees(90));
  p2.drawText("Page 2 Rotated", { x: 50, y: 700, size: 16, color: rgb(0, 0, 0) });

  return doc.save();
}

function makeMockBackend(options: {
  totalPages?: number;
  recoveredPages?: number;
  renderAll?: boolean;
  failRecovery?: boolean;
}): PdfJsRecoveryBackend {
  return {
    async recoverPages() {
      if (options.failRecovery) {
        throw new Error("Stream is fatally truncated.");
      }
      const total = options.totalPages ?? 2;
      const recCount = options.recoveredPages ?? total;
      const pages = Array.from({ length: recCount }, (_, i) => ({
        pageIndex: i,
        pngBytes: MINIMAL_PNG,
        widthPt: 595,
        heightPt: 842,
        hasText: true,
      }));
      const warnings =
        recCount < total ? [`Page ${total} could not be recovered.`] : [];
      return { totalPages: total, pages, warnings };
    },
    async verifyOutput(outBytes) {
      const reopened = await PDFDocument.load(outBytes);
      const count = reopened.getPageCount();
      return {
        pagesRendered: options.renderAll === false ? Math.max(0, count - 1) : count,
        extractableTextPages: count,
      };
    },
  };
}

describe("Repair PDF engine", () => {
  it("inspects valid, missing-header, missing-trailer/xref, truncated, and encrypted structures", async () => {
    const valid = await createMultiPagePdf();
    const ok = inspectPdfStructure(valid, "ok.pdf");
    expect(ok.hasHeader).toBe(true);
    expect(ok.headerOffset).toBe(0);
    expect(ok.hasXref).toBe(true);
    expect(ok.hasTrailer).toBe(true);
    expect(ok.hasEof).toBe(true);
    expect(ok.isEncrypted).toBe(false);
    expect(ok.issues).toHaveLength(0);

    const garbagePrefix = new Uint8Array([
      ...Buffer.from("JUNK-PREFIX"),
      ...valid,
    ]);
    const shifted = inspectPdfStructure(garbagePrefix, "shifted.pdf");
    expect(shifted.hasHeader).toBe(true);
    expect(shifted.headerOffset).toBe(11);

    const truncated = valid.subarray(0, Math.floor(valid.length * 0.5));
    const truncInspect = inspectPdfStructure(truncated, "trunc.pdf");
    expect(truncInspect.hasEof).toBe(false);
    expect(truncInspect.issues.length).toBeGreaterThan(0);

    const encrypted = Buffer.from("%PDF-1.4\n1 0 obj<</Encrypt 2 0 R>>endobj\n%%EOF");
    const encInspect = inspectPdfStructure(encrypted, "enc.pdf");
    expect(encInspect.isEncrypted).toBe(true);
  });

  it("repairs valid PDFs and leading-garbage PDFs via Stage B preserving order, dimensions, and rotation", async () => {
    const valid = await createMultiPagePdf();
    const withPrefix = new Uint8Array([
      ...Buffer.from("HEADER_NOISE_"),
      ...valid,
    ]);

    const res = await repairPdfBytes(
      withPrefix,
      "Damaged Prefix.pdf",
      makeMockBackend({})
    );

    expect(res.report.outcome).toBe("repaired");
    expect(res.report.method).toBe("pdflib_rebuild");
    expect(res.report.originalPageCount).toBe(2);
    expect(res.report.recoveredPageCount).toBe(2);
    expect(res.repairedResult).not.toBeNull();
    expect(res.repairedResult?.filename).toBe("Damaged-Prefix-repaired.pdf");
    expect(res.reportResult.filename).toBe("Damaged-Prefix-repair-report.md");

    const outBytes = new Uint8Array(
      await res.repairedResult!.blob.arrayBuffer()
    );
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(2);
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 612, height: 792 });
    expect(outDoc.getPage(1).getRotation().angle).toBe(90);
  });

  it("recovers damaged-xref/missing-trailer PDFs via Stage C fallback and detects partial recovery", async () => {
    const brokenBytes = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n");

    const full = await repairPdfBytes(
      brokenBytes,
      "broken.pdf",
      makeMockBackend({ totalPages: 2, recoveredPages: 2 })
    );
    expect(full.report.outcome).toBe("repaired");
    expect(full.report.method).toBe("pdfjs_raster_recovery");
    expect(full.repairedResult).not.toBeNull();

    const partial = await repairPdfBytes(
      brokenBytes,
      "partial.pdf",
      makeMockBackend({ totalPages: 3, recoveredPages: 2 })
    );
    expect(partial.report.outcome).toBe("partially_recovered");
    expect(partial.report.originalPageCount).toBe(3);
    expect(partial.report.recoveredPageCount).toBe(2);
    expect(partial.repairedResult).not.toBeNull();
  });

  it("rejects empty, encrypted, unrecoverable, and rendering-failed PDFs without misleading output", async () => {
    const emptyRes = await repairPdfBytes(
      new Uint8Array(0),
      "empty.pdf",
      makeMockBackend({})
    );
    expect(emptyRes.report.outcome).toBe("unrecoverable");
    expect(emptyRes.repairedResult).toBeNull();

    const encRes = await repairPdfBytes(
      Buffer.from("%PDF-1.4\n1 0 obj<</Encrypt 2 0 R>>endobj\n%%EOF"),
      "locked.pdf",
      makeMockBackend({})
    );
    expect(encRes.report.outcome).toBe("unrecoverable");
    expect(encRes.repairedResult).toBeNull();

    const fatalRes = await repairPdfBytes(
      new Uint8Array([1, 2, 3, 4]),
      "corrupt.pdf",
      makeMockBackend({ failRecovery: true })
    );
    expect(fatalRes.report.outcome).toBe("unrecoverable");
    expect(fatalRes.repairedResult).toBeNull();

    const valid = await createMultiPagePdf();
    const renderFail = await repairPdfBytes(
      valid,
      "renderfail.pdf",
      makeMockBackend({ renderAll: false })
    );
    expect(renderFail.report.outcome).toBe("unrecoverable");
    expect(renderFail.repairedResult).toBeNull();
  });

  it("generates a readable Markdown repair report", async () => {
    const valid = await createMultiPagePdf();
    const res = await repairPdfBytes(valid, "Annual.pdf", makeMockBackend({}));
    const md = await res.reportResult.blob.text();
    expect(md).toContain("# KagojKit PDF Repair Report");
    expect(md).toContain("REPAIRED");
    expect(md).toContain("Stage E — Output Verification");
  });
});


import { PDFArray, PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  buildMinimalSrgbIccProfileBytes,
  buildPdfaXmpPacket,
  convertPdfBytesToPdfA,
  createDeterministicPdfToPdfaRasterBackend,
  inspectPdfForPdfA,
} from "@/lib/pdf-to-pdfa";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createSamplePdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Original Title");
  doc.setAuthor("Original Author");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Page ${i + 1} Content`, { x: 50, y: 760, size: 14, font });
  }
  return doc.save({ useObjectStreams: false });
}

describe("PDF/A Converter (pdf-to-pdfa)", () => {
  it("builds valid minimal sRGB ICC header and UTF-8 XMP pdfaid packet", () => {
    const icc = buildMinimalSrgbIccProfileBytes();
    expect(icc.byteLength).toBe(132);
    expect(new TextDecoder("ascii").decode(icc.slice(36, 40))).toBe("acsp");
    expect(new TextDecoder("ascii").decode(icc.slice(16, 20))).toBe("RGB ");

    const xmp = buildPdfaXmpPacket({
      profile: "PDF/A-2b",
      title: "বাংলা শিরোনাম",
      author: "KagojKit",
      subject: "Archival Test",
      keywords: "pdfa, archive",
      creatorTool: "KagojKit",
      producer: "KagojKit",
      isoDate: "2026-12-14T00:00:00.000Z",
    });
    expect(xmp).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(xmp).toContain("<pdfaid:conformance>B</pdfaid:conformance>");
    expect(xmp).toContain("বাংলা শিরোনাম");
  });

  it("inspects metadata and detects unembedded Standard-14 fonts", async () => {
    const pdfBytes = await createSamplePdfBytes(2);
    const report = await inspectPdfForPdfA(pdfBytes, "Sample.pdf");
    expect(report.pageCount).toBe(2);
    expect(report.title).toBe("Original Title");
    expect(report.author).toBe("Original Author");
    expect(report.hasUnembeddedStandardFonts).toBe(true);
    expect(report.warnings.some((w) => w.includes("Standard-14"))).toBe(true);
  });

  it("converts multi-page PDF to PDF/A-2b and PDF/A-1b with XMP, OutputIntent, and Unicode metadata", async () => {
    const pdfBytes = await createSamplePdfBytes(2);

    const res2b = await convertPdfBytesToPdfA(
      pdfBytes,
      "Archive.pdf",
      {
        profile: "PDF/A-2b",
        mode: "preserve-vectors",
        title: "বাংলা আর্কাইভ",
        author: "রহিম",
        subject: "Archival Record",
        keywords: "archival, bangla",
      },
      createDeterministicPdfToPdfaRasterBackend()
    );

    expect(res2b.pdfResult.filename).toBe("Archive-pdfa-2b.pdf");
    expect(res2b.pageCount).toBe(2);
    expect(res2b.outputChecks.hasXmpMetadata).toBe(true);
    expect(res2b.outputChecks.hasPdfaIdSchema).toBe(true);
    expect(res2b.outputChecks.hasOutputIntent).toBe(true);
    expect(res2b.outputChecks.hasUnsafeActions).toBe(false);

    const outBytes = new Uint8Array(await res2b.pdfResult.blob.arrayBuffer());
    const outText = new TextDecoder("utf-8").decode(outBytes);
    expect(outText).toContain("<pdfaid:part>2</pdfaid:part>");
    expect(outText).toContain("বাংলা আর্কাইভ");

    const reopened = await PDFDocument.load(outBytes);
    expect(reopened.getPageCount()).toBe(2);
    expect(reopened.catalog.has(PDFName.of("Metadata"))).toBe(true);
    const intents = reopened.catalog.get(PDFName.of("OutputIntents"));
    expect(intents instanceof PDFArray && intents.size() === 1).toBe(true);

    // Flatten-raster PDF/A-1b mode
    const res1b = await convertPdfBytesToPdfA(
      pdfBytes,
      "Archive.pdf",
      { profile: "PDF/A-1b", mode: "flatten-raster" },
      createDeterministicPdfToPdfaRasterBackend()
    );
    expect(res1b.pdfResult.filename).toBe("Archive-pdfa-1b.pdf");
    expect(res1b.pageCount).toBe(2);
    expect(res1b.warnings.some((w) => w.includes("rasterized"))).toBe(true);
  });

  it("rejects empty, invalid, encrypted PDFs, and supports AbortController cancellation", async () => {
    await expect(
      convertPdfBytesToPdfA(new Uint8Array(0), "empty.pdf", {
        profile: "PDF/A-2b",
        mode: "preserve-vectors",
      })
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToPdfA(new TextEncoder().encode("BAD"), "bad.pdf", {
        profile: "PDF/A-2b",
        mode: "preserve-vectors",
      })
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToPdfA(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf",
        { profile: "PDF/A-2b", mode: "preserve-vectors" }
      )
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertPdfBytesToPdfA(
        await createSamplePdfBytes(1),
        "ok.pdf",
        {
          profile: "PDF/A-2b",
          mode: "preserve-vectors",
          signal: controller.signal,
        }
      )
    ).rejects.toThrow("cancelled");
  });
});


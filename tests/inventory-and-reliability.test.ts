import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { toolUploadConfigs } from "@/config/tool-configs";
import { toolSeoDetails } from "@/config/tool-faqs";
import { tools } from "@/config/tools";
import { jpgBytesToPdf } from "@/lib/processors/pdf/jpg-to-pdf";
import { addPageNumbersBytes } from "@/lib/processors/pdf/page-numbers";
import { protectPdfBytes } from "@/lib/processors/pdf/protect-pdf";
import { watermarkPdfBytes } from "@/lib/processors/pdf/watermark-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMinimalPdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("Tool inventory & configuration consistency", () => {
  it("registers all 18 active tools with valid routes, upload configs, and FAQs", () => {
    expect(tools).toHaveLength(18);
    const seenIds = new Set<string>();
    const seenHrefs = new Set<string>();

    for (const tool of tools) {
      expect(tool.status).toBe("available");
      expect(tool.href).toBe(`/${tool.id}`);
      expect(seenIds.has(tool.id)).toBe(false);
      expect(seenHrefs.has(tool.href)).toBe(false);
      seenIds.add(tool.id);
      seenHrefs.add(tool.href);

      const uploadConfig = toolUploadConfigs[tool.id];
      expect(uploadConfig).toBeDefined();
      expect(uploadConfig.acceptExtensions.length).toBeGreaterThan(0);
      expect(uploadConfig.acceptMimeTypes.length).toBeGreaterThan(0);
      expect(uploadConfig.maxFileSizeBytes).toBeGreaterThan(0);

      const seo = toolSeoDetails[tool.id];
      expect(seo).toBeDefined();
      expect(seo.faqs.length).toBeGreaterThan(0);
      expect(seo.relatedToolIds.length).toBeGreaterThan(0);
    }
  });
});

describe("Processor reliability regressions", () => {
  it("protectPdfBytes encrypts valid PDFs and rejects mismatched or empty passwords", async () => {
    const pdf = await createMinimalPdfBytes(1);

    await expect(
      protectPdfBytes(pdf, "doc.pdf", { password: "", confirmPassword: "" })
    ).rejects.toThrow(ProcessingError);

    await expect(
      protectPdfBytes(pdf, "doc.pdf", {
        password: "secret",
        confirmPassword: "other",
      })
    ).rejects.toThrow(ProcessingError);

    const protectedResult = await protectPdfBytes(pdf, "doc.pdf", {
      password: "secret",
      confirmPassword: "secret",
    });
    expect(protectedResult.filename).toBe("doc-protected.pdf");
    expect(protectedResult.blob.size).toBeGreaterThan(0);
  });

  it("watermarkPdfBytes stamps text across selected pages and rejects empty watermark text", async () => {
    const pdf = await createMinimalPdfBytes(2);

    await expect(
      watermarkPdfBytes(pdf, "report.pdf", {
        text: "   ",
        fontSize: 36,
        opacity: 0.3,
        colorHex: "#059669",
        placement: "diagonal",
        scope: "all",
      })
    ).rejects.toThrow(ProcessingError);

    const result = await watermarkPdfBytes(pdf, "report.pdf", {
      text: "CONFIDENTIAL",
      fontSize: 36,
      opacity: 0.3,
      colorHex: "#059669",
      placement: "diagonal",
      scope: "selected",
      pageRange: "1",
    });
    expect(result.filename).toBe("report-watermarked.pdf");
    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(2);
  });

  it("addPageNumbersBytes numbers pages and rejects invalid start numbers", async () => {
    const pdf = await createMinimalPdfBytes(2);

    await expect(
      addPageNumbersBytes(pdf, "book.pdf", {
        verticalPosition: "bottom",
        horizontalPosition: "center",
        startNumber: 0,
        fontSize: 12,
        colorHex: "#111827",
        scope: "all",
      })
    ).rejects.toThrow(ProcessingError);

    const result = await addPageNumbersBytes(pdf, "book.pdf", {
      verticalPosition: "bottom",
      horizontalPosition: "center",
      startNumber: 1,
      fontSize: 12,
      colorHex: "#111827",
      scope: "all",
    });
    expect(result.filename).toBe("book-numbered.pdf");
    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(2);
  });

  it("jpgBytesToPdf rejects empty source list and corrupt JPEG bytes", async () => {
    await expect(
      jpgBytesToPdf([], { pageSize: "a4", orientation: "auto" })
    ).rejects.toThrow(ProcessingError);

    await expect(
      jpgBytesToPdf(
        [{ name: "corrupt.jpg", bytes: new Uint8Array([0, 1, 2, 3]) }],
        { pageSize: "a4", orientation: "auto" }
      )
    ).rejects.toThrow(ProcessingError);
  });
});

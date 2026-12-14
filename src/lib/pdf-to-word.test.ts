import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  DOCX_MIME_TYPE,
  buildDocxWithLibrary,
  convertPdfBytesToDocxWithLibrary,
  type PdfToWordBackend,
} from "@/lib/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";

const ONE_BY_ONE_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
  156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

async function createMinimalPdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("PDF to Word (docx library) converter", () => {
  it("extracts multi-page text in reading order, preserves Bengali Unicode, and builds a valid DOCX ZIP", async () => {
    const pdfBytes = await createMinimalPdfBytes(2);

    const mockBackend: PdfToWordBackend = {
      async extractPageItems(_bytes, targetPages) {
        return {
          totalPages: 2,
          pages: targetPages.map((p) => ({
            pageNumber: p,
            items:
              p === 1
                ? [
                    { text: "Main Heading", x: 50, y: 780, width: 120, height: 22 },
                    { text: "second", x: 110, y: 740, width: 40, height: 11 },
                    { text: "First", x: 50, y: 740, width: 35, height: 11 },
                    { text: "বাংলা ইউনিকোড", x: 50, y: 710, width: 100, height: 11 },
                  ]
                : [
                    { text: "Page Two Text", x: 50, y: 760, width: 110, height: 12 },
                  ],
          })),
        };
      },
    };

    const result = await convertPdfBytesToDocxWithLibrary(
      pdfBytes,
      "Report.pdf",
      { includePageBreaks: true },
      mockBackend
    );

    expect(result.docxResult.filename).toBe("Report-converted.docx");
    expect(result.docxResult.blob.type).toBe(DOCX_MIME_TYPE);
    expect(result.processedPagesCount).toBe(2);

    const zip = await JSZip.loadAsync(
      new Uint8Array(await result.docxResult.blob.arrayBuffer())
    );
    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("word/document.xml")).toBeTruthy();

    const docXml = await zip.file("word/document.xml")!.async("string");
    expect(docXml).toContain("Main Heading");
    expect(docXml).toContain("First second");
    expect(docXml).toContain("বাংলা ইউনিকোড");
    expect(docXml).toContain("Page Two Text");
  });

  it("embeds PNG images cleanly via docx ImageRun", async () => {
    const bytes = await buildDocxWithLibrary(
      [
        {
          pageNumber: 1,
          blocks: [
            { kind: "paragraph", text: "Image below:" },
            {
              kind: "image",
              imageId: "img-1",
              widthPx: 100,
              heightPx: 100,
              altText: "Sample",
            },
          ],
          rawText: "Image below:",
          usedOcr: false,
        },
      ],
      [{ id: "img-1", pngBytes: ONE_BY_ONE_PNG, widthPx: 100, heightPx: 100 }],
      false
    );

    const zip = await JSZip.loadAsync(bytes);
    const mediaFiles = zip.file(/^word\/media\//);
    expect(mediaFiles.length).toBeGreaterThanOrEqual(1);
  });

  it("reports scanned PDFs clearly with OCR limitation notice and cleans up OCR resources when enabled", async () => {
    const pdfBytes = await createMinimalPdfBytes(1);
    const releaseSpy = vi.fn();
    const terminateSpy = vi.fn(async () => {});

    const scannedBackend: PdfToWordBackend = {
      async extractPageItems() {
        return { totalPages: 1, pages: [{ pageNumber: 1, items: [] }] };
      },
      ocrBackend: {
        async createWorker() {
          return {
            async recognize() {
              return { text: "OCR Text", confidence: 85, words: [] };
            },
            terminate: terminateSpy,
          };
        },
        async renderPdfPages() {
          return {
            totalPages: 1,
            pages: [
              {
                pageNumber: 1,
                canvas: new Uint8Array([1]),
                width: 800,
                height: 1000,
                release: releaseSpy,
              },
            ],
          };
        },
        async extractTextFromPdfBytes() {
          return "";
        },
      },
    };

    const noOcr = await convertPdfBytesToDocxWithLibrary(
      pdfBytes,
      "scan.pdf",
      { enableOcrFallback: false },
      scannedBackend
    );
    expect(noOcr.warnings.some((w) => w.includes("OCR is not guaranteed"))).toBe(
      true
    );

    const withOcr = await convertPdfBytesToDocxWithLibrary(
      pdfBytes,
      "scan.pdf",
      { enableOcrFallback: true },
      scannedBackend
    );
    expect(withOcr.ocrPagesCount).toBe(1);
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalled();
  });

  it("rejects empty, invalid, encrypted PDFs, and cancelled requests", async () => {
    await expect(
      convertPdfBytesToDocxWithLibrary(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToDocxWithLibrary(
        new TextEncoder().encode("BAD"),
        "bad.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToDocxWithLibrary(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertPdfBytesToDocxWithLibrary(
        await createMinimalPdfBytes(1),
        "ok.pdf",
        { signal: controller.signal }
      )
    ).rejects.toThrow("cancelled");
  });
});


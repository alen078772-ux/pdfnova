import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  DOCX_MIME_TYPE,
  buildDocxZipBytes,
  convertPdfBytesToWord,
  escapeXml,
  reconstructBlocksFromItems,
  type PdfToWordBackend,
} from "@/lib/processors/pdf/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMinimalPdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("PDF to Word (DOCX) processor", () => {
  it("escapes XML special characters and control bytes while preserving Bengali and Hindi Unicode", () => {
    const escaped = escapeXml(
      'AT&T <Tag> "বাংলা" \'हिन्दी\' \x00\x07'
    );
    expect(escaped).toBe(
      "AT&amp;T &lt;Tag&gt; &quot;বাংলা&quot; &apos;हिन्दी&apos; "
    );
  });

  it("reconstructs headings, paragraphs, and multi-column tables from positioned PDF items", () => {
    const blocks = reconstructBlocksFromItems([
      { text: "Quarterly Report", x: 50, y: 780, width: 150, height: 22 },
      { text: "First line of body", x: 50, y: 740, width: 120, height: 11 },
      { text: "continues here.", x: 50, y: 725, width: 90, height: 11 },
      { text: "Item", x: 50, y: 680, width: 30, height: 11 },
      { text: "Price", x: 260, y: 680, width: 35, height: 11 },
      { text: "Book", x: 50, y: 660, width: 30, height: 11 },
      { text: "$10", x: 260, y: 660, width: 25, height: 11 },
    ]);

    expect(blocks[0]).toEqual({
      kind: "heading",
      level: 1,
      text: "Quarterly Report",
    });
    expect(blocks[1]).toEqual({
      kind: "paragraph",
      text: "First line of body continues here.",
    });
    expect(blocks[2]).toEqual({
      kind: "table",
      rows: [
        ["Item", "Price"],
        ["Book", "$10"],
      ],
    });
  });

  it("generates a valid DOCX ZIP package with required OOXML entries and Unicode text", async () => {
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
                    {
                      text: "KagojKit Title",
                      x: 50,
                      y: 780,
                      width: 140,
                      height: 20,
                    },
                    {
                      text: "বাংলা এবং हिन्दी ইউনিকোড",
                      x: 50,
                      y: 740,
                      width: 180,
                      height: 11,
                    },
                  ]
                : [
                    {
                      text: "Page Two Summary",
                      x: 50,
                      y: 760,
                      width: 140,
                      height: 12,
                    },
                  ],
          })),
        };
      },
    };

    const result = await convertPdfBytesToWord(
      pdfBytes,
      "Report-2026.pdf",
      { includePageBreaks: true },
      mockBackend
    );

    expect(result.docxResult.filename).toBe("Report-2026-converted.docx");
    expect(result.docxResult.blob.type).toBe(DOCX_MIME_TYPE);
    expect(result.processedPagesCount).toBe(2);

    const zipBytes = new Uint8Array(await result.docxResult.blob.arrayBuffer());
    const zip = await JSZip.loadAsync(zipBytes);

    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("_rels/.rels")).toBeTruthy();
    expect(zip.file("word/_rels/document.xml.rels")).toBeTruthy();
    expect(zip.file("word/styles.xml")).toBeTruthy();
    expect(zip.file("word/document.xml")).toBeTruthy();

    const documentXml = await zip.file("word/document.xml")!.async("string");
    expect(documentXml).toContain("KagojKit Title");
    expect(documentXml).toContain("বাংলা এবং हिन्दी ইউনিকোড");
    expect(documentXml).toContain("Page Two Summary");
    expect(documentXml).toContain('<w:br w:type="page"/>');
  });

  it("runs optional OCR fallback on scanned pages and cleans up worker/canvas resources", async () => {
    const pdfBytes = await createMinimalPdfBytes(1);
    const releaseSpy = vi.fn();
    const terminateSpy = vi.fn(async () => {});

    const mockBackend: PdfToWordBackend = {
      async extractPageItems() {
        return {
          totalPages: 1,
          pages: [{ pageNumber: 1, items: [] }],
        };
      },
      ocrBackend: {
        async createWorker() {
          return {
            async recognize() {
              return {
                text: "Scanned Bengali: আমার সোনার বাংলা",
                confidence: 52,
                words: [],
              };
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
                height: 1100,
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

    const result = await convertPdfBytesToWord(
      pdfBytes,
      "scanned.pdf",
      { enableOcrFallback: true, ocrLanguage: "ben" },
      mockBackend
    );

    expect(result.ocrPagesCount).toBe(1);
    expect(result.pages[0].usedOcr).toBe(true);
    expect(result.warnings.some((w) => w.includes("low"))).toBe(true);
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalled();

    const zip = await JSZip.loadAsync(
      new Uint8Array(await result.docxResult.blob.arrayBuffer())
    );
    const docXml = await zip.file("word/document.xml")!.async("string");
    expect(docXml).toContain("OCR-assisted extraction");
    expect(docXml).toContain("আমার সোনার বাংলা");
  });

  it("rejects empty, malformed, encrypted PDFs, and cancelled requests", async () => {
    await expect(
      convertPdfBytesToWord(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToWord(
        new TextEncoder().encode("NOT A PDF"),
        "bad.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToWord(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertPdfBytesToWord(
        await createMinimalPdfBytes(1),
        "ok.pdf",
        { signal: controller.signal }
      )
    ).rejects.toThrow("cancelled");
  });

  it("buildDocxZipBytes produces valid XML without page breaks when disabled", async () => {
    const bytes = await buildDocxZipBytes(
      [
        {
          pageNumber: 1,
          blocks: [{ kind: "paragraph", text: "One" }],
          rawText: "One",
          usedOcr: false,
        },
        {
          pageNumber: 2,
          blocks: [{ kind: "paragraph", text: "Two" }],
          rawText: "Two",
          usedOcr: false,
        },
      ],
      [],
      false
    );
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).not.toContain('<w:br w:type="page"/>');
    expect(xml).toContain("One");
    expect(xml).toContain("Two");
  });
});


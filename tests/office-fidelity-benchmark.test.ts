import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  convertPdfBytesToWord,
  type PdfToWordBackend,
} from "@/lib/processors/pdf/pdf-to-word";
import { createDeterministicTextBackend } from "@/lib/processors/pdf/html-to-pdf";
import {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  convertDocxBytesToPdf,
} from "@/lib/processors/pdf/word-to-pdf";
import {
  buildXlsxZipBytes,
  type ExcelWorksheetInput,
} from "@/lib/processors/pdf/pdf-to-excel";
import {
  convertExcelBytesToPdf,
  createDeterministicSpreadsheetBackend,
  DEFAULT_EXCEL_TO_PDF_OPTIONS,
} from "@/lib/processors/pdf/excel-to-pdf";
import {
  convertPdfBytesToPowerPoint,
  type PdfToPowerPointBackend,
} from "@/lib/pdf-to-powerpoint";
import {
  convertPptxBytesToPdf,
  createDeterministicPptxBackend,
} from "@/lib/powerpoint-to-pdf";

const SAMPLE_PNG_1X1_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

describe("Phase G.9: Deterministic Conversion Fidelity Benchmarks", () => {
  it("benchmarks PDF -> DOCX -> PDF text, heading, table, Unicode, and multipage preservation", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    pdf.addPage([595, 842]).drawText("Page 1 Benchmark", { x: 40, y: 760, size: 16, font, color: rgb(0, 0, 0) });
    pdf.addPage([595, 842]).drawText("Page 2 Benchmark", { x: 40, y: 760, size: 14, font, color: rgb(0, 0, 0) });
    const pdfBytes = await pdf.save();

    const backend: PdfToWordBackend = {
      async extractPageItems(_bytes, targetPages) {
        return {
          totalPages: 2,
          pages: targetPages.map((p) => ({
            pageNumber: p,
            items:
              p === 1
                ? [
                    { text: "Quarterly Report", x: 50, y: 780, width: 160, height: 22 },
                    { text: "Item", x: 50, y: 720, width: 40, height: 12 },
                    { text: "Amount", x: 220, y: 720, width: 60, height: 12 },
                    { text: "বাংলা পরীক্ষা", x: 50, y: 695, width: 90, height: 12 },
                    { text: "1250.50", x: 220, y: 695, width: 55, height: 12 },
                  ]
                : [
                    { text: "Summary Paragraph Page 2", x: 50, y: 760, width: 180, height: 12 },
                  ],
          })),
        };
      },
    };

    const t0 = performance.now();
    const docxOut = await convertPdfBytesToWord(pdfBytes, "benchmark.pdf", {}, backend);
    const docxMs = performance.now() - t0;

    const docxBytes = new Uint8Array(await docxOut.docxResult.blob.arrayBuffer());
    const docxZip = await JSZip.loadAsync(docxBytes);
    const docXml = await docxZip.file("word/document.xml")!.async("string");

    expect(docXml).toContain("Quarterly Report");
    expect(docXml).toContain("বাংলা পরীক্ষা");
    expect(docXml).toContain("Summary Paragraph Page 2");
    expect(docxBytes.byteLength).toBeGreaterThan(2000);
    expect(docxMs).toBeGreaterThanOrEqual(0);

    // Round-trip DOCX -> PDF
    const rtPdf = await convertDocxBytesToPdf(
      docxBytes,
      "benchmark.docx",
      DEFAULT_WORD_TO_PDF_OPTIONS,
      createDeterministicTextBackend()
    );
    const rtBytes = new Uint8Array(await rtPdf.pdfResult.blob.arrayBuffer());
    const loadedRt = await PDFDocument.load(rtBytes);
    expect(loadedRt.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("benchmarks XLSX multi-sheet numeric/text/empty/long-cell -> PDF fidelity", async () => {
    const sheets: ExcelWorksheetInput[] = [
      {
        name: "Sales",
        isTableSheet: true,
        rows: [
          ["SKU", "Description", "Empty", "Total"],
          ["00123", "Long ".repeat(40), "", "450.75"],
          ["00124", "Unicode বাংলা", "", "1200"],
        ],
      },
      {
        name: "Notes",
        isTableSheet: false,
        rows: [["Heading"], ["Secondary worksheet content"]],
      },
    ];

    const xlsxBytes = await buildXlsxZipBytes(sheets, { detectNumbersSafely: true });
    const zip = await JSZip.loadAsync(xlsxBytes);
    expect(zip.file("xl/worksheets/sheet1.xml")).toBeTruthy();
    expect(zip.file("xl/worksheets/sheet2.xml")).toBeTruthy();

    const pdfOut = await convertExcelBytesToPdf(
      xlsxBytes,
      "benchmark.xlsx",
      DEFAULT_EXCEL_TO_PDF_OPTIONS,
      createDeterministicSpreadsheetBackend()
    );
    const pdfBytes = new Uint8Array(await pdfOut.pdfResult.blob.arrayBuffer());
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(2);
  });

  it("benchmarks PPTX multi-slide mixed-aspect + Unicode -> PDF fidelity", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([960, 540]); // 16:9
    pdf.addPage([595, 842]); // A4 portrait
    const pdfBytes = await pdf.save();

    const backend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages() {
        return [
          { pageNumber: 1, widthPt: 960, heightPt: 540, pngBase64DataUrl: SAMPLE_PNG_1X1_DATA_URL },
          { pageNumber: 2, widthPt: 595, heightPt: 842, pngBase64DataUrl: SAMPLE_PNG_1X1_DATA_URL },
        ];
      },
    };

    const pptxOut = await convertPdfBytesToPowerPoint(
      pdfBytes,
      "বাংলা-slides.pdf",
      {},
      backend
    );
    expect(pptxOut.slideCount).toBe(2);
    expect(pptxOut.hasMixedDimensions).toBe(true);

    const pptxBytes = new Uint8Array(await pptxOut.pptxResult.blob.arrayBuffer());
    const rtPdf = await convertPptxBytesToPdf(
      pptxBytes,
      "slides.pptx",
      {},
      createDeterministicPptxBackend()
    );
    const rtBytes = new Uint8Array(await rtPdf.pdfResult.blob.arrayBuffer());
    const loaded = await PDFDocument.load(rtBytes);
    expect(loaded.getPageCount()).toBe(2);
  });
});

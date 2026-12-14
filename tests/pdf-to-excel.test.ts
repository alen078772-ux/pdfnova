import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  XLSX_MIME_TYPE,
  buildWorkbookFromExtraction,
  buildXlsxZipBytes,
  columnIndexToLetter,
  convertPdfBytesToExcel,
  detectTablesAndTextOnPage,
  isFormulaInjectionRisk,
  isSafeNumericCell,
  mergeContinuedPageTables,
  sanitizeWorksheetName,
} from "@/lib/processors/pdf/pdf-to-excel";
import type { PdfToWordBackend } from "@/lib/processors/pdf/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMinimalPdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("PDF to Excel (XLSX) processor", () => {
  it("sanitizes worksheet names, enforces 31-char limit, and guarantees uniqueness", () => {
    const used = new Set<string>();
    const a = sanitizeWorksheetName("Sales: [2026]/Q1*Report?\\LongNameExtra", used);
    const b = sanitizeWorksheetName("Sales: [2026]/Q1*Report?\\LongNameExtra", used);
    expect(a.length).toBeLessThanOrEqual(31);
    expect(b.length).toBeLessThanOrEqual(31);
    expect(a).not.toMatch(/[\\/?*[\]:]/);
    expect(a.toLowerCase()).not.toBe(b.toLowerCase());
    expect(columnIndexToLetter(1)).toBe("A");
    expect(columnIndexToLetter(27)).toBe("AA");
  });

  it("prevents formula injection and preserves leading zeros", () => {
    expect(isFormulaInjectionRisk("=SUM(A1:A2)")).toBe(true);
    expect(isFormulaInjectionRisk("+1+1")).toBe(true);
    expect(isFormulaInjectionRisk("-cmd|'/C calc'")).toBe(true);
    expect(isFormulaInjectionRisk("@SUM(1,2)")).toBe(true);
    expect(isFormulaInjectionRisk("  =HYPERLINK()")).toBe(true);

    expect(isSafeNumericCell("00123")).toBe(false);
    expect(isSafeNumericCell("=1+1")).toBe(false);
    expect(isSafeNumericCell("1250.75")).toBe(true);
  });

  it("detects tables with empty cells, plain-text fallback, and merges continued tables across pages", () => {
    const page1 = detectTablesAndTextOnPage(
      [
        { text: "Quarterly Summary", x: 50, y: 790, width: 140, height: 14 },
        { text: "ID", x: 50, y: 740, width: 20, height: 11 },
        { text: "Name", x: 180, y: 740, width: 40, height: 11 },
        { text: "Amount", x: 340, y: 740, width: 50, height: 11 },
        { text: "00101", x: 50, y: 720, width: 40, height: 11 },
        { text: "1500", x: 340, y: 720, width: 35, height: 11 },
      ],
      1
    );

    expect(page1.plainLines).toHaveLength(1);
    expect(page1.tables).toHaveLength(1);
    expect(page1.tables[0].rows).toEqual([
      ["ID", "Name", "Amount"],
      ["00101", "", "1500"],
    ]);

    const page2 = detectTablesAndTextOnPage(
      [
        { text: "ID", x: 50, y: 740, width: 20, height: 11 },
        { text: "Name", x: 180, y: 740, width: 40, height: 11 },
        { text: "Amount", x: 340, y: 740, width: 50, height: 11 },
        { text: "00102", x: 50, y: 720, width: 40, height: 11 },
        { text: "বাংলা", x: 180, y: 720, width: 40, height: 11 },
        { text: "2500", x: 340, y: 720, width: 35, height: 11 },
      ],
      2
    );

    const merged = mergeContinuedPageTables([...page1.tables, ...page2.tables]);
    expect(merged).toHaveLength(1);
    expect(merged[0].continuedAcrossPages).toBe(true);
    expect(merged[0].rows).toHaveLength(3);
  });

  it("builds valid XLSX ZIP package preserving Unicode, leading zeros, and formula-like text as literal inlineStr", async () => {
    const xlsxBytes = await buildXlsxZipBytes(
      [
        {
          name: "P1 Table 1",
          isTableSheet: true,
          freezeHeaderRow: true,
          enableAutoFilter: true,
          rows: [
            ["ID", "Label", "FormulaText", "Amount"],
            ["00789", "বাংলা & हिन्दी", "=SUM(A1:A2)", "420.50"],
            ["00790", "Safe", "@cmd", "+100"],
          ],
        },
      ],
      { detectNumbersSafely: true }
    );

    const zip = await JSZip.loadAsync(xlsxBytes);
    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("_rels/.rels")).toBeTruthy();
    expect(zip.file("xl/_rels/workbook.xml.rels")).toBeTruthy();
    expect(zip.file("xl/workbook.xml")).toBeTruthy();
    expect(zip.file("xl/styles.xml")).toBeTruthy();
    expect(zip.file("xl/worksheets/sheet1.xml")).toBeTruthy();

    const sheetXml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheetXml).toContain('t="inlineStr"');
    expect(sheetXml).toContain("00789");
    expect(sheetXml).toContain("বাংলা &amp; हिन्दी");
    expect(sheetXml).toContain("=SUM(A1:A2)");
    expect(sheetXml).toContain("@cmd");
    expect(sheetXml).toContain("+100");
    expect(sheetXml).not.toContain("<f>");
    expect(sheetXml).toContain('state="frozen"');
    expect(sheetXml).toContain("<autoFilter");
  });

  it("detects scanned-only PDFs without producing an empty workbook and supports opt-in OCR with cleanup", async () => {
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
              return {
                text: "OCR Line 1\nOCR Line 2",
                confidence: 84,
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

    const scannedResult = await convertPdfBytesToExcel(
      pdfBytes,
      "scan.pdf",
      { enableOcrFallback: false },
      scannedBackend
    );
    expect(scannedResult.status).toBe("scanned_needs_ocr");
    expect(scannedResult.xlsxResult).toBeNull();
    expect(scannedResult.extraction.ocrNeededPages).toEqual([1]);

    await expect(
      buildWorkbookFromExtraction(scannedResult.extraction)
    ).rejects.toThrow(ProcessingError);

    const ocrResult = await convertPdfBytesToExcel(
      pdfBytes,
      "scan.pdf",
      { enableOcrFallback: true, ocrLanguage: "eng" },
      scannedBackend
    );
    expect(ocrResult.status).toBe("ready");
    expect(ocrResult.xlsxResult?.blob.type).toBe(XLSX_MIME_TYPE);
    expect(ocrResult.extraction.ocrProcessedPages).toEqual([1]);
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalled();
  });

  it("rejects empty, malformed, encrypted, and excessive-page PDFs", async () => {
    await expect(
      convertPdfBytesToExcel(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToExcel(
        new TextEncoder().encode("NOT A PDF"),
        "bad.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToExcel(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToExcel(
        await createMinimalPdfBytes(3),
        "many.pdf",
        { maxPages: 2 }
      )
    ).rejects.toThrow(ProcessingError);
  });
});


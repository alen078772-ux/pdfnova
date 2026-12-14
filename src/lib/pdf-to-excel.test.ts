import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import {
  XLSX_MIME_TYPE,
  buildSheetJsResultFromExtraction,
  convertPdfBytesToSheetJsExcel,
} from "@/lib/pdf-to-excel";
import type { PdfToWordBackend } from "@/lib/processors/pdf/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMinimalPdfBytes(pageCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("PDF to Excel (SheetJS) converter", () => {
  it("extracts multi-page tables and exports a valid XLSX workbook readable by SheetJS", async () => {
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
                    { text: "Summary", x: 50, y: 780, width: 60, height: 14 },
                    { text: "ID", x: 50, y: 740, width: 20, height: 11 },
                    { text: "Item", x: 180, y: 740, width: 35, height: 11 },
                    { text: "Amount", x: 320, y: 740, width: 45, height: 11 },
                    { text: "00123", x: 50, y: 715, width: 40, height: 11 },
                    { text: "=SUM(A1:A2)", x: 180, y: 715, width: 70, height: 11 },
                    { text: "1500", x: 320, y: 715, width: 35, height: 11 },
                  ]
                : [
                    { text: "ID", x: 50, y: 740, width: 20, height: 11 },
                    { text: "Item", x: 180, y: 740, width: 35, height: 11 },
                    { text: "Amount", x: 320, y: 740, width: 45, height: 11 },
                    { text: "00456", x: 50, y: 715, width: 40, height: 11 },
                    { text: "বাংলা", x: 180, y: 715, width: 40, height: 11 },
                    { text: "2500", x: 320, y: 715, width: 35, height: 11 },
                  ],
          })),
        };
      },
    };

    const result = await convertPdfBytesToSheetJsExcel(
      pdfBytes,
      "Ledger.pdf",
      { detectNumbersSafely: true, includeSummarySheet: true },
      mockBackend
    );

    expect(result.status).toBe("ready");
    expect(result.xlsxResult?.filename).toBe("Ledger-tables.xlsx");
    expect(result.xlsxResult?.blob.type).toBe(XLSX_MIME_TYPE);

    const bytes = new Uint8Array(await result.xlsxResult!.blob.arrayBuffer());
    const wb = XLSX.read(bytes, { type: "array" });

    expect(wb.SheetNames).toContain("P1-2 Table 1");
    expect(wb.SheetNames).toContain("Other Text");
    expect(wb.SheetNames).toContain("Summary");

    const tableSheet = wb.Sheets["P1-2 Table 1"];
    expect(tableSheet["A2"].v).toBe("00123");
    expect(tableSheet["A2"].t).toBe("s");
    expect(tableSheet["B2"].v).toBe("=SUM(A1:A2)");
    expect(tableSheet["B2"].t).toBe("s");
    expect(tableSheet["B2"].f).toBeUndefined();
    expect(tableSheet["C2"].v).toBe(1500);
    expect(tableSheet["B3"].v).toBe("বাংলা");
  });

  it("detects scanned/image-only PDFs, explains OCR is not guaranteed, and cleans up OCR resources", async () => {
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
              return { text: "Scanned Row", confidence: 80, words: [] };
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

    const scanned = await convertPdfBytesToSheetJsExcel(
      pdfBytes,
      "scan.pdf",
      { enableOcrFallback: false },
      scannedBackend
    );
    expect(scanned.status).toBe("scanned_needs_ocr");
    expect(scanned.xlsxResult).toBeNull();
    await expect(
      buildSheetJsResultFromExtraction(scanned.extraction)
    ).rejects.toThrow("OCR is not guaranteed");

    const ocrRes = await convertPdfBytesToSheetJsExcel(
      pdfBytes,
      "scan.pdf",
      { enableOcrFallback: true },
      scannedBackend
    );
    expect(ocrRes.status).toBe("ready");
    expect(terminateSpy).toHaveBeenCalledTimes(1);
    expect(releaseSpy).toHaveBeenCalled();
  });

  it("rejects empty, invalid, and encrypted PDFs", async () => {
    await expect(
      convertPdfBytesToSheetJsExcel(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToSheetJsExcel(
        new TextEncoder().encode("INVALID"),
        "bad.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToSheetJsExcel(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf"
      )
    ).rejects.toThrow(ProcessingError);
  });
});


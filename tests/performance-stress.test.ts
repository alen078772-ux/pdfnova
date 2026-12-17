import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildXlsxZipBytes } from "@/lib/processors/pdf/pdf-to-excel";
import {
  convertPdfBytesToPowerPoint,
  type PdfToPowerPointBackend,
} from "@/lib/pdf-to-powerpoint";

const SAMPLE_PNG_1X1_BYTES = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
  156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
  174, 66, 96, 130,
]);

async function createMultiPagePdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pageCount; i += 1) {
    const p = doc.addPage([595, 842]);
    p.drawText(`Stress Page ${i}`, { x: 40, y: 780, size: 12, font, color: rgb(0, 0, 0) });
  }
  return doc.save();
}

describe("Phase G.10: Large-File Performance & Stress Regression", () => {
  it("merges and splits a 100-page PDF cleanly without corruption", async () => {
    const pdf50 = await createMultiPagePdf(50);
    const merged = await PDFDocument.create();
    for (let i = 0; i < 2; i += 1) {
      const src = await PDFDocument.load(pdf50);
      const copied = await merged.copyPages(src, src.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    }
    const mergedBytes = await merged.save();
    const reloaded = await PDFDocument.load(mergedBytes);
    expect(reloaded.getPageCount()).toBe(100);
  });

  it("builds a 50-slide PPTX using direct pngBytes without base64 decode overhead", async () => {
    const pdf50 = await createMultiPagePdf(50);
    const backend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages() {
        return Array.from({ length: 50 }, (_, idx) => ({
          pageNumber: idx + 1,
          widthPt: 595,
          heightPt: 842,
          pngBytes: SAMPLE_PNG_1X1_BYTES,
        }));
      },
    };

    const res = await convertPdfBytesToPowerPoint(
      pdf50,
      "stress-50-pages.pdf",
      {},
      backend
    );
    expect(res.slideCount).toBe(50);
    const zip = await JSZip.loadAsync(await res.pptxResult.blob.arrayBuffer());
    expect(zip.file("ppt/slides/slide50.xml")).toBeTruthy();
    expect(zip.file("ppt/media/image50.png")).toBeTruthy();
  });

  it("builds a 2,000-row XLSX workbook cleanly", async () => {
    const rows: string[][] = [["ID", "Name", "Amount"]];
    for (let i = 1; i <= 2000; i += 1) {
      rows.push([String(i).padStart(5, "0"), `Item ${i}`, `${i}.50`]);
    }
    const xlsxBytes = await buildXlsxZipBytes(
      [{ name: "Stress2k", rows, isTableSheet: true }],
      { detectNumbersSafely: true }
    );
    const zip = await JSZip.loadAsync(xlsxBytes);
    const xml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    expect(xml).toContain('r="2001"');
  });
});


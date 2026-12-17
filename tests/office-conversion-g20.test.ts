import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  convertPdfBytesToWord,
  reconstructBlocksFromItems,
  type PdfToWordBackend,
} from "@/lib/processors/pdf/pdf-to-word";
import {
  buildCsvFromRows,
  buildWorkbookFromExtraction,
  detectTablesAndTextOnPage,
  extractPdfToExcelData,
  isSafeNumericCell,
  parseSafeNumericValue,
} from "@/lib/processors/pdf/pdf-to-excel";
import {
  convertPdfBytesToPowerPoint,
  extractSlideTextElements,
  type PdfToPowerPointBackend,
} from "@/lib/pdf-to-powerpoint";
import {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  convertDocxBytesToPdf,
  validateAndParseDocxBytes,
} from "@/lib/processors/pdf/word-to-pdf";
import {
  DEFAULT_EXCEL_TO_PDF_OPTIONS,
  convertExcelBytesToPdf,
  formatExcelNumber,
  paginateWorkbookSheets,
  validateAndParseExcelBytes,
} from "@/lib/processors/pdf/excel-to-pdf";
import {
  convertPptxBytesToPdf,
  validateAndParsePptxBytes,
} from "@/lib/powerpoint-to-pdf";
import { createDeterministicTextBackend } from "@/lib/processors/pdf/html-to-pdf";
import { resolvePageDimensionsPt } from "@/lib/processors/pdf/html-to-pdf";

const ONE_BY_ONE_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0,
  0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120, 156,
  99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66,
  96, 130,
]);

async function createBlankPdfBytes(pageCount = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe("Phase G.20: Advanced Office Conversion Quality", () => {
  describe("PDF to Word", () => {
    it("reconstructs bold headings, list items, Unicode NFC text, and column-aligned tables with empty middle cells", () => {
      const items = [
        // Bold heading at median height
        { text: "কাগজকিট", x: 50, y: 760, width: 60, height: 12, fontName: "NotoSans-Bold" },
        { text: "Report", x: 115, y: 760, width: 45, height: 12, fontName: "NotoSans-Bold" },
        // List items
        { text: "• First bullet point", x: 50, y: 730, width: 120, height: 11, fontName: "NotoSans" },
        { text: "• Second bullet point", x: 50, y: 714, width: 130, height: 11, fontName: "NotoSans" },
        // Table with 3 columns where row 2 has an empty middle cell
        { text: "Item", x: 50, y: 670, width: 30, height: 11, fontName: "NotoSans-Bold" },
        { text: "Category", x: 200, y: 670, width: 50, height: 11, fontName: "NotoSans-Bold" },
        { text: "Amount", x: 380, y: 670, width: 45, height: 11, fontName: "NotoSans-Bold" },
        { text: "Notebook", x: 50, y: 650, width: 55, height: 11, fontName: "NotoSans" },
        { text: "120", x: 380, y: 650, width: 25, height: 11, fontName: "NotoSans" },
      ];

      const blocks = reconstructBlocksFromItems(items);
      expect(blocks[0]).toEqual({ kind: "heading", level: 2, text: "কাগজকিট Report" });
      expect(blocks[1]).toEqual({ kind: "paragraph", text: "• First bullet point" });
      expect(blocks[2]).toEqual({ kind: "paragraph", text: "• Second bullet point" });
      expect(blocks[3]).toEqual({
        kind: "table",
        rows: [
          ["Item", "Category", "Amount"],
          ["Notebook", "", "120"],
        ],
      });
    });

    it("preserves multi-page breaks and table header shading in generated DOCX", async () => {
      const pdfBytes = await createBlankPdfBytes(2);
      const mockBackend: PdfToWordBackend = {
        async extractPageItems() {
          return {
            totalPages: 2,
            pages: [
              {
                pageNumber: 1,
                items: [
                  { text: "Col A", x: 40, y: 700, width: 35, height: 11 },
                  { text: "Col B", x: 200, y: 700, width: 35, height: 11 },
                  { text: "Val 1", x: 40, y: 680, width: 35, height: 11 },
                  { text: "Val 2", x: 200, y: 680, width: 35, height: 11 },
                ],
              },
              {
                pageNumber: 2,
                items: [{ text: "Page Two বাংলা", x: 40, y: 700, width: 90, height: 12 }],
              },
            ],
          };
        },
      };

      const result = await convertPdfBytesToWord(
        pdfBytes,
        "multi-page.pdf",
        { includePageBreaks: true },
        mockBackend
      );

      const zip = await JSZip.loadAsync(await result.docxResult.blob.arrayBuffer());
      const docXml = await zip.file("word/document.xml")!.async("string");
      expect(docXml).toContain('<w:br w:type="page"/>');
      expect(docXml).toContain('w:fill="F1F5F9"');
      expect(docXml).toContain("Page Two বাংলা");
    });
  });

  describe("PDF to Excel", () => {
    it("separates distinct tables on the same page with different column layouts or large vertical gaps", () => {
      const items = [
        // Table 1 (2 columns)
        { text: "Metric", x: 40, y: 760, width: 40, height: 11 },
        { text: "Value", x: 220, y: 760, width: 35, height: 11 },
        { text: "Total", x: 40, y: 742, width: 35, height: 11 },
        { text: "100", x: 220, y: 742, width: 25, height: 11 },
        // Large vertical gap (> 38pt) before Table 2 (4 columns)
        { text: "ID", x: 40, y: 650, width: 15, height: 11 },
        { text: "Name", x: 120, y: 650, width: 35, height: 11 },
        { text: "Date", x: 260, y: 650, width: 30, height: 11 },
        { text: "Net", x: 400, y: 650, width: 25, height: 11 },
        { text: "001", x: 40, y: 632, width: 20, height: 11 },
        { text: "রহিম", x: 120, y: 632, width: 30, height: 11 },
        { text: "2026-12-17", x: 260, y: 632, width: 65, height: 11 },
        { text: "-1,250.50", x: 400, y: 632, width: 55, height: 11 },
      ];

      const { tables } = detectTablesAndTextOnPage(items, 1);
      expect(tables).toHaveLength(2);
      expect(tables[0].columnCount).toBe(2);
      expect(tables[1].columnCount).toBe(4);
      expect(tables[1].rows[1]).toEqual(["001", "রহিম", "2026-12-17", "-1,250.50"]);
    });

    it("handles negative, comma-grouped, leading-zero, date, and formula-injection values safely in XLSX and CSV", async () => {
      expect(parseSafeNumericValue("-1,250.50")).toBe("-1250.50");
      expect(parseSafeNumericValue("42.5")).toBe("42.5");
      expect(isSafeNumericCell("00123")).toBe(false);
      expect(isSafeNumericCell("2026-12-17")).toBe(false);
      expect(isSafeNumericCell("=SUM(A1:A2)")).toBe(false);
      expect(isSafeNumericCell("-A1")).toBe(false);

      const csv = buildCsvFromRows([
        ["ID", "Amount", "Note"],
        ["00123", "-1,250.50", "=CMD()"],
      ]);
      expect(csv).toContain('"00123"'.replace(/"/g, ""));
      expect(csv).toContain('"-1,250.50"');
      expect(csv).toContain("'=CMD()");

      const pdfBytes = await createBlankPdfBytes(1);
      const mockBackend: PdfToWordBackend = {
        async extractPageItems() {
          return {
            totalPages: 1,
            pages: [
              {
                pageNumber: 1,
                items: [
                  { text: "Code", x: 40, y: 700, width: 30, height: 11 },
                  { text: "Balance", x: 180, y: 700, width: 45, height: 11 },
                  { text: "007", x: 40, y: 680, width: 25, height: 11 },
                  { text: "-1,250.50", x: 180, y: 680, width: 55, height: 11 },
                ],
              },
            ],
          };
        },
      };

      const extraction = await extractPdfToExcelData(
        pdfBytes,
        "ledger.pdf",
        {},
        mockBackend
      );
      const wb = await buildWorkbookFromExtraction(extraction, {
        detectNumbersSafely: true,
      });
      const zip = await JSZip.loadAsync(await wb.xlsxResult.blob.arrayBuffer());
      const sheetXml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
      expect(sheetXml).toContain('<t xml:space="preserve">007</t>');
      expect(sheetXml).toContain('<c r="B2" s="2" t="n"><v>-1250.50</v></c>');
    });
  });

  describe("PDF to PowerPoint", () => {
    it("extracts positioned text elements and supports editable-text mode + speaker notes across multiple slides", async () => {
      const elements = extractSlideTextElements(
        [
          { text: "Quarterly Review", x: 72, y: 700, width: 180, height: 24, fontName: "Arial-Bold" },
          { text: "বাংলা সারসংক্ষেপ", x: 72, y: 640, width: 140, height: 14 },
        ],
        792
      );
      expect(elements).toHaveLength(2);
      expect(elements[0].bold).toBe(true);
      expect(elements[0].fontSizePt).toBe(24);
      expect(elements[1].text).toBe("বাংলা সারসংক্ষেপ");

      const pdfBytes = await createBlankPdfBytes(2);
      const mockBackend: PdfToPowerPointBackend = {
        async renderPdfToSlideImages() {
          return [
            {
              pageNumber: 1,
              widthPt: 720,
              heightPt: 405,
              pngBytes: ONE_BY_ONE_PNG,
              textElements: elements,
            },
            {
              pageNumber: 2,
              widthPt: 595,
              heightPt: 842,
              pngBytes: ONE_BY_ONE_PNG,
              textElements: [
                { xPt: 40, yPt: 60, wPt: 200, hPt: 20, fontSizePt: 14, text: "Slide 2 Note" },
              ],
            },
          ];
        },
      };

      const res = await convertPdfBytesToPowerPoint(
        pdfBytes,
        "deck.pdf",
        { mode: "editable-text", includeSpeakerNotes: true },
        mockBackend
      );

      expect(res.slideCount).toBe(2);
      expect(res.hasMixedDimensions).toBe(true);
      const zip = await JSZip.loadAsync(await res.pptxResult.blob.arrayBuffer());
      const slide1Xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
      const notes1Xml = await zip.file("ppt/notesSlides/notesSlide1.xml")!.async("string");
      expect(slide1Xml).toContain("<p:sp>");
      expect(slide1Xml).toContain("Quarterly Review");
      expect(notes1Xml).toContain("বাংলা সারসংক্ষেপ");
    });
  });

  describe("Word to PDF", () => {
    it("parses custom outlineLvl headings, split-run table cells, images, and multi-part headers/footers", async () => {
      const zip = new JSZip();
      zip.file(
        "[Content_Types].xml",
        `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>`
      );
      zip.file(
        "word/styles.xml",
        `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="CustomH1"><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`
      );
      zip.file(
        "word/header1.xml",
        `<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>   </w:t></w:r></w:p></w:hdr>`
      );
      zip.file(
        "word/header2.xml",
        `<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Kagoj</w:t></w:r><w:r><w:t>Kit Header</w:t></w:r></w:p></w:hdr>`
      );
      zip.file(
        "word/_rels/document.xml.rels",
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img1.png"/></Relationships>`
      );
      zip.file("word/media/img1.png", ONE_BY_ONE_PNG);
      zip.file(
        "word/document.xml",
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="CustomH1"/></w:pPr><w:r><w:t>বাংলা শিরোনাম</w:t></w:r></w:p><w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p><w:r><w:t>Hel</w:t></w:r><w:r><w:t>lo</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>World</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:drawing><a:blip r:embed="rIdImg1"/></w:drawing></w:r></w:p></w:body></w:document>`
      );

      const docxBytes = await zip.generateAsync({ type: "uint8array" });
      const parsed = await validateAndParseDocxBytes(docxBytes, "test.docx");

      expect(parsed.extractedHeaderText).toBe("KagojKit Header");
      expect(parsed.imageCount).toBe(1);
      expect(parsed.tableCount).toBe(1);
      expect(parsed.blocks[0]).toMatchObject({ type: "heading", level: 1 });
      expect(parsed.blocks[1]).toMatchObject({
        type: "table-row",
        cells: ["Hello", "World"],
        isHeaderRow: true,
      });

      const pdfRes = await convertDocxBytesToPdf(
        docxBytes,
        "test.docx",
        DEFAULT_WORD_TO_PDF_OPTIONS,
        createDeterministicTextBackend()
      );
      const loaded = await PDFDocument.load(await pdfRes.pdfResult.blob.arrayBuffer());
      expect(loaded.getPageCount()).toBe(pdfRes.pageCount);
    });
  });

  describe("Excel to PDF", () => {
    it("respects _xlnm.Print_Area, _xlnm.Print_Titles, pageSetup orientation, and numeric formatting", async () => {
      expect(formatExcelNumber("0.255", 10)).toBe("25.50%");
      expect(formatExcelNumber("1234.5", 4)).toBe("1,234.50");
      expect(formatExcelNumber("-99.5", 7)).toBe("-$99.50");

      const zip = new JSZip();
      zip.file(
        "[Content_Types].xml",
        `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`
      );
      zip.file(
        "xl/_rels/workbook.xml.rels",
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
      );
      zip.file(
        "xl/styles.xml",
        `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0"/><xf numFmtId="10" fontId="0" fillId="0"/></cellXfs></styleSheet>`
      );
      zip.file(
        "xl/workbook.xml",
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'Sales'!$A$1:$B$2</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">'Sales'!$1:$1</definedName></definedNames></workbook>`
      );
      zip.file(
        "xl/worksheets/sheet1.xml",
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Margin</t></is></c><c r="C1" t="inlineStr"><is><t>OutsidePrintArea</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Book</t></is></c><c r="B2" s="1"><v>0.25</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>IgnoredRow</t></is></c></row></sheetData><pageSetup orientation="portrait"/></worksheet>`
      );

      const xlsxBytes = await zip.generateAsync({ type: "uint8array" });
      const parsed = await validateAndParseExcelBytes(xlsxBytes, "sales.xlsx");
      const ws = parsed.worksheets[0];

      expect(ws.pageOrientation).toBe("portrait");
      expect(ws.printArea).toEqual({ startRow: 0, endRow: 1, startCol: 0, endCol: 1 });
      expect(ws.repeatTitleRows).toEqual({ startRow: 0, endRow: 0 });
      expect(ws.cells.get("1:1")?.displayText).toBe("25.00%");
      expect(ws.cells.get("1:1")?.style.alignH).toBe("right");

      const paginated = paginateWorkbookSheets(
        parsed,
        DEFAULT_EXCEL_TO_PDF_OPTIONS,
        resolvePageDimensionsPt("a4", "landscape")
      );
      expect(paginated.pages[0].colIndices).toEqual([0, 1]);
      expect(paginated.pages[0].rowIndices).toEqual([0, 1]);

      const pdfRes = await convertExcelBytesToPdf(xlsxBytes, "sales.xlsx");
      const loaded = await PDFDocument.load(await pdfRes.pdfResult.blob.arrayBuffer());
      expect(loaded.getPageCount()).toBe(1);
    });
  });

  describe("PowerPoint to PDF & Error Handling", () => {
    it("resolves theme schemeClr, placeholder typography, background image, and line breaks", async () => {
      const zip = new JSZip();
      zip.file(
        "[Content_Types].xml",
        `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>`
      );
      zip.file(
        "ppt/theme/theme1.xml",
        `<?xml version="1.0" encoding="UTF-8"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Custom"><a:dk1><a:srgbClr val="112233"/></a:dk1><a:lt1><a:srgbClr val="F8FAFC"/></a:lt1><a:accent1><a:srgbClr val="0EA5E9"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`
      );
      zip.file(
        "ppt/_rels/presentation.xml.rels",
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`
      );
      zip.file(
        "ppt/presentation.xml",
        `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`
      );
      zip.file(
        "ppt/slides/_rels/slide1.xml.rels",
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdBg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/bg.png"/></Relationships>`
      );
      zip.file("ppt/media/bg.png", ONE_BY_ONE_PNG);
      zip.file(
        "ppt/slides/slide1.xml",
        `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:bg><p:bgPr><a:blipFill><a:blip r:embed="rIdBg"/></a:blipFill></p:bgPr></p:bg><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9144000" cy="1270000"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:rPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr><a:t>স্বাগতম</a:t></a:r><a:br/><a:fld><a:t>2026</a:t></a:fld></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
      );

      const pptxBytes = await zip.generateAsync({ type: "uint8array" });
      const parsed = await validateAndParsePptxBytes(pptxBytes, "deck.pptx");

      expect(parsed.slides[0].backgroundColor).toBe("#f8fafc");
      expect(parsed.slides[0].backgroundImageDataUrl).toContain("data:image/png;base64,");
      const titleShape = parsed.slides[0].elements[0];
      expect(titleShape.kind).toBe("shape");
      if (titleShape.kind === "shape") {
        expect(titleShape.paragraphs[0].runs[0].fontSizePt).toBe(32);
        expect(titleShape.paragraphs[0].runs[0].bold).toBe(true);
        expect(titleShape.paragraphs[0].runs[0].color).toBe("#0ea5e9");
        expect(titleShape.paragraphs[0].runs.map((r) => r.text).join("")).toBe(
          "স্বাগতম\n2026"
        );
      }

      const pdfRes = await convertPptxBytesToPdf(pptxBytes, "deck.pptx");
      const loaded = await PDFDocument.load(await pdfRes.pdfResult.blob.arrayBuffer());
      expect(loaded.getPageCount()).toBe(1);
    });

    it("rejects empty and corrupted inputs cleanly across Office converters", async () => {
      const empty = new Uint8Array(0);
      const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

      await expect(convertPdfBytesToWord(empty, "empty.pdf")).rejects.toThrow();
      await expect(extractPdfToExcelData(garbage, "bad.pdf")).rejects.toThrow();
      await expect(convertPdfBytesToPowerPoint(empty, "empty.pdf")).rejects.toThrow();
      await expect(validateAndParseDocxBytes(garbage, "bad.docx")).rejects.toThrow();
      await expect(validateAndParseExcelBytes(empty, "empty.xlsx")).rejects.toThrow();
      await expect(validateAndParsePptxBytes(garbage, "bad.pptx")).rejects.toThrow();
    });
  });
});


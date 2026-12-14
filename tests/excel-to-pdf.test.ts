import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  DEFAULT_EXCEL_TO_PDF_OPTIONS,
  MAX_XLSX_ENTRY_COUNT,
  colLettersToIndex,
  convertExcelBytesToPdf,
  createDeterministicSpreadsheetBackend,
  formatExcelSerialDate,
  paginateWorkbookSheets,
  parseCellRef,
  validateAndParseExcelBytes,
} from "@/lib/processors/pdf/excel-to-pdf";
import { resolvePageDimensionsPt } from "@/lib/processors/pdf/html-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function buildSampleXlsxBytes(options?: {
  includeMacro?: boolean;
  includeExternalRel?: boolean;
  wideColumns?: number;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  const extRel = options?.includeExternalRel
    ? `<Relationship Id="rIdExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="https://evil.example.com" TargetMode="External"/>`
    : "";

  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  ${extRel}
</Relationships>`
  );

  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Summary &amp; Data" sheetId="1" r:id="rId1"/>
    <sheet name="EmptySheet" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`
  );

  zip.file(
    "xl/sharedStrings.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">
  <si><t>Quarterly Report (বাংলা &amp; हिन्दी)</t></si>
  <si><t>00123</t></si>
  <si><t>Hidden Row Text</t></si>
</sst>`
  );

  zip.file(
    "xl/styles.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><i/><sz val="12"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0"/>
    <xf numFmtId="0" fontId="1" fillId="1"><alignment horizontal="center"/></xf>
    <xf numFmtId="14" fontId="0" fillId="0"/>
  </cellXfs>
</styleSheet>`
  );

  let sheet1Rows = `
    <row r="1" ht="24"><c r="A1" t="s" s="1"><v>0</v></c></row>
    <row r="2">
      <c r="A2" t="s"><v>1</v></c>
      <c r="B2" s="2"><v>45658</v></c>
      <c r="C2"><f>1+1</f><v>2</v></c>
      <c r="D2"><f>SUM(A1:A2)</f></c>
    </row>
    <row r="3" hidden="1"><c r="A3" t="s"><v>2</v></c></row>
  `;

  if (options?.wideColumns) {
    const wideCells = Array.from(
      { length: options.wideColumns },
      (_, idx) => `<c r="A1" t="inlineStr"><is><t>Col${idx + 1}</t></is></c>`
    );
    // Use proper col letters
    const cellsXml = wideCells
      .map((_, idx) => {
        const letter =
          idx < 26
            ? String.fromCharCode(65 + idx)
            : `A${String.fromCharCode(65 + (idx - 26))}`;
        return `<c r="${letter}4" t="inlineStr"><is><t>WideValue${idx + 1}</t></is></c>`;
      })
      .join("");
    sheet1Rows += `<row r="4">${cellsXml}</row>`;
  }

  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols><col min="1" max="1" width="22"/><col min="5" max="5" width="12" hidden="1"/></cols>
  <sheetData>${sheet1Rows}</sheetData>
  <mergeCells><mergeCell ref="A1:D1"/></mergeCells>
</worksheet>`
  );

  zip.file(
    "xl/worksheets/sheet2.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`
  );

  if (options?.includeMacro) {
    zip.file("xl/vbaProject.bin", new Uint8Array([1, 2, 3]));
  }

  return zip.generateAsync({ type: "uint8array" });
}

describe("Excel to PDF (XLSX) processor", () => {
  it("parses cell references, serial dates, styles, merged cells, Unicode, formulas, and hidden rows", async () => {
    expect(colLettersToIndex("A")).toBe(0);
    expect(colLettersToIndex("AA")).toBe(26);
    expect(parseCellRef("C12")).toEqual({ row: 11, col: 2 });
    expect(formatExcelSerialDate(45658)).toBe("2025-01-01");

    const xlsxBytes = await buildSampleXlsxBytes({
      includeMacro: true,
      includeExternalRel: true,
    });
    const wb = await validateAndParseExcelBytes(xlsxBytes, "test.xlsx");

    expect(wb.worksheets).toHaveLength(2);
    expect(wb.worksheets[0].name).toBe("Summary & Data");
    expect(wb.worksheets[0].mergedRanges).toEqual([
      { startRow: 0, endRow: 0, startCol: 0, endCol: 3 },
    ]);
    expect(wb.worksheets[0].cells.get("0:0")?.displayText).toBe(
      "Quarterly Report (বাংলা & हिन्दी)"
    );
    expect(wb.worksheets[0].cells.get("0:0")?.style.bold).toBe(true);
    expect(wb.worksheets[0].cells.get("1:0")?.displayText).toBe("00123");
    expect(wb.worksheets[0].cells.get("1:1")?.displayText).toBe("2025-01-01");
    expect(wb.worksheets[0].cells.get("1:2")?.displayText).toBe("2");
    expect(wb.worksheets[0].cells.get("1:3")?.displayText).toBe("=SUM(A1:A2)");
    expect(wb.worksheets[0].hiddenRows.has(2)).toBe(true);
    expect(wb.worksheets[1].isEmpty).toBe(true);
    expect(wb.warnings.some((w) => w.includes("VBA macros"))).toBe(true);
    expect(wb.warnings.some((w) => w.includes("external workbook"))).toBe(true);
  });

  it("renders multi-sheet PDFs with %PDF- signature, warns on wide/empty sheets, and supports actual-size tiling", async () => {
    const wideBytes = await buildSampleXlsxBytes({ wideColumns: 18 });
    const res = await convertExcelBytesToPdf(
      wideBytes,
      "WideReport.xlsx",
      {
        ...DEFAULT_EXCEL_TO_PDF_OPTIONS,
        pageSize: "a4",
        orientation: "portrait",
        scaling: "fit-to-width",
      },
      createDeterministicSpreadsheetBackend()
    );

    expect(res.pdfResult.filename).toBe("WideReport-converted.pdf");
    expect(res.renderedSheetsCount).toBe(2);
    expect(res.pageCount).toBeGreaterThanOrEqual(2);
    expect(res.warnings.some((w) => w.includes("very wide"))).toBe(true);
    expect(res.warnings.some((w) => w.includes("is empty"))).toBe(true);

    const pdfBytes = new Uint8Array(await res.pdfResult.blob.arrayBuffer());
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(res.pageCount);

    // Test actual-size column tiling splits wide sheet horizontally
    const parsedWide = await validateAndParseExcelBytes(wideBytes, "Wide.xlsx");
    const tiled = paginateWorkbookSheets(
      parsedWide,
      { ...DEFAULT_EXCEL_TO_PDF_OPTIONS, scaling: "actual-size", orientation: "portrait" },
      resolvePageDimensionsPt("a4", "portrait")
    );
    expect(tiled.pages.length).toBeGreaterThan(2);
  });

  it("parses legacy binary .xls workbooks via SheetJS, paginates long tables with repeating headers, and supports cancellation", async () => {
    const wb = XLSX.utils.book_new();
    const longRows: Array<Array<string | number>> = [["ID", "Name", "Amount"]];
    for (let i = 1; i <= 65; i += 1) {
      longRows.push([`00${i}`, `Item ${i}`, i * 10]);
    }
    const ws = XLSX.utils.aoa_to_sheet(longRows);
    XLSX.utils.book_append_sheet(wb, ws, "LongXlsSheet");
    const xlsArr = XLSX.write(wb, { bookType: "xls", type: "array" }) as ArrayBuffer | Uint8Array;
    const xlsBytes = xlsArr instanceof Uint8Array ? xlsArr : new Uint8Array(xlsArr);

    const parsed = await validateAndParseExcelBytes(xlsBytes, "legacy.xls");
    expect(parsed.worksheets).toHaveLength(1);
    expect(parsed.worksheets[0].name).toBe("LongXlsSheet");
    expect(parsed.worksheets[0].rowCount).toBe(66);

    const res = await convertExcelBytesToPdf(
      xlsBytes,
      "legacy.xls",
      {
        ...DEFAULT_EXCEL_TO_PDF_OPTIONS,
        pageSize: "a4",
        orientation: "portrait",
        repeatHeaderRow: true,
      },
      createDeterministicSpreadsheetBackend()
    );
    expect(res.pageCount).toBeGreaterThan(1);
    const pdfDoc = await PDFDocument.load(
      new Uint8Array(await res.pdfResult.blob.arrayBuffer())
    );
    expect(pdfDoc.getPageCount()).toBe(res.pageCount);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertExcelBytesToPdf(
        xlsBytes,
        "legacy.xls",
        { ...DEFAULT_EXCEL_TO_PDF_OPTIONS, signal: controller.signal },
        createDeterministicSpreadsheetBackend()
      )
    ).rejects.toThrow("cancelled");
  });

  it("explicitly rejects corrupted .xls, encrypted OLE2 .xlsx, malformed files, and ZIP bombs", async () => {
    const ole2Header = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(
      validateAndParseExcelBytes(ole2Header, "corrupt.xls")
    ).rejects.toThrow(ProcessingError);

    await expect(
      validateAndParseExcelBytes(ole2Header, "encrypted.xlsx")
    ).rejects.toThrow("encrypted");

    await expect(
      validateAndParseExcelBytes(new Uint8Array(0), "empty.xlsx")
    ).rejects.toThrow(ProcessingError);

    await expect(
      validateAndParseExcelBytes(new TextEncoder().encode("NOT A ZIP"), "bad.xlsx")
    ).rejects.toThrow(ProcessingError);

    const bombZip = new JSZip();
    for (let i = 0; i <= MAX_XLSX_ENTRY_COUNT; i += 1) {
      bombZip.file(`e${i}.xml`, "<x/>");
    }
    await expect(
      validateAndParseExcelBytes(
        await bombZip.generateAsync({ type: "uint8array" }),
        "bomb.xlsx"
      )
    ).rejects.toThrow(ProcessingError);
  });
});


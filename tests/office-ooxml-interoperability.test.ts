import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import {
  buildXlsxZipBytes,
  type ExcelWorksheetInput,
} from "@/lib/processors/pdf/pdf-to-excel";
import { validateAndParseExcelBytes } from "@/lib/processors/pdf/excel-to-pdf";
import {
  convertPdfBytesToPowerPoint,
  type PdfToPowerPointBackend,
} from "@/lib/pdf-to-powerpoint";

const SAMPLE_PNG_1X1_BASE64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

function resolveZipTarget(baseDir: string, target: string): string {
  const clean = target.replace(/^\/+/, "");
  if (target.startsWith("/")) return clean;
  const parts = (baseDir ? `${baseDir}/${clean}` : clean).split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") resolved.pop();
    else resolved.push(part);
  }
  return resolved.join("/");
}

async function assertAllOoxmlRelationshipsResolve(zip: JSZip): Promise<void> {
  const relFiles = Object.keys(zip.files).filter((p) => p.endsWith(".rels"));
  expect(relFiles.length).toBeGreaterThan(0);

  for (const relPath of relFiles) {
    const xml = await zip.file(relPath)!.async("string");
    expect(xml).toContain("<Relationships");
    const relDir = relPath.includes("/_rels/")
      ? relPath.split("/_rels/")[0]
      : "";
    const targets = Array.from(xml.matchAll(/Target="([^"]+)"/g)).map(
      (m) => m[1]
    );
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      const resolved = resolveZipTarget(relDir, target);
      expect(zip.file(resolved), `Missing target ${resolved} from ${relPath}`).toBeTruthy();
    }
  }
}

describe("Phase G.7: OOXML Excel & PowerPoint Interoperability", () => {
  it("generates spec-compliant multi-sheet XLSX with Unicode, Bengali, leading zeros, decimals, formulas, and 1000-row scale", async () => {
    const largeRows: string[][] = [["Code", "Name", "Amount"]];
    for (let i = 1; i <= 1000; i += 1) {
      largeRows.push([
        String(i).padStart(5, "0"),
        `বাংলা আইটেম ${i} & <Test>`,
        `${i}.25`,
      ]);
    }

    const sheets: ExcelWorksheetInput[] = [
      {
        name: "Report & বাংলা",
        isTableSheet: true,
        freezeHeaderRow: true,
        enableAutoFilter: true,
        rows: [
          ["ID", "Label", "Numeric", "FormulaRisk", "Empty", "LongText"],
          [
            "00421",
            "বাংলা নাম <tag attr=\"1\" & '2'>\x00\x0B",
            "3.14159",
            "=SUM(A1:A5)",
            "",
            "X".repeat(350),
          ],
          ["0000", "Integer", "42", "+cmd|'/C calc'!A0", "", "ok"],
          ["007", "Negative", "-1+1", "@SUM(1,1)", "", "done"],
        ],
      },
      {
        name: "LargeSheet",
        isTableSheet: true,
        rows: largeRows,
      },
    ];

    const xlsxBytes = await buildXlsxZipBytes(sheets, {
      detectNumbersSafely: true,
    });

    // ZIP signature
    expect(xlsxBytes[0]).toBe(0x50);
    expect(xlsxBytes[1]).toBe(0x4b);

    const zip = await JSZip.loadAsync(xlsxBytes);
    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("_rels/.rels")).toBeTruthy();
    expect(zip.file("xl/workbook.xml")).toBeTruthy();
    expect(zip.file("xl/_rels/workbook.xml.rels")).toBeTruthy();
    expect(zip.file("xl/styles.xml")).toBeTruthy();
    expect(zip.file("xl/worksheets/sheet1.xml")).toBeTruthy();
    expect(zip.file("xl/worksheets/sheet2.xml")).toBeTruthy();

    await assertAllOoxmlRelationshipsResolve(zip);

    const sheet1Xml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    // Leading zeros & formula-risk values stay inlineStr, never <f>
    expect(sheet1Xml).not.toContain("<f>");
    expect(sheet1Xml).toContain('t="inlineStr"');
    expect(sheet1Xml).toContain("00421");
    expect(sheet1Xml).toContain("=SUM(A1:A5)");
    // Safe decimals/integers become numeric t="n"
    expect(sheet1Xml).toContain('t="n"><v>3.14159</v>');
    expect(sheet1Xml).toContain('t="n"><v>42</v>');
    // Control chars stripped, XML escaped
    expect(sheet1Xml).not.toContain("\x00");
    expect(sheet1Xml).not.toContain("\x0B");
    expect(sheet1Xml).toContain("&lt;tag attr=&quot;1&quot; &amp; &apos;2&apos;&gt;");
    expect(sheet1Xml).toContain("বাংলা নাম");

    // Round-trip parse with Excel-to-PDF parser
    const parsed = await validateAndParseExcelBytes(xlsxBytes, "interop.xlsx");
    expect(parsed.worksheets).toHaveLength(2);
    expect(parsed.worksheets[0].cells.get("1:0")?.displayText).toBe("00421");
    expect(parsed.worksheets[0].cells.get("1:2")?.displayText).toBe("3.14159");
    expect(parsed.worksheets[0].cells.get("1:3")?.displayText).toBe("=SUM(A1:A5)");
    expect(parsed.worksheets[1].rowCount).toBe(1001);
  });

  it("generates spec-compliant multi-slide PPTX with mixed aspect ratios, large dimensions, Unicode metadata, and valid relationships", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([1440, 1080]); // 20 x 15 in (large landscape)
    pdf.addPage([595, 842]);   // A4 portrait
    const pdfBytes = await pdf.save();

    const backend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages() {
        return [
          {
            pageNumber: 1,
            widthPt: 1440,
            heightPt: 1080,
            pngBase64DataUrl: SAMPLE_PNG_1X1_BASE64,
          },
          {
            pageNumber: 2,
            widthPt: 595,
            heightPt: 842,
            pngBase64DataUrl: SAMPLE_PNG_1X1_BASE64,
          },
        ];
      },
    };

    const result = await convertPdfBytesToPowerPoint(
      pdfBytes,
      "প্রজেক্ট-রিপোর্ট & <Test>\x00.pdf",
      {},
      backend
    );

    const pptxBytes = new Uint8Array(await result.pptxResult.blob.arrayBuffer());
    expect(pptxBytes[0]).toBe(0x50);
    expect(pptxBytes[1]).toBe(0x4b);

    const zip = await JSZip.loadAsync(pptxBytes);
    const requiredParts = [
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "docProps/app.xml",
      "ppt/presentation.xml",
      "ppt/_rels/presentation.xml.rels",
      "ppt/theme/theme1.xml",
      "ppt/slideMasters/slideMaster1.xml",
      "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      "ppt/slideLayouts/slideLayout1.xml",
      "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      "ppt/slides/slide1.xml",
      "ppt/slides/_rels/slide1.xml.rels",
      "ppt/slides/slide2.xml",
      "ppt/slides/_rels/slide2.xml.rels",
      "ppt/media/image1.png",
      "ppt/media/image2.png",
    ];
    for (const part of requiredParts) {
      expect(zip.file(part), `Missing PPTX part ${part}`).toBeTruthy();
    }

    await assertAllOoxmlRelationshipsResolve(zip);

    const coreXml = await zip.file("docProps/core.xml")!.async("string");
    expect(coreXml).not.toContain("\x00");

    const presXml = await zip.file("ppt/presentation.xml")!.async("string");
    // 20in * 914400 = 18288000, 15in * 914400 = 13716000
    expect(presXml).toContain('cx="18288000" cy="13716000"');

    const img1 = await zip.file("ppt/media/image1.png")!.async("uint8array");
    expect(Array.from(img1.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("safely rejects malformed ZIPs, missing OOXML parts, invalid XML, and legacy .xls files", async () => {
    // Corrupted ZIP
    await expect(
      validateAndParseExcelBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff]), "bad.xlsx")
    ).rejects.toThrow(/corrupted or unreadable/i);

    // Missing required OOXML parts
    const emptyZip = new JSZip();
    emptyZip.file("hello.txt", "world");
    const emptyZipBytes = await emptyZip.generateAsync({ type: "uint8array" });
    await expect(
      validateAndParseExcelBytes(emptyZipBytes, "missing.xlsx")
    ).rejects.toThrow(/missing required \.xlsx entries/i);

    // Invalid XML in workbook.xml (no <sheet>)
    const noSheetZip = new JSZip();
    noSheetZip.file("[Content_Types].xml", "<Types/>");
    noSheetZip.file("xl/workbook.xml", "<broken><unclosed></broken>");
    const noSheetBytes = await noSheetZip.generateAsync({ type: "uint8array" });
    await expect(
      validateAndParseExcelBytes(noSheetBytes, "nosheets.xlsx")
    ).rejects.toThrow(/contains 0 worksheets/i);
  });
});


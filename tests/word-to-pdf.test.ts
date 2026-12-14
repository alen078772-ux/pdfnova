import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { createDeterministicTextBackend } from "@/lib/processors/pdf/html-to-pdf";
import {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  MAX_DOCX_ENTRY_COUNT,
  convertDocxBytesToPdf,
  validateAndParseDocxBytes,
} from "@/lib/processors/pdf/word-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function buildSampleDocxBytes(options?: {
  bodyXml?: string;
  includeImage?: boolean;
  includeMacro?: boolean;
  includeExternalRel?: boolean;
}): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  let extraRels = "";
  if (options?.includeImage) {
    extraRels += `<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img1.png"/>`;
    zip.file(
      "word/media/img1.png",
      Uint8Array.from([
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0,
        1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68,
        65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0,
        0, 73, 69, 78, 68, 174, 66, 96, 130,
      ])
    );
  }
  if (options?.includeExternalRel) {
    extraRels += `<Relationship Id="rIdExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://evil.example.com" TargetMode="External"/>`;
  }
  if (options?.includeMacro) {
    zip.file("word/vbaProject.bin", new Uint8Array([1, 2, 3, 4]));
  }

  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${extraRels}</Relationships>`
  );

  zip.file(
    "word/numbering.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
  );

  zip.file(
    "word/header1.xml",
    `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>DOCX Header</w:t></w:r></w:p></w:hdr>`
  );
  zip.file(
    "word/footer1.xml",
    `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>DOCX Footer</w:t></w:r></w:p></w:ftr>`
  );

  const defaultBody = `
    <w:p><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="center"/></w:pPr><w:r><w:t>KagojKit DOCX Title</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/><w:i/><w:u w:val="single"/><w:color w:val="1D4ED8"/></w:rPr><w:t>বাংলা এবং हिन्दी ইউনিকোড</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First numbered item</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>Col A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Col B</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>Val 1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Val 2</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:br w:type="page"/></w:r><w:r><w:t>Second Page Content</w:t></w:r></w:p>
    ${options?.includeImage ? '<w:p><w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rIdImg1"/></w:drawing></w:r></w:p>' : ""}
  `;

  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${options?.bodyXml ?? defaultBody}</w:body>
</w:document>`
  );

  return zip.generateAsync({ type: "uint8array" });
}

describe("Word to PDF (DOCX) processor", () => {
  it("parses headings, Unicode (Bengali/Hindi), lists, tables, images, headers/footers, and blocks macros/external rels", async () => {
    const docxBytes = await buildSampleDocxBytes({
      includeImage: true,
      includeMacro: true,
      includeExternalRel: true,
    });

    const parsed = await validateAndParseDocxBytes(docxBytes, "sample.docx");
    expect(parsed.extractedHeaderText).toBe("DOCX Header");
    expect(parsed.extractedFooterText).toBe("DOCX Footer");
    expect(parsed.tableCount).toBe(1);
    expect(parsed.listCount).toBe(1);
    expect(parsed.imageCount).toBe(1);
    expect(parsed.previewHtml).toContain("KagojKit DOCX Title");
    expect(parsed.previewHtml).toContain("বাংলা এবং हिन्दी ইউনিকোড");
    expect(parsed.warnings.some((w) => w.includes("VBA macros"))).toBe(true);
    expect(parsed.warnings.some((w) => w.includes("external relationship"))).toBe(
      true
    );
  });

  it("generates a valid multi-page PDF with %PDF- signature and configured Letter landscape dimensions", async () => {
    const docxBytes = await buildSampleDocxBytes({ includeImage: true });
    const result = await convertDocxBytesToPdf(
      docxBytes,
      "Report.docx",
      {
        ...DEFAULT_WORD_TO_PDF_OPTIONS,
        pageSize: "letter",
        orientation: "landscape",
      },
      createDeterministicTextBackend()
    );

    expect(result.pdfResult.filename).toBe("Report-converted.pdf");
    expect(result.pageCount).toBe(2);

    const bytes = new Uint8Array(await result.pdfResult.blob.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const pdfDoc = await PDFDocument.load(bytes);
    expect(pdfDoc.getPageCount()).toBe(2);
    const size = pdfDoc.getPage(0).getSize();
    expect(size.width).toBeCloseTo(792, 1);
    expect(size.height).toBeCloseTo(612, 1);
  });

  it("rejects empty, non-ZIP, malformed DOCX, and excessive entry count (ZIP bomb guard)", async () => {
    await expect(
      validateAndParseDocxBytes(new Uint8Array(0), "empty.docx")
    ).rejects.toThrow(ProcessingError);

    await expect(
      validateAndParseDocxBytes(
        new TextEncoder().encode("NOT A ZIP"),
        "bad.docx"
      )
    ).rejects.toThrow(ProcessingError);

    const missingDocZip = new JSZip();
    missingDocZip.file("[Content_Types].xml", "<Types/>");
    await expect(
      validateAndParseDocxBytes(
        await missingDocZip.generateAsync({ type: "uint8array" }),
        "incomplete.docx"
      )
    ).rejects.toThrow(ProcessingError);

    const bombCountZip = new JSZip();
    for (let i = 0; i <= MAX_DOCX_ENTRY_COUNT; i += 1) {
      bombCountZip.file(`entry-${i}.txt`, "x");
    }
    await expect(
      validateAndParseDocxBytes(
        await bombCountZip.generateAsync({ type: "uint8array" }),
        "many-entries.docx"
      )
    ).rejects.toThrow(ProcessingError);
  });
});


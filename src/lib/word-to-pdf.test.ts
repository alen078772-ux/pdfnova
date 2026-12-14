import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { createDeterministicTextBackend } from "@/lib/processors/pdf/html-to-pdf";
import {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  convertWordBytesToPdf,
  validateAndParseDocxBytes,
} from "@/lib/word-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function buildSampleDocxBytes(): Promise<Uint8Array> {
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
  zip.file(
    "word/media/img1.png",
    Uint8Array.from([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
      0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84,
      120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69,
      78, 68, 174, 66, 96, 130,
    ])
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img1.png"/>
</Relationships>`
  );
  zip.file(
    "word/numbering.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
  );
  zip.file(
    "word/header1.xml",
    `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>KagojKit Header</w:t></w:r></w:p></w:hdr>`
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>বাংলা শিরোনাম</w:t></w:r></w:p>
    <w:p><w:r><w:t>English &amp; বাংলা paragraph.</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet item</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rIdImg1"/></w:drawing></w:r></w:p>
    <w:p><w:r><w:br w:type="page"/></w:r><w:r><w:t>Second page text</w:t></w:r></w:p>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: "uint8array" });
}

describe("Word to PDF (cancellable wrapper)", () => {
  it("parses headings, paragraphs, lists, tables, images, headers, and Bengali Unicode, and converts to multi-page PDF", async () => {
    const docxBytes = await buildSampleDocxBytes();
    const parsed = await validateAndParseDocxBytes(docxBytes, "Sample.docx");
    expect(parsed.extractedHeaderText).toBe("KagojKit Header");
    expect(parsed.tableCount).toBe(1);
    expect(parsed.listCount).toBe(1);
    expect(parsed.imageCount).toBe(1);
    expect(parsed.previewHtml).toContain("বাংলা শিরোনাম");

    const result = await convertWordBytesToPdf(
      docxBytes,
      "Sample.docx",
      DEFAULT_WORD_TO_PDF_OPTIONS,
      createDeterministicTextBackend()
    );
    expect(result.pageCount).toBe(2);
    expect(result.pdfResult.filename).toBe("Sample-converted.pdf");

    const pdfBytes = new Uint8Array(await result.pdfResult.blob.arrayBuffer());
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(2);
  });

  it("rejects empty, invalid DOCX, and supports AbortController cancellation", async () => {
    await expect(
      convertWordBytesToPdf(new Uint8Array(0), "empty.docx")
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertWordBytesToPdf(new TextEncoder().encode("BAD"), "bad.docx")
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertWordBytesToPdf(
        await buildSampleDocxBytes(),
        "Sample.docx",
        { ...DEFAULT_WORD_TO_PDF_OPTIONS, signal: controller.signal },
        createDeterministicTextBackend()
      )
    ).rejects.toThrow("cancelled");
  });
});


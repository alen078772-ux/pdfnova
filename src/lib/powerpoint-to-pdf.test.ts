import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  MAX_PPTX_ENTRY_COUNT,
  convertPptxBytesToPdf,
  createDeterministicPptxBackend,
  validateAndParsePptxBytes,
} from "@/lib/powerpoint-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function buildSamplePptxBytes(options?: {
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
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );

  const extRel = options?.includeExternalRel
    ? `<Relationship Id="rIdExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://evil.example.com" TargetMode="External"/>`
    : "";

  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
  ${extRel}
</Relationships>`
  );

  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
    <p:sldId id="257" r:id="rId2"/>
  </p:sldIdLst>
  <p:sldSz cx="9144000" cy="5143500"/>
</p:presentation>`
  );

  zip.file(
    "ppt/media/image1.png",
    Uint8Array.from([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1,
      0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84,
      120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69,
      78, 68, 174, 66, 96, 130,
    ])
  );

  zip.file(
    "ppt/slides/_rels/slide1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
</Relationships>`
  );

  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></p:bgPr></p:bg>
    <p:spTree>
      <p:sp>
        <p:spPr><a:xfrm><a:off x="457200" y="457200"/><a:ext cx="8229600" cy="1200000"/></a:xfrm><a:solidFill><a:srgbClr val="EFF6FF"/></a:solidFill></p:spPr>
        <p:txBody><a:p><a:pPr algn="ctr"/><a:r><a:rPr b="1" sz="2800"><a:solidFill><a:srgbClr val="1E3A8A"/></a:solidFill></a:rPr><a:t>KagojKit Slide 1 (বাংলা &amp; हिन्दी)</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:pic>
        <p:spPr><a:xfrm><a:off x="457200" y="2000000"/><a:ext cx="1828800" cy="1828800"/></a:xfrm></p:spPr>
        <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
      </p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`
  );

  zip.file(
    "ppt/slides/slide2.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:graphicFrame>
        <a:xfrm><a:off x="457200" y="457200"/><a:ext cx="8229600" cy="2000000"/></a:xfrm>
        <a:tbl>
          <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Metric</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>Value</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
          <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Slides</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>2</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
        </a:tbl>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`
  );

  if (options?.includeMacro) {
    zip.file("ppt/vbaProject.bin", new Uint8Array([1, 2, 3]));
  }

  return zip.generateAsync({ type: "uint8array" });
}

describe("PowerPoint to PDF (PPTX) converter", () => {
  it("parses multi-slide PPTX dimensions, backgrounds, shapes, Unicode text, images, tables, and blocks macros/external links", async () => {
    const pptxBytes = await buildSamplePptxBytes({
      includeMacro: true,
      includeExternalRel: true,
    });
    const pres = await validateAndParsePptxBytes(pptxBytes, "deck.pptx");

    expect(pres.slideWidthPt).toBeCloseTo(720, 1);
    expect(pres.slideHeightPt).toBeCloseTo(405, 1);
    expect(pres.slides).toHaveLength(2);
    expect(pres.slides[0].backgroundColor).toBe("#f8fafc");
    expect(pres.slides[0].elements).toHaveLength(2);
    expect(pres.slides[0].elements[0].kind).toBe("shape");
    expect(pres.slides[0].elements[1].kind).toBe("image");
    expect(pres.slides[1].elements[0].kind).toBe("table");
    expect(pres.warnings.some((w) => w.includes("VBA macros"))).toBe(true);
    expect(pres.warnings.some((w) => w.includes("external presentation"))).toBe(
      true
    );
  });

  it("converts multi-slide PPTX into a valid PDF preserving slide count and dimensions", async () => {
    const pptxBytes = await buildSamplePptxBytes();
    const res = await convertPptxBytesToPdf(
      pptxBytes,
      "PitchDeck.pptx",
      {},
      createDeterministicPptxBackend()
    );

    expect(res.pdfResult.filename).toBe("PitchDeck-converted.pdf");
    expect(res.slideCount).toBe(2);
    expect(res.slideWidthPt).toBeCloseTo(720, 1);
    expect(res.slideHeightPt).toBeCloseTo(405, 1);

    const pdfBytes = new Uint8Array(await res.pdfResult.blob.arrayBuffer());
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(2);
    const size = doc.getPage(0).getSize();
    expect(size.width).toBeCloseTo(720, 1);
    expect(size.height).toBeCloseTo(405, 1);
  });

  it("rejects legacy .ppt, encrypted OLE2 .pptx, empty/corrupted files, ZIP bombs, and cancellation", async () => {
    const ole2 = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(
      validateAndParsePptxBytes(ole2, "legacy.ppt")
    ).rejects.toThrow("legacy binary .ppt");

    await expect(
      validateAndParsePptxBytes(ole2, "locked.pptx")
    ).rejects.toThrow("encrypted");

    await expect(
      validateAndParsePptxBytes(new Uint8Array(0), "empty.pptx")
    ).rejects.toThrow(ProcessingError);

    await expect(
      validateAndParsePptxBytes(new TextEncoder().encode("NOT ZIP"), "bad.pptx")
    ).rejects.toThrow(ProcessingError);

    const bombZip = new JSZip();
    for (let i = 0; i <= MAX_PPTX_ENTRY_COUNT; i += 1) {
      bombZip.file(`e${i}.xml`, "<x/>");
    }
    await expect(
      validateAndParsePptxBytes(
        await bombZip.generateAsync({ type: "uint8array" }),
        "bomb.pptx"
      )
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertPptxBytesToPdf(await buildSamplePptxBytes(), "ok.pptx", {
        signal: controller.signal,
      })
    ).rejects.toThrow("cancelled");
  });
});


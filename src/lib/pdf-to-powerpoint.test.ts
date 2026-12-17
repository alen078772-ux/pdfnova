import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  PPTX_MIME_TYPE,
  computeBoundedRenderScale,
  computeSlideImageBox,
  convertPdfBytesToPowerPoint,
  type PdfToPowerPointBackend,
} from "@/lib/pdf-to-powerpoint";
import { ProcessingError } from "@/lib/processors/shared/errors";

const ONE_BY_ONE_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function createPdfBytes(
  sizes: readonly [number, number][]
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const [w, h] of sizes) {
    doc.addPage([w, h]);
  }
  return doc.save();
}

describe("PDF to PowerPoint (PPTX) converter", () => {
  it("computes bounded render scale and proportional slide image placement", () => {
    expect(computeBoundedRenderScale(595, 842, 2.0)).toBe(2.0);
    expect(computeBoundedRenderScale(2000, 3000, 2.5)).toBeCloseTo(
      2200 / 3000,
      3
    );

    const exact = computeSlideImageBox(720, 540, 10, 7.5);
    expect(exact).toEqual({ x: 0, y: 0, w: 10, h: 7.5 });

    const portraitInLandscape = computeSlideImageBox(540, 720, 10, 7.5);
    expect(portraitInLandscape.h).toBe(7.5);
    expect(portraitInLandscape.w).toBeCloseTo(5.625, 3);
    expect(portraitInLandscape.x).toBeCloseTo((10 - 5.625) / 2, 3);
  });

  it("converts a multipage PDF into a valid PPTX ZIP package preserving slide count and dimensions", async () => {
    const pdfBytes = await createPdfBytes([
      [792, 612],
      [792, 612],
    ]);

    const mockBackend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages(_bytes, _scale, onPageRendered) {
        onPageRendered?.(1, 2);
        onPageRendered?.(2, 2);
        return [
          {
            pageNumber: 1,
            widthPt: 792,
            heightPt: 612,
            pngBase64DataUrl: ONE_BY_ONE_PNG_DATA_URL,
          },
          {
            pageNumber: 2,
            widthPt: 792,
            heightPt: 612,
            pngBase64DataUrl: ONE_BY_ONE_PNG_DATA_URL,
          },
        ];
      },
    };

    const result = await convertPdfBytesToPowerPoint(
      pdfBytes,
      "Deck-2026.pdf",
      { renderScale: 2.0 },
      mockBackend
    );

    expect(result.pptxResult.filename).toBe("Deck-2026-slides.pptx");
    expect(result.pptxResult.blob.type).toBe(PPTX_MIME_TYPE);
    expect(result.slideCount).toBe(2);
    expect(result.slideWidthIn).toBeCloseTo(11, 2);
    expect(result.slideHeightIn).toBeCloseTo(8.5, 2);
    expect(result.hasMixedDimensions).toBe(false);

    const pptxBytes = new Uint8Array(await result.pptxResult.blob.arrayBuffer());
    const zip = await JSZip.loadAsync(pptxBytes);
    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("ppt/presentation.xml")).toBeTruthy();
    expect(zip.file("ppt/slides/slide1.xml")).toBeTruthy();
    expect(zip.file("ppt/slides/slide2.xml")).toBeTruthy();
    expect(zip.file("ppt/slides/_rels/slide1.xml.rels")).toBeTruthy();
    expect(zip.file("ppt/media/image1.png")).toBeTruthy();
    expect(zip.file("ppt/media/image2.png")).toBeTruthy();
  });

  it("handles mixed portrait and landscape dimensions with a clear notice", async () => {
    const pdfBytes = await createPdfBytes([
      [595, 842],
      [842, 595],
    ]);

    const mockBackend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages() {
        return [
          {
            pageNumber: 1,
            widthPt: 595,
            heightPt: 842,
            pngBase64DataUrl: ONE_BY_ONE_PNG_DATA_URL,
          },
          {
            pageNumber: 2,
            widthPt: 842,
            heightPt: 595,
            pngBase64DataUrl: ONE_BY_ONE_PNG_DATA_URL,
          },
        ];
      },
    };

    const result = await convertPdfBytesToPowerPoint(
      pdfBytes,
      "Mixed.pdf",
      {},
      mockBackend
    );

    expect(result.slideCount).toBe(2);
    expect(result.hasMixedDimensions).toBe(true);
    expect(result.warnings.some((w) => w.includes("mixed page dimensions"))).toBe(
      true
    );
  });

  it("rejects empty, malformed, encrypted PDFs, and cancelled requests", async () => {
    await expect(
      convertPdfBytesToPowerPoint(new Uint8Array(0), "empty.pdf")
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToPowerPoint(
        new TextEncoder().encode("NOT A PDF"),
        "bad.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      convertPdfBytesToPowerPoint(
        new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj"),
        "locked.pdf"
      )
    ).rejects.toThrow(ProcessingError);

    const controller = new AbortController();
    controller.abort();
    await expect(
      convertPdfBytesToPowerPoint(
        await createPdfBytes([[595, 842]]),
        "ok.pdf",
        { signal: controller.signal }
      )
    ).rejects.toThrow("cancelled");
  });

  it("rejects non-PNG rendered image streams and invalid zero dimensions", async () => {
    const pdfBytes = await createPdfBytes([[595, 842]]);
    const nonPngBackend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages() {
        return [
          {
            pageNumber: 1,
            widthPt: 595,
            heightPt: 842,
            pngBase64DataUrl: "data:image/jxl;base64,AAAA",
          },
        ];
      },
    };
    await expect(
      convertPdfBytesToPowerPoint(pdfBytes, "bad-img.pdf", {}, nonPngBackend)
    ).rejects.toThrow(/valid PNG data URL/i);

    const zeroDimBackend: PdfToPowerPointBackend = {
      async renderPdfToSlideImages() {
        return [
          {
            pageNumber: 1,
            widthPt: 0,
            heightPt: 842,
            pngBase64DataUrl: ONE_BY_ONE_PNG_DATA_URL,
          },
        ];
      },
    };
    await expect(
      convertPdfBytesToPowerPoint(pdfBytes, "zero-dim.pdf", {}, zeroDimBackend)
    ).rejects.toThrow(/Invalid slide image dimensions/i);
  });
});


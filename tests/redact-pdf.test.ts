import { degrees, PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  computeSafeRenderScale,
  MAX_REDACTION_CANVAS_PIXELS,
  normalizeRedactionRect,
  redactPdfBytes,
  regionNormToCanvasRect,
  sanitizeRedactionLabel,
  type PageRasterizer,
  type RedactionRegion,
} from "@/lib/processors/pdf/redact-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

// Minimal valid 1x1 PNG
const MINIMAL_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

const mockRasterizer: PageRasterizer = async ({
  sourceBytes,
  pageIndex,
  regions,
}) => {
  const doc = await PDFDocument.load(sourceBytes);
  const page = doc.getPage(pageIndex);
  const { width, height } = page.getSize();
  const rot = (((page.getRotation().angle % 360) + 360) % 360) as
    | 0
    | 90
    | 180
    | 270;
  expect(regions.length).toBeGreaterThan(0);
  return {
    pngBytes: MINIMAL_PNG,
    visualWidthPt: rot === 90 || rot === 270 ? height : width,
    visualHeightPt: rot === 90 || rot === 270 ? width : height,
  };
};

async function createSecretTestPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Sensitive Payroll Record");
  doc.setAuthor("HR Department");

  const p1 = doc.addPage([595, 842]);
  p1.drawText("CONFIDENTIAL-SSN-998877", {
    x: 60,
    y: 700,
    size: 18,
    color: rgb(0, 0, 0),
  });

  const p2 = doc.addPage([595, 842]);
  p2.setRotation(degrees(90));
  p2.drawText("PUBLIC-PAGE-2", {
    x: 60,
    y: 700,
    size: 16,
    color: rgb(0, 0, 0),
  });

  return doc.save();
}

describe("Secure Redact PDF processor", () => {
  it("normalizes redaction rectangles and sanitizes labels", () => {
    const rect = normalizeRedactionRect({
      xNorm: -0.2,
      yNorm: 0.9,
      widthNorm: 0.4,
      heightNorm: 0.3,
    });
    expect(rect.xNorm).toBe(0);
    expect(rect.yNorm).toBeCloseTo(0.7, 5);

    expect(sanitizeRedactionLabel("  TOP SECRET  ")).toBe("TOP SECRET");
    expect(sanitizeRedactionLabel("A".repeat(60)).length).toBe(32);
  });

  it("converts normalized regions to integer canvas pixels across multiple scales", () => {
    const px1 = regionNormToCanvasRect(
      { xNorm: 0.1, yNorm: 0.2, widthNorm: 0.3, heightNorm: 0.15 },
      1000,
      1400
    );
    expect(px1).toEqual({ x: 100, y: 280, width: 300, height: 210 });

    const px2 = regionNormToCanvasRect(
      { xNorm: 0.1, yNorm: 0.2, widthNorm: 0.3, heightNorm: 0.15 },
      2000,
      2800
    );
    expect(px2).toEqual({ x: 200, y: 560, width: 600, height: 420 });
  });

  it("computes memory-safe render scales and rejects extreme page dimensions", () => {
    expect(computeSafeRenderScale(595, 842, 2.0)).toBe(2.0);

    const clamped = computeSafeRenderScale(4000, 4000, 2.0);
    expect(4000 * 4000 * clamped * clamped).toBeLessThanOrEqual(
      MAX_REDACTION_CANVAS_PIXELS + 1
    );

    expect(() => computeSafeRenderScale(0, 800, 2.0)).toThrow(ProcessingError);
    expect(() => computeSafeRenderScale(20000, 20000, 2.0)).toThrow(
      ProcessingError
    );
  });

  it("reconstructs affected pages without retaining original secret text while preserving unaffected pages", async () => {
    const srcBytes = await createSecretTestPdf();
    const regions: RedactionRegion[] = [
      {
        id: "r1",
        pageIndex: 0,
        xNorm: 0.08,
        yNorm: 0.12,
        widthNorm: 0.5,
        heightNorm: 0.08,
        fill: "black",
        label: "REDACTED",
      },
      {
        id: "r2",
        pageIndex: 0,
        xNorm: 0.1,
        yNorm: 0.3,
        widthNorm: 0.2,
        heightNorm: 0.05,
        fill: "white",
      },
    ];

    const result = await redactPdfBytes(
      srcBytes,
      "Payroll_2026.pdf",
      { regions, clearMetadata: true },
      mockRasterizer
    );

    expect(result.filename).toBe("Payroll_2026-redacted.pdf");

    const outBytes = new Uint8Array(await result.blob.arrayBuffer());
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(2);
    expect(outDoc.getTitle()).toBe("");
    expect(outDoc.getAuthor()).toBe("");

    // Unaffected page 2 preserves its rotation and content
    expect(outDoc.getPage(1).getRotation().angle).toBe(90);

    // Regression proof: original secret text on affected page 1 is completely absent from reconstructed PDF
    const rawPdfText = new TextDecoder("latin1").decode(outBytes);
    expect(rawPdfText).not.toContain("CONFIDENTIAL-SSN-998877");
    expect(rawPdfText).toContain("/Subtype /Image");
  });

  it("handles rotated pages (0, 90, 180, 270) and multi-page redactions", async () => {
    const doc = await PDFDocument.create();
    for (const rot of [0, 90, 180, 270] as const) {
      const p = doc.addPage([500, 700]);
      p.setRotation(degrees(rot));
      p.drawText(`SECRET-${rot}`, { x: 40, y: 600, size: 14 });
    }
    const srcBytes = await doc.save();

    const regions: RedactionRegion[] = [0, 1, 2, 3].map((pageIndex) => ({
      id: `rot-${pageIndex}`,
      pageIndex,
      xNorm: 0.05,
      yNorm: 0.05,
      widthNorm: 0.4,
      heightNorm: 0.1,
      fill: pageIndex % 2 === 0 ? "black" : "white",
    }));

    const result = await redactPdfBytes(
      srcBytes,
      "rotated.pdf",
      { regions },
      mockRasterizer
    );
    const outBytes = new Uint8Array(await result.blob.arrayBuffer());
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(4);
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 700, height: 500 });
    expect(outDoc.getPage(3).getSize()).toEqual({ width: 700, height: 500 });

    const raw = new TextDecoder("latin1").decode(outBytes);
    expect(raw).not.toContain("SECRET-0");
    expect(raw).not.toContain("SECRET-90");
    expect(raw).not.toContain("SECRET-180");
    expect(raw).not.toContain("SECRET-270");
  });

  it("rejects empty regions, malformed PDFs, out-of-bounds pages, and refuses unsafe overlay-only fallback", async () => {
    const srcBytes = await createSecretTestPdf();

    await expect(
      redactPdfBytes(srcBytes, "doc.pdf", { regions: [] }, mockRasterizer)
    ).rejects.toThrow(ProcessingError);

    await expect(
      redactPdfBytes(
        new Uint8Array([1, 2, 3]),
        "corrupt.pdf",
        {
          regions: [
            {
              id: "r1",
              pageIndex: 0,
              xNorm: 0.1,
              yNorm: 0.1,
              widthNorm: 0.2,
              heightNorm: 0.1,
              fill: "black",
            },
          ],
        },
        mockRasterizer
      )
    ).rejects.toThrow(ProcessingError);

    await expect(
      redactPdfBytes(
        srcBytes,
        "doc.pdf",
        {
          regions: [
            {
              id: "bad-pg",
              pageIndex: 9,
              xNorm: 0.1,
              yNorm: 0.1,
              widthNorm: 0.2,
              heightNorm: 0.1,
              fill: "black",
            },
          ],
        },
        mockRasterizer
      )
    ).rejects.toThrow(ProcessingError);

    // Without browser window/canvas, default rasterizer fails safely instead of falling back to overlay
    await expect(
      redactPdfBytes(srcBytes, "doc.pdf", {
        regions: [
          {
            id: "no-fallback",
            pageIndex: 0,
            xNorm: 0.1,
            yNorm: 0.1,
            widthNorm: 0.2,
            heightNorm: 0.1,
            fill: "black",
          },
        ],
      })
    ).rejects.toThrow(ProcessingError);
  });

  it("handles reverse drag coordinates and boundary clamping robustly", () => {
    // Reverse drag: xNorm goes from 0.5 down to 0.2, widthNorm represented as negative or offset
    const norm = normalizeRedactionRect({
      xNorm: 0.5,
      yNorm: 0.6,
      widthNorm: -0.3,
      heightNorm: -0.2,
    });
    expect(norm.xNorm).toBeCloseTo(0.2, 5);
    expect(norm.yNorm).toBeCloseTo(0.4, 5);
    expect(norm.widthNorm).toBeCloseTo(0.3, 5);
    expect(norm.heightNorm).toBeCloseTo(0.2, 5);

    // Overflow clamping
    const overflow = normalizeRedactionRect({
      xNorm: 0.8,
      yNorm: 0.9,
      widthNorm: 0.5,
      heightNorm: 0.4,
    });
    expect(overflow.xNorm + overflow.widthNorm).toBeLessThanOrEqual(1.0);
    expect(overflow.yNorm + overflow.heightNorm).toBeLessThanOrEqual(1.0);
  });
});


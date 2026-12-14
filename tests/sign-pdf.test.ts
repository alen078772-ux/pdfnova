import { degrees, PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  clampNormalizedPlacement,
  decodeSignatureDataUrl,
  detectSignatureFormat,
  renderTypedSignatureToDataUrl,
  resizePlacementKeepingAspect,
  SIGNATURE_FONTS,
  signPdfBytes,
  validateSignatureImageFile,
  visualNormToPdfRect,
} from "@/lib/processors/pdf/sign-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

// Minimal valid 1x1 transparent PNG (67 bytes)
const MINIMAL_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

// Minimal valid 1x1 JPEG
const MINIMAL_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43,
  0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09,
  0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20,
  0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29,
  0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32,
  0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  0xff, 0xc4, 0x00, 0x1f, 0x00, 0x00, 0x01, 0x05, 0x01, 0x01, 0x01, 0x01,
  0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x02,
  0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0xff, 0xc4, 0x00,
  0xb5, 0x10, 0x00, 0x02, 0x01, 0x03, 0x03, 0x02, 0x04, 0x03, 0x05, 0x05,
  0x04, 0x04, 0x00, 0x00, 0x01, 0x7d, 0x01, 0x02, 0x03, 0x00, 0x04, 0x11,
  0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32,
  0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a,
  0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55,
  0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85,
  0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2,
  0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8,
  0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa, 0xff, 0xda,
  0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00,
  0xf9, 0xfe, 0x8a, 0x28, 0x03, 0xff, 0xd9,
]);

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

async function createTestPdf(
  pages: Array<{ width: number; height: number; rotation?: 0 | 90 | 180 | 270 }>
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const spec of pages) {
    const page = doc.addPage([spec.width, spec.height]);
    if (spec.rotation) {
      page.setRotation(degrees(spec.rotation));
    }
    page.drawText("Contract Clause", {
      x: 40,
      y: spec.height - 60,
      size: 14,
      color: rgb(0.1, 0.1, 0.1),
    });
  }
  return doc.save();
}

describe("Sign PDF processor", () => {
  it("decodes drawn canvas PNG data URLs accurately", () => {
    const dataUrl = `data:image/png;base64,${bytesToBase64(MINIMAL_PNG)}`;
    const decoded = decodeSignatureDataUrl(dataUrl);
    expect(decoded.format).toBe("png");
    expect(decoded.bytes).toEqual(MINIMAL_PNG);
  });

  it("rejects invalid or empty signature data URLs", () => {
    expect(() => decodeSignatureDataUrl("")).toThrow(ProcessingError);
    expect(() => decodeSignatureDataUrl("data:text/plain;base64,AAAA")).toThrow(
      ProcessingError
    );
  });

  it("generates typed signature PNG via local canvas without external fonts", () => {
    expect(SIGNATURE_FONTS.length).toBeGreaterThanOrEqual(3);
    const pngDataUrl = `data:image/png;base64,${bytesToBase64(MINIMAL_PNG)}`;
    const fillText = vi.fn();
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        font: "",
        fillStyle: "",
        textBaseline: "",
        textAlign: "",
        measureText: () => ({ width: 160 }),
        clearRect: vi.fn(),
        fillText,
      }),
      toDataURL: () => pngDataUrl,
    };

    vi.stubGlobal("document", {
      createElement: () => mockCanvas,
    });

    try {
      const rendered = renderTypedSignatureToDataUrl("Ananya Roy", {
        fontFamily: SIGNATURE_FONTS[0].cssFamily,
        color: "#0f172a",
        fontSizePx: 54,
      });
      expect(rendered.dataUrl).toBe(pngDataUrl);
      expect(rendered.width).toBeGreaterThan(120);
      expect(rendered.height).toBeGreaterThan(64);
      expect(fillText).toHaveBeenCalledWith(
        "Ananya Roy",
        expect.any(Number),
        expect.any(Number)
      );

      expect(() =>
        renderTypedSignatureToDataUrl("   ", {
          fontFamily: SIGNATURE_FONTS[0].cssFamily,
          color: "#0f172a",
        })
      ).toThrow(ProcessingError);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("validates uploaded PNG and JPEG signature files and rejects invalid files", async () => {
    const pngFile = new File([MINIMAL_PNG], "sig.png", { type: "image/png" });
    const jpgFile = new File([MINIMAL_JPEG], "sig.jpg", { type: "image/jpeg" });

    const pngRes = await validateSignatureImageFile(pngFile);
    expect(pngRes.format).toBe("png");

    const jpgRes = await validateSignatureImageFile(jpgFile);
    expect(jpgRes.format).toBe("jpeg");

    const badExt = new File([MINIMAL_PNG], "sig.webp", { type: "image/webp" });
    await expect(validateSignatureImageFile(badExt)).rejects.toThrow(
      ProcessingError
    );

    const emptyFile = new File([], "empty.png", { type: "image/png" });
    await expect(validateSignatureImageFile(emptyFile)).rejects.toThrow(
      ProcessingError
    );

    const corruptPng = new File([new Uint8Array([1, 2, 3, 4])], "fake.png", {
      type: "image/png",
    });
    await expect(validateSignatureImageFile(corruptPng)).rejects.toThrow(
      ProcessingError
    );

    expect(() => detectSignatureFormat(new Uint8Array(0))).toThrow(
      ProcessingError
    );
  });

  it("clamps and resizes placements while preserving signature aspect ratio", () => {
    const clamped = clampNormalizedPlacement({
      xNorm: 0.9,
      yNorm: -0.2,
      widthNorm: 0.3,
      heightNorm: 0.2,
    });
    expect(clamped.xNorm).toBeCloseTo(0.7, 5);
    expect(clamped.yNorm).toBe(0);

    const resized = resizePlacementKeepingAspect(
      { xNorm: 0.2, yNorm: 0.5, widthNorm: 0.25, heightNorm: 0.1 },
      0.4,
      2.5,
      0.707
    );
    expect(resized.widthNorm).toBeCloseTo(0.4, 4);
    expect(resized.heightNorm).toBeCloseTo((0.4 * 0.707) / 2.5, 4);
  });

  it("converts normalized visual coordinates accurately for 0, 90, 180, and 270 degree rotations", () => {
    const p = { xNorm: 0.1, yNorm: 0.2, widthNorm: 0.3, heightNorm: 0.1 };

    const r0 = visualNormToPdfRect(p, 600, 800, 0);
    expect(r0).toEqual({
      x: 60,
      y: 800 - 160 - 80,
      width: 180,
      height: 80,
      rotateDegrees: 0,
    });

    const r90 = visualNormToPdfRect(p, 600, 800, 90);
    expect(r90.rotateDegrees).toBe(90);
    expect(r90.width).toBeCloseTo(240, 5);
    expect(r90.height).toBeCloseTo(60, 5);
    expect(r90.x).toBeCloseTo(120 + 60, 5);
    expect(r90.y).toBeCloseTo(80, 5);

    const r180 = visualNormToPdfRect(p, 600, 800, 180);
    expect(r180.rotateDegrees).toBe(180);
    expect(r180.x).toBeCloseTo(540, 5);
    expect(r180.y).toBeCloseTo(240, 5);

    const r270 = visualNormToPdfRect(p, 600, 800, 270);
    expect(r270.rotateDegrees).toBe(270);
    expect(r270.x).toBeCloseTo(600 - 120 - 60, 5);
    expect(r270.y).toBeCloseTo(800 - 80, 5);
  });

  it("embeds PNG and JPEG signatures across multiple pages and flattens output", async () => {
    const pdfBytes = await createTestPdf([
      { width: 595, height: 842, rotation: 0 },
      { width: 595, height: 842, rotation: 90 },
      { width: 612, height: 792, rotation: 180 },
    ]);

    const result = await signPdfBytes(pdfBytes, "Agreement Document.pdf", {
      placements: [
        {
          id: "s1",
          pageIndex: 0,
          xNorm: 0.1,
          yNorm: 0.75,
          widthNorm: 0.25,
          heightNorm: 0.1,
          imageBytes: MINIMAL_PNG,
          format: "png",
        },
        {
          id: "s2",
          pageIndex: 0,
          xNorm: 0.55,
          yNorm: 0.75,
          widthNorm: 0.25,
          heightNorm: 0.1,
          imageBytes: MINIMAL_JPEG,
          format: "jpeg",
        },
        {
          id: "s3",
          pageIndex: 2,
          xNorm: 0.3,
          yNorm: 0.8,
          widthNorm: 0.25,
          heightNorm: 0.1,
          imageBytes: MINIMAL_PNG,
          format: "png",
        },
      ],
    });

    expect(result.filename).toBe("Agreement-Document-signed.pdf");
    const outBytes = new Uint8Array(await result.blob.arrayBuffer());
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getRotation().angle).toBe(0);
    expect(outDoc.getPage(1).getRotation().angle).toBe(90);
    expect(outDoc.getPage(2).getRotation().angle).toBe(180);

    // Flattened PDF embeds image XObjects directly into page content
    const pdfText = new TextDecoder("latin1").decode(outBytes);
    expect(pdfText).toContain("/Subtype /Image");
  });

  it("rejects empty placements, invalid page indices, and corrupt PDFs", async () => {
    const pdfBytes = await createTestPdf([{ width: 595, height: 842 }]);

    await expect(
      signPdfBytes(pdfBytes, "doc.pdf", { placements: [] })
    ).rejects.toThrow(ProcessingError);

    await expect(
      signPdfBytes(pdfBytes, "doc.pdf", {
        placements: [
          {
            id: "bad-page",
            pageIndex: 4,
            xNorm: 0.1,
            yNorm: 0.1,
            widthNorm: 0.2,
            heightNorm: 0.1,
            imageBytes: MINIMAL_PNG,
            format: "png",
          },
        ],
      })
    ).rejects.toThrow(ProcessingError);

    await expect(
      signPdfBytes(new Uint8Array([1, 2, 3]), "corrupt.pdf", {
        placements: [
          {
            id: "s1",
            pageIndex: 0,
            xNorm: 0.1,
            yNorm: 0.1,
            widthNorm: 0.2,
            heightNorm: 0.1,
            imageBytes: MINIMAL_PNG,
            format: "png",
          },
        ],
      })
    ).rejects.toThrow(ProcessingError);
  });
});


import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  resolveWatermarkPageIndices,
  watermarkPdfBytes,
} from "@/lib/processors/pdf/watermark-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

// Valid 1x1 green PNG (68 bytes)
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
  0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0x60, 0x98, 0x02, 0x00,
  0x00, 0x46, 0x00, 0x05, 0x5f, 0x4d, 0xb7, 0x5e, 0x00, 0x00, 0x00, 0x00,
  0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function createSamplePdf(pageCount = 4): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([400 + i * 20, 600]);
  }
  return doc.save();
}

describe("Watermark PDF enhanced processor", () => {
  it("resolves all, first, last, odd, even, and custom page ranges", () => {
    expect(resolveWatermarkPageIndices(5, "all")).toEqual([0, 1, 2, 3, 4]);
    expect(resolveWatermarkPageIndices(5, "first")).toEqual([0]);
    expect(resolveWatermarkPageIndices(5, "last")).toEqual([4]);
    expect(resolveWatermarkPageIndices(5, "odd")).toEqual([0, 2, 4]);
    expect(resolveWatermarkPageIndices(5, "even")).toEqual([1, 3]);
    expect(resolveWatermarkPageIndices(5, "selected", "2-4")).toEqual([1, 2, 3]);
    expect(() => resolveWatermarkPageIndices(1, "even")).toThrow(ProcessingError);
  });

  it("applies text watermark with tiled placement, custom font, rotation, and preserves source bytes", async () => {
    const src = await createSamplePdf(3);
    const snapshot = new Uint8Array(src);

    const res = await watermarkPdfBytes(src, "contract.pdf", {
      mode: "text",
      text: "DRAFT",
      fontSize: 32,
      fontFamily: "times",
      opacity: 0.25,
      colorHex: "#059669",
      placement: "tiled",
      rotation: 30,
      marginPt: 24,
      scope: "odd",
    });

    expect(res.filename).toBe("contract-watermarked.pdf");
    expect(src).toEqual(snapshot);

    const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 400, height: 600 });
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 420, height: 600 });
    expect(outDoc.getPage(2).getSize()).toEqual({ width: 440, height: 600 });
  });

  it("embeds PNG image watermark with positioning, opacity, rotation, and scale", async () => {
    const src = await createSamplePdf(2);

    const res = await watermarkPdfBytes(src, "deck.pdf", {
      mode: "image",
      text: "",
      fontSize: 24,
      opacity: 0.4,
      colorHex: "#000000",
      placement: "center",
      rotation: -15,
      horizontalPosition: "right",
      verticalPosition: "bottom",
      marginPt: 20,
      scope: "last",
      imageBytes: TINY_PNG,
      imageMime: "image/png",
      imageScale: 0.25,
    });

    expect(res.filename).toBe("deck-watermarked.pdf");
    const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(2);
    expect(res.blob.size).toBeGreaterThan(src.byteLength);
  });

  it("rejects missing or corrupt watermark image bytes cleanly", async () => {
    const src = await createSamplePdf(1);

    await expect(
      watermarkPdfBytes(src, "a.pdf", {
        mode: "image",
        text: "",
        fontSize: 24,
        opacity: 0.5,
        colorHex: "#000000",
        placement: "center",
        scope: "all",
      })
    ).rejects.toThrow(ProcessingError);

    await expect(
      watermarkPdfBytes(src, "a.pdf", {
        mode: "image",
        text: "",
        fontSize: 24,
        opacity: 0.5,
        colorHex: "#000000",
        placement: "center",
        scope: "all",
        imageBytes: new Uint8Array([1, 2, 3, 4]),
        imageMime: "image/png",
      })
    ).rejects.toThrow(ProcessingError);
  });
});

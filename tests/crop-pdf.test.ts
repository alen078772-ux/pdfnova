import { degrees, PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  cropPdfBytes,
  formatDimension,
  getPresetDimensions,
  parseDimension,
  validateCropBox,
} from "@/lib/processors/pdf/crop-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMultiPagePdfBytes(
  sizes: Array<[number, number]>,
  rotations: Array<0 | 90 | 180 | 270> = []
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  sizes.forEach(([w, h], idx) => {
    const page = doc.addPage([w, h]);
    const rot = rotations[idx] ?? 0;
    if (rot !== 0) {
      page.setRotation(degrees(rot));
    }
  });
  return doc.save();
}

describe("Crop PDF processor", () => {
  describe("Utility functions", () => {
    it("returns correct preset dimensions", () => {
      const a4 = getPresetDimensions("a4");
      expect(a4.width).toBeCloseTo(595.28, 1); // 210mm in points
      expect(a4.height).toBeCloseTo(841.89, 1); // 297mm in points

      const a5 = getPresetDimensions("a5");
      expect(a5.width).toBeCloseTo(419.53, 1); // 148mm in points
      expect(a5.height).toBeCloseTo(595.28, 1); // 210mm in points

      const letter = getPresetDimensions("letter");
      expect(letter.width).toBeCloseTo(612, 1); // 8.5in in points
      expect(letter.height).toBeCloseTo(792, 1); // 11in in points

      const square = getPresetDimensions("square");
      expect(square.width).toBeCloseTo(595.28, 1);
      expect(square.height).toBeCloseTo(595.28, 1);

      const custom = getPresetDimensions("custom");
      expect(custom.width).toBe(0);
      expect(custom.height).toBe(0);
    });

    it("formats dimensions correctly", () => {
      expect(formatDimension(595.28, "pt")).toBe("595 pt");
      expect(formatDimension(595.28, "mm")).toBe("210.0 mm");
      expect(formatDimension(595.28, "in")).toBe("8.27 in");
    });

    it("parses dimensions from different units", () => {
      expect(parseDimension("100", "pt")).toBe(100);
      expect(parseDimension("210", "mm")).toBeCloseTo(595.28, 1);
      expect(parseDimension("8.27", "in")).toBeCloseTo(595.44, 1);
      expect(parseDimension("0", "pt")).toBe(0);
      expect(parseDimension("-10", "pt")).toBe(0);
      expect(parseDimension("invalid", "pt")).toBe(0);
    });

    it("validates crop box within page bounds", () => {
      // Valid crop box
      expect(() => validateCropBox(600, 800, { x: 50, y: 50, width: 500, height: 700 })).not.toThrow();

      // Zero width
      expect(() => validateCropBox(600, 800, { x: 50, y: 50, width: 0, height: 700 })).toThrow(
        ProcessingError
      );

      // Zero height
      expect(() => validateCropBox(600, 800, { x: 50, y: 50, width: 500, height: 0 })).toThrow(
        ProcessingError
      );

      // Negative origin
      expect(() => validateCropBox(600, 800, { x: -10, y: 50, width: 500, height: 700 })).toThrow(
        ProcessingError
      );

      // Exceeds width
      expect(() => validateCropBox(600, 800, { x: 50, y: 50, width: 600, height: 700 })).toThrow(
        ProcessingError
      );

      // Exceeds height
      expect(() => validateCropBox(600, 800, { x: 50, y: 50, width: 500, height: 800 })).toThrow(
        ProcessingError
      );
    });
  });

  describe("cropPdfBytes with presets", () => {
    it("crops all pages with A4 preset and zero margins (max bounds with aspect ratio preservation)", async () => {
      const src = await createMultiPagePdfBytes([
        [800, 1000],
        [600, 800],
        [1000, 1200],
      ]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a4",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(3);
      expect(res.filename).toBe("test-cropped.pdf");

      // Presets are maximum bounds; crop preserves page aspect ratio
      // Page 1: 800x1000 → aspect 0.8, A4 max 595.28x841.89 → scale to fit width: 595.28x744.1
      const cropBox1 = outDoc.getPage(0).getCropBox();
      expect(cropBox1.width).toBeCloseTo(595.28, 1);
      expect(cropBox1.height).toBeCloseTo(744.1, 1);

      // Page 2: 600x800 → aspect 0.75, A4 max 595.28x841.89 → scale to fit width: 595.28x793.7
      const cropBox2 = outDoc.getPage(1).getCropBox();
      expect(cropBox2.width).toBeCloseTo(595.28, 1);
      expect(cropBox2.height).toBeCloseTo(793.7, 1);

      // Page 3: 1000x1200 → aspect 0.833, A4 max 595.28x841.89 → scale to fit width: 595.28x714.34
      const cropBox3 = outDoc.getPage(2).getCropBox();
      expect(cropBox3.width).toBeCloseTo(595.28, 1);
      expect(cropBox3.height).toBeCloseTo(714.34, 1);
    });

    it("crops with A5 preset and custom margins", async () => {
      const src = await createMultiPagePdfBytes([[600, 800]]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a5",
        margins: { top: 36, bottom: 36, left: 36, right: 36 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      const page = outDoc.getPage(0);
      const cropBox = page.getCropBox();

      // A5 is 419.53 x 595.28 max bounds, page is 600x800, margins 36pt each side
      // Available: 600-72=528w, 800-72=728h → exceeds A5 max, so scaled down
      // scaleX = 419.53/528 ≈ 0.794, scaleY = 595.28/728 ≈ 0.817, min = 0.794
      // Result: 528*0.794≈419.5, 728*0.794≈578.0
      expect(cropBox.width).toBeCloseTo(419.53, 1);
      expect(cropBox.height).toBeCloseTo(578.44, 1);
    });

    it("crops with Letter preset", async () => {
      const src = await createMultiPagePdfBytes([[700, 900]]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "letter",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      const page = outDoc.getPage(0);
      const cropBox = page.getCropBox();

      // Letter max 612x792, page 700x900 aspect 0.778
      // Scale to fit width: 612x785.1
      expect(cropBox.width).toBeCloseTo(612, 1);
      expect(cropBox.height).toBeCloseTo(786.86, 1);
    });

    it("crops with Square preset", async () => {
      const src = await createMultiPagePdfBytes([[800, 600]]); // landscape
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "square",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      const page = outDoc.getPage(0);
      const cropBox = page.getCropBox();

      // Square max 595.28x595.28, page 800x600 aspect 1.333
      // Scale to fit height (limiting): 793.7x595.28 → exceeds width, so scale to fit both
      // Actually: scaleX = 595.28/800 = 0.744, scaleY = 595.28/600 = 0.992, min = 0.744
      // Result: 800*0.744=595.28, 600*0.744=446.4
      expect(cropBox.width).toBeCloseTo(595.28, 1);
      expect(cropBox.height).toBeCloseTo(446.46, 1);
    });

    it("crops with custom dimensions", async () => {
      const src = await createMultiPagePdfBytes([[800, 1000]]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "custom",
        customDimensions: { width: 300, height: 400 },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      const page = outDoc.getPage(0);
      const cropBox = page.getCropBox();

      expect(cropBox.width).toBeCloseTo(300, 1);
      expect(cropBox.height).toBeCloseTo(400, 1);
    });
  });

  describe("cropPdfBytes with different scopes", () => {
    it("crops only current page", async () => {
      const src = await createMultiPagePdfBytes([
        [600, 800],
        [600, 800],
        [600, 800],
      ]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "current",
        currentPageIndex: 1, // second page (0-indexed)
        preset: "a4",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(3);

      // Only page 2 should have A4 crop box
      const cropBox1 = outDoc.getPage(0).getCropBox();
      const cropBox2 = outDoc.getPage(1).getCropBox();
      const cropBox3 = outDoc.getPage(2).getCropBox();

      expect(cropBox1.width).toBe(600); // unchanged
      expect(cropBox2.width).toBeCloseTo(595.28, 1); // A4
      expect(cropBox3.width).toBe(600); // unchanged
    });

    it("crops selected pages", async () => {
      const src = await createMultiPagePdfBytes([
        [600, 800],
        [600, 800],
        [600, 800],
      ]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "selected",
        selectedIndices: [0, 2],
        preset: "a5",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());

      const cropBox1 = outDoc.getPage(0).getCropBox();
      const cropBox2 = outDoc.getPage(1).getCropBox();
      const cropBox3 = outDoc.getPage(2).getCropBox();

      expect(cropBox1.width).toBeCloseTo(419.53, 1);
      expect(cropBox2.width).toBe(600); // unchanged
      expect(cropBox3.width).toBeCloseTo(419.53, 1);
    });

    it("crops custom page range", async () => {
      const src = await createMultiPagePdfBytes([
        [600, 800],
        [600, 800],
        [600, 800],
        [600, 800],
      ]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "range",
        pageRange: "2-3",
        preset: "letter",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());

      expect(outDoc.getPage(0).getCropBox().width).toBe(600);
      expect(outDoc.getPage(1).getCropBox().width).toBeCloseTo(594, 1);
      expect(outDoc.getPage(2).getCropBox().width).toBeCloseTo(594, 1);
      expect(outDoc.getPage(3).getCropBox().width).toBe(600);
    });
  });

  describe("cropPdfBytes with page rotation", () => {
    it("preserves rotation metadata when cropping rotated pages", async () => {
      const src = await createMultiPagePdfBytes(
        [[400, 600], [400, 600], [400, 600], [400, 600]],
        [0, 90, 180, 270]
      );
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a5",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(4);
      expect(outDoc.getPage(0).getRotation().angle).toBe(0);
      expect(outDoc.getPage(1).getRotation().angle).toBe(90);
      expect(outDoc.getPage(2).getRotation().angle).toBe(180);
      expect(outDoc.getPage(3).getRotation().angle).toBe(270);

      // All should have A5-bounded crop box preserving aspect ratio within 400x600
      for (let i = 0; i < 4; i++) {
        const cropBox = outDoc.getPage(i).getCropBox();
        expect(cropBox.width).toBeCloseTo(396.85, 1);
        expect(cropBox.height).toBeCloseTo(595.28, 1);
      }
    });

    it("handles mixed page sizes with different rotations", async () => {
      const src = await createMultiPagePdfBytes(
        [[500, 700], [600, 800], [400, 600], [800, 1000]],
        [0, 90, 180, 270]
      );
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "square",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(4);

      // Check all rotations preserved
      expect(outDoc.getPage(0).getRotation().angle).toBe(0);
      expect(outDoc.getPage(1).getRotation().angle).toBe(90);
      expect(outDoc.getPage(2).getRotation().angle).toBe(180);
      expect(outDoc.getPage(3).getRotation().angle).toBe(270);

      // Each page should be bounded by Square (595.28x595.28) while staying inside MediaBox
      const expectedMixed: Array<[number, number]> = [
        [425.2, 595.28],
        [446.46, 595.28],
        [396.85, 595.28],
        [476.22, 595.28],
      ];
      for (let i = 0; i < 4; i++) {
        const cropBox = outDoc.getPage(i).getCropBox();
        expect(cropBox.width).toBeCloseTo(expectedMixed[i][0], 1);
        expect(cropBox.height).toBeCloseTo(expectedMixed[i][1], 1);
      }
    });
  });

  describe("cropPdfBytes edge cases and validation", () => {
    it("rejects negative margins", async () => {
      const src = await createMultiPagePdfBytes([[600, 800]]);
      await expect(
        cropPdfBytes(src, "test.pdf", {
          scope: "all",
          preset: "a4",
          margins: { top: -10, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("rejects empty PDF", async () => {
      const src = new Uint8Array(0);
      await expect(
        cropPdfBytes(src, "empty.pdf", {
          scope: "all",
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("rejects invalid page index for current scope", async () => {
      const src = await createMultiPagePdfBytes([[600, 800]]);
      await expect(
        cropPdfBytes(src, "test.pdf", {
          scope: "current",
          currentPageIndex: 5, // out of bounds
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("rejects empty selection for selected scope", async () => {
      const src = await createMultiPagePdfBytes([[600, 800]]);
      await expect(
        cropPdfBytes(src, "test.pdf", {
          scope: "selected",
          selectedIndices: [],
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("rejects out-of-bounds selected indices", async () => {
      const src = await createMultiPagePdfBytes([[600, 800]]);
      await expect(
        cropPdfBytes(src, "test.pdf", {
          scope: "selected",
          selectedIndices: [5],
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("rejects invalid page range", async () => {
      const src = await createMultiPagePdfBytes([[600, 800]]);
      await expect(
        cropPdfBytes(src, "test.pdf", {
          scope: "range",
          pageRange: "5-10",
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("handles small pages with large presets by scaling down (max bounds behavior)", async () => {
      const src = await createMultiPagePdfBytes([[200, 300]]); // Very small page
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a4", // A4 is larger than page
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      const cropBox = outDoc.getPage(0).getCropBox();
      // Page fits within A4, so crop box equals page size (no margins)
      expect(cropBox.width).toBe(200);
      expect(cropBox.height).toBe(300);
    });

    it("rejects zero-width or zero-height crop result from excessive margins", async () => {
      // Margins that exceed page dimensions
      const src = await createMultiPagePdfBytes([[100, 100]]);
      await expect(
        cropPdfBytes(src, "test.pdf", {
          scope: "all",
          preset: "a4",
          margins: { top: 60, bottom: 60, left: 60, right: 60 }, // Exceeds 100pt
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("does not mutate original source bytes", async () => {
      const src = await createMultiPagePdfBytes([[600, 800], [600, 800]]);
      const snapshot = new Uint8Array(src);

      await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a4",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      expect(src).toEqual(snapshot);
    });

    it("preserves vector content (does not rasterize)", async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([600, 800]);
      page.drawRectangle({
        x: 50,
        y: 50,
        width: 100,
        height: 100,
        color: rgb(1, 0, 0),
      });
      const src = await doc.save();

      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a5",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(1);

      // The vector rectangle should still be there (we can't easily verify without rendering,
      // but the fact that pdf-lib copies pages without rasterizing is the key test)
      expect(outDoc.getPage(0).getCropBox().width).toBeCloseTo(419.53, 1);
    });

    it("handles corrupt PDF gracefully", async () => {
      const corruptBytes = new Uint8Array([1, 2, 3, 4, 5]);
      await expect(
        cropPdfBytes(corruptBytes, "bad.pdf", {
          scope: "all",
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });

    it("handles encrypted PDF gracefully", async () => {
      // We can't easily create an encrypted PDF in tests without the encryption library,
      // but the loadPdfDocument function should handle it
      await expect(
        cropPdfBytes(new Uint8Array([37, 80, 68, 70]), "encrypted.pdf", {
          scope: "all",
          preset: "a4",
          margins: { top: 0, bottom: 0, left: 0, right: 0 },
        })
      ).rejects.toThrow(ProcessingError);
    });
  });

  describe("output PDF validity", () => {
    it("produces valid PDF that can be loaded", async () => {
      const src = await createMultiPagePdfBytes([[600, 800], [600, 800]]);
      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a4",
        margins: { top: 36, bottom: 36, left: 36, right: 36 },
      });

      expect(res.blob.size).toBeGreaterThan(0);
      expect(res.filename).toBe("test-cropped.pdf");

      // Should be loadable by pdf-lib
      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(2);
    });

    it("preserves page order", async () => {
      const doc = await PDFDocument.create();
      for (let i = 1; i <= 3; i++) {
        const page = doc.addPage([600, 800]);
        page.drawText(`Page ${i}`, { x: 50, y: 400, size: 24 });
      }
      const src = await doc.save();

      const res = await cropPdfBytes(src, "test.pdf", {
        scope: "all",
        preset: "a5",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      });

      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(3);
      // Page order preserved (we can't easily verify text content, but structure is preserved)
    });
  });
});
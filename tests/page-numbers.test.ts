import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  addPageNumbersBytes,
  computePageNumberPlacement,
  formatPageNumberLabel,
  MIN_PAGE_NUMBER_FONT_SIZE,
  resolvePageNumberIndices,
  toRomanNumeral,
} from "@/lib/processors/pdf/page-numbers";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createSamplePdf(pageCount = 4): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage([450 + i * 10, 650]);
  }
  return doc.save();
}

async function createRotatedSamplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const configs: Array<{ w: number; h: number; rot: number }> = [
    { w: 400, h: 600, rot: 0 },
    { w: 400, h: 600, rot: 90 },
    { w: 500, h: 700, rot: 180 },
    { w: 300, h: 500, rot: 270 },
  ];
  for (const cfg of configs) {
    const page = doc.addPage([cfg.w, cfg.h]);
    page.setRotation(degrees(cfg.rot));
  }
  return doc.save();
}

describe("Page Numbers PDF enhanced processor", () => {
  it("converts integers to upper and lower Roman numerals", () => {
    expect(toRomanNumeral(1, true)).toBe("I");
    expect(toRomanNumeral(4, true)).toBe("IV");
    expect(toRomanNumeral(9, false)).toBe("ix");
    expect(toRomanNumeral(14, true)).toBe("XIV");
  });

  it("formats labels with prefix, suffix, Roman style, and total-page options", () => {
    expect(
      formatPageNumberLabel(3, 10, {
        numberStyle: "arabic",
        includeTotal: true,
      })
    ).toBe("3 / 10");

    expect(
      formatPageNumberLabel(2, 5, {
        numberStyle: "roman-upper",
        prefix: "Sec ",
        suffix: "!",
        includeTotal: true,
      })
    ).toBe("Sec II / V!");

    expect(
      formatPageNumberLabel(4, 12, {
        numberStyle: "roman-lower",
        format: "Page {n} of {total}",
        prefix: "[",
        suffix: "]",
      })
    ).toBe("[Page iv of xii]");
  });

  it("resolves all, first, last, odd, even, custom ranges, skipFirstPage, and skipLastPage", () => {
    expect(resolvePageNumberIndices(5, "all")).toEqual([0, 1, 2, 3, 4]);
    expect(resolvePageNumberIndices(5, "all", undefined, true, false)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(resolvePageNumberIndices(5, "all", undefined, false, true)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(resolvePageNumberIndices(5, "all", undefined, true, true)).toEqual([
      1, 2, 3,
    ]);
    expect(resolvePageNumberIndices(5, "odd", undefined, true, true)).toEqual([
      2,
    ]);
    expect(resolvePageNumberIndices(5, "even", undefined, true, true)).toEqual([
      1, 3,
    ]);
    expect(resolvePageNumberIndices(5, "first")).toEqual([0]);
    expect(resolvePageNumberIndices(5, "last")).toEqual([4]);
    expect(resolvePageNumberIndices(5, "selected", "1, 3-4")).toEqual([
      0, 2, 3,
    ]);

    expect(() => resolvePageNumberIndices(1, "even")).toThrow(ProcessingError);
    expect(() =>
      resolvePageNumberIndices(1, "all", undefined, true, false)
    ).toThrow(ProcessingError);
    expect(() =>
      resolvePageNumberIndices(1, "all", undefined, false, true)
    ).toThrow(ProcessingError);
    expect(() =>
      resolvePageNumberIndices(2, "all", undefined, true, true)
    ).toThrow(ProcessingError);
    expect(() =>
      resolvePageNumberIndices(5, "last", undefined, false, true)
    ).toThrow(ProcessingError);
    expect(() =>
      resolvePageNumberIndices(3, "selected", "1-8")
    ).toThrow(ProcessingError);
  });

  it("numbers PDF across all 6 positions, styling options, and preserves dimensions & source bytes", async () => {
    const src = await createSamplePdf(3);
    const snapshot = new Uint8Array(src);

    const positions: Array<["top" | "bottom", "left" | "center" | "right"]> = [
      ["top", "left"],
      ["top", "center"],
      ["top", "right"],
      ["bottom", "left"],
      ["bottom", "center"],
      ["bottom", "right"],
    ];

    for (const [verticalPosition, horizontalPosition] of positions) {
      const res = await addPageNumbersBytes(src, "manual.pdf", {
        verticalPosition,
        horizontalPosition,
        startNumber: 5,
        fontSize: 11,
        fontFamily: "times",
        numberStyle: "roman-upper",
        prefix: "P.",
        suffix: "",
        includeTotal: true,
        colorHex: "#0f172a",
        marginPt: 24,
        offsetXPt: 4,
        offsetYPt: -2,
        backgroundPill: true,
        scope: "odd",
      });

      expect(res.filename).toBe("manual-numbered.pdf");
      const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
      expect(outDoc.getPageCount()).toBe(3);
      expect(outDoc.getPage(0).getSize()).toEqual({ width: 450, height: 650 });
      expect(outDoc.getPage(1).getSize()).toEqual({ width: 460, height: 650 });
      expect(outDoc.getPage(2).getSize()).toEqual({ width: 470, height: 650 });
    }

    expect(src).toEqual(snapshot);
  });

  it("handles 0, 90, 180, and 270 degree rotated pages while preserving rotation and dimensions", async () => {
    const src = await createRotatedSamplePdf();
    const res = await addPageNumbersBytes(src, "rotated.pdf", {
      verticalPosition: "bottom",
      horizontalPosition: "right",
      startNumber: 1,
      fontSize: 12,
      colorHex: "#111827",
      backgroundPill: true,
      scope: "all",
    });

    const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(4);
    expect(outDoc.getPage(0).getRotation().angle).toBe(0);
    expect(outDoc.getPage(1).getRotation().angle).toBe(90);
    expect(outDoc.getPage(2).getRotation().angle).toBe(180);
    expect(outDoc.getPage(3).getRotation().angle).toBe(270);
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 400, height: 600 });
    expect(outDoc.getPage(2).getSize()).toEqual({ width: 500, height: 700 });
    expect(outDoc.getPage(3).getSize()).toEqual({ width: 300, height: 500 });

    const font = await outDoc.embedFont(StandardFonts.Helvetica);
    for (const rot of [0, 90, 180, 270] as const) {
      const p = computePageNumberPlacement("1 / 4", font, 400, 600, rot, {
        verticalPosition: "bottom",
        horizontalPosition: "right",
        fontSize: 12,
        marginPt: 24,
      });
      expect(p.rotationAngle).toBe(rot);
      expect(p.vx).toBeGreaterThanOrEqual(4);
      expect(p.vx + p.textWidth).toBeLessThanOrEqual(p.visW - 4);
      expect(p.vy).toBeGreaterThanOrEqual(4);
      expect(p.vy + p.textHeight).toBeLessThanOrEqual(p.visH - 4);
      if (rot === 90 || rot === 270) {
        expect(p.visW).toBe(600);
        expect(p.visH).toBe(400);
      } else {
        expect(p.visW).toBe(400);
        expect(p.visH).toBe(600);
      }
    }
  });

  it("clamps long prefixes, long suffixes, and extreme combined labels within page bounds across all 6 positions", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const pageW = 220;
    const pageH = 320;

    const longPrefix = "DEPARTMENT-OF-ARCHIVES-CONFIDENTIAL-";
    const longSuffix = "-INTERNAL-REVISION-RECORD-2026";
    const extremeCombined = `${longPrefix}Page 1 of 100${longSuffix}-${"X".repeat(120)}`;

    const positions: Array<["top" | "bottom", "left" | "center" | "right"]> = [
      ["top", "left"],
      ["top", "center"],
      ["top", "right"],
      ["bottom", "left"],
      ["bottom", "center"],
      ["bottom", "right"],
    ];

    for (const label of [
      `${longPrefix}1`,
      `1${longSuffix}`,
      extremeCombined,
    ]) {
      for (const [verticalPosition, horizontalPosition] of positions) {
        const placed = computePageNumberPlacement(
          label,
          font,
          pageW,
          pageH,
          0,
          {
            verticalPosition,
            horizontalPosition,
            fontSize: 24,
            marginPt: 24,
            offsetXPt: 30,
            offsetYPt: -20,
          }
        );

        expect(placed.fontSize).toBeGreaterThanOrEqual(MIN_PAGE_NUMBER_FONT_SIZE);
        expect(placed.vx).toBeGreaterThanOrEqual(4);
        expect(placed.vx + placed.textWidth).toBeLessThanOrEqual(pageW - 4);
        expect(placed.vy).toBeGreaterThanOrEqual(4);
        expect(placed.vy + placed.textHeight).toBeLessThanOrEqual(pageH - 4);
      }
    }

    // End-to-end export with extreme label on a narrow PDF
    const narrowDoc = await PDFDocument.create();
    narrowDoc.addPage([200, 300]);
    const narrowBytes = await narrowDoc.save();
    const res = await addPageNumbersBytes(narrowBytes, "narrow.pdf", {
      verticalPosition: "bottom",
      horizontalPosition: "right",
      startNumber: 1,
      fontSize: 24,
      colorHex: "#111827",
      prefix: longPrefix,
      suffix: longSuffix,
      scope: "all",
    });
    expect(res.blob.size).toBeGreaterThan(0);
  });

  it("supports skipLastPage and skipFirstPage together in addPageNumbersBytes", async () => {
    const src = await createSamplePdf(4);
    const res = await addPageNumbersBytes(src, "four.pdf", {
      verticalPosition: "bottom",
      horizontalPosition: "center",
      startNumber: 1,
      fontSize: 12,
      colorHex: "#111827",
      skipFirstPage: true,
      skipLastPage: true,
      scope: "all",
    });
    expect(res.filename).toBe("four-numbered.pdf");
    const outDoc = await PDFDocument.load(await res.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(4);
  });

  it("rejects invalid starting numbers and corrupt PDFs", async () => {
    const src = await createSamplePdf(2);

    await expect(
      addPageNumbersBytes(src, "doc.pdf", {
        verticalPosition: "bottom",
        horizontalPosition: "center",
        startNumber: 0,
        fontSize: 12,
        colorHex: "#000000",
        scope: "all",
      })
    ).rejects.toThrow(ProcessingError);

    await expect(
      addPageNumbersBytes(new Uint8Array([1, 2, 3]), "bad.pdf", {
        verticalPosition: "bottom",
        horizontalPosition: "center",
        startNumber: 1,
        fontSize: 12,
        colorHex: "#000000",
        scope: "all",
      })
    ).rejects.toThrow(ProcessingError);
  });
});

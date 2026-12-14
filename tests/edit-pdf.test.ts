import { degrees, PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  editPdfBytes,
  moveAnnotation,
  pointerOffsetToNormalized,
  pushHistoryState,
  redoHistoryState,
  resizeAnnotation,
  undoHistoryState,
  validateAnnotationImageFile,
  visualPointToPdfPoint,
  type FreehandAnnotation,
  type HistoryState,
  type PdfAnnotation,
  type TextAnnotation,
} from "@/lib/processors/pdf/edit-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

// Minimal valid 1x1 transparent PNG
const MINIMAL_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

async function createSamplePdf(
  pages: Array<{ width: number; height: number; rotation?: 0 | 90 | 180 | 270 }>
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const spec of pages) {
    const page = doc.addPage([spec.width, spec.height]);
    if (spec.rotation) {
      page.setRotation(degrees(spec.rotation));
    }
    page.drawText("Original Content", {
      x: 40,
      y: spec.height - 60,
      size: 14,
      color: rgb(0.1, 0.1, 0.1),
    });
  }
  return doc.save();
}

describe("Edit PDF processor & state utilities", () => {
  it("converts pointer offsets across different preview scales accurately", () => {
    const small = pointerOffsetToNormalized(150, 200, {
      left: 50,
      top: 100,
      width: 400,
      height: 500,
    });
    expect(small.xNorm).toBeCloseTo(0.25, 5);
    expect(small.yNorm).toBeCloseTo(0.2, 5);

    const large = pointerOffsetToNormalized(250, 300, {
      left: 50,
      top: 100,
      width: 800,
      height: 1000,
    });
    expect(large.xNorm).toBeCloseTo(0.25, 5);
    expect(large.yNorm).toBeCloseTo(0.2, 5);
  });

  it("converts normalized visual points to PDF coordinates for 0, 90, 180, and 270 degree rotations", () => {
    const p0 = visualPointToPdfPoint(0.25, 0.2, 600, 800, 0);
    expect(p0.x).toBeCloseTo(150, 5);
    expect(p0.y).toBeCloseTo(640, 5);

    const p90 = visualPointToPdfPoint(0.25, 0.2, 600, 800, 90);
    expect(p90.x).toBeCloseTo(120, 5);
    expect(p90.y).toBeCloseTo(200, 5);

    const p180 = visualPointToPdfPoint(0.25, 0.2, 600, 800, 180);
    expect(p180.x).toBeCloseTo(450, 5);
    expect(p180.y).toBeCloseTo(160, 5);

    const p270 = visualPointToPdfPoint(0.25, 0.2, 600, 800, 270);
    expect(p270.x).toBeCloseTo(480, 5);
    expect(p270.y).toBeCloseTo(600, 5);
  });

  it("moves and resizes box and freehand annotations within [0, 1] page bounds", () => {
    const textAnn: TextAnnotation = {
      id: "t1",
      type: "text",
      pageIndex: 0,
      xNorm: 0.2,
      yNorm: 0.3,
      widthNorm: 0.25,
      heightNorm: 0.1,
      text: "Hello",
      fontSize: 16,
      color: "#0f172a",
      fontFamily: "sans",
    };

    const moved = moveAnnotation(textAnn, 0.9, -0.5);
    expect(moved.type).toBe("text");
    if (moved.type === "text") {
      expect(moved.xNorm).toBeCloseTo(0.75, 5);
      expect(moved.yNorm).toBe(0);
    }

    const resized = resizeAnnotation(textAnn, 0.5, 0.2);
    expect(resized.widthNorm).toBeCloseTo(0.5, 5);
    expect(resized.heightNorm).toBeCloseTo(0.2, 5);

    const stroke: FreehandAnnotation = {
      id: "f1",
      type: "freehand",
      pageIndex: 0,
      points: [
        { xNorm: 0.1, yNorm: 0.1 },
        { xNorm: 0.3, yNorm: 0.4 },
      ],
      color: "#dc2626",
      strokeWidth: 3,
      opacity: 1,
    };
    const movedStroke = moveAnnotation(stroke, 0.2, 0.2) as FreehandAnnotation;
    expect(movedStroke.points[0].xNorm).toBeCloseTo(0.3, 5);
    expect(movedStroke.points[1].yNorm).toBeCloseTo(0.6, 5);
  });

  it("supports undo and redo history transitions cleanly", () => {
    const a1: TextAnnotation = {
      id: "a1",
      type: "text",
      pageIndex: 0,
      xNorm: 0.1,
      yNorm: 0.1,
      widthNorm: 0.2,
      heightNorm: 0.1,
      text: "First",
      fontSize: 14,
      color: "#0f172a",
      fontFamily: "sans",
    };
    let h: HistoryState<PdfAnnotation[]> = { past: [], present: [], future: [] };
    h = pushHistoryState(h, [a1]);
    expect(h.present).toHaveLength(1);

    h = undoHistoryState(h);
    expect(h.present).toHaveLength(0);
    expect(h.future).toHaveLength(1);

    h = redoHistoryState(h);
    expect(h.present).toHaveLength(1);
    expect(h.present[0].id).toBe("a1");
  });

  it("validates annotation images and rejects invalid MIME, magic bytes, and formats", async () => {
    const validPng = new File([MINIMAL_PNG], "ok.png", { type: "image/png" });
    const res = await validateAnnotationImageFile(validPng);
    expect(res.format).toBe("png");

    const badMime = new File([MINIMAL_PNG], "bad.png", { type: "image/gif" });
    await expect(validateAnnotationImageFile(badMime)).rejects.toThrow(
      ProcessingError
    );

    const badExt = new File([MINIMAL_PNG], "bad.webp", { type: "image/webp" });
    await expect(validateAnnotationImageFile(badExt)).rejects.toThrow(
      ProcessingError
    );

    const badBytes = new File([new Uint8Array([0, 1, 2, 3])], "fake.png", {
      type: "image/png",
    });
    await expect(validateAnnotationImageFile(badBytes)).rejects.toThrow(
      ProcessingError
    );
  });

  it("exports text, shapes, highlights, freehand strokes, images, and whiteout across multi-page rotated PDFs", async () => {
    const srcBytes = await createSamplePdf([
      { width: 595, height: 842, rotation: 0 },
      { width: 595, height: 842, rotation: 90 },
      { width: 612, height: 792, rotation: 180 },
    ]);

    const annotations: PdfAnnotation[] = [
      {
        id: "t1",
        type: "text",
        pageIndex: 0,
        xNorm: 0.1,
        yNorm: 0.15,
        widthNorm: 0.4,
        heightNorm: 0.1,
        text: "Line 1\nLine 2",
        fontSize: 16,
        color: "#1d4ed8",
        fontFamily: "serif",
      },
      {
        id: "s1",
        type: "shape",
        shapeKind: "rectangle",
        pageIndex: 0,
        xNorm: 0.1,
        yNorm: 0.3,
        widthNorm: 0.3,
        heightNorm: 0.15,
        strokeColor: "#dc2626",
        fillColor: null,
        strokeWidth: 2,
        opacity: 1,
      },
      {
        id: "s2",
        type: "shape",
        shapeKind: "ellipse",
        pageIndex: 1,
        xNorm: 0.5,
        yNorm: 0.3,
        widthNorm: 0.25,
        heightNorm: 0.15,
        strokeColor: "#16a34a",
        fillColor: "#bbf7d0",
        strokeWidth: 2,
        opacity: 0.8,
      },
      {
        id: "h1",
        type: "highlight",
        pageIndex: 0,
        xNorm: 0.1,
        yNorm: 0.5,
        widthNorm: 0.35,
        heightNorm: 0.05,
        color: "#fde047",
        opacity: 0.35,
      },
      {
        id: "f1",
        type: "freehand",
        pageIndex: 1,
        points: [
          { xNorm: 0.1, yNorm: 0.7 },
          { xNorm: 0.2, yNorm: 0.75 },
          { xNorm: 0.35, yNorm: 0.72 },
        ],
        color: "#0f172a",
        strokeWidth: 3,
        opacity: 1,
      },
      {
        id: "i1",
        type: "image",
        pageIndex: 2,
        xNorm: 0.2,
        yNorm: 0.2,
        widthNorm: 0.25,
        heightNorm: 0.2,
        imageBytes: MINIMAL_PNG,
        format: "png",
        opacity: 1,
      },
      {
        id: "w1",
        type: "whiteout",
        pageIndex: 2,
        xNorm: 0.1,
        yNorm: 0.7,
        widthNorm: 0.3,
        heightNorm: 0.08,
      },
    ];

    const result = await editPdfBytes(srcBytes, "Report Draft.pdf", {
      annotations,
    });
    expect(result.filename).toBe("Report-Draft-edited.pdf");

    const outBytes = new Uint8Array(await result.blob.arrayBuffer());
    const outDoc = await PDFDocument.load(outBytes);
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getRotation().angle).toBe(0);
    expect(outDoc.getPage(1).getRotation().angle).toBe(90);
    expect(outDoc.getPage(2).getRotation().angle).toBe(180);

    // Visual-only whiteout covers content with an embedded image/rect without destroying original stream
    const pdfText = new TextDecoder("latin1").decode(outBytes);
    expect(pdfText).toContain("/Subtype /Image");
  });

  it("rejects empty annotations, invalid PDFs, and out-of-bounds page indices", async () => {
    const srcBytes = await createSamplePdf([{ width: 595, height: 842 }]);

    await expect(
      editPdfBytes(srcBytes, "doc.pdf", { annotations: [] })
    ).rejects.toThrow(ProcessingError);

    await expect(
      editPdfBytes(new Uint8Array(0), "empty.pdf", {
        annotations: [
          {
            id: "w1",
            type: "whiteout",
            pageIndex: 0,
            xNorm: 0.1,
            yNorm: 0.1,
            widthNorm: 0.2,
            heightNorm: 0.1,
          },
        ],
      })
    ).rejects.toThrow(ProcessingError);

    await expect(
      editPdfBytes(srcBytes, "doc.pdf", {
        annotations: [
          {
            id: "bad-pg",
            type: "whiteout",
            pageIndex: 5,
            xNorm: 0.1,
            yNorm: 0.1,
            widthNorm: 0.2,
            heightNorm: 0.1,
          },
        ],
      })
    ).rejects.toThrow(ProcessingError);
  });
});


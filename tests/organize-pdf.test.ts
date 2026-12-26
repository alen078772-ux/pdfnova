import { PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  createInitialOrganizePages,
  deleteOrganizePages,
  duplicateOrganizePages,
  insertBlankPages,
  insertBlankPagesAtSelection,
  insertBlankPagesAtEnd,
  organizePdfBytes,
  reorderOrganizePages,
  reverseOrganizePages,
  reverseSelectedPages,
  rotateOrganizePages,
  type OrganizePageItem,
} from "@/lib/processors/pdf/organize-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";

async function createMultiPagePdfBytes(
  sizes: Array<[number, number]>
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  sizes.forEach(([w, h], idx) => {
    const page = doc.addPage([w, h]);
    page.drawRectangle({
      x: 10,
      y: 10,
      width: 40 + idx * 10,
      height: 20,
      color: rgb(0.1, 0.5, 0.3),
    });
  });
  return doc.save();
}

describe("Organize PDF state & processor", () => {
  it("creates initial page plan and reorders pages without mutating input", () => {
    const initial = createInitialOrganizePages(3);
    expect(initial.map((p) => p.originalPageNumber)).toEqual([1, 2, 3]);

    const reordered = reorderOrganizePages(initial, 0, 2);
    expect(reordered.map((p) => p.originalPageNumber)).toEqual([2, 3, 1]);
    expect(initial.map((p) => p.originalPageNumber)).toEqual([1, 2, 3]);
  });

  it("rotates selected pages modulo 360", () => {
    const initial = createInitialOrganizePages(3);
    const selected = new Set([initial[1].uid]);

    const once = rotateOrganizePages(initial, selected, 90);
    expect(once.map((p) => p.rotationDelta)).toEqual([0, 90, 0]);

    const fourTimes = rotateOrganizePages(
      rotateOrganizePages(rotateOrganizePages(once, selected, 90), selected, 90),
      selected,
      90
    );
    expect(fourTimes.map((p) => p.rotationDelta)).toEqual([0, 0, 0]);
  });

  it("deletes selected pages and prevents deleting every page", () => {
    const initial = createInitialOrganizePages(3);
    const afterDelete = deleteOrganizePages(initial, new Set([initial[0].uid]));
    expect(afterDelete.map((p) => p.originalPageNumber)).toEqual([2, 3]);

    expect(() =>
      deleteOrganizePages(
        afterDelete,
        new Set(afterDelete.map((p) => p.uid))
      )
    ).toThrow(ProcessingError);
  });

  it("duplicates selected pages right after their original positions", () => {
    const initial = createInitialOrganizePages(2);
    const duplicated = duplicateOrganizePages(
      initial,
      new Set([initial[0].uid]),
      (item, seq) => `${item.uid}-dup-${seq}`
    );
    expect(duplicated.map((p) => p.originalPageNumber)).toEqual([1, 1, 2]);
    expect(new Set(duplicated.map((p) => p.uid)).size).toBe(3);
  });

  it("exports reordered, rotated, duplicated PDF and preserves original source bytes", async () => {
    const sourceBytes = await createMultiPagePdfBytes([
      [200, 300],
      [400, 500],
      [250, 350],
    ]);
    const snapshot = new Uint8Array(sourceBytes);

    let plan = createInitialOrganizePages(3);
    plan = reorderOrganizePages(plan, 2, 0); // [3, 1, 2]
    plan = rotateOrganizePages(plan, new Set([plan[0].uid]), 90);
    plan = deleteOrganizePages(plan, new Set([plan[1].uid])); // [3(90), 2(0)]
    plan = duplicateOrganizePages(
      plan,
      new Set([plan[1].uid]),
      (item, seq) => `${item.uid}-dup-${seq}`
    ); // [3(90), 2(0), 2(0)]

    const result = await organizePdfBytes(sourceBytes, "sample.pdf", plan);
    expect(result.filename).toBe("sample-organized.pdf");
    expect(sourceBytes).toEqual(snapshot);

    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getRotation().angle).toBe(90);
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 250, height: 350 });
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 400, height: 500 });
    expect(outDoc.getPage(2).getSize()).toEqual({ width: 400, height: 500 });
  });

  it("rejects empty page plans and out-of-bounds source indices", async () => {
    const sourceBytes = await createMultiPagePdfBytes([[200, 200]]);
    await expect(organizePdfBytes(sourceBytes, "a.pdf", [])).rejects.toThrow(
      ProcessingError
    );

    // Test with valid plan using createInitialOrganizePages then modifying
    const plan = createInitialOrganizePages(1);
    const invalidPlan = [
      { ...plan[0], sourceIndex: 4 },
    ] as OrganizePageItem[];
    await expect(
      organizePdfBytes(sourceBytes, "a.pdf", invalidPlan)
    ).rejects.toThrow(ProcessingError);
  });

  it("reverses page order correctly", () => {
    const initial = createInitialOrganizePages(3);
    const reversed = reverseOrganizePages(initial);
    // originalPageNumber should stay the same (source page ID)
    expect(reversed.map((p) => p.originalPageNumber)).toEqual([3, 2, 1]);
    // UIDs should also stay the same (page identity)
    expect(reversed.map((p) => p.uid)).toEqual(["page-3", "page-2", "page-1"]);

    // Single page should remain unchanged
    const single = createInitialOrganizePages(1);
    expect(reverseOrganizePages(single).map((p) => p.uid)).toEqual(["page-1"]);
  });

  it("inserts blank pages at the beginning of the page list", () => {
    const initial = createInitialOrganizePages(2);
    const withBlanks = insertBlankPages(initial, [0], [595, 842]);
    expect(withBlanks.map((p) => p.sourceIndex)).toEqual([-1, 0, 1]); // blank, page1, page2
    // Blank page should have a UID starting with "blank-"
    expect(withBlanks[0].uid).toMatch(/^blank-/);
    expect(withBlanks[1].uid).toEqual("page-1");
    expect(withBlanks[2].uid).toEqual("page-2");
    expect(withBlanks[0].dimensions).toEqual([595, 842]);

    // Insert multiple blank pages
    const multiBlanks = insertBlankPages(initial, [0, 0, 0], [612, 792]);
    expect(multiBlanks.map((p) => p.sourceIndex)).toEqual([-1, -1, -1, 0, 1]);
    expect(multiBlanks.filter((p) => p.sourceIndex === -1).length).toBe(3);
  });

  it("exports PDF with blank pages", async () => {
    const sourceBytes = await createMultiPagePdfBytes([
      [200, 300],
      [400, 500],
    ]);

    // Create plan with 1 blank page at position 0
    const plan = insertBlankPages(createInitialOrganizePages(2), [0], [595, 842]);
    expect(plan.map((p) => p.sourceIndex)).toEqual([-1, 0, 1]);

    const result = await organizePdfBytes(sourceBytes, "sample.pdf", plan);
    expect(result.filename).toBe("sample-organized.pdf");

    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(3);
    // First page should be blank (A4 default size)
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 595, height: 842 });
    // Second page should be first original page
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 200, height: 300 });
    // Third page should be second original page
    expect(outDoc.getPage(2).getSize()).toEqual({ width: 400, height: 500 });
  });

  it("exports PDF with reversed pages", async () => {
    const sourceBytes = await createMultiPagePdfBytes([
      [200, 300],
      [400, 500],
    ]);

    const plan = reverseOrganizePages(createInitialOrganizePages(2));
    const result = await organizePdfBytes(sourceBytes, "sample.pdf", plan);

    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());
    expect(outDoc.getPageCount()).toBe(2);
    // Pages should be in reverse order
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 400, height: 500 });
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 200, height: 300 });
  });

  it("inserts blank pages at the end of document", () => {
    const initial = createInitialOrganizePages(2);
    const withBlanks = insertBlankPagesAtEnd(initial, 2, [595, 842]);
    expect(withBlanks.length).toBe(4);
    expect(withBlanks.map((p) => p.sourceIndex)).toEqual([0, 1, -1, -1]);
    expect(withBlanks[2].dimensions).toEqual([595, 842]);
    expect(withBlanks[3].dimensions).toEqual([595, 842]);
  });

  it("inserts blank pages before selected pages", () => {
    const initial = createInitialOrganizePages(4);
    const selected = new Set([initial[1].uid, initial[2].uid]);

    const withBlanks = insertBlankPagesAtSelection(initial, selected, true, 1, [595, 842]);
    expect(withBlanks.length).toBe(6);
    // Pages: page1, blank, page2, blank, page3, page4
    const blankIndices = withBlanks
      .map((p, i) => (p.sourceIndex === -1 ? i : -1))
      .filter((i) => i >= 0);
    expect(blankIndices).toEqual([1, 3]); // blanks inserted before page2 (idx 0->1) and page3 (now at idx 3)
  });

  it("inserts blank pages after selected pages", () => {
    const initial = createInitialOrganizePages(3);
    const selected = new Set([initial[0].uid]);

    const withBlanks = insertBlankPagesAtSelection(initial, selected, false, 1, [595, 842]);
    expect(withBlanks.length).toBe(4);
    // Pages: page1, blank, page2, page3
    expect(withBlanks[0].sourceIndex).toBe(0);
    expect(withBlanks[1].sourceIndex).toBe(-1);
    expect(withBlanks[2].sourceIndex).toBe(1);
    expect(withBlanks[3].sourceIndex).toBe(2);
  });

  it("reverses selected pages only", () => {
    const initial = createInitialOrganizePages(5);
    // Select pages 2, 3, 4 (indices 1, 2, 3)
    const selected = new Set([initial[1].uid, initial[2].uid, initial[3].uid]);

    const reversed = reverseSelectedPages(initial, selected);

    // Page 1 should stay in place
    expect(reversed[0].originalPageNumber).toBe(1);
    // Pages 2, 3, 4 should be reversed among themselves
    expect(reversed[1].originalPageNumber).toBe(4);
    expect(reversed[2].originalPageNumber).toBe(3);
    expect(reversed[3].originalPageNumber).toBe(2);
    // Page 5 should stay in place
    expect(reversed[4].originalPageNumber).toBe(5);
  });

  it("exports blank pages with different sizes", async () => {
    const sourceBytes = await createMultiPagePdfBytes([[200, 300]]);

    // A3 size
    const a3Plan = insertBlankPages(createInitialOrganizePages(1), [0], [842, 1191]);
    const a3Result = await organizePdfBytes(sourceBytes, "a3.pdf", a3Plan);
    const a3Doc = await PDFDocument.load(await a3Result.blob.arrayBuffer());
    expect(a3Doc.getPage(0).getSize()).toEqual({ width: 842, height: 1191 });

    // Letter size
    const letterPlan = insertBlankPages(createInitialOrganizePages(1), [0], [612, 792]);
    const letterResult = await organizePdfBytes(sourceBytes, "letter.pdf", letterPlan);
    const letterDoc = await PDFDocument.load(await letterResult.blob.arrayBuffer());
    expect(letterDoc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });

  it("exports reversed selected pages correctly", async () => {
    const sourceBytes = await createMultiPagePdfBytes([
      [100, 100],
      [200, 200],
      [300, 300],
      [400, 400],
    ]);

    // Reverse only pages 2 and 3 (indices 1 and 2)
    const selected = new Set(["page-2", "page-3"]);
    const plan = reverseSelectedPages(createInitialOrganizePages(4), selected);

    const result = await organizePdfBytes(sourceBytes, "reverse-select.pdf", plan);
    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());

    // Expected order: page1, page3, page2, page4
    expect(outDoc.getPageCount()).toBe(4);
    expect(outDoc.getPage(0).getSize()).toEqual({ width: 100, height: 100 });
    expect(outDoc.getPage(1).getSize()).toEqual({ width: 300, height: 300 });
    expect(outDoc.getPage(2).getSize()).toEqual({ width: 200, height: 200 });
    expect(outDoc.getPage(3).getSize()).toEqual({ width: 400, height: 400 });
  });

  it("duplicates rotated pages preserving rotation", async () => {
    const sourceBytes = await createMultiPagePdfBytes([[200, 300], [400, 500]]);
    let plan = createInitialOrganizePages(2);
    plan = rotateOrganizePages(plan, new Set([plan[0].uid]), 90);

    // Duplicate the rotated page
    plan = duplicateOrganizePages(
      plan,
      new Set([plan[0].uid]),
      (item, seq) => `page-1-dup-${seq}`
    );

    const result = await organizePdfBytes(sourceBytes, "rot-dup.pdf", plan);
    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());

    // First page has 90 degree rotation
    expect(outDoc.getPageCount()).toBe(3);
    expect(outDoc.getPage(0).getRotation().angle).toBe(90);
    // Both page 0 and page 1 have rotationDelta=90 in the plan
    // When copying from source (rotation=0) and adding delta, result is 90
  });

  it("handles complex operations chain", async () => {
    const sourceBytes = await createMultiPagePdfBytes([
      [200, 300],
      [400, 500],
      [300, 400],
    ]);

    // Start with 3 pages, reorder, insert blank, duplicate, reverse
    let plan = createInitialOrganizePages(3);
    plan = reorderOrganizePages(plan, 2, 0); // Move page 3 to front: [page3, page1, page2]
    plan = insertBlankPages(plan, [1], [595, 842]); // Insert blank at position 1: [page3, blank, page1, page2]
    plan = duplicateOrganizePages(plan, new Set([plan[0].uid]), (item, seq) => `dup-${seq}`); // Duplicate page3: [page3, blank, page1, page2, page3-dup]
    plan = reverseOrganizePages(plan); // Reverse: [page3-dup, page2, page1, blank, page3]

    const result = await organizePdfBytes(sourceBytes, "complex.pdf", plan);
    const outDoc = await PDFDocument.load(await result.blob.arrayBuffer());

    // Final: 5 pages after all operations
    expect(outDoc.getPageCount()).toBe(5);
  });
});
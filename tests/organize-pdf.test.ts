import { PDFDocument, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  createInitialOrganizePages,
  deleteOrganizePages,
  duplicateOrganizePages,
  organizePdfBytes,
  reorderOrganizePages,
  rotateOrganizePages,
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
    await expect(
      organizePdfBytes(sourceBytes, "a.pdf", [
        { sourceIndex: 4, rotationDelta: 0 },
      ])
    ).rejects.toThrow(ProcessingError);
  });
});

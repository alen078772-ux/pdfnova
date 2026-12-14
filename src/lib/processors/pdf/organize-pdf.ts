import { degrees, PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import {
  loadPdfDocument,
  savePdfBlob,
} from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type OrganizeRotationDelta = 0 | 90 | 180 | 270;

export interface OrganizePagePlanItem {
  readonly sourceIndex: number;
  readonly rotationDelta: OrganizeRotationDelta;
}

export interface OrganizePageItem extends OrganizePagePlanItem {
  readonly uid: string;
  readonly originalPageNumber: number;
}

/**
 * Create the initial ordered page list for a PDF with `pageCount` pages.
 */
export function createInitialOrganizePages(pageCount: number): OrganizePageItem[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  return Array.from({ length: pageCount }, (_, index) => ({
    uid: `page-${index + 1}`,
    sourceIndex: index,
    originalPageNumber: index + 1,
    rotationDelta: 0,
  }));
}

/**
 * Move a page item from `fromIndex` to `toIndex` without mutating the input array.
 */
export function reorderOrganizePages(
  items: readonly OrganizePageItem[],
  fromIndex: number,
  toIndex: number
): OrganizePageItem[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }

  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Rotate selected page items clockwise by `deltaDegrees` (default 90).
 */
export function rotateOrganizePages(
  items: readonly OrganizePageItem[],
  selectedUids: ReadonlySet<string>,
  deltaDegrees: 90 | 180 | 270 = 90
): OrganizePageItem[] {
  if (selectedUids.size === 0) {
    return [...items];
  }

  return items.map((item) => {
    if (!selectedUids.has(item.uid)) {
      return item;
    }
    const nextAngle = ((item.rotationDelta + deltaDegrees) % 360) as OrganizeRotationDelta;
    return { ...item, rotationDelta: nextAngle };
  });
}

/**
 * Delete selected page items while ensuring at least one page remains.
 */
export function deleteOrganizePages(
  items: readonly OrganizePageItem[],
  selectedUids: ReadonlySet<string>
): OrganizePageItem[] {
  if (selectedUids.size === 0) {
    return [...items];
  }

  const remaining = items.filter((item) => !selectedUids.has(item.uid));
  if (remaining.length === 0) {
    throw new ProcessingError(
      "Cannot delete all pages from the PDF. At least one page must remain."
    );
  }
  return remaining;
}

/**
 * Duplicate each selected page immediately after its current position.
 */
export function duplicateOrganizePages(
  items: readonly OrganizePageItem[],
  selectedUids: ReadonlySet<string>,
  uidFactory?: (sourceItem: OrganizePageItem, copySeq: number) => string
): OrganizePageItem[] {
  if (selectedUids.size === 0) {
    return [...items];
  }

  const next: OrganizePageItem[] = [];
  let copySeq = 1;
  for (const item of items) {
    next.push(item);
    if (selectedUids.has(item.uid)) {
      const uid = uidFactory
        ? uidFactory(item, copySeq)
        : `${item.uid}-copy-${Date.now()}-${copySeq}`;
      copySeq += 1;
      next.push({
        ...item,
        uid,
      });
    }
  }
  return next;
}

/**
 * Export an organized PDF from raw source bytes according to the page plan.
 * Never mutates the original source byte array.
 */
export async function organizePdfBytes(
  bytes: Uint8Array,
  filename: string,
  plan: readonly OrganizePagePlanItem[]
): Promise<ProcessingResult> {
  if (plan.length === 0) {
    throw new ProcessingError("At least one page is required to export a PDF.");
  }

  const srcDoc = await loadPdfDocument(bytes, filename);
  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  for (const item of plan) {
    if (
      !Number.isInteger(item.sourceIndex) ||
      item.sourceIndex < 0 ||
      item.sourceIndex >= totalPages
    ) {
      throw new ProcessingError(
        `Invalid source page index ${item.sourceIndex + 1} for ${totalPages}-page PDF.`
      );
    }
  }

  const outDoc = await PDFDocument.create();
  const copiedPages = await outDoc.copyPages(
    srcDoc,
    plan.map((item) => item.sourceIndex)
  );

  for (let i = 0; i < copiedPages.length; i += 1) {
    const page = copiedPages[i];
    const delta = plan[i].rotationDelta;
    if (delta !== 0) {
      const currentAngle = page.getRotation().angle;
      page.setRotation(degrees((currentAngle + delta) % 360));
    }
    outDoc.addPage(page);
  }

  const blob = await savePdfBlob(outDoc);
  return {
    blob,
    filename: buildOutputFilename(filename, "organized", "pdf"),
  };
}

/**
 * Export an organized PDF from a browser File according to the page plan.
 */
export async function organizePdfFile(
  file: File,
  plan: readonly OrganizePagePlanItem[]
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return organizePdfBytes(bytes, file.name, plan);
}

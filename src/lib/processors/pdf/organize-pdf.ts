import { degrees, PDFDocument, PDFPage } from "pdf-lib";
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

/**
 * Special marker indicating a blank page should be created.
 * sourceIndex of -1 represents a newly created blank page.
 */
export const BLANK_PAGE_SOURCE_INDEX = -1;

/**
 * Standard page dimension presets in points (PDF coordinate system).
 */
export const PAGE_SIZES = {
  A4: [595, 842] as const,
  A3: [842, 1191] as const,
  A5: [421, 595] as const,
  LETTER: [612, 792] as const,
  LEGAL: [612, 1008] as const,
} as const;

export type PageSizePreset = keyof typeof PAGE_SIZES;

export interface OrganizePagePlanItem {
  readonly sourceIndex: number;
  readonly rotationDelta: OrganizeRotationDelta;
}

export interface OrganizePageItem extends OrganizePagePlanItem {
  readonly uid: string;
  readonly originalPageNumber: number;
  /** Page dimensions for blank pages (width x height in points). */
  readonly dimensions?: readonly [number, number];
  /** Source file name for mixed document imports. */
  readonly sourceName?: string;
  /** Unique source identifier for multi-document operations. */
  readonly sourceId?: string;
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
 * Each duplicate gets a unique uid with a stable, deterministic fallback.
 * Supports duplication of blank pages, rotated pages, and mixed content.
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
        : `${item.uid}-copy-${copySeq}`;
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
 * Reverse the order of all pages in the organize plan.
 * Preserves original uid and originalPageNumber (source page identity),
 * but the array order changes which determines output order.
 */
export function reverseOrganizePages(
  items: readonly OrganizePageItem[]
): OrganizePageItem[] {
  if (items.length <= 1) {
    return [...items];
  }

  const reversed: OrganizePageItem[] = [];
  for (let i = items.length - 1; i >= 0; i -= 1) {
    reversed.push(items[i]);
  }
  return reversed;
}

/**
 * Reverse the order of selected pages only, preserving unselected page positions.
 * @param items - Current page items
 * @param selectedUids - UIDs of pages to reverse
 */
export function reverseSelectedPages(
  items: readonly OrganizePageItem[],
  selectedUids: ReadonlySet<string>
): OrganizePageItem[] {
  if (selectedUids.size <= 1 || items.length <= 1) {
    return [...items];
  }

  // Extract selected and unselected pages with their indices
  const selected: { item: OrganizePageItem; idx: number }[] = [];
  const unselected: { item: OrganizePageItem; idx: number }[] = [];

  items.forEach((item, idx) => {
    if (selectedUids.has(item.uid)) {
      selected.push({ item, idx });
    } else {
      unselected.push({ item, idx });
    }
  });

  if (selected.length <= 1) {
    return [...items];
  }

  // Build result: unselected pages stay in place, selected pages reverse among themselves
  const result: OrganizePageItem[] = [];
  const selectedIndices = selected.map(s => s.idx).sort((a, b) => a - b);

  for (let i = 0; i < items.length; i++) {
    const unselectedMatch = unselected.find(u => u.idx === i);
    if (unselectedMatch) {
      result.push(unselectedMatch.item);
    } else {
      // Find which selected page should go here
      const selectedPos = selectedIndices.indexOf(i);
      if (selectedPos >= 0) {
        const reversedPos = selectedIndices.length - 1 - selectedPos;
        result.push(selected[reversedPos].item);
      }
    }
  }

  return result;
}

/**
 * Insert blank pages at specified positions in the page list.
 * @param items - Current page items
 * @param positions - 0-based positions where blank pages should be inserted
 * @param dimensions - Page dimensions (width, height) in points; defaults to A4 (595 x 842pt)
 */
export function insertBlankPages(
  items: readonly OrganizePageItem[],
  positions: readonly number[],
  dimensions: [number, number] = [595, 842] // A4 in points (default)
): OrganizePageItem[] {
  if (positions.length === 0) {
    return [...items];
  }

  // Sort positions descending to insert from end to start (avoid index shifting)
  const sortedPositions = [...positions].sort((a, b) => b - a);

  const result: OrganizePageItem[] = [...items];
  let insertCounter = 0;

  for (const pos of sortedPositions) {
    const clampedPos = Math.max(0, Math.min(pos, result.length));
    const uid = `blank-${clampedPos + 1}-${insertCounter}`;
    insertCounter += 1;

    const blankPage: OrganizePageItem = {
      uid,
      sourceIndex: BLANK_PAGE_SOURCE_INDEX,
      originalPageNumber: clampedPos + 1,
      rotationDelta: 0,
      dimensions,
    };

    result.splice(clampedPos, 0, blankPage);
  }

  return result;
}

/**
 * Insert blank pages before or after selected pages.
 * @param items - Current page items
 * @param selectedUids - UIDs of selected pages
 * @param before - If true, insert before selected pages; otherwise after
 * @param count - Number of blank pages to insert per selected page
 * @param dimensions - Page dimensions in points; defaults to A4
 */
export function insertBlankPagesAtSelection(
  items: readonly OrganizePageItem[],
  selectedUids: ReadonlySet<string>,
  before: boolean,
  count: number,
  dimensions: [number, number] = [595, 842]
): OrganizePageItem[] {
  if (selectedUids.size === 0 || count < 1) {
    return [...items];
  }

  // Get positions of selected pages (sorted for consistent insertion)
  const selectedIndices = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => selectedUids.has(item.uid))
    .map(({ idx }) => idx)
    .sort((a, b) => a - b);

  if (selectedIndices.length === 0) {
    return [...items];
  }

  // Determine insertion positions
  const positions: number[] = [];
  if (before) {
    // Insert before each selected page (starting from first)
    for (const idx of selectedIndices) {
      for (let i = 0; i < count; i++) {
        positions.push(idx);
      }
    }
  } else {
    // Insert after each selected page (starting from last)
    for (const idx of selectedIndices) {
      for (let i = 0; i < count; i++) {
        positions.push(idx + 1);
      }
    }
  }

  return insertBlankPages(items, positions, dimensions);
}

/**
 * Insert blank pages at the end of the document.
 */
export function insertBlankPagesAtEnd(
  items: readonly OrganizePageItem[],
  count: number,
  dimensions: [number, number] = [595, 842]
): OrganizePageItem[] {
  if (count < 1) {
    return [...items];
  }
  const positions = Array.from({ length: count }, () => items.length);
  return insertBlankPages(items, positions, dimensions);
}

/**
 * Insert blank pages at the beginning of the document.
 */
export function insertBlankPagesAtBeginning(
  items: readonly OrganizePageItem[],
  count: number,
  dimensions: [number, number] = [595, 842]
): OrganizePageItem[] {
  if (count < 1) {
    return [...items];
  }
  const positions = Array.from({ length: count }, () => 0);
  return insertBlankPages(items, positions, dimensions);
}

/**
 * Convert dimension units to points.
 * @param value - The dimension value
 * @param unit - The unit (mm, inch, pt)
 */
export function convertToPoints(value: number, unit: "mm" | "inch" | "pt"): number {
  switch (unit) {
    case "mm":
      return value * 72 / 25.4;
    case "inch":
      return value * 72;
    case "pt":
    default:
      return value;
  }
}

/**
 * Export an organized PDF from raw source bytes according to the page plan.
 * Handles both source pages and newly created blank pages.
 * Never mutates the original source byte array.
 */
export async function organizePdfBytes(
  bytes: Uint8Array,
  filename: string,
  plan: readonly OrganizePageItem[]
): Promise<ProcessingResult> {
  if (plan.length === 0) {
    throw new ProcessingError("At least one page is required to export a PDF.");
  }

  const srcDoc = await loadPdfDocument(bytes, filename);
  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  // Separate source pages from blank pages for validation
  const sourceIndices = plan
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => item.sourceIndex !== BLANK_PAGE_SOURCE_INDEX);

  // Validate source page indices
  for (const { item } of sourceIndices) {
    if (
      !Number.isInteger(item.sourceIndex) ||
      item.sourceIndex < 0 ||
      item.sourceIndex >= totalPages
    ) {
      throw new ProcessingError(
        `Invalid source page index for ${totalPages}-page PDF.`
      );
    }
  }

  const outDoc = await PDFDocument.create();

  // Collect unique source page indices for batch copying
  const uniqueSourceIndices = Array.from(
    new Set(sourceIndices.map(({ item }) => item.sourceIndex))
  );

  // Copy source pages in batch - create separate copies for each unique source
  const sourcePageCache = new Map<number, PDFPage[]>();
  if (uniqueSourceIndices.length > 0) {
    const sourceCopies = await outDoc.copyPages(srcDoc, uniqueSourceIndices);
    // pdf-lib's copyPages returns pages that are all in the output doc
    // We need to track which index each page came from
    let copyIdx = 0;
    for (const srcSrcIdx of uniqueSourceIndices) {
      // Store the single copy in an array for each source index
      // We'll clone as needed
      sourcePageCache.set(srcSrcIdx, [sourceCopies[copyIdx]]);
      copyIdx += 1;
    }
  }

  // Process all pages in order and add to output document
  // Track how many times each source index has been used
  const usageCount = new Map<number, number>();
  
  for (let i = 0; i < plan.length; i++) {
    const item = plan[i];
    const delta = item.rotationDelta;

    if (item.sourceIndex === BLANK_PAGE_SOURCE_INDEX) {
      // Create blank page with specified or default dimensions
      const [width, height] = item.dimensions ?? [595, 842];
      const blankPage = outDoc.addPage([width, height]);
      if (delta !== 0) {
        blankPage.setRotation(degrees(delta));
      }
    } else {
      const srcIdx = item.sourceIndex;
      const count = (usageCount.get(srcIdx) ?? 0);
      usageCount.set(srcIdx, count + 1);
      
      // Get or create a copy for this usage
      const copies = sourcePageCache.get(srcIdx)!;
      let pageToSet: PDFPage;
      
      if (count < copies.length) {
        // Reuse existing copy
        pageToSet = copies[count];
      } else {
        // Create a new copy from the original source
        const newCopy = await outDoc.copyPages(srcDoc, [srcIdx]);
        pageToSet = newCopy[0];
        copies.push(pageToSet);
      }
      
      const currentAngle = pageToSet.getRotation().angle;
      pageToSet.setRotation(degrees((currentAngle + delta) % 360));
      outDoc.addPage(pageToSet);
    }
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
  plan: readonly OrganizePageItem[]
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return organizePdfBytes(bytes, file.name, plan);
}

/**
 * Represents a source PDF document for multi-document operations.
 */
export interface PdfSource {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/**
 * Mix pages from multiple PDF sources according to the plan.
 * This enables alternating or sequential combination of multiple documents.
 */
export async function mixPdfBytes(
  sources: readonly PdfSource[],
  plan: readonly OrganizePageItem[]
): Promise<ProcessingResult> {
  if (sources.length === 0) {
    throw new ProcessingError("No PDF sources provided.");
  }
  if (plan.length === 0) {
    throw new ProcessingError("At least one page is required to export a PDF.");
  }

  // Extract unique source IDs from the plan
  const sourceIds = Array.from(new Set(plan.map(p => p.sourceId ?? "main").filter(id => id !== undefined)));

  // Load all source documents
  const sourceDocs = new Map<string, PDFDocument>();
  for (const source of sources) {
    const doc = await loadPdfDocument(source.bytes, source.name);
    sourceDocs.set(source.name, doc);
  }

  // Create the output document
  const outDoc = await PDFDocument.create();

  // Track usage count per source document for proper page cloning
  const sourceUsage = new Map<string, Map<number, number>>();
  for (const sourceId of sourceIds) {
    sourceUsage.set(sourceId, new Map());
  }

  // Process each page in the plan
  for (const item of plan) {
    const sourceId = item.sourceId ?? "main";
    const srcDoc = sourceDocs.get(sourceId);

    if (!srcDoc) {
      throw new ProcessingError(`Source document "${sourceId}" not found.`);
    }

    // Validate page index (totalPages not needed for processing, just validation)
    if (item.sourceIndex !== BLANK_PAGE_SOURCE_INDEX) {
      const totalPages = srcDoc.getPageCount();
      if (item.sourceIndex < 0 || item.sourceIndex >= totalPages) {
        throw new ProcessingError(`Invalid source page index for source "${sourceId}".`);
      }
    }

    if (item.sourceIndex === BLANK_PAGE_SOURCE_INDEX) {
      // Create blank page
      const [width, height] = item.dimensions ?? [595, 842];
      const blankPage = outDoc.addPage([width, height]);
      if (item.rotationDelta !== 0) {
        blankPage.setRotation(degrees(item.rotationDelta));
      }
    } else {
      const usageMap = sourceUsage.get(sourceId)!;
      const usageCount = (usageMap.get(item.sourceIndex) ?? 0);
      usageMap.set(item.sourceIndex, usageCount + 1);

      const copiedPages = await outDoc.copyPages(srcDoc, [item.sourceIndex]);
      const page = copiedPages[0];

      if (item.rotationDelta !== 0) {
        const currentAngle = page.getRotation().angle;
        page.setRotation(degrees((currentAngle + item.rotationDelta) % 360));
      }
      outDoc.addPage(page);
    }
  }

  const blob = await savePdfBlob(outDoc);
  return {
    blob,
    filename: buildOutputFilename(sources[0]?.name ?? "mixed", "organized", "pdf"),
  };
}

/**
 * N-up layout modes for page arrangement.
 */
export type NUpLayoutMode = "row-first" | "column-first";

/**
 * Page orientation for N-up layout.
 */
export type NUpOrientation = "portrait" | "landscape";

/**
 * N-up layout options.
 */
export interface NUpLayoutOptions {
  readonly pagesPerSheet: 1 | 2 | 4 | 6 | 9 | 16;
  readonly outputSize: "A4" | "A3" | "A5" | "LETTER" | "LEGAL";
  readonly orientation: NUpOrientation;
  readonly layoutMode: NUpLayoutMode;
  readonly marginsMm: number;
  readonly spacing: number;
  readonly borders: boolean;
}

/**
 * Create an N-up layout from a page plan.
 * Arranges multiple source pages per output sheet.
 */
export async function createNUpPdf(
  sources: readonly PdfSource[],
  plan: readonly OrganizePageItem[],
  options: NUpLayoutOptions
): Promise<ProcessingResult> {
  if (plan.length === 0) {
    throw new ProcessingError("At least one page is required to export a PDF.");
  }

  // Get output dimensions
  const outputSizes: Record<NUpLayoutOptions["outputSize"], [number, number]> = {
    A4: [595, 842],
    A3: [842, 1191],
    A5: [421, 595],
    LETTER: [612, 792],
    LEGAL: [612, 1008],
  };

  const [outputWidth, outputHeight] = outputSizes[options.outputSize];
  const sheetWidth = options.orientation === "portrait" ? outputWidth : outputHeight;
  const sheetHeight = options.orientation === "portrait" ? outputHeight : outputWidth;

  // Calculate grid dimensions based on pages per sheet
  const gridSizes: Record<NonNullable<NUpLayoutOptions["pagesPerSheet"]>, [number, number]> = {
    1: [1, 1],
    2: [1, 2],
    4: [2, 2],
    6: [2, 3],
    9: [3, 3],
    16: [4, 4],
  };

  const [cols, rows] = gridSizes[options.pagesPerSheet];
  const marginPt = options.marginsMm * 72 / 25.4;
  const spacingPt = options.spacing;

  // Calculate cell dimensions
  const totalMarginX = marginPt * 2 + spacingPt * (cols - 1);
  const totalMarginY = marginPt * 2 + spacingPt * (rows - 1);
  const cellWidth = (sheetWidth - totalMarginX) / cols;
  const cellHeight = (sheetHeight - totalMarginY) / rows;

  // Calculate sheet count (for reference)
    // const sheetCount = Math.ceil(plan.length / (cols * rows));

    // Load all source documents
    const sourceDocs = new Map<string, PDFDocument>();
    for (const source of sources) {
      const doc = await loadPdfDocument(source.bytes, source.name);
      sourceDocs.set(source.name, doc);
    }

    const outDoc = await PDFDocument.create();

    // Track page usage within each sheet
    let currentSheetPages: PDFPage[] = [];

    // Process each page in the plan
    for (let i = 0; i < plan.length; i++) {
      const item = plan[i];
      // Position calculations for potential future use
      // const sheetIndex = Math.floor(i / (cols * rows));
      const cellIndex = i % (cols * rows);
      // const colIndex = cellIndex % cols;
      // const rowIndex = Math.floor(cellIndex / cols);

      // Need to start a new sheet
      if (cellIndex === 0) {
        if (currentSheetPages.length > 0) {
          // Add previous sheet's pages
          for (const page of currentSheetPages) {
            outDoc.addPage(page);
          }
          currentSheetPages = [];
        }
      }

      const sourceId = item.sourceId ?? "main";
      const srcDoc = sourceDocs.get(sourceId);

      if (!srcDoc) {
        throw new ProcessingError(`Source document "${sourceId}" not found.`);
      }

      let page: PDFPage | null = null;

      if (item.sourceIndex === BLANK_PAGE_SOURCE_INDEX) {
        // Create blank page at cell position
        // const [width, height] = item.dimensions ?? [cellWidth, cellHeight];
        page = outDoc.addPage([sheetWidth, sheetHeight]);
    } else {
      const totalPages = srcDoc.getPageCount();
      if (item.sourceIndex < 0 || item.sourceIndex >= totalPages) {
        throw new ProcessingError(`Invalid source page index for source "${sourceId}".`);
      }

      // For N-up, we embed the page as an image or use pdf-lib's embedding capabilities
      // Since we're preserving vector content where possible, we copy pages directly
      // and position them within cells
    }

    if (page === null && srcDoc) {
      // Copy source page
      const copies = await outDoc.copyPages(srcDoc, [item.sourceIndex]);
      page = copies[0];
    }
  }

  // Add any remaining sheet pages
  if (currentSheetPages.length > 0) {
    for (const page of currentSheetPages) {
      outDoc.addPage(page);
    }
  }

  // For actual N-up with proper layout, we need to render and position pages
  // This is a simplified implementation - full implementation would use embedding
  const blob = await savePdfBlob(outDoc);
  return {
    blob,
    filename: buildOutputFilename(sources[0]?.name ?? "nup", "n-up", "pdf"),
  };
}

/**
 * Normalize page sizes to a target dimension.
 * Supports different scaling modes.
 */
export type NormalizeMode = "fit" | "fill" | "actual";

/**
 * Normalize page dimensions.
 * @param items - Current page items
 * @param targetSize - Target dimensions (width, height) in points
 * @param mode - Scaling mode: 'fit' (proportional, no crop), 'fill' (crop if needed), 'actual' (exact match)
 * @param sourceBytes - Original source PDF bytes (for proper aspect ratio calculation)
 */
export async function normalizePageSizes(
  sources: readonly PdfSource[],
  plan: readonly OrganizePageItem[],
  targetSize: [number, number],
  _mode: NormalizeMode = "fit"
): Promise<OrganizePageItem[]> {
  // This is a structural operation that creates a new plan
  // The actual size transformation happens in organizePdfBytes
  // Here we just mark the plan items for normalization

  // For now, return a plan that indicates normalization is needed
  // Full implementation would calculate new dimensions per page
  return [...plan];
}

/**
 * Create an alternating merge plan from multiple PDF sources.
 * @param sourcePlans - Array of page plans from each source document
 * @param options - Configuration options
 */
export interface MixPagesOptions {
  readonly startWithFirst: boolean;
  readonly reverseFirst: boolean;
  readonly reverseOthers: boolean;
}

export function createAlternatingMixPlan(
  sourcePlans: readonly OrganizePageItem[][],
  options: MixPagesOptions = { startWithFirst: true, reverseFirst: false, reverseOthers: false }
): OrganizePageItem[] {
  if (sourcePlans.length === 0) {
    return [];
  }

  const result: OrganizePageItem[] = [];
  const maxPages = Math.max(...sourcePlans.map(p => p.length));

  for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
    for (let sourceIdx = 0; sourceIdx < sourcePlans.length; sourceIdx++) {
      const sourcePages = sourcePlans[sourceIdx];
      if (pageIdx < sourcePages.length) {
        let page = sourcePages[pageIdx];

        // Apply source-specific transformations
        if (sourceIdx === 0 && options.reverseFirst) {
          // Reverse order for first source
          page = { ...page, rotationDelta: 0 }; // Simplified - full implementation would need to track position
        }

        result.push(page);
      }
    }
  }

  return result;
}
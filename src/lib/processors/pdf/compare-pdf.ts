import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import type { ProcessingResult } from "@/types/file-tool";

export type DiffSensitivity = "low" | "medium" | "high";

export interface PageDimensionsInfo {
  readonly pageIndex: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

export interface PdfDocumentSummary {
  readonly filename: string;
  readonly pageCount: number;
  readonly title: string;
  readonly author: string;
  readonly subject: string;
  readonly pages: readonly PageDimensionsInfo[];
}

export interface TextDiffLine {
  readonly kind: "unchanged" | "added" | "removed";
  readonly text: string;
}

export type PageComparisonStatus =
  | "unchanged"
  | "modified"
  | "added"
  | "removed"
  | "reordered";

export interface AlignedPagePair {
  readonly pairIndex: number;
  readonly pageIndexA: number | null;
  readonly pageIndexB: number | null;
  readonly status: PageComparisonStatus;
  readonly textSimilarity: number;
  readonly textDiff: readonly TextDiffLine[];
  readonly addedLines: number;
  readonly removedLines: number;
  readonly dimensionChanged: boolean;
  readonly rotationChanged: boolean;
}

export interface VisualDiffMetrics {
  readonly width: number;
  readonly height: number;
  readonly totalPixels: number;
  readonly diffPixels: number;
  readonly diffPercent: number;
  readonly previewAUrl: string | null;
  readonly previewBUrl: string | null;
  readonly diffOverlayUrl: string | null;
}

export interface DocumentComparisonResult {
  readonly summaryA: PdfDocumentSummary;
  readonly summaryB: PdfDocumentSummary;
  readonly pairs: readonly AlignedPagePair[];
  readonly counts: {
    readonly unchanged: number;
    readonly modified: number;
    readonly added: number;
    readonly removed: number;
    readonly reordered: number;
  };
}

const SENSITIVITY_THRESHOLD: Record<DiffSensitivity, number> = {
  low: 48,
  medium: 24,
  high: 10,
};

/**
 * Inspect and validate a PDF byte array, extracting page count, dimensions, rotation, and metadata.
 */
export async function inspectPdfForCompare(
  bytes: Uint8Array,
  filename: string
): Promise<PdfDocumentSummary> {
  if (!bytes || bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty.`);
  }
  const doc = await loadPdfDocument(bytes, filename);
  const pageCount = doc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError(`"${filename}" contains no pages.`);
  }

  const pages: PageDimensionsInfo[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const rotation = (((page.getRotation().angle % 360) + 360) % 360) as number;
    pages.push({ pageIndex: i, width, height, rotation });
  }

  return {
    filename,
    pageCount,
    title: doc.getTitle() ?? "",
    author: doc.getAuthor() ?? "",
    subject: doc.getSubject() ?? "",
    pages,
  };
}

/**
 * Normalize extracted PDF text to reduce whitespace/line-ending noise.
 */
export function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join("\n")
    .trim();
}

/**
 * Compute token-based similarity in [0, 1] between two normalized strings.
 */
export function computeTextSimilarity(textA: string, textB: string): number {
  const normA = normalizeExtractedText(textA);
  const normB = normalizeExtractedText(textB);
  if (normA === normB) return 1;
  if (normA.length === 0 || normB.length === 0) return 0;

  const tokensA = normA.split(/\s+/);
  const tokensB = normB.split(/\s+/);
  const freqA = new Map<string, number>();
  for (const t of tokensA) freqA.set(t, (freqA.get(t) ?? 0) + 1);

  let overlap = 0;
  for (const t of tokensB) {
    const count = freqA.get(t) ?? 0;
    if (count > 0) {
      overlap += 1;
      freqA.set(t, count - 1);
    }
  }

  return (2 * overlap) / (tokensA.length + tokensB.length);
}

/**
 * Compute a line-level LCS diff between two texts.
 * Falls back to bounded block diff for unusually large line counts (> 1200).
 */
export function computeLineDiff(
  textA: string,
  textB: string
): readonly TextDiffLine[] {
  const normA = normalizeExtractedText(textA);
  const normB = normalizeExtractedText(textB);
  if (!normA && !normB) return [];

  const linesA = normA ? normA.split("\n") : [];
  const linesB = normB ? normB.split("\n") : [];

  if (linesA.length * linesB.length > 360_000) {
    // Bounded fallback for very large pages
    const out: TextDiffLine[] = [];
    const setB = new Set(linesB);
    const setA = new Set(linesA);
    for (const l of linesA) {
      out.push({ kind: setB.has(l) ? "unchanged" : "removed", text: l });
    }
    for (const l of linesB) {
      if (!setA.has(l)) out.push({ kind: "added", text: l });
    }
    return out;
  }

  const m = linesA.length;
  const n = linesB.length;
  const dp: Uint32Array[] = Array.from(
    { length: m + 1 },
    () => new Uint32Array(n + 1)
  );

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (linesA[i] === linesB[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: TextDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (linesA[i] === linesB[j]) {
      result.push({ kind: "unchanged", text: linesA[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ kind: "removed", text: linesA[i] });
      i += 1;
    } else {
      result.push({ kind: "added", text: linesB[j] });
      j += 1;
    }
  }
  while (i < m) {
    result.push({ kind: "removed", text: linesA[i] });
    i += 1;
  }
  while (j < n) {
    result.push({ kind: "added", text: linesB[j] });
    j += 1;
  }

  return result;
}

/**
 * Align pages between Version A and Version B, detecting unchanged, modified,
 * reordered, inserted (added), and deleted (removed) pages.
 */
export function alignDocumentPages(
  summaryA: PdfDocumentSummary,
  textsA: readonly string[],
  summaryB: PdfDocumentSummary,
  textsB: readonly string[]
): DocumentComparisonResult {
  const countA = summaryA.pageCount;
  const countB = summaryB.pageCount;
  const normA = textsA.map(normalizeExtractedText);
  const normB = textsB.map(normalizeExtractedText);

  const matchedB = new Set<number>();
  const matchForA = new Map<number, number>();

  // Pass 1: exact positional matches where content matches identically
  const minCount = Math.min(countA, countB);
  for (let i = 0; i < minCount; i += 1) {
    if (normA[i] === normB[i] && normA[i].length > 0) {
      matchForA.set(i, i);
      matchedB.add(i);
    }
  }

  // Pass 2: detect reordered exact/high-similarity matches across different indices
  for (let i = 0; i < countA; i += 1) {
    if (matchForA.has(i) || normA[i].length === 0) continue;
    for (let j = 0; j < countB; j += 1) {
      if (matchedB.has(j) || normB[j].length === 0) continue;
      if (normA[i] === normB[j] || computeTextSimilarity(normA[i], normB[j]) >= 0.95) {
        matchForA.set(i, j);
        matchedB.add(j);
        break;
      }
    }
  }

  // Pass 3: pair remaining same-index or sequential modified pages
  for (let i = 0; i < minCount; i += 1) {
    if (!matchForA.has(i) && !matchedB.has(i)) {
      const sim = computeTextSimilarity(normA[i], normB[i]);
      if (sim >= 0.25 || (normA[i] === "" && normB[i] === "")) {
        matchForA.set(i, i);
        matchedB.add(i);
      }
    }
  }

  const pairs: AlignedPagePair[] = [];
  const emittedB = new Set<number>();
  let pairIdx = 0;

  for (let i = 0; i < countA; i += 1) {
    const j = matchForA.get(i);
    if (j === undefined) {
      const diff = computeLineDiff(normA[i], "");
      pairs.push({
        pairIndex: pairIdx++,
        pageIndexA: i,
        pageIndexB: null,
        status: "removed",
        textSimilarity: 0,
        textDiff: diff,
        addedLines: 0,
        removedLines: diff.filter((d) => d.kind === "removed").length,
        dimensionChanged: false,
        rotationChanged: false,
      });
      continue;
    }

    // Emit any unmatched added pages in B that appear before j
    for (let b = 0; b < j; b += 1) {
      if (!matchedB.has(b) && !emittedB.has(b)) {
        emittedB.add(b);
        const diff = computeLineDiff("", normB[b]);
        pairs.push({
          pairIndex: pairIdx++,
          pageIndexA: null,
          pageIndexB: b,
          status: "added",
          textSimilarity: 0,
          textDiff: diff,
          addedLines: diff.filter((d) => d.kind === "added").length,
          removedLines: 0,
          dimensionChanged: false,
          rotationChanged: false,
        });
      }
    }

    emittedB.add(j);
    const metaA = summaryA.pages[i];
    const metaB = summaryB.pages[j];
    const dimChanged =
      Math.abs(metaA.width - metaB.width) > 1 ||
      Math.abs(metaA.height - metaB.height) > 1;
    const rotChanged = metaA.rotation !== metaB.rotation;
    const sim = computeTextSimilarity(normA[i], normB[j]);
    const diff = computeLineDiff(normA[i], normB[j]);
    const addedLines = diff.filter((d) => d.kind === "added").length;
    const removedLines = diff.filter((d) => d.kind === "removed").length;

    let status: PageComparisonStatus = "unchanged";
    if (i !== j && addedLines === 0 && removedLines === 0 && !dimChanged && !rotChanged) {
      status = "reordered";
    } else if (addedLines > 0 || removedLines > 0 || dimChanged || rotChanged) {
      status = "modified";
    }

    pairs.push({
      pairIndex: pairIdx++,
      pageIndexA: i,
      pageIndexB: j,
      status,
      textSimilarity: sim,
      textDiff: diff,
      addedLines,
      removedLines,
      dimensionChanged: dimChanged,
      rotationChanged: rotChanged,
    });
  }

  // Remaining added pages in B
  for (let b = 0; b < countB; b += 1) {
    if (!emittedB.has(b)) {
      const diff = computeLineDiff("", normB[b]);
      pairs.push({
        pairIndex: pairIdx++,
        pageIndexA: null,
        pageIndexB: b,
        status: "added",
        textSimilarity: 0,
        textDiff: diff,
        addedLines: diff.filter((d) => d.kind === "added").length,
        removedLines: 0,
        dimensionChanged: false,
        rotationChanged: false,
      });
    }
  }

  const counts = {
    unchanged: pairs.filter((p) => p.status === "unchanged").length,
    modified: pairs.filter((p) => p.status === "modified").length,
    added: pairs.filter((p) => p.status === "added").length,
    removed: pairs.filter((p) => p.status === "removed").length,
    reordered: pairs.filter((p) => p.status === "reordered").length,
  };

  return { summaryA, summaryB, pairs, counts };
}

/**
 * Pure pixel-buffer comparison producing diff counts and an RGBA visual diff overlay buffer.
 */
export function comparePixelBuffers(
  bufA: Uint8ClampedArray,
  bufB: Uint8ClampedArray,
  width: number,
  height: number,
  sensitivity: DiffSensitivity = "medium"
): {
  diffPixels: number;
  totalPixels: number;
  diffPercent: number;
  overlayRgba: Uint8ClampedArray;
} {
  const totalPixels = Math.max(1, width * height);
  const expectedLen = totalPixels * 4;
  if (bufA.length < expectedLen || bufB.length < expectedLen) {
    throw new ProcessingError("Pixel buffers do not match target dimensions.");
  }

  const threshold = SENSITIVITY_THRESHOLD[sensitivity];
  const overlayRgba = new Uint8ClampedArray(expectedLen);
  let diffPixels = 0;

  for (let p = 0; p < expectedLen; p += 4) {
    const dr = Math.abs(bufA[p] - bufB[p]);
    const dg = Math.abs(bufA[p + 1] - bufB[p + 1]);
    const db = Math.abs(bufA[p + 2] - bufB[p + 2]);
    const maxDelta = Math.max(dr, dg, db);

    if (maxDelta > threshold) {
      diffPixels += 1;
      overlayRgba[p] = 220;
      overlayRgba[p + 1] = 38;
      overlayRgba[p + 2] = 38;
      overlayRgba[p + 3] = 190;
    } else {
      // Subtle dimmed context
      const gray = Math.round((bufB[p] + bufB[p + 1] + bufB[p + 2]) / 3);
      overlayRgba[p] = gray;
      overlayRgba[p + 1] = gray;
      overlayRgba[p + 2] = gray;
      overlayRgba[p + 3] = 40;
    }
  }

  return {
    diffPixels,
    totalPixels,
    diffPercent: (diffPixels / totalPixels) * 100,
    overlayRgba,
  };
}

/**
 * Extract normalized per-page text from a PDF in the browser using pdfjs-dist.
 */
export async function extractPdfPagesText(
  bytes: Uint8Array
): Promise<string[]> {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  try {
    const doc = await loadingTask.promise;
    const texts: string[] = [];
    try {
      for (let i = 1; i <= doc.numPages; i += 1) {
        const page = await doc.getPage(i);
        try {
          const content = await page.getTextContent();
          const line = content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ");
          texts.push(normalizeExtractedText(line));
        } finally {
          page.cleanup();
        }
      }
    } finally {
      await doc.cleanup();
    }
    return texts;
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

/**
 * Render a pair of pages to normalized canvases in the browser and compute visual pixel diffs.
 */
export async function renderVisualPageDiff(
  bytesA: Uint8Array | null,
  pageIndexA: number | null,
  bytesB: Uint8Array | null,
  pageIndexB: number | null,
  sensitivity: DiffSensitivity = "medium"
): Promise<VisualDiffMetrics> {
  const pdfjs = await getPdfJs();

  async function renderSingle(
    bytes: Uint8Array | null,
    pageIdx: number | null,
    targetWidth?: number,
    targetHeight?: number
  ): Promise<{
    url: string | null;
    rgba: Uint8ClampedArray | null;
    width: number;
    height: number;
  }> {
    if (!bytes || pageIdx === null) {
      return { url: null, rgba: null, width: 0, height: 0 };
    }
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
    let canvas: HTMLCanvasElement | null = null;
    try {
      const doc = await task.promise;
      const page = await doc.getPage(pageIdx + 1);
      try {
        const base = page.getViewport({ scale: 1.0 });
        const scale = targetWidth
          ? targetWidth / base.width
          : Math.min(1.4, Math.max(0.8, 720 / base.width));
        const viewport = page.getViewport({ scale });
        const w = targetWidth ?? Math.max(1, Math.floor(viewport.width));
        const h = targetHeight ?? Math.max(1, Math.floor(viewport.height));

        canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return { url: null, rgba: null, width: w, height: h };

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;

        const imgData = ctx.getImageData(0, 0, w, h);
        const url = canvas.toDataURL("image/png");
        return { url, rgba: imgData.data, width: w, height: h };
      } finally {
        page.cleanup();
        await doc.cleanup();
      }
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      await task.destroy().catch(() => {});
    }
  }

  const resA = await renderSingle(bytesA, pageIndexA);
  const resB = await renderSingle(
    bytesB,
    pageIndexB,
    resA.width > 0 ? resA.width : undefined,
    resA.height > 0 ? resA.height : undefined
  );

  if (!resA.rgba || !resB.rgba || resA.width === 0 || resA.height === 0) {
    return {
      width: resA.width || resB.width,
      height: resA.height || resB.height,
      totalPixels: 0,
      diffPixels: 0,
      diffPercent: resA.rgba || resB.rgba ? 100 : 0,
      previewAUrl: resA.url,
      previewBUrl: resB.url,
      diffOverlayUrl: null,
    };
  }

  const diff = comparePixelBuffers(
    resA.rgba,
    resB.rgba,
    resA.width,
    resA.height,
    sensitivity
  );

  let diffOverlayUrl: string | null = null;
  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = resA.width;
  overlayCanvas.height = resA.height;
  const octx = overlayCanvas.getContext("2d");
  if (octx) {
    const imgData = octx.createImageData(resA.width, resA.height);
    imgData.data.set(diff.overlayRgba);
    octx.putImageData(imgData, 0, 0);
    diffOverlayUrl = overlayCanvas.toDataURL("image/png");
  }
  overlayCanvas.width = 0;
  overlayCanvas.height = 0;

  return {
    width: resA.width,
    height: resA.height,
    totalPixels: diff.totalPixels,
    diffPixels: diff.diffPixels,
    diffPercent: diff.diffPercent,
    previewAUrl: resA.url,
    previewBUrl: resB.url,
    diffOverlayUrl,
  };
}

/**
 * Generate a downloadable Markdown comparison report.
 */
export function buildComparisonReport(
  result: DocumentComparisonResult
): ProcessingResult {
  const lines: string[] = [
    "# KagojKit PDF Comparison Report",
    "",
    `- **Original (A):** ${result.summaryA.filename} (${result.summaryA.pageCount} pages)`,
    `- **Modified (B):** ${result.summaryB.filename} (${result.summaryB.pageCount} pages)`,
    `- **Summary:** ${result.counts.unchanged} unchanged, ${result.counts.modified} modified, ${result.counts.reordered} reordered, ${result.counts.added} added, ${result.counts.removed} removed`,
    "",
    "## Page-by-Page Breakdown",
    "",
  ];

  for (const pair of result.pairs) {
    const labelA =
      pair.pageIndexA !== null ? `Page ${pair.pageIndexA + 1}` : "—";
    const labelB =
      pair.pageIndexB !== null ? `Page ${pair.pageIndexB + 1}` : "—";
    lines.push(
      `### Pair ${pair.pairIndex + 1}: A=${labelA} vs B=${labelB} — **${pair.status.toUpperCase()}**`
    );
    lines.push(
      `- Text similarity: ${(pair.textSimilarity * 100).toFixed(1)}% | +${pair.addedLines} added / -${pair.removedLines} removed lines`
    );
    if (pair.dimensionChanged) lines.push("- Page dimensions changed.");
    if (pair.rotationChanged) lines.push("- Page rotation changed.");
    for (const d of pair.textDiff) {
      if (d.kind === "added") lines.push(`  + ${d.text}`);
      if (d.kind === "removed") lines.push(`  - ${d.text}`);
    }
    lines.push("");
  }

  const reportBytes = new TextEncoder().encode(lines.join("\n"));
  return {
    blob: createBlob(reportBytes, "text/markdown;charset=utf-8"),
    filename: buildOutputFilename(
      result.summaryA.filename,
      "comparison-report",
      "md"
    ),
  };
}

/**
 * Compare two browser PDF Files locally in memory.
 */
export async function comparePdfFiles(
  fileA: File,
  fileB: File
): Promise<{
  bytesA: Uint8Array;
  bytesB: Uint8Array;
  comparison: DocumentComparisonResult;
}> {
  const [bytesA, bytesB] = await Promise.all([
    readFileAsBytes(fileA),
    readFileAsBytes(fileB),
  ]);
  const [summaryA, summaryB] = await Promise.all([
    inspectPdfForCompare(bytesA, fileA.name),
    inspectPdfForCompare(bytesB, fileB.name),
  ]);
  const [textsA, textsB] = await Promise.all([
    extractPdfPagesText(bytesA),
    extractPdfPagesText(bytesB),
  ]);
  const comparison = alignDocumentPages(summaryA, textsA, summaryB, textsB);
  return { bytesA, bytesB, comparison };
}


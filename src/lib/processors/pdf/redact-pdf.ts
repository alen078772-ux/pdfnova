import { PDFDocument, PDFName, PDFArray } from "pdf-lib";import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { canvasToBlob } from "@/lib/processors/shared/canvas";
import type { ProcessingResult } from "@/types/file-tool";

export type RedactionFillStyle = "black" | "white";

export interface RedactionRegion {
  readonly id: string;
  readonly pageIndex: number;
  /** Normalized 0..1 from visual left edge of rendered page */
  readonly xNorm: number;
  /** Normalized 0..1 from visual top edge of rendered page */
  readonly yNorm: number;
  /** Normalized 0..1 relative to visual page width */
  readonly widthNorm: number;
  /** Normalized 0..1 relative to visual page height */
  readonly heightNorm: number;
  readonly fill: RedactionFillStyle;
  readonly label?: string;
}

export interface RedactPdfOptions {
  readonly regions: readonly RedactionRegion[];
  readonly renderScale?: number;
  readonly clearMetadata?: boolean;
}

export interface RasterizedRedactedPage {
  readonly pngBytes: Uint8Array;
  readonly visualWidthPt: number;
  readonly visualHeightPt: number;
}

export type PageRasterizer = (params: {
  sourceBytes: Uint8Array;
  pageIndex: number;
  regions: readonly RedactionRegion[];
  renderScale: number;
}) => Promise<RasterizedRedactedPage>;

export const REDACTION_RENDER_SCALE = 2.0; // ~144 DPI for 72pt PDF pages
export const MAX_REDACTION_CANVAS_PIXELS = 25_000_000;
const MIN_SAFE_RENDER_SCALE = 0.5;
const MAX_LABEL_LENGTH = 32;

export const REDACT_PDF_DISCLOSURE: readonly string[] = [
  "Redacted pages are rasterized locally into pixels with redaction regions burned in, then rebuilt into a fresh PDF page with zero original text, vector streams, annotations, or form fields.",
  "Because affected pages are flattened to high-resolution images, text on redacted pages is no longer selectable or searchable.",
  "Unaffected pages are copied without source annotations or document-level attachments; document Info and XMP metadata are always stripped for the redacted output.",
];

/**
 * Sanitize optional redaction box label text.
 */
export function sanitizeRedactionLabel(label?: string): string {
  if (!label) return "";
  return label.trim().slice(0, MAX_LABEL_LENGTH);
}

/**
 * Clamp normalized redaction rectangle to [0, 1] visual page bounds.
 */
export function normalizeRedactionRect(region: {
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  heightNorm: number;
}): {
  xNorm: number;
  yNorm: number;
  widthNorm: number;
  heightNorm: number;
} {
  let x = region.xNorm;
  let y = region.yNorm;
  let w = region.widthNorm;
  let h = region.heightNorm;

  if (w < 0) {
    x += w;
    w = Math.abs(w);
  }
  if (h < 0) {
    y += h;
    h = Math.abs(h);
  }

  w = Number.isFinite(w) ? Math.max(0.005, Math.min(1, w)) : 0.1;
  h = Number.isFinite(h) ? Math.max(0.005, Math.min(1, h)) : 0.05;
  x = Number.isFinite(x) ? Math.max(0, Math.min(1 - w, x)) : 0;
  y = Number.isFinite(y) ? Math.max(0, Math.min(1 - h, y)) : 0;
  return { xNorm: x, yNorm: y, widthNorm: w, heightNorm: h };
}

/**
 * Convert normalized visual top-left coordinates to integer canvas pixels,
 * rounding outward (floor origin, ceil extent) so edge pixels of sensitive text are covered.
 */
export function regionNormToCanvasRect(
  region: {
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
  },
  canvasWidth: number,
  canvasHeight: number
): { x: number; y: number; width: number; height: number } {
  const norm = normalizeRedactionRect(region);
  const x1 = Math.max(0, Math.floor(norm.xNorm * canvasWidth));
  const y1 = Math.max(0, Math.floor(norm.yNorm * canvasHeight));
  const x2 = Math.min(
    canvasWidth,
    Math.ceil((norm.xNorm + norm.widthNorm) * canvasWidth)
  );
  const y2 = Math.min(
    canvasHeight,
    Math.ceil((norm.yNorm + norm.heightNorm) * canvasHeight)
  );
  return {
    x: x1,
    y: y1,
    width: Math.max(1, x2 - x1),
    height: Math.max(1, y2 - y1),
  };
}

/**
 * Compute a memory-safe rasterization scale within MAX_REDACTION_CANVAS_PIXELS.
 * Throws ProcessingError if page dimensions are invalid or exceed memory limits even at minimum scale.
 */
export function computeSafeRenderScale(
  pageWidthPt: number,
  pageHeightPt: number,
  requestedScale = REDACTION_RENDER_SCALE
): number {
  if (
    !Number.isFinite(pageWidthPt) ||
    !Number.isFinite(pageHeightPt) ||
    pageWidthPt <= 0 ||
    pageHeightPt <= 0
  ) {
    throw new ProcessingError("PDF page has invalid dimensions.");
  }

  const desired = Math.max(
    MIN_SAFE_RENDER_SCALE,
    Math.min(3.0, requestedScale)
  );
  const basePixels = pageWidthPt * pageHeightPt;
  const maxAllowedScale = Math.sqrt(MAX_REDACTION_CANVAS_PIXELS / basePixels);

  if (maxAllowedScale < MIN_SAFE_RENDER_SCALE) {
    throw new ProcessingError(
      "PDF page dimensions exceed safe browser memory limits for high-resolution redaction."
    );
  }

  return Math.min(desired, maxAllowedScale);
}

/**
 * Default browser-only PDF.js + Canvas rasterizer that burns redaction regions
 * directly into rendered pixel data and releases all temporary resources.
 */
export const renderRedactedPageViaPdfJs: PageRasterizer = async ({
  sourceBytes,
  pageIndex,
  regions,
  renderScale,
}) => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new ProcessingError(
      "Secure redaction requires browser canvas rasterization; refusing overlay-only fallback."
    );
  }

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(sourceBytes) });
  let canvas: HTMLCanvasElement | null = null;

  try {
    const doc = await loadingTask.promise;
    const page = await doc.getPage(pageIndex + 1);
    try {
      const baseViewport = page.getViewport({ scale: 1.0 });
      const safeScale = computeSafeRenderScale(
        baseViewport.width,
        baseViewport.height,
        renderScale
      );
      const viewport = page.getViewport({ scale: safeScale });

      canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new ProcessingError(
          "Could not acquire 2D canvas context for secure redaction."
        );
      }

      // White background ensures transparent areas flatten cleanly
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;

      // Burn each redaction region directly into the rendered pixel buffer
      for (const region of regions) {
        const pxRect = regionNormToCanvasRect(
          region,
          canvas.width,
          canvas.height
        );
        const isWhite = region.fill === "white";
        ctx.fillStyle = isWhite ? "#ffffff" : "#000000";
        ctx.fillRect(pxRect.x, pxRect.y, pxRect.width, pxRect.height);

        if (isWhite) {
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = 1;
          ctx.strokeRect(pxRect.x, pxRect.y, pxRect.width, pxRect.height);
        }

        const label = sanitizeRedactionLabel(region.label);
        if (label && pxRect.width >= 40 && pxRect.height >= 16) {
          const fontPx = Math.max(
            9,
            Math.min(18, Math.floor(pxRect.height * 0.45))
          );
          ctx.font = `bold ${fontPx}px system-ui, sans-serif`;
          ctx.fillStyle = isWhite ? "#0f172a" : "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(
            label,
            pxRect.x + pxRect.width / 2,
            pxRect.y + pxRect.height / 2,
            Math.max(10, pxRect.width - 8)
          );
        }
      }

      const pngBlob = await canvasToBlob(canvas, "image/png");
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

      return {
        pngBytes,
        visualWidthPt: baseViewport.width,
        visualHeightPt: baseViewport.height,
      };
    } finally {
      page.cleanup();
      await doc.cleanup();
    }
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    await loadingTask.destroy().catch(() => {});
  }
};

/**
 * Permanently redact selected regions by rasterizing affected pages, burning redactions into pixel data,
 * and reconstructing a fresh PDF without retaining original content on affected pages.
 */
export async function redactPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: RedactPdfOptions,
  rasterizer: PageRasterizer = renderRedactedPageViaPdfJs
): Promise<ProcessingResult> {
  if (!options.regions || options.regions.length === 0) {
    throw new ProcessingError(
      "Select at least one redaction region before applying redaction."
    );
  }

  const srcDoc = await loadPdfDocument(bytes, filename);
  const pageCount = srcDoc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const regionsByPage = new Map<number, RedactionRegion[]>();
  for (const region of options.regions) {
    if (
      !Number.isInteger(region.pageIndex) ||
      region.pageIndex < 0 ||
      region.pageIndex >= pageCount
    ) {
      throw new ProcessingError(
        `Redaction page ${region.pageIndex + 1} is outside the ${pageCount}-page document.`
      );
    }
    const list = regionsByPage.get(region.pageIndex) ?? [];
    list.push({
      ...region,
      ...normalizeRedactionRect(region),
      label: sanitizeRedactionLabel(region.label),
    });
    regionsByPage.set(region.pageIndex, list);
  }

  // Build a completely fresh output PDF so affected pages carry zero source objects, streams, annotations, or forms
  const outDoc = await PDFDocument.create();
  outDoc.setTitle("");
  outDoc.setAuthor("");
  outDoc.setSubject("");
  outDoc.setKeywords([]);
  outDoc.setCreator("KagojKit");
  outDoc.setProducer("KagojKit");
  outDoc.catalog.delete(PDFName.of("Metadata"));

  const renderScale = options.renderScale ?? REDACTION_RENDER_SCALE;

  for (let i = 0; i < pageCount; i += 1) {
    const pageRegions = regionsByPage.get(i);
    if (pageRegions && pageRegions.length > 0) {
      const rasterized = await rasterizer({
        sourceBytes: bytes,
        pageIndex: i,
        regions: pageRegions,
        renderScale,
      });
      if (
        !rasterized ||
        !Number.isFinite(rasterized.visualWidthPt) ||
        !Number.isFinite(rasterized.visualHeightPt) ||
        rasterized.visualWidthPt <= 0 ||
        rasterized.visualHeightPt <= 0 ||
        rasterized.pngBytes.length === 0
      ) {
        throw new ProcessingError("Redaction rasterization returned invalid page data.");
      }
      const embedded = await outDoc.embedPng(rasterized.pngBytes);
      const outPage = outDoc.addPage([
        rasterized.visualWidthPt,
        rasterized.visualHeightPt,
      ]);
      outPage.node.delete(PDFName.of("Annots"));
      outPage.node.delete(PDFName.of("Metadata"));
      outPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: rasterized.visualWidthPt,
        height: rasterized.visualHeightPt,
      });
    } else {
      const srcPage = srcDoc.getPage(i);
      // Strip source page-level sensitive structures before copying so their
      // referenced objects are not carried into the fresh output PDF.
      for (const key of [
        "Annots",
        "Metadata",
        "PieceInfo",
        "Thumb",
        "B",
        "StructParents",
        "Tabs",
        "AA",
        "OpenAction",
        "PresSteps",
        "LastModified",
      ]) {
        srcPage.node.delete(PDFName.of(key));
      }
      const [copied] = await outDoc.copyPages(srcDoc, [i]);
      copied.node.delete(PDFName.of("Annots"));
      copied.node.delete(PDFName.of("Metadata"));
      copied.node.delete(PDFName.of("PieceInfo"));
      copied.node.delete(PDFName.of("Thumb"));
      copied.node.delete(PDFName.of("B"));
      copied.node.delete(PDFName.of("StructParents"));
      copied.node.delete(PDFName.of("Tabs"));
      copied.node.delete(PDFName.of("AA"));
      copied.node.delete(PDFName.of("OpenAction"));
      copied.node.delete(PDFName.of("PresSteps"));
      copied.node.delete(PDFName.of("LastModified"));
      outDoc.addPage(copied);
    }
  }

  const outBytes = await outDoc.save();
  if (outBytes.byteLength === 0) {
    throw new ProcessingError("Generated redacted PDF was empty.");
  }

  // Reopen and validate the reconstructed output PDF before allowing download
  const verifiedDoc = await PDFDocument.load(outBytes);
  if (verifiedDoc.getPageCount() !== pageCount) {
    throw new ProcessingError(
      "Redacted PDF verification failed: page count mismatch."
    );
  }

  const rawOutput = new TextDecoder("latin1").decode(outBytes);
  const forbiddenObjectKeys = ["/AcroForm", "/Names", "/Outlines", "/OpenAction", "/AA", "/Metadata"];
  for (const key of forbiddenObjectKeys) {
    if (rawOutput.includes(key)) {
      // Names can legitimately appear in "names" words; only catalog-level document keys are checked via object key patterns.
      if (key !== "/Names" || rawOutput.includes("/Names <<")) {
        throw new ProcessingError(`Redacted PDF verification failed: forbidden document structure ${key}.`);
      }
    }
  }

  for (let i = 0; i < verifiedDoc.getPageCount(); i += 1) {
    const page = verifiedDoc.getPage(i);
    const annots = page.node.get(PDFName.of("Annots"));
    if (annots instanceof PDFArray && annots.size() > 0) {
      throw new ProcessingError(`Redacted PDF verification failed: annotations remain on page ${i + 1}.`);
    }
    if (annots && !(annots instanceof PDFArray)) {
      throw new ProcessingError(`Redacted PDF verification failed: annotations remain on page ${i + 1}.`);
    }
    if (page.node.get(PDFName.of("Metadata"))) {
      throw new ProcessingError(`Redacted PDF verification failed: page metadata remains on page ${i + 1}.`);
    }
  }

  return {
    blob: createBlob(outBytes, "application/pdf"),
    filename: buildOutputFilename(filename, "redacted", "pdf"),
  };
}

/**
 * Redact a browser PDF File locally without uploading bytes to any server.
 */
export async function redactPdfFile(
  file: File,
  options: RedactPdfOptions
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return redactPdfBytes(bytes, file.name, options);
}


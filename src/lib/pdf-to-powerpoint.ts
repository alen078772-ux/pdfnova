import { validateOcrPdfInput } from "@/lib/processors/pdf/ocr-pdf";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export const MAX_PDF_PPTX_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PDF_PPTX_PAGES = 150;
export const MAX_SLIDE_PIXEL_DIM = 2200;

export const PDF_TO_PPTX_DISCLOSURE: readonly string[] = [
  "Each PDF page is rendered locally as a high-resolution PNG slide image to preserve visual layout, fonts, and graphics.",
  "Text and vector elements inside exported slides are rasterized images rather than individually editable PowerPoint text boxes.",
  "Processing runs 100% in your browser; documents never leave your device.",
];

export interface RenderedPdfSlidePage {
  readonly pageNumber: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly pngBase64DataUrl: string;
}

export interface PdfToPowerPointBackend {
  renderPdfToSlideImages(
    pdfBytes: Uint8Array,
    targetScale: number,
    onPageRendered?: (pageNumber: number, totalPages: number) => void,
    signal?: AbortSignal
  ): Promise<readonly RenderedPdfSlidePage[]>;
}

export interface PdfToPowerPointOptions {
  readonly renderScale?: number;
  readonly signal?: AbortSignal;
}

export interface PdfToPowerPointProgress {
  readonly stage: "validating" | "rendering" | "building-pptx" | "done";
  readonly currentPage: number;
  readonly totalPages: number;
  readonly percent: number;
  readonly message: string;
}

export interface PdfToPowerPointExecutionResult {
  readonly pptxResult: ProcessingResult;
  readonly slideCount: number;
  readonly slideWidthIn: number;
  readonly slideHeightIn: number;
  readonly hasMixedDimensions: boolean;
  readonly warnings: readonly string[];
}

/**
 * Compute bounded render scale so high-DPI export never upscales excessively or exhausts canvas memory.
 */
export function computeBoundedRenderScale(
  widthPt: number,
  heightPt: number,
  requestedScale = 2.0
): number {
  const safeRequested = Math.max(1.0, Math.min(2.5, requestedScale));
  const maxDim = Math.max(widthPt, heightPt, 1);
  const maxAllowedScale = MAX_SLIDE_PIXEL_DIM / maxDim;
  return Math.max(0.5, Math.min(safeRequested, maxAllowedScale));
}

/**
 * Compute proportional contain-fit placement (in inches) for a page inside a slide.
 */
export function computeSlideImageBox(
  pageWidthPt: number,
  pageHeightPt: number,
  slideWidthIn: number,
  slideHeightIn: number
): {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
} {
  const pageAspect = pageWidthPt / Math.max(1, pageHeightPt);
  const slideAspect = slideWidthIn / Math.max(0.1, slideHeightIn);

  if (Math.abs(pageAspect - slideAspect) < 0.005) {
    return { x: 0, y: 0, w: slideWidthIn, h: slideHeightIn };
  }

  if (pageAspect > slideAspect) {
    const w = slideWidthIn;
    const h = w / pageAspect;
    return { x: 0, y: (slideHeightIn - h) / 2, w, h };
  }

  const h = slideHeightIn;
  const w = h * pageAspect;
  return { x: (slideWidthIn - w) / 2, y: 0, w, h };
}

/**
 * Default browser backend using pdfjs-dist and offscreen HTML5 Canvas2D with immediate memory release.
 */
export function createBrowserPdfToPowerPointBackend(): PdfToPowerPointBackend {
  return {
    async renderPdfToSlideImages(
      pdfBytes,
      targetScale,
      onPageRendered,
      signal
    ) {
      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: pdfBytes.slice(),
        useWorkerFetch: false,
      });

      const pdf = await loadingTask.promise;
      const totalPages = pdf.numPages;
      const slides: RenderedPdfSlidePage[] = [];

      try {
        for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
          if (signal?.aborted) {
            throw new ProcessingError("PDF to PowerPoint conversion was cancelled.");
          }
          const page = await pdf.getPage(pageNumber);
          const baseViewport = page.getViewport({ scale: 1 });
          const boundedScale = computeBoundedRenderScale(
            baseViewport.width,
            baseViewport.height,
            targetScale
          );
          const viewport = page.getViewport({ scale: boundedScale });

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            page.cleanup();
            throw new ProcessingError(
              `Failed to allocate 2D canvas for page ${pageNumber}.`
            );
          }

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          try {
            await page.render({
              canvasContext: ctx,
              canvas,
              viewport,
            }).promise;
            const pngBase64DataUrl = canvas.toDataURL("image/png");
            slides.push({
              pageNumber,
              widthPt: baseViewport.width,
              heightPt: baseViewport.height,
              pngBase64DataUrl,
            });
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
          }

          onPageRendered?.(pageNumber, totalPages);
        }
      } finally {
        await loadingTask.destroy();
      }

      return slides;
    },
  };
}

/**
 * Convert PDF bytes into an editable-ready PPTX slide deck entirely in browser memory.
 */
export async function convertPdfBytesToPowerPoint(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToPowerPointOptions = {},
  backend: PdfToPowerPointBackend = createBrowserPdfToPowerPointBackend(),
  onProgress?: (update: PdfToPowerPointProgress) => void
): Promise<PdfToPowerPointExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("PDF to PowerPoint conversion was cancelled.");
  }
  if (pdfBytes.byteLength > MAX_PDF_PPTX_BYTES) {
    throw new ProcessingError(
      `"${filename}" exceeds the 50 MB maximum PDF file size.`
    );
  }

  onProgress?.({
    stage: "validating",
    currentPage: 0,
    totalPages: 0,
    percent: 5,
    message: "Validating PDF structure...",
  });

  const pdfDoc = await validateOcrPdfInput(pdfBytes, filename);
  const totalPages = pdfDoc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError(`"${filename}" contains 0 pages.`);
  }
  if (totalPages > MAX_PDF_PPTX_PAGES) {
    throw new ProcessingError(
      `"${filename}" has ${totalPages} pages, exceeding the ${MAX_PDF_PPTX_PAGES}-page safety limit.`
    );
  }

  onProgress?.({
    stage: "rendering",
    currentPage: 0,
    totalPages,
    percent: 15,
    message: `Rendering ${totalPages} PDF page(s) locally...`,
  });

  const renderedSlides = await backend.renderPdfToSlideImages(
    pdfBytes,
    options.renderScale ?? 2.0,
    (pageNum, total) => {
      onProgress?.({
        stage: "rendering",
        currentPage: pageNum,
        totalPages: total,
        percent: 15 + Math.round((pageNum / total) * 60),
        message: `Rendered page ${pageNum} of ${total}...`,
      });
    },
    options.signal
  );

  if (renderedSlides.length === 0) {
    throw new ProcessingError("No slides were generated from the PDF.");
  }

  onProgress?.({
    stage: "building-pptx",
    currentPage: renderedSlides.length,
    totalPages: renderedSlides.length,
    percent: 82,
    message: "Building PowerPoint (.pptx) presentation...",
  });

  const first = renderedSlides[0];
  const slideWidthIn = Math.max(1, Number((first.widthPt / 72).toFixed(3)));
  const slideHeightIn = Math.max(1, Number((first.heightPt / 72).toFixed(3)));

  const hasMixedDimensions = renderedSlides.some(
    (s) =>
      Math.abs(s.widthPt - first.widthPt) > 2 ||
      Math.abs(s.heightPt - first.heightPt) > 2
  );

  const warnings: string[] = [];
  if (hasMixedDimensions) {
    warnings.push(
      "This PDF contains mixed page dimensions. Slides were sized to page 1 and other pages were proportionally centered without distortion."
    );
  }

  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.title = sanitizeBaseName(filename);
  pptx.author = "KagojKit";
  pptx.company = "KagojKit Browser Engine";

  pptx.defineLayout({
    name: "KAGOJKIT_CUSTOM",
    width: slideWidthIn,
    height: slideHeightIn,
  });
  pptx.layout = "KAGOJKIT_CUSTOM";

  for (const slideData of renderedSlides) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    const box = computeSlideImageBox(
      slideData.widthPt,
      slideData.heightPt,
      slideWidthIn,
      slideHeightIn
    );
    slide.addImage({
      data: slideData.pngBase64DataUrl,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
    });
  }

  const pptxOutput = await pptx.write({ outputType: "uint8array" });
  const pptxBytes =
    pptxOutput instanceof Uint8Array
      ? pptxOutput
      : new Uint8Array(pptxOutput as ArrayBuffer);

  const blob = createBlob(pptxBytes, PPTX_MIME_TYPE);
  const outFilename = buildOutputFilename(filename, "slides", "pptx");

  onProgress?.({
    stage: "done",
    currentPage: renderedSlides.length,
    totalPages: renderedSlides.length,
    percent: 100,
    message: "PowerPoint (.pptx) presentation ready.",
  });

  return {
    pptxResult: {
      filename: outFilename,
      blob,
    },
    slideCount: renderedSlides.length,
    slideWidthIn,
    slideHeightIn,
    hasMixedDimensions,
    warnings,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPdfFileToPowerPoint(
  file: File,
  options?: PdfToPowerPointOptions,
  backend?: PdfToPowerPointBackend,
  onProgress?: (update: PdfToPowerPointProgress) => void
): Promise<PdfToPowerPointExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToPowerPoint(
    bytes,
    file.name,
    options,
    backend,
    onProgress
  );
}


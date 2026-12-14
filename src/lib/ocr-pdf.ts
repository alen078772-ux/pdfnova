import {
  OCR_LANGUAGE_OPTIONS,
  OCR_LOCAL_CORE_PATH,
  OCR_LOCAL_LANG_PATH,
  OCR_LOCAL_WORKER_PATH,
  createBrowserOcrBackend,
  mapOcrBboxToPdfPlacement,
  normalizeTesseractData,
  runOcrPdfBytes,
  runOcrPdfFile,
  validateOcrLanguage,
  validateOcrPdfInput,
  type OcrBackend,
  type OcrLanguageCode,
  type OcrPageSummary,
  type OcrPdfExecutionResult,
  type OcrPdfOptions,
  type OcrProgressUpdate,
} from "@/lib/processors/pdf/ocr-pdf";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { readFileAsBytes } from "@/lib/processors/shared/files";

export {
  OCR_LANGUAGE_OPTIONS,
  OCR_LOCAL_CORE_PATH,
  OCR_LOCAL_LANG_PATH,
  OCR_LOCAL_WORKER_PATH,
  createBrowserOcrBackend,
  mapOcrBboxToPdfPlacement,
  normalizeTesseractData,
  runOcrPdfBytes,
  runOcrPdfFile,
  validateOcrLanguage,
  validateOcrPdfInput,
  type OcrBackend,
  type OcrLanguageCode,
  type OcrPageSummary,
  type OcrPdfExecutionResult,
  type OcrPdfOptions,
  type OcrProgressUpdate,
};

export type OcrQualityPreset = "standard" | "high" | "ultra";

export interface OcrQualityConfig {
  readonly id: OcrQualityPreset;
  readonly label: string;
  readonly renderScale: number;
  readonly approximateDpi: number;
}

export const OCR_QUALITY_PRESETS: readonly OcrQualityConfig[] = [
  {
    id: "standard",
    label: "Standard (~110 DPI — Faster)",
    renderScale: 1.5,
    approximateDpi: 110,
  },
  {
    id: "high",
    label: "High (~150 DPI — Recommended)",
    renderScale: 2.0,
    approximateDpi: 150,
  },
  {
    id: "ultra",
    label: "Ultra (~180 DPI — Small Text)",
    renderScale: 2.5,
    approximateDpi: 180,
  },
];

export interface EnhancedOcrOptions extends OcrPdfOptions {
  readonly qualityPreset?: OcrQualityPreset;
  readonly skipPagesWithText?: boolean;
}

/**
 * Inspect PDF pages to determine which pages already have selectable text vs. scanned/image-only pages.
 */
export async function detectScannedPagesInPdf(
  pdfBytes: Uint8Array,
  candidatePages: readonly number[]
): Promise<{
  readonly scannedPages: number[];
  readonly textPages: number[];
}> {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: pdfBytes.slice(),
    useWorkerFetch: false,
  });

  const scannedPages: number[] = [];
  const textPages: number[] = [];

  try {
    const pdf = await loadingTask.promise;
    for (const pageNum of candidatePages) {
      if (pageNum < 1 || pageNum > pdf.numPages) continue;
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const hasSelectableText = content.items.some(
        (it) => "str" in it && typeof it.str === "string" && it.str.trim().length > 0
      );
      if (hasSelectableText) {
        textPages.push(pageNum);
      } else {
        scannedPages.push(pageNum);
      }
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }

  return { scannedPages, textPages };
}

/**
 * Resolve render scale from quality preset or explicit renderScale.
 */
export function resolveOcrRenderScale(options: EnhancedOcrOptions): number {
  if (options.renderScale !== undefined) {
    return Math.max(1.0, Math.min(3.0, options.renderScale));
  }
  const preset = OCR_QUALITY_PRESETS.find((p) => p.id === options.qualityPreset);
  return preset ? preset.renderScale : 2.0;
}

/**
 * Run browser-side OCR with quality presets and optional skipping of pages that already contain selectable text.
 */
export async function runEnhancedOcrPdfBytes(
  pdfBytes: Uint8Array,
  filename: string,
  options: EnhancedOcrOptions,
  backend?: OcrBackend,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrPdfExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("OCR processing was cancelled.");
  }

  const doc = await validateOcrPdfInput(pdfBytes, filename);
  const totalPages = doc.getPageCount();
  const candidatePages =
    options.pageNumbers && options.pageNumbers.length > 0
      ? [...new Set(options.pageNumbers)].filter(
          (p) => p >= 1 && p <= totalPages
        )
      : Array.from({ length: totalPages }, (_, idx) => idx + 1);

  let targetPages = candidatePages;
  const extraWarnings: string[] = [];

  if (options.skipPagesWithText && !backend && typeof document !== "undefined") {
    const { scannedPages, textPages } = await detectScannedPagesInPdf(
      pdfBytes,
      candidatePages
    );
    if (textPages.length > 0 && scannedPages.length > 0) {
      targetPages = scannedPages;
      extraWarnings.push(
        `Skipped ${textPages.length} page(s) (${textPages.join(", ")}) that already contain selectable text; preserved them in the output PDF.`
      );
    } else if (textPages.length > 0 && scannedPages.length === 0) {
      extraWarnings.push(
        "All selected pages already contain selectable text; OCR ran as requested."
      );
    }
  }

  const result = await runOcrPdfBytes(
    pdfBytes,
    filename,
    {
      ...options,
      pageNumbers: targetPages,
      renderScale: resolveOcrRenderScale(options),
    },
    backend,
    onProgress
  );

  return {
    ...result,
    warnings: [...extraWarnings, ...result.warnings],
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function runEnhancedOcrPdfFile(
  file: File,
  options: EnhancedOcrOptions,
  backend?: OcrBackend,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return runEnhancedOcrPdfBytes(bytes, file.name, options, backend, onProgress);
}


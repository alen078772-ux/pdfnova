import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type OcrLanguageCode = "eng" | "ben" | "hin" | "eng+ben" | "eng+hin";

export interface OcrLanguageOption {
  readonly code: OcrLanguageCode;
  readonly label: string;
  readonly description: string;
}

export const OCR_LANGUAGE_OPTIONS: readonly OcrLanguageOption[] = [
  {
    code: "eng",
    label: "English (eng)",
    description: "Fastest initialization (~4 MB traineddata cached locally).",
  },
  {
    code: "ben",
    label: "Bengali (ben)",
    description: "Bengali script OCR (~14 MB traineddata cached in browser).",
  },
  {
    code: "hin",
    label: "Hindi (hin)",
    description: "Devanagari script OCR (~14 MB traineddata cached in browser).",
  },
  {
    code: "eng+ben",
    label: "English + Bengali (eng+ben)",
    description: "Bilingual documents with English and Bengali text.",
  },
  {
    code: "eng+hin",
    label: "English + Hindi (eng+hin)",
    description: "Bilingual documents with English and Hindi text.",
  },
];

export const OCR_LOCAL_WORKER_PATH = "/tesseract/worker.min.js";
export const OCR_LOCAL_CORE_PATH = "/tesseract";
export const OCR_LOCAL_LANG_PATH = "/tesseract/lang-data";

export interface OcrWordBox {
  readonly text: string;
  readonly confidence: number;
  readonly bbox: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  };
}

export interface OcrPageRecognition {
  readonly pageNumber: number;
  readonly text: string;
  readonly confidence: number;
  readonly words: readonly OcrWordBox[];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly failed?: boolean;
  readonly warning?: string;
}

export interface OcrProgressUpdate {
  readonly stage:
    | "initializing"
    | "loading-pdf"
    | "recognizing"
    | "building-pdf"
    | "verifying"
    | "done";
  readonly currentPage: number;
  readonly totalPages: number;
  readonly overallPercent: number;
  readonly pagePercent: number;
  readonly message: string;
}

export interface OcrPdfOptions {
  readonly language: OcrLanguageCode;
  readonly pageNumbers?: readonly number[];
  readonly renderScale?: number;
  readonly signal?: AbortSignal;
}

export interface OcrPageSummary {
  readonly pageNumber: number;
  readonly characterCount: number;
  readonly wordCount: number;
  readonly confidence: number;
  readonly status: "ocr_ok" | "no_text" | "low_confidence" | "failed";
  readonly warning?: string;
}

export interface OcrPdfExecutionResult {
  readonly searchablePdf: ProcessingResult;
  readonly extractedTextFile: ProcessingResult;
  readonly totalPagesInPdf: number;
  readonly processedPagesCount: number;
  readonly averageConfidence: number;
  readonly extractedText: string;
  readonly pageSummaries: readonly OcrPageSummary[];
  readonly warnings: readonly string[];
  readonly verifiedSearchable: boolean;
}

export interface OcrWorkerAdapter {
  recognize(
    image: HTMLCanvasElement | Uint8Array | string
  ): Promise<{
    readonly text: string;
    readonly confidence: number;
    readonly words: readonly OcrWordBox[];
  }>;
  terminate(): Promise<void>;
}

export interface OcrBackend {
  createWorker(
    language: OcrLanguageCode,
    onWorkerProgress?: (pct: number, status: string) => void
  ): Promise<OcrWorkerAdapter>;
  renderPdfPages(
    pdfBytes: Uint8Array,
    targetPages: readonly number[],
    renderScale: number,
    onPageReady?: (pageNumber: number) => void
  ): Promise<{
    readonly totalPages: number;
    readonly pages: readonly {
      readonly pageNumber: number;
      readonly canvas: HTMLCanvasElement | Uint8Array;
      readonly width: number;
      readonly height: number;
      readonly release: () => void;
    }[];
  }>;
  extractTextFromPdfBytes(pdfBytes: Uint8Array): Promise<string>;
}

/**
 * Validate OCR language code against supported list.
 */
export function validateOcrLanguage(language: string): OcrLanguageCode {
  const match = OCR_LANGUAGE_OPTIONS.find((opt) => opt.code === language);
  if (!match) {
    throw new ProcessingError(`Unsupported OCR language "${language}".`);
  }
  return match.code;
}

/**
 * Check if PDF bytes start with a valid %PDF- header and are not encrypted.
 */
export async function validateOcrPdfInput(
  bytes: Uint8Array,
  filename: string
): Promise<PDFDocument> {
  if (bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  const headerSlice = new TextDecoder("latin1").decode(
    bytes.slice(0, Math.min(bytes.byteLength, 1024))
  );
  if (!headerSlice.includes("%PDF-")) {
    throw new ProcessingError(
      `"${filename}" does not appear to be a valid PDF file.`
    );
  }
  const rawAscii = new TextDecoder("latin1").decode(bytes);
  if (/\/Encrypt\b/.test(rawAscii)) {
    throw new ProcessingError(
      `"${filename}" is password-protected or encrypted. Unlock it first before running OCR.`
    );
  }
  try {
    return await PDFDocument.load(bytes, { ignoreEncryption: false });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/encrypt/i.test(msg)) {
      throw new ProcessingError(
        `"${filename}" is encrypted and cannot be processed without unlocking.`
      );
    }
    throw new ProcessingError(
      `"${filename}" is malformed or corrupted and could not be opened for OCR.`
    );
  }
}

/**
 * Normalize Tesseract.js RecognizeResult data into flat text, confidence, and word bounding boxes.
 */
export function normalizeTesseractData(data: unknown): {
  readonly text: string;
  readonly confidence: number;
  readonly words: readonly OcrWordBox[];
} {
  if (!data || typeof data !== "object") {
    return { text: "", confidence: 0, words: [] };
  }
  const record = data as {
    text?: unknown;
    confidence?: unknown;
    words?: unknown;
    blocks?: unknown;
  };

  const text = typeof record.text === "string" ? record.text.trim() : "";
  const words: OcrWordBox[] = [];

  if (Array.isArray(record.words)) {
    for (const w of record.words) {
      if (isValidWordEntry(w)) {
        words.push(toWordBox(w));
      }
    }
  } else if (Array.isArray(record.blocks)) {
    for (const block of record.blocks) {
      const paragraphs = (block as { paragraphs?: unknown })?.paragraphs;
      if (!Array.isArray(paragraphs)) continue;
      for (const para of paragraphs) {
        const lines = (para as { lines?: unknown })?.lines;
        if (!Array.isArray(lines)) continue;
        for (const line of lines) {
          const lineWords = (line as { words?: unknown })?.words;
          if (!Array.isArray(lineWords)) continue;
          for (const w of lineWords) {
            if (isValidWordEntry(w)) {
              words.push(toWordBox(w));
            }
          }
        }
      }
    }
  }

  let confidence =
    typeof record.confidence === "number" && Number.isFinite(record.confidence)
      ? Math.max(0, Math.min(100, record.confidence))
      : 0;

  if (confidence === 0 && words.length > 0) {
    const sum = words.reduce((acc, w) => acc + w.confidence, 0);
    confidence = Math.round((sum / words.length) * 10) / 10;
  }

  return { text, confidence, words };
}

function isValidWordEntry(entry: unknown): entry is {
  text: string;
  confidence?: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
} {
  if (!entry || typeof entry !== "object") return false;
  const e = entry as Record<string, unknown>;
  if (typeof e.text !== "string" || e.text.trim().length === 0) return false;
  if (!e.bbox || typeof e.bbox !== "object") return false;
  const b = e.bbox as Record<string, unknown>;
  return (
    typeof b.x0 === "number" &&
    typeof b.y0 === "number" &&
    typeof b.x1 === "number" &&
    typeof b.y1 === "number"
  );
}

function toWordBox(entry: {
  text: string;
  confidence?: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}): OcrWordBox {
  return {
    text: entry.text.trim(),
    confidence:
      typeof entry.confidence === "number" && Number.isFinite(entry.confidence)
        ? Math.max(0, Math.min(100, entry.confidence))
        : 0,
    bbox: {
      x0: entry.bbox.x0,
      y0: entry.bbox.y0,
      x1: entry.bbox.x1,
      y1: entry.bbox.y1,
    },
  };
}

/**
 * Map a canvas OCR bounding box onto PDF page coordinates accounting for page rotation.
 */
export function mapOcrBboxToPdfPlacement(
  bbox: OcrWordBox["bbox"],
  canvasWidth: number,
  canvasHeight: number,
  pdfWidth: number,
  pdfHeight: number,
  rotationAngle: number
): {
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly rotateDeg: number;
} {
  const safeCanvasW = Math.max(1, canvasWidth);
  const safeCanvasH = Math.max(1, canvasHeight);
  const nx0 = Math.max(0, Math.min(1, bbox.x0 / safeCanvasW));
  const ny1 = Math.max(0, Math.min(1, bbox.y1 / safeCanvasH));
  const nh = Math.max(0.005, Math.min(1, (bbox.y1 - bbox.y0) / safeCanvasH));

  const normalizedRot = ((rotationAngle % 360) + 360) % 360;

  if (normalizedRot === 90) {
    return {
      x: ny1 * pdfWidth,
      y: nx0 * pdfHeight,
      fontSize: Math.max(4, nh * pdfWidth * 0.85),
      rotateDeg: 90,
    };
  }
  if (normalizedRot === 180) {
    return {
      x: (1 - nx0) * pdfWidth,
      y: ny1 * pdfHeight,
      fontSize: Math.max(4, nh * pdfHeight * 0.85),
      rotateDeg: 180,
    };
  }
  if (normalizedRot === 270) {
    return {
      x: (1 - ny1) * pdfWidth,
      y: (1 - nx0) * pdfHeight,
      fontSize: Math.max(4, nh * pdfWidth * 0.85),
      rotateDeg: 270,
    };
  }

  return {
    x: nx0 * pdfWidth,
    y: (1 - ny1) * pdfHeight,
    fontSize: Math.max(4, nh * pdfHeight * 0.85),
    rotateDeg: 0,
  };
}

/**
 * Filter a string to WinAnsi-encodable characters so StandardFonts.Helvetica never throws.
 */
export function toWinAnsiSafeText(input: string): string {
  // Keep printable ASCII + common Latin-1 supplement characters
  return input.replace(/[^\x20-\x7E\xA0-\xFF]/g, "").trim();
}

/**
 * Default browser backend using local Tesseract.js worker/WASM assets and pdfjs-dist.
 */
export function createBrowserOcrBackend(): OcrBackend {
  return {
    async createWorker(language, onWorkerProgress) {
      const { createWorker } = await import("tesseract.js");
      let worker;
      try {
        worker = await createWorker(language, undefined, {
          workerPath: OCR_LOCAL_WORKER_PATH,
          corePath: OCR_LOCAL_CORE_PATH,
          langPath: OCR_LOCAL_LANG_PATH,
          workerBlobURL: false,
          logger: (msg) => {
            if (typeof msg.progress === "number") {
              onWorkerProgress?.(
                Math.round(msg.progress * 100),
                msg.status || "processing"
              );
            }
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new ProcessingError(
          `Failed to initialize bundled local OCR assets for language "${language}" from ${OCR_LOCAL_LANG_PATH}. Reload the page or verify that the local Tesseract assets are accessible (${message}).`
        );
      }

      return {
        async recognize(image) {
          const result = await worker.recognize(
            image as HTMLCanvasElement,
            {},
            { text: true, blocks: true }
          );
          return normalizeTesseractData(result.data);
        },
        async terminate() {
          await worker.terminate();
        },
      };
    },

    async renderPdfPages(pdfBytes, targetPages, renderScale, onPageReady) {
      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: pdfBytes.slice(),
        useWorkerFetch: false,
      });
      const pdf = await loadingTask.promise;
      const totalPages = pdf.numPages;

      const pages: Array<{
        pageNumber: number;
        canvas: HTMLCanvasElement;
        width: number;
        height: number;
        release: () => void;
      }> = [];

      for (const pageNumber of targetPages) {
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new ProcessingError(
            `Failed to create 2D canvas for PDF page ${pageNumber}.`
          );
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext: ctx,
          canvas,
          viewport,
        }).promise;
        page.cleanup();
        onPageReady?.(pageNumber);

        pages.push({
          pageNumber,
          canvas,
          width: canvas.width,
          height: canvas.height,
          release: () => {
            canvas.width = 0;
            canvas.height = 0;
          },
        });
      }

      await loadingTask.destroy();
      return { totalPages, pages };
    },

    async extractTextFromPdfBytes(pdfBytes) {
      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: pdfBytes.slice(),
        useWorkerFetch: false,
      });
      const pdf = await loadingTask.promise;
      const chunks: string[] = [];
      for (let i = 1; i <= pdf.numPages; i += 1) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .trim();
        if (pageText) {
          chunks.push(pageText);
        }
        page.cleanup();
      }
      await loadingTask.destroy();
      return chunks.join("\n");
    },
  };
}

/**
 * Run browser-side OCR on selected PDF pages, overlay an invisible searchable text layer,
 * and verify text extraction on the exported PDF.
 */
export async function runOcrPdfBytes(
  pdfBytes: Uint8Array,
  filename: string,
  options: OcrPdfOptions,
  backend: OcrBackend = createBrowserOcrBackend(),
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrPdfExecutionResult> {
  const language = validateOcrLanguage(options.language);
  const renderScale = options.renderScale ?? 2.0;

  if (options.signal?.aborted) {
    throw new ProcessingError("OCR processing was cancelled.");
  }

  onProgress?.({
    stage: "loading-pdf",
    currentPage: 0,
    totalPages: 0,
    overallPercent: 5,
    pagePercent: 0,
    message: "Validating PDF structure...",
  });

  const sourceDoc = await validateOcrPdfInput(pdfBytes, filename);
  const totalPagesInPdf = sourceDoc.getPageCount();
  if (totalPagesInPdf === 0) {
    throw new ProcessingError(`"${filename}" contains 0 pages.`);
  }

  const targetPages =
    options.pageNumbers && options.pageNumbers.length > 0
      ? [...new Set(options.pageNumbers)]
          .filter((p) => p >= 1 && p <= totalPagesInPdf)
          .sort((a, b) => a - b)
      : Array.from({ length: totalPagesInPdf }, (_, idx) => idx + 1);

  if (targetPages.length === 0) {
    throw new ProcessingError("No valid pages selected for OCR.");
  }

  onProgress?.({
    stage: "initializing",
    currentPage: 0,
    totalPages: targetPages.length,
    overallPercent: 10,
    pagePercent: 0,
    message: `Initializing ${language} Tesseract WASM worker...`,
  });

  const worker = await backend.createWorker(language, (pct, status) => {
    onProgress?.({
      stage: "initializing",
      currentPage: 0,
      totalPages: targetPages.length,
      overallPercent: 10 + Math.round(pct * 0.1),
      pagePercent: pct,
      message: `OCR worker: ${status} (${pct}%)`,
    });
  });

  const renderedPages: Array<{
    readonly pageNumber: number;
    readonly canvas: HTMLCanvasElement | Uint8Array;
    readonly width: number;
    readonly height: number;
    readonly release: () => void;
  }> = [];

  try {
    if (options.signal?.aborted) {
      throw new ProcessingError("OCR processing was cancelled.");
    }

    const renderResult = await backend.renderPdfPages(
      pdfBytes,
      targetPages,
      renderScale
    );
    renderedPages.push(...renderResult.pages);

    const recognitions = new Map<number, OcrPageRecognition>();
    const warnings: string[] = [];

    for (let i = 0; i < renderedPages.length; i += 1) {
      if (options.signal?.aborted) {
        throw new ProcessingError("OCR processing was cancelled.");
      }

      const item = renderedPages[i];
      onProgress?.({
        stage: "recognizing",
        currentPage: i + 1,
        totalPages: renderedPages.length,
        overallPercent: 20 + Math.round((i / renderedPages.length) * 60),
        pagePercent: 0,
        message: `Running ${language} OCR on page ${item.pageNumber} (${i + 1} of ${renderedPages.length})...`,
      });

      try {
        const recognized = await worker.recognize(item.canvas);
        recognitions.set(item.pageNumber, {
          pageNumber: item.pageNumber,
          text: recognized.text,
          confidence: recognized.confidence,
          words: recognized.words,
          canvasWidth: item.width,
          canvasHeight: item.height,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        warnings.push(`Page ${item.pageNumber} OCR failed: ${errMsg}`);
        recognitions.set(item.pageNumber, {
          pageNumber: item.pageNumber,
          text: "",
          confidence: 0,
          words: [],
          canvasWidth: item.width,
          canvasHeight: item.height,
          failed: true,
          warning: errMsg,
        });
      } finally {
        item.release();
      }
    }

    onProgress?.({
      stage: "building-pdf",
      currentPage: renderedPages.length,
      totalPages: renderedPages.length,
      overallPercent: 85,
      pagePercent: 100,
      message: "Embedding invisible searchable text layer into PDF...",
    });

    const outDoc = await PDFDocument.create();
    const copiedPages = await outDoc.copyPages(
      sourceDoc,
      Array.from({ length: totalPagesInPdf }, (_, idx) => idx)
    );
    const helvetica = await outDoc.embedFont(StandardFonts.Helvetica);

    const pageSummaries: OcrPageSummary[] = [];
    const extractedSections: string[] = [];
    let hasNonWinAnsiText = false;

    for (let idx = 0; idx < copiedPages.length; idx += 1) {
      const pageNumber = idx + 1;
      const page = copiedPages[idx];
      outDoc.addPage(page);

      const rec = recognitions.get(pageNumber);
      if (!rec) {
        continue;
      }

      const { width: pdfWidth, height: pdfHeight } = page.getSize();
      const rotationAngle = page.getRotation().angle;

      if (rec.failed) {
        pageSummaries.push({
          pageNumber,
          characterCount: 0,
          wordCount: 0,
          confidence: 0,
          status: "failed",
          warning: rec.warning,
        });
        extractedSections.push(
          `--- Page ${pageNumber} ---\n[OCR failed: ${rec.warning ?? "Unknown error"}]`
        );
        continue;
      }

      if (rec.text.trim().length === 0) {
        pageSummaries.push({
          pageNumber,
          characterCount: 0,
          wordCount: 0,
          confidence: rec.confidence,
          status: "no_text",
          warning: "No detectable text found on this page.",
        });
        extractedSections.push(`--- Page ${pageNumber} ---\n[No detectable text]`);
        continue;
      }

      if (rec.confidence > 0 && rec.confidence < 60) {
        warnings.push(
          `Page ${pageNumber} has low OCR confidence (${rec.confidence.toFixed(1)}%). Verify extracted text carefully.`
        );
      }

      const status: OcrPageSummary["status"] =
        rec.confidence > 0 && rec.confidence < 60 ? "low_confidence" : "ocr_ok";

      pageSummaries.push({
        pageNumber,
        characterCount: rec.text.length,
        wordCount: rec.words.length > 0 ? rec.words.length : rec.text.split(/\s+/).length,
        confidence: rec.confidence,
        status,
        warning:
          status === "low_confidence"
            ? `Low confidence (${rec.confidence.toFixed(1)}%)`
            : undefined,
      });

      extractedSections.push(`--- Page ${pageNumber} ---\n${rec.text}`);

      if (rec.words.length > 0) {
        for (const word of rec.words) {
          const safeWord = toWinAnsiSafeText(word.text);
          if (safeWord.length === 0) {
            hasNonWinAnsiText = true;
            continue;
          }
          const placement = mapOcrBboxToPdfPlacement(
            word.bbox,
            rec.canvasWidth,
            rec.canvasHeight,
            pdfWidth,
            pdfHeight,
            rotationAngle
          );
          page.drawText(safeWord, {
            x: placement.x,
            y: placement.y,
            size: placement.fontSize,
            font: helvetica,
            color: rgb(0, 0, 0),
            opacity: 0,
            rotate: degrees(placement.rotateDeg),
          });
        }
      } else {
        const safeFallback = toWinAnsiSafeText(rec.text).slice(0, 500);
        if (safeFallback.length > 0) {
          page.drawText(safeFallback, {
            x: 16,
            y: Math.max(16, pdfHeight - 28),
            size: 8,
            font: helvetica,
            color: rgb(0, 0, 0),
            opacity: 0,
          });
        } else {
          hasNonWinAnsiText = true;
        }
      }
    }

    if (hasNonWinAnsiText) {
      warnings.push(
        "Non-Latin (Bengali/Hindi) OCR text is preserved 100% in the Extracted TXT download and preview; the PDF invisible WinAnsi layer embeds Latin/numeric tokens without altering visual page images."
      );
    }

    const outBytes = await outDoc.save();

    onProgress?.({
      stage: "verifying",
      currentPage: renderedPages.length,
      totalPages: renderedPages.length,
      overallPercent: 95,
      pagePercent: 100,
      message: "Verifying exported searchable PDF...",
    });

    const extractedBack = await backend.extractTextFromPdfBytes(outBytes);
    const verifiedSearchable = extractedBack.trim().length > 0;

    const validConfidences = pageSummaries
      .filter((s) => s.status === "ocr_ok" || s.status === "low_confidence")
      .map((s) => s.confidence);
    const averageConfidence =
      validConfidences.length > 0
        ? Math.round(
            (validConfidences.reduce((a, b) => a + b, 0) /
              validConfidences.length) *
              10
          ) / 10
        : 0;

    const extractedText = extractedSections.join("\n\n");
    const pdfBlob = createBlob(outBytes, "application/pdf");
    const txtBytes = new TextEncoder().encode(extractedText);
    const txtBlob = createBlob(txtBytes, "text/plain;charset=utf-8");

    onProgress?.({
      stage: "done",
      currentPage: renderedPages.length,
      totalPages: renderedPages.length,
      overallPercent: 100,
      pagePercent: 100,
      message: "OCR complete.",
    });

    return {
      searchablePdf: {
        filename: buildOutputFilename(filename, "ocr-searchable", "pdf"),
        blob: pdfBlob,
      },
      extractedTextFile: {
        filename: buildOutputFilename(filename, "ocr-text", "txt"),
        blob: txtBlob,
      },
      totalPagesInPdf,
      processedPagesCount: pageSummaries.length,
      averageConfidence,
      extractedText,
      pageSummaries,
      warnings,
      verifiedSearchable,
    };
  } finally {
    renderedPages.forEach((p) => p.release());
    await worker.terminate();
  }
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function runOcrPdfFile(
  file: File,
  options: OcrPdfOptions,
  backend?: OcrBackend,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return runOcrPdfBytes(bytes, file.name, options, backend, onProgress);
}


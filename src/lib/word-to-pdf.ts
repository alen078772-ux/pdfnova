import type { HtmlPdfRenderBackend } from "@/lib/processors/pdf/html-to-pdf";
import {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  MAX_DOCX_COMPRESSED_BYTES,
  MAX_DOCX_DECOMPRESSED_BYTES,
  MAX_DOCX_ENTRY_COUNT,
  UNSUPPORTED_DOCX_DISCLOSURE,
  convertDocxBytesToPdf as baseConvertDocxBytesToPdf,
  validateAndParseDocxBytes,
  type ParsedDocxDocument,
  type WordToPdfExecutionResult,
  type WordToPdfOptions,
} from "@/lib/processors/pdf/word-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";
import { readFileAsBytes } from "@/lib/processors/shared/files";

export {
  DEFAULT_WORD_TO_PDF_OPTIONS,
  MAX_DOCX_COMPRESSED_BYTES,
  MAX_DOCX_DECOMPRESSED_BYTES,
  MAX_DOCX_ENTRY_COUNT,
  UNSUPPORTED_DOCX_DISCLOSURE,
  validateAndParseDocxBytes,
  type ParsedDocxDocument,
  type WordToPdfExecutionResult,
  type WordToPdfOptions,
};

export interface WordToPdfCancellableOptions extends WordToPdfOptions {
  readonly signal?: AbortSignal;
}

/**
 * Convert DOCX bytes to a multi-page PDF locally with AbortSignal cancellation support.
 */
export async function convertWordBytesToPdf(
  docxBytes: Uint8Array,
  filename: string,
  options: WordToPdfCancellableOptions = DEFAULT_WORD_TO_PDF_OPTIONS,
  backend?: HtmlPdfRenderBackend,
  onProgress?: (progress: number) => void
): Promise<WordToPdfExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("Word to PDF conversion was cancelled.");
  }

  const result = await baseConvertDocxBytesToPdf(
    docxBytes,
    filename,
    options,
    backend,
    (pct) => {
      if (options.signal?.aborted) {
        throw new ProcessingError("Word to PDF conversion was cancelled.");
      }
      onProgress?.(pct);
    }
  );

  if (options.signal?.aborted) {
    throw new ProcessingError("Word to PDF conversion was cancelled.");
  }

  return result;
}

/**
 * Convenience wrapper accepting a browser File object with cancellation support.
 */
export async function convertWordFileToPdf(
  file: File,
  options: WordToPdfCancellableOptions = DEFAULT_WORD_TO_PDF_OPTIONS,
  backend?: HtmlPdfRenderBackend,
  onProgress?: (progress: number) => void
): Promise<WordToPdfExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("Word to PDF conversion was cancelled.");
  }
  const bytes = await readFileAsBytes(file);
  return convertWordBytesToPdf(bytes, file.name, options, backend, onProgress);
}


import { PDFDocument } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument, savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export interface PdfByteSource {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/**
 * Merge multiple PDF byte arrays in order into a single PDF Blob.
 */
export async function mergePdfBytes(
  sources: readonly PdfByteSource[]
): Promise<ProcessingResult> {
  if (sources.length < 2) {
    throw new ProcessingError("Select at least 2 PDF files to merge.");
  }

  const mergedDoc = await PDFDocument.create();

  for (const source of sources) {
    const srcDoc = await loadPdfDocument(source.bytes, source.name);
    const pageIndices = srcDoc.getPageIndices();
    if (pageIndices.length === 0) {
      throw new ProcessingError(`"${source.name}" contains no pages.`);
    }
    const copiedPages = await mergedDoc.copyPages(srcDoc, pageIndices);
    for (const page of copiedPages) {
      mergedDoc.addPage(page);
    }
  }

  const blob = await savePdfBlob(mergedDoc);
  const firstFile = sources[0]?.name ?? "merged.pdf";

  return {
    blob,
    filename: buildOutputFilename(firstFile, "merged", "pdf"),
  };
}

/**
 * Merge multiple browser File objects into a single PDF document.
 */
export async function mergePdfFiles(
  files: readonly File[]
): Promise<ProcessingResult> {
  if (files.length < 2) {
    throw new ProcessingError("Select at least 2 PDF files to merge.");
  }

  const sources: PdfByteSource[] = [];
  for (const file of files) {
    const bytes = await readFileAsBytes(file);
    sources.push({ name: file.name, bytes });
  }

  return mergePdfBytes(sources);
}


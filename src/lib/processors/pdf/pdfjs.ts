"use client";

import { ProcessingError } from "@/lib/processors/shared/errors";

type PdfJsModule = typeof import("pdfjs-dist");

let cachedPdfJs: PdfJsModule | null = null;

/**
 * Dynamically load pdfjs-dist in the browser and configure its local static worker.
 */
export async function getPdfJs(): Promise<PdfJsModule> {
  if (typeof window === "undefined") {
    throw new ProcessingError(
      "PDF rendering is only available in the browser."
    );
  }

  if (cachedPdfJs) {
    return cachedPdfJs;
  }

  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  cachedPdfJs = pdfjs;
  return pdfjs;
}


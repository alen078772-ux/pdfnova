import {
  createBrowserOcrBackend,
  validateOcrLanguage,
  validateOcrPdfInput,
} from "@/lib/processors/pdf/ocr-pdf";
import {
  DOCX_MIME_TYPE,
  PDF_TO_WORD_LIMITATIONS,
  createBrowserPdfToWordBackend,
  ocrTextToBlocks,
  reconstructBlocksFromItems,
  type DocxBlock,
  type PdfExtractedImage,
  type PdfPageExtraction,
  type PdfToWordBackend,
  type PdfToWordExecutionResult,
  type PdfToWordOptions,
  type PdfToWordProgressUpdate,
} from "@/lib/processors/pdf/pdf-to-word";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";

export {
  DOCX_MIME_TYPE,
  PDF_TO_WORD_LIMITATIONS,
  type DocxBlock,
  type PdfExtractedImage,
  type PdfPageExtraction,
  type PdfToWordBackend,
  type PdfToWordExecutionResult,
  type PdfToWordOptions,
  type PdfToWordProgressUpdate,
};

/**
 * Build a valid, editable .docx file using the browser-compatible `docx` library.
 */
export async function buildDocxWithLibrary(
  pages: readonly PdfPageExtraction[],
  images: readonly PdfExtractedImage[] = [],
  includePageBreaks = true,
  title = "KagojKit Document"
): Promise<Uint8Array> {
  const {
    Document,
    HeadingLevel,
    ImageRun,
    Packer,
    PageBreak,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import("docx");

  const imageMap = new Map<string, PdfExtractedImage>();
  for (const img of images) {
    imageMap.set(img.id, img);
  }

  const children: Array<
    InstanceType<typeof Paragraph> | InstanceType<typeof Table>
  > = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx];
    if (pIdx > 0 && includePageBreaks) {
      children.push(
        new Paragraph({
          children: [new PageBreak()],
        })
      );
    }

    for (const block of page.blocks) {
      if (block.kind === "heading") {
        children.push(
          new Paragraph({
            heading:
              block.level === 1
                ? HeadingLevel.HEADING_1
                : HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 100 },
            children: [
              new TextRun({
                text: block.text,
                bold: true,
                font: "Nirmala UI",
              }),
            ],
          })
        );
      } else if (block.kind === "paragraph") {
        children.push(
          new Paragraph({
            spacing: { before: 40, after: 120, line: 276 },
            children: [
              new TextRun({
                text: block.text,
                italics: Boolean(block.isOcrDerived),
                font: "Nirmala UI",
              }),
            ],
          })
        );
      } else if (block.kind === "table") {
        const tableRows = block.rows.map(
          (row, rIdx) =>
            new TableRow({
              tableHeader: rIdx === 0,
              children: row.map(
                (cell) =>
                  new TableCell({
                    shading: rIdx === 0 ? { fill: "F1F5F9" } : undefined,
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: cell,
                            bold: rIdx === 0,
                            font: "Nirmala UI",
                          }),
                        ],
                      }),
                    ],
                  })
              ),
            })
        );
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows,
          })
        );
      } else if (block.kind === "image") {
        const img = imageMap.get(block.imageId);
        if (img && img.pngBytes.byteLength > 0) {
          const maxW = 520;
          const aspect =
            img.heightPx > 0 ? img.widthPx / img.heightPx : 1.33;
          const width = Math.min(maxW, Math.max(120, img.widthPx));
          const height = Math.round(width / Math.max(0.2, aspect));
          children.push(
            new Paragraph({
              children: [
                new ImageRun({
                  type: "png",
                  data: img.pngBytes,
                  transformation: { width, height },
                }),
              ],
            })
          );
        }
      }
    }
  }

  const doc = new Document({
    title: sanitizeBaseName(title),
    creator: "KagojKit PDF to Word",
    sections: [
      {
        children:
          children.length > 0
            ? children
            : [
                new Paragraph({
                  children: [new TextRun("")],
                }),
              ],
      },
    ],
  });

  if (typeof window !== "undefined") {
    const blob = await Packer.toBlob(doc);
    return new Uint8Array(await blob.arrayBuffer());
  }
  const buf = await Packer.toBuffer(doc);
  return new Uint8Array(buf);
}

/**
 * Convert PDF bytes into an editable Word (.docx) file using pdfjs-dist extraction and `docx` generation.
 */
export async function convertPdfBytesToDocxWithLibrary(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToWordOptions = {},
  backend: PdfToWordBackend = createBrowserPdfToWordBackend(),
  onProgress?: (update: PdfToWordProgressUpdate) => void
): Promise<PdfToWordExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("PDF to Word conversion was cancelled.");
  }

  onProgress?.({
    stage: "validating",
    currentPage: 0,
    totalPages: 0,
    percent: 5,
    message: "Validating PDF structure...",
  });

  const pdfDoc = await validateOcrPdfInput(pdfBytes, filename);
  const totalPagesInPdf = pdfDoc.getPageCount();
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
    throw new ProcessingError("No valid pages selected for extraction.");
  }

  onProgress?.({
    stage: "extracting",
    currentPage: 0,
    totalPages: targetPages.length,
    percent: 15,
    message: `Extracting text from ${targetPages.length} page(s)...`,
  });

  const extracted = await backend.extractPageItems(
    pdfBytes,
    targetPages,
    (p) => {
      const idx = targetPages.indexOf(p) + 1;
      onProgress?.({
        stage: "extracting",
        currentPage: idx,
        totalPages: targetPages.length,
        percent: 15 + Math.round((idx / targetPages.length) * 35),
        message: `Extracted text from page ${p} (${idx} of ${targetPages.length})...`,
      });
    }
  );

  const pageResults: PdfPageExtraction[] = [];
  const scannedPageNumbers: number[] = [];
  const warnings: string[] = [];

  for (const pageEntry of extracted.pages) {
    if (options.signal?.aborted) {
      throw new ProcessingError("PDF to Word conversion was cancelled.");
    }
    const blocks = reconstructBlocksFromItems(pageEntry.items, {
      detectHeadings: options.detectHeadings,
      reconstructTables: options.reconstructTables,
    });
    const rawText = blocks
      .map((b) =>
        b.kind === "table"
          ? b.rows.map((r) => r.join("\t")).join("\n")
          : b.kind === "image"
            ? ""
            : b.text
      )
      .filter(Boolean)
      .join("\n\n");

    if (rawText.trim().length === 0) {
      scannedPageNumbers.push(pageEntry.pageNumber);
    }

    pageResults.push({
      pageNumber: pageEntry.pageNumber,
      blocks,
      rawText,
      usedOcr: false,
    });
  }

  let ocrPagesCount = 0;

  if (scannedPageNumbers.length > 0 && options.enableOcrFallback) {
    if (options.signal?.aborted) {
      throw new ProcessingError("PDF to Word conversion was cancelled.");
    }
    const ocrBackend = backend.ocrBackend ?? createBrowserOcrBackend();
    const ocrLanguage = validateOcrLanguage(options.ocrLanguage ?? "eng");

    onProgress?.({
      stage: "ocr",
      currentPage: 0,
      totalPages: scannedPageNumbers.length,
      percent: 55,
      message: `Running ${ocrLanguage} OCR on ${scannedPageNumbers.length} scanned page(s)...`,
    });

    const worker = await ocrBackend.createWorker(ocrLanguage);
    const rendered = await ocrBackend.renderPdfPages(
      pdfBytes,
      scannedPageNumbers,
      2.0
    );

    try {
      for (let i = 0; i < rendered.pages.length; i += 1) {
        if (options.signal?.aborted) {
          throw new ProcessingError("PDF to Word conversion was cancelled.");
        }
        const item = rendered.pages[i];
        onProgress?.({
          stage: "ocr",
          currentPage: i + 1,
          totalPages: rendered.pages.length,
          percent: 55 + Math.round(((i + 1) / rendered.pages.length) * 30),
          message: `OCR scanning page ${item.pageNumber} (${i + 1} of ${rendered.pages.length})...`,
        });

        try {
          const rec = await worker.recognize(item.canvas);
          const idx = pageResults.findIndex(
            (p) => p.pageNumber === item.pageNumber
          );
          if (idx !== -1) {
            if (rec.text.trim().length > 0) {
              ocrPagesCount += 1;
              const ocrBlocks = ocrTextToBlocks(rec.text, rec.confidence);
              if (rec.confidence > 0 && rec.confidence < 60) {
                warnings.push(
                  `Page ${item.pageNumber} OCR confidence is low (${rec.confidence.toFixed(1)}%).`
                );
              }
              pageResults[idx] = {
                pageNumber: item.pageNumber,
                blocks: ocrBlocks,
                rawText: rec.text,
                usedOcr: true,
                ocrConfidence: rec.confidence,
              };
            } else {
              warnings.push(
                `Page ${item.pageNumber} contained no selectable or OCR-detectable text.`
              );
              pageResults[idx] = {
                pageNumber: item.pageNumber,
                blocks: [
                  {
                    kind: "paragraph",
                    text: `[Page ${item.pageNumber}: No detectable text]`,
                    isOcrDerived: true,
                  },
                ],
                rawText: "",
                usedOcr: true,
                ocrConfidence: 0,
              };
            }
          }
        } finally {
          item.release();
        }
      }
    } finally {
      rendered.pages.forEach((p) => p.release());
      await worker.terminate();
    }
  } else if (scannedPageNumbers.length > 0) {
    warnings.push(
      `Page(s) ${scannedPageNumbers.join(", ")} appear to be scanned/image-only with no text layer. OCR is not guaranteed; enable local OCR fallback to attempt text recognition.`
    );
    for (const pageNum of scannedPageNumbers) {
      const idx = pageResults.findIndex((p) => p.pageNumber === pageNum);
      if (idx !== -1 && pageResults[idx].blocks.length === 0) {
        pageResults[idx] = {
          ...pageResults[idx],
          blocks: [
            {
              kind: "paragraph",
              text: `[Page ${pageNum}: Scanned or image-only page — OCR fallback was not enabled]`,
            },
          ],
        };
      }
    }
  }

  onProgress?.({
    stage: "building-docx",
    currentPage: pageResults.length,
    totalPages: pageResults.length,
    percent: 90,
    message: "Generating editable Word (.docx) document...",
  });

  const docxBytes = await buildDocxWithLibrary(
    pageResults,
    [],
    options.includePageBreaks ?? true,
    filename
  );
  const docxBlob = createBlob(docxBytes, DOCX_MIME_TYPE);
  const outFilename = buildOutputFilename(filename, "converted", "docx");

  const extractedTextPreview = pageResults
    .map(
      (p) =>
        `--- Page ${p.pageNumber}${p.usedOcr ? " (OCR)" : ""} ---\n${p.rawText || "[No selectable text]"}`
    )
    .join("\n\n");

  onProgress?.({
    stage: "done",
    currentPage: pageResults.length,
    totalPages: pageResults.length,
    percent: 100,
    message: "DOCX conversion complete.",
  });

  return {
    docxResult: {
      filename: outFilename,
      blob: docxBlob,
    },
    totalPagesInPdf,
    processedPagesCount: pageResults.length,
    ocrPagesCount,
    extractedTextPreview,
    pages: pageResults,
    warnings,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPdfFileToDocxWithLibrary(
  file: File,
  options?: PdfToWordOptions,
  backend?: PdfToWordBackend,
  onProgress?: (update: PdfToWordProgressUpdate) => void
): Promise<PdfToWordExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToDocxWithLibrary(
    bytes,
    file.name,
    options,
    backend,
    onProgress
  );
}


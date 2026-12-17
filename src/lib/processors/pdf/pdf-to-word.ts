import JSZip from "jszip";
import {
  createBrowserOcrBackend,
  validateOcrLanguage,
  validateOcrPdfInput,
  type OcrBackend,
  type OcrLanguageCode,
} from "@/lib/processors/pdf/ocr-pdf";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const PDF_TO_WORD_LIMITATIONS: readonly string[] = [
  "Complex multi-column magazine layouts, floating text boxes, and rotated text are reflowed into linear paragraphs.",
  "Vector-drawn diagrams, charts, and decorative rules without selectable text are not converted into editable Word shapes.",
  "Scanned/image-only pages require local Tesseract OCR to extract editable text; otherwise a page placeholder or snapshot is emitted.",
  "Exact PDF font metrics may be substituted with system Unicode fonts (such as Nirmala UI) in Word.",
];

export interface PdfTextItem {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontName?: string;
}

export interface PdfExtractedImage {
  readonly id: string;
  readonly pngBytes: Uint8Array;
  readonly widthPx: number;
  readonly heightPx: number;
}

export type DocxBlock =
  | {
      readonly kind: "heading";
      readonly level: 1 | 2;
      readonly text: string;
    }
  | {
      readonly kind: "paragraph";
      readonly text: string;
      readonly isOcrDerived?: boolean;
    }
  | {
      readonly kind: "table";
      readonly rows: readonly (readonly string[])[];
    }
  | {
      readonly kind: "image";
      readonly imageId: string;
      readonly widthPx: number;
      readonly heightPx: number;
      readonly altText: string;
    };

export interface PdfPageExtraction {
  readonly pageNumber: number;
  readonly blocks: readonly DocxBlock[];
  readonly rawText: string;
  readonly usedOcr: boolean;
  readonly ocrConfidence?: number;
  readonly warning?: string;
}

export interface PdfToWordOptions {
  readonly pageNumbers?: readonly number[];
  readonly includePageBreaks?: boolean;
  readonly detectHeadings?: boolean;
  readonly reconstructTables?: boolean;
  readonly extractPageSnapshotsOnScanned?: boolean;
  readonly enableOcrFallback?: boolean;
  readonly ocrLanguage?: OcrLanguageCode;
  readonly signal?: AbortSignal;
}

export interface PdfToWordProgressUpdate {
  readonly stage:
    | "validating"
    | "extracting"
    | "ocr"
    | "building-docx"
    | "done";
  readonly currentPage: number;
  readonly totalPages: number;
  readonly percent: number;
  readonly message: string;
}

export interface PdfToWordExecutionResult {
  readonly docxResult: ProcessingResult;
  readonly totalPagesInPdf: number;
  readonly processedPagesCount: number;
  readonly ocrPagesCount: number;
  readonly extractedTextPreview: string;
  readonly pages: readonly PdfPageExtraction[];
  readonly warnings: readonly string[];
}

export interface PdfToWordBackend {
  extractPageItems(
    pdfBytes: Uint8Array,
    targetPages: readonly number[],
    onPageRead?: (pageNumber: number) => void
  ): Promise<{
    readonly totalPages: number;
    readonly pages: readonly {
      readonly pageNumber: number;
      readonly items: readonly PdfTextItem[];
    }[];
  }>;
  ocrBackend?: OcrBackend;
}

/**
 * Escape XML special characters and strip invalid XML 1.0 control characters while preserving Unicode (Bengali, Hindi, etc.).
 */
export function escapeXml(input: string): string {
  // Strip invalid XML 1.0 chars: #x0-#x8, #xB-#xC, #xE-#x1F
  const cleaned = input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  return cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

interface TextRow {
  readonly y: number;
  readonly avgHeight: number;
  readonly items: readonly PdfTextItem[];
}

/**
 * Group PDF text items into baseline rows sorted top-to-bottom, left-to-right.
 */
export function groupItemsIntoRows(items: readonly PdfTextItem[]): TextRow[] {
  const nonEmpty = items.filter((it) => it.text.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  // PDF y-coordinates increase upward; sort descending y (top to bottom)
  const sorted = [...nonEmpty].sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 3) return dy;
    return a.x - b.x;
  });

  const rows: Array<{
    y: number;
    heights: number[];
    items: PdfTextItem[];
  }> = [];

  for (const item of sorted) {
    const tolerance = Math.max(3, item.height * 0.45);
    const existing = rows.find((r) => Math.abs(r.y - item.y) <= tolerance);
    if (existing) {
      existing.items.push(item);
      existing.heights.push(item.height || 11);
    } else {
      rows.push({
        y: item.y,
        heights: [item.height || 11],
        items: [item],
      });
    }
  }

  return rows.map((row) => {
    const ordered = [...row.items].sort((a, b) => a.x - b.x);
    const avgHeight =
      row.heights.reduce((a, b) => a + b, 0) / row.heights.length;
    return {
      y: row.y,
      avgHeight,
      items: ordered,
    };
  });
}

interface PositionedCell {
  readonly x: number;
  readonly text: string;
}

/**
 * Detect whether a row looks like a multi-column table row (large horizontal gaps between items).
 */
function splitRowIntoPositionedCells(row: TextRow): PositionedCell[] | null {
  if (row.items.length < 2) return null;
  const cells: PositionedCell[] = [];
  let currentX = row.items[0].x;
  let currentCell = row.items[0].text.trim();
  let prevEnd =
    row.items[0].x +
    Math.max(row.items[0].width, row.items[0].text.length * row.avgHeight * 0.45);
  const gapThreshold = Math.max(22, row.avgHeight * 2.1);

  for (let i = 1; i < row.items.length; i += 1) {
    const item = row.items[i];
    const txt = item.text.trim();
    if (!txt) continue;
    const gap = item.x - prevEnd;
    if (gap >= gapThreshold) {
      if (currentCell.trim()) {
        cells.push({ x: currentX, text: currentCell.trim() });
      }
      currentX = item.x;
      currentCell = txt;
    } else {
      currentCell += (gap > Math.max(1.5, row.avgHeight * 0.14) ? " " : "") + txt;
    }
    prevEnd = Math.max(
      prevEnd,
      item.x + Math.max(item.width, txt.length * row.avgHeight * 0.45)
    );
  }
  if (currentCell.trim()) {
    cells.push({ x: currentX, text: currentCell.trim() });
  }
  return cells.length >= 2 ? cells : null;
}

function alignDocxTableRows(
  cluster: readonly (readonly PositionedCell[])[],
  tolerance = 24
): string[][] {
  const allXs = cluster
    .flat()
    .map((c) => c.x)
    .sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of allXs) {
    if (!anchors.some((a) => Math.abs(a - x) <= tolerance)) {
      anchors.push(x);
    }
  }
  anchors.sort((a, b) => a - b);

  return cluster.map((row) => {
    const aligned = Array.from({ length: anchors.length }, () => "");
    for (const cell of row) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < anchors.length; i += 1) {
        const d = Math.abs(anchors[i] - cell.x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      aligned[bestIdx] = aligned[bestIdx]
        ? `${aligned[bestIdx]} ${cell.text}`.trim()
        : cell.text;
    }
    return aligned;
  });
}

function isListLine(text: string): boolean {
  return /^(?:[•●▪◦\-*]|\d{1,3}[.)]|\([a-zA-Z0-9]{1,3}\))\s+/.test(
    text.trim()
  );
}

function isBoldRow(row: TextRow): boolean {
  const nonEmpty = row.items.filter((it) => it.text.trim().length > 0);
  if (nonEmpty.length === 0) return false;
  const boldCount = nonEmpty.filter(
    (it) => it.fontName && /bold|black|heavy|semibold|demi/i.test(it.fontName)
  ).length;
  return boldCount >= Math.ceil(nonEmpty.length * 0.6);
}

function joinRowText(row: TextRow): string {
  let out = "";
  let prevEnd: number | null = null;
  const spaceGap = Math.max(1.5, row.avgHeight * 0.16);
  for (const item of row.items) {
    const txt = item.text;
    if (!txt) continue;
    if (prevEnd !== null) {
      const gap = item.x - prevEnd;
      if (gap > spaceGap && !out.endsWith(" ") && !txt.startsWith(" ")) {
        out += " ";
      }
    }
    out += txt;
    prevEnd = item.x + Math.max(item.width, txt.length * row.avgHeight * 0.45);
  }
  return out.replace(/\s+/g, " ").trim().normalize("NFC");
}

/**
 * Reconstruct headings, paragraphs, and column-aligned tables from positioned PDF text items.
 */
export function reconstructBlocksFromItems(
  items: readonly PdfTextItem[],
  options: {
    readonly detectHeadings?: boolean;
    readonly reconstructTables?: boolean;
  } = {}
): DocxBlock[] {
  const rows = groupItemsIntoRows(items);
  if (rows.length === 0) return [];

  const detectHeadings = options.detectHeadings ?? true;
  const reconstructTables = options.reconstructTables ?? true;

  // Estimate body font height using median row height
  const sortedHeights = rows.map((r) => r.avgHeight).sort((a, b) => a - b);
  const medianHeight =
    sortedHeights[Math.floor(sortedHeights.length / 2)] || 11;

  const blocks: DocxBlock[] = [];
  let paragraphLines: string[] = [];
  let pendingTableRows: PositionedCell[][] = [];

  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      blocks.push({
        kind: "paragraph",
        text: paragraphLines.join(" ").replace(/\s+/g, " ").trim(),
      });
      paragraphLines = [];
    }
  };

  const flushTable = () => {
    if (pendingTableRows.length >= 2) {
      const normalized = alignDocxTableRows(
        pendingTableRows,
        Math.max(20, medianHeight * 2)
      );
      blocks.push({ kind: "table", rows: normalized });
    } else if (pendingTableRows.length === 1) {
      paragraphLines.push(pendingTableRows[0].map((c) => c.text).join("   "));
      flushParagraph();
    }
    pendingTableRows = [];
  };

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const tableCells = reconstructTables ? splitRowIntoPositionedCells(row) : null;

    if (tableCells) {
      flushParagraph();
      pendingTableRows.push(tableCells);
      continue;
    }

    flushTable();

    const lineText = joinRowText(row);
    if (!lineText) continue;

    const isLargerHeading =
      detectHeadings &&
      lineText.length <= 90 &&
      row.avgHeight >= medianHeight * 1.22;
    const isBoldHeading =
      detectHeadings &&
      lineText.length <= 75 &&
      !isListLine(lineText) &&
      isBoldRow(row) &&
      row.avgHeight >= medianHeight * 1.02 &&
      (i === 0 || Math.abs(rows[i - 1].y - row.y) > medianHeight * 1.35);

    if (isLargerHeading || isBoldHeading) {
      flushParagraph();
      const level: 1 | 2 = row.avgHeight >= medianHeight * 1.5 ? 1 : 2;
      blocks.push({ kind: "heading", level, text: lineText });
      continue;
    }

    const prevRow = i > 0 ? rows[i - 1] : null;
    const verticalGap = prevRow ? Math.abs(prevRow.y - row.y) : 0;
    const isParagraphBreak =
      (prevRow !== null && verticalGap > Math.max(15, medianHeight * 1.55)) ||
      isListLine(lineText);

    if (isParagraphBreak) {
      flushParagraph();
    }
    paragraphLines.push(lineText);
  }

  flushTable();
  flushParagraph();

  return blocks;
}

/**
 * Convert plain OCR text into structured paragraphs.
 */
export function ocrTextToBlocks(
  ocrText: string,
  confidence: number
): DocxBlock[] {
  const trimmed = ocrText.trim();
  if (!trimmed) return [];
  const blocks: DocxBlock[] = [
    {
      kind: "paragraph",
      text: `[OCR-assisted extraction — avg confidence ${confidence.toFixed(1)}%]`,
      isOcrDerived: true,
    },
  ];
  for (const para of trimmed.split(/\n{2,}/)) {
    const clean = para.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (clean) {
      blocks.push({
        kind: "paragraph",
        text: clean,
        isOcrDerived: true,
      });
    }
  }
  return blocks;
}

/**
 * Build a valid, editable OOXML DOCX ZIP archive in memory using JSZip.
 */
export async function buildDocxZipBytes(
  pages: readonly PdfPageExtraction[],
  images: readonly PdfExtractedImage[] = [],
  includePageBreaks = true
): Promise<Uint8Array> {
  const zip = new JSZip();

  const imageRelEntries = images
    .map(
      (img, idx) =>
        `<Relationship Id="rIdImg${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.id}.png"/>`
    )
    .join("");

  const imageMap = new Map<string, number>();
  images.forEach((img, idx) => {
    imageMap.set(img.id, idx + 1);
    zip.file(`word/media/${img.id}.png`, img.pngBytes);
  });

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${imageRelEntries}
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Nirmala UI" w:hAnsi="Nirmala UI" w:cs="Nirmala UI" w:eastAsia="Nirmala UI"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:before="180" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>
  </w:style>
</w:styles>`;

  const bodyParts: string[] = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx];
    if (pIdx > 0 && includePageBreaks) {
      bodyParts.push(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>`);
    }

    for (const block of page.blocks) {
      if (block.kind === "heading") {
        const styleId = block.level === 1 ? "Heading1" : "Heading2";
        bodyParts.push(
          `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(block.text)}</w:t></w:r></w:p>`
        );
      } else if (block.kind === "paragraph") {
        const italicTag = block.isOcrDerived ? "<w:i/>" : "";
        bodyParts.push(
          `<w:p><w:pPr><w:spacing w:before="40" w:after="120" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:rPr>${italicTag}</w:rPr><w:t xml:space="preserve">${escapeXml(block.text)}</w:t></w:r></w:p>`
        );
      } else if (block.kind === "table") {
        const trXml = block.rows
          .map((row, rIdx) => {
            const isHeader = rIdx === 0;
            const shdXml = isHeader
              ? `<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>`
              : "";
            const boldXml = isHeader ? "<w:rPr><w:b/></w:rPr>" : "";
            const tcXml = row
              .map(
                (cell) =>
                  `<w:tc><w:tcPr><w:tcBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tcBorders>${shdXml}</w:tcPr><w:p><w:r>${boldXml}<w:t xml:space="preserve">${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`
              )
              .join("");
            return `<w:tr>${tcXml}</w:tr>`;
          })
          .join("");
        bodyParts.push(`<w:tbl>${trXml}</w:tbl>`);
      } else if (block.kind === "image") {
        const relNum = imageMap.get(block.imageId);
        if (relNum !== undefined) {
          const maxWidthEmu = 5400000; // ~5.9 inches
          const aspect =
            block.heightPx > 0 ? block.widthPx / block.heightPx : 1.33;
          const cx = maxWidthEmu;
          const cy = Math.round(cx / Math.max(0.2, aspect));
          bodyParts.push(`<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${relNum}" name="${escapeXml(block.altText)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${relNum}" name="${escapeXml(block.altText)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${relNum}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
        }
      }
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join("\n    ")}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", rootRelsXml);
  zip.file("word/_rels/document.xml.rels", docRelsXml);
  zip.file("word/styles.xml", stylesXml);
  zip.file("word/document.xml", documentXml);

  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/**
 * Default browser PDF.js text-extraction backend.
 */
export function createBrowserPdfToWordBackend(): PdfToWordBackend {
  return {
    async extractPageItems(pdfBytes, targetPages, onPageRead) {
      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: pdfBytes.slice(),
        useWorkerFetch: false,
      });
      const pdf = await loadingTask.promise;
      const totalPages = pdf.numPages;

      const pages: Array<{ pageNumber: number; items: PdfTextItem[] }> = [];

      for (const pageNumber of targetPages) {
        const page = await pdf.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const items: PdfTextItem[] = [];
        for (const rawItem of textContent.items) {
          if ("str" in rawItem && typeof rawItem.str === "string") {
            const transform = rawItem.transform ?? [1, 0, 0, 1, 0, 0];
            items.push({
              text: rawItem.str,
              x: Number(transform[4] ?? 0),
              y: Number(transform[5] ?? 0),
              width: Number(rawItem.width ?? 0),
              height: Math.max(
                Number(rawItem.height ?? 0),
                Math.abs(Number(transform[3] ?? 11))
              ),
              fontName: "fontName" in rawItem ? String(rawItem.fontName) : undefined,
            });
          }
        }
        page.cleanup();
        onPageRead?.(pageNumber);
        pages.push({ pageNumber, items });
      }

      await loadingTask.destroy();
      return { totalPages, pages };
    },
    ocrBackend: createBrowserOcrBackend(),
  };
}

/**
 * Convert PDF bytes into an editable Word (.docx) document entirely in the browser.
 */
export async function convertPdfBytesToWord(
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

  // Reuse existing Tesseract OCR infrastructure for scanned pages if enabled
  if (
    scannedPageNumbers.length > 0 &&
    options.enableOcrFallback &&
    backend.ocrBackend
  ) {
    if (options.signal?.aborted) {
      throw new ProcessingError("PDF to Word conversion was cancelled.");
    }

    const ocrLanguage = validateOcrLanguage(options.ocrLanguage ?? "eng");
    onProgress?.({
      stage: "ocr",
      currentPage: 0,
      totalPages: scannedPageNumbers.length,
      percent: 55,
      message: `Running ${ocrLanguage} OCR on ${scannedPageNumbers.length} scanned page(s)...`,
    });

    const worker = await backend.ocrBackend.createWorker(ocrLanguage);
    const rendered = await backend.ocrBackend.renderPdfPages(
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
      `Page(s) ${scannedPageNumbers.join(", ")} have no selectable text. Enable OCR fallback for scanned pages.`
    );
    for (const pageNum of scannedPageNumbers) {
      const idx = pageResults.findIndex((p) => p.pageNumber === pageNum);
      if (idx !== -1 && pageResults[idx].blocks.length === 0) {
        pageResults[idx] = {
          ...pageResults[idx],
          blocks: [
            {
              kind: "paragraph",
              text: `[Page ${pageNum}: Scanned or image-only page — enable OCR fallback to extract text]`,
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
    message: "Generating editable Word (.docx) package...",
  });

  const docxBytes = await buildDocxZipBytes(
    pageResults,
    [],
    options.includePageBreaks ?? true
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
export async function convertPdfFileToWord(
  file: File,
  options?: PdfToWordOptions,
  backend?: PdfToWordBackend,
  onProgress?: (update: PdfToWordProgressUpdate) => void
): Promise<PdfToWordExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToWord(bytes, file.name, options, backend, onProgress);
}


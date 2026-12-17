import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  DEFAULT_HTML_TO_PDF_OPTIONS,
  createBrowserCanvasHtmlBackend,
  createDeterministicTextBackend,
  decodeHtmlEntities,
  normalizeHexColor,
  paginateLayoutBlocks,
  resolvePageDimensionsPt,
  validateHtmlToPdfOptions,
  type HtmlPdfOrientation,
  type HtmlPdfPageSize,
  type HtmlPdfRenderBackend,
  type HtmlToPdfOptions,
  type LayoutBlock,
  type LayoutTextSpan,
} from "@/lib/processors/pdf/html-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const MAX_DOCX_COMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_DOCX_DECOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_DOCX_ENTRY_COUNT = 2000;
export const MAX_DOCX_COMPRESSION_RATIO = 120;

export const UNSUPPORTED_DOCX_DISCLOSURE: readonly string[] = [
  "VBA macros, embedded ActiveX/OLE scripts, and external linked resources are blocked for security.",
  "Complex Word floating textboxes, SmartArt, math equations (OMML), and exact Word pagination are simplified to reflowed print blocks.",
  "Headers and footers extracted from DOCX are rendered as plain-text running headers/footers.",
];

export interface WordToPdfOptions {
  readonly pageSize: HtmlPdfPageSize;
  readonly orientation: HtmlPdfOrientation;
  readonly marginsMm: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly fontSizePt: number;
  readonly lineHeight: number;
  readonly backgroundColor: string;
  readonly textColor: string;
  readonly headerText: string;
  readonly footerText: string;
  readonly includePageNumbers: boolean;
  readonly pageNumberFormat: "page-of" | "number-only";
  readonly useDocxHeaderFooter?: boolean;
}

export const DEFAULT_WORD_TO_PDF_OPTIONS: WordToPdfOptions = {
  pageSize: DEFAULT_HTML_TO_PDF_OPTIONS.pageSize,
  orientation: DEFAULT_HTML_TO_PDF_OPTIONS.orientation,
  marginsMm: { ...DEFAULT_HTML_TO_PDF_OPTIONS.marginsMm },
  fontSizePt: DEFAULT_HTML_TO_PDF_OPTIONS.fontSizePt,
  lineHeight: DEFAULT_HTML_TO_PDF_OPTIONS.lineHeight,
  backgroundColor: "#ffffff",
  textColor: "#111827",
  headerText: "",
  footerText: "",
  includePageNumbers: true,
  pageNumberFormat: "page-of",
  useDocxHeaderFooter: true,
};

export interface ParsedDocxDocument {
  readonly blocks: readonly LayoutBlock[];
  readonly previewHtml: string;
  readonly extractedHeaderText: string;
  readonly extractedFooterText: string;
  readonly imageCount: number;
  readonly tableCount: number;
  readonly listCount: number;
  readonly warnings: readonly string[];
}

export interface WordToPdfExecutionResult {
  readonly pdfResult: ProcessingResult;
  readonly pageCount: number;
  readonly parsedSummary: {
    readonly blockCount: number;
    readonly imageCount: number;
    readonly tableCount: number;
    readonly listCount: number;
    readonly warnings: readonly string[];
  };
  readonly previewHtml: string;
}

function escapeHtmlText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function inferSafeImageMime(targetPath: string): string | null {
  const lower = targetPath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return null;
}

/**
 * Safely read a ZIP entry while enforcing total decompressed byte and ratio limits (ZIP bomb protection).
 */
async function readZipEntrySafe(
  entry: JSZip.JSZipObject,
  compressedSize: number,
  tracker: { totalDecompressed: number }
): Promise<Uint8Array> {
  const bytes = await entry.async("uint8array");
  tracker.totalDecompressed += bytes.byteLength;
  if (tracker.totalDecompressed > MAX_DOCX_DECOMPRESSED_BYTES) {
    throw new ProcessingError(
      "DOCX archive exceeds safe decompressed size limit (potential ZIP bomb)."
    );
  }
  if (
    compressedSize > 0 &&
    bytes.byteLength > 1024 * 1024 &&
    bytes.byteLength / compressedSize > MAX_DOCX_COMPRESSION_RATIO
  ) {
    throw new ProcessingError(
      `DOCX entry "${entry.name}" has an unsafe compression ratio (potential ZIP bomb).`
    );
  }
  return bytes;
}

function extractXmlTextRuns(
  xmlFragment: string,
  defaultColor: string
): {
  readonly spans: LayoutTextSpan[];
  readonly hasPageBreak: boolean;
  readonly imageEmbedIds: string[];
} {
  const spans: LayoutTextSpan[] = [];
  const imageEmbedIds: string[] = [];
  let hasPageBreak = false;

  if (/<w:br\b[^>]*w:type\s*=\s*["']page["']/i.test(xmlFragment)) {
    hasPageBreak = true;
  }

  // Extract embedded image rIds (<a:blip r:embed="rId..."/>)
  const blipRegex = /<a:blip\b[^>]*r:embed\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let blipMatch: RegExpExecArray | null;
  while ((blipMatch = blipRegex.exec(xmlFragment)) !== null) {
    imageEmbedIds.push(blipMatch[1]);
  }

  // Match <w:r>...</w:r> runs
  const runRegex = /<w:r\b[^>]*>([\s\S]*?)<\/w:r\s*>/gi;
  let runMatch: RegExpExecArray | null;
  while ((runMatch = runRegex.exec(xmlFragment)) !== null) {
    const runBody = runMatch[1];
    const rPrMatch = /<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr\s*>/i.exec(runBody);
    const rPr = rPrMatch ? rPrMatch[1] : "";

    const bold =
      /<w:b(?:\s+w:val\s*=\s*["'](?:1|true)["'])?\s*\/?>/i.test(rPr) &&
      !/<w:b\s+w:val\s*=\s*["'](?:0|false)["']/i.test(rPr);
    const italic =
      /<w:i(?:\s+w:val\s*=\s*["'](?:1|true)["'])?\s*\/?>/i.test(rPr) &&
      !/<w:i\s+w:val\s*=\s*["'](?:0|false)["']/i.test(rPr);
    const underline =
      /<w:u\b[^>]*w:val\s*=\s*["'](?!none)([^"']+)["']/i.test(rPr);

    const colorMatch = /<w:color\b[^>]*w:val\s*=\s*["']([0-9a-fA-F]{6})["']/i.exec(
      rPr
    );
    const color = colorMatch
      ? normalizeHexColor(`#${colorMatch[1]}`, defaultColor)
      : defaultColor;

    const szMatch = /<w:sz\b[^>]*w:val\s*=\s*["'](\d+)["']/i.exec(rPr);
    const fontSizePt = szMatch
      ? Math.max(7, Math.min(36, Number(szMatch[1]) / 2))
      : undefined;

    const highlightMatch =
      /<w:highlight\b[^>]*w:val\s*=\s*["']([^"']+)["']/i.exec(rPr);
    const backgroundColor =
      highlightMatch && highlightMatch[1].toLowerCase() !== "none"
        ? "#fef08a"
        : undefined;

    // Collect <w:t>, <w:tab/>, <w:br/> inside run
    const tokenRegex =
      /<w:t\b[^>]*>([\s\S]*?)<\/w:t\s*>|<w:tab\s*\/?>|<w:br\b([^>]*)\/?>/gi;
    let tok: RegExpExecArray | null;
    let runText = "";
    while ((tok = tokenRegex.exec(runBody)) !== null) {
      if (tok[0].toLowerCase().startsWith("<w:tab")) {
        runText += "  ";
      } else if (tok[0].toLowerCase().startsWith("<w:br")) {
        if (!/w:type\s*=\s*["']page["']/i.test(tok[2] ?? "")) {
          runText += "\n";
        }
      } else {
        runText += decodeHtmlEntities(tok[1] ?? "").normalize("NFC");
      }
    }

    if (runText.length > 0) {
      spans.push({
        text: runText,
        bold,
        italic,
        underline,
        code: false,
        color,
        backgroundColor,
        fontSizePt,
      });
    }
  }

  return { spans, hasPageBreak, imageEmbedIds };
}

function parseBodyParagraph(
  pXml: string,
  defaultColor: string,
  imageDataMap: ReadonlyMap<string, string>,
  counters: Map<string, number>,
  numberingFormats: ReadonlyMap<string, "bullet" | "decimal">,
  headingStyleLevels: ReadonlyMap<string, number>
): {
  readonly blocks: LayoutBlock[];
  readonly previewHtmlParts: string[];
  readonly isList: boolean;
  readonly imageCount: number;
} {
  const blocks: LayoutBlock[] = [];
  const previewHtmlParts: string[] = [];
  let isList = false;
  let imageCount = 0;

  const pPrMatch = /<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr\s*>/i.exec(pXml);
  const pPr = pPrMatch ? pPrMatch[1] : "";

  if (/<w:pageBreakBefore\s*\/?>/i.test(pPr)) {
    blocks.push({ type: "page-break" });
  }

  const pStyleMatch =
    /<w:pStyle\b[^>]*w:val\s*=\s*["']([^"']+)["']/i.exec(pPr);
  const pStyle = pStyleMatch ? pStyleMatch[1] : "";

  const jcMatch = /<w:jc\b[^>]*w:val\s*=\s*["']([^"']+)["']/i.exec(pPr);
  const jcVal = jcMatch ? jcMatch[1].toLowerCase() : "left";
  const align: "left" | "center" | "right" =
    jcVal === "center" || jcVal === "right" ? jcVal : "left";

  const spacingMatch = /<w:spacing\b([^>]*)\/?>/i.exec(pPr);
  const beforeTwips = spacingMatch
    ? Number(/\bw:before\s*=\s*["'](\d+)["']/i.exec(spacingMatch[1])?.[1])
    : NaN;
  const afterTwips = spacingMatch
    ? Number(/\bw:after\s*=\s*["'](\d+)["']/i.exec(spacingMatch[1])?.[1])
    : NaN;
  const marginTopPt = Number.isFinite(beforeTwips)
    ? Math.max(0, Math.min(36, Math.round(beforeTwips / 20)))
    : undefined;
  const marginBottomPt = Number.isFinite(afterTwips)
    ? Math.max(2, Math.min(36, Math.round(afterTwips / 20)))
    : undefined;

  const numIdMatch = /<w:numId\b[^>]*w:val\s*=\s*["']([^"']+)["']/i.exec(pPr);
  const numId = numIdMatch ? numIdMatch[1] : null;

  const { spans, hasPageBreak, imageEmbedIds } = extractXmlTextRuns(
    pXml,
    defaultColor
  );

  if (hasPageBreak) {
    blocks.push({ type: "page-break" });
  }

  for (const rId of imageEmbedIds) {
    const dataUrl = imageDataMap.get(rId);
    if (dataUrl) {
      imageCount += 1;
      blocks.push({
        type: "image",
        imageDataUrl: dataUrl,
        imageAlt: `DOCX Image ${imageCount}`,
        marginTopPt: 6,
        marginBottomPt: 8,
      });
      previewHtmlParts.push(
        `<p><img src="${dataUrl}" alt="DOCX Image ${imageCount}" style="max-width:100%;height:auto;" /></p>`
      );
    }
  }

  if (spans.length === 0) {
    return { blocks, previewHtmlParts, isList, imageCount };
  }

  const plainText = spans.map((s) => s.text).join("").trim();
  if (!plainText) {
    return { blocks, previewHtmlParts, isList, imageCount };
  }

  const renderedPreviewSpans = spans
    .map((s) => {
      let inner = escapeHtmlText(s.text).replace(/\n/g, "<br />");
      if (s.bold) inner = `<strong>${inner}</strong>`;
      if (s.italic) inner = `<em>${inner}</em>`;
      if (s.underline) inner = `<u>${inner}</u>`;
      const styleParts: string[] = [];
      if (s.color && s.color !== defaultColor) {
        styleParts.push(`color:${s.color}`);
      }
      if (s.backgroundColor) {
        styleParts.push(`background-color:${s.backgroundColor}`);
      }
      return styleParts.length > 0
        ? `<span style="${styleParts.join(";")}">${inner}</span>`
        : inner;
    })
    .join("");

  const headingMatch = /^(?:Heading|heading)\s*([1-6])$/.exec(pStyle);
  const mappedHeadingLevel = headingStyleLevels.get(pStyle);
  if (
    headingMatch ||
    mappedHeadingLevel !== undefined ||
    pStyle === "Title" ||
    pStyle === "Subtitle"
  ) {
    const level = headingMatch
      ? Number(headingMatch[1])
      : mappedHeadingLevel !== undefined
        ? mappedHeadingLevel
        : pStyle === "Title"
          ? 1
          : 2;
    blocks.push({
      type: "heading",
      level,
      spans: spans.map((s) => ({ ...s, bold: true })),
      align,
      marginTopPt: marginTopPt ?? (level <= 2 ? 10 : 8),
      marginBottomPt: marginBottomPt ?? 6,
    });
    previewHtmlParts.push(
      `<h${level} style="text-align:${align};">${renderedPreviewSpans}</h${level}>`
    );
    return { blocks, previewHtmlParts, isList, imageCount };
  }

  if (numId && numId !== "0") {
    isList = true;
    const fmt = numberingFormats.get(numId) ?? "bullet";
    let prefix = "• ";
    if (fmt === "decimal") {
      const nextNum = (counters.get(numId) ?? 0) + 1;
      counters.set(numId, nextNum);
      prefix = `${nextNum}. `;
    }
    blocks.push({
      type: "list-item",
      spans: [
        {
          text: prefix,
          bold: true,
          italic: false,
          underline: false,
          code: false,
          color: defaultColor,
        },
        ...spans,
      ],
      align,
      marginBottomPt: 4,
    });
    previewHtmlParts.push(
      `<p style="padding-left:16px;text-align:${align};">${escapeHtmlText(prefix)}${renderedPreviewSpans}</p>`
    );
    return { blocks, previewHtmlParts, isList, imageCount };
  }

  blocks.push({
    type: "paragraph",
    spans,
    align,
    marginTopPt,
    marginBottomPt: marginBottomPt ?? 8,
  });
  previewHtmlParts.push(
    `<p style="text-align:${align};">${renderedPreviewSpans}</p>`
  );

  return { blocks, previewHtmlParts, isList, imageCount };
}

/**
 * Validate a DOCX ZIP archive (including ZIP-bomb & macro checks) and parse its OOXML content.
 */
export async function validateAndParseDocxBytes(
  docxBytes: Uint8Array,
  filename: string,
  defaultTextColor = "#111827"
): Promise<ParsedDocxDocument> {
  if (docxBytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  if (docxBytes.byteLength > MAX_DOCX_COMPRESSED_BYTES) {
    throw new ProcessingError(
      `"${filename}" exceeds the 50 MB maximum DOCX file size.`
    );
  }
  // Verify ZIP signature PK (0x50 0x4B)
  if (docxBytes[0] !== 0x50 || docxBytes[1] !== 0x4b) {
    throw new ProcessingError(
      `"${filename}" is not a valid DOCX/ZIP package.`
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(docxBytes);
  } catch {
    throw new ProcessingError(
      `"${filename}" is corrupted or not a readable DOCX archive.`
    );
  }

  const allEntries = Object.values(zip.files);
  if (allEntries.length > MAX_DOCX_ENTRY_COUNT) {
    throw new ProcessingError(
      `"${filename}" contains too many archive entries (${allEntries.length}).`
    );
  }

  const contentTypesEntry = zip.file("[Content_Types].xml");
  const documentEntry = zip.file("word/document.xml");
  if (!contentTypesEntry || !documentEntry) {
    throw new ProcessingError(
      `"${filename}" is missing required DOCX entries ([Content_Types].xml or word/document.xml).`
    );
  }

  const warnings: string[] = [];
  const tracker = { totalDecompressed: 0 };
  const getCompressedSize = (entry: JSZip.JSZipObject): number => {
    const internal = entry as unknown as {
      _data?: { compressedSize?: number };
    };
    return internal._data?.compressedSize ?? 0;
  };

  // Detect and ignore/block VBA macros
  if (zip.file(/vbaProject\.bin/i).length > 0) {
    warnings.push(
      "Embedded VBA macros (vbaProject.bin) were detected and ignored for security."
    );
  }

  // Parse relationships for safe embedded images
  const imageDataMap = new Map<string, string>();
  const relsEntry = zip.file("word/_rels/document.xml.rels");
  if (relsEntry) {
    const relsBytes = await readZipEntrySafe(
      relsEntry,
      getCompressedSize(relsEntry),
      tracker
    );
    const relsXml = new TextDecoder("utf-8").decode(relsBytes);
    const relRegex = /<Relationship\b([^>]*)\/?>/gi;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = relRegex.exec(relsXml)) !== null) {
      const attrs = relMatch[1];
      const idMatch = /\bId\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const targetMatch = /\bTarget\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const targetModeMatch = /\bTargetMode\s*=\s*["']([^"']+)["']/i.exec(attrs);
      if (!idMatch || !targetMatch) continue;
      if (targetModeMatch?.[1].toLowerCase() === "external") {
        warnings.push(
          `Blocked external relationship target "${targetMatch[1]}" for privacy.`
        );
        continue;
      }
      const target = targetMatch[1].replace(/^\/+/, "");
      const resolvedPath = target.startsWith("word/")
        ? target
        : `word/${target}`;
      const mime = inferSafeImageMime(resolvedPath);
      if (!mime) continue;
      const imgEntry = zip.file(resolvedPath);
      if (imgEntry) {
        const imgBytes = await readZipEntrySafe(
          imgEntry,
          getCompressedSize(imgEntry),
          tracker
        );
        imageDataMap.set(
          idMatch[1],
          `data:${mime};base64,${uint8ToBase64(imgBytes)}`
        );
      }
    }
  }

  // Parse numbering definitions (bullet vs decimal)
  const numberingFormats = new Map<string, "bullet" | "decimal">();
  const numberingEntry = zip.file("word/numbering.xml");
  if (numberingEntry) {
    const numBytes = await readZipEntrySafe(
      numberingEntry,
      getCompressedSize(numberingEntry),
      tracker
    );
    const numXml = new TextDecoder("utf-8").decode(numBytes);
    const abstractMap = new Map<string, "bullet" | "decimal">();
    const absRegex =
      /<w:abstractNum\b[^>]*w:abstractNumId\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/w:abstractNum\s*>/gi;
    let absMatch: RegExpExecArray | null;
    while ((absMatch = absRegex.exec(numXml)) !== null) {
      const isBullet = /<w:numFmt\b[^>]*w:val\s*=\s*["']bullet["']/i.test(
        absMatch[2]
      );
      abstractMap.set(absMatch[1], isBullet ? "bullet" : "decimal");
    }
    const numRegex =
      /<w:num\b[^>]*w:numId\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/w:num\s*>/gi;
    let nMatch: RegExpExecArray | null;
    while ((nMatch = numRegex.exec(numXml)) !== null) {
      const refMatch =
        /<w:abstractNumId\b[^>]*w:val\s*=\s*["']([^"']+)["']/i.exec(nMatch[2]);
      if (refMatch && abstractMap.has(refMatch[1])) {
        numberingFormats.set(nMatch[1], abstractMap.get(refMatch[1])!);
      }
    }
  }

  // Parse word/styles.xml for custom heading styles (outlineLvl / basedOn)
  const headingStyleLevels = new Map<string, number>();
  const stylesEntry = zip.file("word/styles.xml");
  if (stylesEntry) {
    const stylesBytes = await readZipEntrySafe(
      stylesEntry,
      getCompressedSize(stylesEntry),
      tracker
    );
    const stylesXml = new TextDecoder("utf-8").decode(stylesBytes);
    const styleRegex =
      /<w:style\b([^>]*)>([\s\S]*?)<\/w:style\s*>/gi;
    let sm: RegExpExecArray | null;
    while ((sm = styleRegex.exec(stylesXml)) !== null) {
      const styleIdMatch = /\bw:styleId\s*=\s*["']([^"']+)["']/i.exec(sm[1]);
      if (!styleIdMatch) continue;
      const styleId = styleIdMatch[1];
      const outlineMatch =
        /<w:outlineLvl\b[^>]*w:val\s*=\s*["'](\d+)["']/i.exec(sm[2]);
      if (outlineMatch) {
        const lvl = Number(outlineMatch[1]) + 1;
        if (lvl >= 1 && lvl <= 6) {
          headingStyleLevels.set(styleId, lvl);
        }
      }
    }
  }

  // Extract optional header and footer plain text across all header/footer parts
  const extractHeaderOrFooterText = async (
    pattern: RegExp
  ): Promise<string> => {
    const matches = zip
      .file(pattern)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const fileEntry of matches) {
      const bytes = await readZipEntrySafe(
        fileEntry,
        getCompressedSize(fileEntry),
        tracker
      );
      const xml = new TextDecoder("utf-8").decode(bytes);
      const cleanedXml = xml.replace(
        /<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText\s*>/gi,
        ""
      );
      const paraTexts: string[] = [];
      for (const pm of cleanedXml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/gi)) {
        const runsText = [
          ...pm[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t\s*>/gi),
        ]
          .map((m) => decodeHtmlEntities(m[1]))
          .join("")
          .replace(/\s+/g, " ")
          .trim();
        if (runsText) paraTexts.push(runsText);
      }
      const joined = paraTexts.join(" | ").trim().normalize("NFC");
      if (joined) return joined;
    }
    return "";
  };

  const extractedHeaderText = await extractHeaderOrFooterText(
    /^word\/header\d*\.xml$/i
  );
  const extractedFooterText = await extractHeaderOrFooterText(
    /^word\/footer\d*\.xml$/i
  );

  // Read main document.xml
  const docBytes = await readZipEntrySafe(
    documentEntry,
    getCompressedSize(documentEntry),
    tracker
  );
  const docXml = new TextDecoder("utf-8").decode(docBytes);
  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body\s*>/i.exec(docXml);
  if (!bodyMatch) {
    throw new ProcessingError(
      `"${filename}" has malformed word/document.xml (missing <w:body>).`
    );
  }

  const bodyXml = bodyMatch[1];
  const blocks: LayoutBlock[] = [];
  const previewParts: string[] = [];
  const listCounters = new Map<string, number>();
  let imageCount = 0;
  let tableCount = 0;
  let listCount = 0;

  // Walk top-level <w:p> and <w:tbl> elements inside <w:body> in order
  const topElementRegex =
    /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl\s*>|<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/gi;
  let elMatch: RegExpExecArray | null;

  while ((elMatch = topElementRegex.exec(bodyXml)) !== null) {
    if (elMatch[1] !== undefined) {
      // <w:tbl>
      const tblXml = elMatch[1];
      const trRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr\s*>/gi;
      const rowsHtml: string[] = [];
      let rowIdx = 0;
      let trMatch: RegExpExecArray | null;
      while ((trMatch = trRegex.exec(tblXml)) !== null) {
        const tcRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc\s*>/gi;
        const cells: string[] = [];
        let tcMatch: RegExpExecArray | null;
        while ((tcMatch = tcRegex.exec(trMatch[1])) !== null) {
          const tcParaTexts: string[] = [];
          for (const pm of tcMatch[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p\s*>/gi)) {
            const pText = [
              ...pm[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t\s*>/gi),
            ]
              .map((m) => decodeHtmlEntities(m[1]))
              .join("")
              .replace(/\s+/g, " ")
              .trim();
            if (pText) tcParaTexts.push(pText);
          }
          const cellText = (
            tcParaTexts.length > 0
              ? tcParaTexts.join(" ")
              : [...tcMatch[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t\s*>/gi)]
                  .map((m) => decodeHtmlEntities(m[1]))
                  .join("")
          )
            .replace(/\s+/g, " ")
            .trim()
            .normalize("NFC");
          cells.push(cellText);
        }
        if (cells.length > 0) {
          const isHeaderRow =
            rowIdx === 0 || /<w:tblHeader\b/i.test(trMatch[1]);
          blocks.push({
            type: "table-row",
            cells,
            isHeaderRow,
            backgroundColor: isHeaderRow ? "#f1f5f9" : undefined,
            borderColor: "#cbd5e1",
            marginBottomPt: 2,
          });
          const tag = isHeaderRow ? "th" : "td";
          rowsHtml.push(
            `<tr>${cells.map((c) => `<${tag}>${escapeHtmlText(c)}</${tag}>`).join("")}</tr>`
          );
          rowIdx += 1;
        }
      }
      if (rowsHtml.length > 0) {
        tableCount += 1;
        previewParts.push(`<table>${rowsHtml.join("")}</table>`);
      }
    } else if (elMatch[2] !== undefined) {
      // <w:p>
      const parsedP = parseBodyParagraph(
        elMatch[2],
        defaultTextColor,
        imageDataMap,
        listCounters,
        numberingFormats,
        headingStyleLevels
      );
      blocks.push(...parsedP.blocks);
      previewParts.push(...parsedP.previewHtmlParts);
      if (parsedP.isList) listCount += 1;
      imageCount += parsedP.imageCount;
    }
  }

  if (blocks.length === 0) {
    throw new ProcessingError(
      `"${filename}" contains no printable text, tables, or images.`
    );
  }

  return {
    blocks,
    previewHtml: previewParts.join("\n"),
    extractedHeaderText,
    extractedFooterText,
    imageCount,
    tableCount,
    listCount,
    warnings,
  };
}

/**
 * Convert DOCX bytes to a multi-page PDF entirely in the browser.
 */
export async function convertDocxBytesToPdf(
  docxBytes: Uint8Array,
  filename: string,
  options: WordToPdfOptions = DEFAULT_WORD_TO_PDF_OPTIONS,
  backend: HtmlPdfRenderBackend = typeof document !== "undefined"
    ? createBrowserCanvasHtmlBackend()
    : createDeterministicTextBackend(),
  onProgress?: (progress: number) => void
): Promise<WordToPdfExecutionResult> {
  const dimensions = resolvePageDimensionsPt(
    options.pageSize,
    options.orientation
  );

  const parsed = await validateAndParseDocxBytes(
    docxBytes,
    filename,
    normalizeHexColor(options.textColor, "#111827")
  );
  onProgress?.(20);

  const resolvedHeader =
    options.headerText.trim() ||
    (options.useDocxHeaderFooter ? parsed.extractedHeaderText : "");
  const resolvedFooter =
    options.footerText.trim() ||
    (options.useDocxHeaderFooter ? parsed.extractedFooterText : "");

  const renderOptions: HtmlToPdfOptions = {
    pageSize: options.pageSize,
    orientation: options.orientation,
    marginsMm: options.marginsMm,
    backgroundColor: options.backgroundColor,
    textColor: options.textColor,
    fontSizePt: options.fontSizePt,
    lineHeight: options.lineHeight,
    headerText: resolvedHeader,
    footerText: resolvedFooter,
    includePageNumbers: options.includePageNumbers,
    pageNumberFormat: options.pageNumberFormat,
    printFriendly: true,
    outputFilename: filename,
  };

  validateHtmlToPdfOptions(renderOptions, dimensions);

  const pages = paginateLayoutBlocks(
    parsed.blocks,
    renderOptions,
    dimensions,
    backend
  );
  if (pages.length === 0) {
    throw new ProcessingError("Failed to paginate DOCX document content.");
  }

  const pngPages = await backend.renderPagesToPngBytes(
    pages,
    renderOptions,
    dimensions,
    (pct) => onProgress?.(Math.min(90, pct))
  );

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeBaseName(filename));
  pdfDoc.setCreator("KagojKit Word to PDF");
  pdfDoc.setProducer("KagojKit Browser Engine");

  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pngPages.length; i += 1) {
    const page = pdfDoc.addPage([dimensions.widthPt, dimensions.heightPt]);
    const embeddedPng = await pdfDoc.embedPng(pngPages[i]);
    page.drawImage(embeddedPng, {
      x: 0,
      y: 0,
      width: dimensions.widthPt,
      height: dimensions.heightPt,
    });
    if (i === 0) {
      page.drawText("", {
        x: 0,
        y: 0,
        size: 1,
        font: helvetica,
        color: rgb(1, 1, 1),
      });
    }
  }

  const pdfBytes = await pdfDoc.save();
  const blob = createBlob(pdfBytes, "application/pdf");
  const outFilename = buildOutputFilename(filename, "converted", "pdf");

  onProgress?.(100);

  return {
    pdfResult: {
      filename: outFilename,
      blob,
    },
    pageCount: pages.length,
    parsedSummary: {
      blockCount: parsed.blocks.length,
      imageCount: parsed.imageCount,
      tableCount: parsed.tableCount,
      listCount: parsed.listCount,
      warnings: parsed.warnings,
    },
    previewHtml: parsed.previewHtml,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertDocxFileToPdf(
  file: File,
  options: WordToPdfOptions = DEFAULT_WORD_TO_PDF_OPTIONS,
  backend?: HtmlPdfRenderBackend,
  onProgress?: (progress: number) => void
): Promise<WordToPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertDocxBytesToPdf(bytes, file.name, options, backend, onProgress);
}

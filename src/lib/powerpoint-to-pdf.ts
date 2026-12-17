import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  decodeHtmlEntities,
  normalizeHexColor,
} from "@/lib/processors/pdf/html-to-pdf";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const MAX_PPTX_COMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PPTX_DECOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_PPTX_ENTRY_COUNT = 2500;
export const MAX_PPTX_COMPRESSION_RATIO = 120;
export const MAX_PPTX_SLIDE_COUNT = 200;

const EMU_PER_PT = 12700;

export const PPTX_TO_PDF_DISCLOSURE: readonly string[] = [
  "Legacy binary .ppt files are not supported in browser-only mode; save or export as .pptx first.",
  "VBA macros, animations, slide transitions, SmartArt, and external links are ignored or blocked for security.",
  "Text, shapes, tables, and embedded images are rendered locally via browser Canvas2D with system Unicode/Bengali/Hindi fonts; minor spacing differences from PowerPoint may occur.",
];

export interface PptxTextRun {
  readonly text: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly fontSizePt: number;
  readonly color: string;
}

export interface PptxParagraph {
  readonly align: "left" | "center" | "right";
  readonly bulletPrefix: string;
  readonly runs: readonly PptxTextRun[];
}

export type PptxSlideElement =
  | {
      readonly kind: "shape";
      readonly xPt: number;
      readonly yPt: number;
      readonly wPt: number;
      readonly hPt: number;
      readonly fillColor?: string;
      readonly strokeColor?: string;
      readonly paragraphs: readonly PptxParagraph[];
    }
  | {
      readonly kind: "image";
      readonly xPt: number;
      readonly yPt: number;
      readonly wPt: number;
      readonly hPt: number;
      readonly dataUrl: string;
    }
  | {
      readonly kind: "table";
      readonly xPt: number;
      readonly yPt: number;
      readonly wPt: number;
      readonly hPt: number;
      readonly rows: readonly (readonly {
        readonly text: string;
        readonly fillColor?: string;
      }[])[];
    };

export interface ParsedPptxSlide {
  readonly slideNumber: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly backgroundColor: string;
  readonly backgroundImageDataUrl?: string;
  readonly elements: readonly PptxSlideElement[];
}

export interface ParsedPptxPresentation {
  readonly filename: string;
  readonly slideWidthPt: number;
  readonly slideHeightPt: number;
  readonly slides: readonly ParsedPptxSlide[];
  readonly warnings: readonly string[];
}

export interface PptxRenderBackend {
  renderSlidesToPngBytes(
    slides: readonly ParsedPptxSlide[],
    onSlideRendered?: (slideNumber: number, totalSlides: number) => void,
    signal?: AbortSignal
  ): Promise<readonly Uint8Array[]>;
}

export interface PowerPointToPdfOptions {
  readonly signal?: AbortSignal;
}

export interface PowerPointToPdfProgress {
  readonly stage: "validating" | "parsing" | "rendering" | "building-pdf" | "done";
  readonly currentSlide: number;
  readonly totalSlides: number;
  readonly percent: number;
  readonly message: string;
}

export interface PowerPointToPdfExecutionResult {
  readonly pdfResult: ProcessingResult;
  readonly slideCount: number;
  readonly slideWidthPt: number;
  readonly slideHeightPt: number;
  readonly warnings: readonly string[];
}

function getAttr(attrs: string, name: string): string | undefined {
  const m = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i"
  ).exec(attrs);
  return m ? (m[1] ?? m[2]) : undefined;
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

function inferImageMime(path: string): string | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return null;
}

async function readZipEntrySafe(
  entry: JSZip.JSZipObject,
  tracker: { totalDecompressed: number }
): Promise<Uint8Array> {
  const internal = entry as unknown as {
    _data?: { compressedSize?: number };
  };
  const compressedSize = internal._data?.compressedSize ?? 0;
  const bytes = await entry.async("uint8array");
  tracker.totalDecompressed += bytes.byteLength;
  if (tracker.totalDecompressed > MAX_PPTX_DECOMPRESSED_BYTES) {
    throw new ProcessingError(
      "Presentation exceeds safe decompressed size limit (potential ZIP bomb)."
    );
  }
  if (
    compressedSize > 0 &&
    bytes.byteLength > 1024 * 1024 &&
    bytes.byteLength / compressedSize > MAX_PPTX_COMPRESSION_RATIO
  ) {
    throw new ProcessingError(
      `Presentation entry "${entry.name}" has an unsafe compression ratio (potential ZIP bomb).`
    );
  }
  return bytes;
}

function parseXfrmBoxPt(
  xmlFragment: string,
  fallbackW: number,
  fallbackH: number
): {
  readonly xPt: number;
  readonly yPt: number;
  readonly wPt: number;
  readonly hPt: number;
} {
  const offMatch = /<a:off\b([^>]*)\/?>/i.exec(xmlFragment);
  const extMatch = /<a:ext\b([^>]*)\/?>/i.exec(xmlFragment);
  const xEmu = Number(offMatch ? getAttr(offMatch[1], "x") : 0);
  const yEmu = Number(offMatch ? getAttr(offMatch[1], "y") : 0);
  const cxEmu = Number(extMatch ? getAttr(extMatch[1], "cx") : 0);
  const cyEmu = Number(extMatch ? getAttr(extMatch[1], "cy") : 0);

  return {
    xPt: Number.isFinite(xEmu) ? xEmu / EMU_PER_PT : 0,
    yPt: Number.isFinite(yEmu) ? yEmu / EMU_PER_PT : 0,
    wPt: Number.isFinite(cxEmu) && cxEmu > 0 ? cxEmu / EMU_PER_PT : fallbackW,
    hPt: Number.isFinite(cyEmu) && cyEmu > 0 ? cyEmu / EMU_PER_PT : fallbackH,
  };
}

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: "#000000",
  lt1: "#ffffff",
  tx1: "#0f172a",
  bg1: "#ffffff",
  dk2: "#1f497d",
  lt2: "#eeece1",
  tx2: "#1e293b",
  bg2: "#f8fafc",
  accent1: "#4f81bd",
  accent2: "#c0504d",
  accent3: "#9bbb59",
  accent4: "#8064a2",
  accent5: "#4bacc6",
  accent6: "#f79646",
};

function parseThemeColors(themeXml: string): Record<string, string> {
  const map: Record<string, string> = { ...DEFAULT_THEME_COLORS };
  const tags = [
    "dk1",
    "lt1",
    "dk2",
    "lt2",
    "accent1",
    "accent2",
    "accent3",
    "accent4",
    "accent5",
    "accent6",
  ];
  for (const tag of tags) {
    const m = new RegExp(`<a:${tag}\\b[^>]*>([\\s\\S]*?)<\\/a:${tag}\\s*>`, "i").exec(
      themeXml
    );
    if (!m) continue;
    const srgb = /<a:srgbClr\b[^>]*val\s*=\s*["']([0-9a-fA-F]{6})["']/i.exec(m[1]);
    const sys = /<a:sysClr\b[^>]*lastClr\s*=\s*["']([0-9a-fA-F]{6})["']/i.exec(m[1]);
    const hex = srgb?.[1] ?? sys?.[1];
    if (hex) {
      map[tag] = normalizeHexColor(`#${hex}`, map[tag]);
    }
  }
  map.tx1 = map.dk1;
  map.bg1 = map.lt1;
  map.tx2 = map.dk2;
  map.bg2 = map.lt2;
  return map;
}

function extractColorFromFragment(
  xmlFragment: string,
  themeColors: Record<string, string> = DEFAULT_THEME_COLORS
): string | undefined {
  const srgb = /<a:srgbClr\b[^>]*val\s*=\s*["']([0-9a-fA-F]{6})["']/i.exec(
    xmlFragment
  );
  if (srgb) {
    return normalizeHexColor(`#${srgb[1]}`, "#0f172a");
  }
  const scheme = /<a:schemeClr\b[^>]*val\s*=\s*["']([^"']+)["']/i.exec(
    xmlFragment
  );
  if (scheme) {
    const key = scheme[1].toLowerCase();
    if (themeColors[key]) return themeColors[key];
  }
  return undefined;
}

function extractSolidColor(
  xmlFragment: string,
  themeColors: Record<string, string> = DEFAULT_THEME_COLORS
): string | undefined {
  const solidMatch = /<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill\s*>/i.exec(
    xmlFragment
  );
  if (solidMatch) {
    return extractColorFromFragment(solidMatch[1], themeColors);
  }
  const gradMatch = /<a:gradFill\b[^>]*>([\s\S]*?)<\/a:gradFill\s*>/i.exec(
    xmlFragment
  );
  if (gradMatch) {
    return extractColorFromFragment(gradMatch[1], themeColors);
  }
  return undefined;
}

function parseTextBodyParagraphs(
  txBodyXml: string,
  themeColors: Record<string, string> = DEFAULT_THEME_COLORS,
  defaults: { readonly fontSizePt?: number; readonly bold?: boolean } = {}
): PptxParagraph[] {
  const paragraphs: PptxParagraph[] = [];
  let autoNum = 0;
  const defaultFontSizePt = defaults.fontSizePt ?? 16;
  const defaultBold = defaults.bold ?? false;

  for (const pm of txBodyXml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p\s*>/gi)) {
    const pXml = pm[1];
    const pPrMatch = /<a:pPr\b([^>]*)(?:\/>|>([\s\S]*?)<\/a:pPr\s*>)/i.exec(
      pXml
    );
    const pPrAttrs = pPrMatch?.[1] ?? "";
    const pPrInner = pPrMatch?.[2] ?? "";
    const algn = getAttr(pPrAttrs, "algn")?.toLowerCase();
    const align: "left" | "center" | "right" =
      algn === "ctr" ? "center" : algn === "r" ? "right" : "left";

    let bulletPrefix = "";
    const buCharMatch = /<a:buChar\b[^>]*char\s*=\s*["']([^"']+)["']/i.exec(
      pPrInner
    );
    if (buCharMatch) {
      bulletPrefix = `${decodeHtmlEntities(buCharMatch[1])} `;
    } else if (/<a:buAutoNum\b/i.test(pPrInner)) {
      autoNum += 1;
      bulletPrefix = `${autoNum}. `;
    }

    const runs: PptxTextRun[] = [];
    const tokenRegex =
      /<a:r\b[^>]*>([\s\S]*?)<\/a:r\s*>|<a:fld\b[^>]*>([\s\S]*?)<\/a:fld\s*>|<a:br\b[^>]*\/?>/gi;
    let tok: RegExpExecArray | null;
    while ((tok = tokenRegex.exec(pXml)) !== null) {
      if (tok[0].toLowerCase().startsWith("<a:br")) {
        runs.push({
          text: "\n",
          bold: defaultBold,
          italic: false,
          underline: false,
          fontSizePt: defaultFontSizePt,
          color: themeColors.tx1 ?? "#0f172a",
        });
        continue;
      }
      const rXml = tok[1] ?? tok[2] ?? "";
      const rPrMatch = /<a:rPr\b([^>]*)(?:\/>|>([\s\S]*?)<\/a:rPr\s*>)/i.exec(
        rXml
      );
      const rPrAttrs = rPrMatch?.[1] ?? "";
      const rPrInner = rPrMatch?.[2] ?? "";

      const bAttr = getAttr(rPrAttrs, "b");
      const bold = bAttr !== undefined ? bAttr === "1" : defaultBold;
      const italic = getAttr(rPrAttrs, "i") === "1";
      const uAttr = getAttr(rPrAttrs, "u");
      const underline = Boolean(uAttr && uAttr.toLowerCase() !== "none");
      const szRaw = Number(getAttr(rPrAttrs, "sz"));
      const fontSizePt =
        Number.isFinite(szRaw) && szRaw > 0
          ? Math.max(8, Math.min(72, szRaw / 100))
          : defaultFontSizePt;
      const color =
        extractSolidColor(rPrInner, themeColors) ??
        themeColors.tx1 ??
        "#0f172a";

      const tMatch = /<a:t\b[^>]*>([\s\S]*?)<\/a:t\s*>/i.exec(rXml);
      if (tMatch) {
        const text = decodeHtmlEntities(tMatch[1]).normalize("NFC");
        if (text.length > 0) {
          runs.push({
            text,
            bold,
            italic,
            underline,
            fontSizePt,
            color,
          });
        }
      }
    }

    if (runs.length > 0) {
      paragraphs.push({ align, bulletPrefix, runs });
    }
  }

  return paragraphs;
}

/**
 * Validate and parse a .pptx OpenXML presentation safely in browser memory.
 */
export async function validateAndParsePptxBytes(
  bytes: Uint8Array,
  filename: string
): Promise<ParsedPptxPresentation> {
  if (bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  if (bytes.byteLength > MAX_PPTX_COMPRESSED_BYTES) {
    throw new ProcessingError(
      `"${filename}" exceeds the 50 MB maximum PowerPoint file size.`
    );
  }

  // Reject OLE2 legacy .ppt or encrypted .pptx
  const isOle2 =
    bytes.byteLength >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  if (isOle2) {
    if (filename.toLowerCase().endsWith(".ppt")) {
      throw new ProcessingError(
        `"${filename}" uses the legacy binary .ppt format, which is not supported in browser-only mode. Please save or export as .pptx first.`
      );
    }
    throw new ProcessingError(
      `"${filename}" is password-protected or encrypted and cannot be opened in the browser.`
    );
  }

  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new ProcessingError(
      `"${filename}" is not a valid .pptx (ZIP/OpenXML) presentation.`
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new ProcessingError(
      `"${filename}" is corrupted or unreadable as a .pptx archive.`
    );
  }

  const allEntries = Object.values(zip.files);
  if (allEntries.length > MAX_PPTX_ENTRY_COUNT) {
    throw new ProcessingError(
      `"${filename}" contains too many archive entries (${allEntries.length}).`
    );
  }

  const presEntry = zip.file("ppt/presentation.xml");
  const contentTypesEntry = zip.file("[Content_Types].xml");
  if (!presEntry || !contentTypesEntry) {
    throw new ProcessingError(
      `"${filename}" is missing required .pptx entries (ppt/presentation.xml or [Content_Types].xml).`
    );
  }

  const warnings: string[] = [];
  const tracker = { totalDecompressed: 0 };

  if (zip.file(/vbaProject\.bin/i).length > 0) {
    warnings.push(
      "Embedded VBA macros (vbaProject.bin) were detected and ignored for security."
    );
  }

  const presXml = new TextDecoder("utf-8").decode(
    await readZipEntrySafe(presEntry, tracker)
  );

  // Parse theme colors from ppt/theme/theme1.xml if present
  const themeEntry = zip.file("ppt/theme/theme1.xml");
  const themeColors = themeEntry
    ? parseThemeColors(
        new TextDecoder("utf-8").decode(
          await readZipEntrySafe(themeEntry, tracker)
        )
      )
    : { ...DEFAULT_THEME_COLORS };

  // Slide size in EMUs (default 16:9 widescreen 9144000 x 5143500 -> 720 x 405 pt)
  const sldSzMatch = /<p:sldSz\b([^>]*)\/?>/i.exec(presXml);
  const cxEmu = Number(sldSzMatch ? getAttr(sldSzMatch[1], "cx") : 9144000);
  const cyEmu = Number(sldSzMatch ? getAttr(sldSzMatch[1], "cy") : 5143500);
  const slideWidthPt =
    Number.isFinite(cxEmu) && cxEmu > 0 ? cxEmu / EMU_PER_PT : 720;
  const slideHeightPt =
    Number.isFinite(cyEmu) && cyEmu > 0 ? cyEmu / EMU_PER_PT : 405;

  const presRelMap = new Map<string, string>();
  const presRelsEntry = zip.file("ppt/_rels/presentation.xml.rels");
  if (presRelsEntry) {
    const relXml = new TextDecoder("utf-8").decode(
      await readZipEntrySafe(presRelsEntry, tracker)
    );
    for (const rm of relXml.matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
      const id = getAttr(rm[1], "Id");
      const target = getAttr(rm[1], "Target");
      const mode = getAttr(rm[1], "TargetMode");
      if (mode?.toLowerCase() === "external") {
        warnings.push(
          `Blocked external presentation link "${target ?? ""}" for security.`
        );
        continue;
      }
      if (id && target) {
        const clean = target.replace(/^\/+/, "");
        presRelMap.set(id, clean.startsWith("ppt/") ? clean : `ppt/${clean}`);
      }
    }
  }

  const slideOrderPaths: string[] = [];
  const sldIdMatches = [...presXml.matchAll(/<p:sldId\b([^>]*)\/?>/gi)];
  for (const sm of sldIdMatches) {
    const rId = getAttr(sm[1], "r:id");
    if (rId && presRelMap.has(rId)) {
      slideOrderPaths.push(presRelMap.get(rId)!);
    }
  }

  // Fallback to natural slideN.xml ordering if <p:sldIdLst> lacked r:id mapping
  if (slideOrderPaths.length === 0) {
    const slideFiles = zip
      .file(/^ppt\/slides\/slide\d+\.xml$/i)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    slideFiles.forEach((f) => slideOrderPaths.push(f.name));
  }

  if (slideOrderPaths.length === 0) {
    throw new ProcessingError(`"${filename}" contains 0 slides.`);
  }
  if (slideOrderPaths.length > MAX_PPTX_SLIDE_COUNT) {
    throw new ProcessingError(
      `"${filename}" has ${slideOrderPaths.length} slides, exceeding the ${MAX_PPTX_SLIDE_COUNT}-slide safety limit.`
    );
  }

  const slides: ParsedPptxSlide[] = [];

  for (let idx = 0; idx < slideOrderPaths.length; idx += 1) {
    const slidePath = slideOrderPaths[idx];
    const slideEntry = zip.file(slidePath);
    if (!slideEntry) {
      warnings.push(`Slide ${idx + 1} (${slidePath}) was missing.`);
      continue;
    }

    const slideXml = new TextDecoder("utf-8").decode(
      await readZipEntrySafe(slideEntry, tracker)
    );

    // Load per-slide image relationships
    const slideMediaMap = new Map<string, string>();
    const slideBase = slidePath.split("/").pop() ?? "";
    const slideRelsPath = `ppt/slides/_rels/${slideBase}.rels`;
    const slideRelsEntry = zip.file(slideRelsPath);
    if (slideRelsEntry) {
      const sRelXml = new TextDecoder("utf-8").decode(
        await readZipEntrySafe(slideRelsEntry, tracker)
      );
      for (const rm of sRelXml.matchAll(/<Relationship\b([^>]*)\/?>/gi)) {
        const id = getAttr(rm[1], "Id");
        const target = getAttr(rm[1], "Target");
        const mode = getAttr(rm[1], "TargetMode");
        if (mode?.toLowerCase() === "external") {
          warnings.push(
            `Blocked external slide link "${target ?? ""}" on slide ${idx + 1}.`
          );
          continue;
        }
        if (!id || !target) continue;
        const normalized = target.replace(/^\.\.\//, "ppt/").replace(/^\/+/, "");
        const resolved = normalized.startsWith("ppt/")
          ? normalized
          : `ppt/${normalized}`;
        const mime = inferImageMime(resolved);
        if (!mime) continue;
        const imgEntry = zip.file(resolved);
        if (imgEntry) {
          const imgBytes = await readZipEntrySafe(imgEntry, tracker);
          slideMediaMap.set(
            id,
            `data:${mime};base64,${uint8ToBase64(imgBytes)}`
          );
        }
      }
    }

    const bgMatch = /<p:bg\b[^>]*>([\s\S]*?)<\/p:bg\s*>/i.exec(slideXml);
    const backgroundColor =
      (bgMatch ? extractSolidColor(bgMatch[1], themeColors) : undefined) ??
      themeColors.bg1 ??
      "#ffffff";
    const bgBlipMatch = bgMatch
      ? /<a:blip\b[^>]*r:embed\s*=\s*["']([^"']+)["']/i.exec(bgMatch[1])
      : null;
    const backgroundImageDataUrl = bgBlipMatch
      ? slideMediaMap.get(bgBlipMatch[1])
      : undefined;

    const elements: PptxSlideElement[] = [];

    // Walk shapes (<p:sp>), pictures (<p:pic>), and tables (<p:graphicFrame>) in <p:spTree>
    const spTreeMatch =
      /<p:spTree\b[^>]*>([\s\S]*?)<\/p:spTree\s*>/i.exec(slideXml);
    const spTree = spTreeMatch ? spTreeMatch[1] : slideXml;

    const elementRegex =
      /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp\s*>|<p:pic\b[^>]*>([\s\S]*?)<\/p:pic\s*>|<p:graphicFrame\b[^>]*>([\s\S]*?)<\/p:graphicFrame\s*>/gi;
    let em: RegExpExecArray | null;

    while ((em = elementRegex.exec(spTree)) !== null) {
      if (em[1] !== undefined) {
        // <p:sp>
        const spXml = em[1];
        const spPrMatch = /<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr\s*>/i.exec(spXml);
        const spPr = spPrMatch ? spPrMatch[1] : "";
        const box = parseXfrmBoxPt(
          spPr,
          slideWidthPt * 0.8,
          slideHeightPt * 0.25
        );
        const fillColor = extractSolidColor(
          spPr.replace(/<a:ln\b[\s\S]*?<\/a:ln\s*>/gi, ""),
          themeColors
        );
        const lnMatch = /<a:ln\b[^>]*>([\s\S]*?)<\/a:ln\s*>/i.exec(spPr);
        const strokeColor = lnMatch
          ? extractSolidColor(lnMatch[1], themeColors)
          : undefined;

        const phMatch = /<p:ph\b([^>]*)\/?>/i.exec(spXml);
        const phType = phMatch
          ? getAttr(phMatch[1], "type")?.toLowerCase()
          : undefined;
        const placeholderDefaults =
          phType === "title" || phType === "ctrtitle"
            ? { fontSizePt: 32, bold: true }
            : phType === "subtitle"
              ? { fontSizePt: 20, bold: false }
              : {};

        const txMatch = /<p:txBody\b[^>]*>([\s\S]*?)<\/p:txBody\s*>/i.exec(
          spXml
        );
        const paragraphs = txMatch
          ? parseTextBodyParagraphs(txMatch[1], themeColors, placeholderDefaults)
          : [];

        if (paragraphs.length > 0 || fillColor || strokeColor) {
          elements.push({
            kind: "shape",
            ...box,
            fillColor,
            strokeColor,
            paragraphs,
          });
        }
      } else if (em[2] !== undefined) {
        // <p:pic>
        const picXml = em[2];
        const spPrMatch = /<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr\s*>/i.exec(
          picXml
        );
        const box = parseXfrmBoxPt(
          spPrMatch ? spPrMatch[1] : picXml,
          slideWidthPt * 0.4,
          slideHeightPt * 0.4
        );
        const blipMatch =
          /<a:blip\b[^>]*r:embed\s*=\s*["']([^"']+)["']/i.exec(picXml);
        const dataUrl = blipMatch ? slideMediaMap.get(blipMatch[1]) : undefined;
        if (dataUrl) {
          elements.push({
            kind: "image",
            ...box,
            dataUrl,
          });
        }
      } else if (em[3] !== undefined) {
        // <p:graphicFrame> (check for <a:tbl>)
        const gfXml = em[3];
        const tblMatch = /<a:tbl\b[^>]*>([\s\S]*?)<\/a:tbl\s*>/i.exec(gfXml);
        if (tblMatch) {
          const box = parseXfrmBoxPt(
            gfXml,
            slideWidthPt * 0.8,
            slideHeightPt * 0.4
          );
          const rows: Array<
            Array<{ readonly text: string; readonly fillColor?: string }>
          > = [];
          for (const trm of tblMatch[1].matchAll(
            /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr\s*>/gi
          )) {
            const cells: Array<{
              readonly text: string;
              readonly fillColor?: string;
            }> = [];
            for (const tcm of trm[1].matchAll(
              /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc\s*>/gi
            )) {
              const tcXml = tcm[1];
              const tcPrMatch =
                /<a:tcPr\b[^>]*>([\s\S]*?)<\/a:tcPr\s*>/i.exec(tcXml);
              const fillColor = tcPrMatch
                ? extractSolidColor(tcPrMatch[1], themeColors)
                : undefined;
              const cellTexts = [
                ...tcXml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t\s*>/gi),
              ].map((m) => decodeHtmlEntities(m[1]));
              cells.push({
                text: cellTexts.join("").replace(/\s+/g, " ").trim().normalize("NFC"),
                fillColor,
              });
            }
            if (cells.length > 0) {
              rows.push(cells);
            }
          }
          if (rows.length > 0) {
            elements.push({
              kind: "table",
              ...box,
              rows,
            });
          }
        }
      }
    }

    slides.push({
      slideNumber: idx + 1,
      widthPt: slideWidthPt,
      heightPt: slideHeightPt,
      backgroundColor,
      backgroundImageDataUrl,
      elements,
    });
  }

  return {
    filename,
    slideWidthPt,
    slideHeightPt,
    slides,
    warnings,
  };
}

/**
 * Deterministic Node/Vitest backend producing minimal valid PNGs per slide.
 */
export function createDeterministicPptxBackend(): PptxRenderBackend {
  const oneByOnePng = Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
    0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
    156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
    174, 66, 96, 130,
  ]);
  return {
    async renderSlidesToPngBytes(slides, onSlideRendered, signal) {
      const out: Uint8Array[] = [];
      for (let i = 0; i < slides.length; i += 1) {
        if (signal?.aborted) {
          throw new ProcessingError("PowerPoint to PDF conversion was cancelled.");
        }
        out.push(oneByOnePng);
        onSlideRendered?.(i + 1, slides.length);
      }
      return out;
    },
  };
}

/**
 * Browser Canvas2D backend rendering PPTX slide backgrounds, shapes, text, tables, and embedded images.
 */
export function createBrowserCanvasPptxBackend(): PptxRenderBackend {
  const loadImage = (dataUrl: string): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });

  return {
    async renderSlidesToPngBytes(slides, onSlideRendered, signal) {
      const dpiScale = 2;
      const out: Uint8Array[] = [];

      for (let i = 0; i < slides.length; i += 1) {
        if (signal?.aborted) {
          throw new ProcessingError("PowerPoint to PDF conversion was cancelled.");
        }

        const slide = slides[i];
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(slide.widthPt * dpiScale));
        canvas.height = Math.max(1, Math.round(slide.heightPt * dpiScale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new ProcessingError(
            `Failed to allocate 2D canvas for slide ${slide.slideNumber}.`
          );
        }

        ctx.scale(dpiScale, dpiScale);
        ctx.fillStyle = slide.backgroundColor;
        ctx.fillRect(0, 0, slide.widthPt, slide.heightPt);
        if (slide.backgroundImageDataUrl) {
          const bgImg = await loadImage(slide.backgroundImageDataUrl);
          if (bgImg && bgImg.naturalWidth > 0) {
            ctx.drawImage(bgImg, 0, 0, slide.widthPt, slide.heightPt);
          }
        }

        for (const el of slide.elements) {
          if (el.kind === "image") {
            const img = await loadImage(el.dataUrl);
            if (img && img.naturalWidth > 0) {
              ctx.drawImage(img, el.xPt, el.yPt, el.wPt, el.hPt);
            }
            continue;
          }

          if (el.kind === "table") {
            const rowCount = el.rows.length;
            const colCount = Math.max(1, ...el.rows.map((r) => r.length));
            const cellW = el.wPt / colCount;
            const cellH = el.hPt / Math.max(1, rowCount);

            el.rows.forEach((row, rIdx) => {
              row.forEach((cell, cIdx) => {
                const cx = el.xPt + cIdx * cellW;
                const cy = el.yPt + rIdx * cellH;
                ctx.fillStyle =
                  cell.fillColor ?? (rIdx === 0 ? "#f1f5f9" : "#ffffff");
                ctx.fillRect(cx, cy, cellW, cellH);
                ctx.strokeStyle = "#cbd5e1";
                ctx.lineWidth = 0.75;
                ctx.strokeRect(cx, cy, cellW, cellH);

                ctx.font = `${rIdx === 0 ? "700" : "400"} 11px "Noto Sans Bengali", "Nirmala UI", "Segoe UI", system-ui, sans-serif`;
                ctx.fillStyle = "#0f172a";
                ctx.textBaseline = "middle";
                ctx.textAlign = "left";
                ctx.fillText(cell.text, cx + 6, cy + cellH / 2, Math.max(10, cellW - 12));
              });
            });
            continue;
          }

          // Shape + text body
          if (el.fillColor) {
            ctx.fillStyle = el.fillColor;
            ctx.fillRect(el.xPt, el.yPt, el.wPt, el.hPt);
          }
          if (el.strokeColor) {
            ctx.strokeStyle = el.strokeColor;
            ctx.lineWidth = 1;
            ctx.strokeRect(el.xPt, el.yPt, el.wPt, el.hPt);
          }

          if (el.paragraphs.length > 0) {
            let cursorY = el.yPt + 8;
            const maxW = Math.max(24, el.wPt - 16);
            ctx.textBaseline = "top";

            for (const para of el.paragraphs) {
              const firstRun = para.runs[0];
              const baseFontSize = firstRun?.fontSizePt ?? 14;
              const lineH = baseFontSize * 1.32;
              const fullText =
                para.bulletPrefix + para.runs.map((r) => r.text).join("");

              ctx.font = `${firstRun?.italic ? "italic" : "normal"} ${firstRun?.bold ? "700" : "400"} ${baseFontSize}px "Noto Sans Bengali", "Nirmala UI", "Segoe UI", system-ui, sans-serif`;
              ctx.fillStyle = firstRun?.color ?? "#0f172a";

              // Simple word wrap inside shape box
              const words = fullText.split(/\s+/);
              const wrappedLines: string[] = [];
              let currentLine = "";
              for (const w of words) {
                const candidate = currentLine ? `${currentLine} ${w}` : w;
                if (currentLine && ctx.measureText(candidate).width > maxW) {
                  wrappedLines.push(currentLine);
                  currentLine = w;
                } else {
                  currentLine = candidate;
                }
              }
              if (currentLine) wrappedLines.push(currentLine);

              for (const line of wrappedLines) {
                if (cursorY + lineH > el.yPt + el.hPt + 4) break;
                let drawX = el.xPt + 8;
                ctx.textAlign = "left";
                if (para.align === "center") {
                  drawX = el.xPt + el.wPt / 2;
                  ctx.textAlign = "center";
                } else if (para.align === "right") {
                  drawX = el.xPt + el.wPt - 8;
                  ctx.textAlign = "right";
                }
                ctx.fillText(line, drawX, cursorY);
                cursorY += lineH;
              }
              cursorY += 4;
            }
          }
        }

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png")
        );
        if (!blob) {
          throw new ProcessingError(
            `Failed to encode slide ${slide.slideNumber} image.`
          );
        }
        out.push(new Uint8Array(await blob.arrayBuffer()));
        canvas.width = 0;
        canvas.height = 0;

        onSlideRendered?.(i + 1, slides.length);
      }

      return out;
    },
  };
}

/**
 * Convert PowerPoint (.pptx) bytes into a multi-page PDF using pdf-lib entirely in browser memory.
 */
export async function convertPptxBytesToPdf(
  bytes: Uint8Array,
  filename: string,
  options: PowerPointToPdfOptions = {},
  backend: PptxRenderBackend = typeof document !== "undefined"
    ? createBrowserCanvasPptxBackend()
    : createDeterministicPptxBackend(),
  onProgress?: (update: PowerPointToPdfProgress) => void
): Promise<PowerPointToPdfExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("PowerPoint to PDF conversion was cancelled.");
  }

  onProgress?.({
    stage: "validating",
    currentSlide: 0,
    totalSlides: 0,
    percent: 5,
    message: "Validating PowerPoint (.pptx) package...",
  });

  const presentation = await validateAndParsePptxBytes(bytes, filename);
  const totalSlides = presentation.slides.length;

  onProgress?.({
    stage: "rendering",
    currentSlide: 0,
    totalSlides,
    percent: 20,
    message: `Rendering ${totalSlides} slide(s) locally...`,
  });

  const pngSlides = await backend.renderSlidesToPngBytes(
    presentation.slides,
    (slideNum, total) => {
      onProgress?.({
        stage: "rendering",
        currentSlide: slideNum,
        totalSlides: total,
        percent: 20 + Math.round((slideNum / total) * 60),
        message: `Rendered slide ${slideNum} of ${total}...`,
      });
    },
    options.signal
  );

  onProgress?.({
    stage: "building-pdf",
    currentSlide: totalSlides,
    totalSlides,
    percent: 88,
    message: "Assembling PDF document with pdf-lib...",
  });

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeBaseName(filename));
  pdfDoc.setCreator("KagojKit PowerPoint to PDF");
  pdfDoc.setProducer("KagojKit Browser Engine");
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < pngSlides.length; i += 1) {
    const slide = presentation.slides[i];
    const page = pdfDoc.addPage([slide.widthPt, slide.heightPt]);
    const embedded = await pdfDoc.embedPng(pngSlides[i]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: slide.widthPt,
      height: slide.heightPt,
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

  const outBytes = await pdfDoc.save();
  const blob = createBlob(outBytes, "application/pdf");
  const outFilename = buildOutputFilename(filename, "converted", "pdf");

  onProgress?.({
    stage: "done",
    currentSlide: totalSlides,
    totalSlides,
    percent: 100,
    message: "PDF conversion complete.",
  });

  return {
    pdfResult: {
      filename: outFilename,
      blob,
    },
    slideCount: totalSlides,
    slideWidthPt: presentation.slideWidthPt,
    slideHeightPt: presentation.slideHeightPt,
    warnings: presentation.warnings,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPptxFileToPdf(
  file: File,
  options?: PowerPointToPdfOptions,
  backend?: PptxRenderBackend,
  onProgress?: (update: PowerPointToPdfProgress) => void
): Promise<PowerPointToPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPptxBytesToPdf(bytes, file.name, options, backend, onProgress);
}


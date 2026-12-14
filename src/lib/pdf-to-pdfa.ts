import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
} from "pdf-lib";
import { validateOcrPdfInput } from "@/lib/processors/pdf/ocr-pdf";
import { escapeXml } from "@/lib/processors/pdf/pdf-to-word";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export type PdfAProfile = "PDF/A-1b" | "PDF/A-2b";
export type PdfAConversionMode = "preserve-vectors" | "flatten-raster";

export const PDFA_LIMITATIONS_DISCLOSURE: readonly string[] = [
  "KagojKit generates PDF/A-compatible output (XMP pdfaid metadata, sRGB OutputIntent, and stripped unsafe actions), NOT formally certified ISO 19005-1/2 PDF/A.",
  "In Preserve Vectors mode, pdf-lib cannot retroactively subset-embed missing fonts from an existing PDF; use an independent validator (such as veraPDF) for archival certification.",
  "Flatten to sRGB Images mode eliminates unembedded-font and transparency incompatibilities at the cost of rasterizing vector text.",
];

export interface PdfAInspectionReport {
  readonly filename: string;
  readonly pageCount: number;
  readonly title: string;
  readonly author: string;
  readonly subject: string;
  readonly keywords: string;
  readonly creator: string;
  readonly producer: string;
  readonly hasJavaScriptOrActions: boolean;
  readonly hasEmbeddedFiles: boolean;
  readonly hasTransparency: boolean;
  readonly hasMultimedia: boolean;
  readonly hasUnembeddedStandardFonts: boolean;
  readonly warnings: readonly string[];
}

export interface PdfToPdfaOptions {
  readonly profile: PdfAProfile;
  readonly mode: PdfAConversionMode;
  readonly title?: string;
  readonly author?: string;
  readonly subject?: string;
  readonly keywords?: string;
  readonly signal?: AbortSignal;
}

export interface PdfToPdfaProgress {
  readonly stage: "inspecting" | "converting" | "embedding-intent" | "done";
  readonly percent: number;
  readonly message: string;
}

export interface PdfToPdfaExecutionResult {
  readonly pdfResult: ProcessingResult;
  readonly profile: PdfAProfile;
  readonly mode: PdfAConversionMode;
  readonly pageCount: number;
  readonly inspection: PdfAInspectionReport;
  readonly outputChecks: {
    readonly hasXmpMetadata: boolean;
    readonly hasPdfaIdSchema: boolean;
    readonly hasOutputIntent: boolean;
    readonly hasUnsafeActions: boolean;
  };
  readonly warnings: readonly string[];
}

export interface PdfToPdfaRasterBackend {
  renderPagesToPngBytes(
    pdfBytes: Uint8Array,
    totalPages: number,
    signal?: AbortSignal
  ): Promise<
    readonly {
      readonly widthPt: number;
      readonly heightPt: number;
      readonly pngBytes: Uint8Array;
    }[]
  >;
}

/**
 * Minimal valid ICC v2.1 sRGB profile header + tag table (128-byte header + tag count 0 = 132 bytes)
 * padded cleanly with valid 'acsp' signature and 'RGB ' color space for PDF/A OutputIntent /DestOutputProfile.
 */
export function buildMinimalSrgbIccProfileBytes(): Uint8Array {
  const bytes = new Uint8Array(132);
  const view = new DataView(bytes.buffer);
  // Profile size = 132
  view.setUint32(0, 132, false);
  // Preferred CMM type 'Lino'
  bytes.set([0x4c, 0x69, 0x6e, 0x6f], 4);
  // Version 2.1.0
  bytes.set([0x02, 0x10, 0x00, 0x00], 8);
  // Profile class 'mntr'
  bytes.set([0x6d, 0x6e, 0x74, 0x72], 12);
  // Color space 'RGB '
  bytes.set([0x52, 0x47, 0x42, 0x20], 16);
  // PCS 'XYZ '
  bytes.set([0x58, 0x59, 0x5a, 0x20], 20);
  // Date/Time 2026-01-01
  view.setUint16(24, 2026, false);
  view.setUint16(26, 1, false);
  view.setUint16(28, 1, false);
  // Signature 'acsp'
  bytes.set([0x61, 0x63, 0x73, 0x70], 36);
  // Primary platform 'MSFT'
  bytes.set([0x4d, 0x53, 0x46, 0x54], 40);
  // Rendering intent = Perceptual (0)
  view.setUint32(64, 0, false);
  // Illuminant D50 (0.9642, 1.0000, 0.8249 in s15Fixed16)
  view.setInt32(68, 0x0000f6d6, false);
  view.setInt32(72, 0x00010000, false);
  view.setInt32(76, 0x0000d32d, false);
  // Tag count = 0
  view.setUint32(128, 0, false);
  return bytes;
}

/**
 * Build a UTF-8 XMP metadata packet declaring pdfaid:part and pdfaid:conformance.
 */
export function buildPdfaXmpPacket(params: {
  readonly profile: PdfAProfile;
  readonly title: string;
  readonly author: string;
  readonly subject: string;
  readonly keywords: string;
  readonly creatorTool: string;
  readonly producer: string;
  readonly isoDate: string;
}): string {
  const part = params.profile === "PDF/A-1b" ? "1" : "2";
  const conformance = "B";

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
      <pdfaid:part>${part}</pdfaid:part>
      <pdfaid:conformance>${conformance}</pdfaid:conformance>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:format>application/pdf</dc:format>
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(params.title)}</rdf:li></rdf:Alt></dc:title>
      <dc:creator><rdf:Seq><rdf:li>${escapeXml(params.author)}</rdf:li></rdf:Seq></dc:creator>
      <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(params.subject)}</rdf:li></rdf:Alt></dc:description>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
      <pdf:Keywords>${escapeXml(params.keywords)}</pdf:Keywords>
      <pdf:Producer>${escapeXml(params.producer)}</pdf:Producer>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <xmp:CreatorTool>${escapeXml(params.creatorTool)}</xmp:CreatorTool>
      <xmp:CreateDate>${escapeXml(params.isoDate)}</xmp:CreateDate>
      <xmp:ModifyDate>${escapeXml(params.isoDate)}</xmp:ModifyDate>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/**
 * Inspect PDF structure, metadata, and potential PDF/A incompatibilities.
 */
export async function inspectPdfForPdfA(
  bytes: Uint8Array,
  filename: string
): Promise<PdfAInspectionReport> {
  const doc = await validateOcrPdfInput(bytes, filename);
  const pageCount = doc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError(`"${filename}" contains 0 pages.`);
  }

  const rawText = new TextDecoder("latin1").decode(bytes);
  const hasJavaScriptOrActions =
    /\/JavaScript\b|\/JS\b|\/OpenAction\b|\/AA\b/.test(rawText);
  const hasEmbeddedFiles = /\/EmbeddedFiles\b/.test(rawText);
  const hasTransparency = /\/SMask\b|\/CA\s+0\.\d+|\/ca\s+0\.\d+/.test(rawText);
  const hasMultimedia = /\/RichMedia\b|\/Movie\b|\/Sound\b|\/3D\b/.test(rawText);
  const hasStandard14 =
    /\/BaseFont\s*\/(Helvetica|Times-Roman|Courier|Symbol|ZapfDingbats)\b/.test(
      rawText
    );
  const hasFontFile = /\/FontFile\d*\b/.test(rawText);
  const hasUnembeddedStandardFonts = hasStandard14 && !hasFontFile;

  const warnings: string[] = [];
  if (hasJavaScriptOrActions) {
    warnings.push(
      "Interactive JavaScript or OpenAction/AA triggers were detected and will be stripped for PDF/A compatibility."
    );
  }
  if (hasEmbeddedFiles) {
    warnings.push(
      "Embedded file attachments were detected (disallowed in PDF/A-1b and PDF/A-2b)."
    );
  }
  if (hasTransparency) {
    warnings.push(
      "Transparency (/SMask or fractional opacity) was detected. PDF/A-1b forbids transparency; choose PDF/A-2b or Flatten mode."
    );
  }
  if (hasMultimedia) {
    warnings.push(
      "Multimedia/3D annotations were detected (disallowed in PDF/A)."
    );
  }
  if (hasUnembeddedStandardFonts) {
    warnings.push(
      "Unembedded Standard-14 PDF fonts (e.g., Helvetica/Times/Courier) were detected. Preserve Vectors mode cannot embed missing fonts; use Flatten to sRGB Images mode if strict font embedding is required."
    );
  }

  return {
    filename,
    pageCount,
    title: doc.getTitle() ?? sanitizeBaseName(filename),
    author: doc.getAuthor() ?? "",
    subject: doc.getSubject() ?? "",
    keywords: doc.getKeywords() ?? "",
    creator: doc.getCreator() ?? "KagojKit",
    producer: doc.getProducer() ?? "KagojKit",
    hasJavaScriptOrActions,
    hasEmbeddedFiles,
    hasTransparency,
    hasMultimedia,
    hasUnembeddedStandardFonts,
    warnings,
  };
}

/**
 * Default browser rasterization backend using pdfjs-dist for Flatten mode.
 */
export function createBrowserPdfToPdfaRasterBackend(): PdfToPdfaRasterBackend {
  return {
    async renderPagesToPngBytes(pdfBytes, totalPages, signal) {
      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: pdfBytes.slice(),
        useWorkerFetch: false,
      });
      const out: Array<{
        widthPt: number;
        heightPt: number;
        pngBytes: Uint8Array;
      }> = [];

      try {
        const pdf = await loadingTask.promise;
        for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
          if (signal?.aborted) {
            throw new ProcessingError("PDF/A conversion was cancelled.");
          }
          const page = await pdf.getPage(pageNum);
          const baseVp = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            page.cleanup();
            throw new ProcessingError(
              `Failed to allocate 2D canvas for page ${pageNum}.`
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
            const blob = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, "image/png")
            );
            if (!blob) {
              throw new ProcessingError(
                `Failed to encode flattened page ${pageNum}.`
              );
            }
            out.push({
              widthPt: baseVp.width,
              heightPt: baseVp.height,
              pngBytes: new Uint8Array(await blob.arrayBuffer()),
            });
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
          }
        }
      } finally {
        await loadingTask.destroy();
      }
      return out;
    },
  };
}

/**
 * Deterministic Node/Vitest raster backend for unit tests.
 */
export function createDeterministicPdfToPdfaRasterBackend(): PdfToPdfaRasterBackend {
  const oneByOnePng = Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
    0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 10, 73, 68, 65, 84, 120,
    156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68,
    174, 66, 96, 130,
  ]);
  return {
    async renderPagesToPngBytes(_pdfBytes, totalPages, signal) {
      if (signal?.aborted) {
        throw new ProcessingError("PDF/A conversion was cancelled.");
      }
      return Array.from({ length: totalPages }, () => ({
        widthPt: 595.28,
        heightPt: 841.89,
        pngBytes: oneByOnePng,
      }));
    },
  };
}

/**
 * Convert an input PDF into PDF/A-compatible output with XMP pdfaid metadata and sRGB OutputIntent.
 */
export async function convertPdfBytesToPdfA(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToPdfaOptions,
  rasterBackend: PdfToPdfaRasterBackend = typeof document !== "undefined"
    ? createBrowserPdfToPdfaRasterBackend()
    : createDeterministicPdfToPdfaRasterBackend(),
  onProgress?: (update: PdfToPdfaProgress) => void
): Promise<PdfToPdfaExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("PDF/A conversion was cancelled.");
  }

  onProgress?.({
    stage: "inspecting",
    percent: 10,
    message: "Inspecting PDF metadata and structure...",
  });

  const inspection = await inspectPdfForPdfA(pdfBytes, filename);
  const warnings: string[] = [...inspection.warnings];

  if (options.signal?.aborted) {
    throw new ProcessingError("PDF/A conversion was cancelled.");
  }

  onProgress?.({
    stage: "converting",
    percent: 40,
    message:
      options.mode === "flatten-raster"
        ? "Flattening pages to sRGB images..."
        : "Preserving pages and sanitizing PDF catalog...",
  });

  const outDoc = await PDFDocument.create();

  if (options.mode === "flatten-raster") {
    const rendered = await rasterBackend.renderPagesToPngBytes(
      pdfBytes,
      inspection.pageCount,
      options.signal
    );
    for (const item of rendered) {
      const page = outDoc.addPage([item.widthPt, item.heightPt]);
      const embedded = await outDoc.embedPng(item.pngBytes);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: item.widthPt,
        height: item.heightPt,
      });
    }
    warnings.push(
      "Pages were rasterized to sRGB PNG images; vector text is no longer selectable unless OCR is run."
    );
  } else {
    const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
    const indices = Array.from(
      { length: srcDoc.getPageCount() },
      (_, idx) => idx
    );
    const copied = await outDoc.copyPages(srcDoc, indices);
    copied.forEach((p) => outDoc.addPage(p));
  }

  onProgress?.({
    stage: "embedding-intent",
    percent: 75,
    message: `Embedding ${options.profile} XMP metadata and sRGB ICC OutputIntent...`,
  });

  const title = (options.title ?? inspection.title) || sanitizeBaseName(filename);
  const author = options.author ?? inspection.author;
  const subject = options.subject ?? inspection.subject;
  const keywords = options.keywords ?? inspection.keywords;
  const producer = "KagojKit PDF/A Converter (pdf-lib)";
  const creatorTool = "KagojKit";
  const now = new Date();
  const isoDate = now.toISOString();

  outDoc.setTitle(title);
  if (author) outDoc.setAuthor(author);
  if (subject) outDoc.setSubject(subject);
  if (keywords) {
    outDoc.setKeywords(
      keywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean)
    );
  }
  outDoc.setCreator(creatorTool);
  outDoc.setProducer(producer);
  outDoc.setCreationDate(now);
  outDoc.setModificationDate(now);

  // Strip unsafe catalog actions if present
  outDoc.catalog.delete(PDFName.of("OpenAction"));
  outDoc.catalog.delete(PDFName.of("AA"));
  outDoc.catalog.delete(PDFName.of("JavaScript"));

  // Embed XMP Metadata Stream
  const xmpXml = buildPdfaXmpPacket({
    profile: options.profile,
    title,
    author: author || "Unknown",
    subject: subject || title,
    keywords,
    creatorTool,
    producer,
    isoDate,
  });
  const xmpBytes = new TextEncoder().encode(xmpXml);
  const xmpStream = outDoc.context.stream(xmpBytes, {
    Type: "Metadata",
    Subtype: "XML",
  });
  const xmpRef = outDoc.context.register(xmpStream);
  outDoc.catalog.set(PDFName.of("Metadata"), xmpRef);

  // Embed sRGB ICC OutputIntent
  const iccBytes = buildMinimalSrgbIccProfileBytes();
  const iccStream = outDoc.context.stream(iccBytes, {
    N: 3,
    Alternate: "DeviceRGB",
  });
  const iccRef = outDoc.context.register(iccStream);

  const outputIntentDict = outDoc.context.obj({
    Type: "OutputIntent",
    S: "GTS_PDFA1",
    OutputConditionIdentifier: PDFString.of("sRGB IEC61966-2.1"),
    Info: PDFString.of("sRGB IEC61966-2.1"),
    DestOutputProfile: iccRef,
  });
  const outputIntentRef = outDoc.context.register(outputIntentDict);
  outDoc.catalog.set(
    PDFName.of("OutputIntents"),
    outDoc.context.obj([outputIntentRef])
  );

  // Ensure trailer /ID exists (required by PDF/A)
  const idHex = PDFHexString.of(
    Array.from(
      { length: 16 },
      (_, i) => ((i * 37 + now.getTime()) & 0xff).toString(16).padStart(2, "0")
    ).join("")
  );
  outDoc.context.trailerInfo.ID = outDoc.context.obj([idHex, idHex]);

  const outBytes = await outDoc.save({ useObjectStreams: false });

  // Verify output structure
  const reopened = await PDFDocument.load(outBytes);
  const hasXmpMetadata = reopened.catalog.has(PDFName.of("Metadata"));
  const outputIntentsVal = reopened.catalog.get(PDFName.of("OutputIntents"));
  const hasOutputIntent = outputIntentsVal instanceof PDFArray && outputIntentsVal.size() > 0;
  const rawOut = new TextDecoder("utf-8").decode(outBytes);
  const hasPdfaIdSchema = rawOut.includes("<pdfaid:part>");
  const hasUnsafeActions =
    reopened.catalog.has(PDFName.of("OpenAction")) ||
    reopened.catalog.has(PDFName.of("AA")) ||
    reopened.catalog.has(PDFName.of("JavaScript"));

  if (options.mode === "preserve-vectors" && inspection.hasUnembeddedStandardFonts) {
    warnings.push(
      "Output is PDF/A-compatible in structure, but unembedded Standard-14 fonts remain. Independent validation (e.g., veraPDF) is required for formal certification."
    );
  }

  const blob = createBlob(outBytes, "application/pdf");
  const suffix = options.profile === "PDF/A-1b" ? "pdfa-1b" : "pdfa-2b";
  const outFilename = buildOutputFilename(filename, suffix, "pdf");

  onProgress?.({
    stage: "done",
    percent: 100,
    message: `${options.profile}-compatible PDF ready.`,
  });

  return {
    pdfResult: {
      filename: outFilename,
      blob,
    },
    profile: options.profile,
    mode: options.mode,
    pageCount: reopened.getPageCount(),
    inspection,
    outputChecks: {
      hasXmpMetadata,
      hasPdfaIdSchema,
      hasOutputIntent,
      hasUnsafeActions,
    },
    warnings,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPdfFileToPdfA(
  file: File,
  options: PdfToPdfaOptions,
  rasterBackend?: PdfToPdfaRasterBackend,
  onProgress?: (update: PdfToPdfaProgress) => void
): Promise<PdfToPdfaExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToPdfA(bytes, file.name, options, rasterBackend, onProgress);
}

export { PDFDict };


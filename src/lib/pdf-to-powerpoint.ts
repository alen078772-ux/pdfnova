import JSZip from "jszip";
import { validateOcrPdfInput } from "@/lib/processors/pdf/ocr-pdf";
import {
  escapeXml,
  groupItemsIntoRows,
  type PdfTextItem,
} from "@/lib/processors/pdf/pdf-to-word";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
  sanitizeBaseName,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export const MAX_PDF_PPTX_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PDF_PPTX_PAGES = 150;
export const MAX_SLIDE_PIXEL_DIM = 2200;

export const PDF_TO_PPTX_DISCLOSURE: readonly string[] = [
  "Each PDF page is rendered locally as a high-resolution PNG slide image to preserve visual layout, fonts, and graphics.",
  "Text and vector elements inside exported slides are rasterized images rather than individually editable PowerPoint text boxes.",
  "Processing runs 100% in your browser; documents never leave your device.",
];

export interface SlideTextElement {
  readonly xPt: number;
  readonly yPt: number;
  readonly wPt: number;
  readonly hPt: number;
  readonly fontSizePt: number;
  readonly text: string;
  readonly bold?: boolean;
}

export interface RenderedPdfSlidePage {
  readonly pageNumber: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly pngBase64DataUrl?: string;
  readonly pngBytes?: Uint8Array;
  readonly textElements?: readonly SlideTextElement[];
}

export interface PdfToPowerPointBackend {
  renderPdfToSlideImages(
    pdfBytes: Uint8Array,
    targetScale: number,
    onPageRendered?: (pageNumber: number, totalPages: number) => void,
    signal?: AbortSignal
  ): Promise<readonly RenderedPdfSlidePage[]>;
}

export type PdfToPowerPointMode = "visual" | "editable-text";

export interface PdfToPowerPointOptions {
  readonly renderScale?: number;
  readonly mode?: PdfToPowerPointMode;
  readonly includeSpeakerNotes?: boolean;
  readonly signal?: AbortSignal;
}

export interface PdfToPowerPointProgress {
  readonly stage: "validating" | "rendering" | "building-pptx" | "done";
  readonly currentPage: number;
  readonly totalPages: number;
  readonly percent: number;
  readonly message: string;
}

export interface PdfToPowerPointExecutionResult {
  readonly pptxResult: ProcessingResult;
  readonly slideCount: number;
  readonly slideWidthIn: number;
  readonly slideHeightIn: number;
  readonly hasMixedDimensions: boolean;
  readonly warnings: readonly string[];
}

/**
 * Compute bounded render scale so high-DPI export never upscales excessively or exhausts canvas memory.
 */
export function computeBoundedRenderScale(
  widthPt: number,
  heightPt: number,
  requestedScale = 2.0
): number {
  const safeRequested = Math.max(1.0, Math.min(2.5, requestedScale));
  const maxDim = Math.max(widthPt, heightPt, 1);
  const maxAllowedScale = MAX_SLIDE_PIXEL_DIM / maxDim;
  return Math.max(0.5, Math.min(safeRequested, maxAllowedScale));
}

/**
 * Extract positioned SlideTextElement boxes from pdfjs-dist text content items.
 */
export function extractSlideTextElements(
  items: readonly PdfTextItem[],
  pageHeightPt: number
): SlideTextElement[] {
  const rows = groupItemsIntoRows(items);
  const elements: SlideTextElement[] = [];

  for (const row of rows) {
    const first = row.items[0];
    const last = row.items[row.items.length - 1];
    if (!first || !last) continue;

    let text = "";
    let prevEnd: number | null = null;
    const spaceGap = Math.max(1.5, row.avgHeight * 0.16);
    for (const item of row.items) {
      const txt = item.text;
      if (!txt) continue;
      if (prevEnd !== null && item.x - prevEnd > spaceGap && !text.endsWith(" ") && !txt.startsWith(" ")) {
        text += " ";
      }
      text += txt;
      prevEnd = item.x + Math.max(item.width, txt.length * row.avgHeight * 0.45);
    }
    const clean = text.replace(/\s+/g, " ").trim().normalize("NFC");
    if (!clean) continue;

    const minX = Math.max(0, first.x);
    const maxX = Math.max(
      minX + 20,
      last.x + Math.max(last.width, last.text.length * row.avgHeight * 0.48)
    );
    const fontSizePt = Math.max(8, Math.min(60, Math.round(row.avgHeight)));
    const topY = Math.max(0, pageHeightPt - row.y - row.avgHeight);
    const bold = row.items.some(
      (it) => it.fontName && /bold|black|heavy|semibold/i.test(it.fontName)
    );

    elements.push({
      xPt: minX,
      yPt: topY,
      wPt: maxX - minX + 8,
      hPt: Math.max(14, row.avgHeight * 1.4),
      fontSizePt,
      text: clean,
      bold,
    });
  }

  return elements;
}
/**
 * Compute proportional contain-fit placement (in inches) for a page inside a slide.
 */
export function computeSlideImageBox(
  pageWidthPt: number,
  pageHeightPt: number,
  slideWidthIn: number,
  slideHeightIn: number
): {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
} {
  const pageAspect = pageWidthPt / Math.max(1, pageHeightPt);
  const slideAspect = slideWidthIn / Math.max(0.1, slideHeightIn);

  if (Math.abs(pageAspect - slideAspect) < 0.005) {
    return { x: 0, y: 0, w: slideWidthIn, h: slideHeightIn };
  }

  if (pageAspect > slideAspect) {
    const w = slideWidthIn;
    const h = w / pageAspect;
    return { x: 0, y: (slideHeightIn - h) / 2, w, h };
  }

  const h = slideHeightIn;
  const w = h * pageAspect;
  return { x: (slideWidthIn - w) / 2, y: 0, w, h };
}

/**
 * Default browser backend using pdfjs-dist and offscreen HTML5 Canvas2D with immediate memory release.
 */
export function createBrowserPdfToPowerPointBackend(): PdfToPowerPointBackend {
  return {
    async renderPdfToSlideImages(
      pdfBytes,
      targetScale,
      onPageRendered,
      signal
    ) {
      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: pdfBytes.slice(),
        useWorkerFetch: false,
      });

      const pdf = await loadingTask.promise;
      const totalPages = pdf.numPages;
      const slides: RenderedPdfSlidePage[] = [];

      try {
        for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
          if (signal?.aborted) {
            throw new ProcessingError("PDF to PowerPoint conversion was cancelled.");
          }
          const page = await pdf.getPage(pageNumber);
          const baseViewport = page.getViewport({ scale: 1 });
          const boundedScale = computeBoundedRenderScale(
            baseViewport.width,
            baseViewport.height,
            targetScale
          );
          const viewport = page.getViewport({ scale: boundedScale });

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            page.cleanup();
            throw new ProcessingError(
              `Failed to allocate 2D canvas for page ${pageNumber}.`
            );
          }

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          try {
            const textContent = await page.getTextContent();
            const pdfTextItems: PdfTextItem[] = [];
            for (const rawItem of textContent.items) {
              if ("str" in rawItem && typeof rawItem.str === "string") {
                const transform = rawItem.transform ?? [1, 0, 0, 1, 0, 0];
                pdfTextItems.push({
                  text: rawItem.str,
                  x: Number(transform[4] ?? 0),
                  y: Number(transform[5] ?? 0),
                  width: Number(rawItem.width ?? 0),
                  height: Math.max(
                    Number(rawItem.height ?? 0),
                    Math.abs(Number(transform[3] ?? 11))
                  ),
                  fontName:
                    "fontName" in rawItem ? String(rawItem.fontName) : undefined,
                });
              }
            }
            const textElements = extractSlideTextElements(
              pdfTextItems,
              baseViewport.height
            );

            await page.render({
              canvasContext: ctx,
              canvas,
              viewport,
            }).promise;
            const pngBlob = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, "image/png")
            );
            if (pngBlob) {
              const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
              slides.push({
                pageNumber,
                widthPt: baseViewport.width,
                heightPt: baseViewport.height,
                pngBytes,
                textElements,
              });
            } else {
              const pngBase64DataUrl = canvas.toDataURL("image/png");
              slides.push({
                pageNumber,
                widthPt: baseViewport.width,
                heightPt: baseViewport.height,
                pngBase64DataUrl,
                textElements,
              });
            }
          } finally {
            canvas.width = 0;
            canvas.height = 0;
            page.cleanup();
          }

          onPageRendered?.(pageNumber, totalPages);
        }
      } finally {
        await loadingTask.destroy();
      }

      return slides;
    },
  };
}

/**
 * Convert PDF bytes into an editable-ready PPTX slide deck entirely in browser memory.
 */
export async function convertPdfBytesToPowerPoint(
  pdfBytes: Uint8Array,
  filename: string,
  options: PdfToPowerPointOptions = {},
  backend: PdfToPowerPointBackend = createBrowserPdfToPowerPointBackend(),
  onProgress?: (update: PdfToPowerPointProgress) => void
): Promise<PdfToPowerPointExecutionResult> {
  if (options.signal?.aborted) {
    throw new ProcessingError("PDF to PowerPoint conversion was cancelled.");
  }
  if (pdfBytes.byteLength > MAX_PDF_PPTX_BYTES) {
    throw new ProcessingError(
      `"${filename}" exceeds the 50 MB maximum PDF file size.`
    );
  }

  onProgress?.({
    stage: "validating",
    currentPage: 0,
    totalPages: 0,
    percent: 5,
    message: "Validating PDF structure...",
  });

  const pdfDoc = await validateOcrPdfInput(pdfBytes, filename);
  const totalPages = pdfDoc.getPageCount();
  if (totalPages === 0) {
    throw new ProcessingError(`"${filename}" contains 0 pages.`);
  }
  if (totalPages > MAX_PDF_PPTX_PAGES) {
    throw new ProcessingError(
      `"${filename}" has ${totalPages} pages, exceeding the ${MAX_PDF_PPTX_PAGES}-page safety limit.`
    );
  }

  onProgress?.({
    stage: "rendering",
    currentPage: 0,
    totalPages,
    percent: 15,
    message: `Rendering ${totalPages} PDF page(s) locally...`,
  });

  const renderedSlides = await backend.renderPdfToSlideImages(
    pdfBytes,
    options.renderScale ?? 2.0,
    (pageNum, total) => {
      onProgress?.({
        stage: "rendering",
        currentPage: pageNum,
        totalPages: total,
        percent: 15 + Math.round((pageNum / total) * 60),
        message: `Rendered page ${pageNum} of ${total}...`,
      });
    },
    options.signal
  );

  if (renderedSlides.length === 0) {
    throw new ProcessingError("No slides were generated from the PDF.");
  }

  onProgress?.({
    stage: "building-pptx",
    currentPage: renderedSlides.length,
    totalPages: renderedSlides.length,
    percent: 82,
    message: "Building PowerPoint (.pptx) presentation...",
  });

  const first = renderedSlides[0];
  const slideWidthIn = Math.max(1, Number((first.widthPt / 72).toFixed(3)));
  const slideHeightIn = Math.max(1, Number((first.heightPt / 72).toFixed(3)));

  const hasMixedDimensions = renderedSlides.some(
    (s) =>
      Math.abs(s.widthPt - first.widthPt) > 2 ||
      Math.abs(s.heightPt - first.heightPt) > 2
  );

  const warnings: string[] = [];
  if (hasMixedDimensions) {
    warnings.push(
      "This PDF contains mixed page dimensions. Slides were sized to page 1 and other pages were proportionally centered without distortion."
    );
  }

  const emuPerInch = 914400;

  const decodePngDataUrl = (dataUrl: string, pageNum: number): Uint8Array => {
    const prefix = "data:image/png;base64,";
    if (!dataUrl.startsWith(prefix)) {
      throw new ProcessingError(
        `Rendered slide ${pageNum} is not a valid PNG data URL.`
      );
    }
    const b64 = dataUrl.slice(prefix.length);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  };

  const resolveSlidePngBytes = (slideData: RenderedPdfSlidePage): Uint8Array => {
    const out = slideData.pngBytes
      ? slideData.pngBytes
      : slideData.pngBase64DataUrl
        ? decodePngDataUrl(slideData.pngBase64DataUrl, slideData.pageNumber)
        : null;
    if (!out) {
      throw new ProcessingError(
        `Rendered slide ${slideData.pageNumber} is missing PNG image data.`
      );
    }
    if (
      out.length < 8 ||
      out[0] !== 0x89 ||
      out[1] !== 0x50 ||
      out[2] !== 0x4e ||
      out[3] !== 0x47
    ) {
      throw new ProcessingError(
        `Rendered slide ${slideData.pageNumber} does not contain a valid PNG signature.`
      );
    }
    return out;
  };

  const zip = new JSZip();
  const safeTitle = escapeXml(sanitizeBaseName(filename));
  const slideCx = Math.round(slideWidthIn * emuPerInch);
  const slideCy = Math.round(slideHeightIn * emuPerInch);

  const emuPerPt = 12700;
  const includeNotes = options.includeSpeakerNotes !== false;
  const editableTextMode = options.mode === "editable-text";

  const slideOverrides = renderedSlides
    .map((s, idx) => {
      const slideOverride = `<Override PartName="/ppt/slides/slide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`;
      const hasNotes =
        includeNotes && s.textElements && s.textElements.length > 0;
      const notesOverride = hasNotes
        ? `<Override PartName="/ppt/notesSlides/notesSlide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
        : "";
      return slideOverride + notesOverride;
    })
    .join("");

  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${slideOverrides}</Types>`
  );

  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`
  );

  zip.file(
    "docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${safeTitle}</dc:title><dc:creator>KagojKit</dc:creator></cp:coreProperties>`
  );

  zip.file(
    "docProps/app.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>KagojKit Browser Engine</Application><Slides>${renderedSlides.length}</Slides></Properties>`
  );

  const presRels = renderedSlides
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${idx + 1}.xml"/>`
    )
    .join("");
  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${presRels}</Relationships>`
  );

  const sldIdLst = renderedSlides
    .map((_, idx) => `<p:sldId id="${256 + idx}" r:id="rId${idx + 2}"/>`)
    .join("");
  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${sldIdLst}</p:sldIdLst><p:sldSz cx="${slideCx}" cy="${slideCy}" type="custom"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`
  );

  zip.file(
    "ppt/theme/theme1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="KagojKit"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
  );

  zip.file(
    "ppt/slideMasters/_rels/slideMaster1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`
  );
  zip.file(
    "ppt/slideMasters/slideMaster1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`
  );

  zip.file(
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`
  );
  zip.file(
    "ppt/slideLayouts/slideLayout1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>`
  );

  for (let idx = 0; idx < renderedSlides.length; idx += 1) {
    const slideData = renderedSlides[idx];
    const slideNum = idx + 1;
    const pngBytes = resolveSlidePngBytes(slideData);
    const box = computeSlideImageBox(
      slideData.widthPt,
      slideData.heightPt,
      slideWidthIn,
      slideHeightIn
    );
    if (!(box.w > 0 && box.h > 0)) {
      throw new ProcessingError(
        `Invalid slide image dimensions for page ${slideData.pageNumber}.`
      );
    }

    const xEmu = Math.round(box.x * emuPerInch);
    const yEmu = Math.round(box.y * emuPerInch);
    const wEmu = Math.round(box.w * emuPerInch);
    const hEmu = Math.round(box.h * emuPerInch);

    const useEditableText =
      editableTextMode &&
      slideData.textElements &&
      slideData.textElements.length > 0;

    let shapesXml = "";
    if (useEditableText && slideData.textElements) {
      const scaleX = box.w / Math.max(1 / 72, slideData.widthPt / 72);
      const scaleY = box.h / Math.max(1 / 72, slideData.heightPt / 72);
      const xOffsetPt = box.x * 72;
      const yOffsetPt = box.y * 72;

      shapesXml = slideData.textElements
        .map((el, tIdx) => {
          const tx = Math.round((xOffsetPt + el.xPt * scaleX) * emuPerPt);
          const ty = Math.round((yOffsetPt + el.yPt * scaleY) * emuPerPt);
          const tw = Math.max(emuPerPt * 12, Math.round(el.wPt * scaleX * emuPerPt));
          const th = Math.max(emuPerPt * 12, Math.round(el.hPt * scaleY * emuPerPt));
          const szVal = Math.max(800, Math.min(6000, Math.round(el.fontSizePt * 100)));
          const boldAttr = el.bold ? ' b="1"' : "";
          return `<p:sp><p:nvSpPr><p:cNvPr id="${tIdx + 2}" name="TextBox ${tIdx + 1}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${tx}" y="${ty}"/><a:ext cx="${tw}" cy="${th}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="${szVal}"${boldAttr}><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>${escapeXml(el.text)}</a:t></a:r></a:p></p:txBody></p:sp>`;
        })
        .join("");
    }

    const hasNotes =
      includeNotes &&
      slideData.textElements &&
      slideData.textElements.length > 0;

    // PNGs are already zlib-compressed; STORE avoids wasted re-deflate CPU on large decks
    if (!useEditableText) {
      zip.file(`ppt/media/image${slideNum}.png`, pngBytes, {
        compression: "STORE",
      });
    }

    const picRel = useEditableText
      ? ""
      : `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${slideNum}.png"/>`;
    const notesRel = hasNotes
      ? `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${slideNum}.xml"/>`
      : "";

    zip.file(
      `ppt/slides/_rels/slide${slideNum}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${picRel}${notesRel}</Relationships>`
    );

    const picXml = useEditableText
      ? ""
      : `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Slide ${slideNum}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

    zip.file(
      `ppt/slides/slide${slideNum}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${picXml}${shapesXml}</p:spTree></p:cSld></p:sld>`
    );

    if (hasNotes && slideData.textElements) {
      const notesParagraphs = slideData.textElements
        .map(
          (el) =>
            `<a:p><a:r><a:t>${escapeXml(el.text)}</a:t></a:r></a:p>`
        )
        .join("");
      zip.file(
        `ppt/notesSlides/_rels/notesSlide${slideNum}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${slideNum}.xml"/></Relationships>`
      );
      zip.file(
        `ppt/notesSlides/notesSlide${slideNum}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${notesParagraphs}</p:txBody></p:sp></p:spTree></p:cSld></p:notes>`
      );
    }
  }

  const pptxBytes = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
  });

  const blob = createBlob(pptxBytes, PPTX_MIME_TYPE);
  const outFilename = buildOutputFilename(filename, "slides", "pptx");

  onProgress?.({
    stage: "done",
    currentPage: renderedSlides.length,
    totalPages: renderedSlides.length,
    percent: 100,
    message: "PowerPoint (.pptx) presentation ready.",
  });

  return {
    pptxResult: {
      filename: outFilename,
      blob,
    },
    slideCount: renderedSlides.length,
    slideWidthIn,
    slideHeightIn,
    hasMixedDimensions,
    warnings,
  };
}

/**
 * Convenience wrapper accepting a browser File object.
 */
export async function convertPdfFileToPowerPoint(
  file: File,
  options?: PdfToPowerPointOptions,
  backend?: PdfToPowerPointBackend,
  onProgress?: (update: PdfToPowerPointProgress) => void
): Promise<PdfToPowerPointExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return convertPdfBytesToPowerPoint(
    bytes,
    file.name,
    options,
    backend,
    onProgress
  );
}


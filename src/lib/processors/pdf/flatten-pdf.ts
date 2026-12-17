import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export interface FlattenPdfOptions {
  readonly flattenFormFields: boolean;
  readonly flattenAnnotations: boolean;
  readonly preserveLinks: boolean;
}

export const DEFAULT_FLATTEN_OPTIONS: FlattenPdfOptions = {
  flattenFormFields: true,
  flattenAnnotations: true,
  preserveLinks: true,
};

export interface FlattenPdfInspection {
  readonly filename: string;
  readonly pageCount: number;
  readonly formFieldCount: number;
  readonly annotationCount: number;
  readonly linkAnnotationCount: number;
  readonly nonWidgetAnnotationCount: number;
}

export interface FlattenPdfSummary {
  readonly formFieldsFlattened: number;
  readonly annotationsFlattened: number;
  readonly linksPreserved: number;
  readonly appearancesEmbedded: number;
  readonly verifiedPageCount: number;
  readonly verifiedHasFormFields: boolean;
  readonly verifiedRemainingAnnotations: number;
  readonly verifiedPdfSignature: boolean;
  readonly warnings: readonly string[];
}

export interface FlattenPdfExecutionResult {
  readonly result: ProcessingResult;
  readonly summary: FlattenPdfSummary;
}

function getAnnotationSubtype(annotDict: PDFDict): string {
  const subtype = annotDict.lookupMaybe(PDFName.of("Subtype"), PDFName);
  return subtype ? subtype.asString() : "";
}

function countDocumentAnnotations(doc: PDFDocument): {
  total: number;
  links: number;
  nonWidget: number;
} {
  let total = 0;
  let links = 0;
  let nonWidget = 0;

  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    if (!annots) continue;

    for (let i = 0; i < annots.size(); i += 1) {
      const entry = annots.lookupMaybe(i, PDFDict);
      if (!entry) continue;
      total += 1;
      const subtype = getAnnotationSubtype(entry);
      if (subtype === "/Link") {
        links += 1;
      }
      if (subtype !== "/Widget") {
        nonWidget += 1;
      }
    }
  }

  return { total, links, nonWidget };
}

function tryEmbedAnnotationAppearance(
  doc: PDFDocument,
  page: ReturnType<PDFDocument["getPages"]>[number],
  annotDict: PDFDict,
  xObjectCounter: number
): boolean {
  try {
    const apDict = annotDict.lookupMaybe(PDFName.of("AP"), PDFDict);
    if (!apDict) return false;

    const normalAp = apDict.lookup(PDFName.of("N"));
    if (!(normalAp instanceof PDFStream)) return false;

    const rectArr = annotDict.lookupMaybe(PDFName.of("Rect"), PDFArray);
    if (!rectArr || rectArr.size() < 4) return false;

    const nums: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const val = rectArr.lookupMaybe(i, PDFNumber);
      if (!val) return false;
      nums.push(val.asNumber());
    }

    const x1 = Math.min(nums[0], nums[2]);
    const y1 = Math.min(nums[1], nums[3]);
    const x2 = Math.max(nums[0], nums[2]);
    const y2 = Math.max(nums[1], nums[3]);
    const rectW = x2 - x1;
    const rectH = y2 - y1;
    if (rectW <= 0 || rectH <= 0) return false;

    const bboxArr = normalAp.dict.lookupMaybe(PDFName.of("BBox"), PDFArray);
    let bboxX = 0;
    let bboxY = 0;
    let bboxW = rectW;
    let bboxH = rectH;

    if (bboxArr && bboxArr.size() >= 4) {
      const b0 = bboxArr.lookupMaybe(0, PDFNumber)?.asNumber() ?? 0;
      const b1 = bboxArr.lookupMaybe(1, PDFNumber)?.asNumber() ?? 0;
      const b2 = bboxArr.lookupMaybe(2, PDFNumber)?.asNumber() ?? rectW;
      const b3 = bboxArr.lookupMaybe(3, PDFNumber)?.asNumber() ?? rectH;
      const w = Math.abs(b2 - b0);
      const h = Math.abs(b3 - b1);
      if (w > 0 && h > 0) {
        bboxX = Math.min(b0, b2);
        bboxY = Math.min(b1, b3);
        bboxW = w;
        bboxH = h;
      }
    }

    const scaleX = rectW / bboxW;
    const scaleY = rectH / bboxH;
    const tx = x1 - bboxX * scaleX;
    const ty = y1 - bboxY * scaleY;

    const xObjectRef = doc.context.register(normalAp);
    const resourceName = `FlatAnnot${xObjectCounter}`;
    page.node.setXObject(PDFName.of(resourceName), xObjectRef);

    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(scaleX, 0, 0, scaleY, tx, ty),
      drawObject(resourceName),
      popGraphicsState()
    );

    return true;
  } catch {
    return false;
  }
}

/**
 * Inspect a PDF byte array for AcroForm fields and page annotations before flattening.
 */
export async function inspectPdfForFlattenBytes(
  bytes: Uint8Array,
  filename: string
): Promise<FlattenPdfInspection> {
  if (!bytes || bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty.`);
  }

  const doc = await loadPdfDocument(bytes, filename);
  const acroFormDict = doc.catalog.lookupMaybe(
    PDFName.of("AcroForm"),
    PDFDict
  );
  const formFieldCount = acroFormDict ? doc.getForm().getFields().length : 0;
  const annotStats = countDocumentAnnotations(doc);

  return {
    filename,
    pageCount: doc.getPageCount(),
    formFieldCount,
    annotationCount: annotStats.total,
    linkAnnotationCount: annotStats.links,
    nonWidgetAnnotationCount: annotStats.nonWidget,
  };
}

/**
 * Inspect an uploaded PDF File for flattening.
 */
export async function inspectPdfForFlattenFile(
  file: File
): Promise<FlattenPdfInspection> {
  const bytes = await readFileAsBytes(file);
  return inspectPdfForFlattenBytes(bytes, file.name);
}

/**
 * Permanently flatten AcroForm fields and/or annotations into static PDF page content
 * and verify the integrity of the resulting PDF.
 */
export async function flattenPdfBytes(
  bytes: Uint8Array,
  filename: string,
  options: Partial<FlattenPdfOptions> = {}
): Promise<FlattenPdfExecutionResult> {
  if (!bytes || bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty.`);
  }

  const resolved: FlattenPdfOptions = {
    ...DEFAULT_FLATTEN_OPTIONS,
    ...options,
  };

  if (!resolved.flattenFormFields && !resolved.flattenAnnotations) {
    throw new ProcessingError(
      "Enable at least one option: flatten form fields or flatten annotations."
    );
  }

  const doc = await loadPdfDocument(bytes, filename);
  const originalPageCount = doc.getPageCount();
  const warnings: string[] = [];

  const acroFormDict = doc.catalog.lookupMaybe(
    PDFName.of("AcroForm"),
    PDFDict
  );
  let formFieldsFlattened = 0;

  if (resolved.flattenFormFields && acroFormDict) {
    const form = doc.getForm();
    const fields = form.getFields();
    formFieldsFlattened = fields.length;
    if (formFieldsFlattened > 0) {
      try {
        form.updateFieldAppearances();
      } catch {
        warnings.push(
          "Some form field appearances could not be regenerated before flattening."
        );
      }
      form.flatten();
    }
  }

  let annotationsFlattened = 0;
  let linksPreserved = 0;
  let appearancesEmbedded = 0;
  let xObjectCounter = 0;

  if (resolved.flattenAnnotations) {
    for (const page of doc.getPages()) {
      const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
      if (!annots || annots.size() === 0) continue;

      const keptRefs: PDFRef[] = [];

      for (let i = 0; i < annots.size(); i += 1) {
        const rawItem = annots.get(i);
        const annotDict = annots.lookupMaybe(i, PDFDict);

        if (!annotDict) {
          annotationsFlattened += 1;
          continue;
        }

        const subtype = getAnnotationSubtype(annotDict);
        if (subtype === "/Link" && resolved.preserveLinks) {
          if (rawItem instanceof PDFRef) {
            keptRefs.push(rawItem);
          } else {
            keptRefs.push(doc.context.register(annotDict));
          }
          linksPreserved += 1;
          continue;
        }

        if (subtype !== "/Widget") {
          xObjectCounter += 1;
          if (tryEmbedAnnotationAppearance(doc, page, annotDict, xObjectCounter)) {
            appearancesEmbedded += 1;
          }
        }
        annotationsFlattened += 1;
      }

      if (keptRefs.length === 0) {
        page.node.delete(PDFName.of("Annots"));
      } else {
        const nextArray = doc.context.obj(keptRefs);
        page.node.set(PDFName.of("Annots"), nextArray);
      }
    }
  }

  const outBytes = await doc.save();
  if (outBytes.byteLength === 0) {
    throw new ProcessingError("Generated flattened PDF output was empty.");
  }

  // Verify resulting PDF integrity by reloading and inspecting structure.
  const headerText = new TextDecoder("latin1").decode(outBytes.subarray(0, 16));
  const verifiedPdfSignature = headerText.startsWith("%PDF-");
  if (!verifiedPdfSignature) {
    throw new ProcessingError("Flattened PDF failed header signature check.");
  }

  let verifiedDoc: PDFDocument;
  try {
    verifiedDoc = await PDFDocument.load(outBytes);
  } catch {
    throw new ProcessingError(
      "Flattened PDF failed structural integrity verification."
    );
  }

  const verifiedPageCount = verifiedDoc.getPageCount();
  if (verifiedPageCount !== originalPageCount) {
    throw new ProcessingError(
      `Flattened PDF page count mismatch (expected ${originalPageCount}, got ${verifiedPageCount}).`
    );
  }

  const verifiedAcroForm = verifiedDoc.catalog.lookupMaybe(
    PDFName.of("AcroForm"),
    PDFDict
  );
  const verifiedHasFormFields = verifiedAcroForm
    ? verifiedDoc.getForm().getFields().length > 0
    : false;
  const verifiedRemainingAnnotations = countDocumentAnnotations(verifiedDoc).total;

  return {
    result: {
      blob: createBlob(outBytes, "application/pdf"),
      filename: buildOutputFilename(filename, "flattened", "pdf"),
    },
    summary: {
      formFieldsFlattened,
      annotationsFlattened,
      linksPreserved,
      appearancesEmbedded,
      verifiedPageCount,
      verifiedHasFormFields,
      verifiedRemainingAnnotations,
      verifiedPdfSignature,
      warnings,
    },
  };
}

/**
 * Flatten an uploaded PDF File.
 */
export async function flattenPdfFile(
  file: File,
  options: Partial<FlattenPdfOptions> = {}
): Promise<FlattenPdfExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return flattenPdfBytes(bytes, file.name, options);
}


import {
  PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
} from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  createBlob,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

async function loadPdfForMetadata(
  bytes: Uint8Array,
  filename: string
): Promise<PDFDocument> {
  if (bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!header.includes("%PDF-")) {
    throw new ProcessingError(
      `"${filename}" does not appear to be a valid PDF document.`
    );
  }
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("encrypt")) {
      throw new ProcessingError(
        `"${filename}" is password-protected or encrypted and cannot be opened here.`
      );
    }
    throw new ProcessingError(
      `"${filename}" could not be parsed as a valid PDF document.`
    );
  }
}

function safeReadString(getter: () => string | undefined): string {
  try {
    return (getter() ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  } catch {
    return "";
  }
}

function safeReadDate(getter: () => Date | undefined): string {
  try {
    return formatMetadataDate(getter());
  } catch {
    return "";
  }
}

function sanitizeMetadataText(value: string): string {
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "").trim();
}

export interface PdfMetadataFields {
  readonly title: string;
  readonly author: string;
  readonly subject: string;
  readonly keywords: string;
  readonly creator: string;
  readonly producer: string;
  readonly creationDate: string;
  readonly modificationDate: string;
  readonly language: string;
}

export interface InspectedPdfMetadata {
  readonly filename: string;
  readonly pageCount: number;
  readonly metadata: PdfMetadataFields;
}

export interface InspectedPdfPageSummary {
  readonly pageNumber: number;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly rotation: number;
  readonly annotationCount: number;
}

export interface PdfDocumentInspectionReport {
  readonly filename: string;
  readonly fileSizeBytes: number;
  readonly pageCount: number;
  readonly isEncrypted: boolean;
  readonly hasAcroForm: boolean;
  readonly formFieldCount: number;
  readonly totalAnnotationCount: number;
  readonly hasRotatedPages: boolean;
  readonly hasMixedDimensions: boolean;
  readonly metadata: PdfMetadataFields;
  readonly pages: readonly InspectedPdfPageSummary[];
  readonly warnings: readonly string[];
}

export const EMPTY_PDF_METADATA: PdfMetadataFields = {
  title: "",
  author: "",
  subject: "",
  keywords: "",
  creator: "",
  producer: "",
  creationDate: "",
  modificationDate: "",
  language: "",
};

/**
 * Format a Date object deterministically for datetime-local inputs (UTC YYYY-MM-DDTHH:mm).
 */
export function formatMetadataDate(date: Date | undefined): string {
  if (!date || Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toISOString().slice(0, 16);
}

/**
 * Parse a user-entered date string into a Date, or return null when empty.
 */
export function parseMetadataDate(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00.000Z`
    : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new ProcessingError(`Invalid metadata date: "${value}".`);
  }
  return parsed;
}

/**
 * Parse comma-separated keywords into a clean array.
 */
export function parseKeywordsList(keywords: string): string[] {
  return keywords
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Validate and canonicalize an optional BCP-47 language tag (e.g. "en-US", "bn-IN", "zh-Hans").
 * Returns null for empty input; throws ProcessingError for malformed tags.
 */
export function normalizeBcp47LanguageTag(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (/\s/.test(trimmed) || trimmed.includes("_") || trimmed.includes("--")) {
    throw new ProcessingError(
      `Invalid BCP-47 language tag "${trimmed}". Use a valid tag like "en", "en-US", "bn-IN", or "zh-Hans".`
    );
  }

  const subtags = trimmed.split("-");
  if (subtags.some((part) => part.length === 0 || !/^[a-zA-Z0-9]{1,8}$/.test(part))) {
    throw new ProcessingError(
      `Invalid BCP-47 language tag "${trimmed}". Subtags must be non-empty alphanumeric segments.`
    );
  }

  if (!/^[a-zA-Z]{2,3}$/.test(subtags[0])) {
    throw new ProcessingError(
      `Invalid BCP-47 language tag "${trimmed}". Primary language subtag must be a 2- or 3-letter ISO code (e.g. "en", "bn", "hi").`
    );
  }

  try {
    const [canonical] = Intl.getCanonicalLocales(trimmed);
    if (!canonical) {
      throw new ProcessingError(`Invalid BCP-47 language tag "${trimmed}".`);
    }
    return canonical;
  } catch (error) {
    if (error instanceof ProcessingError) {
      throw error;
    }
    throw new ProcessingError(
      `Invalid BCP-47 language tag "${trimmed}". Use a valid tag like "en", "en-US", "bn-IN", or "zh-Hans".`
    );
  }
}

function getInfoDict(doc: PDFDocument): { delete: (key: PDFName) => void } {
  return (
    doc as unknown as {
      getInfoDict: () => { delete: (key: PDFName) => void };
    }
  ).getInfoDict();
}

function readCatalogLanguage(doc: PDFDocument): string {
  const raw = doc.catalog.get(PDFName.of("Lang"));
  if (raw instanceof PDFString || raw instanceof PDFHexString) {
    return raw.decodeText();
  }
  return "";
}

/**
 * Extract existing PDF metadata and page count from raw bytes.
 */
export async function inspectPdfMetadataBytes(
  bytes: Uint8Array,
  filename: string
): Promise<InspectedPdfMetadata> {
  const doc = await loadPdfForMetadata(bytes, filename);
  const pageCount = doc.getPageCount();
  if (pageCount === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  return {
    filename,
    pageCount,
    metadata: {
      title: safeReadString(() => doc.getTitle()),
      author: safeReadString(() => doc.getAuthor()),
      subject: safeReadString(() => doc.getSubject()),
      keywords: safeReadString(() => doc.getKeywords()),
      creator: safeReadString(() => doc.getCreator()),
      producer: safeReadString(() => doc.getProducer()),
      creationDate: safeReadDate(() => doc.getCreationDate()),
      modificationDate: safeReadDate(() => doc.getModificationDate()),
      language: readCatalogLanguage(doc),
    },
  };
}

/**
 * Perform a non-destructive client-side inspection of PDF structure, page dimensions,
 * rotation, encryption state, AcroForm fields, annotations, and metadata.
 */
export async function inspectPdfDocumentBytes(
  bytes: Uint8Array,
  filename: string
): Promise<PdfDocumentInspectionReport> {
  if (bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty (0 bytes).`);
  }
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!header.includes("%PDF-")) {
    throw new ProcessingError(
      `"${filename}" does not appear to be a valid PDF document.`
    );
  }

  const warnings: string[] = [];
  let isEncrypted = false;
  let doc: PDFDocument;

  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.toLowerCase().includes("encrypt")) {
      throw new ProcessingError(
        `"${filename}" could not be parsed as a valid PDF document.`
      );
    }
    isEncrypted = true;
    warnings.push(
      "Document is encrypted/password-protected; structural inspection is limited."
    );
    try {
      doc = await PDFDocument.load(bytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
    } catch {
      return {
        filename,
        fileSizeBytes: bytes.byteLength,
        pageCount: 0,
        isEncrypted: true,
        hasAcroForm: false,
        formFieldCount: 0,
        totalAnnotationCount: 0,
        hasRotatedPages: false,
        hasMixedDimensions: false,
        metadata: EMPTY_PDF_METADATA,
        pages: [],
        warnings,
      };
    }
  }

  const pageCount = doc.getPageCount();
  const pages: InspectedPdfPageSummary[] = [];
  let totalAnnotationCount = 0;

  for (let i = 0; i < pageCount; i += 1) {
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    const annotationCount = annots ? annots.size() : 0;
    totalAnnotationCount += annotationCount;
    pages.push({
      pageNumber: i + 1,
      widthPt: Number(width.toFixed(2)),
      heightPt: Number(height.toFixed(2)),
      rotation,
      annotationCount,
    });
  }

  const hasRotatedPages = pages.some((p) => p.rotation !== 0);
  const hasMixedDimensions =
    pages.length > 1 &&
    pages.some(
      (p) =>
        Math.abs(p.widthPt - pages[0].widthPt) > 1 ||
        Math.abs(p.heightPt - pages[0].heightPt) > 1
    );

  let hasAcroForm = false;
  let formFieldCount = 0;
  try {
    hasAcroForm = doc.catalog.has(PDFName.of("AcroForm"));
    if (hasAcroForm && !isEncrypted) {
      formFieldCount = doc.getForm().getFields().length;
    }
  } catch {
    warnings.push("AcroForm dictionary is present but could not be enumerated.");
  }

  return {
    filename,
    fileSizeBytes: bytes.byteLength,
    pageCount,
    isEncrypted,
    hasAcroForm,
    formFieldCount,
    totalAnnotationCount,
    hasRotatedPages,
    hasMixedDimensions,
    metadata: {
      title: safeReadString(() => doc.getTitle()),
      author: safeReadString(() => doc.getAuthor()),
      subject: safeReadString(() => doc.getSubject()),
      keywords: safeReadString(() => doc.getKeywords()),
      creator: safeReadString(() => doc.getCreator()),
      producer: safeReadString(() => doc.getProducer()),
      creationDate: safeReadDate(() => doc.getCreationDate()),
      modificationDate: safeReadDate(() => doc.getModificationDate()),
      language: readCatalogLanguage(doc),
    },
    pages,
    warnings,
  };
}

/**
 * Inspect a browser File locally without modifying the source PDF.
 */
export async function inspectPdfDocumentFile(
  file: File
): Promise<PdfDocumentInspectionReport> {
  const bytes = await readFileAsBytes(file);
  return inspectPdfDocumentBytes(bytes, file.name);
}

/**
 * Extract existing PDF metadata from a browser File.
 */
export async function inspectPdfMetadataFile(
  file: File
): Promise<InspectedPdfMetadata> {
  const bytes = await readFileAsBytes(file);
  return inspectPdfMetadataBytes(bytes, file.name);
}

/**
 * Update only the specified PDF metadata fields while preserving page content,
 * dimensions, rotation, and untouched metadata fields.
 */
export async function updatePdfMetadataBytes(
  bytes: Uint8Array,
  filename: string,
  updates: Partial<PdfMetadataFields> & { readonly clearXmpMetadata?: boolean }
): Promise<ProcessingResult> {
  const doc = await loadPdfForMetadata(bytes, filename);
  if (doc.getPageCount() === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const infoDict = getInfoDict(doc);

  if (updates.title !== undefined) {
    const val = sanitizeMetadataText(updates.title);
    if (val) doc.setTitle(val, { showInWindowTitleBar: true });
    else infoDict.delete(PDFName.of("Title"));
  }

  if (updates.author !== undefined) {
    const val = sanitizeMetadataText(updates.author);
    if (val) doc.setAuthor(val);
    else infoDict.delete(PDFName.of("Author"));
  }

  if (updates.subject !== undefined) {
    const val = sanitizeMetadataText(updates.subject);
    if (val) doc.setSubject(val);
    else infoDict.delete(PDFName.of("Subject"));
  }

  if (updates.keywords !== undefined) {
    const list = parseKeywordsList(sanitizeMetadataText(updates.keywords));
    if (list.length > 0) doc.setKeywords(list);
    else infoDict.delete(PDFName.of("Keywords"));
  }

  if (updates.creator !== undefined) {
    const val = sanitizeMetadataText(updates.creator);
    if (val) doc.setCreator(val);
    else infoDict.delete(PDFName.of("Creator"));
  }

  if (updates.producer !== undefined) {
    const val = sanitizeMetadataText(updates.producer);
    if (val) doc.setProducer(val);
    else infoDict.delete(PDFName.of("Producer"));
  }

  if (updates.creationDate !== undefined) {
    const dt = parseMetadataDate(updates.creationDate);
    if (dt) doc.setCreationDate(dt);
    else infoDict.delete(PDFName.of("CreationDate"));
  }

  if (updates.modificationDate !== undefined) {
    const dt = parseMetadataDate(updates.modificationDate);
    if (dt) doc.setModificationDate(dt);
    else infoDict.delete(PDFName.of("ModDate"));
  }

  if (updates.language !== undefined) {
    const canonicalLang = normalizeBcp47LanguageTag(updates.language);
    if (canonicalLang) {
      doc.catalog.set(PDFName.of("Lang"), PDFHexString.fromText(canonicalLang));
    } else {
      doc.catalog.delete(PDFName.of("Lang"));
    }
  }

  const isClearingAllBasicInfo =
    updates.title === "" &&
    updates.author === "" &&
    updates.subject === "" &&
    updates.keywords === "";

  if (updates.clearXmpMetadata || isClearingAllBasicInfo) {
    doc.catalog.delete(PDFName.of("Metadata"));
  }

  const outBytes = await doc.save();
  if (outBytes.byteLength === 0) {
    throw new ProcessingError("Generated PDF output was empty.");
  }

  return {
    blob: createBlob(outBytes, "application/pdf"),
    filename: buildOutputFilename(filename, "metadata", "pdf"),
  };
}

/**
 * Update PDF metadata for a browser File.
 */
export async function updatePdfMetadataFile(
  file: File,
  updates: Partial<PdfMetadataFields> & { readonly clearXmpMetadata?: boolean }
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return updatePdfMetadataBytes(bytes, file.name, updates);
}

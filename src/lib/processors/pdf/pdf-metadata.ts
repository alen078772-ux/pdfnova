import {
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
      title: doc.getTitle() ?? "",
      author: doc.getAuthor() ?? "",
      subject: doc.getSubject() ?? "",
      keywords: doc.getKeywords() ?? "",
      creator: doc.getCreator() ?? "",
      producer: doc.getProducer() ?? "",
      creationDate: formatMetadataDate(doc.getCreationDate()),
      modificationDate: formatMetadataDate(doc.getModificationDate()),
      language: readCatalogLanguage(doc),
    },
  };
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
  updates: Partial<PdfMetadataFields>
): Promise<ProcessingResult> {
  const doc = await loadPdfForMetadata(bytes, filename);
  if (doc.getPageCount() === 0) {
    throw new ProcessingError("This PDF contains no pages.");
  }

  const infoDict = getInfoDict(doc);

  if (updates.title !== undefined) {
    const val = updates.title.trim();
    if (val) doc.setTitle(val, { showInWindowTitleBar: true });
    else infoDict.delete(PDFName.of("Title"));
  }

  if (updates.author !== undefined) {
    const val = updates.author.trim();
    if (val) doc.setAuthor(val);
    else infoDict.delete(PDFName.of("Author"));
  }

  if (updates.subject !== undefined) {
    const val = updates.subject.trim();
    if (val) doc.setSubject(val);
    else infoDict.delete(PDFName.of("Subject"));
  }

  if (updates.keywords !== undefined) {
    const list = parseKeywordsList(updates.keywords);
    if (list.length > 0) doc.setKeywords(list);
    else infoDict.delete(PDFName.of("Keywords"));
  }

  if (updates.creator !== undefined) {
    const val = updates.creator.trim();
    if (val) doc.setCreator(val);
    else infoDict.delete(PDFName.of("Creator"));
  }

  if (updates.producer !== undefined) {
    const val = updates.producer.trim();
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
  updates: Partial<PdfMetadataFields>
): Promise<ProcessingResult> {
  const bytes = await readFileAsBytes(file);
  return updatePdfMetadataBytes(bytes, file.name, updates);
}

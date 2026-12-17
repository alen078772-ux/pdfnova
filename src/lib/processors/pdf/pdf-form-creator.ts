import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument, savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type CreatorFieldType = "text" | "checkbox" | "dropdown";

export interface FormFieldSpec {
  readonly id: string;
  readonly name: string;
  readonly type: CreatorFieldType;
  readonly pageNumber: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly label?: string;
  readonly defaultValue?: string;
  readonly defaultChecked?: boolean;
  readonly options?: readonly string[];
  readonly required?: boolean;
  readonly multiline?: boolean;
  readonly maxLength?: number;
  readonly fontSize?: number;
}

export interface BlankPdfPreset {
  readonly width: number;
  readonly height: number;
  readonly pageCount: number;
}

export const A4_PAGE_SIZE = { width: 595.28, height: 841.89 } as const;
export const LETTER_PAGE_SIZE = { width: 612, height: 792 } as const;

export interface PageSizeInfo {
  readonly width: number;
  readonly height: number;
}

/**
 * Validate form field definitions against document page count and page dimensions.
 * Returns a list of human-readable validation errors (empty if valid).
 */
export function validateFormFieldSpecs(
  specs: readonly FormFieldSpec[],
  pageSizes: ReadonlyArray<PageSizeInfo>
): string[] {
  const errors: string[] = [];

  if (pageSizes.length === 0) {
    errors.push("Document must have at least 1 page.");
    return errors;
  }

  if (specs.length === 0) {
    errors.push("Add at least one form field before generating the PDF.");
    return errors;
  }

  const seenNames = new Set<string>();

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    const prefix = `Field #${i + 1}`;
    const trimmedName = spec.name.trim();

    if (!trimmedName) {
      errors.push(`${prefix}: Field name is required.`);
    } else if (!/^[A-Za-z0-9_.-]+$/.test(trimmedName)) {
      errors.push(
        `${prefix} ("${trimmedName}"): Field name may only contain letters, numbers, underscores, hyphens, and dots.`
      );
    } else if (seenNames.has(trimmedName)) {
      errors.push(
        `${prefix}: Duplicate field name "${trimmedName}". Each AcroForm field name must be unique.`
      );
    } else {
      seenNames.add(trimmedName);
    }

    if (
      !Number.isInteger(spec.pageNumber) ||
      spec.pageNumber < 1 ||
      spec.pageNumber > pageSizes.length
    ) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): Page number must be between 1 and ${pageSizes.length}.`
      );
      continue;
    }

    const page = pageSizes[spec.pageNumber - 1];
    if (!Number.isFinite(spec.width) || spec.width <= 0) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): Width must be greater than 0.`
      );
    }
    if (!Number.isFinite(spec.height) || spec.height <= 0) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): Height must be greater than 0.`
      );
    }
    if (!Number.isFinite(spec.x) || spec.x < 0) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): X position must be 0 or greater.`
      );
    }
    if (!Number.isFinite(spec.y) || spec.y < 0) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): Y position must be 0 or greater.`
      );
    }

    if (
      Number.isFinite(spec.x) &&
      Number.isFinite(spec.width) &&
      spec.x >= 0 &&
      spec.width > 0 &&
      spec.x + spec.width > page.width + 0.5
    ) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): Horizontal bounds (${Math.round(
          spec.x + spec.width
        )} pt) exceed page ${spec.pageNumber} width (${Math.round(page.width)} pt).`
      );
    }

    if (
      Number.isFinite(spec.y) &&
      Number.isFinite(spec.height) &&
      spec.y >= 0 &&
      spec.height > 0 &&
      spec.y + spec.height > page.height + 0.5
    ) {
      errors.push(
        `${prefix} ("${trimmedName || "unnamed"}"): Vertical bounds (${Math.round(
          spec.y + spec.height
        )} pt) exceed page ${spec.pageNumber} height (${Math.round(page.height)} pt).`
      );
    }

    if (spec.type === "text") {
      if (spec.maxLength !== undefined) {
        if (!Number.isInteger(spec.maxLength) || spec.maxLength < 1) {
          errors.push(
            `${prefix} ("${trimmedName || "unnamed"}"): Max length must be a positive whole number.`
          );
        } else if (
          spec.defaultValue &&
          spec.defaultValue.length > spec.maxLength
        ) {
          errors.push(
            `${prefix} ("${trimmedName || "unnamed"}"): Default value exceeds max length (${spec.maxLength}).`
          );
        }
      }
    }

    if (spec.type === "dropdown") {
      const cleanOptions = (spec.options ?? [])
        .map((opt) => opt.trim())
        .filter(Boolean);
      if (cleanOptions.length === 0) {
        errors.push(
          `${prefix} ("${trimmedName || "unnamed"}"): Dropdown must include at least one option.`
        );
      } else if (
        spec.defaultValue &&
        spec.defaultValue.trim() &&
        !cleanOptions.includes(spec.defaultValue.trim())
      ) {
        errors.push(
          `${prefix} ("${trimmedName || "unnamed"}"): Default value "${spec.defaultValue}" must match one of the dropdown options.`
        );
      }
    }
  }

  return errors;
}

/**
 * Inspect an existing PDF's page dimensions for form field placement.
 */
export async function inspectPdfPagesForFormCreator(
  bytes: Uint8Array,
  filename: string
): Promise<PageSizeInfo[]> {
  if (!bytes || bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty.`);
  }
  const doc = await loadPdfDocument(bytes, filename);
  return doc.getPages().map((page) => page.getSize());
}

/**
 * Create a standards-compatible AcroForm PDF with positioned text, checkbox, and dropdown fields.
 */
export async function createPdfFormBytes(
  basePdfBytes: Uint8Array | null,
  filename: string,
  specs: readonly FormFieldSpec[],
  blankPreset: BlankPdfPreset = {
    width: A4_PAGE_SIZE.width,
    height: A4_PAGE_SIZE.height,
    pageCount: 1,
  }
): Promise<ProcessingResult> {
  let doc: PDFDocument;

  if (basePdfBytes !== null) {
    if (basePdfBytes.byteLength === 0) {
      throw new ProcessingError(`"${filename}" is empty.`);
    }
    doc = await loadPdfDocument(basePdfBytes, filename);
  } else {
    if (
      !Number.isInteger(blankPreset.pageCount) ||
      blankPreset.pageCount < 1 ||
      blankPreset.pageCount > 50
    ) {
      throw new ProcessingError("Page count must be between 1 and 50.");
    }
    doc = await PDFDocument.create();
    for (let i = 0; i < blankPreset.pageCount; i += 1) {
      doc.addPage([blankPreset.width, blankPreset.height]);
    }
  }

  const pages = doc.getPages();
  const pageSizes = pages.map((page) => page.getSize());
  const validationErrors = validateFormFieldSpecs(specs, pageSizes);
  if (validationErrors.length > 0) {
    throw new ProcessingError(validationErrors[0]);
  }

  const form = doc.getForm();
  const labelFont = await doc.embedFont(StandardFonts.Helvetica);

  for (const spec of specs) {
    const fieldName = spec.name.trim();
    const page = pages[spec.pageNumber - 1];
    const pageSize = page.getSize();
    const fontSize = Math.max(8, Math.min(24, spec.fontSize ?? 11));

    if (spec.label && spec.label.trim()) {
      const labelText = spec.label.trim();
      const labelY = Math.min(
        pageSize.height - 12,
        spec.y + spec.height + 5
      );
      page.drawText(labelText, {
        x: spec.x,
        y: labelY,
        size: 10,
        font: labelFont,
        color: rgb(0.15, 0.18, 0.24),
      });
    }

    if (spec.type === "text") {
      const textField = form.createTextField(fieldName);
      if (spec.required) {
        textField.enableRequired();
      }
      if (spec.multiline) {
        textField.enableMultiline();
      }
      if (spec.maxLength !== undefined && spec.maxLength > 0) {
        textField.setMaxLength(spec.maxLength);
      }
      if (spec.defaultValue) {
        textField.setText(spec.defaultValue);
      }
      textField.addToPage(page, {
        x: spec.x,
        y: spec.y,
        width: spec.width,
        height: spec.height,
        borderWidth: 1,
        borderColor: rgb(0.45, 0.5, 0.58),
        backgroundColor: rgb(0.98, 0.99, 1),
        font: labelFont,
      });
      textField.setFontSize(fontSize);
      continue;
    }

    if (spec.type === "checkbox") {
      const checkBox = form.createCheckBox(fieldName);
      if (spec.required) {
        checkBox.enableRequired();
      }
      checkBox.addToPage(page, {
        x: spec.x,
        y: spec.y,
        width: spec.width,
        height: spec.height,
        borderWidth: 1,
        borderColor: rgb(0.45, 0.5, 0.58),
        backgroundColor: rgb(0.98, 0.99, 1),
      });
      if (spec.defaultChecked) {
        checkBox.check();
      }
      continue;
    }

    if (spec.type === "dropdown") {
      const dropdown = form.createDropdown(fieldName);
      const cleanOptions = (spec.options ?? [])
        .map((opt) => opt.trim())
        .filter(Boolean);
      dropdown.setOptions(cleanOptions);
      if (spec.required) {
        dropdown.enableRequired();
      }
      if (spec.defaultValue && cleanOptions.includes(spec.defaultValue.trim())) {
        dropdown.select(spec.defaultValue.trim());
      }
      dropdown.addToPage(page, {
        x: spec.x,
        y: spec.y,
        width: spec.width,
        height: spec.height,
        borderWidth: 1,
        borderColor: rgb(0.45, 0.5, 0.58),
        backgroundColor: rgb(0.98, 0.99, 1),
        font: labelFont,
      });
      dropdown.setFontSize(fontSize);
    }
  }

  try {
    form.updateFieldAppearances(labelFont);
  } catch {
    // Fallback to viewer-generated appearances if any field has custom state.
  }

  const blob = await savePdfBlob(doc);
  return {
    blob,
    filename: buildOutputFilename(filename, "form", "pdf"),
  };
}

/**
 * Create a form PDF from an optional uploaded File or blank preset.
 */
export async function createPdfFormFile(
  file: File | null,
  specs: readonly FormFieldSpec[],
  blankPreset?: BlankPdfPreset
): Promise<ProcessingResult> {
  const bytes = file ? await readFileAsBytes(file) : null;
  const filename = file ? file.name : "custom-form.pdf";
  return createPdfFormBytes(bytes, filename, specs, blankPreset);
}

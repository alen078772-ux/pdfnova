import {
  PDFCheckBox,
  PDFDict,
  PDFDropdown,
  PDFName,
  PDFRadioGroup,
  PDFTextField,
} from "pdf-lib";
import { ProcessingError } from "@/lib/processors/shared/errors";
import {
  buildOutputFilename,
  readFileAsBytes,
} from "@/lib/processors/shared/files";
import { loadPdfDocument, savePdfBlob } from "@/lib/processors/shared/pdf";
import type { ProcessingResult } from "@/types/file-tool";

export type PdfFormFieldKind =
  | "text"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "unsupported";

export type PdfFormFieldValue = string | boolean;

export interface InspectedFormField {
  readonly name: string;
  readonly kind: PdfFormFieldKind;
  readonly rawType: string;
  readonly readOnly: boolean;
  readonly required: boolean;
  readonly multiline?: boolean;
  readonly maxLength?: number;
  readonly options?: readonly string[];
  readonly value: PdfFormFieldValue;
  readonly unsupportedReason?: string;
}

export interface InspectPdfFormResult {
  readonly filename: string;
  readonly pageCount: number;
  readonly hasForm: boolean;
  readonly fields: readonly InspectedFormField[];
  readonly supportedCount: number;
  readonly unsupportedCount: number;
}

export interface FillPdfFormOptions {
  readonly flattenAfterFill?: boolean;
}

export interface FillPdfFormExecutionResult {
  readonly result: ProcessingResult;
  readonly appliedCount: number;
  readonly skippedFields: readonly string[];
  readonly warnings: readonly string[];
}

function getRawFieldTypeName(field: object): string {
  return field.constructor?.name || "UnknownField";
}

function readSafeBoolean(fn: () => boolean, fallback = false): boolean {
  try {
    return Boolean(fn());
  } catch {
    return fallback;
  }
}

/**
 * Inspect a PDF byte array for interactive AcroForm fields.
 */
export async function inspectPdfFormBytes(
  bytes: Uint8Array,
  filename: string
): Promise<InspectPdfFormResult> {
  if (!bytes || bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty.`);
  }

  const doc = await loadPdfDocument(bytes, filename);
  const pageCount = doc.getPageCount();
  const acroFormDict = doc.catalog.lookupMaybe(
    PDFName.of("AcroForm"),
    PDFDict
  );

  if (!acroFormDict) {
    return {
      filename,
      pageCount,
      hasForm: false,
      fields: [],
      supportedCount: 0,
      unsupportedCount: 0,
    };
  }

  const form = doc.getForm();
  const rawFields = form.getFields();
  const fields: InspectedFormField[] = [];
  let supportedCount = 0;
  let unsupportedCount = 0;

  for (const field of rawFields) {
    const name = field.getName();
    const rawType = getRawFieldTypeName(field);
    const readOnly = readSafeBoolean(() => field.isReadOnly());
    const required = readSafeBoolean(() => field.isRequired());

    if (field instanceof PDFTextField) {
      let textValue = "";
      try {
        textValue = field.getText() ?? "";
      } catch {
        textValue = "";
      }
      const multiline = readSafeBoolean(() => field.isMultiline());
      let maxLength: number | undefined;
      try {
        maxLength = field.getMaxLength();
      } catch {
        maxLength = undefined;
      }

      fields.push({
        name,
        kind: "text",
        rawType,
        readOnly,
        required,
        multiline,
        maxLength,
        value: textValue,
      });
      supportedCount += 1;
      continue;
    }

    if (field instanceof PDFCheckBox) {
      const checked = readSafeBoolean(() => field.isChecked());
      fields.push({
        name,
        kind: "checkbox",
        rawType,
        readOnly,
        required,
        value: checked,
      });
      supportedCount += 1;
      continue;
    }

    if (field instanceof PDFRadioGroup) {
      let options: string[] = [];
      let selected = "";
      try {
        options = field.getOptions();
        selected = field.getSelected() ?? "";
      } catch {
        options = [];
        selected = "";
      }
      fields.push({
        name,
        kind: "radio",
        rawType,
        readOnly,
        required,
        options,
        value: selected,
      });
      supportedCount += 1;
      continue;
    }

    if (field instanceof PDFDropdown) {
      let options: string[] = [];
      let selected = "";
      try {
        options = field.getOptions();
        selected = field.getSelected()[0] ?? "";
      } catch {
        options = [];
        selected = "";
      }
      fields.push({
        name,
        kind: "dropdown",
        rawType,
        readOnly,
        required,
        options,
        value: selected,
      });
      supportedCount += 1;
      continue;
    }

    unsupportedCount += 1;
    fields.push({
      name,
      kind: "unsupported",
      rawType,
      readOnly: true,
      required,
      value: "",
      unsupportedReason: `Field type "${rawType}" is preserved as-is and cannot be edited here.`,
    });
  }

  return {
    filename,
    pageCount,
    hasForm: fields.length > 0,
    fields,
    supportedCount,
    unsupportedCount,
  };
}

/**
 * Inspect an uploaded PDF File for AcroForm fields.
 */
export async function inspectPdfFormFile(
  file: File
): Promise<InspectPdfFormResult> {
  const bytes = await readFileAsBytes(file);
  return inspectPdfFormBytes(bytes, file.name);
}

/**
 * Fill supported AcroForm fields in a PDF byte array while preserving existing content.
 */
export async function fillPdfFormBytes(
  bytes: Uint8Array,
  filename: string,
  values: Readonly<Record<string, PdfFormFieldValue>>,
  options: FillPdfFormOptions = {}
): Promise<FillPdfFormExecutionResult> {
  if (!bytes || bytes.byteLength === 0) {
    throw new ProcessingError(`"${filename}" is empty.`);
  }

  const doc = await loadPdfDocument(bytes, filename);
  const acroFormDict = doc.catalog.lookupMaybe(
    PDFName.of("AcroForm"),
    PDFDict
  );

  if (!acroFormDict) {
    throw new ProcessingError(
      `"${filename}" does not contain any AcroForm fields to fill.`
    );
  }

  const form = doc.getForm();
  const fields = form.getFields();

  if (fields.length === 0) {
    throw new ProcessingError(
      `"${filename}" does not contain any AcroForm fields to fill.`
    );
  }

  let appliedCount = 0;
  const skippedFields: string[] = [];
  const warnings: string[] = [];

  for (const field of fields) {
    const name = field.getName();
    if (!(name in values)) {
      continue;
    }

    if (readSafeBoolean(() => field.isReadOnly())) {
      skippedFields.push(name);
      warnings.push(`Skipped read-only field "${name}".`);
      continue;
    }

    const nextValue = values[name];

    if (field instanceof PDFTextField) {
      let text = typeof nextValue === "string" ? nextValue : String(nextValue);
      let maxLength: number | undefined;
      try {
        maxLength = field.getMaxLength();
      } catch {
        maxLength = undefined;
      }
      if (maxLength !== undefined && maxLength > 0 && text.length > maxLength) {
        text = text.slice(0, maxLength);
        warnings.push(
          `Text for "${name}" exceeded max length (${maxLength}) and was truncated.`
        );
      }
      field.setText(text);
      appliedCount += 1;
      continue;
    }

    if (field instanceof PDFCheckBox) {
      const shouldCheck = Boolean(nextValue);
      if (shouldCheck) {
        field.check();
      } else {
        field.uncheck();
      }
      appliedCount += 1;
      continue;
    }

    if (field instanceof PDFRadioGroup) {
      const choice = typeof nextValue === "string" ? nextValue : "";
      if (!choice) {
        field.clear();
        appliedCount += 1;
      } else {
        const available = field.getOptions();
        if (!available.includes(choice)) {
          skippedFields.push(name);
          warnings.push(
            `Option "${choice}" is not valid for radio group "${name}".`
          );
        } else {
          field.select(choice);
          appliedCount += 1;
        }
      }
      continue;
    }

    if (field instanceof PDFDropdown) {
      const choice = typeof nextValue === "string" ? nextValue : "";
      if (!choice) {
        field.clear();
        appliedCount += 1;
      } else {
        const available = field.getOptions();
        if (!available.includes(choice)) {
          skippedFields.push(name);
          warnings.push(
            `Option "${choice}" is not valid for dropdown "${name}".`
          );
        } else {
          field.select(choice);
          appliedCount += 1;
        }
      }
      continue;
    }

    skippedFields.push(name);
    warnings.push(
      `Unsupported field "${name}" (${getRawFieldTypeName(field)}) was preserved without modification.`
    );
  }

  try {
    form.updateFieldAppearances();
  } catch {
    warnings.push(
      "Some custom field appearances could not be regenerated; standard viewer rendering will be used."
    );
  }

  if (options.flattenAfterFill) {
    form.flatten();
  }

  const blob = await savePdfBlob(doc);
  return {
    result: {
      blob,
      filename: buildOutputFilename(filename, "filled", "pdf"),
    },
    appliedCount,
    skippedFields,
    warnings,
  };
}

/**
 * Fill AcroForm fields in an uploaded PDF File.
 */
export async function fillPdfFormFile(
  file: File,
  values: Readonly<Record<string, PdfFormFieldValue>>,
  options: FillPdfFormOptions = {}
): Promise<FillPdfFormExecutionResult> {
  const bytes = await readFileAsBytes(file);
  return fillPdfFormBytes(bytes, file.name, values, options);
}


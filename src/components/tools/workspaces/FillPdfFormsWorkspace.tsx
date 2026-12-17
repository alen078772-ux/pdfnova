"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckSquare,
  FileText,
  Loader2,
  RotateCcw,
  Save,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  fillPdfFormFile,
  inspectPdfFormFile,
  type FillPdfFormExecutionResult,
  type InspectPdfFormResult,
  type PdfFormFieldValue,
} from "@/lib/processors/pdf/fill-pdf-forms";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface FillPdfFormsWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function FillPdfFormsWorkspace({
  toolName,
  uploadConfig,
}: FillPdfFormsWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [inspected, setInspected] = useState<InspectPdfFormResult | null>(null);
  const [fieldValues, setFieldValues] = useState<
    Record<string, PdfFormFieldValue>
  >({});
  const [flattenAfterFill, setFlattenAfterFill] = useState(false);
  const [status, setStatus] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Select a PDF file above to detect and fill interactive AcroForm fields locally."
  );
  const [execution, setExecution] = useState<FillPdfFormExecutionResult | null>(
    null
  );

  const activeFile = selectedFiles[0]?.file ?? null;

  const handleFilesChange = async (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setInspected(null);
    setFieldValues({});
    setExecution(null);

    const file = nextFiles[0]?.file;
    if (!file) {
      setStatus("idle");
      setStatusMessage(
        "Select a PDF file above to detect and fill interactive AcroForm fields locally."
      );
      return;
    }

    setStatus("processing");
    setStatusMessage("Inspecting AcroForm fields locally in your browser...");

    try {
      const data = await inspectPdfFormFile(file);
      setInspected(data);
      const initialValues: Record<string, PdfFormFieldValue> = {};
      for (const field of data.fields) {
        if (field.kind !== "unsupported") {
          initialValues[field.name] = field.value;
        }
      }
      setFieldValues(initialValues);
      setStatus("idle");
      if (!data.hasForm) {
        setStatusMessage(
          `Loaded "${data.filename}" (${data.pageCount} pages). No interactive AcroForm fields were detected.`
        );
      } else {
        setStatusMessage(
          `Detected ${data.fields.length} form field${data.fields.length === 1 ? "" : "s"} (${data.supportedCount} editable, ${data.unsupportedCount} unsupported).`
        );
      }
    } catch (error) {
      setStatus("error");
      setStatusMessage(
        getErrorMessage(error, "Could not inspect PDF form fields.")
      );
    }
  };

  const handleValueChange = (name: string, value: PdfFormFieldValue) => {
    setFieldValues((prev) => ({ ...prev, [name]: value }));
    setExecution(null);
  };

  const handleResetValues = () => {
    if (!inspected) return;
    const reset: Record<string, PdfFormFieldValue> = {};
    for (const field of inspected.fields) {
      if (field.kind !== "unsupported") {
        reset[field.name] = field.value;
      }
    }
    setFieldValues(reset);
    setExecution(null);
    setStatus("idle");
    setStatusMessage("Reset form values to the original PDF values.");
  };

  const handleFillAndSave = async () => {
    if (!activeFile || !inspected || inspected.supportedCount === 0) return;

    setStatus("processing");
    setStatusMessage(
      flattenAfterFill
        ? "Applying form values and flattening fields locally..."
        : "Applying form values to PDF locally..."
    );
    setExecution(null);

    try {
      const res = await fillPdfFormFile(activeFile, fieldValues, {
        flattenAfterFill,
      });
      setExecution(res);
      setStatus("success");
      setStatusMessage(
        `Updated ${res.appliedCount} field${res.appliedCount === 1 ? "" : "s"} in "${res.result.filename}" (${formatFileSize(res.result.blob.size)}).`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(
        getErrorMessage(error, "Could not fill PDF form fields.")
      );
    }
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
      />

      {inspected ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
            <div className="flex items-center gap-2 font-medium text-foreground">
              <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="truncate max-w-[260px]">
                {inspected.filename}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span>
                {inspected.pageCount}{" "}
                {inspected.pageCount === 1 ? "page" : "pages"}
              </span>
              <span>•</span>
              <span>{inspected.supportedCount} editable</span>
              {inspected.unsupportedCount > 0 ? (
                <>
                  <span>•</span>
                  <span className="text-amber-600 dark:text-amber-400">
                    {inspected.unsupportedCount} unsupported
                  </span>
                </>
              ) : null}
            </div>
          </div>

          {!inspected.hasForm ? (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p className="font-semibold">No AcroForm fields found</p>
                <p className="mt-1 text-xs opacity-90">
                  This PDF does not contain interactive AcroForm fields. If you
                  want to add fillable fields to a PDF, use the{" "}
                  <Link
                    href="/pdf-form-creator"
                    className="font-semibold underline"
                  >
                    PDF Form Creator
                  </Link>{" "}
                  tool.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {inspected.fields.map((field) => {
                  const val = fieldValues[field.name];
                  const isDisabled =
                    field.readOnly || field.kind === "unsupported";

                  return (
                    <div
                      key={field.name}
                      className={cn(
                        "rounded-xl border border-border bg-background/60 p-4 space-y-2",
                        field.multiline && "sm:col-span-2"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={`field-${field.name}`}
                          className="text-sm font-medium text-foreground break-all"
                        >
                          {field.name}
                          {field.required ? (
                            <span
                              className="ml-1 text-destructive"
                              title="Required"
                            >
                              *
                            </span>
                          ) : null}
                        </label>
                        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {field.kind === "unsupported"
                            ? field.rawType
                            : field.kind}
                          {field.readOnly && field.kind !== "unsupported"
                            ? " · read-only"
                            : ""}
                        </span>
                      </div>

                      {field.kind === "text" ? (
                        field.multiline ? (
                          <textarea
                            id={`field-${field.name}`}
                            rows={3}
                            disabled={isDisabled}
                            maxLength={field.maxLength}
                            value={typeof val === "string" ? val : ""}
                            onChange={(e) =>
                              handleValueChange(field.name, e.target.value)
                            }
                            placeholder="Enter text..."
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                          />
                        ) : (
                          <input
                            id={`field-${field.name}`}
                            type="text"
                            disabled={isDisabled}
                            maxLength={field.maxLength}
                            value={typeof val === "string" ? val : ""}
                            onChange={(e) =>
                              handleValueChange(field.name, e.target.value)
                            }
                            placeholder="Enter text..."
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                          />
                        )
                      ) : null}

                      {field.kind === "checkbox" ? (
                        <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer">
                          <input
                            id={`field-${field.name}`}
                            type="checkbox"
                            disabled={isDisabled}
                            checked={Boolean(val)}
                            onChange={(e) =>
                              handleValueChange(field.name, e.target.checked)
                            }
                            className="h-4 w-4 rounded border-input accent-primary"
                          />
                          <span>{Boolean(val) ? "Checked" : "Unchecked"}</span>
                        </label>
                      ) : null}

                      {field.kind === "dropdown" ? (
                        <select
                          id={`field-${field.name}`}
                          disabled={isDisabled}
                          value={typeof val === "string" ? val : ""}
                          onChange={(e) =>
                            handleValueChange(field.name, e.target.value)
                          }
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                        >
                          <option value="">— Select an option —</option>
                          {(field.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : null}

                      {field.kind === "radio" ? (
                        <div className="flex flex-wrap gap-3 pt-1">
                          {(field.options ?? []).map((opt) => (
                            <label
                              key={opt}
                              className="flex items-center gap-1.5 text-sm text-foreground cursor-pointer"
                            >
                              <input
                                type="radio"
                                name={`radio-${field.name}`}
                                disabled={isDisabled}
                                checked={val === opt}
                                onChange={() =>
                                  handleValueChange(field.name, opt)
                                }
                                className="h-4 w-4 accent-primary"
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ) : null}

                      {field.kind === "unsupported" ? (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          {field.unsupportedReason}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={flattenAfterFill}
                  onChange={(e) => {
                    setFlattenAfterFill(e.target.checked);
                    setExecution(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                />
                <span>
                  <span className="font-medium text-foreground">
                    Flatten form fields after filling
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Permanently converts filled values into static PDF text so
                    they cannot be edited later.
                  </span>
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleFillAndSave}
                  disabled={
                    status === "processing" || inspected.supportedCount === 0
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-50"
                >
                  {status === "processing" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  Fill &amp; Generate PDF
                </button>

                <button
                  type="button"
                  onClick={handleResetValues}
                  disabled={status === "processing"}
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-muted disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reset Values
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      <ProcessingStatus state={status} message={statusMessage} />

      {execution ? (
        <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckSquare className="h-4 w-4" aria-hidden="true" />
            <span>Filled PDF Ready ({execution.appliedCount} fields updated)</span>
          </div>
          {execution.warnings.length > 0 ? (
            <ul className="list-disc pl-5 text-xs text-amber-700 dark:text-amber-300 space-y-1">
              {execution.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          ) : null}
          <DownloadButton result={execution.result} />
        </div>
      ) : null}
    </section>
  );
}


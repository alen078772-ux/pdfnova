"use client";

import { useState } from "react";
import { Eraser, FileText, Loader2, RotateCcw, Save } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  EMPTY_PDF_METADATA,
  inspectPdfMetadataFile,
  normalizeBcp47LanguageTag,
  updatePdfMetadataFile,
  type InspectedPdfMetadata,
  type PdfMetadataFields,
} from "@/lib/processors/pdf/pdf-metadata";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface PdfMetadataWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const TEXT_FIELDS: ReadonlyArray<{
  key: keyof PdfMetadataFields;
  label: string;
  placeholder: string;
  colSpan?: boolean;
}> = [
  { key: "title", label: "PDF Title", placeholder: "Document title" },
  { key: "author", label: "Author", placeholder: "Author name" },
  { key: "subject", label: "Subject", placeholder: "Brief document subject" },
  {
    key: "keywords",
    label: "Keywords (comma-separated)",
    placeholder: "invoice, 2026, finance",
    colSpan: true,
  },
  { key: "creator", label: "Creator", placeholder: "Creating application" },
  { key: "producer", label: "Producer", placeholder: "PDF producer" },
  {
    key: "language",
    label: "Language (BCP-47 tag)",
    placeholder: "en, en-US, bn-IN",
  },
];

export function PdfMetadataWorkspace({
  toolName,
  uploadConfig,
}: PdfMetadataWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [inspected, setInspected] = useState<InspectedPdfMetadata | null>(null);
  const [formValues, setFormValues] =
    useState<PdfMetadataFields>(EMPTY_PDF_METADATA);
  const [status, setStatus] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Select a PDF file above to inspect and edit its document metadata locally."
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);

  const activeFile = selectedFiles[0]?.file ?? null;

  const handleFilesChange = async (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setInspected(null);
    setFormValues(EMPTY_PDF_METADATA);
    setResult(null);

    const file = nextFiles[0]?.file;
    if (!file) {
      setStatus("idle");
      setStatusMessage(
        "Select a PDF file above to inspect and edit its document metadata locally."
      );
      return;
    }

    setStatus("processing");
    setStatusMessage("Reading PDF metadata locally in your browser...");

    try {
      const data = await inspectPdfMetadataFile(file);
      setInspected(data);
      setFormValues(data.metadata);
      setStatus("idle");
      setStatusMessage(
        `Loaded "${data.filename}" (${data.pageCount} ${
          data.pageCount === 1 ? "page" : "pages"
        }). Edit fields below or clear metadata.`
      );
    } catch (error) {
      setStatus("error");
      const msg = getErrorMessage(error, "Could not inspect PDF metadata.");
      setStatusMessage(
        msg.toLowerCase().includes("encrypt") ||
          msg.toLowerCase().includes("password")
          ? `${msg} Unlock the PDF first using Unlock PDF before editing metadata.`
          : msg
      );
    }
  };

  const handleFieldChange = (key: keyof PdfMetadataFields, value: string) => {
    setFormValues((prev) => ({ ...prev, [key]: value }));
    setResult(null);
  };

  const handleClearMetadata = () => {
    setFormValues(EMPTY_PDF_METADATA);
    setResult(null);
    setStatus("idle");
    setStatusMessage(
      "Cleared editable metadata fields. Click Apply Changes to save the cleared metadata."
    );
  };

  const handleRevertFields = () => {
    if (!inspected) return;
    setFormValues(inspected.metadata);
    setResult(null);
    setStatus("idle");
    setStatusMessage("Reverted fields back to original PDF metadata.");
  };

  const handleResetAll = () => {
    setSelectedFiles([]);
    setInspected(null);
    setFormValues(EMPTY_PDF_METADATA);
    setResult(null);
    setStatus("idle");
    setStatusMessage(
      "Select a PDF file above to inspect and edit its document metadata locally."
    );
  };

  const handleApplyChanges = async () => {
    if (!activeFile || !inspected) return;

    const changedUpdates: Partial<Record<keyof PdfMetadataFields, string>> = {};
    for (const key of Object.keys(EMPTY_PDF_METADATA) as Array<
      keyof PdfMetadataFields
    >) {
      if (formValues[key] !== inspected.metadata[key]) {
        changedUpdates[key] = formValues[key];
      }
    }

    const payload =
      Object.keys(changedUpdates).length > 0 ? changedUpdates : formValues;

    setStatus("processing");
    setStatusMessage("Applying updated metadata locally in your browser...");
    setResult(null);

    try {
      const updated = await updatePdfMetadataFile(activeFile, payload);
      setResult(updated);
      setStatus("success");
      setStatusMessage(
        `Updated PDF ready: ${updated.filename} (${formatFileSize(updated.blob.size)}).`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Failed to update PDF metadata."));
    }
  };

  let languageError: string | null = null;
  if (inspected && formValues.language !== inspected.metadata.language) {
    try {
      normalizeBcp47LanguageTag(formValues.language);
    } catch (err) {
      languageError = getErrorMessage(err, "Invalid BCP-47 language tag.");
    }
  }

  const isProcessing = status === "processing";
  const changedCount = inspected
    ? (Object.keys(EMPTY_PDF_METADATA) as Array<keyof PdfMetadataFields>).filter(
        (key) => formValues[key] !== inspected.metadata[key]
      ).length
    : 0;

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
        disabled={isProcessing}
      />

      {inspected && activeFile && (
        <div className="space-y-5">
          {/* Document Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p
                  data-testid="metadata-filename"
                  className="text-sm font-semibold text-foreground"
                >
                  {inspected.filename}
                </p>
                <p
                  data-testid="metadata-page-count"
                  className="text-xs text-muted-foreground"
                >
                  {inspected.pageCount}{" "}
                  {inspected.pageCount === 1 ? "page" : "pages"} •{" "}
                  {formatFileSize(activeFile.size)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium",
                  changedCount > 0
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground"
                )}
              >
                {changedCount > 0
                  ? `${changedCount} ${changedCount === 1 ? "field" : "fields"} modified`
                  : "Matches original metadata"}
              </span>

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleClearMetadata}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-destructive/30 bg-card px-3 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
              >
                <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear Metadata</span>
              </button>

              <button
                type="button"
                disabled={isProcessing || changedCount === 0}
                onClick={handleRevertFields}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Revert Fields</span>
              </button>
            </div>
          </div>

          {/* Editable Metadata Form with Original vs Edited Comparison */}
          <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
            {TEXT_FIELDS.map(({ key, label, placeholder, colSpan }) => {
              const originalValue = inspected.metadata[key];
              const isModified = formValues[key] !== originalValue;

              return (
                <div
                  key={key}
                  className={cn("space-y-1.5", colSpan ? "sm:col-span-2" : "")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`meta-${key}`}
                      className="text-sm font-medium text-foreground"
                    >
                      {label}
                    </label>
                    {isModified && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        Edited
                      </span>
                    )}
                  </div>
                  <input
                    id={`meta-${key}`}
                    type="text"
                    value={formValues[key]}
                    disabled={isProcessing}
                    aria-invalid={key === "language" && Boolean(languageError)}
                    onChange={(e) => handleFieldChange(key, e.target.value)}
                    placeholder={placeholder}
                    className={cn(
                      "h-10 w-full rounded-lg border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      key === "language" && languageError
                        ? "border-destructive"
                        : "border-input"
                    )}
                  />
                  {key === "language" && languageError ? (
                    <p role="alert" className="text-[11px] font-medium text-destructive">
                      {languageError}
                    </p>
                  ) : null}
                  <p className="truncate text-[11px] text-muted-foreground">
                    Original:{" "}
                    <span className="font-medium text-foreground/80">
                      {originalValue || "(empty)"}
                    </span>
                  </p>
                </div>
              );
            })}

            {(
              [
                { key: "creationDate", label: "Creation Date (UTC)" },
                { key: "modificationDate", label: "Modification Date (UTC)" },
              ] as const
            ).map(({ key, label }) => {
              const originalValue = inspected.metadata[key];
              const isModified = formValues[key] !== originalValue;
              return (
                <div key={key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`meta-${key}`}
                      className="text-sm font-medium text-foreground"
                    >
                      {label}
                    </label>
                    {isModified && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        Edited
                      </span>
                    )}
                  </div>
                  <input
                    id={`meta-${key}`}
                    type="datetime-local"
                    value={formValues[key]}
                    disabled={isProcessing}
                    onChange={(e) => handleFieldChange(key, e.target.value)}
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <p className="truncate text-[11px] text-muted-foreground">
                    Original:{" "}
                    <span className="font-medium text-foreground/80">
                      {originalValue || "(empty)"}
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ProcessingStatus state={status} message={statusMessage} />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={isProcessing || !inspected}
          onClick={handleApplyChanges}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Updating PDF...</span>
            </>
          ) : (
            <>
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>Apply Changes</span>
            </>
          )}
        </button>

        {result && (
          <DownloadButton result={result} label="Download Updated PDF" />
        )}

        {activeFile && (
          <button
            type="button"
            disabled={isProcessing}
            onClick={handleResetAll}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-secondary disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </section>
  );
}

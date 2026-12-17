"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Layers,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  DEFAULT_FLATTEN_OPTIONS,
  flattenPdfFile,
  inspectPdfForFlattenFile,
  type FlattenPdfExecutionResult,
  type FlattenPdfInspection,
  type FlattenPdfOptions,
} from "@/lib/processors/pdf/flatten-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface FlattenPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function FlattenPdfWorkspace({
  toolName,
  uploadConfig,
}: FlattenPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [inspected, setInspected] = useState<FlattenPdfInspection | null>(
    null
  );
  const [options, setOptions] = useState<FlattenPdfOptions>(
    DEFAULT_FLATTEN_OPTIONS
  );
  const [status, setStatus] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Select a PDF file above to inspect form fields and annotations before flattening."
  );
  const [execution, setExecution] = useState<FlattenPdfExecutionResult | null>(
    null
  );

  const activeFile = selectedFiles[0]?.file ?? null;

  const handleFilesChange = async (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setInspected(null);
    setExecution(null);

    const file = nextFiles[0]?.file;
    if (!file) {
      setStatus("idle");
      setStatusMessage(
        "Select a PDF file above to inspect form fields and annotations before flattening."
      );
      return;
    }

    setStatus("processing");
    setStatusMessage("Inspecting PDF form fields and annotations locally...");

    try {
      const data = await inspectPdfForFlattenFile(file);
      setInspected(data);
      setStatus("idle");
      setStatusMessage(
        `Loaded "${data.filename}" (${data.pageCount} pages, ${data.formFieldCount} form fields, ${data.nonWidgetAnnotationCount} non-form annotations).`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(
        getErrorMessage(error, "Could not inspect PDF for flattening.")
      );
    }
  };

  const handleFlatten = async () => {
    if (!activeFile) return;

    setStatus("processing");
    setStatusMessage(
      "Flattening form fields & annotations and verifying PDF integrity..."
    );
    setExecution(null);

    try {
      const res = await flattenPdfFile(activeFile, options);
      setExecution(res);
      setStatus("success");
      setStatusMessage(
        `Flattened & verified "${res.result.filename}" (${formatFileSize(res.result.blob.size)}).`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Could not flatten PDF."));
    }
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="font-semibold">Irreversible Changes Notice</p>
          <p className="text-xs leading-relaxed opacity-90">
            Flattening permanently merges interactive form fields and
            annotations into static page content. Filled values and visible
            markups remain on the page, but fields can no longer be edited,
            selected, or extracted as AcroForm data. Keep a backup of your
            original PDF if you may need future edits.
          </p>
        </div>
      </div>

      <FileUploadZone
        config={uploadConfig}
        files={selectedFiles}
        onFilesChange={handleFilesChange}
      />

      {inspected ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="text-xs text-muted-foreground">Document</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-foreground truncate">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{inspected.filename}</span>
              </p>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="text-xs text-muted-foreground">Pages</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {inspected.pageCount}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="text-xs text-muted-foreground">Form Fields</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {inspected.formFieldCount}
              </p>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <p className="text-xs text-muted-foreground">Annotations</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {inspected.annotationCount}
              </p>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
            <p className="text-sm font-semibold text-foreground">
              Flattening Options
            </p>

            <label className="flex items-start gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={options.flattenFormFields}
                onChange={(e) => {
                  setOptions((prev) => ({
                    ...prev,
                    flattenFormFields: e.target.checked,
                  }));
                  setExecution(null);
                }}
                className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
              />
              <span>
                <span className="font-medium text-foreground">
                  Flatten AcroForm fields
                </span>
                <span className="block text-xs text-muted-foreground">
                  Converts text inputs, checkboxes, radio buttons, and dropdowns
                  into static page text and graphics.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={options.flattenAnnotations}
                onChange={(e) => {
                  setOptions((prev) => ({
                    ...prev,
                    flattenAnnotations: e.target.checked,
                  }));
                  setExecution(null);
                }}
                className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
              />
              <span>
                <span className="font-medium text-foreground">
                  Flatten interactive annotations
                </span>
                <span className="block text-xs text-muted-foreground">
                  Embeds annotation appearance streams into page content and
                  removes editable annotation objects.
                </span>
              </span>
            </label>

            {options.flattenAnnotations ? (
              <label className="flex items-start gap-3 pl-7 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.preserveLinks}
                  onChange={(e) => {
                    setOptions((prev) => ({
                      ...prev,
                      preserveLinks: e.target.checked,
                    }));
                    setExecution(null);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                />
                <span>
                  <span className="font-medium text-foreground">
                    Preserve clickable hyperlinks
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Keeps URL and internal page link annotations clickable.
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <button
            type="button"
            onClick={handleFlatten}
            disabled={
              status === "processing" ||
              (!options.flattenFormFields && !options.flattenAnnotations)
            }
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-50"
          >
            {status === "processing" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Layers className="h-4 w-4" aria-hidden="true" />
            )}
            Flatten PDF Permanently
          </button>
        </div>
      ) : null}

      <ProcessingStatus state={status} message={statusMessage} />

      {execution ? (
        <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Integrity Verified &amp; Ready for Download</span>
          </div>

          <ul className="grid gap-1.5 text-xs text-muted-foreground sm:grid-cols-2">
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Pages verified: {execution.summary.verifiedPageCount}
            </li>
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Form fields flattened: {execution.summary.formFieldsFlattened}
            </li>
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Annotations flattened: {execution.summary.annotationsFlattened}
            </li>
            <li className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Remaining editable fields:{" "}
              {execution.summary.verifiedHasFormFields ? "Yes" : "0 (Locked)"}
            </li>
          </ul>

          <DownloadButton result={execution.result} />
        </div>
      ) : null}
    </section>
  );
}


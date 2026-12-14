"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  PDFA_LIMITATIONS_DISCLOSURE,
  convertPdfFileToPdfA,
  inspectPdfForPdfA,
  type PdfAConversionMode,
  type PdfAInspectionReport,
  type PdfAProfile,
  type PdfToPdfaExecutionResult,
  type PdfToPdfaProgress,
} from "@/lib/pdf-to-pdfa";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface PdfToPdfaWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function PdfToPdfaWorkspace({
  toolName,
  uploadConfig,
}: PdfToPdfaWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [inspection, setInspection] = useState<PdfAInspectionReport | null>(
    null
  );
  const [profile, setProfile] = useState<PdfAProfile>("PDF/A-2b");
  const [mode, setMode] = useState<PdfAConversionMode>("preserve-vectors");
  const [title, setTitle] = useState<string>("");
  const [author, setAuthor] = useState<string>("");
  const [subject, setSubject] = useState<string>("");
  const [keywords, setKeywords] = useState<string>("");

  const [progress, setProgress] = useState<PdfToPdfaProgress | null>(null);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] = useState<PdfToPdfaExecutionResult | null>(
    null
  );

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleFilesChange = useCallback(
    async (files: readonly SelectedFileItem[]) => {
      setSelectedFiles([...files]);
      setInspection(null);
      setExecution(null);
      setProgress(null);
      setProcessingState("idle");
      setStatusMessage(undefined);

      const file = files[0]?.file;
      if (!file) return;

      try {
        const bytes = await readFileAsBytes(file);
        const report = await inspectPdfForPdfA(bytes, file.name);
        setInspection(report);
        setTitle(report.title);
        setAuthor(report.author);
        setSubject(report.subject);
        setKeywords(report.keywords);
      } catch (error) {
        setProcessingState("error");
        setStatusMessage(
          getErrorMessage(error, `Failed to inspect "${file.name}".`)
        );
      }
    },
    []
  );

  const handleConvert = async () => {
    if (!pdfFile) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setExecution(null);
    setProcessingState("processing");
    setStatusMessage(`Preparing ${profile}-compatible PDF locally...`);
    setProgress({
      stage: "inspecting",
      percent: 10,
      message: "Inspecting PDF...",
    });

    try {
      const result = await convertPdfFileToPdfA(
        pdfFile,
        {
          profile,
          mode,
          title,
          author,
          subject,
          keywords,
          signal: controller.signal,
        },
        undefined,
        (update) => {
          setProgress(update);
          setStatusMessage(update.message);
        }
      );
      setExecution(result);
      setProcessingState("success");
      setStatusMessage(
        `Generated ${result.profile}-compatible PDF (${result.pageCount} page(s)). Independent validation is recommended for formal archival certification.`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to convert ${toolName} to PDF/A.`)
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setProcessingState("error");
    setStatusMessage("PDF/A conversion cancelled by user.");
  };

  const handleReset = () => {
    abortControllerRef.current?.abort();
    setSelectedFiles([]);
    setInspection(null);
    setExecution(null);
    setProgress(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    setTitle("");
    setAuthor("");
    setSubject("");
    setKeywords("");
  };

  const warnings = execution?.warnings ?? inspection?.warnings ?? [];

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch
          toolName={toolName}
          mode={workMode}
          onChange={setWorkMode}
          disabled={processingState === "processing"}
        />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-pdfa-files"
          uploadConfig={uploadConfig}
          renderOptionsPanel={(disabled) => (
            <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="batch-pdfa-profile"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Target PDF/A Profile
                </label>
                <select
                  id="batch-pdfa-profile"
                  value={profile}
                  disabled={disabled}
                  onChange={(e) => setProfile(e.target.value as PdfAProfile)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="PDF/A-2b">
                    PDF/A-2b (Recommended — allows transparency)
                  </option>
                  <option value="PDF/A-1b">
                    PDF/A-1b (Strict legacy baseline)
                  </option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="batch-pdfa-mode"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Conversion Strategy
                </label>
                <select
                  id="batch-pdfa-mode"
                  value={mode}
                  disabled={disabled}
                  onChange={(e) => setMode(e.target.value as PdfAConversionMode)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="preserve-vectors">
                    Preserve Vectors + XMP &amp; OutputIntent
                  </option>
                  <option value="flatten-raster">
                    Flatten Pages to sRGB Images (eliminates unembedded fonts)
                  </option>
                </select>
              </div>
            </div>
          )}
          processFile={async (file, { signal, reportProgress }) => {
            const res = await convertPdfFileToPdfA(
              file,
              { profile, mode, signal },
              undefined,
              (update) => reportProgress(update.percent)
            );
            return res.pdfResult;
          }}
        />
      ) : (
        <>
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              100% browser-side PDF/A preparation. Embeds XMP metadata and sRGB
              OutputIntent locally with zero server uploads.
            </span>
          </div>

          <FileUploadZone
            config={uploadConfig}
            files={selectedFiles}
            onFilesChange={handleFilesChange}
            disabled={processingState === "processing"}
          />

      {pdfFile && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm">
            <span className="font-medium text-foreground">{pdfFile.name}</span>
            <span className="text-xs text-muted-foreground">
              {inspection ? `${inspection.pageCount} page(s) • ` : ""}
              {formatFileSize(pdfFile.size)}
            </span>
          </div>

          {inspection && (
            <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pdfa-profile-select"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Target PDF/A Profile
                </label>
                <select
                  id="pdfa-profile-select"
                  value={profile}
                  disabled={processingState === "processing"}
                  onChange={(e) => setProfile(e.target.value as PdfAProfile)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="PDF/A-2b">
                    PDF/A-2b (Recommended — allows transparency)
                  </option>
                  <option value="PDF/A-1b">
                    PDF/A-1b (Strict legacy baseline)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pdfa-mode-select"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Conversion Strategy
                </label>
                <select
                  id="pdfa-mode-select"
                  value={mode}
                  disabled={processingState === "processing"}
                  onChange={(e) =>
                    setMode(e.target.value as PdfAConversionMode)
                  }
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="preserve-vectors">
                    Preserve Vectors + XMP &amp; OutputIntent
                  </option>
                  <option value="flatten-raster">
                    Flatten Pages to sRGB Images (eliminates unembedded fonts)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pdfa-title"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Document Title (Unicode)
                </label>
                <input
                  id="pdfa-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
                />
              </div>
              <div>
                <label
                  htmlFor="pdfa-author"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Author (Unicode)
                </label>
                <input
                  id="pdfa-author"
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
                />
              </div>
              <div>
                <label
                  htmlFor="pdfa-subject"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Subject
                </label>
                <input
                  id="pdfa-subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
                />
              </div>
              <div>
                <label
                  htmlFor="pdfa-keywords"
                  className="mb-1 block text-xs font-medium text-muted-foreground"
                >
                  Keywords (comma-separated)
                </label>
                <input
                  id="pdfa-keywords"
                  type="text"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleConvert}
              disabled={processingState === "processing" || !inspection}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {processingState === "processing" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Converting...
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4" />
                  Generate PDF/A-Compatible Output
                </>
              )}
            </button>

            {processingState === "processing" && (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive hover:bg-destructive/15"
              >
                <XCircle className="h-4 w-4" />
                Cancel
              </button>
            )}

            {execution && (
              <DownloadButton
                result={execution.pdfResult}
                label={`Download ${execution.profile}`}
              />
            )}

            <button
              type="button"
              onClick={handleReset}
              disabled={processingState === "processing"}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" />
              Reset
            </button>
          </div>
        </div>
      )}

      {progress && processingState === "processing" && (
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-foreground">
            <span>{progress.message}</span>
            <span>{progress.percent}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" />
            PDF/A Inspection &amp; Compatibility Warnings
          </div>
          <ul className="list-disc space-y-0.5 pl-4">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {execution && (
        <div className="grid gap-2 rounded-xl border border-border bg-muted/10 p-4 text-xs sm:grid-cols-4">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              XMP Metadata:{" "}
              {execution.outputChecks.hasXmpMetadata ? "Embedded" : "Missing"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              pdfaid Schema:{" "}
              {execution.outputChecks.hasPdfaIdSchema ? "Present" : "Missing"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              sRGB OutputIntent:{" "}
              {execution.outputChecks.hasOutputIntent ? "Embedded" : "Missing"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              Unsafe Actions:{" "}
              {execution.outputChecks.hasUnsafeActions ? "Present" : "Stripped"}
            </span>
          </div>
        </div>
      )}

      <ProcessingStatus state={processingState} message={statusMessage} />

      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          PDF/A Standards &amp; Validation Disclosures
        </div>
        <ul className="list-disc space-y-1 pl-4">
          {PDFA_LIMITATIONS_DISCLOSURE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
        </>
      )}
    </section>
  );
}


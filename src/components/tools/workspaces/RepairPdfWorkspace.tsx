"use client";

import { useCallback, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import {
  repairPdfFile,
  type RepairOutcome,
  type RepairPdfExecutionResult,
} from "@/lib/processors/pdf/repair-pdf";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface RepairPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const OUTCOME_BANNER: Record<
  RepairOutcome,
  { title: string; className: string }
> = {
  repaired: {
    title: "Successfully Repaired & Verified",
    className:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  },
  partially_recovered: {
    title: "Partially Recovered (Some Pages Unrecoverable)",
    className:
      "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  unrecoverable: {
    title: "Unrecoverable PDF — No Output Exported",
    className:
      "border-destructive/30 bg-destructive/10 text-destructive",
  },
};

export function RepairPdfWorkspace({
  toolName,
  uploadConfig,
}: RepairPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [execution, setExecution] = useState<RepairPdfExecutionResult | null>(
    null
  );
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );

  const handleFilesChange = useCallback((files: readonly SelectedFileItem[]) => {
    setSelectedFiles([...files]);
    setExecution(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  }, []);

  const handleRepair = async () => {
    if (!pdfFile) return;

    setProcessingState("processing");
    setStatusMessage(
      "Inspecting PDF structure, running staged recovery, and verifying output..."
    );
    setExecution(null);

    try {
      const res = await repairPdfFile(pdfFile);
      setExecution(res);

      if (res.report.outcome === "unrecoverable" || !res.repairedResult) {
        setProcessingState("error");
        setStatusMessage(
          res.report.failureReason ??
            "This PDF could not be safely repaired or verified."
        );
      } else {
        setProcessingState("success");
        setStatusMessage(
          `Repaired PDF ready (${formatFileSize(res.repairedResult.blob.size)}). Recovered ${res.report.recoveredPageCount} page(s).`
        );
      }
    } catch (err) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(err, "An unexpected error occurred during PDF repair.")
      );
    }
  };

  return (
    <div aria-label={`${toolName} workspace`} className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              1. Upload Damaged or Malformed PDF
            </h2>
            <p className="text-xs text-muted-foreground">
              100% browser-side inspection and repair. Files are never uploaded to any server.
            </p>
          </div>
          {pdfFile && (
            <button
              type="button"
              onClick={() => handleFilesChange([])}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Workspace
            </button>
          )}
        </div>

        <FileUploadZone
          config={uploadConfig}
          files={selectedFiles}
          onFilesChange={handleFilesChange}
          disabled={processingState === "processing"}
        />

        <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Important Repair Limitations</span>
          </div>
          <p className="mt-1">
            Structural reconstruction or tolerant raster fallback may result in loss of interactive forms, annotations, bookmarks, metadata, or unsupported PDF features. Severely corrupted or encrypted files may be unrecoverable.
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck
              className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <span>Reopens and renders every recovered page before export.</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRepair()}
              disabled={!pdfFile || processingState === "processing"}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {processingState === "processing" ? (
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Wrench className="h-4 w-4" aria-hidden="true" />
              )}
              Inspect &amp; Repair PDF
            </button>

            {execution?.repairedResult && (
              <DownloadButton
                result={execution.repairedResult}
                label="Download Repaired PDF"
              />
            )}
            {execution?.reportResult && (
              <DownloadButton
                result={execution.reportResult}
                label="Download Repair Report"
              />
            )}
          </div>
        </div>

        {statusMessage && (
          <div className="mt-4">
            <ProcessingStatus state={processingState} message={statusMessage} />
          </div>
        )}
      </div>

      {execution && (
        <div className="space-y-5">
          {/* Outcome Banner */}
          <div
            className={cn(
              "rounded-2xl border p-4 text-sm font-semibold",
              OUTCOME_BANNER[execution.report.outcome].className
            )}
          >
            {OUTCOME_BANNER[execution.report.outcome].title}
          </div>

          {/* Before / After Comparison */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="text-xs text-muted-foreground">Source File</div>
              <div className="mt-1 truncate text-sm font-semibold text-foreground">
                {execution.report.filename}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {formatFileSize(execution.report.inspection.byteLength)} ·{" "}
                Original pages:{" "}
                {execution.report.originalPageCount ?? "Unknown"}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="text-xs text-muted-foreground">
                Recovery Outcome
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {execution.report.recoveredPageCount} page(s) recovered
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Method: {execution.report.method}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="text-xs text-muted-foreground">
                Output Verification
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {execution.report.verification
                  ? `${execution.report.verification.pagesRendered} / ${execution.report.verification.pageCount} rendered`
                  : "Not exported"}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {execution.report.verification
                  ? `Text pages: ${execution.report.verification.extractableTextPages}`
                  : "Failed structural or recovery checks"}
              </div>
            </div>
          </div>

          {/* Recovery Pipeline Stages */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <h3 className="mb-3 text-sm font-semibold text-foreground">
              Recovery Pipeline Stages
            </h3>
            <ul className="space-y-2 text-xs">
              {execution.report.stages.map((s) => (
                <li
                  key={s.stage}
                  className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 p-3"
                >
                  {s.status === "passed" ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : s.status === "failed" ? (
                    <XCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <div className="font-semibold text-foreground">
                      {s.label}{" "}
                      <span className="uppercase text-muted-foreground">
                        [{s.status}]
                      </span>
                    </div>
                    <div className="text-muted-foreground">{s.detail}</div>
                  </div>
                </li>
              ))}
            </ul>

            {execution.report.warnings.length > 0 && (
              <div className="mt-4 space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                <div className="font-semibold">Warnings</div>
                {execution.report.warnings.map((w, idx) => (
                  <p key={idx}>• {w}</p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


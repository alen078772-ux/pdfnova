"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileDiff,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import {
  buildComparisonReport,
  comparePdfFiles,
  renderVisualPageDiff,
  type DiffSensitivity,
  type DocumentComparisonResult,
  type PageComparisonStatus,
  type VisualDiffMetrics,
} from "@/lib/processors/pdf/compare-pdf";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface ComparePdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const STATUS_BADGE: Record<
  PageComparisonStatus,
  { label: string; className: string }
> = {
  unchanged: {
    label: "Unchanged",
    className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  modified: {
    label: "Modified",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  added: {
    label: "Added",
    className: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  },
  removed: {
    label: "Removed",
    className: "bg-red-500/15 text-red-700 dark:text-red-400",
  },
  reordered: {
    label: "Reordered",
    className: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  },
};

export function ComparePdfWorkspace({
  toolName,
  uploadConfig,
}: ComparePdfWorkspaceProps) {
  const [filesA, setFilesA] = useState<SelectedFileItem[]>([]);
  const [filesB, setFilesB] = useState<SelectedFileItem[]>([]);
  const fileA = filesA[0]?.file ?? null;
  const fileB = filesB[0]?.file ?? null;

  const [bytesA, setBytesA] = useState<Uint8Array | null>(null);
  const [bytesB, setBytesB] = useState<Uint8Array | null>(null);
  const [comparison, setComparison] =
    useState<DocumentComparisonResult | null>(null);
  const [activePairIndex, setActivePairIndex] = useState(0);
  const [sensitivity, setSensitivity] = useState<DiffSensitivity>("medium");
  const [showOverlay, setShowOverlay] = useState(true);

  const [visualMetrics, setVisualMetrics] = useState<VisualDiffMetrics | null>(
    null
  );
  const [visualLoading, setVisualLoading] = useState(false);

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [reportResult, setReportResult] = useState<ProcessingResult | null>(
    null
  );

  const activePair = useMemo(
    () => comparison?.pairs[activePairIndex] ?? null,
    [comparison, activePairIndex]
  );

  // Render side-by-side previews & visual pixel diff for active pair
  useEffect(() => {
    if (!comparison || !activePair || (!bytesA && !bytesB)) return;

    let cancelled = false;
    async function computeVisual() {
      try {
        if (!cancelled) setVisualLoading(true);
        const metrics = await renderVisualPageDiff(
          bytesA,
          activePair?.pageIndexA ?? null,
          bytesB,
          activePair?.pageIndexB ?? null,
          sensitivity
        );
        if (!cancelled) setVisualMetrics(metrics);
      } catch {
        if (!cancelled) setVisualMetrics(null);
      } finally {
        if (!cancelled) setVisualLoading(false);
      }
    }

    void computeVisual();
    return () => {
      cancelled = true;
    };
  }, [comparison, activePair, bytesA, bytesB, sensitivity]);

  const handleReset = useCallback(() => {
    setFilesA([]);
    setFilesB([]);
    setBytesA(null);
    setBytesB(null);
    setComparison(null);
    setActivePairIndex(0);
    setVisualMetrics(null);
    setReportResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  }, []);

  const handleCompare = async () => {
    if (!fileA || !fileB) return;
    setProcessingState("processing");
    setStatusMessage("Extracting text and comparing pages locally...");
    setComparison(null);
    setVisualMetrics(null);
    setReportResult(null);

    try {
      const res = await comparePdfFiles(fileA, fileB);
      setBytesA(res.bytesA);
      setBytesB(res.bytesB);
      setComparison(res.comparison);
      setActivePairIndex(0);
      setReportResult(buildComparisonReport(res.comparison));
      setProcessingState("success");
      const { counts } = res.comparison;
      setStatusMessage(
        `Comparison complete: ${counts.unchanged} unchanged, ${counts.modified} modified, ${counts.reordered} reordered, ${counts.added} added, ${counts.removed} removed.`
      );
    } catch (err) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(err, "Could not compare the selected PDF files.")
      );
    }
  };

  return (
    <div aria-label={`${toolName} workspace`} className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              1. Upload Original &amp; Modified PDFs
            </h2>
            <p className="text-xs text-muted-foreground">
              Comparison runs 100% in your browser. Your documents are never uploaded to any server.
            </p>
          </div>
          {(fileA || fileB || comparison) && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Comparison
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-foreground">
              Original PDF (Version A)
            </span>
            <FileUploadZone
              config={uploadConfig}
              files={filesA}
              onFilesChange={(next) => {
                setFilesA(next);
                setComparison(null);
                setReportResult(null);
              }}
              disabled={processingState === "processing"}
            />
          </div>
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-foreground">
              Modified PDF (Version B)
            </span>
            <FileUploadZone
              config={uploadConfig}
              files={filesB}
              onFilesChange={(next) => {
                setFilesB(next);
                setComparison(null);
                setReportResult(null);
              }}
              disabled={processingState === "processing"}
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck
              className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <span>Client-side text diff &amp; canvas pixel comparison.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCompare()}
              disabled={!fileA || !fileB || processingState === "processing"}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {processingState === "processing" ? (
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <FileDiff className="h-4 w-4" aria-hidden="true" />
              )}
              Compare PDFs
            </button>
            {reportResult && (
              <DownloadButton
                result={reportResult}
                label="Download Report"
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

      {comparison && (
        <div className="space-y-6">
          {/* Summary & Metadata */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="text-xs font-semibold text-muted-foreground">
                Version A
              </div>
              <div className="mt-1 truncate text-sm font-semibold text-foreground">
                {comparison.summaryA.filename}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {comparison.summaryA.pageCount} page
                {comparison.summaryA.pageCount === 1 ? "" : "s"}
                {comparison.summaryA.title
                  ? ` · Title: ${comparison.summaryA.title}`
                  : ""}
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="text-xs font-semibold text-muted-foreground">
                Version B
              </div>
              <div className="mt-1 truncate text-sm font-semibold text-foreground">
                {comparison.summaryB.filename}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {comparison.summaryB.pageCount} page
                {comparison.summaryB.pageCount === 1 ? "" : "s"}
                {comparison.summaryB.title
                  ? ` · Title: ${comparison.summaryB.title}`
                  : ""}
              </div>
            </div>
          </div>

          {/* Synchronized Page Navigation & Status Pills */}
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ["unchanged", comparison.counts.unchanged],
                    ["modified", comparison.counts.modified],
                    ["reordered", comparison.counts.reordered],
                    ["added", comparison.counts.added],
                    ["removed", comparison.counts.removed],
                  ] as const
                ).map(([key, count]) => (
                  <span
                    key={key}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs font-medium",
                      STATUS_BADGE[key].className
                    )}
                  >
                    {STATUS_BADGE[key].label}: {count}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-foreground">
                  <span>Visual sensitivity:</span>
                  <select
                    value={sensitivity}
                    onChange={(e) =>
                      setSensitivity(e.target.value as DiffSensitivity)
                    }
                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => setShowOverlay((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium",
                    showOverlay
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-foreground"
                  )}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  {showOverlay ? "Hide Visual Diff" : "Show Visual Diff"}
                </button>
              </div>
            </div>

            {/* Page Pair Tabs */}
            <div className="mb-4 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous comparison pair"
                disabled={activePairIndex === 0}
                onClick={() =>
                  setActivePairIndex((i) => Math.max(0, i - 1))
                }
                className="rounded-lg border border-border p-1.5 disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              {comparison.pairs.map((pair, idx) => (
                <button
                  key={pair.pairIndex}
                  type="button"
                  onClick={() => setActivePairIndex(idx)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                    activePairIndex === idx
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-foreground hover:bg-muted"
                  )}
                >
                  #{idx + 1} ({STATUS_BADGE[pair.status].label})
                </button>
              ))}
              <button
                type="button"
                aria-label="Next comparison pair"
                disabled={activePairIndex >= comparison.pairs.length - 1}
                onClick={() =>
                  setActivePairIndex((i) =>
                    Math.min(comparison.pairs.length - 1, i + 1)
                  )
                }
                className="rounded-lg border border-border p-1.5 disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Side-by-side + Visual Diff */}
            {activePair && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs">
                  <span>
                    <strong>
                      A:{" "}
                      {activePair.pageIndexA !== null
                        ? `Page ${activePair.pageIndexA + 1}`
                        : "None"}
                    </strong>{" "}
                    vs{" "}
                    <strong>
                      B:{" "}
                      {activePair.pageIndexB !== null
                        ? `Page ${activePair.pageIndexB + 1}`
                        : "None"}
                    </strong>
                  </span>
                  <span>
                    Text similarity:{" "}
                    <strong>
                      {(activePair.textSimilarity * 100).toFixed(1)}%
                    </strong>
                    {visualMetrics
                      ? ` · Pixel diff: ${visualMetrics.diffPercent.toFixed(2)}%`
                      : ""}
                  </span>
                </div>

                {visualLoading ? (
                  <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                    <Loader2
                      className="mr-2 h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    Rendering visual comparison...
                  </div>
                ) : (
                  <div
                    className={cn(
                      "grid gap-4",
                      showOverlay ? "lg:grid-cols-3" : "md:grid-cols-2"
                    )}
                  >
                    <div className="space-y-1.5 rounded-xl border border-border bg-muted/20 p-3">
                      <div className="text-xs font-medium text-muted-foreground">
                        Original (A)
                      </div>
                      {visualMetrics?.previewAUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={visualMetrics.previewAUrl}
                          alt="Original page preview"
                          className="w-full rounded border border-border bg-white object-contain"
                        />
                      ) : (
                        <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                          Page not present in Original (A)
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-border bg-muted/20 p-3">
                      <div className="text-xs font-medium text-muted-foreground">
                        Modified (B)
                      </div>
                      {visualMetrics?.previewBUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={visualMetrics.previewBUrl}
                          alt="Modified page preview"
                          className="w-full rounded border border-border bg-white object-contain"
                        />
                      ) : (
                        <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                          Page not present in Modified (B)
                        </div>
                      )}
                    </div>

                    {showOverlay && (
                      <div className="space-y-1.5 rounded-xl border border-border bg-muted/20 p-3">
                        <div className="text-xs font-medium text-muted-foreground">
                          Visual Difference Overlay
                        </div>
                        {visualMetrics?.diffOverlayUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={visualMetrics.diffOverlayUrl}
                            alt="Visual difference overlay"
                            className="w-full rounded border border-border bg-white object-contain"
                          />
                        ) : (
                          <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                            Visual overlay unavailable for unmatched page
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Line-level Text Diff Viewer */}
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    Text Differences (+{activePair.addedLines} / -
                    {activePair.removedLines})
                  </h3>
                  {activePair.textDiff.length === 0 ? (
                    <p className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
                      No extractable text on this page pair.
                    </p>
                  ) : (
                    <div className="max-h-72 overflow-y-auto rounded-xl border border-border bg-background p-3 font-mono text-xs">
                      {activePair.textDiff.map((line, i) => (
                        <div
                          key={`${i}-${line.kind}`}
                          className={cn(
                            "whitespace-pre-wrap rounded px-2 py-0.5",
                            line.kind === "added" &&
                              "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
                            line.kind === "removed" &&
                              "bg-red-500/15 text-red-800 dark:text-red-300",
                            line.kind === "unchanged" && "text-muted-foreground"
                          )}
                        >
                          {line.kind === "added"
                            ? `+ ${line.text}`
                            : line.kind === "removed"
                              ? `- ${line.text}`
                              : `  ${line.text}`}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}


"use client";

import { useCallback, useState } from "react";
import {
  CheckSquare,
  FileOutput,
  Loader2,
  RefreshCw,
  RotateCcw,
  Square,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  PdfThumbnailGrid,
  type PdfThumbnailItem,
} from "@/components/tools/shared/PdfThumbnailGrid";
import {
  extractPdfPagesFile,
  type ExtractExportMode,
  type ExtractPdfPagesResult,
  type ExtractSelectionMode,
} from "@/lib/processors/pdf/extract-pdf-pages";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import { parsePageRanges } from "@/lib/processors/shared/pdf";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

export interface ExtractPdfPagesWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function ExtractPdfPagesWorkspace({
  toolName,
  uploadConfig,
}: ExtractPdfPagesWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [thumbItems, setThumbItems] = useState<PdfThumbnailItem[]>([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] =
    useState<ExtractSelectionMode>("selected");
  const [exportMode, setExportMode] = useState<ExtractExportMode>("single-pdf");
  const [pageRange, setPageRange] = useState("1");
  const [status, setStatus] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Select a PDF file above to preview pages and choose pages to extract."
  );
  const [extractResult, setExtractResult] =
    useState<ExtractPdfPagesResult | null>(null);

  const activeFile = selectedFiles[0]?.file ?? null;
  const totalPages = thumbItems.length;

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setThumbItems([]);
    setSelectedUids(new Set());
    setExtractResult(null);

    if (nextFiles.length === 0) {
      setStatus("idle");
      setStatusMessage(
        "Select a PDF file above to preview pages and choose pages to extract."
      );
    } else {
      setStatus("idle");
      setStatusMessage("Loading page thumbnails in your browser...");
    }
  };

  const handleDocumentLoaded = useCallback((pageCount: number) => {
    setThumbItems(
      Array.from({ length: pageCount }, (_, i) => ({
        uid: `ex-page-${i + 1}`,
        sourceIndex: i,
        originalPageNumber: i + 1,
      }))
    );
    setSelectedUids(new Set());
    setPageRange(pageCount > 1 ? `1-${Math.min(2, pageCount)}` : "1");
    setExtractResult(null);
    setStatus("idle");
    setStatusMessage(
      `${pageCount} ${pageCount === 1 ? "page" : "pages"} loaded. Click pages or use quick selection controls below.`
    );
  }, []);

  const handleDocumentError = useCallback((message: string) => {
    setThumbItems([]);
    setSelectedUids(new Set());
    setExtractResult(null);
    setStatus("error");
    setStatusMessage(message);
  }, []);

  const handleToggleSelect = useCallback((uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
    setExtractResult(null);
  }, []);

  const handleSelectAll = () => {
    setSelectedUids(new Set(thumbItems.map((item) => item.uid)));
    setExtractResult(null);
  };

  const handleClearSelection = () => {
    setSelectedUids(new Set());
    setExtractResult(null);
  };

  const handleInvertSelection = () => {
    setSelectedUids((prev) => {
      const next = new Set<string>();
      for (const item of thumbItems) {
        if (!prev.has(item.uid)) {
          next.add(item.uid);
        }
      }
      return next;
    });
    setExtractResult(null);
  };

  const handleSelectOdd = () => {
    setSelectedUids(
      new Set(
        thumbItems
          .filter((item) => item.originalPageNumber % 2 === 1)
          .map((item) => item.uid)
      )
    );
    setSelectionMode("selected");
    setExtractResult(null);
  };

  const handleSelectEven = () => {
    setSelectedUids(
      new Set(
        thumbItems
          .filter((item) => item.originalPageNumber % 2 === 0)
          .map((item) => item.uid)
      )
    );
    setSelectionMode("selected");
    setExtractResult(null);
  };

  const handleApplyRangeToSelection = () => {
    if (totalPages === 0) return;
    try {
      const indices = parsePageRanges(pageRange, totalPages);
      const indexSet = new Set(indices);
      setSelectedUids(
        new Set(
          thumbItems
            .filter((item) => indexSet.has(item.sourceIndex))
            .map((item) => item.uid)
        )
      );
      setStatus("idle");
      setStatusMessage(
        `Applied range "${pageRange}": ${indexSet.size} ${indexSet.size === 1 ? "page" : "pages"} selected.`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Invalid page range."));
    }
  };

  const handleResetAll = () => {
    handleFilesChange([]);
  };

  const handleExtract = async () => {
    if (!activeFile || totalPages === 0) return;

    const selectedIndices = thumbItems
      .filter((item) => selectedUids.has(item.uid))
      .map((item) => item.sourceIndex);

    setStatus("processing");
    setStatusMessage("Extracting selected pages locally in your browser...");
    setExtractResult(null);

    try {
      const res = await extractPdfPagesFile(activeFile, {
        selectionMode,
        exportMode,
        selectedIndices,
        pageRange: selectionMode === "range" ? pageRange : undefined,
      });

      setExtractResult(res);
      setStatus("success");
      const count = res.extractedPageNumbers.length;
      if (res.primaryResult) {
        setStatusMessage(
          `Extracted ${count} ${count === 1 ? "page" : "pages"}: ${res.primaryResult.filename} (${formatFileSize(res.primaryResult.blob.size)}).`
        );
      } else {
        setStatusMessage(
          `Extracted ${count} individual PDF ${count === 1 ? "file" : "files"} ready to download.`
        );
      }
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Failed to extract PDF pages."));
    }
  };

  const isProcessing = status === "processing";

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

      {activeFile && (
        <div className="space-y-4">
          {totalPages > 0 && (
            <>
              {/* Selection & Export Options */}
              <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="ex-selection-mode"
                    className="text-sm font-medium text-foreground"
                  >
                    Extraction Mode
                  </label>
                  <select
                    id="ex-selection-mode"
                    value={selectionMode}
                    disabled={isProcessing}
                    onChange={(e) => {
                      setSelectionMode(e.target.value as ExtractSelectionMode);
                      setExtractResult(null);
                    }}
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="selected">Extract selected pages</option>
                    <option value="exclude">Exclude selected pages</option>
                    <option value="range">Custom page range</option>
                    <option value="odd">Odd pages only</option>
                    <option value="even">Even pages only</option>
                    <option value="all">All pages</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ex-export-mode"
                    className="text-sm font-medium text-foreground"
                  >
                    Export Format
                  </label>
                  <select
                    id="ex-export-mode"
                    value={exportMode}
                    disabled={isProcessing}
                    onChange={(e) => {
                      setExportMode(e.target.value as ExtractExportMode);
                      setExtractResult(null);
                    }}
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  >
                    <option value="single-pdf">One combined PDF</option>
                    <option value="individual-pdfs">
                      Individual PDF files
                    </option>
                    <option value="zip">ZIP archive of PDFs</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ex-page-range"
                    className="text-sm font-medium text-foreground"
                  >
                    Custom Range (e.g. 1-3, 5)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="ex-page-range"
                      type="text"
                      value={pageRange}
                      disabled={isProcessing}
                      onChange={(e) => setPageRange(e.target.value)}
                      placeholder="1-3, 5"
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    />
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={handleApplyRangeToSelection}
                      className="inline-flex h-10 shrink-0 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                    >
                      Select
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Selection Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handleSelectAll}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Select All</span>
                  </button>

                  <button
                    type="button"
                    disabled={isProcessing || selectedUids.size === 0}
                    onClick={handleClearSelection}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear Selection</span>
                  </button>

                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handleInvertSelection}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Invert</span>
                  </button>

                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handleSelectOdd}
                    className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    Odd
                  </button>

                  <button
                    type="button"
                    disabled={isProcessing || totalPages < 2}
                    onClick={handleSelectEven}
                    className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                  >
                    Even
                  </button>
                </div>

                <span
                  data-testid="extract-selection-count"
                  className="text-xs font-medium text-muted-foreground"
                >
                  {selectedUids.size} selected / {totalPages} total
                </span>
              </div>
            </>
          )}

          <PdfThumbnailGrid
            file={activeFile}
            items={thumbItems}
            selectedUids={selectedUids}
            onToggleSelect={handleToggleSelect}
            onDocumentLoaded={handleDocumentLoaded}
            onDocumentError={handleDocumentError}
            disabled={isProcessing}
          />
        </div>
      )}

      <ProcessingStatus state={status} message={statusMessage} />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={isProcessing || totalPages === 0}
          onClick={handleExtract}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Extracting Pages...</span>
            </>
          ) : (
            <>
              <FileOutput className="h-4 w-4" aria-hidden="true" />
              <span>Extract Pages</span>
            </>
          )}
        </button>

        {extractResult?.primaryResult && (
          <DownloadButton
            result={extractResult.primaryResult}
            label={
              extractResult.exportMode === "zip"
                ? "Download Extracted ZIP"
                : "Download Extracted PDF"
            }
          />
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

      {extractResult && extractResult.individualResults.length > 0 && (
        <div className="space-y-2 rounded-xl border border-border bg-background p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
            Individual Extracted PDFs ({extractResult.individualResults.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {extractResult.individualResults.map((item) => (
              <DownloadButton
                key={item.filename}
                result={item}
                label={`Download ${item.filename}`}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

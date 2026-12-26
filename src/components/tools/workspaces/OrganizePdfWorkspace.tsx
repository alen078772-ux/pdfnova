"use client";

import { useCallback, useState } from "react";
import {
  CheckSquare,
  Copy,
  Loader2,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  PlusCircle,
  Shuffle,
  ChevronDown,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import {
  createInitialOrganizePages,
  deleteOrganizePages,
  duplicateOrganizePages,
  insertBlankPages as insertBlankPagesCore,
  insertBlankPagesAtSelection,
  insertBlankPagesAtEnd,
  mixPdfBytes,
  normalizePageSizes,
  createNUpPdf,
  organizePdfFile,
  reorderOrganizePages,
  reverseOrganizePages,
  reverseSelectedPages,
  rotateOrganizePages,
  type OrganizePageItem,
  type PdfSource,
  type NUpLayoutOptions,
} from "@/lib/processors/pdf/organize-pdf";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";

// Page size presets
const PAGE_SIZES = {
  A4: [595, 842] as [number, number],
  A3: [842, 1191] as [number, number],
  A5: [420, 595] as [number, number],
  LETTER: [612, 792] as [number, number],
  LEGAL: [612, 1008] as [number, number],
} as const;

type PageSizeKey = keyof typeof PAGE_SIZES;

export interface OrganizePdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

// History entry for undo/redo
interface HistoryEntry {
  readonly pages: OrganizePageItem[];
  readonly message: string;
}

export function OrganizePdfWorkspace({
  toolName,
  uploadConfig,
}: OrganizePdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [pages, setPages] = useState<OrganizePageItem[]>([]);
  const [initialPageCount, setInitialPageCount] = useState<number>(0);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Select a PDF file above to preview, reorder, rotate, duplicate, delete, reverse, or insert blank pages locally."
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const [insertCount, setInsertCount] = useState<number>(1);
  const [pageSize, setPageSize] = useState<PageSizeKey>("A4");
  const [showBlankMenu, setShowBlankMenu] = useState<boolean>(false);

  // Undo/Redo history
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const canUndo = historyIndex >= 0;
  const canRedo = historyIndex < history.length - 1;
  const activeFile = selectedFiles[0]?.file ?? null;

  const handleFilesChange = (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setPages([]);
    setInitialPageCount(0);
    setSelectedUids(new Set());
    setResult(null);

    if (nextFiles.length === 0) {
      setStatus("idle");
      setStatusMessage(
        "Select a PDF file above to preview, reorder, rotate, duplicate, delete, reverse, or insert blank pages locally."
      );
    } else {
      setStatus("idle");
      setStatusMessage("Loading page thumbnails in your browser...");
    }
  };

  const handleDocumentLoaded = useCallback((pageCount: number) => {
    const initial = createInitialOrganizePages(pageCount);
    setInitialPageCount(pageCount);
    setPages(initial);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setStatusMessage(
      `${pageCount} ${pageCount === 1 ? "page" : "pages"} loaded. Drag pages or select pages to reorder, rotate, duplicate, delete, reverse, or insert blank pages.`
    );
  }, []);

  const handleDocumentError = useCallback((message: string) => {
    setPages([]);
    setInitialPageCount(0);
    setSelectedUids(new Set());
    setStatus("error");
    setStatusMessage(message);
  }, []);

  const handleToggleSelect = useCallback((uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
  }, []);

  const handleReorder = useCallback((fromIndex: number, toIndex: number) => {
    setPages((prev) => reorderOrganizePages(prev, fromIndex, toIndex));
    setResult(null);
  }, []);

  const handleSelectAll = () => {
    setSelectedUids(new Set(pages.map((p) => p.uid)));
  };

  const handleDeselectAll = () => {
    setSelectedUids(new Set());
  };

  const handleRotateSelected = () => {
    if (selectedUids.size === 0) return;
    setPages((prev) => rotateOrganizePages(prev, selectedUids, 90));
    setResult(null);
    setStatus("idle");
    setStatusMessage(
      `Rotated ${selectedUids.size} selected ${selectedUids.size === 1 ? "page" : "pages"} by 90° clockwise.`
    );
  };

  const handleDuplicateSelected = () => {
    if (selectedUids.size === 0) return;
    setPages((prev) => duplicateOrganizePages(prev, selectedUids));
    setResult(null);
    setStatus("idle");
    setStatusMessage(
      `Duplicated ${selectedUids.size} selected ${selectedUids.size === 1 ? "page" : "pages"}.`
    );
  };

  const handleDeleteSelected = () => {
    if (selectedUids.size === 0) return;
    try {
      const next = deleteOrganizePages(pages, selectedUids);
      setPages(next);
      setSelectedUids(new Set());
      setResult(null);
      setStatus("idle");
      setStatusMessage(
        `Removed selected pages. ${next.length} ${next.length === 1 ? "page" : "pages"} remaining.`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Cannot delete all pages."));
    }
  };

  const handleReverseOrder = () => {
    if (pages.length <= 1) return;
    const next = reverseOrganizePages(pages);
    setPages(next);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setStatusMessage("Reversed page order.");
  };

  const handleReverseSelected = () => {
    if (selectedUids.size <= 1) return;
    const next = reverseSelectedPages(pages, selectedUids);
    setPages(next);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setStatusMessage(
      `Reversed ${selectedUids.size} selected ${selectedUids.size === 1 ? "page" : "pages"}.`
    );
  };

  const handleInsertBlankPages = (positions: number[]) => {
    if (pages.length === 0) return;
    if (insertCount < 1) return;
    const dimensions = PAGE_SIZES[pageSize];
    const next = insertBlankPagesCore(pages, positions, dimensions);
    setPages(next);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setInsertCount(1);
    setStatusMessage(
      `Inserted ${positions.length} blank ${positions.length === 1 ? "page" : "pages"}.`
    );
  };

  const handleInsertBlankBeforeSelected = () => {
    if (selectedUids.size === 0) return;
    setShowBlankMenu(false);
    const dimensions = PAGE_SIZES[pageSize];
    const next = insertBlankPagesAtSelection(
      pages,
      selectedUids,
      true,
      insertCount,
      dimensions
    );
    setPages(next);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setInsertCount(1);
    setStatusMessage(
      `Inserted ${insertCount} blank ${insertCount === 1 ? "page" : "pages"} before selected pages.`
    );
  };

  const handleInsertBlankAfterSelected = () => {
    if (selectedUids.size === 0) return;
    setShowBlankMenu(false);
    const dimensions = PAGE_SIZES[pageSize];
    const next = insertBlankPagesAtSelection(
      pages,
      selectedUids,
      false,
      insertCount,
      dimensions
    );
    setPages(next);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setInsertCount(1);
    setStatusMessage(
      `Inserted ${insertCount} blank ${insertCount === 1 ? "page" : "pages"} after selected pages.`
    );
  };

  const handleInsertBlankAtEnd = () => {
    setShowBlankMenu(false);
    const dimensions = PAGE_SIZES[pageSize];
    const next = insertBlankPagesAtEnd(pages, insertCount, dimensions);
    setPages(next);
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setInsertCount(1);
    setStatusMessage(
      `Inserted ${insertCount} blank ${insertCount === 1 ? "page" : "pages"} at the end.`
    );
  };

  const handleResetOrder = () => {
    if (initialPageCount < 1) return;
    setPages(createInitialOrganizePages(initialPageCount));
    setSelectedUids(new Set());
    setResult(null);
    setStatus("idle");
    setStatusMessage("Reset pages to original PDF order.");
  };

  const handleExport = async () => {
    if (!activeFile || pages.length === 0) return;
    setStatus("processing");
    setStatusMessage("Building organized PDF locally in your browser...");
    setResult(null);

    try {
      const exported = await organizePdfFile(activeFile, pages);
      setResult(exported);
      setStatus("success");
      setStatusMessage(
        `Organized PDF ready: ${exported.filename} (${formatFileSize(exported.blob.size)}, ${pages.length} ${pages.length === 1 ? "page" : "pages"}).`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Failed to organize PDF."));
    }
  };

  const isProcessing = status === "processing";
  const allSelected = pages.length > 0 && selectedUids.size === pages.length;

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
          {pages.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={allSelected ? handleDeselectAll : handleSelectAll}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                >
                  {allSelected ? (
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{allSelected ? "Deselect All" : "Select All"}</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessing || selectedUids.size === 0}
                  onClick={handleRotateSelected}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Rotate 90°</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessing || selectedUids.size === 0}
                  onClick={handleDuplicateSelected}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Duplicate</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessing || pages.length === 1}
                  onClick={handleReverseOrder}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reverse</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessing || selectedUids.size === 0}
                  onClick={handleReverseSelected}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reverse Selected</span>
                </button>

                <div className="relative">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => setShowBlankMenu(!showBlankMenu)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                  >
                    <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Insert Blank</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        showBlankMenu ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {showBlankMenu && (
                    <div className="absolute top-full left-0 z-50 mb-2 w-48 rounded-lg border border-border bg-card p-2 shadow-lg">
                      <div className="space-y-2">
                        <select
                          value={pageSize}
                          onChange={(e) =>
                            setPageSize(e.target.value as PageSizeKey)
                          }
                          className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
                          aria-label="Page size"
                        >
                          {Object.entries(PAGE_SIZES).map(([key, dims]) => (
                            <option key={key} value={key}>
                              {key} ({dims[0]}×{dims[1]}pt)
                            </option>
                          ))}
                        </select>

                        <select
                          value={insertCount}
                          onChange={(e) =>
                            setInsertCount(
                              Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1))
                            )
                          }
                          disabled={isProcessing}
                          className="w-full rounded border border-border bg-background text-center text-xs"
                          aria-label="Number of blank pages"
                        >
                          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>

                        {selectedUids.size > 0 ? (
                          <>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={handleInsertBlankBeforeSelected}
                              className="w-full rounded border border-border bg-card px-2 py-1 text-left text-xs font-medium text-foreground hover:bg-secondary"
                            >
                              Before Selected
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={handleInsertBlankAfterSelected}
                              className="w-full rounded border border-border bg-card px-2 py-1 text-left text-xs font-medium text-foreground hover:bg-secondary"
                            >
                              After Selected
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleInsertBlankPages([0])}
                            className="w-full rounded border border-border bg-card px-2 py-1 text-left text-xs font-medium text-foreground hover:bg-secondary"
                          >
                            At Beginning
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={handleInsertBlankAtEnd}
                          className="w-full rounded border border-border bg-card px-2 py-1 text-left text-xs font-medium text-foreground hover:bg-secondary"
                        >
                          At End
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isProcessing || selectedUids.size === 0}
                  onClick={handleDeleteSelected}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-destructive/30 bg-card px-3 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {selectedUids.size} selected • {pages.length} total
                </span>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleResetOrder}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Order</span>
                </button>
              </div>
            </div>
          )}

          <PdfThumbnailGrid
            file={activeFile}
            items={pages}
            selectedUids={selectedUids}
            onToggleSelect={handleToggleSelect}
            onReorder={handleReorder}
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
          disabled={isProcessing || pages.length === 0}
          onClick={handleExport}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Exporting PDF...</span>
            </>
          ) : (
            <span>Export Organized PDF</span>
          )}
        </button>

        {result && (
          <DownloadButton result={result} label="Download Organized PDF" />
        )}
      </div>
    </section>
  );
}
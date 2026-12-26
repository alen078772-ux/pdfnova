"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, GripVertical, Loader2, RotateCw } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { cn } from "@/lib/utils";

export interface PdfThumbnailItem {
  readonly uid: string;
  readonly sourceIndex: number;
  readonly originalPageNumber: number;
  readonly rotationDelta?: 0 | 90 | 180 | 270;
  readonly dimensions?: readonly [number, number];
}

interface PdfThumbnailGridProps {
  readonly file: File;
  readonly items: readonly PdfThumbnailItem[];
  readonly selectedUids: ReadonlySet<string>;
  readonly onToggleSelect: (uid: string) => void;
  readonly onReorder?: (fromIndex: number, toIndex: number) => void;
  readonly onDocumentLoaded?: (pageCount: number) => void;
  readonly onDocumentError?: (message: string) => void;
  readonly disabled?: boolean;
}

const THUMBNAIL_SCALE = 0.35;

/**
 * Reusable lazy-rendering PDF page thumbnail grid using local pdfjs-dist worker.
 * Supports multi-selection, drag-and-drop reordering, and keyboard navigation.
 */
export function PdfThumbnailGrid({
  file,
  items,
  selectedUids,
  onToggleSelect,
  onReorder,
  onDocumentLoaded,
  onDocumentError,
  disabled = false,
}: PdfThumbnailGridProps) {
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [pageErrors, setPageErrors] = useState<Record<number, string>>({});
  const [docError, setDocError] = useState<string | null>(null);
  const [isLoadingDoc, setIsLoadingDoc] = useState<boolean>(true);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const renderedSetRef = useRef<Set<number>>(new Set());
  const inFlightSetRef = useRef<Set<number>>(new Set());
  const onLoadedRef = useRef(onDocumentLoaded);
  const onErrorRef = useRef(onDocumentError);
  onLoadedRef.current = onDocumentLoaded;
  onErrorRef.current = onDocumentError;

  // Load PDF.js document once per File and destroy cleanly on unmount/change
  useEffect(() => {
    let cancelled = false;
    let loadingTask: { destroy: () => Promise<void>; promise: Promise<PDFDocumentProxy> } | null =
      null;

    setThumbnails({});
    setPageErrors({});
    setDocError(null);
    setIsLoadingDoc(true);
    renderedSetRef.current.clear();
    inFlightSetRef.current.clear();

    async function load() {
      try {
        const pdfjs = await getPdfJs();
        const buffer = await file.arrayBuffer();
        if (cancelled) return;

        loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        pdfDocRef.current = doc;
        setIsLoadingDoc(false);
        onLoadedRef.current?.(doc.numPages);
      } catch (error) {
        if (cancelled) return;
        const msg = getErrorMessage(
          error,
          `Could not preview "${file.name}". It may be encrypted or corrupted.`
        );
        setDocError(msg);
        setIsLoadingDoc(false);
        onErrorRef.current?.(msg);
      }
    }

    void load();

    return () => {
      cancelled = true;
      const activeDoc = pdfDocRef.current;
      pdfDocRef.current = null;
      if (activeDoc) {
        void activeDoc.cleanup().catch(() => {});
      }
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [file]);

  // Render visible / queued source page thumbnails with bounded concurrency
  useEffect(() => {
    if (isLoadingDoc || docError || !pdfDocRef.current) {
      return;
    }

    let cancelled = false;
    
    // Get unique source indices, excluding blank pages (sourceIndex === -1)
    const uniqueIndices = Array.from(
      new Set(items.map((item) => item.sourceIndex))
    ).filter((idx) => idx !== -1);
    
    // Mark blank pages as rendered (they don't need actual PDF rendering)
    const blankIndices = items
      .map((item, idx) => (item.sourceIndex === -1 ? idx : -1))
      .filter((idx) => idx >= 0);
    for (const idx of blankIndices) {
      renderedSetRef.current.add(-1 - idx); // Mark as rendered with negative index
    }
    
    const pending = uniqueIndices.filter(
      (idx) => !renderedSetRef.current.has(idx) && !inFlightSetRef.current.has(idx)
    );

    if (pending.length === 0) {
      return;
    }

    async function renderSourcePage(sourceIndex: number) {
      const doc = pdfDocRef.current;
      if (!doc || cancelled) return;
      inFlightSetRef.current.add(sourceIndex);

      try {
        const page = await doc.getPage(sourceIndex + 1);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: THUMBNAIL_SCALE });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Canvas context unavailable.");
        }

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        }).promise;
        page.cleanup();

        if (!cancelled) {
          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          canvas.width = 0;
          canvas.height = 0;
          renderedSetRef.current.add(sourceIndex);
          setThumbnails((prev) => ({ ...prev, [sourceIndex]: dataUrl }));
        }
      } catch (err) {
        if (!cancelled) {
          setPageErrors((prev) => ({
            ...prev,
            [sourceIndex]: getErrorMessage(err, "Preview failed"),
          }));
        }
      } finally {
        inFlightSetRef.current.delete(sourceIndex);
      }
    }

    async function runQueue() {
      const concurrency = 2;
      let cursor = 0;
      async function worker() {
        while (!cancelled && cursor < pending.length) {
          const nextIndex = pending[cursor];
          cursor += 1;
          await renderSourcePage(nextIndex);
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(concurrency, pending.length) }, () => worker())
      );
    }

    void runQueue();

    return () => {
      cancelled = true;
    };
  }, [items, isLoadingDoc, docError]);

  if (docError) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{docError}</span>
      </div>
    );
  }

  if (isLoadingDoc) {
    return (
      <div
        aria-busy="true"
        className="flex items-center justify-center gap-2 rounded-xl border border-border bg-background p-8 text-sm text-muted-foreground"
      >
        <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
        <span>Loading PDF pages locally...</span>
      </div>
    );
  }

  return (
    <div
      role="list"
      aria-label="PDF pages"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
    >
      {items.map((item, idx) => {
        const isSelected = selectedUids.has(item.uid);
        const isBlankPage = item.sourceIndex === -1;
        const thumbUrl = isBlankPage ? undefined : thumbnails[item.sourceIndex];
        const pageErr = isBlankPage ? undefined : pageErrors[item.sourceIndex];
        const rotation = item.rotationDelta ?? 0;

        return (
          <div
            key={item.uid}
            role="listitem"
            data-testid={`pdf-page-card-${idx + 1}`}
            draggable={!disabled && Boolean(onReorder)}
            onDragStart={() => {
              if (!disabled && onReorder) setDragIndex(idx);
            }}
            onDragOver={(e) => {
              if (!disabled && onReorder) {
                e.preventDefault();
                if (dragOverIndex !== idx) setDragOverIndex(idx);
              }
            }}
            onDragLeave={() => {
              if (dragOverIndex === idx) setDragOverIndex(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (!disabled && onReorder && dragIndex !== null && dragIndex !== idx) {
                onReorder(dragIndex, idx);
              }
              setDragIndex(null);
              setDragOverIndex(null);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setDragOverIndex(null);
            }}
            className={cn(
              "group relative flex flex-col rounded-xl border bg-card p-2 transition-all",
              isSelected
                ? "border-primary ring-2 ring-primary/40"
                : "border-border hover:border-primary/50",
              dragOverIndex === idx && dragIndex !== idx
                ? "border-dashed border-primary bg-primary/5"
                : "",
              dragIndex === idx ? "opacity-60" : ""
            )}
          >
            <div className="mb-1.5 flex items-center justify-between gap-1 text-xs">
              <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                {onReorder && (
                  <GripVertical
                    className="h-3.5 w-3.5 cursor-grab text-muted-foreground/70"
                    aria-hidden="true"
                  />
                )}
                <span>#{idx + 1}</span>
                {item.originalPageNumber !== idx + 1 && (
                  <span className="text-[10px] text-muted-foreground/80">
                    (p.{item.originalPageNumber})
                  </span>
                )}
                {isBlankPage && (
                  <span className="text-[10px] text-muted-foreground/60">
                    (blank)
                  </span>
                )}
              </span>

              <div className="flex items-center gap-1">
                {rotation !== 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                    <RotateCw className="h-2.5 w-2.5" aria-hidden="true" />
                    {rotation}°
                  </span>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={isSelected}
                  aria-label={`Select page ${idx + 1}${isBlankPage ? " (blank)" : ""}`}
                  onClick={() => onToggleSelect(item.uid)}
                  className={cn(
                    "inline-flex h-5 w-5 items-center justify-center rounded border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background text-transparent hover:border-primary"
                  )}
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => onToggleSelect(item.uid)}
              onKeyDown={(e) => {
                if (disabled || !onReorder) return;
                if (e.key === "ArrowLeft" && idx > 0) {
                  e.preventDefault();
                  onReorder(idx, idx - 1);
                } else if (e.key === "ArrowRight" && idx < items.length - 1) {
                  e.preventDefault();
                  onReorder(idx, idx + 1);
                }
              }}
              aria-label={`Page ${idx + 1}${isBlankPage ? " (blank page)" : ` (original page ${item.originalPageNumber})`}${
                isSelected ? ", selected" : ""
              }`}
              className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {pageErr ? (
                <span className="px-2 text-center text-[11px] text-destructive">
                  {pageErr}
                </span>
              ) : isBlankPage ? (
                // Blank page placeholder
                <div className="flex h-full w-full items-center justify-center rounded-lg border border-dashed border-border bg-background">
                  <span className="text-xs text-muted-foreground">Blank</span>
                </div>
              ) : thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={thumbUrl}
                  alt={`PDF page ${item.originalPageNumber}`}
                  style={{
                    transform: rotation !== 0 ? `rotate(${rotation}deg)` : undefined,
                  }}
                  className="max-h-full max-w-full object-contain transition-transform duration-150"
                />
              ) : (
                <Loader2
                  className="h-4 w-4 animate-spin text-muted-foreground"
                  aria-hidden="true"
                />
              )}
            </button>

            {onReorder && (
              <div className="mt-1.5 flex items-center justify-between gap-1">
                <button
                  type="button"
                  disabled={disabled || idx === 0}
                  onClick={() => onReorder(idx, idx - 1)}
                  aria-label={`Move page ${idx + 1} left`}
                  className="inline-flex h-7 flex-1 items-center justify-center rounded-md border border-border bg-background text-xs text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={disabled || idx === items.length - 1}
                  onClick={() => onReorder(idx, idx + 1)}
                  aria-label={`Move page ${idx + 1} right`}
                  className="inline-flex h-7 flex-1 items-center justify-center rounded-md border border-border bg-background text-xs text-muted-foreground hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Undo2,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import { pointerOffsetToNormalized } from "@/lib/processors/pdf/edit-pdf";
import {
  normalizeRedactionRect,
  redactPdfFile,
  sanitizeRedactionLabel,
  type RedactionFillStyle,
  type RedactionRegion,
} from "@/lib/processors/pdf/redact-pdf";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface RedactPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function RedactPdfWorkspace({
  toolName,
  uploadConfig,
}: RedactPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [pageCount, setPageCount] = useState(0);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [pagePreviewUrl, setPagePreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);

  const [regions, setRegions] = useState<RedactionRegion[]>([]);
  const [history, setHistory] = useState<RedactionRegion[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [fillStyle, setFillStyle] = useState<RedactionFillStyle>("black");
  const [labelText, setLabelText] = useState("REDACTED");
  const [clearMetadata, setClearMetadata] = useState(true);
  const [confirmedIrreversible, setConfirmedIrreversible] = useState(false);

  // Live rubber-band draw box
  const [draftBox, setDraftBox] = useState<{
    xNorm: number;
    yNorm: number;
    widthNorm: number;
    heightNorm: number;
  } | null>(null);

  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const idCounterRef = useRef(0);
  const drawOriginRef = useRef<{ xNorm: number; yNorm: number } | null>(null);
  const dragRef = useRef<{
    kind: "move" | "resize";
    id: string;
    startX: number;
    startY: number;
    orig: RedactionRegion;
    snapshot: RedactionRegion[];
  } | null>(null);
  // Track drag state for mouse event fallback (WebKit pointer event compatibility)
  const isDrawingRef = useRef(false);

  const currentPageRegions = useMemo(
    () => regions.filter((r) => r.pageIndex === currentPageIndex),
    [regions, currentPageIndex]
  );

  const affectedPagesSummary = useMemo(() => {
    const counts = new Map<number, number>();
    for (const r of regions) {
      counts.set(r.pageIndex, (counts.get(r.pageIndex) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  }, [regions]);

  const thumbItems = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, i) => ({
        uid: `redact-page-${i + 1}`,
        sourceIndex: i,
        originalPageNumber: i + 1,
      })),
    [pageCount]
  );

  // Inspect page count on PDF upload
  useEffect(() => {
    if (!pdfFile) return;

    const targetFile = pdfFile;
    let cancelled = false;
    let loadingTask: {
      destroy: () => Promise<void>;
      promise: Promise<import("pdfjs-dist").PDFDocumentProxy>;
    } | null = null;

    async function inspectPdf() {
      try {
        const pdfjs = await getPdfJs();
        if (cancelled) return;
        const buf = await targetFile.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        const count = doc.numPages;
        await doc.cleanup();
        await loadingTask.destroy();
        if (!cancelled) {
          setPageCount(count);
          setCurrentPageIndex(0);
          setPdfLoadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPageCount(0);
          setPagePreviewUrl(null);
          setPdfLoadError(
            getErrorMessage(err, "Could not open PDF for redaction.")
          );
        }
      }
    }

    void inspectPdf();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfFile]);

  // Render active page only
  useEffect(() => {
    if (!pdfFile || pageCount === 0) return;

    const targetFile = pdfFile;
    const targetPage = currentPageIndex;
    let cancelled = false;
    let loadingTask: {
      destroy: () => Promise<void>;
      promise: Promise<import("pdfjs-dist").PDFDocumentProxy>;
    } | null = null;

    async function renderPage() {
      try {
        const pdfjs = await getPdfJs();
        if (!cancelled) setPreviewLoading(true);
        const buf = await targetFile.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        const page = await doc.getPage(targetPage + 1);
        const baseViewport = page.getViewport({ scale: 1.0 });
        const scale = Math.min(1.6, Math.max(1.0, 920 / baseViewport.width));
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext("2d");
        let dataUrl: string | null = null;
        if (ctx) {
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          dataUrl = canvas.toDataURL("image/png");
        }
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
        await doc.cleanup();
        await loadingTask.destroy();

        if (!cancelled) {
          setPagePreviewUrl(dataUrl);
          setPdfLoadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPagePreviewUrl(null);
          setPdfLoadError(
            getErrorMessage(err, "Could not render PDF page preview.")
          );
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfFile, pageCount, currentPageIndex]);

  const handleFilesChange = useCallback((files: readonly SelectedFileItem[]) => {
    setSelectedFiles([...files]);
    setRegions([]);
    setHistory([]);
    setSelectedId(null);
    setDraftBox(null);
    setConfirmedIrreversible(false);
    setResult(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
    if (files.length === 0) {
      setPageCount(0);
      setCurrentPageIndex(0);
      setPagePreviewUrl(null);
      setPdfLoadError(null);
    }
  }, []);

  const pushHistory = useCallback((prev: RedactionRegion[]) => {
    setHistory((h) => [...h.slice(-24), prev]);
  }, []);

  const handleDeleteRegion = useCallback(
    (id: string) => {
      pushHistory(regions);
      setRegions((prev) => prev.filter((r) => r.id !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
      setResult(null);
    },
    [regions, pushHistory]
  );

  const handleUndo = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setRegions(previous);
    setResult(null);
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pdfFile || !pagePreviewUrl || !stageRef.current) return;
    // WebKit requires pointerId for setPointerCapture; if 0 or missing, skip capture
    // but the drag will still work via document-level event listeners (mouse events)
    if (e.pointerId) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // WebKit may throw if pointerId is 0 or capture fails - ignore
      }
    }
    const rect = stageRef.current.getBoundingClientRect();
    const pt = pointerOffsetToNormalized(e.clientX, e.clientY, rect);
    drawOriginRef.current = pt;
    isDrawingRef.current = true;
    setSelectedId(null);
    // Schedule draft box initialization after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates during
    // pointer events can race with render cycles and drag gesture recognition.
    void Promise.resolve().then(() => setDraftBox({
      xNorm: pt.xNorm,
      yNorm: pt.yNorm,
      widthNorm: 0.005,
      heightNorm: 0.005,
    }));
  };

  // Fallback mouse down handler for WebKit pointer event compatibility
  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pdfFile || !pagePreviewUrl || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const pt = pointerOffsetToNormalized(e.clientX, e.clientY, rect);
    drawOriginRef.current = pt;
    isDrawingRef.current = true;
    setSelectedId(null);
    // Schedule draft box initialization after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates during
    // mouse events can race with render cycles and drag gesture recognition.
    void Promise.resolve().then(() => setDraftBox({
      xNorm: pt.xNorm,
      yNorm: pt.yNorm,
      widthNorm: 0.005,
      heightNorm: 0.005,
    }));
  };

  // Fallback mouse move handler for WebKit pointer event compatibility
  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawingRef.current || !drawOriginRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const pt = pointerOffsetToNormalized(e.clientX, e.clientY, rect);
    const ox = drawOriginRef.current.xNorm;
    const oy = drawOriginRef.current.yNorm;
    // Schedule draft box update after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates during
    // mouse drag can race with render cycles and cause timing issues.
    void Promise.resolve().then(() => setDraftBox({
      xNorm: Math.min(ox, pt.xNorm),
      yNorm: Math.min(oy, pt.yNorm),
      widthNorm: Math.abs(pt.xNorm - ox),
      heightNorm: Math.abs(pt.yNorm - oy),
    }));
  };

  // Fallback mouse up handler for WebKit pointer event compatibility
  const handleStageMouseUp = () => {
    if (!drawOriginRef.current) return;
    drawOriginRef.current = null;
    isDrawingRef.current = false;
    // Schedule region finalization after a microtask to allow state sync,
    // especially important on WebKit where synchronous state updates during
    // mouse up can race with render cycles and cause drag gesture timing issues.
    void Promise.resolve().then(() => {
      if (
        draftBox &&
        draftBox.widthNorm >= 0.015 &&
        draftBox.heightNorm >= 0.01
      ) {
        idCounterRef.current += 1;
        const newRegion: RedactionRegion = {
          id: `red-${idCounterRef.current}`,
          pageIndex: currentPageIndex,
          ...normalizeRedactionRect(draftBox),
          fill: fillStyle,
          label: sanitizeRedactionLabel(labelText),
        };
        pushHistory(regions);
        setRegions((prev) => [...prev, newRegion]);
        setSelectedId(newRegion.id);
        setResult(null);
      }
      setDraftBox(null);
    });
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();

    if (drawOriginRef.current) {
      const pt = pointerOffsetToNormalized(e.clientX, e.clientY, rect);
      const ox = drawOriginRef.current.xNorm;
      const oy = drawOriginRef.current.yNorm;
      // Schedule draft box update after a microtask to allow state sync,
      // especially important on WebKit where synchronous state updates during
      // pointer drag can race with render cycles and cause timing issues.
      void Promise.resolve().then(() => setDraftBox({
        xNorm: Math.min(ox, pt.xNorm),
        yNorm: Math.min(oy, pt.yNorm),
        widthNorm: Math.abs(pt.xNorm - ox),
        heightNorm: Math.abs(pt.yNorm - oy),
      }));
      return;
    }

    const drag = dragRef.current;
    if (!drag || rect.width <= 0 || rect.height <= 0) return;
    const dxNorm = (e.clientX - drag.startX) / rect.width;
    const dyNorm = (e.clientY - drag.startY) / rect.height;

    setRegions((prev) =>
      prev.map((item) => {
        if (item.id !== drag.id) return item;
        if (drag.kind === "move") {
          return {
            ...item,
            ...normalizeRedactionRect({
              xNorm: drag.orig.xNorm + dxNorm,
              yNorm: drag.orig.yNorm + dyNorm,
              widthNorm: drag.orig.widthNorm,
              heightNorm: drag.orig.heightNorm,
            }),
          };
        }
        return {
          ...item,
          ...normalizeRedactionRect({
            xNorm: drag.orig.xNorm,
            yNorm: drag.orig.yNorm,
            widthNorm: Math.max(0.02, drag.orig.widthNorm + dxNorm),
            heightNorm: Math.max(0.015, drag.orig.heightNorm + dyNorm),
          }),
        };
      })
    );
  };

  const handleStagePointerUp = () => {
    if (drawOriginRef.current) {
      drawOriginRef.current = null;
      if (
        draftBox &&
        draftBox.widthNorm >= 0.015 &&
        draftBox.heightNorm >= 0.01
      ) {
        idCounterRef.current += 1;
        const newRegion: RedactionRegion = {
          id: `red-${idCounterRef.current}`,
          pageIndex: currentPageIndex,
          ...normalizeRedactionRect(draftBox),
          fill: fillStyle,
          label: sanitizeRedactionLabel(labelText),
        };
        pushHistory(regions);
        setRegions((prev) => [...prev, newRegion]);
        setSelectedId(newRegion.id);
        setResult(null);
      }
      setDraftBox(null);
      return;
    }

    if (dragRef.current) {
      const drag = dragRef.current;
      dragRef.current = null;
      pushHistory(drag.snapshot);
      setResult(null);
    }
  };

  const startRegionInteraction = (
    e: ReactPointerEvent<HTMLDivElement>,
    region: RedactionRegion,
    kind: "move" | "resize"
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedId(region.id);
    dragRef.current = {
      kind,
      id: region.id,
      startX: e.clientX,
      startY: e.clientY,
      orig: region,
      snapshot: regions,
    };
  };

  const handleRegionKeyDown = (
    e: ReactKeyboardEvent<HTMLDivElement>,
    region: RedactionRegion
  ) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      handleDeleteRegion(region.id);
      return;
    }
    const step = e.shiftKey ? 0.03 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    if (e.key === "ArrowRight") dx = step;
    if (e.key === "ArrowUp") dy = -step;
    if (e.key === "ArrowDown") dy = step;
    if (dx !== 0 || dy !== 0) {
      e.preventDefault();
      setRegions((prev) =>
        prev.map((r) =>
          r.id === region.id
            ? {
                ...r,
                ...normalizeRedactionRect({
                  xNorm: r.xNorm + dx,
                  yNorm: r.yNorm + dy,
                  widthNorm: r.widthNorm,
                  heightNorm: r.heightNorm,
                }),
              }
            : r
        )
      );
      setResult(null);
    }
  };

  const handleApplyRedaction = async () => {
    if (!pdfFile || regions.length === 0 || !confirmedIrreversible) return;

    setProcessingState("processing");
    setStatusMessage(
      "Rasterizing affected pages, burning redactions into pixel data, and rebuilding PDF..."
    );
    setResult(null);

    try {
      const output = await redactPdfFile(pdfFile, {
        regions,
        clearMetadata,
      });

      // Reopen output with pdfjs-dist to verify the reconstructed PDF is readable
      const pdfjs = await getPdfJs();
      const outBytes = new Uint8Array(await output.blob.arrayBuffer());
      const verifyTask = pdfjs.getDocument({ data: outBytes });
      const verifyDoc = await verifyTask.promise;
      const verifiedPages = verifyDoc.numPages;
      await verifyDoc.cleanup();
      await verifyTask.destroy();

      if (verifiedPages !== pageCount) {
        throw new Error("Redacted PDF page count verification failed.");
      }

      setResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Redacted PDF verified (${formatFileSize(output.blob.size)}). Permanently flattened ${affectedPagesSummary.length} affected page${affectedPagesSummary.length === 1 ? "" : "s"}.`
      );
    } catch (err) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(err, "Could not complete secure redaction.")
      );
    }
  };

  return (
    <div aria-label={`${toolName} workspace`} className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              1. Upload PDF to Redact
            </h2>
            <p className="text-xs text-muted-foreground">
              100% browser-side redaction. Files are never uploaded to any server or stored in localStorage.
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

        {pdfLoadError && (
          <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {pdfLoadError}
          </p>
        )}
      </div>

      {/* Main Redaction Editor */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Redaction Settings & Review */}
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              2. Redaction Controls
            </h2>
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Undo
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <span className="mb-1.5 block text-xs font-medium text-foreground">
                Redaction Fill
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "black", label: "Black Fill" },
                    { id: "white", label: "White Fill" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFillStyle(opt.id)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                      fillStyle === opt.id
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-foreground hover:bg-muted"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block text-xs font-medium text-foreground">
              Optional Box Label (max 32 chars)
              <input
                type="text"
                maxLength={32}
                value={labelText}
                onChange={(e) => setLabelText(e.target.value)}
                placeholder="REDACTED"
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground"
              />
            </label>

            <label className="flex items-start gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={clearMetadata}
                onChange={(e) => setClearMetadata(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Strip source PDF metadata (Title, Author, Subject, Keywords)
              </span>
            </label>
          </div>

          {/* Pending Regions Summary */}
          <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                Pending Regions ({regions.length})
              </span>
              {regions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    pushHistory(regions);
                    setRegions([]);
                    setSelectedId(null);
                    setResult(null);
                  }}
                  className="text-xs font-medium text-destructive hover:underline"
                >
                  Clear All
                </button>
              )}
            </div>

            {affectedPagesSummary.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Drag across any sensitive text or area on the PDF preview to mark a redaction region.
              </p>
            ) : (
              <ul className="space-y-1 text-xs">
                {affectedPagesSummary.map(([pgIdx, count]) => (
                  <li
                    key={pgIdx}
                    className="flex items-center justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => setCurrentPageIndex(pgIdx)}
                      className="text-primary hover:underline"
                    >
                      Page {pgIdx + 1}
                    </button>
                    <span className="text-muted-foreground">
                      {count} region{count === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Security Disclosure */}
          <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>How Secure Redaction Works</span>
            </div>
            <p>
              Affected pages are rasterized (~144 DPI), redaction boxes are permanently burned into pixel data, and a fresh PDF is rebuilt with zero original text, vectors, links, or form fields on redacted pages. Unaffected pages are preserved.
            </p>
          </div>

          {/* Irreversible Confirmation */}
          <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/20 p-3 text-xs text-foreground">
            <input
              type="checkbox"
              checked={confirmedIrreversible}
              onChange={(e) => setConfirmedIrreversible(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I have reviewed the selected pages and understand affected pages will be permanently flattened into images.
            </span>
          </label>
        </div>

        {/* Right: Interactive PDF Stage */}
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                3. Select Regions on Page ({currentPageRegions.length} on page)
              </h2>
              <p className="text-xs text-muted-foreground">
                Click and drag on the page to draw a redaction box. Drag boxes to move or resize.
              </p>
            </div>

            {pageCount > 1 && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={currentPageIndex === 0}
                  onClick={() =>
                    setCurrentPageIndex((p) => Math.max(0, p - 1))
                  }
                  className="p-0.5 disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="px-1.5 font-medium">
                  Page {currentPageIndex + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={currentPageIndex >= pageCount - 1}
                  onClick={() =>
                    setCurrentPageIndex((p) => Math.min(pageCount - 1, p + 1))
                  }
                  className="p-0.5 disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="flex min-h-[400px] items-center justify-center rounded-xl border border-border bg-muted/30 p-3">
            {!pdfFile ? (
              <p className="text-sm text-muted-foreground">
                Upload a PDF above to preview pages and mark redaction regions.
              </p>
            ) : previewLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2
                  className="h-4 w-4 animate-spin"
                  aria-hidden="true"
                />
                Rendering page {currentPageIndex + 1}...
              </div>
            ) : pagePreviewUrl ? (
              <div
                ref={stageRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onMouseDown={handleStageMouseDown}
                onMouseMove={handleStageMouseMove}
                onMouseUp={handleStageMouseUp}
                className="relative inline-block max-w-full cursor-crosshair select-none touch-none shadow-md"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={pagePreviewUrl}
                  alt={`PDF page ${currentPageIndex + 1}`}
                  draggable={false}
                  className="block max-h-[560px] w-auto max-w-full rounded border border-border bg-white"
                />

                {currentPageRegions.map((region) => {
                  const isSelected = selectedId === region.id;
                  const isWhite = region.fill === "white";
                  return (
                    <div
                      key={region.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Redaction region on page ${region.pageIndex + 1}`}
                      onPointerDown={(e) =>
                        startRegionInteraction(e, region, "move")
                      }
                      onKeyDown={(e) => handleRegionKeyDown(e, region)}
                      style={{
                        left: `${region.xNorm * 100}%`,
                        top: `${region.yNorm * 100}%`,
                        width: `${region.widthNorm * 100}%`,
                        height: `${region.heightNorm * 100}%`,
                      }}
                      className={cn(
                        "absolute flex cursor-move touch-none items-center justify-center border-2 text-[10px] font-bold tracking-wide",
                        isWhite
                          ? "border-slate-500 bg-white/95 text-slate-900"
                          : "border-red-500 bg-black/85 text-white",
                        isSelected && "ring-2 ring-primary"
                      )}
                    >
                      {region.label && (
                        <span className="pointer-events-none truncate px-1">
                          {region.label}
                        </span>
                      )}

                      <button
                        type="button"
                        aria-label="Delete redaction region"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteRegion(region.id);
                        }}
                        className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-xs"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>

                      <div
                        role="slider"
                        aria-label="Resize redaction region"
                        aria-valuenow={Math.round(region.widthNorm * 100)}
                        tabIndex={-1}
                        onPointerDown={(e) =>
                          startRegionInteraction(e, region, "resize")
                        }
                        className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-primary bg-background shadow-xs"
                      />
                    </div>
                  );
                })}

                {draftBox && (
                  <div
                    style={{
                      left: `${draftBox.xNorm * 100}%`,
                      top: `${draftBox.yNorm * 100}%`,
                      width: `${draftBox.widthNorm * 100}%`,
                      height: `${draftBox.heightNorm * 100}%`,
                    }}
                    className="pointer-events-none absolute border-2 border-dashed border-red-500 bg-red-500/20"
                  />
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Unable to render page preview.
              </p>
            )}
          </div>

          {pdfFile && pageCount > 1 && (
            <PdfThumbnailGrid
              file={pdfFile}
              items={thumbItems}
              selectedUids={new Set([`redact-page-${currentPageIndex + 1}`])}
              onToggleSelect={(uid) => {
                const num = Number(uid.replace("redact-page-", ""));
                if (Number.isInteger(num) && num >= 1 && num <= pageCount) {
                  setCurrentPageIndex(num - 1);
                }
              }}
            />
          )}

          {/* Export Footer */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>
                  Original content on affected pages is permanently removed via rasterized reconstruction.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleApplyRedaction()}
                  disabled={
                    !pdfFile ||
                    regions.length === 0 ||
                    !confirmedIrreversible ||
                    processingState === "processing"
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-destructive px-5 py-2.5 text-sm font-semibold text-destructive-foreground shadow-xs transition-colors hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {processingState === "processing" ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  )}
                  Apply Permanent Redaction
                </button>
                {result && (
                  <DownloadButton
                    result={result}
                    label="Download Redacted PDF"
                  />
                )}
              </div>
            </div>

            {!confirmedIrreversible && regions.length > 0 && (
              <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Confirm the irreversible redaction checkbox on the left to enable export.
              </p>
            )}

            {statusMessage && (
              <ProcessingStatus
                state={processingState}
                message={statusMessage}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


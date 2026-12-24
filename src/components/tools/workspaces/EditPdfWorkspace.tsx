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
  ChevronLeft,
  ChevronRight,
  Circle,
  Eraser,
  Highlighter,
  ImagePlus,
  Loader2,
  MousePointer2,
  PenLine,
  Redo2,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  EDIT_FONT_CSS,
  editPdfFile,
  moveAnnotation,
  pointerOffsetToNormalized,
  pushHistoryState,
  redoHistoryState,
  resizeAnnotation,
  undoHistoryState,
  validateAnnotationImageFile,
  type EditFontFamily,
  type FreehandAnnotation,
  type HistoryState,
  type NormalizedPoint,
  type PdfAnnotation,
} from "@/lib/processors/pdf/edit-pdf";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface EditPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

type ActiveToolMode =
  | "select"
  | "text"
  | "rectangle"
  | "ellipse"
  | "highlight"
  | "freehand"
  | "whiteout";

const INITIAL_HISTORY: HistoryState<PdfAnnotation[]> = {
  past: [],
  present: [],
  future: [],
};

const COLOR_PRESETS = [
  "#0f172a",
  "#dc2626",
  "#2563eb",
  "#16a34a",
  "#ca8a04",
] as const;

const HIGHLIGHT_PRESETS = ["#fde047", "#86efac", "#93c5fd", "#f9a8d4"] as const;

export function EditPdfWorkspace({
  toolName,
  uploadConfig,
}: EditPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [pageCount, setPageCount] = useState(0);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [pagePreviewUrl, setPagePreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);

  const [toolMode, setToolMode] = useState<ActiveToolMode>("select");
  const [history, setHistory] =
    useState<HistoryState<PdfAnnotation[]>>(INITIAL_HISTORY);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [imagePreviews, setImagePreviews] = useState<Record<string, string>>(
    {}
  );
  const [toolError, setToolError] = useState<string | null>(null);

  // Default style settings for new annotations
  const [defaultColor, setDefaultColor] = useState<string>(COLOR_PRESETS[0]);
  const [defaultFillColor, setDefaultFillColor] = useState<string | null>(null);
  const [defaultHighlightColor, setDefaultHighlightColor] = useState<string>(
    HIGHLIGHT_PRESETS[0]
  );
  const [defaultFontSize, setDefaultFontSize] = useState(16);
  const [defaultFontFamily, setDefaultFontFamily] =
    useState<EditFontFamily>("sans");
  const [defaultStrokeWidth, setDefaultStrokeWidth] = useState(3);
  const [defaultOpacity, setDefaultOpacity] = useState(0.35);

  // Freehand live stroke
  const [activeStrokePoints, setActiveStrokePoints] = useState<
    NormalizedPoint[] | null
  >(null);

  // Export state
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const idCounterRef = useRef(0);
  const dragRef = useRef<{
    kind: "move" | "resize";
    id: string;
    startX: number;
    startY: number;
    snapshot: PdfAnnotation[];
    origItem: PdfAnnotation;
  } | null>(null);

  const annotations = history.present;
  const selectedAnnotation = useMemo(
    () => annotations.find((a) => a.id === selectedId) ?? null,
    [annotations, selectedId]
  );

  const currentPageAnnotations = useMemo(
    () => annotations.filter((a) => a.pageIndex === currentPageIndex),
    [annotations, currentPageIndex]
  );

  const thumbItems = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, i) => ({
        uid: `edit-page-${i + 1}`,
        sourceIndex: i,
        originalPageNumber: i + 1,
      })),
    [pageCount]
  );

  // Inspect PDF page count on upload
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
            getErrorMessage(err, "Could not inspect PDF document.")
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
    setHistory(INITIAL_HISTORY);
    setSelectedId(null);
    setImagePreviews({});
    setToolError(null);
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

  const commitAnnotations = useCallback((next: PdfAnnotation[]) => {
    setHistory((h) => pushHistoryState(h, next));
    setResult(null);
  }, []);

  const updateAnnotationInPlace = useCallback(
    (id: string, updater: (item: PdfAnnotation) => PdfAnnotation) => {
      setHistory((h) => ({
        ...h,
        present: h.present.map((item) => (item.id === id ? updater(item) : item)),
      }));
      setResult(null);
    },
    []
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      commitAnnotations(annotations.filter((a) => a.id !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [annotations, commitAnnotations]
  );

  const handleUndo = () => {
    setHistory((h) => undoHistoryState(h));
    setResult(null);
  };

  const handleRedo = () => {
    setHistory((h) => redoHistoryState(h));
    setResult(null);
  };

  const createAnnotationAtPoint = useCallback(
    (pt: NormalizedPoint) => {
      idCounterRef.current += 1;
      const id = `ann-${idCounterRef.current}`;
      let nextItem: PdfAnnotation | null = null;

      if (toolMode === "text") {
        nextItem = {
          id,
          type: "text",
          pageIndex: currentPageIndex,
          xNorm: Math.min(0.75, pt.xNorm),
          yNorm: Math.min(0.88, pt.yNorm),
          widthNorm: 0.25,
          heightNorm: 0.09,
          text: "Double-click or edit text",
          fontSize: defaultFontSize,
          color: defaultColor,
          fontFamily: defaultFontFamily,
        };
      } else if (toolMode === "rectangle" || toolMode === "ellipse") {
        nextItem = {
          id,
          type: "shape",
          shapeKind: toolMode,
          pageIndex: currentPageIndex,
          xNorm: Math.min(0.78, pt.xNorm),
          yNorm: Math.min(0.82, pt.yNorm),
          widthNorm: 0.22,
          heightNorm: 0.14,
          strokeColor: defaultColor,
          fillColor: defaultFillColor,
          strokeWidth: defaultStrokeWidth,
          opacity: 1,
        };
      } else if (toolMode === "highlight") {
        nextItem = {
          id,
          type: "highlight",
          pageIndex: currentPageIndex,
          xNorm: Math.min(0.72, pt.xNorm),
          yNorm: Math.min(0.92, pt.yNorm),
          widthNorm: 0.28,
          heightNorm: 0.045,
          color: defaultHighlightColor,
          opacity: defaultOpacity,
        };
      } else if (toolMode === "whiteout") {
        nextItem = {
          id,
          type: "whiteout",
          pageIndex: currentPageIndex,
          xNorm: Math.min(0.75, pt.xNorm),
          yNorm: Math.min(0.9, pt.yNorm),
          widthNorm: 0.24,
          heightNorm: 0.06,
        };
      }

      if (nextItem) {
        commitAnnotations([...annotations, nextItem]);
        setSelectedId(id);
        setToolMode("select");
      }
    },
    [
      annotations,
      commitAnnotations,
      currentPageIndex,
      defaultColor,
      defaultFillColor,
      defaultFontFamily,
      defaultFontSize,
      defaultHighlightColor,
      defaultOpacity,
      defaultStrokeWidth,
      toolMode,
    ]
  );

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pdfFile || !pagePreviewUrl || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const pt = pointerOffsetToNormalized(e.clientX, e.clientY, rect);

    if (toolMode === "freehand") {
      // Use setPointerCapture for consistent pointer tracking across browsers.
      // WebKit may not fire subsequent pointer events without explicit capture.
      e.currentTarget.setPointerCapture(e.pointerId);
      setActiveStrokePoints([pt]);
      return;
    }

    if (toolMode === "select") {
      setSelectedId(null);
      return;
    }

    createAnnotationAtPoint(pt);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();

    if (toolMode === "freehand" && activeStrokePoints) {
      const pt = pointerOffsetToNormalized(e.clientX, e.clientY, rect);
      setActiveStrokePoints((prev) => (prev ? [...prev, pt] : [pt]));
      return;
    }

    const drag = dragRef.current;
    if (!drag || rect.width <= 0 || rect.height <= 0) return;
    const dxNorm = (e.clientX - drag.startX) / rect.width;
    const dyNorm = (e.clientY - drag.startY) / rect.height;

    if (drag.kind === "move") {
      // Microtask delay to allow state sync, particularly important on WebKit
      // where synchronous state updates can race with render cycles.
      void Promise.resolve().then(() =>
        updateAnnotationInPlace(drag.id, () =>
          moveAnnotation(drag.origItem, dxNorm, dyNorm)
        )
      );
    } else if (drag.origItem.type !== "freehand") {
      const orig = drag.origItem;
      void Promise.resolve().then(() =>
        updateAnnotationInPlace(drag.id, () =>
          resizeAnnotation(orig, orig.widthNorm + dxNorm, orig.heightNorm + dyNorm)
        )
      );
    }
  };

  const handleStagePointerUp = () => {
    if (toolMode === "freehand" && activeStrokePoints) {
      const id = `free-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const stroke: FreehandAnnotation = {
        id,
        type: "freehand",
        pageIndex: currentPageIndex,
        points: activeStrokePoints,
        color: defaultColor,
        strokeWidth: defaultStrokeWidth,
        opacity: 1,
      };
      commitAnnotations([...annotations, stroke]);
      setSelectedId(id);
      setActiveStrokePoints(null);
      return;
    }

    if (dragRef.current) {
      const drag = dragRef.current;
      dragRef.current = null;
      setHistory((h) => ({
        past: [...h.past.slice(-29), drag.snapshot],
        present: h.present,
        future: [],
      }));
    }
  };

  const startBoxInteraction = (
    e: ReactPointerEvent<HTMLDivElement>,
    item: PdfAnnotation,
    kind: "move" | "resize"
  ) => {
    if (toolMode === "freehand") return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedId(item.id);
    dragRef.current = {
      kind,
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      snapshot: annotations,
      origItem: item,
    };
  };

  const handleOverlayKeyDown = (
    e: ReactKeyboardEvent<HTMLDivElement>,
    item: PdfAnnotation
  ) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      handleDeleteAnnotation(item.id);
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
      updateAnnotationInPlace(item.id, (cur) => moveAnnotation(cur, dx, dy));
    }
  };

  const handleInsertImageFile = async (file: File | undefined) => {
    if (!file || !pdfFile || pageCount === 0) return;
    setToolError(null);
    try {
      const { bytes, format } = await validateAnnotationImageFile(file);
      const blob = new Blob([bytes.slice().buffer], {
        type: format === "png" ? "image/png" : "image/jpeg",
      });
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const aspect =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? img.naturalWidth / img.naturalHeight
            : 1.5;
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        let dataUrl = "";
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          dataUrl = canvas.toDataURL(
            format === "png" ? "image/png" : "image/jpeg"
          );
        }
        canvas.width = 0;
        canvas.height = 0;
        URL.revokeObjectURL(objUrl);

        const id = `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const wNorm = 0.28;
        const hNorm = Math.max(0.06, Math.min(0.45, wNorm / aspect));
        const newImgAnn: PdfAnnotation = {
          id,
          type: "image",
          pageIndex: currentPageIndex,
          xNorm: 0.35,
          yNorm: 0.35,
          widthNorm: wNorm,
          heightNorm: hNorm,
          imageBytes: bytes,
          format,
          opacity: 1,
        };
        setImagePreviews((prev) => ({ ...prev, [id]: dataUrl }));
        commitAnnotations([...annotations, newImgAnn]);
        setSelectedId(id);
        setToolMode("select");
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        setToolError(`"${file.name}" could not be decoded as a valid image.`);
      };
      img.src = objUrl;
    } catch (err) {
      setToolError(getErrorMessage(err, "Could not insert image."));
    }
  };

  const handleExportPdf = async () => {
    if (!pdfFile) return;
    if (annotations.length === 0) {
      setProcessingState("error");
      setStatusMessage("Add at least one annotation before exporting.");
      return;
    }

    setProcessingState("processing");
    setStatusMessage("Flattening annotations into PDF locally...");
    setResult(null);

    try {
      const output = await editPdfFile(pdfFile, { annotations });
      setResult(output);
      setProcessingState("success");
      setStatusMessage(
        `Edited PDF ready (${formatFileSize(output.blob.size)}). Applied ${annotations.length} annotation${annotations.length === 1 ? "" : "s"}.`
      );
    } catch (err) {
      setProcessingState("error");
      setStatusMessage(getErrorMessage(err, "Could not export edited PDF."));
    }
  };

  return (
    <div aria-label={`${toolName} workspace`} className="space-y-6">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              1. Upload PDF Document
            </h2>
            <p className="text-xs text-muted-foreground">
              Your PDF and annotations stay 100% in your browser. Files are never uploaded to our servers.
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

      {/* Main Editor Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Tool Palette & Properties */}
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              2. Annotation Tools
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Undo"
                onClick={handleUndo}
                disabled={history.past.length === 0}
                className="rounded-lg border border-border p-1.5 text-foreground disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Redo"
                onClick={handleRedo}
                disabled={history.future.length === 0}
                className="rounded-lg border border-border p-1.5 text-foreground disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "select", label: "Select / Move", icon: MousePointer2 },
                { id: "text", label: "Add Text", icon: Type },
                { id: "rectangle", label: "Rectangle", icon: Square },
                { id: "ellipse", label: "Ellipse", icon: Circle },
                { id: "highlight", label: "Highlight", icon: Highlighter },
                { id: "freehand", label: "Draw", icon: PenLine },
                { id: "whiteout", label: "Whiteout Cover", icon: Eraser },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setToolMode(id);
                  setToolError(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors",
                  toolMode === id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-foreground hover:bg-muted"
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </button>
            ))}

            <label
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted",
                (!pdfFile || pageCount === 0) && "pointer-events-none opacity-45"
              )}
            >
              <ImagePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Insert Image</span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                disabled={!pdfFile || pageCount === 0}
                onChange={(e) => {
                  void handleInsertImageFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
                className="sr-only"
              />
            </label>
          </div>

          {toolMode === "whiteout" && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              Visual cover annotation only: places an opaque white rectangle over page graphics. Not guaranteed permanent or cryptographic redaction.
            </p>
          )}

          {toolError && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {toolError}
            </p>
          )}

          {/* Properties Panel */}
          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                {selectedAnnotation
                  ? `Selected: ${selectedAnnotation.type}`
                  : "Tool Defaults"}
              </span>
              {selectedAnnotation && (
                <button
                  type="button"
                  onClick={() => handleDeleteAnnotation(selectedAnnotation.id)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-destructive hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete
                </button>
              )}
            </div>

            {selectedAnnotation?.type === "text" && (
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-foreground">
                  Text Content
                  <textarea
                    rows={3}
                    value={selectedAnnotation.text}
                    onChange={(e) =>
                      updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                        cur.type === "text"
                          ? { ...cur, text: e.target.value }
                          : cur
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs text-foreground">
                    Font
                    <select
                      value={selectedAnnotation.fontFamily}
                      onChange={(e) =>
                        updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                          cur.type === "text"
                            ? {
                                ...cur,
                                fontFamily: e.target.value as EditFontFamily,
                              }
                            : cur
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                    >
                      <option value="sans">Helvetica (Sans)</option>
                      <option value="serif">Times (Serif)</option>
                      <option value="mono">Courier (Mono)</option>
                    </select>
                  </label>
                  <label className="block text-xs text-foreground">
                    Size (pt)
                    <input
                      type="number"
                      min={8}
                      max={72}
                      value={selectedAnnotation.fontSize}
                      onChange={(e) =>
                        updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                          cur.type === "text"
                            ? {
                                ...cur,
                                fontSize: Math.max(
                                  8,
                                  Math.min(72, Number(e.target.value) || 14)
                                ),
                              }
                            : cur
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Color Swatches */}
            {(!selectedAnnotation ||
              selectedAnnotation.type === "text" ||
              selectedAnnotation.type === "shape" ||
              selectedAnnotation.type === "freehand") && (
              <div className="space-y-1.5">
                <span className="block text-xs text-muted-foreground">
                  {selectedAnnotation?.type === "shape"
                    ? "Stroke Color"
                    : "Color"}
                </span>
                <div className="flex items-center gap-2">
                  {COLOR_PRESETS.map((c) => {
                    const current =
                      selectedAnnotation?.type === "text" ||
                      selectedAnnotation?.type === "freehand"
                        ? selectedAnnotation.color
                        : selectedAnnotation?.type === "shape"
                          ? selectedAnnotation.strokeColor
                          : defaultColor;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${c}`}
                        onClick={() => {
                          setDefaultColor(c);
                          if (selectedAnnotation) {
                            updateAnnotationInPlace(
                              selectedAnnotation.id,
                              (cur) => {
                                if (
                                  cur.type === "text" ||
                                  cur.type === "freehand"
                                ) {
                                  return { ...cur, color: c };
                                }
                                if (cur.type === "shape") {
                                  return { ...cur, strokeColor: c };
                                }
                                return cur;
                              }
                            );
                          }
                        }}
                        className={cn(
                          "h-5 w-5 rounded-full border-2",
                          current === c
                            ? "border-primary ring-2 ring-primary/30"
                            : "border-border"
                        )}
                        style={{ backgroundColor: c }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Shape Fill & Stroke Width */}
            {selectedAnnotation?.type === "shape" && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={selectedAnnotation.fillColor !== null}
                    onChange={(e) =>
                      updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                        cur.type === "shape"
                          ? {
                              ...cur,
                              fillColor: e.target.checked
                                ? defaultFillColor ?? "#e2e8f0"
                                : null,
                            }
                          : cur
                      )
                    }
                  />
                  Enable fill color (unchecked = transparent)
                </label>
                {selectedAnnotation.fillColor !== null && (
                  <input
                    type="color"
                    aria-label="Shape fill color"
                    value={selectedAnnotation.fillColor}
                    onChange={(e) => {
                      setDefaultFillColor(e.target.value);
                      updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                        cur.type === "shape"
                          ? { ...cur, fillColor: e.target.value }
                          : cur
                      );
                    }}
                    className="h-7 w-16 cursor-pointer rounded border border-border"
                  />
                )}
              </div>
            )}

            {/* Highlight Color & Opacity */}
            {(toolMode === "highlight" ||
              selectedAnnotation?.type === "highlight") && (
              <div className="space-y-2">
                <span className="block text-xs text-muted-foreground">
                  Highlight Color
                </span>
                <div className="flex items-center gap-2">
                  {HIGHLIGHT_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Highlight ${c}`}
                      onClick={() => {
                        setDefaultHighlightColor(c);
                        if (selectedAnnotation?.type === "highlight") {
                          updateAnnotationInPlace(
                            selectedAnnotation.id,
                            (cur) =>
                              cur.type === "highlight"
                                ? { ...cur, color: c }
                                : cur
                          );
                        }
                      }}
                      className="h-5 w-5 rounded border border-border"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <label className="block text-xs text-foreground">
                  Opacity (
                  {Math.round(
                    (selectedAnnotation?.type === "highlight"
                      ? selectedAnnotation.opacity
                      : defaultOpacity) * 100
                  )}
                  %)
                  <input
                    type="range"
                    min={0.15}
                    max={0.75}
                    step={0.05}
                    value={
                      selectedAnnotation?.type === "highlight"
                        ? selectedAnnotation.opacity
                        : defaultOpacity
                    }
                    onChange={(e) => {
                      const op = Number(e.target.value);
                      setDefaultOpacity(op);
                      if (selectedAnnotation?.type === "highlight") {
                        updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                          cur.type === "highlight"
                            ? { ...cur, opacity: op }
                            : cur
                        );
                      }
                    }}
                    className="mt-1 w-full"
                  />
                </label>
              </div>
            )}

            {/* Stroke Width for Shape / Freehand */}
            {(toolMode === "freehand" ||
              selectedAnnotation?.type === "freehand" ||
              selectedAnnotation?.type === "shape") && (
              <label className="block text-xs text-foreground">
                Stroke Width (
                {selectedAnnotation?.type === "freehand" ||
                selectedAnnotation?.type === "shape"
                  ? selectedAnnotation.strokeWidth
                  : defaultStrokeWidth}{" "}
                px)
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={
                    selectedAnnotation?.type === "freehand" ||
                    selectedAnnotation?.type === "shape"
                      ? selectedAnnotation.strokeWidth
                      : defaultStrokeWidth
                  }
                  onChange={(e) => {
                    const sw = Number(e.target.value);
                    setDefaultStrokeWidth(sw);
                    if (
                      selectedAnnotation?.type === "freehand" ||
                      selectedAnnotation?.type === "shape"
                    ) {
                      updateAnnotationInPlace(selectedAnnotation.id, (cur) =>
                        cur.type === "freehand" || cur.type === "shape"
                          ? { ...cur, strokeWidth: sw }
                          : cur
                      );
                    }
                  }}
                  className="mt-1 w-full"
                />
              </label>
            )}

            {/* Default font size when Text tool is active without selection */}
            {toolMode === "text" && !selectedAnnotation && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-foreground">
                  Font
                  <select
                    value={defaultFontFamily}
                    onChange={(e) =>
                      setDefaultFontFamily(e.target.value as EditFontFamily)
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                  >
                    <option value="sans">Helvetica</option>
                    <option value="serif">Times</option>
                    <option value="mono">Courier</option>
                  </select>
                </label>
                <label className="block text-xs text-foreground">
                  Size
                  <input
                    type="number"
                    min={8}
                    max={72}
                    value={defaultFontSize}
                    onChange={(e) =>
                      setDefaultFontSize(Number(e.target.value) || 16)
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs"
                  />
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Right: Interactive PDF Page Stage */}
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                3. Edit Page ({currentPageAnnotations.length} on page,{" "}
                {annotations.length} total)
              </h2>
              <p className="text-xs text-muted-foreground">
                {toolMode === "select"
                  ? "Click an annotation to select, drag to move, or use arrow keys."
                  : toolMode === "freehand"
                    ? "Draw directly on the PDF page below."
                    : `Click anywhere on the PDF page to place a ${toolMode} annotation.`}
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
                Upload a PDF above to start adding annotations.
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
                className={cn(
                  "relative inline-block max-w-full select-none touch-none shadow-md",
                  toolMode === "freehand" ? "cursor-crosshair" : "cursor-default"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={pagePreviewUrl}
                  alt={`PDF page ${currentPageIndex + 1}`}
                  draggable={false}
                  className="block max-h-[560px] w-auto max-w-full rounded border border-border bg-white"
                />

                {/* Freehand SVG Layer */}
                <svg
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  {currentPageAnnotations
                    .filter(
                      (a): a is FreehandAnnotation => a.type === "freehand"
                    )
                    .map((stroke) => (
                      <polyline
                        key={stroke.id}
                        fill="none"
                        stroke={stroke.color}
                        strokeWidth={stroke.strokeWidth * 1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeOpacity={stroke.opacity}
                        points={stroke.points
                          .map((pt) => `${pt.xNorm * 1000},${pt.yNorm * 1000}`)
                          .join(" ")}
                      />
                    ))}
                  {activeStrokePoints && activeStrokePoints.length > 0 && (
                    <polyline
                      fill="none"
                      stroke={defaultColor}
                      strokeWidth={defaultStrokeWidth * 1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={activeStrokePoints
                        .map((pt) => `${pt.xNorm * 1000},${pt.yNorm * 1000}`)
                        .join(" ")}
                    />
                  )}
                </svg>

                {/* Box & Selectable Freehand Overlays */}
                {currentPageAnnotations.map((item) => {
                  const isSelected = selectedId === item.id;
                  if (item.type === "freehand") {
                    if (item.points.length === 0) return null;
                    const xs = item.points.map((p) => p.xNorm);
                    const ys = item.points.map((p) => p.yNorm);
                    const minX = Math.min(...xs);
                    const minY = Math.min(...ys);
                    const w = Math.max(0.03, Math.max(...xs) - minX);
                    const h = Math.max(0.03, Math.max(...ys) - minY);
                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        aria-label="Freehand drawing annotation"
                        onPointerDown={(e) =>
                          startBoxInteraction(e, item, "move")
                        }
                        onKeyDown={(e) => handleOverlayKeyDown(e, item)}
                        style={{
                          left: `${minX * 100}%`,
                          top: `${minY * 100}%`,
                          width: `${w * 100}%`,
                          height: `${h * 100}%`,
                        }}
                        className={cn(
                          "absolute cursor-move touch-none rounded",
                          isSelected
                            ? "border-2 border-primary ring-2 ring-primary/30"
                            : "border border-transparent hover:border-primary/40"
                        )}
                      />
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`${item.type} annotation`}
                      onPointerDown={(e) =>
                        startBoxInteraction(e, item, "move")
                      }
                      onKeyDown={(e) => handleOverlayKeyDown(e, item)}
                      style={{
                        left: `${item.xNorm * 100}%`,
                        top: `${item.yNorm * 100}%`,
                        width: `${item.widthNorm * 100}%`,
                        height: `${item.heightNorm * 100}%`,
                      }}
                      className={cn(
                        "absolute cursor-move touch-none",
                        isSelected && "ring-2 ring-primary"
                      )}
                    >
                      {item.type === "text" && (
                        <div
                          style={{
                            color: item.color,
                            fontSize: `${Math.max(10, Math.round(item.fontSize * 0.85))}px`,
                            fontFamily: EDIT_FONT_CSS[item.fontFamily],
                          }}
                          className="h-full w-full overflow-hidden whitespace-pre-wrap break-words leading-tight"
                        >
                          {item.text}
                        </div>
                      )}

                      {item.type === "highlight" && (
                        <div
                          style={{
                            backgroundColor: item.color,
                            opacity: item.opacity,
                          }}
                          className="h-full w-full"
                        />
                      )}

                      {item.type === "whiteout" && (
                        <div className="h-full w-full border border-slate-300 bg-white" />
                      )}

                      {item.type === "shape" && (
                        <div
                          style={{
                            borderColor: item.strokeColor,
                            borderWidth: `${item.strokeWidth}px`,
                            borderStyle: "solid",
                            backgroundColor: item.fillColor ?? "transparent",
                            opacity: item.opacity,
                            borderRadius:
                              item.shapeKind === "ellipse" ? "9999px" : "2px",
                          }}
                          className="h-full w-full"
                        />
                      )}

                      {item.type === "image" && imagePreviews[item.id] && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imagePreviews[item.id]}
                          alt="Inserted annotation"
                          draggable={false}
                          style={{ opacity: item.opacity }}
                          className="pointer-events-none h-full w-full object-fill"
                        />
                      )}

                      {isSelected && (
                        <>
                          <button
                            type="button"
                            aria-label="Delete annotation"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteAnnotation(item.id);
                            }}
                            className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-xs"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <div
                            role="slider"
                            aria-label="Resize annotation"
                            aria-valuenow={Math.round(item.widthNorm * 100)}
                            tabIndex={-1}
                            onPointerDown={(e) =>
                              startBoxInteraction(e, item, "resize")
                            }
                            className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-primary bg-background shadow-xs"
                          />
                        </>
                      )}
                    </div>
                  );
                })}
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
              selectedUids={new Set([`edit-page-${currentPageIndex + 1}`])}
              onToggleSelect={(uid) => {
                const num = Number(uid.replace("edit-page-", ""));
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
                  100% browser-side visual annotation export (original pages &amp; vector content preserved).
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportPdf()}
                  disabled={
                    !pdfFile ||
                    annotations.length === 0 ||
                    processingState === "processing"
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {processingState === "processing" && (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Export Edited PDF
                </button>
                {result && (
                  <DownloadButton
                    result={result}
                    label="Download Edited PDF"
                  />
                )}
              </div>
            </div>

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


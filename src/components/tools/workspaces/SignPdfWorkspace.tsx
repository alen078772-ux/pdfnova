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
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  PenTool,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import {
  createSafeBlobDownloader,
  type SafeBlobDownloader,
} from "@/lib/processors/shared/download";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  clampNormalizedPlacement,
  decodeSignatureDataUrl,
  renderTypedSignatureToDataUrl,
  resizePlacementKeepingAspect,
  SIGNATURE_FONTS,
  signPdfFile,
  validateSignatureImageFile,
  type SignaturePlacement,
  type SignatureSourceFormat,
} from "@/lib/processors/pdf/sign-pdf";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface SignPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

type SignatureTab = "draw" | "type" | "upload";

interface ActiveSignatureAsset {
  readonly dataUrl: string;
  readonly bytes: Uint8Array;
  readonly format: SignatureSourceFormat;
  readonly aspectRatio: number;
  readonly label: string;
}

interface PlacedSignatureItem extends SignaturePlacement {
  readonly dataUrl: string;
  readonly aspectRatio: number;
}

interface DrawStroke {
  readonly color: string;
  readonly points: Array<{ x: number; y: number }>;
}

const INK_COLORS = [
  { label: "Ink Black", value: "#0f172a" },
  { label: "Royal Blue", value: "#1d4ed8" },
  { label: "Crimson", value: "#b91c1c" },
] as const;

export function SignPdfWorkspace({
  toolName,
  uploadConfig,
}: SignPdfWorkspaceProps) {
  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const pdfFile = selectedFiles[0]?.file ?? null;

  const [pageCount, setPageCount] = useState(0);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [pagePreviewUrl, setPagePreviewUrl] = useState<string | null>(null);
  const [pageVisualSize, setPageVisualSize] = useState<{
    width: number;
    height: number;
  }>({ width: 595, height: 842 });
  const [previewLoading, setPreviewLoading] = useState(false);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<SignatureTab>("draw");
  const [inkColor, setInkColor] = useState<string>(INK_COLORS[0].value);

  // Draw tab state
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const isDrawingRef = useRef(false);

  // Type tab state
  const [typedName, setTypedName] = useState("");
  const [typedFontId, setTypedFontId] = useState(SIGNATURE_FONTS[0].id);
  const [typedFontSize, setTypedFontSize] = useState(54);

  // Active reusable signature + placements
  const [activeSignature, setActiveSignature] =
    useState<ActiveSignatureAsset | null>(null);
  const [sigError, setSigError] = useState<string | null>(null);

  const [placements, setPlacements] = useState<PlacedSignatureItem[]>([]);
  const [placementHistory, setPlacementHistory] = useState<
    PlacedSignatureItem[][]
  >([]);
  const [selectedPlacementId, setSelectedPlacementId] = useState<string | null>(
    null
  );

  // Export state
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const isExportingRef = useRef(false);
  const downloaderRef = useRef<SafeBlobDownloader | null>(null);
  if (downloaderRef.current === null) {
    downloaderRef.current = createSafeBlobDownloader();
  }

  useEffect(() => {
    const downloader = downloaderRef.current;
    return () => {
      downloader?.dispose();
    };
  }, []);

  // Drag / resize refs
  const pageStageRef = useRef<HTMLDivElement>(null);
  const interactionRef = useRef<{
    type: "move" | "resize";
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    aspectRatio: number;
  } | null>(null);

  const selectedFont = useMemo(
    () =>
      SIGNATURE_FONTS.find((f) => f.id === typedFontId) ?? SIGNATURE_FONTS[0],
    [typedFontId]
  );

  const thumbItems = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, i) => ({
        uid: `sign-page-${i + 1}`,
        sourceIndex: i,
        originalPageNumber: i + 1,
      })),
    [pageCount]
  );

  const currentPagePlacements = useMemo(
    () => placements.filter((p) => p.pageIndex === currentPageIndex),
    [placements, currentPageIndex]
  );

  const placementCountByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of placements) {
      map.set(p.pageIndex, (map.get(p.pageIndex) ?? 0) + 1);
    }
    return map;
  }, [placements]);

  // Redraw canvas strokes cleanly
  const redrawCanvas = useCallback((nextStrokes: readonly DrawStroke[]) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.2;

    for (const stroke of nextStrokes) {
      if (stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0].x + 0.01, stroke.points[0].y + 0.01);
      } else {
        for (let i = 1; i < stroke.points.length - 1; i += 1) {
          const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
          const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
          ctx.quadraticCurveTo(
            stroke.points[i].x,
            stroke.points[i].y,
            midX,
            midY
          );
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    redrawCanvas(strokes);
  }, [strokes, redrawCanvas]);

  // Load PDF page count on file change
  useEffect(() => {
    if (!pdfFile) {
      return;
    }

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
          setPdfLoadError(getErrorMessage(err, "Could not inspect PDF document."));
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

  // Render active page preview only (memory-safe for large PDFs)
  useEffect(() => {
    if (!pdfFile || pageCount === 0) {
      return;
    }

    const targetFile = pdfFile;
    const targetPage = currentPageIndex;
    let cancelled = false;
    let loadingTask: {
      destroy: () => Promise<void>;
      promise: Promise<import("pdfjs-dist").PDFDocumentProxy>;
    } | null = null;

    async function renderActivePage() {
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
        const scale = Math.min(1.6, Math.max(1.0, 900 / baseViewport.width));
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
          setPageVisualSize({
            width: baseViewport.width,
            height: baseViewport.height,
          });
          setPagePreviewUrl(dataUrl);
          setPdfLoadError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setPagePreviewUrl(null);
          setPdfLoadError(getErrorMessage(err, "Could not render PDF page preview."));
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }

    void renderActivePage();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfFile, pageCount, currentPageIndex]);

  const handleFilesChange = useCallback((files: readonly SelectedFileItem[]) => {
    setSelectedFiles([...files]);
    setPlacements([]);
    setPlacementHistory([]);
    setSelectedPlacementId(null);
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

  // --- Draw Canvas Handlers ---
  const getCanvasPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleDrawStart = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    activeStrokeRef.current = { color: inkColor, points: [pt] };
    redrawCanvas([...strokes, activeStrokeRef.current]);
  };

  const handleDrawMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getCanvasPoint(e);
    activeStrokeRef.current = {
      ...activeStrokeRef.current,
      points: [...activeStrokeRef.current.points, pt],
    };
    redrawCanvas([...strokes, activeStrokeRef.current]);
  };

  const handleDrawEnd = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  const handleApplyDrawnSignature = () => {
    setSigError(null);
    if (strokes.length === 0) {
      setSigError("Draw your signature on the canvas first.");
      return;
    }
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    const { bytes, format } = decodeSignatureDataUrl(dataUrl);
    setActiveSignature({
      dataUrl,
      bytes,
      format,
      aspectRatio: canvas.width / canvas.height,
      label: "Drawn Signature",
    });
  };

  const handleApplyTypedSignature = () => {
    setSigError(null);
    try {
      const rendered = renderTypedSignatureToDataUrl(typedName, {
        fontFamily: selectedFont.cssFamily,
        color: inkColor,
        fontSizePx: typedFontSize,
      });
      const { bytes, format } = decodeSignatureDataUrl(rendered.dataUrl);
      setActiveSignature({
        dataUrl: rendered.dataUrl,
        bytes,
        format,
        aspectRatio: rendered.width / rendered.height,
        label: `Typed (${typedName.trim()})`,
      });
    } catch (err) {
      setSigError(getErrorMessage(err, "Could not render typed signature."));
    }
  };

  const handleUploadSignatureFile = async (file: File | undefined) => {
    if (!file) return;
    setSigError(null);
    try {
      const { bytes, format } = await validateSignatureImageFile(file);
      const blob = new Blob([bytes.slice().buffer], {
        type: format === "png" ? "image/png" : "image/jpeg",
      });
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const aspect =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? img.naturalWidth / img.naturalHeight
            : 2.5;
        // Convert to dataUrl for persistent preview, then immediately revoke objUrl
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        let previewDataUrl = "";
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          previewDataUrl = canvas.toDataURL(
            format === "png" ? "image/png" : "image/jpeg"
          );
        }
        canvas.width = 0;
        canvas.height = 0;
        URL.revokeObjectURL(objUrl);

        setActiveSignature({
          dataUrl: previewDataUrl,
          bytes,
          format,
          aspectRatio: aspect,
          label: file.name,
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        setSigError(`"${file.name}" could not be decoded as a valid image.`);
      };
      img.src = objUrl;
    } catch (err) {
      setSigError(getErrorMessage(err, "Could not load signature image."));
    }
  };

  // --- Placement Actions ---
  const pushHistory = useCallback((prev: PlacedSignatureItem[]) => {
    setPlacementHistory((h) => [...h.slice(-19), prev]);
  }, []);

  const handlePlaceOnCurrentPage = () => {
    if (!activeSignature) {
      setSigError("Create or upload a signature first.");
      return;
    }
    const pageAspect =
      pageVisualSize.height > 0
        ? pageVisualSize.width / pageVisualSize.height
        : 0.707;
    const initial = resizePlacementKeepingAspect(
      { xNorm: 0.35, yNorm: 0.72, widthNorm: 0.28, heightNorm: 0.1 },
      0.28,
      activeSignature.aspectRatio,
      pageAspect
    );

    const newItem: PlacedSignatureItem = {
      id: `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      pageIndex: currentPageIndex,
      ...initial,
      imageBytes: activeSignature.bytes,
      format: activeSignature.format,
      dataUrl: activeSignature.dataUrl,
      aspectRatio: activeSignature.aspectRatio,
    };

    pushHistory(placements);
    setPlacements((prev) => [...prev, newItem]);
    setSelectedPlacementId(newItem.id);
    setResult(null);
  };

  const handleDeletePlacement = useCallback(
    (id: string) => {
      pushHistory(placements);
      setPlacements((prev) => prev.filter((p) => p.id !== id));
      setSelectedPlacementId((cur) => (cur === id ? null : cur));
      setResult(null);
    },
    [placements, pushHistory]
  );

  const handleUndoPlacement = () => {
    if (placementHistory.length === 0) return;
    const previous = placementHistory[placementHistory.length - 1];
    setPlacementHistory((h) => h.slice(0, -1));
    setPlacements(previous);
    setResult(null);
  };

  const handleOverlayPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    item: PlacedSignatureItem,
    type: "move" | "resize"
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedPlacementId(item.id);
    pushHistory(placements);
    interactionRef.current = {
      type,
      id: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.xNorm,
      origY: item.yNorm,
      origW: item.widthNorm,
      origH: item.heightNorm,
      aspectRatio: item.aspectRatio,
    };
  };

  const handleOverlayPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const active = interactionRef.current;
    const stage = pageStageRef.current;
    if (!active || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxNorm = (e.clientX - active.startClientX) / rect.width;
    const dyNorm = (e.clientY - active.startClientY) / rect.height;

    setPlacements((prev) =>
      prev.map((item) => {
        if (item.id !== active.id) return item;
        if (active.type === "move") {
          const clamped = clampNormalizedPlacement({
            xNorm: active.origX + dxNorm,
            yNorm: active.origY + dyNorm,
            widthNorm: item.widthNorm,
            heightNorm: item.heightNorm,
          });
          return { ...item, ...clamped };
        }
        const pageAspect =
          pageVisualSize.height > 0
            ? pageVisualSize.width / pageVisualSize.height
            : 0.707;
        const resized = resizePlacementKeepingAspect(
          {
            xNorm: active.origX,
            yNorm: active.origY,
            widthNorm: active.origW,
            heightNorm: active.origH,
          },
          active.origW + dxNorm,
          active.aspectRatio,
          pageAspect
        );
        return { ...item, ...resized };
      })
    );
    setResult(null);
  };

  const handleOverlayPointerUp = () => {
    interactionRef.current = null;
  };

  const handleOverlayKeyDown = (
    e: ReactKeyboardEvent<HTMLDivElement>,
    item: PlacedSignatureItem
  ) => {
    const step = e.shiftKey ? 0.03 : 0.01;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      handleDeletePlacement(item.id);
      return;
    }
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    if (e.key === "ArrowRight") dx = step;
    if (e.key === "ArrowUp") dy = -step;
    if (e.key === "ArrowDown") dy = step;
    if (dx !== 0 || dy !== 0) {
      e.preventDefault();
      setPlacements((prev) =>
        prev.map((p) => {
          if (p.id !== item.id) return p;
          return {
            ...p,
            ...clampNormalizedPlacement({
              xNorm: p.xNorm + dx,
              yNorm: p.yNorm + dy,
              widthNorm: p.widthNorm,
              heightNorm: p.heightNorm,
            }),
          };
        })
      );
      setResult(null);
    }
  };

  const handleExportSignedPdf = async () => {
    if (!pdfFile || isExportingRef.current) return;
    if (placements.length === 0) {
      setProcessingState("error");
      setStatusMessage("Place at least one signature on the PDF first.");
      return;
    }

    isExportingRef.current = true;
    setProcessingState("processing");
    setStatusMessage("Embedding and flattening signature graphics locally...");
    setResult(null);

    try {
      const output = await signPdfFile(pdfFile, { placements });
      setResult(output);
      const downloadAttempt = downloaderRef.current?.trigger(output);
      setProcessingState("success");
      if (downloadAttempt?.status === "error") {
        setStatusMessage(
          `Signed PDF ready (${formatFileSize(output.blob.size)}), but automatic download was blocked. Use Download Signed PDF below.`
        );
      } else {
        setStatusMessage(
          `Signed PDF ready and download started (${formatFileSize(output.blob.size)}). Flattened ${placements.length} signature placement${placements.length === 1 ? "" : "s"}.`
        );
      }
    } catch (err) {
      setProcessingState("error");
      setStatusMessage(getErrorMessage(err, "Could not sign PDF document."));
    } finally {
      isExportingRef.current = false;
    }
  };

  const handleResetAll = () => {
    handleFilesChange([]);
    setActiveSignature(null);
    setStrokes([]);
    setTypedName("");
    setSigError(null);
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
              Your PDF and signature are processed entirely in your browser. Files are never uploaded to our servers.
            </p>
          </div>
          {pdfFile && (
            <button
              type="button"
              onClick={handleResetAll}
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
          <p
            role="alert"
            className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {pdfLoadError}
          </p>
        )}
      </div>

      {/* Signature Creator + Placement Editor */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Signature Builder */}
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              2. Create Signature
            </h2>
            <p className="text-xs text-muted-foreground">
              Draw, type, or upload a PNG/JPEG signature image.
            </p>
          </div>

          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="Signature creation method"
            className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted/60 p-1"
          >
            {(
              [
                { id: "draw", label: "Draw", icon: PenTool },
                { id: "type", label: "Type", icon: Type },
                { id: "upload", label: "Upload", icon: ImagePlus },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => {
                  setActiveTab(id);
                  setSigError(null);
                }}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                  activeTab === id
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {/* Color picker (for Draw & Type) */}
          {activeTab !== "upload" && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Ink Color
              </span>
              <div className="flex items-center gap-2">
                {INK_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={c.label}
                    onClick={() => setInkColor(c.value)}
                    className={cn(
                      "h-6 w-6 rounded-full border-2 transition-transform",
                      inkColor === c.value
                        ? "scale-110 border-primary ring-2 ring-primary/30"
                        : "border-border"
                    )}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
            </div>
          )}

          {activeTab === "draw" && (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-xl border border-dashed border-border bg-white">
                <canvas
                  ref={drawCanvasRef}
                  width={440}
                  height={160}
                  onPointerDown={handleDrawStart}
                  onPointerMove={handleDrawMove}
                  onPointerUp={handleDrawEnd}
                  onPointerCancel={handleDrawEnd}
                  className="h-36 w-full cursor-crosshair touch-none"
                  aria-label="Signature drawing pad"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                    disabled={strokes.length === 0}
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground disabled:opacity-40"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => setStrokes([])}
                    disabled={strokes.length === 0}
                    className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleApplyDrawnSignature}
                  className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  Use Drawn Signature
                </button>
              </div>
            </div>
          )}

          {activeTab === "type" && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="typed-sig-input"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Full Name / Initials
                </label>
                <input
                  id="typed-sig-input"
                  type="text"
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  placeholder="e.g. Ananya Roy"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="typed-sig-font"
                    className="mb-1 block text-xs font-medium text-foreground"
                  >
                    Style
                  </label>
                  <select
                    id="typed-sig-font"
                    value={typedFontId}
                    onChange={(e) => setTypedFontId(e.target.value)}
                    className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                  >
                    {SIGNATURE_FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="typed-sig-size"
                    className="mb-1 block text-xs font-medium text-foreground"
                  >
                    Size ({typedFontSize}px)
                  </label>
                  <input
                    id="typed-sig-size"
                    type="range"
                    min={32}
                    max={80}
                    value={typedFontSize}
                    onChange={(e) => setTypedFontSize(Number(e.target.value))}
                    className="mt-1.5 w-full"
                  />
                </div>
              </div>

              <div className="flex min-h-[76px] items-center justify-center rounded-xl border border-dashed border-border bg-white px-4 py-2">
                {typedName.trim() ? (
                  <span
                    style={{
                      fontFamily: selectedFont.cssFamily,
                      color: inkColor,
                      fontSize: `${Math.min(40, Math.round(typedFontSize * 0.65))}px`,
                    }}
                  >
                    {typedName}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">
                    Signature preview
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleApplyTypedSignature}
                className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Use Typed Signature
              </button>
            </div>
          )}

          {activeTab === "upload" && (
            <div className="space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/30 p-5 text-center transition-colors hover:border-primary/50 hover:bg-muted/50">
                <ImagePlus className="h-6 w-6 text-primary" aria-hidden="true" />
                <span className="text-xs font-medium text-foreground">
                  Choose PNG or JPEG signature image
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Transparent PNG supported (max 10 MB)
                </span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                  onChange={(e) => {
                    void handleUploadSignatureFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                  className="sr-only"
                />
              </label>
              {activeSignature && (
                <button
                  type="button"
                  onClick={() => setActiveSignature(null)}
                  className="inline-flex items-center gap-1 text-xs text-destructive hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove uploaded signature
                </button>
              )}
            </div>
          )}

          {sigError && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {sigError}
            </p>
          )}

          {/* Active Signature Preview & Place Action */}
          <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-foreground">
                Active Signature
              </span>
              {activeSignature && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {activeSignature.format.toUpperCase()} ready
                </span>
              )}
            </div>

            {activeSignature ? (
              <div className="flex items-center justify-center rounded-lg border border-border bg-white p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={activeSignature.dataUrl}
                  alt={activeSignature.label}
                  className="max-h-16 object-contain"
                />
              </div>
            ) : (
              <p className="py-3 text-center text-xs text-muted-foreground">
                No signature selected yet.
              </p>
            )}

            <button
              type="button"
              onClick={handlePlaceOnCurrentPage}
              disabled={!pdfFile || pageCount === 0 || !activeSignature}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Place Signature on Page {currentPageIndex + 1}
            </button>
          </div>
        </div>

        {/* Right: PDF Page Preview & Interactive Placement Stage */}
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                3. Place &amp; Resize on PDF
              </h2>
              <p className="text-xs text-muted-foreground">
                Drag signature to position, drag corner handle to resize, or use arrow keys.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUndoPlacement}
                disabled={placementHistory.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                Undo
              </button>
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
                      setCurrentPageIndex((p) =>
                        Math.min(pageCount - 1, p + 1)
                      )
                    }
                    className="p-0.5 disabled:opacity-35"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex min-h-[380px] items-center justify-center rounded-xl border border-border bg-muted/30 p-3">
            {!pdfFile ? (
              <p className="text-sm text-muted-foreground">
                Upload a PDF above to preview pages and place signatures.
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
                ref={pageStageRef}
                onClick={() => setSelectedPlacementId(null)}
                className="relative inline-block max-w-full select-none shadow-md"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={pagePreviewUrl}
                  alt={`PDF page ${currentPageIndex + 1}`}
                  draggable={false}
                  className="block max-h-[540px] w-auto max-w-full rounded border border-border bg-white"
                />

                {currentPagePlacements.map((item) => {
                  const isSelected = selectedPlacementId === item.id;
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Placed signature on page ${item.pageIndex + 1}. Use arrow keys to move or Delete to remove.`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPlacementId(item.id);
                      }}
                      onKeyDown={(e) => handleOverlayKeyDown(e, item)}
                      onPointerDown={(e) =>
                        handleOverlayPointerDown(e, item, "move")
                      }
                      onPointerMove={handleOverlayPointerMove}
                      onPointerUp={handleOverlayPointerUp}
                      style={{
                        left: `${item.xNorm * 100}%`,
                        top: `${item.yNorm * 100}%`,
                        width: `${item.widthNorm * 100}%`,
                        height: `${item.heightNorm * 100}%`,
                      }}
                      className={cn(
                        "absolute cursor-move touch-none rounded border-2 transition-colors",
                        isSelected
                          ? "border-primary bg-primary/5 ring-2 ring-primary/30"
                          : "border-dashed border-primary/70 hover:border-primary"
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.dataUrl}
                        alt="Placed signature"
                        draggable={false}
                        className="h-full w-full object-contain pointer-events-none"
                      />

                      <button
                        type="button"
                        aria-label="Remove signature"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeletePlacement(item.id);
                        }}
                        className="absolute -right-2.5 -top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>

                      <div
                        role="slider"
                        aria-label="Resize signature"
                        aria-valuenow={Math.round(item.widthNorm * 100)}
                        tabIndex={-1}
                        onPointerDown={(e) =>
                          handleOverlayPointerDown(e, item, "resize")
                        }
                        onPointerMove={handleOverlayPointerMove}
                        onPointerUp={handleOverlayPointerUp}
                        className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-primary bg-background shadow-xs"
                      />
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

          {/* Multi-page thumbnail selector */}
          {pdfFile && pageCount > 1 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Pages ({pageCount})</span>
                <span>
                  Placed signatures: {placements.length} total (
                  {placementCountByPage.get(currentPageIndex) ?? 0} on this
                  page)
                </span>
              </div>
              <PdfThumbnailGrid
                file={pdfFile}
                items={thumbItems}
                selectedUids={
                  new Set([`sign-page-${currentPageIndex + 1}`])
                }
                onToggleSelect={(uid) => {
                  const num = Number(uid.replace("sign-page-", ""));
                  if (Number.isInteger(num) && num >= 1 && num <= pageCount) {
                    setCurrentPageIndex(num - 1);
                  }
                }}
              />
            </div>
          )}

          {/* Export Action & Status */}
          <div className="space-y-3 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span>
                  Flattened locally into PDF content (graphics-only e-signature).
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {result ? (
                  <DownloadButton
                    result={result}
                    label="Download Signed PDF"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleExportSignedPdf()}
                    disabled={
                      !pdfFile ||
                      placements.length === 0 ||
                      processingState === "processing"
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {processingState === "processing" && (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    Sign &amp; Download PDF
                  </button>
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


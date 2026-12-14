"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crop,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  RotateCcw,
  Target,
} from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  cropPdfFile,
  type CropMargins,
  type CropPdfOptions,
  type CropPreset,
  type CropScope,
  formatDimension,
  getPresetDimensions,
} from "@/lib/processors/pdf/crop-pdf";
import type { ToolUploadConfig } from "@/types/file-tool";
import { cn } from "@/lib/utils";

function FileSyncEffect({
  file,
  onFileChange,
}: {
  file: File | null;
  onFileChange: (file: File | null) => void;
}) {
  useEffect(() => {
    onFileChange(file);
  }, [file, onFileChange]);
  return null;
}

const PRESET_LABELS: Record<CropPreset, string> = {
  a4: "A4 (210×297 mm)",
  a5: "A5 (148×210 mm)",
  letter: "US Letter (8.5×11 in)",
  square: "Square (210×210 mm)",
  custom: "Custom Dimensions",
};

const UNIT_OPTIONS = [
  { value: "pt" as const, label: "Points (pt)" },
  { value: "mm" as const, label: "Millimeters (mm)" },
  { value: "in" as const, label: "Inches (in)" },
] as const;

const PT_PER_INCH = 72;
const MM_TO_PT = PT_PER_INCH / 25.4;

function formatPtToUnit(pt: number, unit: "pt" | "mm" | "in"): string {
  switch (unit) {
    case "pt":
      return pt.toString();
    case "mm":
      return (pt / MM_TO_PT).toFixed(1);
    case "in":
      return (pt / PT_PER_INCH).toFixed(2);
  }
}

function parseDimensionSafe(value: string, unit: "pt" | "mm" | "in"): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  switch (unit) {
    case "pt":
      return num;
    case "mm":
      return num * MM_TO_PT;
    case "in":
      return num * PT_PER_INCH;
  }
}

/**
 * Transform a crop box from MediaBox (PDF page) coordinates to viewport (rendered image) coordinates.
 * PDF.js viewport applies rotation, so we need to map the crop box accordingly.
 */
function transformCropBoxToViewport(
  cropBox: { x: number; y: number; width: number; height: number },
  mediaBoxWidth: number,
  mediaBoxHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  rotation: 0 | 90 | 180 | 270
): { x: number; y: number; width: number; height: number } {
  // Scale factors from MediaBox to viewport
  const scaleX = viewportWidth / mediaBoxWidth;
  const scaleY = viewportHeight / mediaBoxHeight;

  // MediaBox origin is bottom-left; viewport origin is top-left
  // For rotation 0: x increases right, y increases down (viewport) vs up (MediaBox)
  // For rotation 90: MediaBox (x,y) maps to viewport (viewportWidth - y*scaleX, x*scaleY)
  // For rotation 180: MediaBox (x,y) maps to viewport (viewportWidth - x*scaleX, viewportHeight - y*scaleY)
  // For rotation 270: MediaBox (x,y) maps to viewport (y*scaleX, viewportHeight - x*scaleY)

  let vx: number;
  let vy: number;

  switch (rotation) {
    case 0:
      vx = cropBox.x * scaleX;
      vy = viewportHeight - (cropBox.y + cropBox.height) * scaleY;
      break;
    case 90:
      // Rotated 90° clockwise: MediaBox top becomes viewport right
      vx = viewportWidth - (cropBox.y + cropBox.height) * scaleX;
      vy = cropBox.x * scaleY;
      break;
    case 180:
      vx = viewportWidth - (cropBox.x + cropBox.width) * scaleX;
      vy = cropBox.y * scaleY;
      break;
    case 270:
      vx = cropBox.y * scaleX;
      vy = viewportHeight - (cropBox.x + cropBox.width) * scaleY;
      break;
    default:
      vx = cropBox.x * scaleX;
      vy = viewportHeight - (cropBox.y + cropBox.height) * scaleY;
  }

  return {
    x: vx,
    y: vy,
    width: cropBox.width * scaleX,
    height: cropBox.height * scaleY,
  };
}

const DEFAULT_MARGINS_PT: CropMargins = { top: 0, bottom: 0, left: 0, right: 0 };

export interface CropPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function CropPdfWorkspace({
  toolName,
  uploadConfig,
}: CropPdfWorkspaceProps) {
  const [scope, setScope] = useState<CropScope>("all");
  const [pageRange, setPageRange] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [preset, setPreset] = useState<CropPreset>("a4");
  const [unit, setUnit] = useState<"pt" | "mm" | "in">("mm");
  // Store margins in PDF points internally
  const [marginsPt, setMarginsPt] = useState<CropMargins>(DEFAULT_MARGINS_PT);
  // Store custom dimensions in PDF points internally
  const [customWidthPt, setCustomWidthPt] = useState(0);
  const [customHeightPt, setCustomHeightPt] = useState(0);
  const [previewPageIndex, setPreviewPageIndex] = useState(0);
  const [showPreview, setShowPreview] = useState(true);

  // Convert stored point values to display values for the current unit
  const marginsDisplay = useMemo(() => ({
    top: formatPtToUnit(marginsPt.top, unit),
    bottom: formatPtToUnit(marginsPt.bottom, unit),
    left: formatPtToUnit(marginsPt.left, unit),
    right: formatPtToUnit(marginsPt.right, unit),
  }), [marginsPt, unit]);

  const customWidthDisplay = useMemo(() =>
    customWidthPt > 0 ? formatPtToUnit(customWidthPt, unit) : ""
  , [customWidthPt, unit]);

  const customHeightDisplay = useMemo(() =>
    customHeightPt > 0 ? formatPtToUnit(customHeightPt, unit) : ""
  , [customHeightPt, unit]);

  const [activePdfFile, setActivePdfFile] = useState<File | null>(null);
  const [thumbItems, setThumbItems] = useState<
    Array<{ uid: string; sourceIndex: number; originalPageNumber: number }>
  >([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [pageDimensions, setPageDimensions] = useState<
    Array<{ width: number; height: number }>
  >([]);
  const [pageRotations, setPageRotations] = useState<number[]>([]);
  const [previewData, setPreviewData] = useState<{
    file: File;
    dataUrl: string | null;
    pageIndex: number;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [cropBoxPreview, setCropBoxPreview] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [previewViewport, setPreviewViewport] = useState<{ width: number; height: number } | null>(null);

  const previewContainerRef = useRef<HTMLDivElement>(null);
  const previewImgRef = useRef<HTMLImageElement>(null);
  const [imgLayout, setImgLayout] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const cropValidationError = useMemo(() => {
    if (preset === "custom") {
      if (!(customWidthPt > 0) || !(customHeightPt > 0) ||
          !Number.isFinite(customWidthPt) || !Number.isFinite(customHeightPt)) {
        return "Custom width and height must be positive numbers.";
      }
    }
    if (marginsPt.top < 0 || marginsPt.bottom < 0 || marginsPt.left < 0 || marginsPt.right < 0) {
      return "Margins cannot be negative.";
    }
    const dims = pageDimensions[previewPageIndex];
    if (dims) {
      const cropWidth = dims.width - marginsPt.left - marginsPt.right;
      const cropHeight = dims.height - marginsPt.top - marginsPt.bottom;
      if (cropWidth <= 0 || cropHeight <= 0) {
        return "Crop margins exceed page dimensions, resulting in no crop area.";
      }
    }
    return null;
  }, [preset, customWidthPt, customHeightPt, marginsPt, pageDimensions, previewPageIndex]);

  const isCropSettingsValid = cropValidationError === null;

  const computeImgLayout = useCallback(() => {
    const container = previewContainerRef.current;
    const img = previewImgRef.current;
    if (!container || !img || !img.naturalWidth || !img.naturalHeight) {
      setImgLayout(null);
      return;
    }
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const ratio = img.naturalWidth / img.naturalHeight;
    const containerRatio = cw / ch;
    let w: number, h: number;
    if (ratio > containerRatio) {
      w = cw;
      h = cw / ratio;
    } else {
      h = ch;
      w = ch * ratio;
    }
    const left = (cw - w) / 2;
    const top = (ch - h) / 2;
    setImgLayout({ left, top, width: w, height: h });
  }, []);

  useEffect(() => {
    computeImgLayout();
    window.addEventListener("resize", computeImgLayout);
    return () => window.removeEventListener("resize", computeImgLayout);
  }, [computeImgLayout, previewData?.dataUrl]);

  // Revoke preview object URL on unmount or change
  useEffect(() => {
    const url = previewData?.dataUrl;
    return () => {
      if (url?.startsWith("blob:")) {
        URL.revokeObjectURL(url);
      }
    };
  }, [previewData?.dataUrl]);

  const computePreviewCropBox = useCallback(
    (pageWidth: number, pageHeight: number) => {
      const marginPt = marginsPt;
      const customW = customWidthPt;
      const customH = customHeightPt;

      let targetWidth: number;
      let targetHeight: number;

      if (preset === "custom" && customW > 0 && customH > 0) {
        targetWidth = customW;
        targetHeight = customH;
        if (!Number.isFinite(targetWidth) || !Number.isFinite(targetHeight) || targetWidth <= 0 || targetHeight <= 0) {
          return null;
        }
      } else {
        const presetDims = getPresetDimensions(preset);
        targetWidth = presetDims.width;
        targetHeight = presetDims.height;
      }

      const left = Math.max(0, marginPt.left);
      const right = Math.max(0, marginPt.right);
      const bottom = Math.max(0, marginPt.bottom);
      const top = Math.max(0, marginPt.top);

      const cropWidth = pageWidth - left - right;
      const cropHeight = pageHeight - bottom - top;

      if (cropWidth <= 0 || cropHeight <= 0) {
        return null;
      }

      let cropX = left;
      let cropY = bottom;

      if (preset === "custom" && customW > 0 && customH > 0) {
        const finalWidth = Math.min(targetWidth, cropWidth);
        const finalHeight = Math.min(targetHeight, cropHeight);
        cropX = left + (cropWidth - finalWidth) / 2;
        cropY = bottom + (cropHeight - finalHeight) / 2;
        return { x: cropX, y: cropY, width: finalWidth, height: finalHeight };
      }

      if (cropWidth > targetWidth || cropHeight > targetHeight) {
        const scaleX = targetWidth / cropWidth;
        const scaleY = targetHeight / cropHeight;
        const scale = Math.min(scaleX, scaleY, 1);

        if (scale < 1) {
          const scaledWidth = cropWidth * scale;
          const scaledHeight = cropHeight * scale;
          cropX = left + (cropWidth - scaledWidth) / 2;
          cropY = bottom + (cropHeight - scaledHeight) / 2;
          return { x: cropX, y: cropY, width: scaledWidth, height: scaledHeight };
        }
      }

      return { x: cropX, y: cropY, width: cropWidth, height: cropHeight };
    },
    [preset, marginsPt, customWidthPt, customHeightPt]
  );

  // Render page preview with crop box overlay
  useEffect(() => {
    if (!activePdfFile || previewPageIndex < 0) {
      return;
    }

    const targetFile = activePdfFile;
    const targetIndex = previewPageIndex;
    let cancelled = false;
    let loadingTask: {
      destroy: () => Promise<void>;
      promise: Promise<import("pdfjs-dist").PDFDocumentProxy>;
    } | null = null;

    async function renderPreview() {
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
        const page = await doc.getPage(targetIndex + 1);
        const rotation = page.rotate;
        const viewport = page.getViewport({ scale: 1.0 });
        const unrotatedViewport = page.getViewport({ scale: 1.0, rotation: 0 });
        const mediaBoxWidth = unrotatedViewport.width;
        const mediaBoxHeight = unrotatedViewport.height;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext("2d");
        let dataUrl: string | null = null;
        if (ctx) {
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        }
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
        await doc.cleanup();
        if (!cancelled) {
          setPreviewData({ file: targetFile, dataUrl, pageIndex: targetIndex });
          setPreviewViewport({ width: viewport.width, height: viewport.height });

          // Compute crop box for preview in MediaBox coordinates
          const cropBoxMediaBox = computePreviewCropBox(mediaBoxWidth, mediaBoxHeight);

          // Transform crop box from MediaBox coordinates to viewport (rendered) coordinates
          if (cropBoxMediaBox) {
            const normalizedRotation = (((rotation % 360) + 360) % 360) as 0 | 90 | 180 | 270;
            const cropBoxViewport = transformCropBoxToViewport(
              cropBoxMediaBox,
              mediaBoxWidth,
              mediaBoxHeight,
              viewport.width,
              viewport.height,
              normalizedRotation
            );
            setCropBoxPreview(cropBoxViewport);
          } else {
            setCropBoxPreview(null);
          }
        }
      } catch {
        if (!cancelled) {
          setPreviewData({ file: targetFile, dataUrl: null, pageIndex: targetIndex });
          setCropBoxPreview(null);
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }

    void renderPreview();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [activePdfFile, previewPageIndex, computePreviewCropBox]);

  // Load PDF document for thumbnails and dimensions
  useEffect(() => {
    if (!activePdfFile) return;

    const targetFile = activePdfFile;
    let cancelled = false;
    let loadingTask: {
      destroy: () => Promise<void>;
      promise: Promise<import("pdfjs-dist").PDFDocumentProxy>;
    } | null = null;

    async function loadDocument() {
      try {
        const pdfjs = await getPdfJs();
        const buf = await targetFile.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(buf) });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        const count = doc.numPages;
        const dims: Array<{ width: number; height: number }> = [];
        const rotations: number[] = [];

        for (let i = 1; i <= count; i += 1) {
          const page = await doc.getPage(i);
          const unrotated = page.getViewport({ scale: 1.0, rotation: 0 });
          dims.push({ width: unrotated.width, height: unrotated.height });
          rotations.push(page.rotate);
          page.cleanup();
        }

        await doc.cleanup();
        if (!cancelled) {
          setPageDimensions(dims);
          setPageRotations(rotations);
          setThumbItems(
            Array.from({ length: count }, (_, i) => ({
              uid: `crop-page-${i + 1}`,
              sourceIndex: i,
              originalPageNumber: i + 1,
            }))
          );
          setSelectedUids(new Set());
          setPreviewPageIndex(0);
        }
      } catch {
        if (!cancelled) {
          setPageDimensions([]);
          setPageRotations([]);
          setThumbItems([]);
        }
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [activePdfFile]);

  const handleFileChange = useCallback((file: File | null) => {
    setActivePdfFile((prev) => {
      if (prev === file) return prev;
      if (!file) {
        setThumbItems([]);
        setSelectedUids(new Set());
        setPageDimensions([]);
        setPageRotations([]);
        setPreviewData(null);
        setCropBoxPreview(null);
      }
      return file;
    });
  }, []);

  const handleToggleSelect = useCallback((uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }, []);

  const handleScopeChange = (nextScope: CropScope) => {
    setScope(nextScope);
    if (nextScope === "selected" && selectedUids.size > 0) {
      const nums = thumbItems
        .filter((item) => selectedUids.has(item.uid))
        .map((item) => item.originalPageNumber)
        .join(", ");
      setPageRange(nums);
    }
  };

  const handleMarginChange = (side: keyof CropMargins, value: string) => {
    const ptValue = parseDimensionSafe(value, unit);
    setMarginsPt((prev) => ({
      ...prev,
      [side]: ptValue,
    }));
  };

  const handleResetMargins = () => {
    setMarginsPt(DEFAULT_MARGINS_PT);
  };

  const handlePresetChange = (nextPreset: CropPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== "custom") {
      setCustomWidthPt(0);
      setCustomHeightPt(0);
    }
  };

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Crop PDF"
      disabled={!isCropSettingsValid}
      onProcess={async (files) => {
        const file = files[0];
        const options: CropPdfOptions = {
          scope,
          pageRange: scope === "range" ? pageRange : undefined,
          preset,
          customDimensions:
            preset === "custom" && customWidthPt > 0 && customHeightPt > 0
              ? { width: customWidthPt, height: customHeightPt }
              : undefined,
          margins: marginsPt,
          currentPageIndex: scope === "current" ? previewPageIndex : undefined,
          selectedIndices:
            scope === "selected" ? Array.from(selectedUids).map((uid) => {
              const item = thumbItems.find((t) => t.uid === uid);
              return item?.sourceIndex ?? 0;
            }) : undefined,
        };
        return cropPdfFile(file, options);
      }}
      renderControls={({ files, isProcessing }) => {
        const currentFile = files[0]?.file ?? null;

        const currentPageDims = pageDimensions[previewPageIndex] ?? { width: 0, height: 0 };
        const currentPageRotation = pageRotations[previewPageIndex] ?? 0;
        const cropBox = cropBoxPreview;

        return (
          <div className="space-y-5">
            <FileSyncEffect file={currentFile} onFileChange={handleFileChange} />
            {/* Scope Selector */}
            <div className="space-y-1.5">
              <label htmlFor="crop-scope" className="text-sm font-medium text-foreground">
                Pages to Crop
              </label>
              <div className="flex flex-wrap gap-2">
                {([
                  ["all", "All Pages"],
                  ["current", "Current Page"],
                  ["selected", "Selected Pages"],
                  ["range", "Custom Range"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => handleScopeChange(value as CropScope)}
                    className={cn(
                      "inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors",
                      scope === value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-secondary disabled:opacity-50"
                    )}
                  >
                    {scope === value && <Target className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {scope === "current" && thumbItems.length > 0 && (
              <div className="space-y-1.5">
                <label htmlFor="crop-current-page" className="text-sm font-medium text-foreground">
                  Current Page (1–{thumbItems.length})
                </label>
                <input
                  id="crop-current-page"
                  type="number"
                  min={1}
                  max={thumbItems.length}
                  value={currentPage}
                  disabled={isProcessing}
                  onChange={(e) => setCurrentPage(Math.max(1, Math.min(thumbItems.length, Number(e.target.value) || 1)))}
                  className="h-10 w-full max-w-xs rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            )}

            {scope === "selected" && (
              <div className="space-y-1.5">
                <p className="text-sm text-muted-foreground">
                  {selectedUids.size} page{selectedUids.size !== 1 ? "s" : ""} selected from thumbnails below
                </p>
                <button
                  type="button"
                  disabled={isProcessing || selectedUids.size === 0}
                  onClick={() => setSelectedUids(new Set())}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear Selection</span>
                </button>
              </div>
            )}

            {scope === "range" && (
              <div className="space-y-1.5">
                <label htmlFor="crop-page-range" className="text-sm font-medium text-foreground">
                  Page Range (e.g. 1-3, 5, 7-9)
                </label>
                <input
                  id="crop-page-range"
                  type="text"
                  value={pageRange}
                  disabled={isProcessing}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder="1-3, 5"
                  className="h-10 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            )}

            {/* Crop Presets */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground flex items-center gap-1.5">
                Crop Preset
                <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </label>
              <div className="flex flex-wrap gap-2">
                {(["a4", "a5", "letter", "square", "custom"] as CropPreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={isProcessing}
                    onClick={() => handlePresetChange(p)}
                    className={cn(
                      "inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors",
                      preset === p
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-secondary disabled:opacity-50"
                    )}
                  >
                    {preset === p && <Target className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{PRESET_LABELS[p]}</span>
                  </button>
                ))}
              </div>
            </div>

            {preset === "custom" && (
              <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="crop-custom-width" className="text-sm font-medium text-foreground">
                    Custom Width ({unit})
                  </label>
                  <input
                    id="crop-custom-width"
                    type="number"
                    min={1}
                    step={0.1}
                    value={customWidthDisplay}
                    disabled={isProcessing}
                    onChange={(e) => setCustomWidthPt(parseDimensionSafe(e.target.value, unit))}
                    placeholder="e.g. 210"
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="crop-custom-height" className="text-sm font-medium text-foreground">
                    Custom Height ({unit})
                  </label>
                  <input
                    id="crop-custom-height"
                    type="number"
                    min={1}
                    step={0.1}
                    value={customHeightDisplay}
                    disabled={isProcessing}
                    onChange={(e) => setCustomHeightPt(parseDimensionSafe(e.target.value, unit))}
                    placeholder="e.g. 297"
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>
            )}

            {/* Margin Controls */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-foreground">
                  Crop Margins ({unit})
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isProcessing || marginsPt.top === 0 && marginsPt.bottom === 0 && marginsPt.left === 0 && marginsPt.right === 0}
                    onClick={handleResetMargins}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset Margins</span>
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing || (preset === "a4" && marginsPt.top === 0 && marginsPt.bottom === 0 && marginsPt.left === 0 && marginsPt.right === 0 && customWidthPt === 0 && customHeightPt === 0)}
                    onClick={() => {
                      handleResetMargins();
                      setPreset("a4");
                      setCustomWidthPt(0);
                      setCustomHeightPt(0);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset All</span>
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(["top", "bottom", "left", "right"] as const).map((side) => (
                  <div key={side} className="space-y-1.5">
                    <label htmlFor={`crop-margin-${side}`} className="text-sm font-medium text-foreground capitalize">
                      {side}
                    </label>
                    <input
                      id={`crop-margin-${side}`}
                      type="number"
                      min={0}
                      step={0.1}
                      value={marginsDisplay[side]}
                      disabled={isProcessing}
                      onChange={(e) => handleMarginChange(side, e.target.value)}
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Unit Selector */}
            <div className="space-y-1.5">
              <label htmlFor="crop-unit" className="text-sm font-medium text-foreground">
                Unit
              </label>
              <select
                id="crop-unit"
                value={unit}
                disabled={isProcessing}
                onChange={(e) => setUnit(e.target.value as "pt" | "mm" | "in")}
                className="h-10 w-full max-w-xs rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {UNIT_OPTIONS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>


            {cropValidationError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {cropValidationError}
              </div>
            )}

            {/* Preview & Thumbnails */}
            {currentFile && (
              <div className="grid gap-4 rounded-xl border border-border bg-background p-4 lg:grid-cols-12">
                <div className="space-y-2 lg:col-span-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Crop Preview (Page {previewPageIndex + 1})
                    </h3>
                    <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={showPreview}
                        onChange={(e) => setShowPreview(e.target.checked)}
                        className="h-4 w-4 rounded border-input bg-background text-primary focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <span>Show crop overlay</span>
                    </label>
                  </div>

                  <div
                    data-testid="crop-live-preview"
                    className="relative mx-auto flex aspect-[3/4] max-h-72 w-full max-w-[220px] items-center justify-center overflow-hidden rounded-lg border border-border bg-white shadow-xs"
                  >
                    {previewLoading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden="true" />
                    ) : previewData?.dataUrl ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          ref={previewImgRef}
                          src={previewData.dataUrl}
                          alt={`PDF page ${previewPageIndex + 1} preview`}
                          className="h-full w-full object-contain"
                          onLoad={computeImgLayout}
                        />
                        {showPreview && cropBox && imgLayout && previewViewport && (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute border-2 border-dashed border-primary/80 bg-primary/5"
                            style={{
                              left: `${imgLayout.left + (cropBox.x / previewViewport.width) * imgLayout.width}px`,
                              top: `${imgLayout.top + (cropBox.y / previewViewport.height) * imgLayout.height}px`,
                              width: `${(cropBox.width / previewViewport.width) * imgLayout.width}px`,
                              height: `${(cropBox.height / previewViewport.height) * imgLayout.height}px`,
                            }}
                          >
                            <div className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] text-primary font-medium whitespace-nowrap">
                              {formatDimension(cropBox.width, "mm")} × {formatDimension(cropBox.height, "mm")}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">Page {previewPageIndex + 1} Preview</span>
                    )}
                  </div>

                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span>Original: {formatDimension(currentPageDims.width, unit)} × {formatDimension(currentPageDims.height, unit)}</span>
                    {cropBox && (
                      <span>Cropped: {formatDimension(cropBox.width, unit)} × {formatDimension(cropBox.height, unit)}</span>
                    )}
                    {currentPageRotation !== 0 && (
                      <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-primary">
                        <ImageIcon className="h-2.5 w-2.5" aria-hidden="true" />
                        {currentPageRotation}°
                      </span>
                    )}
                  </div>

                  <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                    <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Dashed outline shows crop area. Margins crop inward from page edges.
                      Preset dimensions are applied as maximum bounds.
                    </span>
                  </p>
                </div>

                <div className="space-y-2 lg:col-span-7">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Document Pages ({thumbItems.length})
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isProcessing || thumbItems.length === 0}
                        onClick={() => setSelectedUids(new Set(thumbItems.map((t) => t.uid)))}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                      >
                        <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Select All</span>
                      </button>
                      <button
                        type="button"
                        disabled={isProcessing || selectedUids.size === 0}
                        onClick={() => setSelectedUids(new Set())}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-secondary disabled:opacity-50"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                  <PdfThumbnailGrid
                    file={currentFile}
                    items={thumbItems}
                    selectedUids={selectedUids}
                    onToggleSelect={handleToggleSelect}
                    onDocumentLoaded={(count) => {
                      if (thumbItems.length === 0) {
                        setThumbItems(
                          Array.from({ length: count }, (_, i) => ({
                            uid: `crop-page-${i + 1}`,
                            sourceIndex: i,
                            originalPageNumber: i + 1,
                          }))
                        );
                      }
                    }}
                    disabled={isProcessing}
                  />
                </div>
              </div>
            )}
          </div>
        );
      }}
    />
  );
}
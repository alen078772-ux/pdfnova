"use client";

import { useEffect, useState } from "react";
import { Image as ImageIcon, Info, Loader2, Type } from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import {
  watermarkPdfFile,
  type WatermarkFontFamily,
  type WatermarkHorizontalPosition,
  type WatermarkMode,
  type WatermarkPageScope,
  type WatermarkPlacement,
  type WatermarkVerticalPosition,
} from "@/lib/processors/pdf/watermark-pdf";
import { readFileAsBytes } from "@/lib/processors/shared/files";
import type { ToolUploadConfig } from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface WatermarkPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const FONT_PREVIEW_FAMILY: Record<WatermarkFontFamily, string> = {
  helvetica: "sans-serif",
  "helvetica-bold": "sans-serif",
  times: "Georgia, serif",
  courier: "ui-monospace, monospace",
};

export function WatermarkPdfWorkspace({
  toolName,
  uploadConfig,
}: WatermarkPdfWorkspaceProps) {
  const [mode, setMode] = useState<WatermarkMode>("text");
  const [text, setText] = useState("CONFIDENTIAL");
  const [fontSize, setFontSize] = useState(42);
  const [fontFamily, setFontFamily] =
    useState<WatermarkFontFamily>("helvetica-bold");
  const [colorHex, setColorHex] = useState("#4f46e5");
  const [opacity, setOpacity] = useState(0.3);
  const [placement, setPlacement] = useState<WatermarkPlacement>("diagonal");
  const [rotation, setRotation] = useState(45);
  const [horizontalPosition, setHorizontalPosition] =
    useState<WatermarkHorizontalPosition>("center");
  const [verticalPosition, setVerticalPosition] =
    useState<WatermarkVerticalPosition>("middle");
  const [marginPt, setMarginPt] = useState(36);
  const [scope, setScope] = useState<WatermarkPageScope>("all");
  const [pageRange, setPageRange] = useState("1");

  const [imageBytes, setImageBytes] = useState<Uint8Array | undefined>(undefined);
  const [imageMime, setImageMime] = useState<"image/png" | "image/jpeg">(
    "image/png"
  );
  const [imageScale, setImageScale] = useState(0.35);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const [previewData, setPreviewData] = useState<{
    file: File;
    dataUrl: string | null;
  } | null>(null);
  const [activePdfFile, setActivePdfFile] = useState<File | null>(null);
  const [thumbItems, setThumbItems] = useState<
    Array<{ uid: string; sourceIndex: number; originalPageNumber: number }>
  >([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());

  // Revoke watermark image preview object URL on change or unmount
  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  // Render page 1 preview for live watermark overlay
  useEffect(() => {
    if (!activePdfFile) {
      return;
    }

    const targetFile = activePdfFile;
    let cancelled = false;
    let loadingTask: { destroy: () => Promise<void>; promise: Promise<import("pdfjs-dist").PDFDocumentProxy> } | null =
      null;

    async function renderPreview() {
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
        const page = await doc.getPage(1);
        const viewport = page.getViewport({ scale: 0.7 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext("2d");
        let dataUrl: string | null = null;
        if (ctx) {
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        }
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;
        await doc.cleanup();
        if (!cancelled) {
          setPreviewData({ file: targetFile, dataUrl });
        }
      } catch {
        if (!cancelled) {
          setPreviewData({ file: targetFile, dataUrl: null });
        }
      }
    }

    void renderPreview();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [activePdfFile]);

  const firstPageThumb =
    activePdfFile && previewData?.file === activePdfFile
      ? previewData.dataUrl
      : null;
  const previewLoading = Boolean(
    activePdfFile && previewData?.file !== activePdfFile
  );

  const handleWatermarkImageChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    setImageError(null);
    if (!file) {
      setImageBytes(undefined);
      setImagePreviewUrl(null);
      return;
    }

    const lower = file.name.toLowerCase();
    const isPng = file.type === "image/png" || lower.endsWith(".png");
    const isJpg =
      file.type === "image/jpeg" ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg");

    if (!isPng && !isJpg) {
      setImageError("Unsupported image format. Select a PNG or JPG image.");
      setImageBytes(undefined);
      setImagePreviewUrl(null);
      return;
    }

    try {
      const bytes = await readFileAsBytes(file);
      setImageMime(isPng ? "image/png" : "image/jpeg");
      setImageBytes(bytes);
      setImagePreviewUrl(URL.createObjectURL(file));
    } catch {
      setImageError("Could not read the selected image file.");
    }
  };

  const handlePlacementChange = (next: WatermarkPlacement) => {
    setPlacement(next);
    if (next === "diagonal" || next === "tiled") {
      setRotation(45);
      setHorizontalPosition("center");
      setVerticalPosition("middle");
    } else if (next === "center" || next === "horizontal") {
      setRotation(0);
      setHorizontalPosition("center");
      setVerticalPosition("middle");
    }
  };

  const justifyClass =
    horizontalPosition === "left"
      ? "justify-start"
      : horizontalPosition === "right"
        ? "justify-end"
        : "justify-center";
  const itemsClass =
    verticalPosition === "top"
      ? "items-start"
      : verticalPosition === "bottom"
        ? "items-end"
        : "items-center";

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Add Watermark"
      onProcess={(files) =>
        watermarkPdfFile(files[0], {
          mode,
          text,
          fontSize,
          fontFamily,
          opacity,
          colorHex,
          placement,
          rotation,
          horizontalPosition,
          verticalPosition,
          marginPt,
          scope,
          pageRange: scope === "selected" ? pageRange : undefined,
          imageBytes: mode === "image" ? imageBytes : undefined,
          imageMime: mode === "image" ? imageMime : undefined,
          imageScale: mode === "image" ? imageScale : undefined,
        })
      }
      renderControls={({ files, isProcessing }) => {
        const currentFile = files[0]?.file ?? null;
        if (currentFile !== activePdfFile) {
          queueMicrotask(() => {
            setActivePdfFile(currentFile);
            setThumbItems([]);
            setSelectedUids(new Set());
          });
        }

        return (
          <div className="space-y-5">
            {/* Mode Switcher */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("text")}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors",
                  mode === "text"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-secondary"
                )}
              >
                <Type className="h-4 w-4" aria-hidden="true" />
                <span>Text Watermark</span>
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setMode("image")}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors",
                  mode === "image"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-secondary"
                )}
              >
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                <span>Image Watermark</span>
              </button>
            </div>

            {/* Controls Grid */}
            <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-3">
              {mode === "text" ? (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-text"
                      className="text-sm font-medium text-foreground"
                    >
                      Watermark Text
                    </label>
                    <input
                      id="wm-text"
                      type="text"
                      value={text}
                      disabled={isProcessing}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="CONFIDENTIAL"
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-font"
                      className="text-sm font-medium text-foreground"
                    >
                      Font Family
                    </label>
                    <select
                      id="wm-font"
                      value={fontFamily}
                      disabled={isProcessing}
                      onChange={(e) =>
                        setFontFamily(e.target.value as WatermarkFontFamily)
                      }
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      <option value="helvetica-bold">Helvetica Bold</option>
                      <option value="helvetica">Helvetica Regular</option>
                      <option value="times">Times Roman Bold</option>
                      <option value="courier">Courier Bold</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-color"
                      className="text-sm font-medium text-foreground"
                    >
                      Text Color
                    </label>
                    <input
                      id="wm-color"
                      type="color"
                      value={colorHex}
                      disabled={isProcessing}
                      onChange={(e) => setColorHex(e.target.value)}
                      className="h-10 w-full cursor-pointer rounded-lg border border-input bg-card p-1"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-size"
                      className="text-sm font-medium text-foreground"
                    >
                      Font Size ({fontSize}pt)
                    </label>
                    <input
                      id="wm-size"
                      type="range"
                      min={12}
                      max={96}
                      step={2}
                      value={fontSize}
                      disabled={isProcessing}
                      onChange={(e) => setFontSize(Number(e.target.value))}
                      className="h-10 w-full accent-primary"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label
                      htmlFor="wm-image-file"
                      className="text-sm font-medium text-foreground"
                    >
                      Watermark Image (PNG or JPG)
                    </label>
                    <input
                      id="wm-image-file"
                      type="file"
                      accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                      disabled={isProcessing}
                      onChange={handleWatermarkImageChange}
                      className="block w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary"
                    />
                    {imageError && (
                      <p className="text-xs text-destructive">{imageError}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-image-scale"
                      className="text-sm font-medium text-foreground"
                    >
                      Image Width ({Math.round(imageScale * 100)}%)
                    </label>
                    <input
                      id="wm-image-scale"
                      type="range"
                      min={0.1}
                      max={0.85}
                      step={0.05}
                      value={imageScale}
                      disabled={isProcessing}
                      onChange={(e) => setImageScale(Number(e.target.value))}
                      className="h-10 w-full accent-primary"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="wm-placement"
                  className="text-sm font-medium text-foreground"
                >
                  Placement Preset
                </label>
                <select
                  id="wm-placement"
                  value={placement}
                  disabled={isProcessing}
                  onChange={(e) =>
                    handlePlacementChange(e.target.value as WatermarkPlacement)
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="diagonal">Diagonal (45°)</option>
                  <option value="center">Center</option>
                  <option value="horizontal">Horizontal (0°)</option>
                  <option value="tiled">Tiled Pattern (3×3)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="wm-rotation"
                  className="text-sm font-medium text-foreground"
                >
                  Rotation ({rotation}°)
                </label>
                <input
                  id="wm-rotation"
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={rotation}
                  disabled={isProcessing}
                  onChange={(e) => setRotation(Number(e.target.value))}
                  className="h-10 w-full accent-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="wm-opacity"
                  className="text-sm font-medium text-foreground"
                >
                  Opacity ({Math.round(opacity * 100)}%)
                </label>
                <input
                  id="wm-opacity"
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={opacity}
                  disabled={isProcessing}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                  className="h-10 w-full accent-primary"
                />
              </div>

              {placement !== "tiled" && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-hpos"
                      className="text-sm font-medium text-foreground"
                    >
                      Horizontal Position
                    </label>
                    <select
                      id="wm-hpos"
                      value={horizontalPosition}
                      disabled={isProcessing}
                      onChange={(e) =>
                        setHorizontalPosition(
                          e.target.value as WatermarkHorizontalPosition
                        )
                      }
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="wm-vpos"
                      className="text-sm font-medium text-foreground"
                    >
                      Vertical Position
                    </label>
                    <select
                      id="wm-vpos"
                      value={verticalPosition}
                      disabled={isProcessing}
                      onChange={(e) =>
                        setVerticalPosition(
                          e.target.value as WatermarkVerticalPosition
                        )
                      }
                      className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                    >
                      <option value="top">Top</option>
                      <option value="middle">Middle</option>
                      <option value="bottom">Bottom</option>
                    </select>
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="wm-margin"
                  className="text-sm font-medium text-foreground"
                >
                  Margin ({marginPt}pt)
                </label>
                <input
                  id="wm-margin"
                  type="number"
                  min={0}
                  max={200}
                  value={marginPt}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setMarginPt(Math.max(0, Math.min(200, Number(e.target.value) || 0)))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="wm-scope"
                  className="text-sm font-medium text-foreground"
                >
                  Target Pages
                </label>
                <select
                  id="wm-scope"
                  value={scope}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setScope(e.target.value as WatermarkPageScope)
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="all">All pages</option>
                  <option value="first">First page only</option>
                  <option value="last">Last page only</option>
                  <option value="odd">Odd pages</option>
                  <option value="even">Even pages</option>
                  <option value="selected">Custom page range</option>
                </select>
              </div>

              {scope === "selected" && (
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
                  <label
                    htmlFor="wm-pages"
                    className="text-sm font-medium text-foreground"
                  >
                    Page Range (e.g. 1-3, 5)
                  </label>
                  <input
                    id="wm-pages"
                    type="text"
                    value={pageRange}
                    disabled={isProcessing}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder="1-3, 5"
                    className="h-10 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  />
                </div>
              )}
            </div>

            {/* Live Approximate Preview & Page Thumbnails */}
            {currentFile && (
              <div className="grid gap-4 rounded-xl border border-border bg-background p-4 lg:grid-cols-12">
                <div className="space-y-2 lg:col-span-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                      Live Watermark Preview (Page 1)
                    </h3>
                  </div>

                  <div
                    data-testid="watermark-live-preview"
                    className="relative mx-auto flex aspect-[3/4] max-h-72 w-full max-w-[220px] items-center justify-center overflow-hidden rounded-lg border border-border bg-white shadow-xs"
                  >
                    {previewLoading ? (
                      <Loader2
                        className="h-5 w-5 animate-spin text-muted-foreground"
                        aria-hidden="true"
                      />
                    ) : firstPageThumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={firstPageThumb}
                        alt="PDF page 1 preview"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Page 1 Preview
                      </span>
                    )}

                    {/* Approximate Watermark Overlay */}
                    {placement === "tiled" ? (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-3 grid grid-cols-3 grid-rows-3 place-items-center overflow-hidden"
                      >
                        {Array.from({ length: 9 }).map((_, idx) => (
                          <div
                            key={idx}
                            style={{
                              opacity,
                              transform: `rotate(${-rotation}deg)`,
                              color: colorHex,
                              fontFamily: FONT_PREVIEW_FAMILY[fontFamily],
                              fontWeight: fontFamily === "helvetica" ? 400 : 700,
                            }}
                            className="truncate text-[10px]"
                          >
                            {mode === "text" ? (
                              text || "CONFIDENTIAL"
                            ) : imagePreviewUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={imagePreviewUrl}
                                alt=""
                                className="h-5 w-auto object-contain"
                              />
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div
                        aria-hidden="true"
                        className={cn(
                          "pointer-events-none absolute inset-4 flex overflow-hidden",
                          justifyClass,
                          itemsClass
                        )}
                      >
                        {mode === "text" ? (
                          <span
                            style={{
                              opacity,
                              color: colorHex,
                              fontSize: `${Math.max(10, Math.round(fontSize * 0.35))}px`,
                              fontFamily: FONT_PREVIEW_FAMILY[fontFamily],
                              fontWeight: fontFamily === "helvetica" ? 400 : 700,
                              transform: `rotate(${-rotation}deg)`,
                            }}
                            className="whitespace-nowrap select-none"
                          >
                            {text || "CONFIDENTIAL"}
                          </span>
                        ) : imagePreviewUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={imagePreviewUrl}
                            alt=""
                            style={{
                              opacity,
                              width: `${Math.round(imageScale * 100)}%`,
                              transform: `rotate(${-rotation}deg)`,
                            }}
                            className="h-auto object-contain"
                          />
                        ) : null}
                      </div>
                    )}
                  </div>

                  <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Approximate preview — final PDF rendering uses exact
                      vector/image coordinates.
                    </span>
                  </p>
                </div>

                <div className="space-y-2 lg:col-span-7">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                    Document Pages ({thumbItems.length || "..."})
                  </h3>
                  <PdfThumbnailGrid
                    file={currentFile}
                    items={thumbItems}
                    selectedUids={selectedUids}
                    onToggleSelect={(uid) => {
                      setSelectedUids((prev) => {
                        const next = new Set(prev);
                        if (next.has(uid)) next.delete(uid);
                        else next.add(uid);
                        const nums = thumbItems
                          .filter((item) => next.has(item.uid))
                          .map((item) => item.originalPageNumber);
                        if (nums.length > 0) {
                          setScope("selected");
                          setPageRange(nums.join(", "));
                        }
                        return next;
                      });
                    }}
                    onDocumentLoaded={(count) => {
                      setThumbItems(
                        Array.from({ length: count }, (_, i) => ({
                          uid: `wm-page-${i + 1}`,
                          sourceIndex: i,
                          originalPageNumber: i + 1,
                        }))
                      );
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

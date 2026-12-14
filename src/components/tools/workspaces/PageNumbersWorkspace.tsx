"use client";

import { useEffect, useState } from "react";
import { Info, Loader2 } from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import { PdfThumbnailGrid } from "@/components/tools/shared/PdfThumbnailGrid";
import {
  addPageNumbersFile,
  formatPageNumberLabel,
  type HorizontalPosition,
  type PageNumberFontFamily,
  type PageNumberScope,
  type PageNumberStyle,
  type VerticalPosition,
} from "@/lib/processors/pdf/page-numbers";
import { getPdfJs } from "@/lib/processors/pdf/pdfjs";
import type { ToolUploadConfig } from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface PageNumbersWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const FONT_PREVIEW_FAMILY: Record<PageNumberFontFamily, string> = {
  helvetica: "sans-serif",
  "helvetica-bold": "sans-serif",
  times: "Georgia, serif",
  courier: "ui-monospace, monospace",
};

export function PageNumbersWorkspace({
  toolName,
  uploadConfig,
}: PageNumbersWorkspaceProps) {
  const [verticalPosition, setVerticalPosition] =
    useState<VerticalPosition>("bottom");
  const [horizontalPosition, setHorizontalPosition] =
    useState<HorizontalPosition>("center");
  const [startNumber, setStartNumber] = useState(1);
  const [numberStyle, setNumberStyle] = useState<PageNumberStyle>("arabic");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [includeTotal, setIncludeTotal] = useState(false);
  const [customFormat, setCustomFormat] = useState("");
  const [fontSize, setFontSize] = useState(12);
  const [fontFamily, setFontFamily] =
    useState<PageNumberFontFamily>("helvetica");
  const [colorHex, setColorHex] = useState("#111827");
  const [marginPt, setMarginPt] = useState(28);
  const [offsetXPt, setOffsetXPt] = useState(0);
  const [offsetYPt, setOffsetYPt] = useState(0);
  const [backgroundPill, setBackgroundPill] = useState(false);
  const [skipFirstPage, setSkipFirstPage] = useState(false);
  const [skipLastPage, setSkipLastPage] = useState(false);
  const [scope, setScope] = useState<PageNumberScope>("all");
  const [pageRange, setPageRange] = useState("1");

  const [activePdfFile, setActivePdfFile] = useState<File | null>(null);
  const [previewData, setPreviewData] = useState<{
    file: File;
    dataUrl: string | null;
    totalPages: number;
  } | null>(null);
  const [thumbItems, setThumbItems] = useState<
    Array<{ uid: string; sourceIndex: number; originalPageNumber: number }>
  >([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!activePdfFile) {
      return;
    }

    const targetFile = activePdfFile;
    let cancelled = false;
    let loadingTask: {
      destroy: () => Promise<void>;
      promise: Promise<import("pdfjs-dist").PDFDocumentProxy>;
    } | null = null;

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
        const total = doc.numPages;
        await doc.cleanup();
        if (!cancelled) {
          setPreviewData({ file: targetFile, dataUrl, totalPages: total });
        }
      } catch {
        if (!cancelled) {
          setPreviewData({ file: targetFile, dataUrl: null, totalPages: 1 });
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
  const previewTotalPages =
    activePdfFile && previewData?.file === activePdfFile
      ? previewData.totalPages
      : Math.max(1, thumbItems.length);

  const sampleLabel = formatPageNumberLabel(startNumber, previewTotalPages, {
    format: customFormat.trim() || undefined,
    numberStyle,
    prefix,
    suffix,
    includeTotal,
  });

  const justifyClass =
    horizontalPosition === "left"
      ? "justify-start"
      : horizontalPosition === "right"
        ? "justify-end"
        : "justify-center";
  const itemsClass =
    verticalPosition === "top" ? "items-start" : "items-end";

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Add Page Numbers"
      onProcess={(files) =>
        addPageNumbersFile(files[0], {
          verticalPosition,
          horizontalPosition,
          startNumber,
          fontSize,
          colorHex,
          fontFamily,
          numberStyle,
          prefix,
          suffix,
          includeTotal,
          format: customFormat.trim() || undefined,
          marginPt,
          offsetXPt,
          offsetYPt,
          backgroundPill,
          skipFirstPage,
          skipLastPage,
          scope,
          pageRange: scope === "selected" ? pageRange : undefined,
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
            <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="pn-start"
                  className="text-sm font-medium text-foreground"
                >
                  Starting Number
                </label>
                <input
                  id="pn-start"
                  type="number"
                  min={1}
                  value={startNumber}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setStartNumber(Math.max(1, Number(e.target.value) || 1))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-style"
                  className="text-sm font-medium text-foreground"
                >
                  Number Format
                </label>
                <select
                  id="pn-style"
                  value={numberStyle}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setNumberStyle(e.target.value as PageNumberStyle)
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="arabic">1, 2, 3 (Arabic)</option>
                  <option value="roman-upper">I, II, III (Roman Upper)</option>
                  <option value="roman-lower">i, ii, iii (Roman Lower)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-font"
                  className="text-sm font-medium text-foreground"
                >
                  Font Family
                </label>
                <select
                  id="pn-font"
                  value={fontFamily}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setFontFamily(e.target.value as PageNumberFontFamily)
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="helvetica">Helvetica Regular</option>
                  <option value="helvetica-bold">Helvetica Bold</option>
                  <option value="times">Times Roman</option>
                  <option value="courier">Courier</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-prefix"
                  className="text-sm font-medium text-foreground"
                >
                  Prefix (optional)
                </label>
                <input
                  id="pn-prefix"
                  type="text"
                  value={prefix}
                  disabled={isProcessing}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="Page "
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-suffix"
                  className="text-sm font-medium text-foreground"
                >
                  Suffix (optional)
                </label>
                <input
                  id="pn-suffix"
                  type="text"
                  value={suffix}
                  disabled={isProcessing}
                  onChange={(e) => setSuffix(e.target.value)}
                  placeholder=" • KagojKit"
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-format"
                  className="text-sm font-medium text-foreground"
                >
                  Custom Template (optional)
                </label>
                <input
                  id="pn-format"
                  type="text"
                  value={customFormat}
                  disabled={isProcessing}
                  onChange={(e) => setCustomFormat(e.target.value)}
                  placeholder="{n} of {total}"
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-vertical"
                  className="text-sm font-medium text-foreground"
                >
                  Vertical Position
                </label>
                <select
                  id="pn-vertical"
                  value={verticalPosition}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setVerticalPosition(e.target.value as VerticalPosition)
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                >
                  <option value="bottom">Bottom</option>
                  <option value="top">Top</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-horizontal"
                  className="text-sm font-medium text-foreground"
                >
                  Horizontal Alignment
                </label>
                <select
                  id="pn-horizontal"
                  value={horizontalPosition}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setHorizontalPosition(e.target.value as HorizontalPosition)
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
                  htmlFor="pn-margin"
                  className="text-sm font-medium text-foreground"
                >
                  Margin ({marginPt}pt)
                </label>
                <input
                  id="pn-margin"
                  type="number"
                  min={8}
                  max={180}
                  value={marginPt}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setMarginPt(Math.max(8, Math.min(180, Number(e.target.value) || 28)))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-offset-x"
                  className="text-sm font-medium text-foreground"
                >
                  X Offset ({offsetXPt}pt)
                </label>
                <input
                  id="pn-offset-x"
                  type="number"
                  min={-120}
                  max={120}
                  value={offsetXPt}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setOffsetXPt(Math.max(-120, Math.min(120, Number(e.target.value) || 0)))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-offset-y"
                  className="text-sm font-medium text-foreground"
                >
                  Y Offset ({offsetYPt}pt)
                </label>
                <input
                  id="pn-offset-y"
                  type="number"
                  min={-120}
                  max={120}
                  value={offsetYPt}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setOffsetYPt(Math.max(-120, Math.min(120, Number(e.target.value) || 0)))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-size"
                  className="text-sm font-medium text-foreground"
                >
                  Font Size ({fontSize}pt)
                </label>
                <input
                  id="pn-size"
                  type="number"
                  min={8}
                  max={36}
                  value={fontSize}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setFontSize(Math.max(8, Math.min(36, Number(e.target.value) || 12)))
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-color"
                  className="text-sm font-medium text-foreground"
                >
                  Text Color
                </label>
                <input
                  id="pn-color"
                  type="color"
                  value={colorHex}
                  disabled={isProcessing}
                  onChange={(e) => setColorHex(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-lg border border-input bg-card p-1"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="pn-scope"
                  className="text-sm font-medium text-foreground"
                >
                  Target Pages
                </label>
                <select
                  id="pn-scope"
                  value={scope}
                  disabled={isProcessing}
                  onChange={(e) => setScope(e.target.value as PageNumberScope)}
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
                <div className="space-y-1.5">
                  <label
                    htmlFor="pn-pages"
                    className="text-sm font-medium text-foreground"
                  >
                    Page Range (e.g. 1-3, 5)
                  </label>
                  <input
                    id="pn-pages"
                    type="text"
                    value={pageRange}
                    disabled={isProcessing}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder="1-3, 5"
                    className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-1 sm:col-span-2 lg:col-span-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={includeTotal}
                    disabled={isProcessing}
                    onChange={(e) => setIncludeTotal(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <span>Show total pages (e.g. 1 / {previewTotalPages})</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={backgroundPill}
                    disabled={isProcessing}
                    onChange={(e) => setBackgroundPill(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <span>Subtle background label behind number</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={skipFirstPage}
                    disabled={isProcessing}
                    onChange={(e) => setSkipFirstPage(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <span>Skip first page (cover)</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={skipLastPage}
                    disabled={isProcessing}
                    onChange={(e) => setSkipLastPage(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <span>Skip last page</span>
                </label>
              </div>
            </div>

            {currentFile && (
              <div className="grid gap-4 rounded-xl border border-border bg-background p-4 lg:grid-cols-12">
                <div className="space-y-2 lg:col-span-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
                    Live Placement Preview (Label: {sampleLabel})
                  </h3>

                  <div
                    data-testid="page-numbers-live-preview"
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

                    <div
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute inset-3 flex overflow-hidden",
                        justifyClass,
                        itemsClass
                      )}
                    >
                      <span
                        style={{
                          color: colorHex,
                          fontSize: `${Math.max(9, Math.round(fontSize * 0.75))}px`,
                          fontFamily: FONT_PREVIEW_FAMILY[fontFamily],
                          fontWeight: fontFamily === "helvetica-bold" ? 700 : 400,
                        }}
                        className={cn(
                          "whitespace-nowrap select-none",
                          backgroundPill
                            ? "rounded border border-slate-200 bg-white/85 px-1.5 py-0.5 shadow-2xs"
                            : ""
                        )}
                      >
                        {sampleLabel}
                      </span>
                    </div>
                  </div>

                  <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Approximate preview — final PDF rendering uses exact point
                      margins and offsets.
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
                          uid: `pn-page-${i + 1}`,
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

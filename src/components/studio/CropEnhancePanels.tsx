"use client";

import { useRef, useState } from "react";
import {
  Check,
  Crop,
  Redo2,
  RotateCcw,
  RotateCw,
  Scan,
  Sparkles,
  Undo2,
  ZoomIn,
} from "lucide-react";
import { useStudioBlobUrl } from "@/components/studio/useStudioBlobUrl";
import {
  applyEnhanceSettings,
  applyPerspectiveCrop,
  detectDocumentCorners,
} from "@/lib/studio/image-ops";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import {
  DEFAULT_CROP_CORNERS,
  DEFAULT_ENHANCE_SETTINGS,
  type EnhancePreset,
  type EnhanceSettings,
  type Point2D,
  type QuadCorners,
  type StudioPageItem,
} from "@/types/studio";

interface CropPanelProps {
  readonly page: StudioPageItem | null;
  readonly onUpdatePage: (
    pageId: string,
    updater: (prev: StudioPageItem) => StudioPageItem
  ) => void;
  readonly onCommitBlob: (
    pageId: string,
    blob: Blob,
    width: number,
    height: number
  ) => void;
}

export function CropPanel({
  page,
  onUpdatePage,
  onCommitBlob,
}: CropPanelProps) {
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [previewRotation, setPreviewRotation] = useState<0 | 90 | 180 | 270>(0);
  const [status, setStatus] = useState<string | null>(null);
  const [croppedPreviewBlob, setCroppedPreviewBlob] = useState<Blob | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const origUrl = useStudioBlobUrl(page?.originalBlob ?? null);
  const croppedUrl = useStudioBlobUrl(croppedPreviewBlob ?? page?.currentBlob ?? null);

  if (!page) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Select or import a document page in the Documents tab to use Smart Crop.
      </div>
    );
  }

  const corners = page.corners;

  const updateCorner = (idx: number, next: Point2D) => {
    const clamped: Point2D = {
      x: Math.min(0.99, Math.max(0.01, next.x)),
      y: Math.min(0.99, Math.max(0.01, next.y)),
    };
    const updated = corners.map((c, i) => (i === idx ? clamped : c)) as unknown as QuadCorners;
    onUpdatePage(page.id, (p) => ({ ...p, corners: updated }));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingIdx === null || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const y = (e.clientY - rect.top) / Math.max(1, rect.height);
    updateCorner(draggingIdx, { x, y });
  };

  const handleAutoDetect = async () => {
    setBusy(true);
    setStatus("Detecting document boundaries locally...");
    try {
      const res = await detectDocumentCorners(page.originalBlob);
      onUpdatePage(page.id, (p) => ({ ...p, corners: res.corners }));
      setStatus(
        res.detected
          ? "Document boundaries detected. Adjust corners manually if needed."
          : "Automatic edge contrast was low; loaded default corners for manual adjustment."
      );
    } catch (err) {
      setStatus(getErrorMessage(err, "Corner detection failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCrop = async () => {
    setBusy(true);
    setStatus("Applying perspective correction locally...");
    try {
      const result = await applyPerspectiveCrop(
        page.originalBlob,
        page.corners,
        previewRotation
      );
      setCroppedPreviewBlob(result.blob);
      onCommitBlob(page.id, result.blob, result.width, result.height);
      setStatus(`Perspective crop applied (${result.width} × ${result.height} px).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Perspective crop failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleResetCrop = () => {
    onUpdatePage(page.id, (p) => ({ ...p, corners: DEFAULT_CROP_CORNERS }));
    setPreviewRotation(0);
    setZoom(1);
    setCroppedPreviewBlob(null);
    setStatus("Crop corners reset.");
  };

  const polygonPoints = corners
    .map((c) => `${(c.x * 100).toFixed(2)},${(c.y * 100).toFixed(2)}`)
    .join(" ");

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="card-title text-foreground">Smart Document Crop &amp; Perspective</h2>
          <p className="text-xs text-muted-foreground">
            Drag the 4 corner handles on the original image or use Auto Detect.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleAutoDetect}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-50"
          >
            <Scan className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Auto Detect</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setPreviewRotation((r) => ((r + 90) % 360) as 0 | 90 | 180 | 270)
            }
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-50"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rotate ({previewRotation}°)</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleResetCrop}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Crop</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleApplyCrop}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Crop className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Processing..." : "Apply Perspective Crop"}</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <ZoomIn className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <label htmlFor="crop-zoom" className="text-xs font-medium">
          Preview Zoom ({zoom.toFixed(1)}×)
        </label>
        <input
          id="crop-zoom"
          type="range"
          min={1}
          max={2.2}
          step={0.1}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="w-40 accent-primary"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">
            Original &amp; 4-Corner Selection
          </p>
          <div className="overflow-auto rounded-xl border border-border bg-muted/40 p-2">
            <div
              ref={containerRef}
              onPointerMove={handlePointerMove}
              onPointerUp={() => setDraggingIdx(null)}
              onPointerLeave={() => setDraggingIdx(null)}
              style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}
              className="relative mx-auto inline-block select-none touch-none"
            >
              {origUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={origUrl}
                  alt="Original document for cropping"
                  className="block max-h-96 w-auto rounded-lg"
                  draggable={false}
                />
              ) : null}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <polygon
                  points={polygonPoints}
                  fill="rgba(5, 150, 105, 0.14)"
                  stroke="#059669"
                  strokeWidth="0.9"
                />
              </svg>
              {corners.map((corner, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Corner ${idx + 1} handle`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setDraggingIdx(idx);
                  }}
                  style={{
                    left: `${corner.x * 100}%`,
                    top: `${corner.y * 100}%`,
                  }}
                  className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white bg-primary shadow-md active:cursor-grabbing"
                />
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">
            Cropped Result Preview
          </p>
          <div className="flex min-h-64 items-center justify-center rounded-xl border border-border bg-muted/40 p-3">
            {croppedUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={croppedUrl}
                alt="Cropped preview"
                className="max-h-96 rounded-lg object-contain"
              />
            ) : (
              <span className="text-xs text-muted-foreground">No preview</span>
            )}
          </div>
        </div>
      </div>

      {status ? (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}

interface EnhancePanelProps {
  readonly page: StudioPageItem | null;
  readonly onCommitBlob: (
    pageId: string,
    blob: Blob,
    width: number,
    height: number,
    enhance?: EnhanceSettings
  ) => void;
  readonly onUndo: (pageId: string) => void;
  readonly onRedo: (pageId: string) => void;
}

const PRESETS: ReadonlyArray<{ id: EnhancePreset; label: string }> = [
  { id: "none", label: "Original" },
  { id: "auto", label: "Auto Enhance" },
  { id: "scan", label: "Document Scan" },
  { id: "bg-clean", label: "BG Cleanup" },
  { id: "grayscale", label: "Grayscale" },
  { id: "bw", label: "Black & White" },
];

export function EnhancePanel({
  page,
  onCommitBlob,
  onUndo,
  onRedo,
}: EnhancePanelProps) {
  const [settings, setSettings] = useState<EnhanceSettings>(
    page?.enhance ?? DEFAULT_ENHANCE_SETTINGS
  );
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const beforeUrl = useStudioBlobUrl(page?.currentBlob ?? null);
  const afterUrl = useStudioBlobUrl(previewBlob ?? page?.currentBlob ?? null);

  if (!page) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
        Select or import a document page in the Documents tab to enhance it.
      </div>
    );
  }

  const runPreview = async (next: EnhanceSettings) => {
    setSettings(next);
    setBusy(true);
    try {
      const out = await applyEnhanceSettings(page.currentBlob, next);
      setPreviewBlob(out);
    } catch (err) {
      setStatus(getErrorMessage(err, "Preview failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    setBusy(true);
    setStatus("Applying enhancements locally...");
    try {
      const out = previewBlob ?? (await applyEnhanceSettings(page.currentBlob, settings));
      onCommitBlob(page.id, out, page.width, page.height, settings);
      setPreviewBlob(null);
      setStatus("Enhancements applied to page.");
    } catch (err) {
      setStatus(getErrorMessage(err, "Failed to apply enhancements."));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    setSettings(DEFAULT_ENHANCE_SETTINGS);
    setPreviewBlob(null);
    setStatus("Enhancement controls reset.");
  };

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="card-title text-foreground">Enhance / Auto Restore</h2>
          <p className="text-xs text-muted-foreground">
            Original image is preserved until you click Apply.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={page.historyIndex <= 0 || busy}
            onClick={() => onUndo(page.id)}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            disabled={page.historyIndex >= page.history.length - 1 || busy}
            onClick={() => onRedo(page.id)}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Redo</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleReset}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-medium hover:bg-secondary disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleApply}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Processing..." : "Apply"}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => runPreview({ ...settings, preset: preset.id })}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              settings.preset === preset.id
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-background text-foreground hover:bg-secondary"
            }`}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs font-medium">
          <span>Brightness ({settings.brightness})</span>
          <input
            type="range"
            min={-60}
            max={60}
            value={settings.brightness}
            onChange={(e) =>
              runPreview({ ...settings, brightness: Number(e.target.value) })
            }
            className="w-full accent-primary"
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span>Contrast ({settings.contrast})</span>
          <input
            type="range"
            min={-60}
            max={80}
            value={settings.contrast}
            onChange={(e) =>
              runPreview({ ...settings, contrast: Number(e.target.value) })
            }
            className="w-full accent-primary"
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span>Sharpness ({settings.sharpness})</span>
          <input
            type="range"
            min={0}
            max={100}
            value={settings.sharpness}
            onChange={(e) =>
              runPreview({ ...settings, sharpness: Number(e.target.value) })
            }
            className="w-full accent-primary"
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span>Saturation ({settings.saturation})</span>
          <input
            type="range"
            min={-100}
            max={100}
            value={settings.saturation}
            onChange={(e) =>
              runPreview({ ...settings, saturation: Number(e.target.value) })
            }
            className="w-full accent-primary"
          />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 text-center">
          <p className="text-xs font-semibold text-muted-foreground">Before</p>
          {beforeUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={beforeUrl}
              alt="Before enhancement"
              className="mx-auto max-h-80 rounded-xl border border-border object-contain"
            />
          ) : null}
        </div>
        <div className="space-y-1.5 text-center">
          <p className="text-xs font-semibold text-muted-foreground">After Preview</p>
          {afterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={afterUrl}
              alt="After enhancement preview"
              className="mx-auto max-h-80 rounded-xl border border-border object-contain"
            />
          ) : null}
        </div>
      </div>

      {status ? (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}

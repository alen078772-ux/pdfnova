"use client";

import { useState } from "react";
import { FileDown, Printer, RotateCw, Upload } from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { useStudioBlobUrl } from "@/components/studio/useStudioBlobUrl";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize } from "@/lib/processors/shared/files";
import { PAPER_PRESETS_MM, resolvePaperSizeMm } from "@/lib/studio/image-ops";
import { exportDuplexPdf, exportStudioPdf } from "@/lib/studio/pdf-export";
import type { ProcessingResult } from "@/types/file-tool";
import type {
  AlignX,
  AlignY,
  DuplexSettings,
  ExportSettings,
  PaperPresetId,
  StudioPageItem,
} from "@/types/studio";

interface ExportPanelProps {
  readonly projectName: string;
  readonly pages: readonly StudioPageItem[];
  readonly settings: ExportSettings;
  readonly onChange: (next: ExportSettings) => void;
}

export function ExportPanel({
  projectName,
  pages,
  settings,
  onChange,
}: ExportPanelProps) {
  const [busy, setBusy] = useState(false);
  const [pdfResult, setPdfResult] = useState<ProcessingResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const resolved = resolvePaperSizeMm(settings);
  const pdfUrl = useStudioBlobUrl(pdfResult?.blob ?? null);

  const handleExport = async () => {
    setBusy(true);
    setStatus("Generating multi-page PDF locally...");
    try {
      const result = await exportStudioPdf(pages, settings, projectName);
      setPdfResult(result);
      setStatus(
        `PDF ready: ${result.filename} (${formatFileSize(result.blob.size)}, ${resolved.widthMm}×${resolved.heightMm} mm).`
      );
    } catch (err) {
      setStatus(getErrorMessage(err, "PDF export failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="card-title text-foreground">Export Studio (PDF)</h2>
          <p className="text-xs text-muted-foreground">
            Paper: {resolved.widthMm} × {resolved.heightMm} mm ({settings.orientation}) •{" "}
            {pages.length} {pages.length === 1 ? "page" : "pages"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || pages.length === 0}
            onClick={handleExport}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Generating PDF..." : "Export PDF"}</span>
          </button>
          {pdfResult ? (
            <DownloadButton
              result={pdfResult}
              label={`Download PDF (${formatFileSize(pdfResult.blob.size)})`}
            />
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs font-medium">
          <span>Paper Preset</span>
          <select
            value={settings.paperPreset}
            onChange={(e) =>
              onChange({ ...settings, paperPreset: e.target.value as PaperPresetId })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            {Object.entries(PAPER_PRESETS_MM).map(([id, info]) => (
              <option key={id} value={id}>
                {info.label}
              </option>
            ))}
            <option value="custom">Custom (mm)</option>
          </select>
        </label>

        {settings.paperPreset === "custom" ? (
          <>
            <label className="space-y-1 text-xs font-medium">
              <span>Custom Width (mm)</span>
              <input
                type="number"
                min={40}
                max={1000}
                value={settings.customWidthMm}
                onChange={(e) =>
                  onChange({ ...settings, customWidthMm: Number(e.target.value) })
                }
                className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Custom Height (mm)</span>
              <input
                type="number"
                min={40}
                max={1000}
                value={settings.customHeightMm}
                onChange={(e) =>
                  onChange({ ...settings, customHeightMm: Number(e.target.value) })
                }
                className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
              />
            </label>
          </>
        ) : null}

        <label className="space-y-1 text-xs font-medium">
          <span>Orientation</span>
          <select
            value={settings.orientation}
            onChange={(e) =>
              onChange({
                ...settings,
                orientation: e.target.value as "portrait" | "landscape",
              })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Images Per Sheet</span>
          <select
            value={settings.imagesPerSheet}
            onChange={(e) =>
              onChange({
                ...settings,
                imagesPerSheet: Number(e.target.value) as 1 | 2 | 4,
              })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value={1}>1 per page</option>
            <option value={2}>2 per sheet</option>
            <option value={4}>4 per sheet</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Margin ({settings.marginMm} mm)</span>
          <input
            type="range"
            min={0}
            max={40}
            value={settings.marginMm}
            onChange={(e) =>
              onChange({ ...settings, marginMm: Number(e.target.value) })
            }
            className="h-9 w-full accent-primary"
          />
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Scaling Mode</span>
          <select
            value={settings.scaleMode}
            onChange={(e) =>
              onChange({
                ...settings,
                scaleMode: e.target.value as "fit" | "fill" | "custom",
              })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="fit">Fit to page</option>
            <option value="fill">Fill cell</option>
            <option value="custom">Custom scale</option>
          </select>
        </label>

        {settings.scaleMode === "custom" ? (
          <label className="space-y-1 text-xs font-medium">
            <span>Scale ({Math.round(settings.customScale * 100)}%)</span>
            <input
              type="range"
              min={0.3}
              max={1.2}
              step={0.05}
              value={settings.customScale}
              onChange={(e) =>
                onChange({ ...settings, customScale: Number(e.target.value) })
              }
              className="h-9 w-full accent-primary"
            />
          </label>
        ) : null}

        <label className="space-y-1 text-xs font-medium">
          <span>Horizontal Align</span>
          <select
            value={settings.alignX}
            onChange={(e) =>
              onChange({ ...settings, alignX: e.target.value as AlignX })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Vertical Align</span>
          <select
            value={settings.alignY}
            onChange={(e) =>
              onChange({ ...settings, alignY: e.target.value as AlignY })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="top">Top</option>
            <option value="center">Center</option>
            <option value="bottom">Bottom</option>
          </select>
        </label>
      </div>

      {pdfUrl ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Generated PDF Preview
            </p>
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener"
              className="text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              Open PDF in New Tab
            </a>
          </div>
          <iframe
            src={pdfUrl}
            title="Exported PDF preview"
            className="h-96 w-full rounded-xl border border-border bg-white"
          />
          <p className="text-[11px] text-muted-foreground">
            On iOS Safari, inline PDF previews may show only the first page — use{" "}
            <span className="font-medium">Open PDF in New Tab</span> for the full multi-page viewer.
          </p>
        </div>
      ) : null}

      {status ? (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      ) : null}
    </div>
  );
}

interface PrintPanelProps {
  readonly pages: readonly StudioPageItem[];
  readonly duplex: DuplexSettings;
  readonly exportSettings: ExportSettings;
  readonly onChange: (next: DuplexSettings) => void;
}

export function PrintPanel({
  pages,
  duplex,
  exportSettings,
  onChange,
}: PrintPanelProps) {
  const [busy, setBusy] = useState(false);
  const [duplexPdf, setDuplexPdf] = useState<ProcessingResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const frontPage =
    pages.find((p) => p.id === duplex.frontPageId) ?? pages[0] ?? null;
  const frontUrl = useStudioBlobUrl(frontPage?.currentBlob ?? null);
  const backUrl = useStudioBlobUrl(duplex.backBlob);

  const handleBackFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onChange({
      ...duplex,
      enabled: true,
      backBlob: file,
      backName: file.name,
    });
    setDuplexPdf(null);
  };

  const handleExportDuplex = async () => {
    if (!frontPage) {
      setStatus("Import at least one front page first.");
      return;
    }
    setBusy(true);
    setStatus("Building 2-page duplex-ready PDF locally...");
    try {
      const res = await exportDuplexPdf(frontPage, duplex, exportSettings);
      setDuplexPdf(res);
      setStatus(`Duplex PDF ready: ${res.filename} (${formatFileSize(res.blob.size)}).`);
    } catch (err) {
      setStatus(getErrorMessage(err, "Duplex PDF export failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="card-title text-foreground">Print &amp; Duplex (Both-Side) Studio</h2>
          <p className="text-xs text-muted-foreground">
            Prepare front/back alignment and print via your browser&apos;s print dialog.
            Note: Web browsers cannot force physical printer hardware duplexing—select
            two-sided printing in your OS print dialog if supported.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-medium hover:bg-secondary"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Print Dialog</span>
          </button>
          <button
            type="button"
            disabled={busy || !frontPage || !duplex.backBlob}
            onClick={handleExportDuplex}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Generating..." : "Generate Duplex PDF"}</span>
          </button>
          {duplexPdf ? (
            <DownloadButton
              result={duplexPdf}
              label={`Download Duplex PDF (${formatFileSize(duplexPdf.blob.size)})`}
            />
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={duplex.enabled}
            onChange={(e) => onChange({ ...duplex, enabled: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          <span>Enable Both-Side (Duplex)</span>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Front Page</span>
          <select
            value={frontPage?.id ?? ""}
            onChange={(e) => onChange({ ...duplex, frontPageId: e.target.value })}
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            {pages.length === 0 ? (
              <option value="">No pages imported</option>
            ) : (
              pages.map((p, idx) => (
                <option key={p.id} value={p.id}>
                  Page {idx + 1}: {p.name}
                </option>
              ))
            )}
          </select>
        </label>

        <div className="space-y-1 text-xs font-medium">
          <span>Back Image</span>
          <label className="flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-card px-3 text-xs hover:bg-secondary">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="truncate">{duplex.backName ?? "Select Back Image"}</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleBackFile}
              className="sr-only"
            />
          </label>
        </div>

        <label className="space-y-1 text-xs font-medium">
          <span>Back Scale ({Math.round(duplex.backScale * 100)}%)</span>
          <input
            type="range"
            min={0.4}
            max={1.3}
            step={0.05}
            value={duplex.backScale}
            onChange={(e) =>
              onChange({ ...duplex, backScale: Number(e.target.value) })
            }
            className="h-9 w-full accent-primary"
          />
        </label>

        <button
          type="button"
          onClick={() =>
            onChange({
              ...duplex,
              backRotation: ((duplex.backRotation + 90) % 360) as 0 | 90 | 180 | 270,
            })
          }
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium hover:bg-secondary"
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back Rotation ({duplex.backRotation}°)</span>
        </button>

        <label className="space-y-1 text-xs font-medium">
          <span>Back Horizontal Align</span>
          <select
            value={duplex.alignX}
            onChange={(e) =>
              onChange({ ...duplex, alignX: e.target.value as AlignX })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>

        <label className="space-y-1 text-xs font-medium">
          <span>Back Vertical Align</span>
          <select
            value={duplex.alignY}
            onChange={(e) =>
              onChange({ ...duplex, alignY: e.target.value as AlignY })
            }
            className="h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            <option value="top">Top</option>
            <option value="center">Center</option>
            <option value="bottom">Bottom</option>
          </select>
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 text-center">
          <p className="text-xs font-semibold text-muted-foreground">Front Preview</p>
          <div className="flex min-h-56 items-center justify-center rounded-xl border border-border bg-white p-3">
            {frontUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={frontUrl}
                alt="Front print preview"
                className="max-h-72 object-contain"
              />
            ) : (
              <span className="text-xs text-muted-foreground">No front page</span>
            )}
          </div>
        </div>

        <div className="space-y-1.5 text-center">
          <p className="text-xs font-semibold text-muted-foreground">Back Preview</p>
          <div className="flex min-h-56 items-center justify-center rounded-xl border border-border bg-white p-3">
            {backUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={backUrl}
                alt="Back print preview"
                style={{
                  transform: `rotate(${duplex.backRotation}deg) scale(${duplex.backScale})`,
                }}
                className="max-h-72 object-contain transition-transform"
              />
            ) : (
              <span className="text-xs text-muted-foreground">
                Select a back image to preview
              </span>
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

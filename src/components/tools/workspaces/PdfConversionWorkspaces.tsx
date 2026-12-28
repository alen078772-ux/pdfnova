"use client";

import { useState } from "react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { pdfFileToPng } from "@/lib/processors/pdf/pdf-to-png";
import { pdfFileToWebp, type WebpQualityPreset } from "@/lib/processors/pdf/pdf-to-webp";
import { pdfFileToText } from "@/lib/processors/pdf/pdf-to-text";
import { pdfFileToSvg } from "@/lib/processors/pdf/pdf-to-svg";
import type { ToolUploadConfig } from "@/types/file-tool";

export interface PdfConversionWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function PdfToPngWorkspace({ toolName, uploadConfig }: PdfConversionWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [dpi, setDpi] = useState<number>(150);
  const [quality] = useState<number>(0.92);
  const [background, setBackground] = useState<"transparent" | "white" | "custom">("white");
  const [customBackgroundColor, setCustomBackgroundColor] = useState<string>("#ffffff");
  const [pageSelectionMode, setPageSelectionMode] = useState<"all" | "range">("all");
  const [pageRange, setPageRange] = useState<string>("");

  const renderControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="pdf-png-dpi" className="text-sm font-medium text-foreground">
          Resolution (DPI)
        </label>
        <select
          id="pdf-png-dpi"
          value={dpi}
          disabled={isProcessing}
          onChange={(e) => setDpi(Number(e.target.value))}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value={72}>72 DPI (Draft)</option>
          <option value={96}>96 DPI (Standard)</option>
          <option value={150}>150 DPI (Balanced)</option>
          <option value={200}>200 DPI (High)</option>
          <option value={300}>300 DPI (Print Quality)</option>
          <option value={600}>600 DPI (Ultra)</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pdf-png-bg" className="text-sm font-medium text-foreground">
          Background
        </label>
        <select
          id="pdf-png-bg"
          value={background}
          disabled={isProcessing}
          onChange={(e) => setBackground(e.target.value as "transparent" | "white" | "custom")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="white">White</option>
          <option value="transparent">Transparent</option>
          <option value="custom">Custom Color</option>
        </select>
      </div>

      {background === "custom" && (
        <div className="space-y-1.5">
          <label htmlFor="pdf-png-custom-bg" className="text-sm font-medium text-foreground">
            Background Hex Color
          </label>
          <input
            id="pdf-png-custom-bg"
            type="text"
            value={customBackgroundColor}
            disabled={isProcessing}
            onChange={(e) => setCustomBackgroundColor(e.target.value)}
            placeholder="#ffffff"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor="pdf-png-pages" className="text-sm font-medium text-foreground">
          Pages to Convert
        </label>
        <select
          id="pdf-png-pages"
          value={pageSelectionMode}
          disabled={isProcessing}
          onChange={(e) => setPageSelectionMode(e.target.value as "all" | "range")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">All Pages</option>
          <option value="range">Custom Range</option>
        </select>
      </div>

      {pageSelectionMode === "range" && (
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="pdf-png-range" className="text-sm font-medium text-foreground">
            Page Range
          </label>
          <input
            id="pdf-png-range"
            type="text"
            value={pageRange}
            disabled={isProcessing}
            onChange={(e) => setPageRange(e.target.value)}
            placeholder="e.g. 1-3, 5, 7-10"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch toolName={toolName} mode={workMode} onChange={setWorkMode} />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-png-pages"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderControls}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await pdfFileToPng(file, {
              dpi,
              quality,
              background,
              customBackgroundColor,
              pageSelectionMode,
              pageRange,
            });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Convert to PNG"
          onProcess={(files) =>
            pdfFileToPng(files[0], {
              dpi,
              quality,
              background,
              customBackgroundColor,
              pageSelectionMode,
              pageRange,
            })
          }
          renderControls={({ isProcessing }) => renderControls(isProcessing)}
        />
      )}
    </div>
  );
}

export function PdfToWebpWorkspace({ toolName, uploadConfig }: PdfConversionWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [qualityPreset, setQualityPreset] = useState<WebpQualityPreset>("balanced");
  const [scale, setScale] = useState<number>(1.5);
  const [pageSelectionMode, setPageSelectionMode] = useState<"all" | "range">("all");
  const [pageRange, setPageRange] = useState<string>("");

  const renderControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="pdf-webp-preset" className="text-sm font-medium text-foreground">
          Quality Preset
        </label>
        <select
          id="pdf-webp-preset"
          value={qualityPreset}
          disabled={isProcessing}
          onChange={(e) => setQualityPreset(e.target.value as WebpQualityPreset)}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="high">High Quality (92%)</option>
          <option value="balanced">Balanced (75%)</option>
          <option value="small">Small File Size (50%)</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pdf-webp-scale" className="text-sm font-medium text-foreground">
          Render Scale
        </label>
        <select
          id="pdf-webp-scale"
          value={scale}
          disabled={isProcessing}
          onChange={(e) => setScale(Number(e.target.value))}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value={1}>1x (Standard)</option>
          <option value={1.5}>1.5x (Balanced)</option>
          <option value={2}>2x (High)</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pdf-webp-pages" className="text-sm font-medium text-foreground">
          Pages to Convert
        </label>
        <select
          id="pdf-webp-pages"
          value={pageSelectionMode}
          disabled={isProcessing}
          onChange={(e) => setPageSelectionMode(e.target.value as "all" | "range")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">All Pages</option>
          <option value="range">Custom Range</option>
        </select>
      </div>

      {pageSelectionMode === "range" && (
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="pdf-webp-range" className="text-sm font-medium text-foreground">
            Page Range
          </label>
          <input
            id="pdf-webp-range"
            type="text"
            value={pageRange}
            disabled={isProcessing}
            onChange={(e) => setPageRange(e.target.value)}
            placeholder="e.g. 1-3, 5, 7-10"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch toolName={toolName} mode={workMode} onChange={setWorkMode} />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-webp-pages"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderControls}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await pdfFileToWebp(file, {
              qualityPreset,
              scale,
              pageSelectionMode,
              pageRange,
            });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Convert to WebP"
          onProcess={(files) =>
            pdfFileToWebp(files[0], {
              qualityPreset,
              scale,
              pageSelectionMode,
              pageRange,
            })
          }
          renderControls={({ isProcessing }) => renderControls(isProcessing)}
        />
      )}
    </div>
  );
}

export function PdfToTextWorkspace({ toolName, uploadConfig }: PdfConversionWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [extractionMode, setExtractionMode] = useState<"layout" | "raw">("layout");
  const [pageSelectionMode, setPageSelectionMode] = useState<"all" | "range">("all");
  const [pageRange, setPageRange] = useState<string>("");

  const renderControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="pdf-text-mode" className="text-sm font-medium text-foreground">
          Extraction Mode
        </label>
        <select
          id="pdf-text-mode"
          value={extractionMode}
          disabled={isProcessing}
          onChange={(e) => setExtractionMode(e.target.value as "layout" | "raw")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="layout">Layout-Aware (Preserve structure)</option>
          <option value="raw">Raw Stream (Continuous text)</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="pdf-text-pages" className="text-sm font-medium text-foreground">
          Pages to Extract
        </label>
        <select
          id="pdf-text-pages"
          value={pageSelectionMode}
          disabled={isProcessing}
          onChange={(e) => setPageSelectionMode(e.target.value as "all" | "range")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">All Pages</option>
          <option value="range">Custom Range</option>
        </select>
      </div>

      {pageSelectionMode === "range" && (
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="pdf-text-range" className="text-sm font-medium text-foreground">
            Page Range
          </label>
          <input
            id="pdf-text-range"
            type="text"
            value={pageRange}
            disabled={isProcessing}
            onChange={(e) => setPageRange(e.target.value)}
            placeholder="e.g. 1-3, 5, 7-10"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch toolName={toolName} mode={workMode} onChange={setWorkMode} />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-text-extracts"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderControls}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await pdfFileToText(file, {
              extractionMode,
              pageSelectionMode,
              pageRange,
            });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Extract Text"
          onProcess={(files) =>
            pdfFileToText(files[0], {
              extractionMode,
              pageSelectionMode,
              pageRange,
            })
          }
          renderControls={({ isProcessing }) => renderControls(isProcessing)}
        />
      )}
    </div>
  );
}

export function PdfToSvgWorkspace({ toolName, uploadConfig }: PdfConversionWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [pageSelectionMode, setPageSelectionMode] = useState<"all" | "range">("all");
  const [pageRange, setPageRange] = useState<string>("");

  const renderControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="pdf-svg-pages" className="text-sm font-medium text-foreground">
          Pages to Convert
        </label>
        <select
          id="pdf-svg-pages"
          value={pageSelectionMode}
          disabled={isProcessing}
          onChange={(e) => setPageSelectionMode(e.target.value as "all" | "range")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">All Pages</option>
          <option value="range">Custom Range</option>
        </select>
      </div>

      {pageSelectionMode === "range" && (
        <div className="space-y-1.5 sm:col-span-2">
          <label htmlFor="pdf-svg-range" className="text-sm font-medium text-foreground">
            Page Range
          </label>
          <input
            id="pdf-svg-range"
            type="text"
            value={pageRange}
            disabled={isProcessing}
            onChange={(e) => setPageRange(e.target.value)}
            placeholder="e.g. 1-3, 5, 7-10"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch toolName={toolName} mode={workMode} onChange={setWorkMode} />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-svg-pages"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderControls}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await pdfFileToSvg(file, {
              pageSelectionMode,
              pageRange,
            });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Convert to SVG"
          onProcess={(files) =>
            pdfFileToSvg(files[0], {
              pageSelectionMode,
              pageRange,
            })
          }
          renderControls={({ isProcessing }) => renderControls(isProcessing)}
        />
      )}
    </div>
  );
}
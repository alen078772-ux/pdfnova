"use client";

import { useState } from "react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import { deletePdfPagesFile } from "@/lib/processors/pdf/delete-pdf-pages";
import {
  jpgFilesToPdf,
  type JpgToPdfOrientation,
  type JpgToPdfPageSize,
} from "@/lib/processors/pdf/jpg-to-pdf";
import { mergePdfFiles } from "@/lib/processors/pdf/merge-pdf";
import { pdfFileToImage } from "@/lib/processors/pdf/pdf-to-jpg";
import {
  rotatePdfFile,
  type RotationAngle,
} from "@/lib/processors/pdf/rotate-pdf";
import { splitPdfFile, type SplitMode } from "@/lib/processors/pdf/split-pdf";
import type { ToolUploadConfig } from "@/types/file-tool";

export interface CorePdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function MergePdfWorkspace({
  toolName,
  uploadConfig,
}: CorePdfWorkspaceProps) {
  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Merge PDFs"
      minFiles={2}
      onProcess={(files) => mergePdfFiles(files)}
      renderControls={({ files }) => (
        <p className="text-muted-desc">
          {files.length < 2
            ? "Select at least 2 PDF files. Pages will be merged in the selected order."
            : `${files.length} PDF files ready to merge in order.`}
        </p>
      )}
    />
  );
}

export function SplitPdfWorkspace({
  toolName,
  uploadConfig,
}: CorePdfWorkspaceProps) {
  const [mode, setMode] = useState<SplitMode>("range-single");
  const [pageRange, setPageRange] = useState("1-2");

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Split PDF"
      onProcess={(files) =>
        splitPdfFile(files[0], {
          mode,
          pageRange: mode === "all-pages" ? undefined : pageRange,
        })
      }
      renderControls={({ isProcessing }) => (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="split-mode"
              className="text-sm font-medium text-foreground"
            >
              Split Mode
            </label>
            <select
              id="split-mode"
              value={mode}
              disabled={isProcessing}
              onChange={(e) => setMode(e.target.value as SplitMode)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="range-single">
                Extract range as single PDF
              </option>
              <option value="range-separate">
                Extract range as separate PDFs (ZIP)
              </option>
              <option value="all-pages">
                Split every page into separate PDFs (ZIP)
              </option>
            </select>
          </div>

          {mode !== "all-pages" ? (
            <div className="space-y-1.5">
              <label
                htmlFor="split-range"
                className="text-sm font-medium text-foreground"
              >
                Pages or Ranges (1-based)
              </label>
              <input
                id="split-range"
                type="text"
                value={pageRange}
                disabled={isProcessing}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder="e.g. 1-3, 5"
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          ) : null}
        </div>
      )}
    />
  );
}

export function RotatePdfWorkspace({
  toolName,
  uploadConfig,
}: CorePdfWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [angle, setAngle] = useState<RotationAngle>(90);
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [pageRange, setPageRange] = useState("1");

  const singleUploadConfig: ToolUploadConfig = {
    ...uploadConfig,
    multiple: false,
    inputGuidance:
      "Accepted format: Single PDF up to 50 MB. Switch to Batch Queue for multiple files.",
  };

  const validateBatchSettings = (): string | null => {
    if (scope === "selected" && pageRange.trim().length === 0) {
      return "Enter at least one page number or range for selected-page rotation.";
    }
    return null;
  };

  const renderRotateControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-3">
      <div className="space-y-1.5">
        <label
          htmlFor="rotate-angle"
          className="text-sm font-medium text-foreground"
        >
          Rotation Angle
        </label>
        <select
          id="rotate-angle"
          value={angle}
          disabled={isProcessing}
          onChange={(e) => setAngle(Number(e.target.value) as RotationAngle)}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value={90}>90° Clockwise</option>
          <option value={180}>180°</option>
          <option value={270}>270° (90° Counter-clockwise)</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="rotate-scope"
          className="text-sm font-medium text-foreground"
        >
          Target Pages
        </label>
        <select
          id="rotate-scope"
          value={scope}
          disabled={isProcessing}
          onChange={(e) => setScope(e.target.value as "all" | "selected")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="all">All pages</option>
          <option value="selected">Selected pages</option>
        </select>
      </div>

      {scope === "selected" ? (
        <div className="space-y-1.5">
          <label
            htmlFor="rotate-pages"
            className="text-sm font-medium text-foreground"
          >
            Page Numbers (e.g. 1, 3-4)
          </label>
          <input
            id="rotate-pages"
            type="text"
            value={pageRange}
            disabled={isProcessing}
            onChange={(e) => setPageRange(e.target.value)}
            placeholder="e.g. 1, 3-4"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BatchModeSwitch
          toolName={toolName}
          mode={workMode}
          onChange={setWorkMode}
        />
      </div>

      {workMode === "batch" ? (
        <BatchQueueWorkspace
          toolName={toolName}
          zipBaseName="kagojkit-rotated-pdfs"
          uploadConfig={uploadConfig}
          concurrency={1}
          validateBeforeStart={validateBatchSettings}
          renderOptionsPanel={renderRotateControls}
          processFile={async (file, { signal, reportProgress }) => {
            reportProgress(15);
            const result = await rotatePdfFile(file, {
              angle,
              scope,
              pageRange: scope === "selected" ? pageRange : undefined,
              signal,
            });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={singleUploadConfig}
          actionLabel="Rotate PDF"
          onProcess={(files) =>
            rotatePdfFile(files[0], {
              angle,
              scope,
              pageRange: scope === "selected" ? pageRange : undefined,
            })
          }
          renderControls={({ isProcessing }) =>
            renderRotateControls(isProcessing)
          }
        />
      )}
    </div>
  );
}

export function DeletePdfPagesWorkspace({
  toolName,
  uploadConfig,
}: CorePdfWorkspaceProps) {
  const [pageRange, setPageRange] = useState("1");

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Delete Pages"
      onProcess={(files) => deletePdfPagesFile(files[0], pageRange)}
      renderControls={({ isProcessing }) => (
        <div className="space-y-1.5 rounded-xl border border-border bg-background p-4">
          <label
            htmlFor="delete-pages-input"
            className="text-sm font-medium text-foreground"
          >
            Pages to Remove (1-based)
          </label>
          <input
            id="delete-pages-input"
            type="text"
            value={pageRange}
            disabled={isProcessing}
            onChange={(e) => setPageRange(e.target.value)}
            placeholder="e.g. 2, 4-5"
            className="h-10 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p className="text-xs text-muted-foreground">
            At least one page must remain in the output PDF.
          </p>
        </div>
      )}
    />
  );
}

export function PdfToJpgWorkspace({
  toolName,
  uploadConfig,
}: CorePdfWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [scale, setScale] = useState(1.5);
  const [quality, setQuality] = useState(0.9);
  const [format, setFormat] = useState<"jpeg" | "png">("jpeg");

  const renderControls = (isProcessing: boolean) => (
    <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label
          htmlFor="pdf-jpg-scale"
          className="text-sm font-medium text-foreground"
        >
          Render Scale
        </label>
        <select
          id="pdf-jpg-scale"
          value={scale}
          disabled={isProcessing}
          onChange={(e) => setScale(Number(e.target.value))}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value={1}>1x (Standard)</option>
          <option value={1.5}>1.5x (Balanced)</option>
          <option value={2}>2x (High Resolution)</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="pdf-jpg-quality"
          className="text-sm font-medium text-foreground"
        >
          Quality ({Math.round(quality * 100)}%)
        </label>
        <input
          id="pdf-jpg-quality"
          type="range"
          min={0.5}
          max={1}
          step={0.05}
          value={quality}
          disabled={isProcessing}
          onChange={(e) => setQuality(Number(e.target.value))}
          className="h-10 w-full accent-primary"
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="pdf-jpg-format"
          className="text-sm font-medium text-foreground"
        >
          Output Format
        </label>
        <select
          id="pdf-jpg-format"
          value={format}
          disabled={isProcessing}
          onChange={(e) => setFormat(e.target.value as "jpeg" | "png")}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="jpeg">JPEG (Smaller file, photographic)</option>
          <option value="png">PNG (Lossless, transparency)</option>
        </select>
      </div>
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
          zipBaseName="kagojkit-image-pages"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderControls}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await pdfFileToImage(file, { scale, quality, format });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Convert to Image"
          onProcess={(files) =>
            pdfFileToImage(files[0], { scale, quality, format })
          }
          renderControls={({ isProcessing }) => renderControls(isProcessing)}
        />
      )}
    </div>
  );
}

export function JpgToPdfWorkspace({
  toolName,
  uploadConfig,
}: CorePdfWorkspaceProps) {
  const [pageSize, setPageSize] = useState<JpgToPdfPageSize>("a4");
  const [orientation, setOrientation] = useState<JpgToPdfOrientation>("auto");

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Create PDF"
      onProcess={(files) => jpgFilesToPdf(files, { pageSize, orientation })}
      renderControls={({ isProcessing }) => (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="jpg-pdf-size"
              className="text-sm font-medium text-foreground"
            >
              Page Size
            </label>
            <select
              id="jpg-pdf-size"
              value={pageSize}
              disabled={isProcessing}
              onChange={(e) =>
                setPageSize(e.target.value as JpgToPdfPageSize)
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="a4">A4</option>
              <option value="letter">US Letter</option>
              <option value="fit">Fit to Image Size</option>
            </select>
          </div>

          {pageSize !== "fit" ? (
            <div className="space-y-1.5">
              <label
                htmlFor="jpg-pdf-orientation"
                className="text-sm font-medium text-foreground"
              >
                Orientation
              </label>
              <select
                id="jpg-pdf-orientation"
                value={orientation}
                disabled={isProcessing}
                onChange={(e) =>
                  setOrientation(e.target.value as JpgToPdfOrientation)
                }
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="auto">Auto (Match Image)</option>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </div>
          ) : null}
        </div>
      )}
    />
  );
}
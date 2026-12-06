"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import {
  convertImageFiles,
  type ConvertImageFormat,
} from "@/lib/processors/image/image-converter";
import {
  resizeImageToKb,
  type ResizeImageFormat,
  type ResizeImageKbResult,
} from "@/lib/processors/image/resize-image-kb";
import type { ToolUploadConfig } from "@/types/file-tool";

export interface ImageWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const KB_PRESETS = [20, 50, 100, 200] as const;

export function ResizeImageKbWorkspace({
  toolName,
  uploadConfig,
}: ImageWorkspaceProps) {
  const [targetKb, setTargetKb] = useState(50);
  const [outputFormat, setOutputFormat] =
    useState<ResizeImageFormat>("image/jpeg");
  const [lastResult, setLastResult] = useState<ResizeImageKbResult | null>(
    null
  );

  return (
    <div className="space-y-4">
      <ActiveToolShell
        toolName={toolName}
        uploadConfig={uploadConfig}
        actionLabel="Resize to Target KB"
        onProcess={async (files) => {
          setLastResult(null);
          const result = await resizeImageToKb(files[0], {
            targetKb,
            outputFormat,
          });
          setLastResult(result);
          return result;
        }}
        renderControls={({ isProcessing }) => (
          <div className="space-y-4 rounded-xl border border-border bg-background p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Quick presets:
              </span>
              {KB_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setTargetKb(preset)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    targetKb === preset
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-foreground hover:bg-secondary"
                  }`}
                >
                  {preset} KB
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="resize-target-kb"
                  className="text-sm font-medium text-foreground"
                >
                  Target Size (KB)
                </label>
                <input
                  id="resize-target-kb"
                  type="number"
                  min={5}
                  max={10240}
                  value={targetKb}
                  disabled={isProcessing}
                  onChange={(e) => setTargetKb(Number(e.target.value) || 50)}
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="resize-format"
                  className="text-sm font-medium text-foreground"
                >
                  Output Format
                </label>
                <select
                  id="resize-format"
                  value={outputFormat}
                  disabled={isProcessing}
                  onChange={(e) =>
                    setOutputFormat(e.target.value as ResizeImageFormat)
                  }
                  className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="image/jpeg">JPG (Best for exact KB)</option>
                  <option value="image/webp">
                    WebP (Small size + transparency)
                  </option>
                  <option value="image/png">
                    PNG (Lossless + transparency)
                  </option>
                </select>
              </div>
            </div>
          </div>
        )}
      />

      {lastResult ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            lastResult.targetReached
              ? "border-success/30 bg-success/10 text-success"
              : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}
        >
          {lastResult.targetReached ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
          )}
          <span>{lastResult.note}</span>
        </div>
      ) : null}
    </div>
  );
}

export function ImageConverterWorkspace({
  toolName,
  uploadConfig,
}: ImageWorkspaceProps) {
  const [outputFormat, setOutputFormat] =
    useState<ConvertImageFormat>("image/webp");
  const [quality, setQuality] = useState(0.9);

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Convert Images"
      onProcess={(files) =>
        convertImageFiles(files, { outputFormat, quality })
      }
      renderControls={({ isProcessing }) => (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="convert-format"
              className="text-sm font-medium text-foreground"
            >
              Target Format
            </label>
            <select
              id="convert-format"
              value={outputFormat}
              disabled={isProcessing}
              onChange={(e) =>
                setOutputFormat(e.target.value as ConvertImageFormat)
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="image/webp">WebP</option>
              <option value="image/jpeg">JPG / JPEG</option>
              <option value="image/png">PNG (Preserves transparency)</option>
            </select>
          </div>

          {outputFormat !== "image/png" ? (
            <div className="space-y-1.5">
              <label
                htmlFor="convert-quality"
                className="text-sm font-medium text-foreground"
              >
                Quality ({Math.round(quality * 100)}%)
              </label>
              <input
                id="convert-quality"
                type="range"
                min={0.3}
                max={1}
                step={0.05}
                value={quality}
                disabled={isProcessing}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="h-10 w-full accent-primary"
              />
            </div>
          ) : null}
        </div>
      )}
    />
  );
}


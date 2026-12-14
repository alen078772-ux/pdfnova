"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { ActiveToolShell } from "@/components/tools/ActiveToolShell";
import {
  BatchModeSwitch,
  BatchQueueWorkspace,
  type WorkspaceProcessMode,
} from "@/components/tools/BatchQueueWorkspace";
import {
  addPageNumbersFile,
  type HorizontalPosition,
  type VerticalPosition,
} from "@/lib/processors/pdf/page-numbers";
import { protectPdfFile } from "@/lib/processors/pdf/protect-pdf";
import { unlockPdfFile } from "@/lib/processors/pdf/unlock-pdf";
import {
  watermarkPdfFile,
  type WatermarkPlacement,
} from "@/lib/processors/pdf/watermark-pdf";
import type { ToolUploadConfig } from "@/types/file-tool";

export interface SecurityPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

export function ProtectPdfWorkspace({
  toolName,
  uploadConfig,
}: SecurityPdfWorkspaceProps) {
  const [workMode, setWorkMode] = useState<WorkspaceProcessMode>("single");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(true);

  const renderProtectControls = (isProcessing: boolean) => (
    <div className="space-y-4 rounded-xl border border-border bg-background p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="protect-password"
            className="text-sm font-medium text-foreground"
          >
            Password
          </label>
          <input
            id="protect-password"
            type="password"
            value={password}
            disabled={isProcessing}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            autoComplete="new-password"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="protect-confirm-password"
            className="text-sm font-medium text-foreground"
          >
            Confirm Password
          </label>
          <input
            id="protect-confirm-password"
            type="password"
            value={confirmPassword}
            disabled={isProcessing}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter password"
            autoComplete="new-password"
            className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-6 text-sm">
        <label className="inline-flex items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={allowPrinting}
            disabled={isProcessing}
            onChange={(e) => setAllowPrinting(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span>Allow printing</span>
        </label>
        <label className="inline-flex items-center gap-2 text-foreground">
          <input
            type="checkbox"
            checked={allowCopying}
            disabled={isProcessing}
            onChange={(e) => setAllowCopying(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          <span>Allow copying text/images</span>
        </label>
      </div>

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Uses RC4 128-bit PDF encryption via @pdfsmaller/pdf-encrypt-lite
          (ASCII/Latin passwords; AES-256 and already-encrypted PDFs are not
          supported).
        </span>
      </p>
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
          zipBaseName="kagojkit-protected-pdfs"
          uploadConfig={uploadConfig}
          renderOptionsPanel={renderProtectControls}
          validateBeforeStart={() => {
            if (!password.trim()) {
              return "Enter a password before starting batch protection.";
            }
            if (password !== confirmPassword) {
              return "Password and confirmation password do not match.";
            }
            return null;
          }}
          processFile={async (file, { reportProgress }) => {
            reportProgress(25);
            const result = await protectPdfFile(file, {
              password,
              confirmPassword,
              allowPrinting,
              allowCopying,
            });
            reportProgress(100);
            return result;
          }}
        />
      ) : (
        <ActiveToolShell
          toolName={toolName}
          uploadConfig={uploadConfig}
          actionLabel="Protect PDF"
          onProcess={(files) =>
            protectPdfFile(files[0], {
              password,
              confirmPassword,
              allowPrinting,
              allowCopying,
            })
          }
          renderControls={({ isProcessing }) =>
            renderProtectControls(isProcessing)
          }
        />
      )}
    </div>
  );
}

export function UnlockPdfWorkspace({
  toolName,
  uploadConfig,
}: SecurityPdfWorkspaceProps) {
  const [password, setPassword] = useState("");

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Unlock PDF"
      onProcess={(files) => unlockPdfFile(files[0], { password })}
      renderControls={({ isProcessing }) => (
        <div className="space-y-3 rounded-xl border border-border bg-background p-4">
          <div className="space-y-1.5">
            <label
              htmlFor="unlock-password"
              className="text-sm font-medium text-foreground"
            >
              Existing PDF Password
            </label>
            <input
              id="unlock-password"
              type="password"
              value={password}
              disabled={isProcessing}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter document password"
              autoComplete="current-password"
              className="h-10 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Requires the authorized document password. Decrypted pages are
              rendered locally into a new unencrypted PDF (vector text is
              rasterized).
            </span>
          </p>
        </div>
      )}
    />
  );
}

export function WatermarkPdfWorkspace({
  toolName,
  uploadConfig,
}: SecurityPdfWorkspaceProps) {
  const [text, setText] = useState("CONFIDENTIAL");
  const [fontSize, setFontSize] = useState(42);
  const [opacity, setOpacity] = useState(0.25);
  const [colorHex, setColorHex] = useState("#4f46e5");
  const [placement, setPlacement] = useState<WatermarkPlacement>("diagonal");
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [pageRange, setPageRange] = useState("1");

  return (
    <ActiveToolShell
      toolName={toolName}
      uploadConfig={uploadConfig}
      actionLabel="Add Watermark"
      onProcess={(files) =>
        watermarkPdfFile(files[0], {
          text,
          fontSize,
          opacity,
          colorHex,
          placement,
          scope,
          pageRange: scope === "selected" ? pageRange : undefined,
        })
      }
      renderControls={({ isProcessing }) => (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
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
              htmlFor="wm-placement"
              className="text-sm font-medium text-foreground"
            >
              Placement
            </label>
            <select
              id="wm-placement"
              value={placement}
              disabled={isProcessing}
              onChange={(e) =>
                setPlacement(e.target.value as WatermarkPlacement)
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="diagonal">Diagonal (45°)</option>
              <option value="horizontal">Horizontal (0°)</option>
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
              min={14}
              max={96}
              step={2}
              value={fontSize}
              disabled={isProcessing}
              onChange={(e) => setFontSize(Number(e.target.value))}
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
              min={0.1}
              max={0.9}
              step={0.05}
              value={opacity}
              disabled={isProcessing}
              onChange={(e) => setOpacity(Number(e.target.value))}
              className="h-10 w-full accent-primary"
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
                setScope(e.target.value as "all" | "selected")
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All pages</option>
              <option value="selected">Selected pages</option>
            </select>
          </div>

          {scope === "selected" ? (
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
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
                className="h-10 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          ) : null}
        </div>
      )}
    />
  );
}

export function PageNumbersWorkspace({
  toolName,
  uploadConfig,
}: SecurityPdfWorkspaceProps) {
  const [verticalPosition, setVerticalPosition] =
    useState<VerticalPosition>("bottom");
  const [horizontalPosition, setHorizontalPosition] =
    useState<HorizontalPosition>("center");
  const [startNumber, setStartNumber] = useState(1);
  const [fontSize, setFontSize] = useState(12);
  const [colorHex, setColorHex] = useState("#0f172a");
  const [format, setFormat] = useState("Page {n} of {total}");
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [pageRange, setPageRange] = useState("1");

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
          format,
          scope,
          pageRange: scope === "selected" ? pageRange : undefined,
        })
      }
      renderControls={({ isProcessing }) => (
        <div className="grid gap-4 rounded-xl border border-border bg-background p-4 sm:grid-cols-2 lg:grid-cols-3">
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
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </div>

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
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="pn-format"
              className="text-sm font-medium text-foreground"
            >
              Format ({"{n}"} / {"{total}"})
            </label>
            <input
              id="pn-format"
              type="text"
              value={format}
              disabled={isProcessing}
              onChange={(e) => setFormat(e.target.value)}
              placeholder="Page {n} of {total}"
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              onChange={(e) => setFontSize(Number(e.target.value) || 12)}
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              onChange={(e) =>
                setScope(e.target.value as "all" | "selected")
              }
              className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">All pages</option>
              <option value="selected">Selected pages</option>
            </select>
          </div>

          {scope === "selected" ? (
            <div className="space-y-1.5 sm:col-span-2">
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
                className="h-10 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          ) : null}
        </div>
      )}
    />
  );
}


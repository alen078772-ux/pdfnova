"use client";

import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  Code2,
  Eye,
  FileCode,
  FileText,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import {
  DEFAULT_HTML_TO_PDF_OPTIONS,
  UNSUPPORTED_HTML_CSS_DISCLOSURE,
  convertHtmlSourcesToPdf,
  plainTextToSafeHtml,
  sanitizeHtmlInput,
  type HtmlPdfOrientation,
  type HtmlPdfPageSize,
  type HtmlPdfSourceMode,
  type HtmlSourceDocument,
  type HtmlToPdfExecutionResult,
  type HtmlToPdfOptions,
} from "@/lib/processors/pdf/html-to-pdf";
import type {
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface HtmlToPdfWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

const SAMPLE_HTML = `<h2 style="color: #0f172a;">KagojKit Document Report</h2>
<p>Convert <strong>HTML</strong> and <em>plain text</em> directly into a clean multi-page PDF inside your browser.</p>
<p style="background-color: #f1f5f9;">বাংলা ও ইংরেজি ইউনিকোড সাপোর্ট: কাগজকিট সম্পূর্ণ ব্রাউজারে কাজ করে এবং কোনো ফাইল সার্ভারে পাঠায় না।</p>
<ul>
  <li>100% client-side conversion with zero server uploads</li>
  <li>Automatic script stripping and external URL blocking</li>
  <li>Supports A4, Letter, Legal, custom margins, and page numbers</li>
</ul>
<table>
  <tr>
    <th>Feature</th>
    <th>Status</th>
  </tr>
  <tr>
    <td>Unicode &amp; Bengali</td>
    <td>Supported</td>
  </tr>
  <tr>
    <td>Client-Side Privacy</td>
    <td>Verified</td>
  </tr>
</table>`;

const SAMPLE_TEXT = `KagojKit Plain Text to PDF

This is a sample plain text document.
বাংলা ইউনিকোড টেক্সট: আমার সোনার বাংলা, আমি তোমায় ভালোবাসি।

Line breaks and paragraphs are preserved automatically across multiple pages.`;

export function HtmlToPdfWorkspace({
  toolName,
  uploadConfig,
}: HtmlToPdfWorkspaceProps) {
  const [sourceMode, setSourceMode] = useState<HtmlPdfSourceMode>("html");
  const [htmlInput, setHtmlInput] = useState<string>(SAMPLE_HTML);
  const [textInput, setTextInput] = useState<string>(SAMPLE_TEXT);
  const [uploadedFiles, setUploadedFiles] = useState<SelectedFileItem[]>([]);
  const [options, setOptions] = useState<HtmlToPdfOptions>(
    DEFAULT_HTML_TO_PDF_OPTIONS
  );
  const [showPreview, setShowPreview] = useState<boolean>(true);
  const [progress, setProgress] = useState<number>(0);
  const [processingState, setProcessingState] =
    useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string | undefined>(
    undefined
  );
  const [execution, setExecution] = useState<HtmlToPdfExecutionResult | null>(
    null
  );

  const previewSanitization = useMemo(() => {
    if (sourceMode === "html") {
      return sanitizeHtmlInput(htmlInput);
    }
    if (sourceMode === "text") {
      return sanitizeHtmlInput(plainTextToSafeHtml(textInput));
    }
    return null;
  }, [htmlInput, sourceMode, textInput]);

  const handleFilesChange = useCallback((files: readonly SelectedFileItem[]) => {
    setUploadedFiles([...files]);
    setExecution(null);
    setProcessingState("idle");
    setStatusMessage(undefined);
  }, []);

  const updateMargin = (
    side: keyof HtmlToPdfOptions["marginsMm"],
    rawValue: string
  ) => {
    const parsed = Number(rawValue);
    const safeVal = Number.isFinite(parsed)
      ? Math.max(0, Math.min(60, parsed))
      : 0;
    setOptions((prev) => ({
      ...prev,
      marginsMm: {
        ...prev.marginsMm,
        [side]: safeVal,
      },
    }));
  };

  const handleConvert = async () => {
    setExecution(null);
    setProgress(0);
    setProcessingState("processing");
    setStatusMessage("Sanitizing content and generating PDF locally...");

    try {
      let sources: HtmlSourceDocument[] = [];
      if (sourceMode === "html") {
        sources = [
          {
            id: "editor-html",
            name: "html-document.html",
            kind: "html",
            content: htmlInput,
          },
        ];
      } else if (sourceMode === "text") {
        sources = [
          {
            id: "editor-text",
            name: "text-document.txt",
            kind: "text",
            content: textInput,
          },
        ];
      } else {
        if (uploadedFiles.length === 0) {
          throw new Error(
            "Please upload at least one .html, .htm, or .txt file first."
          );
        }
        sources = await Promise.all(
          uploadedFiles.map(async (item) => {
            const lower = item.file.name.toLowerCase();
            const kind: "html" | "text" =
              lower.endsWith(".html") || lower.endsWith(".htm")
                ? "html"
                : "text";
            const content = await item.file.text();
            return {
              id: item.id,
              name: item.file.name,
              kind,
              content,
            };
          })
        );
      }

      const result = await convertHtmlSourcesToPdf(
        sources,
        options,
        undefined,
        (pct) => setProgress(pct)
      );
      setExecution(result);
      setProcessingState("success");
      setStatusMessage(
        `Generated ${result.summary.pageCount} page(s) (${result.summary.pageSize.toUpperCase()} ${result.summary.orientation}) in your browser.`
      );
    } catch (error) {
      setProcessingState("error");
      setStatusMessage(
        getErrorMessage(error, `Failed to convert ${toolName} input to PDF.`)
      );
    }
  };

  const handleReset = () => {
    setHtmlInput(SAMPLE_HTML);
    setTextInput(SAMPLE_TEXT);
    setUploadedFiles([]);
    setOptions(DEFAULT_HTML_TO_PDF_OPTIONS);
    setExecution(null);
    setProgress(0);
    setProcessingState("idle");
    setStatusMessage(undefined);
  };

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      {/* Privacy Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            100% browser-side conversion. Scripts and external URLs are stripped
            automatically; nothing leaves your device.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-background/80 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-background"
        >
          <Eye className="h-3.5 w-3.5" />
          {showPreview ? "Hide Live Preview" : "Show Live Preview"}
        </button>
      </div>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Input mode"
        className="grid grid-cols-3 gap-2 rounded-xl bg-muted p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={sourceMode === "html"}
          onClick={() => setSourceMode("html")}
          className={cn(
            "flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition",
            sourceMode === "html"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Code2 className="h-4 w-4" />
          <span>HTML Editor</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sourceMode === "text"}
          onClick={() => setSourceMode("text")}
          className={cn(
            "flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition",
            sourceMode === "text"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <FileText className="h-4 w-4" />
          <span>Plain Text</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sourceMode === "files"}
          onClick={() => setSourceMode("files")}
          className={cn(
            "flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition",
            sourceMode === "files"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Upload className="h-4 w-4" />
          <span>Upload Files</span>
        </button>
      </div>

      {/* Editor + Live Preview Grid */}
      <div
        className={cn(
          "grid gap-6",
          showPreview && sourceMode !== "files"
            ? "lg:grid-cols-2"
            : "grid-cols-1"
        )}
      >
        <div className="space-y-3">
          {sourceMode === "html" && (
            <div>
              <label
                htmlFor="html-source-editor"
                className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground"
              >
                <FileCode className="h-4 w-4 text-muted-foreground" />
                HTML Source
              </label>
              <textarea
                id="html-source-editor"
                value={htmlInput}
                onChange={(e) => setHtmlInput(e.target.value)}
                rows={14}
                spellCheck={false}
                placeholder="<h1>Document Title</h1><p>Write or paste HTML here...</p>"
                className="w-full rounded-xl border border-border bg-background p-3.5 font-mono text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          )}

          {sourceMode === "text" && (
            <div>
              <label
                htmlFor="text-source-editor"
                className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground"
              >
                <FileText className="h-4 w-4 text-muted-foreground" />
                Plain Text Content (Unicode &amp; Bengali Supported)
              </label>
              <textarea
                id="text-source-editor"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                rows={14}
                placeholder="Type or paste plain text here..."
                className="w-full rounded-xl border border-border bg-background p-3.5 text-sm leading-relaxed text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          )}

          {sourceMode === "files" && (
            <div className="space-y-3">
              <FileUploadZone
                config={uploadConfig}
                files={uploadedFiles}
                onFilesChange={handleFilesChange}
                disabled={processingState === "processing"}
              />
              {uploadedFiles.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {uploadedFiles.length} file(s) queued. Multiple files are
                  combined with automatic page breaks.
                </p>
              )}
            </div>
          )}

          {previewSanitization && previewSanitization.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Sanitization Notices
              </div>
              <ul className="list-disc space-y-0.5 pl-4">
                {previewSanitization.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Script-free Sanitized Live Preview */}
        {showPreview && sourceMode !== "files" && previewSanitization && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-sm font-medium text-foreground">
              <span>Sanitized Live Preview</span>
              <span className="text-xs text-muted-foreground">
                {options.pageSize.toUpperCase()} • {options.orientation}
              </span>
            </div>
            <div
              className="max-h-[360px] overflow-auto rounded-xl border border-border p-4 shadow-inner"
              style={{
                backgroundColor: options.backgroundColor,
                color: options.textColor,
              }}
            >
              {options.headerText.trim().length > 0 && (
                <div className="mb-3 border-b border-slate-300/60 pb-1 text-xs text-slate-500">
                  {options.headerText}
                </div>
              )}
              <div
                className="prose prose-sm max-w-none break-words [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1"
                style={{
                  fontSize: `${options.fontSizePt}pt`,
                  lineHeight: options.lineHeight,
                  color: options.textColor,
                }}
                dangerouslySetInnerHTML={{
                  __html: previewSanitization.sanitizedHtml,
                }}
              />
              {(options.footerText.trim().length > 0 ||
                options.includePageNumbers) && (
                <div className="mt-4 flex items-center justify-between border-t border-slate-300/60 pt-1.5 text-xs text-slate-500">
                  <span>{options.footerText}</span>
                  {options.includePageNumbers && (
                    <span>
                      {options.pageNumberFormat === "number-only"
                        ? "1"
                        : "Page 1 of N"}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Page, Margin, Header/Footer & Style Controls */}
      <div className="grid gap-4 rounded-xl border border-border bg-muted/30 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label
            htmlFor="pdf-page-size"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Page Size
          </label>
          <select
            id="pdf-page-size"
            value={options.pageSize}
            onChange={(e) =>
              setOptions((prev) => ({
                ...prev,
                pageSize: e.target.value as HtmlPdfPageSize,
              }))
            }
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            <option value="a4">A4 (210 × 297 mm)</option>
            <option value="letter">Letter (8.5 × 11 in)</option>
            <option value="legal">Legal (8.5 × 14 in)</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="pdf-orientation"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Orientation
          </label>
          <select
            id="pdf-orientation"
            value={options.orientation}
            onChange={(e) =>
              setOptions((prev) => ({
                ...prev,
                orientation: e.target.value as HtmlPdfOrientation,
              }))
            }
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="pdf-font-size"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Base Font Size (pt)
          </label>
          <input
            id="pdf-font-size"
            type="number"
            min={7}
            max={36}
            value={options.fontSizePt}
            onChange={(e) =>
              setOptions((prev) => ({
                ...prev,
                fontSizePt: Number(e.target.value) || 11,
              }))
            }
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="pdf-bg-color"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Background
            </label>
            <input
              id="pdf-bg-color"
              type="color"
              value={options.backgroundColor}
              onChange={(e) =>
                setOptions((prev) => ({
                  ...prev,
                  backgroundColor: e.target.value,
                }))
              }
              className="h-9 w-full cursor-pointer rounded-lg border border-border bg-background p-1"
            />
          </div>
          <div>
            <label
              htmlFor="pdf-text-color"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Text Color
            </label>
            <input
              id="pdf-text-color"
              type="color"
              value={options.textColor}
              onChange={(e) =>
                setOptions((prev) => ({
                  ...prev,
                  textColor: e.target.value,
                }))
              }
              className="h-9 w-full cursor-pointer rounded-lg border border-border bg-background p-1"
            />
          </div>
        </div>

        {/* Margins */}
        <div>
          <label
            htmlFor="margin-top"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Top Margin (mm)
          </label>
          <input
            id="margin-top"
            type="number"
            min={0}
            max={60}
            value={options.marginsMm.top}
            onChange={(e) => updateMargin("top", e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>
        <div>
          <label
            htmlFor="margin-right"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Right Margin (mm)
          </label>
          <input
            id="margin-right"
            type="number"
            min={0}
            max={60}
            value={options.marginsMm.right}
            onChange={(e) => updateMargin("right", e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>
        <div>
          <label
            htmlFor="margin-bottom"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Bottom Margin (mm)
          </label>
          <input
            id="margin-bottom"
            type="number"
            min={0}
            max={60}
            value={options.marginsMm.bottom}
            onChange={(e) => updateMargin("bottom", e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>
        <div>
          <label
            htmlFor="margin-left"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Left Margin (mm)
          </label>
          <input
            id="margin-left"
            type="number"
            min={0}
            max={60}
            value={options.marginsMm.left}
            onChange={(e) => updateMargin("left", e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>

        {/* Header & Footer */}
        <div className="sm:col-span-2">
          <label
            htmlFor="pdf-header-text"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Header Text (Optional)
          </label>
          <input
            id="pdf-header-text"
            type="text"
            value={options.headerText}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, headerText: e.target.value }))
            }
            placeholder="e.g., KagojKit Confidential"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>
        <div className="sm:col-span-2">
          <label
            htmlFor="pdf-footer-text"
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Footer Text (Optional)
          </label>
          <input
            id="pdf-footer-text"
            type="text"
            value={options.footerText}
            onChange={(e) =>
              setOptions((prev) => ({ ...prev, footerText: e.target.value }))
            }
            placeholder="e.g., Generated offline in browser"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          />
        </div>

        {/* Page Numbers & Print-Friendly */}
        <div className="flex items-center gap-2 sm:col-span-2">
          <input
            id="include-page-numbers"
            type="checkbox"
            checked={options.includePageNumbers}
            onChange={(e) =>
              setOptions((prev) => ({
                ...prev,
                includePageNumbers: e.target.checked,
              }))
            }
            className="h-4 w-4 rounded border-border"
          />
          <label
            htmlFor="include-page-numbers"
            className="text-sm text-foreground"
          >
            Include Page Numbers
          </label>
          {options.includePageNumbers && (
            <select
              aria-label="Page number format"
              value={options.pageNumberFormat}
              onChange={(e) =>
                setOptions((prev) => ({
                  ...prev,
                  pageNumberFormat: e.target.value as
                    | "page-of"
                    | "number-only",
                }))
              }
              className="ml-auto rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground"
            >
              <option value="page-of">Page 1 of N</option>
              <option value="number-only">1, 2, 3</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2 sm:col-span-2">
          <input
            id="print-friendly-mode"
            type="checkbox"
            checked={options.printFriendly}
            onChange={(e) =>
              setOptions((prev) => ({
                ...prev,
                printFriendly: e.target.checked,
              }))
            }
            className="h-4 w-4 rounded border-border"
          />
          <label
            htmlFor="print-friendly-mode"
            className="text-sm text-foreground"
          >
            Print-Friendly Layout Normalization
          </label>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleConvert}
          disabled={processingState === "processing"}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-60"
        >
          {processingState === "processing" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Converting ({progress}%)...
            </>
          ) : (
            <>
              <FileCode className="h-4 w-4" />
              Convert to PDF
            </>
          )}
        </button>

        {execution && (
          <DownloadButton
            result={execution.processingResult}
            label="Download PDF"
          />
        )}

        <button
          type="button"
          onClick={handleReset}
          disabled={processingState === "processing"}
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60"
        >
          <RotateCcw className="h-4 w-4" />
          Reset
        </button>
      </div>

      <ProcessingStatus state={processingState} message={statusMessage} />

      {/* Supported/Unsupported Feature Disclosure */}
      <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
        <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5" />
          Security &amp; Rendering Disclosures
        </div>
        <ul className="list-disc space-y-1 pl-4">
          {UNSUPPORTED_HTML_CSS_DISCLOSURE.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}


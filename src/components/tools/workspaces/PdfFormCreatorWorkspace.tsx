"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckSquare,
  ChevronDownSquare,
  FilePlus2,
  Loader2,
  Plus,
  Trash2,
  Type,
} from "lucide-react";
import { DownloadButton } from "@/components/tools/DownloadButton";
import { FileUploadZone } from "@/components/tools/FileUploadZone";
import { ProcessingStatus } from "@/components/tools/ProcessingStatus";
import {
  A4_PAGE_SIZE,
  LETTER_PAGE_SIZE,
  createPdfFormFile,
  inspectPdfPagesForFormCreator,
  validateFormFieldSpecs,
  type CreatorFieldType,
  type FormFieldSpec,
  type PageSizeInfo,
} from "@/lib/processors/pdf/pdf-form-creator";
import { getErrorMessage } from "@/lib/processors/shared/errors";
import { formatFileSize, readFileAsBytes } from "@/lib/processors/shared/files";
import type {
  ProcessingResult,
  ProcessingState,
  SelectedFileItem,
  ToolUploadConfig,
} from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface PdfFormCreatorWorkspaceProps {
  readonly toolName: string;
  readonly uploadConfig: ToolUploadConfig;
}

type SourceMode = "blank" | "upload";
type PaperSize = "a4" | "letter";

function createInitialField(
  index: number,
  type: CreatorFieldType,
  pageNumber = 1
): FormFieldSpec {
  const offsetY = Math.max(80, 720 - index * 64);
  if (type === "checkbox") {
    return {
      id: `field-${Date.now()}-${index}`,
      name: `agree_terms_${index + 1}`,
      type: "checkbox",
      pageNumber,
      x: 50,
      y: offsetY,
      width: 18,
      height: 18,
      label: `Checkbox ${index + 1}`,
      defaultChecked: false,
      required: false,
    };
  }
  if (type === "dropdown") {
    return {
      id: `field-${Date.now()}-${index}`,
      name: `select_option_${index + 1}`,
      type: "dropdown",
      pageNumber,
      x: 50,
      y: offsetY,
      width: 220,
      height: 26,
      label: `Dropdown ${index + 1}`,
      options: ["Option A", "Option B", "Option C"],
      defaultValue: "",
      required: false,
      fontSize: 11,
    };
  }
  return {
    id: `field-${Date.now()}-${index}`,
    name: `text_field_${index + 1}`,
    type: "text",
    pageNumber,
    x: 50,
    y: offsetY,
    width: 240,
    height: 26,
    label: `Text Field ${index + 1}`,
    defaultValue: "",
    required: false,
    multiline: false,
    fontSize: 11,
  };
}

export function PdfFormCreatorWorkspace({
  toolName,
  uploadConfig,
}: PdfFormCreatorWorkspaceProps) {
  const [sourceMode, setSourceMode] = useState<SourceMode>("blank");
  const [paperSize, setPaperSize] = useState<PaperSize>("a4");
  const [blankPageCount, setBlankPageCount] = useState(1);

  const [selectedFiles, setSelectedFiles] = useState<SelectedFileItem[]>([]);
  const [uploadedPages, setUploadedPages] = useState<PageSizeInfo[]>([]);

  const [fields, setFields] = useState<FormFieldSpec[]>([
    createInitialField(0, "text", 1),
  ]);
  const [activePreviewPage, setActivePreviewPage] = useState(1);

  const [status, setStatus] = useState<ProcessingState>("idle");
  const [statusMessage, setStatusMessage] = useState<string>(
    "Configure form fields below and generate a standards-compatible AcroForm PDF."
  );
  const [result, setResult] = useState<ProcessingResult | null>(null);
  const isGeneratingRef = useRef(false);

  const activeFile =
    sourceMode === "upload" ? (selectedFiles[0]?.file ?? null) : null;

  const pageSizes: PageSizeInfo[] = useMemo(() => {
    if (sourceMode === "upload") {
      return uploadedPages;
    }
    const base = paperSize === "letter" ? LETTER_PAGE_SIZE : A4_PAGE_SIZE;
    return Array.from({ length: blankPageCount }, () => ({
      width: base.width,
      height: base.height,
    }));
  }, [sourceMode, uploadedPages, paperSize, blankPageCount]);

  const validationErrors = useMemo(() => {
    if (sourceMode === "upload" && uploadedPages.length === 0) {
      return ["Upload a PDF file to place form fields onto its pages."];
    }
    return validateFormFieldSpecs(fields, pageSizes);
  }, [fields, pageSizes, sourceMode, uploadedPages.length]);

  const handleFilesChange = async (nextFiles: SelectedFileItem[]) => {
    setSelectedFiles(nextFiles);
    setUploadedPages([]);
    setResult(null);

    const file = nextFiles[0]?.file;
    if (!file) {
      setStatus("idle");
      setStatusMessage("Select a PDF file to add interactive form fields.");
      return;
    }

    setStatus("processing");
    setStatusMessage("Reading PDF page dimensions locally...");
    try {
      const bytes = await readFileAsBytes(file);
      const sizes = await inspectPdfPagesForFormCreator(bytes, file.name);
      setUploadedPages(sizes);
      setActivePreviewPage(1);
      setStatus("idle");
      setStatusMessage(
        `Loaded "${file.name}" (${sizes.length} ${sizes.length === 1 ? "page" : "pages"}). Add and position form fields below.`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(getErrorMessage(error, "Could not read PDF file."));
    }
  };

  const addField = (type: CreatorFieldType) => {
    const safePage = Math.min(
      Math.max(1, activePreviewPage),
      Math.max(1, pageSizes.length)
    );
    setFields((prev) => [
      ...prev,
      createInitialField(prev.length, type, safePage),
    ]);
    setResult(null);
  };

  const updateField = (id: string, patch: Partial<FormFieldSpec>) => {
    setFields((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
    setResult(null);
  };

  const removeField = (id: string) => {
    setFields((prev) => prev.filter((item) => item.id !== id));
    setResult(null);
  };

  const handleGenerate = async () => {
    if (isGeneratingRef.current) return;
    if (validationErrors.length > 0) {
      setStatus("error");
      setStatusMessage(validationErrors[0]);
      return;
    }

    isGeneratingRef.current = true;
    setStatus("processing");
    setStatusMessage("Building standards-compatible AcroForm PDF locally...");
    setResult(null);

    try {
      const base = paperSize === "letter" ? LETTER_PAGE_SIZE : A4_PAGE_SIZE;
      const out = await createPdfFormFile(activeFile, fields, {
        width: base.width,
        height: base.height,
        pageCount: blankPageCount,
      });
      setResult(out);
      setStatus("success");
      setStatusMessage(
        `Created "${out.filename}" (${formatFileSize(out.blob.size)}) with ${fields.length} AcroForm field${fields.length === 1 ? "" : "s"}. Use Download Form PDF to save it.`
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(
        getErrorMessage(error, "Could not generate AcroForm PDF.")
      );
    } finally {
      isGeneratingRef.current = false;
    }
  };

  const previewPageIndex = Math.min(
    Math.max(0, activePreviewPage - 1),
    Math.max(0, pageSizes.length - 1)
  );
  const previewSize = pageSizes[previewPageIndex] ?? A4_PAGE_SIZE;
  const fieldsOnPreviewPage = fields.filter(
    (f) => f.pageNumber === previewPageIndex + 1
  );

  return (
    <section
      aria-label={`${toolName} workspace`}
      className="space-y-6 rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8"
    >
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={status === "processing"}
          onClick={() => {
            setSourceMode("blank");
            setResult(null);
          }}
          className={cn(
            "rounded-xl px-4 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            sourceMode === "blank"
              ? "bg-primary text-primary-foreground"
              : "border border-border bg-background text-foreground hover:bg-muted"
          )}
        >
          Create Blank Form PDF
        </button>
        <button
          type="button"
          disabled={status === "processing"}
          onClick={() => {
            setSourceMode("upload");
            setResult(null);
          }}
          className={cn(
            "rounded-xl px-4 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            sourceMode === "upload"
              ? "bg-primary text-primary-foreground"
              : "border border-border bg-background text-foreground hover:bg-muted"
          )}
        >
          Add Fields to Existing PDF
        </button>
      </div>

      {sourceMode === "blank" ? (
        <div className="grid gap-4 rounded-xl border border-border bg-muted/30 p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="form-paper-size"
              className="text-xs font-medium text-foreground"
            >
              Page Size
            </label>
            <select
              id="form-paper-size"
              value={paperSize}
              onChange={(e) => {
                setPaperSize(e.target.value as PaperSize);
                setResult(null);
              }}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="a4">A4 (595 × 842 pt)</option>
              <option value="letter">US Letter (612 × 792 pt)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="form-page-count"
              className="text-xs font-medium text-foreground"
            >
              Page Count
            </label>
            <input
              id="form-page-count"
              type="number"
              min={1}
              max={20}
              value={blankPageCount}
              onChange={(e) => {
                const n = Math.max(
                  1,
                  Math.min(20, Number(e.target.value) || 1)
                );
                setBlankPageCount(n);
                setResult(null);
              }}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>
      ) : (
        <FileUploadZone
          config={uploadConfig}
          files={selectedFiles}
          onFilesChange={handleFilesChange}
          disabled={status === "processing"}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Form Fields ({fields.length})
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={status === "processing"}
                onClick={() => addField("text")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <Type className="h-3.5 w-3.5" aria-hidden="true" />
                <Plus className="h-3 w-3" aria-hidden="true" /> Text
              </button>
              <button
                type="button"
                disabled={status === "processing"}
                onClick={() => addField("checkbox")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <Plus className="h-3 w-3" aria-hidden="true" /> Checkbox
              </button>
              <button
                type="button"
                disabled={status === "processing"}
                onClick={() => addField("dropdown")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <ChevronDownSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <Plus className="h-3 w-3" aria-hidden="true" /> Dropdown
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {fields.map((field, idx) => (
              <div
                key={field.id}
                className="rounded-xl border border-border bg-background/60 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                    #{idx + 1} · {field.type}
                  </span>
                  <button
                    type="button"
                    disabled={status === "processing"}
                    onClick={() => removeField(field.id)}
                    aria-label={`Remove field ${field.name}`}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-muted-foreground">
                      Field Name (AcroForm ID)
                    </label>
                    <input
                      type="text"
                      value={field.name}
                      onChange={(e) =>
                        updateField(field.id, { name: e.target.value })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-muted-foreground">
                      Visible Label (optional)
                    </label>
                    <input
                      type="text"
                      value={field.label ?? ""}
                      onChange={(e) =>
                        updateField(field.id, { label: e.target.value })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Page
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, pageSizes.length)}
                      value={field.pageNumber}
                      onChange={(e) =>
                        updateField(field.id, {
                          pageNumber: Number(e.target.value) || 1,
                        })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      X (pt)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={field.x}
                      onChange={(e) =>
                        updateField(field.id, { x: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Y (pt)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={field.y}
                      onChange={(e) =>
                        updateField(field.id, { y: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Width (pt)
                    </label>
                    <input
                      type="number"
                      min={10}
                      value={field.width}
                      onChange={(e) =>
                        updateField(field.id, {
                          width: Number(e.target.value) || 10,
                        })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      Height (pt)
                    </label>
                    <input
                      type="number"
                      min={10}
                      value={field.height}
                      onChange={(e) =>
                        updateField(field.id, {
                          height: Number(e.target.value) || 10,
                        })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2 py-1 text-xs"
                    />
                  </div>
                </div>

                {field.type === "dropdown" ? (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-muted-foreground">
                      Options (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={(field.options ?? []).join(", ")}
                      onChange={(e) =>
                        updateField(field.id, {
                          options: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm"
                    />
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(field.required)}
                      onChange={(e) =>
                        updateField(field.id, { required: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    Required
                  </label>

                  {field.type === "text" ? (
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(field.multiline)}
                        onChange={(e) =>
                          updateField(field.id, { multiline: e.target.checked })
                        }
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Multiline
                    </label>
                  ) : null}

                  {field.type === "checkbox" ? (
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(field.defaultChecked)}
                        onChange={(e) =>
                          updateField(field.id, {
                            defaultChecked: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 accent-primary"
                      />
                      Checked by default
                    </label>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              Page Layout Preview
            </h3>
            {pageSizes.length > 1 ? (
              <select
                aria-label="Preview page"
                value={previewPageIndex + 1}
                onChange={(e) => setActivePreviewPage(Number(e.target.value))}
                className="rounded-lg border border-input bg-background px-2 py-1 text-xs"
              >
                {pageSizes.map((_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Page {i + 1}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div
            className="relative w-full overflow-hidden rounded-xl border border-border bg-white shadow-inner"
            style={{
              aspectRatio: `${previewSize.width} / ${previewSize.height}`,
            }}
          >
            {fieldsOnPreviewPage.map((field) => {
              const leftPct = (field.x / previewSize.width) * 100;
              const bottomPct = (field.y / previewSize.height) * 100;
              const widthPct = (field.width / previewSize.width) * 100;
              const heightPct = (field.height / previewSize.height) * 100;
              return (
                <div
                  key={field.id}
                  title={`${field.name} (${field.type})`}
                  style={{
                    left: `${Math.max(0, Math.min(100, leftPct))}%`,
                    bottom: `${Math.max(0, Math.min(100, bottomPct))}%`,
                    width: `${Math.max(1, Math.min(100, widthPct))}%`,
                    height: `${Math.max(1, Math.min(100, heightPct))}%`,
                  }}
                  className="absolute flex items-center overflow-hidden rounded-xs border border-primary bg-primary/10 px-1 text-[9px] font-medium text-primary"
                >
                  <span className="truncate">{field.name}</span>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            PDF coordinates start from the bottom-left corner (0, 0) in points
            (72 pt = 1 inch).
          </p>
        </div>
      </div>

      {validationErrors.length > 0 ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <ul className="list-disc pl-4 space-y-0.5">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleGenerate}
          disabled={status === "processing" || validationErrors.length > 0}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          {status === "processing" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
          )}
          Create Form PDF
        </button>
        {result ? (
          <DownloadButton result={result} label="Download Form PDF" />
        ) : null}
      </div>

      <ProcessingStatus state={status} message={statusMessage} />
    </section>
  );
}


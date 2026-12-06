"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, File as FileIcon, Trash2, UploadCloud, X } from "lucide-react";
import type { SelectedFileItem, ToolUploadConfig } from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface FileUploadZoneProps {
  readonly config: ToolUploadConfig;
  readonly files: readonly SelectedFileItem[];
  readonly onFilesChange: (nextFiles: SelectedFileItem[]) => void;
  readonly disabled?: boolean;
  readonly className?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function isAcceptedFile(file: File, config: ToolUploadConfig): boolean {
  const lowerName = file.name.toLowerCase();
  const matchesExtension = config.acceptExtensions.some((ext) =>
    lowerName.endsWith(ext.toLowerCase())
  );
  const matchesMime =
    file.type.length > 0 && config.acceptMimeTypes.includes(file.type);

  return matchesExtension || matchesMime;
}

function createClientFileId(file: File, index: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${file.name}-${file.size}-${file.lastModified}-${index}`;
}

/**
 * Accessible local-only drag-and-drop and click file selector with client-side validation.
 */
export function FileUploadZone({
  config,
  files,
  onFilesChange,
  disabled = false,
  className,
}: FileUploadZoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const acceptAttr = [
    ...config.acceptMimeTypes,
    ...config.acceptExtensions,
  ].join(",");

  const processIncomingFiles = (incomingList: FileList | null) => {
    if (!incomingList || incomingList.length === 0 || disabled) {
      return;
    }

    const incoming = Array.from(incomingList);
    const validItems: SelectedFileItem[] = [];
    const errors: string[] = [];

    for (let i = 0; i < incoming.length; i += 1) {
      const file = incoming[i];
      if (!isAcceptedFile(file, config)) {
        errors.push(
          `"${file.name}" is not a supported file type (${config.acceptExtensions.join(", ")}).`
        );
        continue;
      }
      if (file.size > config.maxFileSizeBytes) {
        errors.push(
          `"${file.name}" exceeds the ${formatBytes(config.maxFileSizeBytes)} size limit.`
        );
        continue;
      }
      validItems.push({
        id: createClientFileId(file, i),
        file,
      });
    }

    if (validItems.length === 0) {
      setErrorMessage(errors[0] ?? "No valid files were selected.");
      return;
    }

    if (!config.multiple) {
      setErrorMessage(errors[0] ?? null);
      onFilesChange([validItems[0]]);
      return;
    }

    const combined = [...files, ...validItems];
    const maxFiles = config.maxFiles;
    if (typeof maxFiles === "number" && combined.length > maxFiles) {
      setErrorMessage(`You can select up to ${maxFiles} files at a time.`);
      onFilesChange(combined.slice(0, maxFiles));
      return;
    }

    setErrorMessage(errors[0] ?? null);
    onFilesChange(combined);
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    processIncomingFiles(event.target.files);
    event.target.value = "";
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    processIncomingFiles(event.dataTransfer.files);
  };

  const handleRemoveFile = (id: string) => {
    setErrorMessage(null);
    onFilesChange(files.filter((item) => item.id !== id));
  };

  const handleClearAll = () => {
    setErrorMessage(null);
    onFilesChange([]);
  };

  return (
    <div className={cn("space-y-4", className)}>
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
          isDragging
            ? "border-primary bg-primary/5"
            : "border-border bg-background hover:border-primary/40",
          disabled && "pointer-events-none opacity-60"
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={acceptAttr}
          multiple={config.multiple}
          disabled={disabled}
          onChange={handleInputChange}
          className="sr-only"
          aria-describedby={`${inputId}-guidance`}
        />

        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <UploadCloud className="h-6 w-6" aria-hidden="true" />
        </div>

        <p className="mt-4 text-sm font-semibold text-foreground sm:text-base">
          {config.uploadInstruction}
        </p>
        <p
          id={`${inputId}-guidance`}
          className="text-muted-desc mt-1 max-w-md"
        >
          {config.inputGuidance}
        </p>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {config.multiple ? "Select Files" : "Select File"}
        </button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {files.length > 0 ? (
        <div className="space-y-3 rounded-2xl border border-border bg-background p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">
              Selected {files.length === 1 ? "File" : `Files (${files.length})`}
            </p>
            {files.length > 1 ? (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear all</span>
              </button>
            ) : null}
          </div>

          <ul className="space-y-2" aria-label="Selected files">
            {files.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <FileIcon
                    className="h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-card-foreground">
                      {item.file.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatBytes(item.file.size)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveFile(item.id)}
                  aria-label={`Remove ${item.file.name}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}


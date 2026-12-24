"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  File as FileIcon,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  formatUploadBytes,
  validateIncomingFiles,
} from "@/lib/upload-validation";
import type { SelectedFileItem, ToolUploadConfig } from "@/types/file-tool";
import { cn } from "@/lib/utils";

export interface FileUploadZoneProps {
  readonly config: ToolUploadConfig;
  readonly files: readonly SelectedFileItem[];
  readonly onFilesChange: (nextFiles: SelectedFileItem[]) => void;
  readonly disabled?: boolean;
  readonly isLoading?: boolean;
  readonly loadingMessage?: string;
  readonly className?: string;
}

/**
 * Accessible local-only drag-and-drop and click file selector with client-side validation.
 */
export function FileUploadZone({
  config,
  files,
  onFilesChange,
  disabled = false,
  isLoading = false,
  loadingMessage,
  className,
}: FileUploadZoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const prevFilesLengthRef = useRef(files.length);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (prevFilesLengthRef.current > 0 && files.length === 0) {
      setErrorMessage(null);
    }
    prevFilesLengthRef.current = files.length;
  }, [files.length]);

  const isBusy = disabled || isLoading;

  const acceptAttr = [
    ...config.acceptMimeTypes,
    ...config.acceptExtensions,
  ].join(",");

  const processIncomingFiles = (incomingList: FileList | null) => {
    if (!incomingList || incomingList.length === 0 || isBusy) {
      return;
    }

    const result = validateIncomingFiles(
      Array.from(incomingList),
      files,
      config
    );
    setErrorMessage(result.errorMessage);
    if (result.acceptedCount > 0 || result.nextFiles.length !== files.length) {
      onFilesChange(result.nextFiles);
    }
  };

  const openFilePicker = () => {
    if (!isBusy && inputRef.current) {
      const nativeInput = inputRef.current;
      // Use dataTransfer for cross-browser reliability, especially WebKit.
      // Some builds benefit from a native click fallback.
      if (navigator.clipboard && window.DataTransfer && nativeInput.files) {
        const dt = new DataTransfer();
        dt.items.add(nativeInput.files[0]);
        // Reset and set dataTransfer for consistent behavior
        nativeInput.files = dt.files;
      }
      // Fall back to native click
      nativeInput.click();
    }
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // WebKit may not re-fire onChange after value reset on same input.
    // Capture files first, then reset value in a microtask to allow state sync.
    const files = event.target.files;
    if (files && files.length > 0) {
      processIncomingFiles(files);
    }
    // Reset value after a short delay to allow state propagation,
    // especially important on WebKit where immediate reset can lose the selection.
    if (event.target) {
      setTimeout(() => {
        if (event.target && event.target.parentElement) {
          event.target.value = "";
        }
      }, 0);
    }
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (isBusy) return;
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isBusy) {
      event.dataTransfer.dropEffect = "copy";
      if (!isDragging) {
        setIsDragging(true);
      }
    }
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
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
        aria-busy={isBusy || undefined}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("label")) return;
          openFilePicker();
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all focus-within:border-primary/60",
          isDragging
            ? "border-primary bg-primary/10 ring-2 ring-primary/20"
            : "border-border bg-background hover:border-primary/40",
          isBusy && "pointer-events-none cursor-not-allowed opacity-60"
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={acceptAttr}
          multiple={config.multiple}
          disabled={isBusy}
          onChange={handleInputChange}
          aria-describedby={`${inputId}-guidance`}
          className="peer sr-only"
        />

        <div
          className={cn(
            "flex h-12 w-12 items-center justify-center rounded-xl transition-transform",
            isDragging
              ? "scale-110 bg-primary text-primary-foreground"
              : "bg-primary/10 text-primary"
          )}
        >
          {isLoading ? (
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          ) : (
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <p
          role={isLoading ? "status" : undefined}
          aria-live={isLoading ? "polite" : undefined}
          className="mt-4 text-sm font-semibold text-foreground sm:text-base"
        >
          {isLoading
            ? loadingMessage || "Processing files locally..."
            : isDragging
              ? config.multiple
                ? "Drop files here to add"
                : "Drop file here to select"
              : config.uploadInstruction}
        </p>
        <p
          id={`${inputId}-guidance`}
          className="text-muted-desc mt-1 max-w-md"
        >
          {config.inputGuidance}
        </p>

        <label
          htmlFor={inputId}
          aria-disabled={isBusy || undefined}
          className={cn(
            "mt-5 inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
            isBusy && "pointer-events-none opacity-50"
          )}
        >
          {config.multiple ? "Select Files" : "Select File"}
        </label>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Dismiss upload error"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-destructive/80 transition-colors hover:bg-destructive/15 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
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
                disabled={isBusy}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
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
                      {formatUploadBytes(item.file.size)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveFile(item.id)}
                  disabled={isBusy}
                  aria-label={`Remove ${item.file.name}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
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

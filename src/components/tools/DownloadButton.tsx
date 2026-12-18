"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Download } from "lucide-react";
import type { ProcessingResult } from "@/types/file-tool";
import { sanitizeDownloadFilename } from "@/lib/processors/shared/files";
import { cn } from "@/lib/utils";

export interface DownloadButtonProps {
  readonly result: ProcessingResult | null;
  readonly label?: string;
  readonly className?: string;
}

/**
 * Local-only download trigger that requires a real browser-generated Blob and revokes object URLs safely.
 */
export function DownloadButton({
  result,
  label = "Download Result",
  className,
}: DownloadButtonProps) {
  const activeUrlRef = useRef<string | null>(null);
  const revokeTimerRef = useRef<number | null>(null);
  const [downloadError, setDownloadError] = useState<{
    readonly forResult: ProcessingResult | null;
    readonly message: string;
  } | null>(null);

  const clearPendingRevocation = () => {
    if (revokeTimerRef.current !== null) {
      window.clearTimeout(revokeTimerRef.current);
      revokeTimerRef.current = null;
    }
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearPendingRevocation();
    };
  }, [result]);

  const hasValidBlob = Boolean(
    result && result.blob instanceof Blob && result.blob.size > 0
  );

  const handleDownload = () => {
    if (!result || !(result.blob instanceof Blob) || result.blob.size === 0) {
      setDownloadError({
        forResult: result,
        message: "No valid output file is available to download.",
      });
      return;
    }

    setDownloadError(null);
    clearPendingRevocation();

    try {
      const objectUrl = URL.createObjectURL(result.blob);
      activeUrlRef.current = objectUrl;

      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = sanitizeDownloadFilename(result.filename);
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      revokeTimerRef.current = window.setTimeout(() => {
        if (activeUrlRef.current === objectUrl) {
          URL.revokeObjectURL(objectUrl);
          activeUrlRef.current = null;
        }
        revokeTimerRef.current = null;
      }, 10_000);
    } catch {
      clearPendingRevocation();
      setDownloadError({
        forResult: result,
        message:
          "Unable to start the browser download. Please try again or check browser download permissions.",
      });
    }
  };

  const visibleError =
    downloadError && downloadError.forResult === result
      ? downloadError.message
      : null;

  return (
    <div className="inline-flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={handleDownload}
        disabled={!hasValidBlob}
        className={cn(
          "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-success px-5 text-sm font-medium text-success-foreground shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        <span>{label}</span>
      </button>
      {visibleError ? (
        <p
          role="alert"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{visibleError}</span>
        </p>
      ) : null}
    </div>
  );
}


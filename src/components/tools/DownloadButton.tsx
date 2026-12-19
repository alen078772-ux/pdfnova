"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Download } from "lucide-react";
import type { ProcessingResult } from "@/types/file-tool";
import {
  createSafeBlobDownloader,
  type SafeBlobDownloader,
} from "@/lib/processors/shared/download";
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
  const downloaderRef = useRef<SafeBlobDownloader | null>(null);
  if (downloaderRef.current === null) {
    downloaderRef.current = createSafeBlobDownloader();
  }
  const [downloadError, setDownloadError] = useState<{
    readonly forResult: ProcessingResult | null;
    readonly message: string;
  } | null>(null);

  useEffect(() => {
    const downloader = downloaderRef.current;
    return () => {
      downloader?.dispose();
    };
  }, [result]);

  const hasValidBlob = Boolean(
    result && result.blob instanceof Blob && result.blob.size > 0
  );

  const handleDownload = () => {
    const attempt = downloaderRef.current?.trigger(result);
    if (!attempt || attempt.status === "invalid") {
      setDownloadError({
        forResult: result,
        message: "No valid output file is available to download.",
      });
      return;
    }

    if (attempt.status === "error") {
      setDownloadError({
        forResult: result,
        message:
          "Unable to start the browser download. Please try again or check browser download permissions.",
      });
      return;
    }

    setDownloadError(null);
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


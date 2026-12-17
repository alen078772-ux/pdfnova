"use client";

import { useEffect, useRef } from "react";
import { Download } from "lucide-react";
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

  useEffect(() => {
    return () => {
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  const hasValidBlob = Boolean(result && result.blob instanceof Blob);

  const handleDownload = () => {
    if (!result || !(result.blob instanceof Blob)) {
      return;
    }

    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }

    const objectUrl = URL.createObjectURL(result.blob);
    activeUrlRef.current = objectUrl;

    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = sanitizeDownloadFilename(result.filename);
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    window.setTimeout(() => {
      if (activeUrlRef.current === objectUrl) {
        URL.revokeObjectURL(objectUrl);
        activeUrlRef.current = null;
      }
    }, 1000);
  };

  return (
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
  );
}


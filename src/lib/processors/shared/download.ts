import { sanitizeDownloadFilename } from "@/lib/processors/shared/files";
import type { ProcessingResult } from "@/types/file-tool";

export const DEFAULT_REVOKE_DELAY_MS = 10_000;
export const DEFAULT_DOWNLOAD_COOLDOWN_MS = 600;

export interface SafeDownloadAttempt {
  readonly status: "triggered" | "ignored-duplicate" | "invalid" | "error";
  readonly filename?: string;
}

export interface SafeBlobDownloader {
  readonly trigger: (result: ProcessingResult | null) => SafeDownloadAttempt;
  readonly dispose: () => void;
  readonly getPendingUrlCount: () => number;
}

export interface SafeBlobDownloaderOptions {
  readonly revokeDelayMs?: number;
  readonly cooldownMs?: number;
}

/**
 * Coordinates browser-local Blob downloads with filename sanitization,
 * duplicate-click protection, and Safari-safe delayed object URL revocation.
 */
export function createSafeBlobDownloader(
  options: SafeBlobDownloaderOptions = {}
): SafeBlobDownloader {
  const revokeDelayMs = options.revokeDelayMs ?? DEFAULT_REVOKE_DELAY_MS;
  const cooldownMs = options.cooldownMs ?? DEFAULT_DOWNLOAD_COOLDOWN_MS;

  const pendingRevocations = new Map<string, number>();
  let lastTriggerKey: string | null = null;
  let lastTriggerAt = 0;

  const revokeUrlNow = (url: string) => {
    const timer = pendingRevocations.get(url);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      pendingRevocations.delete(url);
    }
    URL.revokeObjectURL(url);
  };

  const trigger = (result: ProcessingResult | null): SafeDownloadAttempt => {
    if (!result || !(result.blob instanceof Blob) || result.blob.size === 0) {
      return { status: "invalid" };
    }

    const safeFilename = sanitizeDownloadFilename(result.filename);
    const now = Date.now();
    const triggerKey = `${safeFilename}:${result.blob.size}`;

    if (
      lastTriggerKey === triggerKey &&
      now - lastTriggerAt < cooldownMs
    ) {
      return { status: "ignored-duplicate", filename: safeFilename };
    }

    let objectUrl: string | null = null;
    try {
      objectUrl = URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = safeFilename;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      const urlToRevoke = objectUrl;
      const timerId = window.setTimeout(() => {
        if (pendingRevocations.has(urlToRevoke)) {
          pendingRevocations.delete(urlToRevoke);
          URL.revokeObjectURL(urlToRevoke);
        }
      }, revokeDelayMs);
      pendingRevocations.set(urlToRevoke, timerId);

      lastTriggerKey = triggerKey;
      lastTriggerAt = now;
      return { status: "triggered", filename: safeFilename };
    } catch {
      if (objectUrl) {
        revokeUrlNow(objectUrl);
      }
      return { status: "error", filename: safeFilename };
    }
  };

  const dispose = () => {
    for (const [url, timer] of pendingRevocations.entries()) {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    pendingRevocations.clear();
    lastTriggerKey = null;
    lastTriggerAt = 0;
  };

  return {
    trigger,
    dispose,
    getPendingUrlCount: () => pendingRevocations.size,
  };
}


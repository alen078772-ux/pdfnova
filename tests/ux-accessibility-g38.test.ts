import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DOWNLOAD_COOLDOWN_MS,
  DEFAULT_REVOKE_DELAY_MS,
  createSafeBlobDownloader,
} from "@/lib/processors/shared/download";
import type { ProcessingResult } from "@/types/file-tool";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(relPath), "utf8");
}

function makePdfResult(filename = "sample-signed.pdf", content = "%PDF-1.7 test"): ProcessingResult {
  return {
    blob: new Blob([content], { type: "application/pdf" }),
    filename,
  };
}

describe("Phase G.38: createSafeBlobDownloader lifecycle and duplicate guard", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  let createdUrls: string[];
  let revokedUrls: string[];
  let clickedAnchors: Array<{ href: string; download: string; rel: string }>;
  let shouldThrowOnClick: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    createdUrls = [];
    revokedUrls = [];
    clickedAnchors = [];
    shouldThrowOnClick = false;

    URL.createObjectURL = vi.fn(() => {
      const url = `blob:https://kagojkit.in/test-${createdUrls.length + 1}`;
      createdUrls.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    const mockBody = {
      appendChild: vi.fn(),
      removeChild: vi.fn(),
    };

    vi.stubGlobal("document", {
      body: mockBody,
      createElement: vi.fn(() => {
        const anchor = {
          href: "",
          download: "",
          rel: "",
          click: vi.fn(() => {
            if (shouldThrowOnClick) {
              throw new Error("Download blocked");
            }
            clickedAnchors.push({
              href: anchor.href,
              download: anchor.download,
              rel: anchor.rel,
            });
          }),
        };
        return anchor;
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      vi.stubGlobal("window", originalWindow);
    }
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      vi.stubGlobal("document", originalDocument);
    }
  });

  it("rejects null and empty blobs without creating object URLs", () => {
    const downloader = createSafeBlobDownloader();
    expect(downloader.trigger(null)).toEqual({ status: "invalid" });
    expect(
      downloader.trigger({
        blob: new Blob([], { type: "application/pdf" }),
        filename: "empty.pdf",
      })
    ).toEqual({ status: "invalid" });
    expect(createdUrls).toHaveLength(0);
    expect(revokedUrls).toHaveLength(0);
    expect(downloader.getPendingUrlCount()).toBe(0);
  });

  it("sanitizes filename, triggers anchor click, and revokes URL only after safe delay", () => {
    const downloader = createSafeBlobDownloader();
    const attempt = downloader.trigger(makePdfResult("../../evil name?.pdf"));

    expect(attempt.status).toBe("triggered");
    expect(attempt.filename).not.toContain("..");
    expect(attempt.filename).not.toContain("?");
    expect(clickedAnchors).toHaveLength(1);
    expect(clickedAnchors[0].rel).toBe("noopener");
    expect(createdUrls).toHaveLength(1);
    expect(revokedUrls).toHaveLength(0);
    expect(downloader.getPendingUrlCount()).toBe(1);

    vi.advanceTimersByTime(DEFAULT_REVOKE_DELAY_MS - 1);
    expect(revokedUrls).toHaveLength(0);

    vi.advanceTimersByTime(1);
    expect(revokedUrls).toEqual(createdUrls);
    expect(downloader.getPendingUrlCount()).toBe(0);
  });

  it("blocks duplicate rapid clicks within cooldown and permits re-download afterward", () => {
    const downloader = createSafeBlobDownloader();
    const result = makePdfResult("doc.pdf");

    expect(downloader.trigger(result).status).toBe("triggered");
    expect(downloader.trigger(result).status).toBe("ignored-duplicate");
    expect(createdUrls).toHaveLength(1);
    expect(clickedAnchors).toHaveLength(1);

    vi.advanceTimersByTime(DEFAULT_DOWNLOAD_COOLDOWN_MS + 1);
    expect(downloader.trigger(result).status).toBe("triggered");
    expect(createdUrls).toHaveLength(2);
    expect(clickedAnchors).toHaveLength(2);

    // First URL is not prematurely revoked by the second click
    expect(revokedUrls).toHaveLength(0);
    expect(downloader.getPendingUrlCount()).toBe(2);

    downloader.dispose();
    expect(revokedUrls).toHaveLength(2);
    expect(downloader.getPendingUrlCount()).toBe(0);
  });

  it("revokes object URL immediately if browser download throws", () => {
    shouldThrowOnClick = true;
    const downloader = createSafeBlobDownloader();

    const attempt = downloader.trigger(makePdfResult("blocked.pdf"));
    expect(attempt.status).toBe("error");
    expect(createdUrls).toHaveLength(1);
    expect(revokedUrls).toEqual(createdUrls);
    expect(downloader.getPendingUrlCount()).toBe(0);
  });
});

describe("Phase G.38: Sign PDF, Form Creator, DownloadButton & FileUploadZone UX", () => {
  it("SignPdfWorkspace performs 1-click sign & download with duplicate guard and safe re-download", () => {
    const src = readRepoFile("src/components/tools/workspaces/SignPdfWorkspace.tsx");
    expect(src).toContain("createSafeBlobDownloader");
    expect(src).toContain("isExportingRef");
    expect(src).toContain("downloader?.dispose()");
    expect(src).toContain("Sign &amp; Download PDF");
    expect(src).toContain('label="Download Signed PDF"');
    expect(src).toContain("downloaderRef.current?.trigger(output)");
    expect(src).toContain('role="alert"');
    expect(src).toContain("focus-visible:ring-2");
    // Moving/resizing/arrow-key nudging resets stale result
    expect(src.match(/setResult\(null\)/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });

  it("PdfFormCreatorWorkspace uses explicit two-step labels with no auto-download", () => {
    const src = readRepoFile("src/components/tools/workspaces/PdfFormCreatorWorkspace.tsx");
    expect(src).toContain("Create Form PDF");
    expect(src).not.toContain("Create &amp; Download Form PDF");
    expect(src).toContain('label="Download Form PDF"');
    expect(src).not.toContain("createSafeBlobDownloader");
    expect(src).toContain("isGeneratingRef");
    expect(src).toContain('disabled={status === "processing"}');
    expect(src).toContain('aria-hidden="true"');
    expect(src).toContain("focus-visible:ring-2");
  });

  it("DownloadButton delegates to createSafeBlobDownloader with unmount cleanup", () => {
    const src = readRepoFile("src/components/tools/DownloadButton.tsx");
    expect(src).toContain("createSafeBlobDownloader");
    expect(src).toContain("downloader?.dispose()");
    expect(src).toContain('role="alert"');
  });

  it("FileUploadZone uses native label + keyboard-focusable file input with zero nested controls", () => {
    const src = readRepoFile("src/components/tools/FileUploadZone.tsx");
    expect(src).toContain('id={inputId}');
    expect(src).toContain("htmlFor={inputId}");
    expect(src).toContain('type="file"');
    expect(src).toContain('className="peer sr-only"');
    expect(src).not.toContain("tabIndex={-1}");
    expect(src).not.toContain('role="region"');
    expect(src).not.toContain("aria-label={config.uploadInstruction}");
    expect(src).toContain("peer-focus-visible:ring-2");
    expect(src).toContain("aria-disabled={isBusy || undefined}");
    expect(src).toContain("aria-busy={isBusy || undefined}");
    expect(src).toContain('role={isLoading ? "status" : undefined}');
    expect(src).toContain("disabled={isBusy}");
  });
});


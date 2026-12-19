import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DOWNLOAD_COOLDOWN_MS,
  DEFAULT_REVOKE_DELAY_MS,
  createSafeBlobDownloader,
} from "@/lib/processors/shared/download";
import { sanitizeDownloadFilename } from "@/lib/processors/shared/files";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(relPath), "utf8");
}

describe("Phase G.39: Download regression & filename sanitization", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  let createdBlobs: Blob[];
  let revokedUrls: string[];
  let clickedDownloads: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    createdBlobs = [];
    revokedUrls = [];
    clickedDownloads = [];

    URL.createObjectURL = vi.fn((blob: Blob) => {
      createdBlobs.push(blob);
      return `blob:https://kagojkit.in/g39-${createdBlobs.length}`;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });

    vi.stubGlobal("document", {
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      createElement: vi.fn(() => {
        const anchor = {
          href: "",
          download: "",
          rel: "",
          click: vi.fn(() => clickedDownloads.push(anchor.download)),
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

  it("sanitizes reserved names, traversal paths, and illegal characters", () => {
    expect(sanitizeDownloadFilename("CON.pdf")).toBe("CON-file.pdf");
    expect(sanitizeDownloadFilename("nul.zip")).toBe("nul-file.zip");
    expect(sanitizeDownloadFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeDownloadFilename("my:bad*file?.pdf")).toBe("mybadfile.pdf");
    expect(sanitizeDownloadFilename("a\x00b\x1fc.webp")).toBe("abc.webp");
    expect(sanitizeDownloadFilename("   ")).toBe("kagojkit-output.bin");
  });

  it("preserves MIME types for PDF, ZIP, JPEG, PNG, and WebP downloads", () => {
    const downloader = createSafeBlobDownloader();
    const cases: Array<{ filename: string; mime: string }> = [
      { filename: "doc.pdf", mime: "application/pdf" },
      { filename: "archive.zip", mime: "application/zip" },
      { filename: "photo.jpg", mime: "image/jpeg" },
      { filename: "image.png", mime: "image/png" },
      { filename: "modern.webp", mime: "image/webp" },
    ];

    for (const c of cases) {
      const attempt = downloader.trigger({
        blob: new Blob(["payload"], { type: c.mime }),
        filename: c.filename,
      });
      expect(attempt.status).toBe("triggered");
      expect(createdBlobs[createdBlobs.length - 1].type).toBe(c.mime);
      vi.advanceTimersByTime(DEFAULT_DOWNLOAD_COOLDOWN_MS + 1);
    }

    expect(clickedDownloads).toEqual(cases.map((c) => c.filename));
    expect(downloader.getPendingUrlCount()).toBe(cases.length);
    vi.advanceTimersByTime(DEFAULT_REVOKE_DELAY_MS);
    expect(downloader.getPendingUrlCount()).toBe(0);
    expect(revokedUrls).toHaveLength(cases.length);
  });

  it("BatchQueueWorkspace sanitizes ZIP downloads and cleans up delayed URLs on unmount", () => {
    const src = readRepoFile("src/components/tools/BatchQueueWorkspace.tsx");
    expect(src).toContain("sanitizeDownloadFilename(archive.zipResult.filename)");
    expect(src).toContain("scheduleUrlRevocation(url, 10_000)");
    expect(src).toContain('a.rel = "noopener"');
    expect(src).toContain("window.clearTimeout(timer)");
    expect(src).toContain("URL.revokeObjectURL(url)");
  });

  it("Service worker never caches non-GET, cross-origin, or blob/data user files", () => {
    const sw = readRepoFile("public/sw.js");
    expect(sw).toContain('if (request.method !== "GET")');
    expect(sw).toContain("if (url.origin !== self.location.origin)");
    expect(sw).toContain("/pdf.worker.min.mjs");
    expect(sw).toContain("/tesseract/");
    expect(sw).toContain("/offline");
  });

  it("next.config.ts preserves strict CSP without unsafe-eval while enabling local workers and WASM", () => {
    const cfg = readRepoFile("next.config.ts");
    expect(cfg).not.toContain("'unsafe-eval'");
    expect(cfg).toContain("'wasm-unsafe-eval'");
    expect(cfg).toContain("worker-src 'self' blob:");
    expect(cfg).toContain("X-Content-Type-Options");
    expect(cfg).toContain("Strict-Transport-Security");
  });

  it("pdfjs loader uses self-hosted static worker only", () => {
    const src = readRepoFile("src/lib/processors/pdf/pdfjs.ts");
    expect(src).toContain('"/pdf.worker.min.mjs"');
    expect(src).not.toMatch(/https?:\/\//);
  });
});


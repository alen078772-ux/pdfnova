import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("Phase G.35 — Safari & iOS Compatibility Regressions", () => {
  it("configures viewportFit cover and appleWebApp metadata in RootLayout", () => {
    const layout = readSrc("src/app/layout.tsx");
    expect(layout).toContain('viewportFit: "cover"');
    expect(layout).toContain("appleWebApp:");
    expect(layout).toContain("capable: true");
    expect(layout).toContain("/apple-touch-icon.png");
  });

  it("provides a new-tab PDF viewer fallback alongside blob iframe preview in Document Studio", () => {
    const studioPanel = readSrc("src/components/studio/ExportPrintPanels.tsx");
    expect(studioPanel).toContain("Open PDF in New Tab");
    expect(studioPanel).toContain('target="_blank"');
    expect(studioPanel).toContain('rel="noopener"');
    expect(studioPanel).toContain("iOS Safari");
  });

  it("attempts native HEIC decoding before falling back to heic2any WASM", () => {
    const converter = readSrc("src/lib/processors/image/webp-heic-converter.ts");
    const nativeIdx = converter.indexOf("decoded = await decodeImageFile(file);");
    const wasmIdx = converter.indexOf("await decodeHeicToBlob(file)");
    expect(nativeIdx).toBeGreaterThan(-1);
    expect(wasmIdx).toBeGreaterThan(nativeIdx);
  });

  it("guards against silent WebP->PNG canvas.toBlob fallback in all image processors", () => {
    for (const file of [
      "src/lib/processors/image/image-converter.ts",
      "src/lib/processors/image/webp-heic-converter.ts",
      "src/lib/processors/image/resize-image-kb.ts",
    ]) {
      const source = readSrc(file);
      expect(source, file).toContain("blob.type !== ");
      expect(source, file).toContain("disposeCanvas(canvas)");
    }
  });

  it("uses createImageBitmap feature detection with HTMLImageElement fallback", () => {
    const canvasHelper = readSrc("src/lib/processors/shared/canvas.ts");
    expect(canvasHelper).toContain('typeof createImageBitmap === "function"');
    expect(canvasHelper).toContain("new Image()");
    expect(canvasHelper).toContain("URL.revokeObjectURL(objectUrl)");
  });

  it("avoids unsupported Safari File System Access APIs in src/", () => {
    const dirs = ["src/app", "src/components", "src/lib"];
    const forbidden = [
      "showSaveFilePicker",
      "showOpenFilePicker",
      "showDirectoryPicker",
      "CompressionStream",
    ];
    const checkDir = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          checkDir(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
          const content = fs.readFileSync(full, "utf8");
          for (const api of forbidden) {
            expect(content.includes(api), `${api} found in ${full}`).toBe(false);
          }
        }
      }
    };
    for (const d of dirs) checkDir(path.join(ROOT, d));
  });

  it("preserves safe 10s download revocation delays in DownloadButton and BatchQueueWorkspace", () => {
    expect(readSrc("src/lib/processors/shared/download.ts")).toContain("10_000");
    expect(readSrc("src/components/tools/DownloadButton.tsx")).toContain(
      "createSafeBlobDownloader"
    );
    expect(readSrc("src/components/tools/BatchQueueWorkspace.tsx")).toContain("10_000");
  });

  it("keeps strict CSP (no unsafe-eval) and jszip browser alias intact", () => {
    const config = readSrc("next.config.ts");
    expect(config).not.toContain("'unsafe-eval'");
    expect(config).toContain('browser: "jszip/dist/jszip.min.js"');
  });
});


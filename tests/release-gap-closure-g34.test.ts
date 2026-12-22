import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tools } from "@/config/tools";

const ROOT = path.resolve(__dirname, "..");

function walkFiles(dir: string, exts: readonly string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

describe("Phase G.34 — Final Release Gap Closure Regressions", () => {
  it("preserves strict CSP (no unsafe-eval) and aliases jszip browser bundle", () => {
    const config = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    expect(config).toContain("default-src 'self'");
    expect(config).toContain("'wasm-unsafe-eval'");
    expect(config).not.toContain("'unsafe-eval'");
    expect(config).toContain("object-src 'none'");
    // 'self' blob: (Phase G.48) — WebKit/Safari blob-preview fix; still no external framing.
    expect(config).toContain("frame-ancestors 'self' blob:");
    expect(config).not.toContain("frame-ancestors 'none'");
    expect(config).toContain('browser: "jszip/dist/jszip.min.js"');
  });

  it("uses a jszip browser bundle free of is-generator-function Function() probes", () => {
    const jszipBrowserPath = path.join(ROOT, "node_modules/jszip/dist/jszip.min.js");
    expect(fs.existsSync(jszipBrowserPath)).toBe(true);
    const source = fs.readFileSync(jszipBrowserPath, "utf8");
    expect(source).not.toContain("return function*() {}");
    expect(source).not.toContain("isGeneratorFunction");
  });

  it("contains zero eval(), new Function(), or raw DOM write sinks in src/", () => {
    const files = walkFiles(path.join(ROOT, "src"), [".ts", ".tsx", ".js", ".jsx"]);
    const forbidden = [
      /\beval\s*\(/,
      /\bnew\s+Function\s*\(/,
      /\.innerHTML\s*=/,
      /\.outerHTML\s*=/,
      /\bdocument\.write\s*\(/,
    ];
    for (const file of files) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) continue;
      const content = fs.readFileSync(file, "utf8");
      for (const re of forbidden) {
        expect(re.test(content), `${re} matched in ${path.relative(ROOT, file)}`).toBe(false);
      }
    }
  });

  it("pairs every URL.createObjectURL file with URL.revokeObjectURL cleanup", () => {
    const files = walkFiles(path.join(ROOT, "src"), [".ts", ".tsx"]);
    const creatorFiles = files.filter((f) => {
      if (f.endsWith(".test.ts") || f.endsWith(".test.tsx")) return false;
      return fs.readFileSync(f, "utf8").includes("URL.createObjectURL(");
    });
    expect(creatorFiles.length).toBeGreaterThanOrEqual(8);
    for (const file of creatorFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(
        content.includes("URL.revokeObjectURL("),
        `Missing URL.revokeObjectURL in ${path.relative(ROOT, file)}`
      ).toBe(true);
    }
  });

  it("tracks pending batch download URLs for unmount cleanup with safe revocation delay", () => {
    const batchPath = path.join(ROOT, "src/components/tools/BatchQueueWorkspace.tsx");
    const content = fs.readFileSync(batchPath, "utf8");
    expect(content).toContain("pendingDownloadsRef");
    expect(content).toContain("scheduleUrlRevocation(url, 10_000)");
    expect(content).toContain("window.clearTimeout(timer)");
    expect(content).not.toContain("URL.revokeObjectURL(url), 1000");
    expect(content).not.toContain("URL.revokeObjectURL(url), 1500");
  });

  it("registers all 39 tool routes and document-studio route", () => {
    expect(tools).toHaveLength(39);
    const uniqueHrefs = new Set(tools.map((t) => t.href));
    expect(uniqueHrefs.size).toBe(39);
    expect(
      fs.existsSync(path.join(ROOT, "src/app/document-studio/page.tsx"))
    ).toBe(true);
  });

  it("keeps offline service worker scoped to shell assets and /offline fallback", () => {
    const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(sw).toContain('"/offline"');
    expect(sw).toContain('"/tesseract/"');
    expect(sw).toContain('"/pdf.worker.min.mjs"');
    expect(sw).toContain("url.origin !== self.location.origin");
    expect(sw).toContain('request.method !== "GET"');
  });
});


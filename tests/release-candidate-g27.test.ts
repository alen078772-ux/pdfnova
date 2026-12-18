import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { siteConfig } from "@/config/site";
import { tools } from "@/config/tools";
import { getToolUploadConfig } from "@/config/tool-configs";
import { toolSeoDetails } from "@/config/tool-faqs";
import { ensureUniqueFilename } from "@/lib/batch-queue";
import {
  sanitizeBaseName,
  sanitizeDownloadFilename,
} from "@/lib/processors/shared/files";

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("Phase G.27 Final Release Candidate & Launch Readiness", () => {
  it("verifies all 39 tools have routes, metadata, FAQs, upload configs, workspace registration, and sitemap coverage", () => {
    expect(tools).toHaveLength(39);

    const sitemapPaths = new Set(
      sitemap().map((entry) => new URL(entry.url).pathname)
    );
    const workspaceSrc = fs.readFileSync(
      path.resolve("src/components/tools/ToolWorkspace.tsx"),
      "utf8"
    );

    const seenIds = new Set<string>();
    const seenHrefs = new Set<string>();

    for (const tool of tools) {
      expect(seenIds.has(tool.id)).toBe(false);
      expect(seenHrefs.has(tool.href)).toBe(false);
      seenIds.add(tool.id);
      seenHrefs.add(tool.href);

      expect(tool.status).toBe("available");
      expect(tool.name.trim().length).toBeGreaterThan(0);
      expect(tool.description.trim().length).toBeGreaterThan(10);

      const uploadConfig = getToolUploadConfig(tool.id);
      expect(uploadConfig.acceptExtensions.length).toBeGreaterThan(0);
      expect(uploadConfig.maxFileSizeBytes).toBeGreaterThan(0);

      const seo = toolSeoDetails[tool.id];
      expect(seo).toBeDefined();
      expect(seo.faqs.length).toBeGreaterThanOrEqual(2);

      expect(workspaceSrc).toContain(`case "${tool.id}":`);
      expect(sitemapPaths.has(tool.href)).toBe(true);
    }
  });

  it("enforces privacy invariants: no server upload API routes or outbound file-upload calls in src/", () => {
    const apiDir = path.resolve("src/app/api");
    expect(fs.existsSync(apiDir)).toBe(false);

    const sourceFiles = walkFiles(path.resolve("src"));
    for (const file of sourceFiles) {
      if (file.endsWith(".test.ts") || file.endsWith(".test.tsx")) {
        continue;
      }
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toMatch(/\bfetch\s*\(/);
      expect(content).not.toMatch(/\bXMLHttpRequest\b/);
      expect(content).not.toMatch(/\bnavigator\.sendBeacon\b/);
    }
  });

  it("verifies internal navigation links resolve to valid app routes", () => {
    const validStaticRoutes = new Set([
      "/",
      "/about",
      "/contact",
      "/document-studio",
      "/donate",
      "/help",
      "/offline",
      "/privacy",
      "/software",
      "/terms",
      "/tutorials",
      ...tools.map((t) => t.href),
    ]);

    const appAndComponentFiles = [
      ...walkFiles(path.resolve("src/app")),
      ...walkFiles(path.resolve("src/components")),
    ];

    const hrefRegex = /href=["'](\/[a-zA-Z0-9_/-]+)(?:#[^"']*)?["']/g;
    for (const file of appAndComponentFiles) {
      const content = fs.readFileSync(file, "utf8");
      let match: RegExpExecArray | null;
      while ((match = hrefRegex.exec(content)) !== null) {
        const route = match[1];
        if (route.startsWith("/_next") || route.startsWith("/icon")) {
          continue;
        }
        expect(validStaticRoutes.has(route)).toBe(true);
      }
    }
  });

  it("verifies PWA manifest icons exist in public/ and service worker skips user files", () => {
    const webManifest = manifest();
    expect(webManifest.name).toBe(siteConfig.name);
    expect(webManifest.start_url).toBe("/");
    expect(webManifest.display).toBe("standalone");
    expect(webManifest.icons?.length).toBeGreaterThanOrEqual(4);

    for (const icon of webManifest.icons ?? []) {
      const relPath = icon.src.replace(/^\//, "");
      expect(fs.existsSync(path.resolve("public", relPath))).toBe(true);
    }

    const swSrc = fs.readFileSync(path.resolve("public/sw.js"), "utf8");
    expect(swSrc).toContain('"/offline"');
    expect(swSrc).toContain("url.origin !== self.location.origin");
    expect(swSrc).toContain("SKIP_WAITING");
    expect(swSrc).toContain("isStaticShellAsset");

    const robotsConfig = robots();
    expect(robotsConfig.sitemap).toBe("https://kagojkit.in/sitemap.xml");
  });

  it("sanitizes dangerous download filenames and prevents ZIP filename collisions", () => {
    expect(sanitizeDownloadFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeDownloadFilename("CON.pdf")).toBe("CON-file.pdf");
    expect(sanitizeDownloadFilename("nul.txt")).toBe("nul-file.txt");
    expect(sanitizeDownloadFilename("bad\x00name<script>.pdf")).toBe(
      "badnamescript.pdf"
    );
    expect(sanitizeBaseName("   ..   ", "fallback")).toBe("fallback");

    const used = new Set<string>();
    expect(ensureUniqueFilename("report.pdf", used)).toBe("report.pdf");
    expect(ensureUniqueFilename("report.pdf", used)).toBe("report (2).pdf");
    expect(ensureUniqueFilename("REPORT.PDF", used)).toBe("REPORT (3).PDF");
  });
});

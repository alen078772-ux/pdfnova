import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { siteConfig } from "@/config/site";
import { getToolsByCategory, tools } from "@/config/tools";
import {
  buildOrganizationSchema,
  buildSoftwareApplicationSchema,
  buildWebApplicationSchema,
  buildWebsiteSchema,
} from "@/lib/seo";

const repoRoot = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(repoRoot, relPath), "utf8");
}

describe("Phase G.36 Production Readiness Audit", () => {
  it("keeps Open Graph image tool counts dynamically synced with tools registry", () => {
    const ogSource = readRepoFile("src/app/opengraph-image.tsx");
    expect(ogSource).not.toContain("10 PDF Tools");
    expect(ogSource).toContain("getToolsByCategory");
    expect(getToolsByCategory("pdf").length).toBeGreaterThanOrEqual(31);
    expect(getToolsByCategory("image").length).toBeGreaterThanOrEqual(3);
    expect(getToolsByCategory("smart").length).toBeGreaterThanOrEqual(5);
  });

  it("ensures every tool has unique metadata fields and is included in sitemap()", () => {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const seenDescriptions = new Set<string>();
    const seenHrefs = new Set<string>();

    const entries = sitemap();
    const sitemapUrls = new Set(entries.map((entry) => entry.url));

    for (const tool of tools) {
      expect(tool.name.trim().length).toBeGreaterThan(0);
      expect(tool.description.trim().length).toBeGreaterThan(15);
      expect(seenIds.has(tool.id)).toBe(false);
      expect(seenNames.has(tool.name)).toBe(false);
      expect(seenDescriptions.has(tool.description)).toBe(false);
      expect(seenHrefs.has(tool.href)).toBe(false);

      seenIds.add(tool.id);
      seenNames.add(tool.name);
      seenDescriptions.add(tool.description);
      seenHrefs.add(tool.href);

      expect(sitemapUrls.has(`${siteConfig.url}${tool.href}`)).toBe(true);
    }

    // Internal/fallback routes must not appear in sitemap
    expect(sitemapUrls.has(`${siteConfig.url}/offline`)).toBe(false);
    expect(sitemapUrls.has(`${siteConfig.url}/ads.txt`)).toBe(false);
    expect(sitemapUrls.has(`${siteConfig.url}/[tool]`)).toBe(false);
  });

  it("ensures every static public route directory in src/app is covered by sitemap()", () => {
    const appDir = path.join(repoRoot, "src/app");
    const excludedRoutes = new Set(["offline", "[tool]"]);
    const sitemapUrls = new Set(sitemap().map((entry) => entry.url));

    const staticPages = fs
      .readdirSync(appDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !excludedRoutes.has(name))
      .filter((name) =>
        fs.existsSync(path.join(appDir, name, "page.tsx"))
      );

    expect(staticPages.length).toBeGreaterThanOrEqual(8);
    for (const routeName of staticPages) {
      expect(sitemapUrls.has(`${siteConfig.url}/${routeName}`)).toBe(true);
    }
  });

  it("configures robots.txt with disallow rules and manifest icons with existing public assets", () => {
    const robotsConfig = robots();
    expect(robotsConfig.sitemap).toBe(`${siteConfig.url}/sitemap.xml`);
    expect(robotsConfig.rules).toEqual({
      userAgent: "*",
      allow: "/",
      disallow: [
        "/offline",
        "/favicon.ico",
        "/[tool]/*/process*",
        "/[tool]/*/download*",
        "/[tool]/*/blob*",
      ],
    });
    expect(robotsConfig.host).toBe("kagojkit.in");

    const manifestConfig = manifest();
    expect(manifestConfig.icons && manifestConfig.icons.length).toBeGreaterThan(0);
    for (const icon of manifestConfig.icons ?? []) {
      const publicPath = path.join(repoRoot, "public", icon.src.replace(/^\//, ""));
      expect(fs.existsSync(publicPath)).toBe(true);
    }
    expect(
      fs.existsSync(path.join(repoRoot, "public/apple-touch-icon.png"))
    ).toBe(true);
  });

  it("ensures structured data builders contain no fabricated ratings or reviews", () => {
    const org = buildOrganizationSchema();
    const website = buildWebsiteSchema();
    const webApp = buildWebApplicationSchema({
      name: "Merge PDF — KagojKit",
      description: "Merge PDF files locally in your browser.",
      url: `${siteConfig.url}/merge-pdf`,
    });
    const softwareApp = buildSoftwareApplicationSchema({
      name: siteConfig.name,
      description: siteConfig.description,
      url: siteConfig.url,
    });

    for (const schema of [org, website, webApp, softwareApp]) {
      expect(schema).not.toHaveProperty("aggregateRating");
      expect(schema).not.toHaveProperty("review");
      expect(schema).not.toHaveProperty("ratingValue");
    }
  });

  it("enforces BatchQueueWorkspace and Offline page accessibility semantics", () => {
    const batchSource = readRepoFile("src/components/tools/BatchQueueWorkspace.tsx");
    expect(batchSource).toContain('aria-label={`Progress for ${item.sourceFilename}`}');
    expect(batchSource).toContain("aria-valuenow={item.progress}");
    expect(batchSource).toContain('<p role="alert" className="text-xs text-destructive">');
    expect(batchSource).toContain("focus-visible:ring-2 focus-visible:ring-ring");

    const offlineSource = readRepoFile("src/app/offline/page.tsx");
    expect(offlineSource).toContain("focus-visible:ring-2 focus-visible:ring-ring");
  });

  it("keeps offline page noindex and avoids external analytics/telemetry scripts", () => {
    const offlineSource = readRepoFile("src/app/offline/page.tsx");
    expect(offlineSource).toContain("index: false");
    expect(offlineSource).toContain("follow: false");

    const layoutSource = readRepoFile("src/app/layout.tsx");
    expect(layoutSource).not.toContain("googletagmanager");
    expect(layoutSource).not.toContain("google-analytics");
    expect(layoutSource).not.toContain("plausible");
    expect(layoutSource).not.toContain("posthog");
    expect(layoutSource).not.toContain("hotjar");
  });
});


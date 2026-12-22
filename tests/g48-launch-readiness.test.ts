import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toolUploadConfigs } from "@/config/tool-configs";
import { toolSeoDetails } from "@/config/tool-faqs";
import { tools } from "@/config/tools";
import { resolveSiteUrl } from "@/config/site";
import sitemap from "@/app/sitemap";

/**
 * Phase G.48 inventory-drift regressions (Steps 2 & 5).
 *
 * The authoritative source is `src/config/tools.ts` (39 standalone tools).
 * Document Studio is a separate surface and must never be counted as a
 * 40th tool. Every other inventory (workspace switch, sitemap, upload
 * configs, FAQs, browser-smoke routes) must reconcile exactly.
 */

const PREVIOUSLY_MISSING_ROUTES = [
  "/pdf-to-pdfa",
  "/fill-pdf-forms",
  "/flatten-pdf",
  "/pdf-form-creator",
] as const;

function readRepoFile(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

describe("G.48 tool inventory reconciliation", () => {
  it("has exactly 39 tools whose href is /<id>, including the 4 previously missing routes", () => {
    expect(tools).toHaveLength(39);
    for (const tool of tools) {
      expect(tool.href).toBe(`/${tool.id}`);
    }
    for (const route of PREVIOUSLY_MISSING_ROUTES) {
      expect(tools.some((tool) => tool.href === route)).toBe(true);
    }
    expect(tools.some((tool) => tool.href === "/document-studio")).toBe(false);
  });

  it("upload configs and SEO/FAQ records cover exactly the 39 tool ids (no drift, no extras)", () => {
    const ids = tools.map((tool) => tool.id).sort();
    expect(Object.keys(toolUploadConfigs).sort()).toEqual(ids);
    expect(Object.keys(toolSeoDetails).sort()).toEqual(ids);
  });

  it("ToolWorkspace switch has a case for every registry tool id", () => {
    const source = readRepoFile("src/components/tools/ToolWorkspace.tsx");
    for (const tool of tools) {
      expect(source).toContain(`case "${tool.id}":`);
    }
  });

  it("dynamic [tool] route derives static params from the registry", () => {
    const source = readRepoFile("src/app/[tool]/page.tsx");
    expect(source).toContain("tools.map((tool) => ({ tool: tool.id }))");
    expect(source).toContain("getToolById(toolId)");
  });

  it("browser smoke inventory lists exactly the 39 registry routes and no skip-list", () => {
    const source = readRepoFile("tests/browser_smoke.py");
    const inventoried = new Set(
      [...source.matchAll(/^\s*\("(\/[^"]+)"/gm)].map((match) => match[1]),
    );
    expect([...inventoried].sort()).toEqual(tools.map((tool) => tool.href).sort());
    for (const route of PREVIOUSLY_MISSING_ROUTES) {
      expect(inventoried.has(route)).toBe(true);
    }
    expect(source).not.toContain("SKIP_FUNCTIONAL_TEST");
  });

  it("sitemap contains every tool route exactly once plus Document Studio separately", () => {
    const parsed = sitemap() as Array<{ url: string }>;
    const urls = parsed.map((entry) => new URL(entry.url).pathname);
    for (const tool of tools) {
      expect(urls.filter((url) => url === tool.href)).toHaveLength(1);
    }
    expect(urls.filter((url) => url === "/document-studio")).toHaveLength(1);
    // No origin-doubling artifacts from a trailing-slash site URL.
    for (const entry of parsed) {
      expect(entry.url.slice(entry.url.indexOf("://") + 3)).not.toContain("//");
    }
  });
});

describe("G.48 site URL normalization", () => {
  const original = process.env.NEXT_PUBLIC_SITE_URL;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = original;
    }
  });

  it.each([
    [undefined, "https://kagojkit.in"],
    ["", "https://kagojkit.in"],
    ["   ", "https://kagojkit.in"],
    ["kagojkit.in", "https://kagojkit.in"],
    ["http://www.kagojkit.in/", "https://kagojkit.in"],
    ["https://kagojkit.in/some/path?x=1#frag", "https://kagojkit.in"],
    ["https://user:pass@kagojkit.in", "https://kagojkit.in"],
    ["ftp://evil.example", "https://kagojkit.in"],
    ["my-project-abc123.vercel.app", "https://my-project-abc123.vercel.app"],
    ["//cdn-preview.vercel.app", "https://cdn-preview.vercel.app"],
  ])("resolves %j to %s", (input, expected) => {
    if (input === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = input;
    }
    expect(resolveSiteUrl()).toBe(expected);
  });
});

describe("G.48 preview noindex behavior", () => {
  const original = process.env.VERCEL_ENV;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = original;
    }
    vi.resetModules();
  });

  it("disallows all crawling on preview deployments", async () => {
    process.env.VERCEL_ENV = "preview";
    vi.resetModules();
    const robots = (await import("@/app/robots")).default;
    const result = robots() as { rules: { allow?: string; disallow?: string } };
    expect(result.rules.disallow).toBe("/");
    expect(result.rules.allow).toBeUndefined();
  });

  it("allows crawling on production deployments", async () => {
    process.env.VERCEL_ENV = "production";
    vi.resetModules();
    const robots = (await import("@/app/robots")).default;
    const result = robots() as { rules: { allow?: string; disallow?: string | string[] } };
    expect(result.rules.allow).toBe("/");
  });
});

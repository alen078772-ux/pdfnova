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

/** Routes listed in the ALL_TOOL_ROUTES block of tests/browser_smoke.py only. */
function inventoriedRoutes(source: string): string[] {
  const start = source.indexOf("ALL_TOOL_ROUTES = [");
  const end = source.indexOf("\n]", start);
  const block = source.slice(start, end);
  return [...block.matchAll(/\("(\/[^"]+)"/g)].map((match) => match[1]);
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
    const inventoried = new Set(inventoriedRoutes(source));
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

describe("G.48 Document Studio & shared batch capabilities are separate from the 39-tool count", () => {
  it("Document Studio is a distinct surface, not a 40th tool, and the browser harness gates on it separately", () => {
    const source = readRepoFile("tests/browser_smoke.py");
    const inventoried = inventoriedRoutes(source);
    expect(inventoried).toHaveLength(39);
    expect(inventoried).not.toContain("/document-studio");
    expect(source).toContain("def run_document_studio_checks(");
    expect(source).toContain('"document_studio_status"');
    expect(source).toContain('summary["document_studio_status"] != "PASS"');
    expect(readRepoFile("src/app/document-studio/page.tsx").length).toBeGreaterThan(0);
  });

  it("batch/ZIP is a shared capability exercised by dedicated checks, not counted as extra tools", () => {
    const source = readRepoFile("tests/browser_smoke.py");
    expect(source).toContain("def run_batch_zip_checks(");
    expect(source).toContain("batch_zip_status");
    expect(source).toContain("zipfile.ZipFile");
    expect(source).toContain("def run_invalid_input_checks(");
    expect(source).toContain("invalid_input_failed");
    // Vercel Preview injects vercel.live tooling blocked by the production CSP;
    // the harness classifies that as platform noise, never as an app pass.
    expect(source).toContain("preview_platform_console_errors");
    // Batch queue tools stay in the 39-tool registry exactly once.
    const batchCapable = ["rotate-pdf", "protect-pdf", "compress-pdf-kb", "pdf-to-pdfa", "pdf-to-powerpoint"];
    for (const id of batchCapable) {
      expect(tools.filter((tool) => tool.id === id)).toHaveLength(1);
    }
  });

  it("every inventoried browser route maps to a real functional test method", () => {
    const source = readRepoFile("tests/browser_smoke.py");
    const inventoried = inventoriedRoutes(source);
    for (const route of inventoried) {
      expect(source).toContain(`"${route}": self.test_`);
    }
    const mapped = [...source.matchAll(/"(\/[a-z0-9-]+)": self\.(test_[a-z0-9_]+)/g)];
    expect(mapped.length).toBeGreaterThanOrEqual(39);
    for (const [, , method] of mapped) {
      expect(source).toContain(`def ${method}(self)`);
    }
  });
});

describe("G.48 workflow configuration", () => {
  const workflow = readRepoFile(".github/workflows/kagojkit-preview.yml");

  it("pins every third-party action to an immutable 40-char commit SHA", () => {
    const uses = [...workflow.matchAll(/^\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) {
      expect(ref).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+@[0-9a-f]{40}$/);
    }
  });

  it("pins Playwright, bounds execution with timeouts, and never deploys with --prod", () => {
    expect(workflow).toMatch(/PLAYWRIGHT_PYTHON_VERSION:\s*'1\.\d+\.\d+'/);
    expect(workflow).toMatch(/timeout-minutes:\s*\d+/);
    expect(workflow).not.toContain("--prod");
    expect(workflow).not.toContain("continue-on-error: true");
    expect(workflow).toContain("permissions:");
    expect(workflow).toContain("contents: read");
  });

  it("scopes bypass/token secrets to env and publishes a sanitized summary artifact", () => {
    expect(workflow).not.toMatch(/--token="?\$\{\{\s*secrets\./);
    expect(workflow).toContain("VERCEL_AUTOMATION_BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}");
    expect(workflow).toContain("KAGOJKIT_SMOKE_SUMMARY_JSON");
    expect(workflow).toContain("actions/upload-artifact@");
    expect(workflow).toContain("browser-smoke-summary.json");
  });

  it("runs every mandatory quality gate and auth regression tests", () => {
    for (const gate of [
      "npm test",
      "npm run lint",
      "npx next typegen",
      "npx tsc --noEmit",
      "npm run build",
      "git diff --check",
      "npm audit",
      "npm audit --omit=dev",
      "python3 -m py_compile",
      "tests/test_vercel_auth.py",
      "python3 -u tests/browser_smoke.py",
    ]) {
      expect(workflow).toContain(gate);
    }
  });
});

describe("G.48 production configuration surfaces", () => {
  it("ships branded error and 404 pages with noindex 404 metadata", () => {
    const notFound = readRepoFile("src/app/not-found.tsx");
    expect(notFound).toContain("robots: { index: false, follow: false }");
    expect(notFound).toContain("Page not found");
    const errorPage = readRepoFile("src/app/error.tsx");
    expect(errorPage).toContain("Something went wrong");
    // Error logging must never include raw error messages (possible document data).
    expect(errorPage).not.toContain("console.error(error)");
    expect(errorPage).toContain("error.digest ?? error.name");
  });

  it("service worker cache version is bumped and preview noindex covers robots + metadata", () => {
    const sw = readRepoFile("public/sw.js");
    expect(sw).toContain('const CACHE_NAME = "kagojkit-shell-v2"');
    expect(readRepoFile("src/app/layout.tsx")).toContain("isPreviewEnvironment()");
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

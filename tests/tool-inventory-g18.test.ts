import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateMetadata } from "@/app/[tool]/page";
import sitemap from "@/app/sitemap";
import { siteConfig } from "@/config/site";
import { toolUploadConfigs } from "@/config/tool-configs";
import { toolSeoDetails } from "@/config/tool-faqs";
import { tools } from "@/config/tools";
import { buildOutputFilename, sanitizeBaseName } from "@/lib/processors/shared/files";
import { validateIncomingFiles } from "@/lib/upload-validation";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("Phase G.18 Complete Tool Inventory & Quality Audit", () => {
  it("registers all 39 tools with matching upload configs, SEO/FAQ entries, workspace routes, and sitemap entries", async () => {
    expect(tools).toHaveLength(39);

    const toolWorkspaceSrc = readRepoFile("src/components/tools/ToolWorkspace.tsx");
    const sitemapUrls = new Set(sitemap().map((entry) => entry.url));

    const seenTitles = new Set<string>();
    const seenDescriptions = new Set<string>();
    const seenCanonicals = new Set<string>();

    for (const tool of tools) {
      expect(tool.status).toBe("available");
      expect(toolUploadConfigs[tool.id]).toBeDefined();
      expect(toolSeoDetails[tool.id]).toBeDefined();
      expect(toolSeoDetails[tool.id].faqs.length).toBeGreaterThanOrEqual(2);
      expect(toolWorkspaceSrc).toContain(`case "${tool.id}":`);
      expect(sitemapUrls.has(`${siteConfig.url}${tool.href}`)).toBe(true);

      for (const relatedId of toolSeoDetails[tool.id].relatedToolIds) {
        expect(tools.some((entry) => entry.id === relatedId)).toBe(true);
      }

      const metadata = await generateMetadata({
        params: Promise.resolve({ tool: tool.id }),
      });
      expect(metadata.title).toBe(`${tool.name} — ${siteConfig.name}`);
      expect(metadata.description).toBe(tool.description);
      // Canonical should be absolute URL for SEO best practices
      expect(metadata.alternates?.canonical).toBe(`${siteConfig.url}${tool.href}`);

      expect(seenTitles.has(String(metadata.title))).toBe(false);
      expect(seenDescriptions.has(String(metadata.description))).toBe(false);
      expect(seenCanonicals.has(String(metadata.alternates?.canonical))).toBe(false);

      seenTitles.add(String(metadata.title));
      seenDescriptions.add(String(metadata.description));
      seenCanonicals.add(String(metadata.alternates?.canonical));
    }
  });

  it("aligns tool page structured-data breadcrumbs with the 3-level visual breadcrumb", () => {
    const toolPageSrc = readRepoFile("src/app/[tool]/page.tsx");
    expect(toolPageSrc).toContain('{ name: "Home", url: siteConfig.url }');
    expect(toolPageSrc).toContain("categoryMeta.label");
    expect(toolPageSrc).toContain("{ name: toolDef.name, url: toolUrl }");
  });

  it("keeps all tool processors and workspaces free of external network uploads", () => {
    const processorFiles = fs.readdirSync(
      path.resolve(process.cwd(), "src/lib/processors"),
      { recursive: true }
    ) as string[];

    for (const rel of processorFiles) {
      if (!rel.endsWith(".ts")) continue;
      const src = readRepoFile(path.join("src/lib/processors", rel));
      expect(src).not.toMatch(/\bfetch\s*\(/);
      expect(src).not.toMatch(/\bXMLHttpRequest\b/);
    }
  });

  it("verifies UX, accessibility, and mobile usability safeguards", () => {
    const examWorkspaceSrc = readRepoFile(
      "src/components/tools/workspaces/ExamPhotoMakerWorkspace.tsx"
    );
    expect(examWorkspaceSrc).toContain("uploadConfig = EXAM_UPLOAD_CONFIG");
    expect(examWorkspaceSrc).toContain("touch-none");

    const uploadZoneSrc = readRepoFile("src/components/tools/FileUploadZone.tsx");
    expect(uploadZoneSrc).toContain('role="alert"');
    expect(uploadZoneSrc).toContain('aria-label="Dismiss upload error"');

    const mobileMenuSrc = readRepoFile("src/components/layout/MobileMenu.tsx");
    expect(mobileMenuSrc).toContain("pointerdown");
    expect(mobileMenuSrc).toContain('event.key === "Escape"');
  });

  it("handles filename edge cases and input validation consistently", () => {
    const longName = `${"a".repeat(260)}.pdf`;
    const outName = buildOutputFilename(longName, "merged", "pdf");
    expect(outName.length).toBeLessThanOrEqual(140);
    expect(outName.endsWith("-merged.pdf")).toBe(true);
    expect(sanitizeBaseName("নথি-২০২৬.pdf", "doc-fallback")).toBe("doc-fallback");

    const mergeConfig = toolUploadConfigs["merge-pdf"];
    const emptyFile = new File([], "empty.pdf", { type: "application/pdf" });
    const invalidExt = new File(["hello"], "notes.txt", { type: "text/plain" });
    const result = validateIncomingFiles([emptyFile, invalidExt], [], mergeConfig);
    expect(result.acceptedCount).toBe(0);
    expect(result.rejectedCount).toBe(2);
    expect(result.errorMessage).toBeTruthy();
  });
});


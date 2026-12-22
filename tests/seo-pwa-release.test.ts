import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateMetadata } from "@/app/[tool]/page";
import { metadata as aboutMetadata } from "@/app/about/page";
import { metadata as contactMetadata } from "@/app/contact/page";
import { metadata as documentStudioMetadata } from "@/app/document-studio/page";
import { metadata as donateMetadata } from "@/app/donate/page";
import { metadata as helpMetadata } from "@/app/help/page";
import manifest from "@/app/manifest";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { metadata as softwareMetadata } from "@/app/software/page";
import { metadata as termsMetadata } from "@/app/terms/page";
import { metadata as tutorialsMetadata } from "@/app/tutorials/page";
import { siteConfig } from "@/config/site";
import { toolSeoDetails } from "@/config/tool-faqs";
import { getToolById, tools } from "@/config/tools";
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildOrganizationSchema,
  buildWebApplicationSchema,
  buildWebsiteSchema,
  serializeJsonLd,
} from "@/lib/seo";

describe("SEO & Sitemap completeness", () => {
  it("sitemap includes homepage, all 18 tool routes, /privacy, and /terms without /offline", () => {
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);

    expect(urls).toContain(siteConfig.url);
    expect(urls).toContain(`${siteConfig.url}/document-studio`);
    expect(urls).toContain(`${siteConfig.url}/help`);
    expect(urls).toContain(`${siteConfig.url}/tutorials`);
    expect(urls).toContain(`${siteConfig.url}/software`);
    expect(urls).toContain(`${siteConfig.url}/donate`);
    expect(urls).toContain(`${siteConfig.url}/about`);
    expect(urls).toContain(`${siteConfig.url}/contact`);
    expect(urls).toContain(`${siteConfig.url}/privacy`);
    expect(urls).toContain(`${siteConfig.url}/terms`);
    expect(urls).not.toContain(`${siteConfig.url}/offline`);

    for (const tool of tools) {
      expect(urls).toContain(`${siteConfig.url}${tool.href}`);
    }
    expect(urls).toHaveLength(1 + tools.length + 9);
  });

  it("robots allows public crawling, disallows private routes, and points to KagojKit sitemap", () => {
    const config = robots();
    expect(siteConfig.url).toBe("https://kagojkit.in");
    expect(config.sitemap).toBe("https://kagojkit.in/sitemap.xml");
    expect(config.rules).toEqual({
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
    expect(config.host).toBe("kagojkit.in");
  });

  it("next.config.ts enforces permanent HTTPS and apex domain redirects for kagojkit.in", () => {
    const nextConfigSrc = fs.readFileSync(
      path.resolve(process.cwd(), "next.config.ts"),
      "utf8"
    );
    expect(nextConfigSrc).toContain("x-forwarded-proto");
    expect(nextConfigSrc).toContain("https://kagojkit.in/:path*");
    expect(nextConfigSrc).toContain("permanent: true");
    expect(nextConfigSrc).toContain("Content-Security-Policy");
    expect(nextConfigSrc).toContain("Strict-Transport-Security");
    expect(nextConfigSrc).toContain("X-Content-Type-Options");
    expect(nextConfigSrc).toContain("X-Frame-Options");
    expect(nextConfigSrc).toContain("Referrer-Policy");
    expect(nextConfigSrc).toContain("Permissions-Policy");
    expect(nextConfigSrc).toContain("object-src 'none'");
    // 'self' blob: (not 'none') so WebKit/Safari allows the same-origin
    // blob: PDF-preview iframe in Document Studio; external origins remain denied.
    expect(nextConfigSrc).toContain("frame-ancestors 'self' blob:");
    expect(nextConfigSrc).not.toContain("frame-ancestors 'none'");
    expect(nextConfigSrc).toContain("worker-src 'self' blob:");
    expect(nextConfigSrc).toContain("'wasm-unsafe-eval'");
  });

  it("layout includes an accessible skip-to-main-content link targeting #main-content", () => {
    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/layout.tsx"),
      "utf8"
    );
    expect(layoutSrc).toContain('href="#main-content"');
    expect(layoutSrc).toContain('id="main-content"');
    expect(layoutSrc).toContain("Skip to main content");
  });

  it("generates unique title, description, canonical, and Open Graph metadata for every tool", async () => {
    const seenTitles = new Set<string>();
    const seenDescriptions = new Set<string>();

    for (const tool of tools) {
      const meta = await generateMetadata({
        params: Promise.resolve({ tool: tool.id }),
      });
      expect(typeof meta.title).toBe("string");
      expect(meta.title).toContain(siteConfig.name);
      expect(meta.description).toBe(tool.description);
      // Canonical and OG URLs should be absolute for SEO best practices
      expect(meta.alternates?.canonical).toBe(`${siteConfig.url}${tool.href}`);
      expect(meta.openGraph?.url).toBe(`${siteConfig.url}${tool.href}`);
      expect(seenTitles.has(String(meta.title))).toBe(false);
      expect(seenDescriptions.has(String(meta.description))).toBe(false);
      seenTitles.add(String(meta.title));
      seenDescriptions.add(String(meta.description));
    }
  });

  it("ensures all static pages define unique titles, descriptions, canonicals, and Open Graph images", () => {
    const staticPages = [
      { path: "/about", meta: aboutMetadata },
      { path: "/contact", meta: contactMetadata },
      { path: "/document-studio", meta: documentStudioMetadata },
      { path: "/privacy", meta: privacyMetadata },
      { path: "/terms", meta: termsMetadata },
      { path: "/help", meta: helpMetadata },
      { path: "/tutorials", meta: tutorialsMetadata },
      { path: "/software", meta: softwareMetadata },
      { path: "/donate", meta: donateMetadata },
    ];
    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const { path: routePath, meta } of staticPages) {
      const title = String(meta.title ?? "");
      const description = String(meta.description ?? "");
      expect(title.length).toBeGreaterThan(10);
      expect(description.length).toBeGreaterThan(30);
      // Canonical and OG URLs should be absolute for SEO best practices
      expect(meta.alternates?.canonical).toBe(`${siteConfig.url}${routePath}`);
      expect(meta.openGraph?.url).toBe(`${siteConfig.url}${routePath}`);
      expect(meta.openGraph?.title).toBe(title);
      expect(meta.openGraph?.description).toBe(description);
      const images = meta.openGraph?.images;
      expect(Array.isArray(images) && images.length > 0).toBe(true);
      expect(titles.has(title)).toBe(false);
      expect(descriptions.has(description)).toBe(false);
      titles.add(title);
      descriptions.add(description);
    }
  });
});

describe("PWA Manifest & Service Worker safety", () => {
  it("manifest exposes valid KagojKit metadata and existing icon assets", () => {
    const m = manifest();
    expect(m.name).toBe("KagojKit");
    expect(m.short_name).toBe("KagojKit");
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.theme_color).toBe("#059669");
    expect(m.background_color).toBe("#f8fafc");

    expect(m.icons && m.icons.length).toBeGreaterThanOrEqual(4);
    for (const icon of m.icons ?? []) {
      const iconPath = path.resolve(
        process.cwd(),
        "public",
        icon.src.replace(/^\//, "")
      );
      expect(fs.existsSync(iconPath)).toBe(true);
    }
  });

  it("public/sw.js enforces static-shell-only caching and never caches user blobs or cross-origin requests", () => {
    const swContent = fs.readFileSync(
      path.resolve(process.cwd(), "public/sw.js"),
      "utf8"
    );
    expect(swContent).toContain('const CACHE_NAME = "kagojkit-shell-v2"');
    expect(swContent).toContain('request.method !== "GET"');
    expect(swContent).toContain("url.origin !== self.location.origin");
    expect(swContent).toContain('url.pathname.startsWith("/_next/static/")');
    expect(swContent).toContain('url.pathname === "/pdf.worker.min.mjs"');
    expect(swContent).toContain('caches.match("/offline")');
    expect(swContent).toContain("SKIP_WAITING");
  });
});

describe("Structured data serialization", () => {
  it("serializeJsonLd escapes '<' characters and produces valid JSON", () => {
    const serialized = serializeJsonLd({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "KagojKit </script><script>alert(1)</script>",
    });
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script>");
    expect(JSON.parse(serialized)).toEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "KagojKit </script><script>alert(1)</script>",
    });
  });

  it("builds valid Organization, WebSite, BreadcrumbList, WebApplication, and FAQPage schemas without fake ratings", () => {
    const org = buildOrganizationSchema();
    const site = buildWebsiteSchema();
    const crumbs = buildBreadcrumbSchema([
      { name: "KagojKit", url: siteConfig.url },
      { name: "Merge PDF", url: `${siteConfig.url}/merge-pdf` },
    ]);
    const app = buildWebApplicationSchema({
      name: "Merge PDF — KagojKit",
      description: "Merge PDFs locally",
      url: `${siteConfig.url}/merge-pdf`,
    });
    const faq = buildFaqSchema([
      { question: "Is it free?", answer: "Yes." },
    ]);

    expect(org["@type"]).toBe("Organization");
    expect(site["@type"]).toBe("WebSite");
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement).toHaveLength(2);
    expect(app["@type"]).toBe("WebApplication");
    expect(app).not.toHaveProperty("aggregateRating");
    expect(app).not.toHaveProperty("review");
    expect(faq?.["@type"]).toBe("FAQPage");
    expect(buildFaqSchema([])).toBeNull();
  });

  it("ensures every tool has FAQs and valid non-self-referencing related tool links", () => {
    for (const tool of tools) {
      const details = toolSeoDetails[tool.id];
      expect(details, `Missing toolSeoDetails for ${tool.id}`).toBeDefined();
      expect(details.faqs.length).toBeGreaterThanOrEqual(2);
      for (const faq of details.faqs) {
        expect(faq.question.trim().length).toBeGreaterThan(5);
        expect(faq.answer.trim().length).toBeGreaterThan(10);
      }
      for (const relatedId of details.relatedToolIds) {
        expect(relatedId).not.toBe(tool.id);
        expect(
          getToolById(relatedId),
          `Broken relatedToolId "${relatedId}" in ${tool.id}`
        ).toBeDefined();
      }
    }
  });
});

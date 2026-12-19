import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("Phase G.16: Production Hardening & Accessibility Regressions", () => {
  it("enforces WCAG AA (>= 4.5:1) contrast on primary and success button tokens", () => {
    const css = fs.readFileSync(
      path.resolve("src/app/globals.css"),
      "utf-8"
    );
    const lightBlock = css.split(".dark {")[0];
    const darkBlock = css.split(".dark {")[1] || "";

    const extractVar = (block: string, name: string) => {
      const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
      return m ? m[1] : null;
    };

    const lightPrimary = extractVar(lightBlock, "--primary");
    const lightPrimaryFg = extractVar(lightBlock, "--primary-foreground");
    const lightSuccess = extractVar(lightBlock, "--success");
    const lightSuccessFg = extractVar(lightBlock, "--success-foreground");

    expect(lightPrimary).toBeTruthy();
    expect(lightPrimaryFg).toBeTruthy();
    expect(contrastRatio(lightPrimary!, lightPrimaryFg!)).toBeGreaterThanOrEqual(
      4.5
    );

    expect(lightSuccess).toBeTruthy();
    expect(lightSuccessFg).toBeTruthy();
    expect(contrastRatio(lightSuccess!, lightSuccessFg!)).toBeGreaterThanOrEqual(
      4.5
    );

    const darkPrimary = extractVar(darkBlock, "--primary");
    const darkPrimaryFg = extractVar(darkBlock, "--primary-foreground");
    expect(darkPrimary).toBeTruthy();
    expect(darkPrimaryFg).toBeTruthy();
    expect(contrastRatio(darkPrimary!, darkPrimaryFg!)).toBeGreaterThanOrEqual(
      4.5
    );
  });

  it("ensures FileUploadZone file input is natively keyboard-focusable with a native label and guidance", () => {
    const src = fs.readFileSync(
      path.resolve("src/components/tools/FileUploadZone.tsx"),
      "utf-8"
    );
    expect(src).toContain('type="file"');
    expect(src).not.toContain("tabIndex={-1}");
    expect(src).toContain("htmlFor={inputId}");
    expect(src).toContain('aria-describedby={`${inputId}-guidance`}');
    expect(src).toContain("peer-focus-visible:ring-2");
  });

  it("ensures service worker caches /tesseract/ and /pdf.worker.min.mjs while isolating cross-origin traffic", () => {
    const sw = fs.readFileSync(path.resolve("public/sw.js"), "utf-8");
    expect(sw).toContain('const CACHE_NAME = "kagojkit-shell-v2"');
    expect(sw).toContain('url.pathname.startsWith("/tesseract/")');
    expect(sw).toContain('url.pathname === "/pdf.worker.min.mjs"');
    expect(sw).toContain("url.origin !== self.location.origin");
  });

  it("configures security headers and static worker cache headers in next.config.ts", async () => {
    const headerRules = await nextConfig.headers!();
    const globalRule = headerRules.find((r) => r.source === "/(.*)");
    const tesseractRule = headerRules.find(
      (r) => r.source === "/tesseract/:path*"
    );
    const pdfWorkerRule = headerRules.find(
      (r) => r.source === "/pdf.worker.min.mjs"
    );

    expect(globalRule).toBeDefined();
    expect(tesseractRule).toBeDefined();
    expect(pdfWorkerRule).toBeDefined();

    const headerNames = globalRule!.headers.map((h) => h.key);
    expect(headerNames).toContain("Strict-Transport-Security");
    expect(headerNames).toContain("Content-Security-Policy");
    expect(headerNames).toContain("X-Content-Type-Options");
    expect(headerNames).toContain("X-Frame-Options");
  });
});


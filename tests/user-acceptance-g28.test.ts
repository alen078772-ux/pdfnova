import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeDownloadFilename } from "@/lib/processors/shared/files";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(
  fg: [number, number, number],
  bg: [number, number, number],
  alpha: number
): [number, number, number] {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(
  c1: [number, number, number],
  c2: [number, number, number]
): number {
  const l1 = luminance(c1);
  const l2 = luminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractCssVars(block: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    vars[match[1]] = match[2];
  }
  return vars;
}

describe("Phase G.28 Real-World User Acceptance & UX Polish", () => {
  it("meets WCAG 2.2 AA (>= 4.5:1) contrast for semantic tokens in light and dark themes", () => {
    const css = fs.readFileSync(path.resolve("src/app/globals.css"), "utf8");
    const rootBlock = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? "";
    const darkBlock = css.match(/\.dark\s*\{([\s\S]*?)\}/)?.[1] ?? "";

    const light = extractCssVars(rootBlock);
    const dark = extractCssVars(darkBlock);

    for (const theme of [light, dark]) {
      const card = hexToRgb(theme.card);
      const bg = hexToRgb(theme.background);

      expect(contrastRatio(hexToRgb(theme.foreground), card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(theme["muted-foreground"]), card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(theme.primary), card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(theme.primary), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(theme.success), card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(theme.destructive), card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hexToRgb(theme["accent-privacy"]), card)).toBeGreaterThanOrEqual(4.5);

      // Text on /10 tinted alert/status surfaces over card
      for (const token of ["primary", "success", "destructive", "accent-privacy"]) {
        const fg = hexToRgb(theme[token]);
        const tintBg = mixRgb(fg, card, 0.1);
        expect(contrastRatio(fg, tintBg)).toBeGreaterThanOrEqual(4.5);
      }

      // Solid button foreground on background
      expect(
        contrastRatio(hexToRgb(theme["primary-foreground"]), hexToRgb(theme.primary))
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(hexToRgb(theme["destructive-foreground"]), hexToRgb(theme.destructive))
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("ensures BatchQueueWorkspace and FileUploadZone expose accessible dropzone, progressbar, and live status", () => {
    const batchSrc = fs.readFileSync(
      path.resolve("src/components/tools/BatchQueueWorkspace.tsx"),
      "utf8"
    );
    expect(batchSrc).toContain('tabIndex={-1}');
    expect(batchSrc).toContain('role="progressbar"');
    expect(batchSrc).toContain('aria-valuenow={summary.overallPercent}');
    expect(batchSrc).toContain('aria-live="polite"');
    expect(batchSrc).toContain("max-w-full truncate");

    const uploadSrc = fs.readFileSync(
      path.resolve("src/components/tools/FileUploadZone.tsx"),
      "utf8"
    );
    expect(uploadSrc).toContain('aria-describedby={`${inputId}-guidance`}');
    expect(uploadSrc).toContain("htmlFor={inputId}");
    expect(uploadSrc).not.toContain("tabIndex={-1}");
  });

  it("ensures MobileMenu restores focus on Escape and PwaRegister avoids 320px overflow", () => {
    const mobileMenuSrc = fs.readFileSync(
      path.resolve("src/components/layout/MobileMenu.tsx"),
      "utf8"
    );
    expect(mobileMenuSrc).toContain("toggleButtonRef.current?.focus()");

    const pwaSrc = fs.readFileSync(
      path.resolve("src/components/shared/PwaRegister.tsx"),
      "utf8"
    );
    expect(pwaSrc).toContain("left-4");
    expect(pwaSrc).toContain("flex-wrap");
  });

  it("sanitizes unicode, punctuation, and Windows reserved filenames safely for downloads", () => {
    expect(sanitizeDownloadFilename("résumé (final) — বাংলা #1.pdf")).toMatch(/\.pdf$/);
    expect(sanitizeDownloadFilename("CON.pdf")).not.toMatch(/^CON\.pdf$/i);
    expect(sanitizeDownloadFilename("../../../secret.pdf")).not.toContain("..");
  });
});


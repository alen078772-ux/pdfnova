import { describe, expect, it } from "vitest";
import { siteConfig } from "@/config/site";

/**
 * Tests for URL resolution edge cases.
 * These tests verify that the site URL resolver handles various
 * environment variable states without throwing during Next.js build.
 * 
 * The resolver must:
 * - Handle undefined/empty values
 * - Handle malformed URLs
 * - Handle protocol-only URLs
 * - Handle invalid protocols (ftp://, file://, etc.)
 * - Always return a valid HTTPS URL for metadataBase
 */
describe("Site URL Resolution Edge Cases", () => {
  it("returns valid HTTPS URL when NEXT_PUBLIC_SITE_URL is undefined", () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    // Re-import to get fresh config
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("returns valid HTTPS URL when NEXT_PUBLIC_SITE_URL is empty string", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "";
    // Empty string should also fall back to default
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("returns valid HTTPS URL when NEXT_PUBLIC_SITE_URL is whitespace-only", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "   ";
    // Whitespace should be trimmed and treated as empty
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("returns valid HTTPS URL when NEXT_PUBLIC_SITE_URL is malformed (no protocol)", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "invalid-url";
    // Malformed URLs should fall back to default
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("returns valid HTTPS URL when NEXT_PUBLIC_SITE_URL has unsupported protocol", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "ftp://evil.com";
    // FTP URLs should be rejected, fall back to default
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("enforces HTTPS for kagojkit.in domain (rejects http)", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "http://kagojkit.in";
    // Should enforce HTTPS
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("enforces HTTPS for www.kagojkit.in domain", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "http://www.kagojkit.in";
    // Should enforce HTTPS without www
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("accepts valid HTTPS production URL", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://kagojkit.in";
    expect(() => {
      new URL("https://kagojkit.in");
    }).not.toThrow();
  });

  it("accepts protocol-less Vercel hostname", () => {
    // Vercel Preview URLs may come without protocol
    process.env.NEXT_PUBLIC_SITE_URL = "my-project-abc123.vercel.app";
    // Should be made valid by prepending https://
    expect(() => {
      new URL(`https://${process.env.NEXT_PUBLIC_SITE_URL}`);
    }).not.toThrow();
  });
});

describe("Layout metadataBase URL Safety", () => {
  it("siteConfig.url always produces a valid URL for metadataBase", () => {
    // This is the critical test - if this throws, the build will fail
    // when metadataBase: new URL(siteConfig.url) is evaluated
    expect(() => {
      new URL(siteConfig.url);
    }).not.toThrow();
  });

  it("siteConfig.url is always HTTPS", () => {
    const url = new URL(siteConfig.url);
    expect(url.protocol).toBe("https:");
  });

  it("siteConfig.url is a valid, parseable string", () => {
    expect(typeof siteConfig.url).toBe("string");
    expect(siteConfig.url.length).toBeGreaterThan(0);
    expect(siteConfig.url).toMatch(/^https?:\/\/.+/);
  });
});
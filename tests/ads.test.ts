import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  formatAdsTxtLine,
  isValidAdSenseClientId,
  isValidAdSenseSlotId,
  resolveAdsConfig,
} from "@/config/ads";

function collectFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("Centralized AdSense configuration", () => {
  it("keeps ads disabled by default and rejects missing or malformed client IDs", () => {
    const empty = resolveAdsConfig({});
    expect(empty.enabled).toBe(false);
    expect(empty.clientId).toBeNull();
    expect(empty.slots.headerBanner).toBeNull();

    const missingId = resolveAdsConfig({
      NEXT_PUBLIC_ADSENSE_ENABLED: "true",
      NEXT_PUBLIC_ADSENSE_SLOT_HEADER: "1234567890",
    });
    expect(missingId.enabled).toBe(false);
    expect(missingId.clientId).toBeNull();

    const malformedId = resolveAdsConfig({
      NEXT_PUBLIC_ADSENSE_ENABLED: "true",
      NEXT_PUBLIC_ADSENSE_CLIENT_ID: "ca-pub-not-numeric",
    });
    expect(malformedId.enabled).toBe(false);
    expect(malformedId.clientId).toBeNull();
  });

  it("stays disabled when NEXT_PUBLIC_ADSENSE_ENABLED is false even with valid IDs", () => {
    const disabled = resolveAdsConfig({
      NEXT_PUBLIC_ADSENSE_ENABLED: "false",
      NEXT_PUBLIC_ADSENSE_CLIENT_ID: "ca-pub-1234567890123456",
      NEXT_PUBLIC_ADSENSE_SLOT_HEADER: "1111111111",
    });
    expect(disabled.enabled).toBe(false);
    expect(disabled.clientId).toBeNull();
    expect(disabled.slots.headerBanner).toBeNull();
  });

  it("enables ads with valid Publisher and slot IDs while ignoring invalid slots", () => {
    const enabled = resolveAdsConfig({
      NEXT_PUBLIC_ADSENSE_ENABLED: "true",
      NEXT_PUBLIC_ADSENSE_CLIENT_ID: "ca-pub-1234567890123456",
      NEXT_PUBLIC_ADSENSE_SLOT_HEADER: "1111111111",
      NEXT_PUBLIC_ADSENSE_SLOT_IN_CONTENT: "bad-slot",
      NEXT_PUBLIC_ADSENSE_SLOT_TOOL_RESULT: "2222222222",
    });
    expect(enabled.enabled).toBe(true);
    expect(enabled.clientId).toBe("ca-pub-1234567890123456");
    expect(enabled.slots.headerBanner).toBe("1111111111");
    expect(enabled.slots.inContent).toBeNull();
    expect(enabled.slots.toolResult).toBe("2222222222");
  });

  it("validates Publisher ID, slot ID, and ads.txt formatting", () => {
    expect(isValidAdSenseClientId("ca-pub-1234567890123456")).toBe(true);
    expect(isValidAdSenseClientId("pub-1234567890123456")).toBe(false);
    expect(isValidAdSenseSlotId("1234567890")).toBe(true);
    expect(isValidAdSenseSlotId("123")).toBe(false);

    expect(formatAdsTxtLine("ca-pub-1234567890123456")).toBe(
      "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0"
    );
    expect(formatAdsTxtLine(null)).toBeNull();
    expect(formatAdsTxtLine("invalid")).toBeNull();
  });
});

describe("Processing isolation from advertising code", () => {
  it("ensures no PDF or image processor imports AdSense config or ad components", () => {
    const processorsDir = path.resolve(process.cwd(), "src/lib/processors");
    const files = collectFiles(processorsDir);
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("@/config/ads");
      expect(content).not.toContain("@/components/ads");
      expect(content).not.toContain("adsbygoogle");
      expect(content).not.toContain("googlesyndication");
    }
  });
});

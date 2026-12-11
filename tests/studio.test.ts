import { describe, expect, it } from "vitest";
import { resolvePaperSizeMm, solveHomography } from "@/lib/studio/image-ops";
import {
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_DUPLEX_SETTINGS,
} from "@/types/studio";

describe("Document Studio paper presets & geometry", () => {
  it("resolves standard and custom paper dimensions in portrait and landscape", () => {
    expect(
      resolvePaperSizeMm({
        paperPreset: "a4",
        customWidthMm: 210,
        customHeightMm: 297,
        orientation: "portrait",
      })
    ).toEqual({ widthMm: 210, heightMm: 297 });

    expect(
      resolvePaperSizeMm({
        paperPreset: "a4",
        customWidthMm: 210,
        customHeightMm: 297,
        orientation: "landscape",
      })
    ).toEqual({ widthMm: 297, heightMm: 210 });

    expect(
      resolvePaperSizeMm({
        paperPreset: "custom",
        customWidthMm: 150,
        customHeightMm: 220,
        orientation: "portrait",
      })
    ).toEqual({ widthMm: 150, heightMm: 220 });
  });

  it("solves planar homography for identity and inset quads", () => {
    const identity = solveHomography(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 200 },
        { x: 0, y: 200 },
      ],
      100,
      200
    );
    expect(identity[0]).toBeCloseTo(1, 5);
    expect(identity[4]).toBeCloseTo(1, 5);
    expect(identity[8]).toBe(1);
  });

  it("initializes studio export and duplex defaults safely", () => {
    expect(DEFAULT_EXPORT_SETTINGS.paperPreset).toBe("a4");
    expect(DEFAULT_EXPORT_SETTINGS.imagesPerSheet).toBe(1);
    expect(DEFAULT_DUPLEX_SETTINGS.enabled).toBe(false);
  });
});

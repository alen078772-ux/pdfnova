import { describe, expect, it } from "vitest";
import {
  inspectFullRegion,
  solidSnapshot,
  normToPixelRect,
  BLACK,
} from "@/lib/inspect/pixel-inspector";

const W = 200;
const H = 200;

const REDACT_REGION = { xNorm: 0.25, yNorm: 0.25, widthNorm: 0.5, heightNorm: 0.5 };
const GREEN_REGION = { xNorm: 0.75, yNorm: 0.75, widthNorm: 0.2, heightNorm: 0.2 };
const BLUE_REGION = { xNorm: 0.0, yNorm: 0.0, widthNorm: 0.2, heightNorm: 0.2 };
const IMG_REGION = { xNorm: 0.25, yNorm: 0.25, widthNorm: 0.5, heightNorm: 0.25 };
const TEXT_REGION = { xNorm: 0.25, yNorm: 0.5, widthNorm: 0.5, heightNorm: 0.25 };

function buildOriginal(): ReturnType<typeof solidSnapshot> {
  const img = solidSnapshot(W, H, { r: 255, g: 255, b: 255 });
  const rect = normToPixelRect(IMG_REGION, W, H);
  // fill sensitive image (red) inside region
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const i = (y * W + x) * 4;
      img.data[i] = 200; img.data[i + 1] = 30; img.data[i + 2] = 30;
    }
  }
  // sensitive text (dark) inside region
  const tr = normToPixelRect(TEXT_REGION, W, H);
  for (let y = tr.y; y < tr.y + tr.height; y++) {
    for (let x = tr.x; x < tr.x + tr.width; x++) {
      const i = (y * W + x) * 4;
      img.data[i] = 20; img.data[i + 1] = 20; img.data[i + 2] = 20;
    }
  }
  // green marker
  const gr = normToPixelRect(GREEN_REGION, W, H);
  for (let y = gr.y; y < gr.y + gr.height; y++) {
    for (let x = gr.x; x < gr.x + gr.width; x++) {
      const i = (y * W + x) * 4;
      img.data[i] = 0; img.data[i + 1] = 127; img.data[i + 2] = 0;
    }
  }
  // blue marker
  const br = normToPixelRect(BLUE_REGION, W, H);
  for (let y = br.y; y < br.y + br.height; y++) {
    for (let x = br.x; x < br.x + br.width; x++) {
      const i = (y * W + x) * 4;
      img.data[i] = 0; img.data[i + 1] = 0; img.data[i + 2] = 255;
    }
  }
  return img;
}

describe("redact pixel inspector G.66.5", () => {
  it("01 correct opaque redaction passes", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    // black out redaction region
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(true);
    expect(res.failedAssertions).toBe(0);
  });

  it("02 unredacted sensitive content rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal(); // unchanged = sensitive still there
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.primaryReason).toBe("SENSITIVE_CONTENT_NOT_REDACTED");
  });

  it("03 incomplete region coverage rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    // only partial fill (half the region)
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + Math.floor(rr.height / 2); y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.failedAssertions).toBeGreaterThan(0);
  });

  it("04 displaced region rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    // displaced: fill a region shifted right that does not overlap the target region
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x + rr.width + 10; x < rr.x + rr.width + 10 + rr.width && x < W; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.primaryReason).toBe("REGION_DISPLACED");
  });

  it("05 boundary pixel leakage rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    // leave one sensitive red pixel inside the region
    const center = (rr.y + 1) * W + (rr.x + 1);
    exported.data[center * 4] = 200; exported.data[center * 4 + 1] = 30; exported.data[center * 4 + 2] = 30;
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.metrics.remainingSensitivePixels).toBeGreaterThan(0);
  });

  it("06 incorrect fill color rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 255; exported.data[i + 1] = 255; exported.data[i + 2] = 255; // white instead of black
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
  });

  it("07 partial transparency rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    // mix: keep some dark sensitive pixels AND some black fill -> partial coverage
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        const keep = (x + y) % 2 === 0;
        if (keep) {
          exported.data[i] = 20; exported.data[i + 1] = 20; exported.data[i + 2] = 20;
        } else {
          exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
        }
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
  });

  it("08 missing reference marker rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    // wipe the green marker (make it white)
    const gr = normToPixelRect(GREEN_REGION, W, H);
    for (let y = gr.y; y < gr.y + gr.height; y++) {
      for (let x = gr.x; x < gr.x + gr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 255; exported.data[i + 1] = 255; exported.data[i + 2] = 255;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.primaryReason).toBe("MISSING_REFERENCE_MARKER");
  });

  it("09 invalid inspection coordinates rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    // region extending out of bounds: inspector clamps; should still fail original sanity? Actually clamped region inspects fine.
    // Use a totally out-of-range region that clamps to 1px; expect failure due to tiny coverage.
    const res = inspectFullRegion(original, exported, {
      redactionRegion: { xNorm: 1.5, yNorm: 1.5, widthNorm: 0.5, heightNorm: 0.5 },
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
  });

  it("10 empty/invalid original sensitive fixture rejected", () => {
    const original = solidSnapshot(W, H, { r: 255, g: 255, b: 255 }); // no sensitive content
    const exported = solidSnapshot(W, H, { r: 255, g: 255, b: 255 });
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.primaryReason).toBe("ORIGINAL_SENSITIVE_MISSING");
  });

  it("11 green marker preservation reported", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(true);
    expect(res.metrics.remainingSensitivePixels).toBe(0);
  });

  it("12 blue marker preservation reported", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(true);
    expect(res.checks.every((c) => c.passed)).toBe(true);
  });

  it("13 valid opaque black fill is accepted", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(true);
    expect(res.metrics.remainingSensitivePixels).toBe(0);
    expect(res.metrics.redactionCoveragePercent).toBeGreaterThan(90);
  });

  it("14 black fill is not misclassified as exposed text", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(true);
    expect(res.metrics.remainingSensitivePixels).toBe(0);
  });

  it("15 original unredacted content is rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal(); // unchanged = sensitive still present
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.metrics.remainingSensitivePixels).toBeGreaterThan(0);
  });

  it("16 a single exposed sensitive pixel is detected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const center = (rr.y + 1) * W + (rr.x + 1);
    exported.data[center * 4] = 200; exported.data[center * 4 + 1] = 30; exported.data[center * 4 + 2] = 30;
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.metrics.remainingSensitivePixels).toBeGreaterThan(0);
  });

  it("17 boundary leakage is detected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    // sensitive dark pixel exactly on region boundary (interior fill edge)
    exported.data[(rr.y * W + rr.x) * 4] = 20; exported.data[(rr.y * W + rr.x) * 4 + 1] = 20; exported.data[(rr.y * W + rr.x) * 4 + 2] = 20;
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.metrics.remainingSensitivePixels).toBeGreaterThan(0);
  });

  it("18 incorrect fill color is rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 255; exported.data[i + 1] = 255; exported.data[i + 2] = 255; // white instead of black
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.metrics.redactionCoveragePercent).toBeLessThan(100);
  });

  it("19 partial coverage is rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + Math.floor(rr.height / 2); y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.metrics.redactionCoveragePercent).toBeLessThan(100);
  });

  it("20 missing reference markers are rejected", () => {
    const original = buildOriginal();
    const exported = buildOriginal();
    const rr = normToPixelRect(REDACT_REGION, W, H);
    for (let y = rr.y; y < rr.y + rr.height; y++) {
      for (let x = rr.x; x < rr.x + rr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 0; exported.data[i + 1] = 0; exported.data[i + 2] = 0;
      }
    }
    // wipe green marker
    const gr = normToPixelRect(GREEN_REGION, W, H);
    for (let y = gr.y; y < gr.y + gr.height; y++) {
      for (let x = gr.x; x < gr.x + gr.width; x++) {
        const i = (y * W + x) * 4;
        exported.data[i] = 255; exported.data[i + 1] = 255; exported.data[i + 2] = 255;
      }
    }
    const res = inspectFullRegion(original, exported, {
      redactionRegion: REDACT_REGION,
      preserveGreen: GREEN_REGION,
      preserveBlue: BLUE_REGION,
      sensitiveImageRegion: IMG_REGION,
      sensitiveTextRegion: TEXT_REGION,
      expectedFill: BLACK,
    });
    expect(res.ok).toBe(false);
    expect(res.primaryReason).toBe("MISSING_REFERENCE_MARKER");
  });
});
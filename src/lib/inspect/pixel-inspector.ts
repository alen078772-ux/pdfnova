/**
 * Full-region pixel inspection helpers for redaction verification (G.66.5.2B.5B).
 *
 * Pure, browser-agnostic logic operating on an `ImageData`-like snapshot, so the
 * exact same code used by the browser harness (scripts/__g665_static/inspect.html)
 * can be exercised by Vitest (tests/redact-pdf-pixel-inspector-g665.test.ts).
 *
 * Design contract:
 *  - Expected coordinates are computed HERE from normalized rectangles with an
 *    independent floor/ceil conversion. This inspector deliberately does NOT
 *    import the production `regionNormToCanvasRect` helper, so the helper under
 *    test is not used to derive the test oracle.
 *  - Tolerances are small and specific. A fill tolerance is tight so a single
 *    leaked/garbled pixel is visible; nothing here conceals exposed content.
 */

export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const BLACK: RGB = { r: 0, g: 0, b: 0 };
export const WHITE: RGB = { r: 255, g: 255, b: 255 };
export const GREEN_MARKER: RGB = { r: 0, g: 127, b: 0 };
export const BLUE_MARKER: RGB = { r: 0, g: 0, b: 255 };
export const SENSITIVE_IMAGE_RED: RGB = { r: 200, g: 30, b: 30 };

export interface RegionNorm {
  readonly xNorm: number;
  readonly yNorm: number;
  readonly widthNorm: number;
  readonly heightNorm: number;
}

export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Minimal view of a canvas pixel buffer (what ctx.getImageData returns). */
export interface ImageSnapshot {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface CheckResult {
  readonly id: string;
  readonly label: string;
  readonly passed: boolean;
  readonly reason?: string;
  readonly detail?: Record<string, unknown>;
}

export interface InspectorMetrics {
  readonly originalSensitivePixels: number;
  readonly totalRegionPixelsInspected: number;
  readonly remainingSensitivePixels: number;
  readonly redactionCoveragePercent: number;
  readonly unexpectedNonRedactedChanges: number;
}

export interface InspectorResult {
  readonly ok: boolean;
  readonly failedAssertions: number;
  readonly primaryReason: string | null;
  readonly checks: CheckResult[];
  readonly metrics: InspectorMetrics;
}

export interface FullRegionConfig {
  readonly redactionRegion: RegionNorm;
  readonly preserveGreen: RegionNorm;
  readonly preserveBlue: RegionNorm;
  /** Region in page space that contains the sensitive raster image (original & exported share layout). */
  readonly sensitiveImageRegion: RegionNorm;
  /** Region in page space that contains sensitive text (original & exported share layout). */
  readonly sensitiveTextRegion: RegionNorm;
  readonly expectedFill: RGB;
  readonly fillTolerance?: number;
  readonly greenTolerance?: number;
  readonly blueTolerance?: number;
  readonly sensitiveImageTolerance?: number;
  /** Inset (px) excluded from fill sampling to avoid 1px raster edge antialiasing. */
  readonly borderInset?: number;
  /** Minimum sensitive-image pixels present in the original (fixture sanity). */
  readonly minSensitivePixels?: number;
  /** Minimum dark-text pixels present in the original sensitive-text region. */
  readonly minTextPixels?: number;
  /** Max differing pixels allowed outside the redaction region (displacement/mirroring guard). */
  readonly maxOutsideChangesPercent?: number;
}

const DEFAULT_FILL_TOL = 12;
const DEFAULT_MARKER_TOL = 40;
const DEFAULT_IMAGE_TOL = 40;
const DEFAULT_BORDER_INSET = 2;
const DEFAULT_MIN_SENSITIVE_PIXELS = 200;
const DEFAULT_MIN_TEXT_PIXELS = 200;
const DEFAULT_MAX_OUTSIDE_PERCENT = 0.5;

export function colorClose(a: RGB, b: RGB, tol: number): boolean {
  return (
    Math.abs(a.r - b.r) <= tol &&
    Math.abs(a.g - b.g) <= tol &&
    Math.abs(a.b - b.b) <= tol
  );
}

export function pixelAt(img: ImageSnapshot, x: number, y: number): RGB {
  const xi = Math.min(img.width - 1, Math.max(0, Math.floor(x)));
  const yi = Math.min(img.height - 1, Math.max(0, Math.floor(y)));
  const i = (yi * img.width + xi) * 4;
  return { r: img.data[i], g: img.data[i + 1], b: img.data[i + 2] };
}

/**
 * Independent normalized -> pixel conversion (floor origin, ceil extent).
 * NOT derived from the production coordinate helper.
 */
export function normToPixelRect(
  region: RegionNorm,
  width: number,
  height: number
): PixelRect {
  const x1 = Math.max(0, Math.floor(region.xNorm * width));
  const y1 = Math.max(0, Math.floor(region.yNorm * height));
  const x2 = Math.min(width, Math.ceil((region.xNorm + region.widthNorm) * width));
  const y2 = Math.min(height, Math.ceil((region.yNorm + region.heightNorm) * height));
  return {
    x: x1,
    y: y1,
    width: Math.max(1, x2 - x1),
    height: Math.max(1, y2 - y1),
  };
}

export interface ColorCount {
  readonly total: number;
  readonly matching: number;
  readonly mismatching: number;
}

export function countColorInRect(
  img: ImageSnapshot,
  rect: PixelRect,
  expected: RGB,
  tolerance: number
): ColorCount {
  let total = 0;
  let matching = 0;
  const xEnd = Math.min(img.width, rect.x + rect.width);
  const yEnd = Math.min(img.height, rect.y + rect.height);
  for (let y = Math.max(0, rect.y); y < yEnd; y += 1) {
    for (let x = Math.max(0, rect.x); x < xEnd; x += 1) {
      total += 1;
      if (colorClose(pixelAt(img, x, y), expected, tolerance)) matching += 1;
    }
  }
  return { total, matching, mismatching: total - matching };
}

/** Count pixels matching a color within a rect, clamped to image bounds. */
export function countColorInRegion(
  img: ImageSnapshot,
  region: RegionNorm,
  expected: RGB,
  tolerance: number
): ColorCount {
  return countColorInRect(img, normToPixelRect(region, img.width, img.height), expected, tolerance);
}

/** Count "sensitive image" colored pixels in a region (reddish, not fill/marker). */
export function countSensitiveImagePixels(
  img: ImageSnapshot,
  region: RegionNorm,
  expected: RGB = SENSITIVE_IMAGE_RED,
  tolerance = DEFAULT_IMAGE_TOL
): number {
  const rect = normToPixelRect(region, img.width, img.height);
  let count = 0;
  const xEnd = Math.min(img.width, rect.x + rect.width);
  const yEnd = Math.min(img.height, rect.y + rect.height);
  for (let y = Math.max(0, rect.y); y < yEnd; y += 1) {
    for (let x = Math.max(0, rect.x); x < xEnd; x += 1) {
      const p = pixelAt(img, x, y);
      // Strongly red-dominant: distinguishes the fixture image from black/white/green/blue.
      if (p.r > 120 && p.r > p.g + 60 && p.r > p.b + 60) count += 1;
    }
  }
  return count;
}

/** Count near-black (text/fill) pixels in a region. */
export function countDarkPixels(
  img: ImageSnapshot,
  region: RegionNorm,
  threshold = 110
): number {
  const rect = normToPixelRect(region, img.width, img.height);
  let count = 0;
  const xEnd = Math.min(img.width, rect.x + rect.width);
  const yEnd = Math.min(img.height, rect.y + rect.height);
  for (let y = Math.max(0, rect.y); y < yEnd; y += 1) {
    for (let x = Math.max(0, rect.x); x < xEnd; x += 1) {
      const p = pixelAt(img, x, y);
      if (p.r < threshold && p.g < threshold && p.b < threshold) count += 1;
    }
  }
  return count;
}

/**
 * Inspect the redaction region for solid correct fill over its full extent,
 * excluding a thin border for raster edge antialiasing.
 */
export function inspectRedactionFill(
  img: ImageSnapshot,
  region: RegionNorm,
  expectedFill: RGB,
  tolerance: number,
  borderInset = DEFAULT_BORDER_INSET
): ColorCount & { borderInset: number } {
  const full = normToPixelRect(region, img.width, img.height);
  const x = Math.max(0, full.x + borderInset);
  const y = Math.max(0, full.y + borderInset);
  const xEnd = Math.min(img.width, full.x + full.width - borderInset);
  const yEnd = Math.min(img.height, full.y + full.height - borderInset);
  const inner: PixelRect = {
    x,
    y,
    width: Math.max(0, xEnd - x),
    height: Math.max(0, yEnd - y),
  };
  const res = countColorInRect(img, inner, expectedFill, tolerance);
  return { ...res, borderInset };
}

/**
 * Count fill-colored pixels OUTSIDE the redaction region (to detect a displaced
 * or misplaced black box). Scans the whole page then subtracts the region.
 */
export function countFillOutsideRegion(
  img: ImageSnapshot,
  region: RegionNorm,
  expectedFill: RGB,
  tolerance: number
): number {
  const rect = normToPixelRect(region, img.width, img.height);
  const total = countColorInRect(img, { x: 0, y: 0, width: img.width, height: img.height }, expectedFill, tolerance);
  const inside = countColorInRect(img, rect, expectedFill, tolerance);
  return Math.max(0, total.matching - inside.matching);
}

/**
 * Full-region inspection of an original fixture vs an exported redacted PDF.
 *
 * Both snapshots must be full-page renders at the same scale so pixel coordinates
 * correspond 1:1.
 */
export function inspectFullRegion(
  original: ImageSnapshot,
  exported: ImageSnapshot,
  config: FullRegionConfig
): InspectorResult {
  const fillTolerance = config.fillTolerance ?? DEFAULT_FILL_TOL;
  const greenTolerance = config.greenTolerance ?? DEFAULT_MARKER_TOL;
  const blueTolerance = config.blueTolerance ?? DEFAULT_MARKER_TOL;
  const imageTolerance = config.sensitiveImageTolerance ?? DEFAULT_IMAGE_TOL;
  const borderInset = config.borderInset ?? DEFAULT_BORDER_INSET;
  const minSensitive = config.minSensitivePixels ?? DEFAULT_MIN_SENSITIVE_PIXELS;
  const minText = config.minTextPixels ?? DEFAULT_MIN_TEXT_PIXELS;
  const maxOutsidePercent = config.maxOutsideChangesPercent ?? DEFAULT_MAX_OUTSIDE_PERCENT;

  const checks: CheckResult[] = [];
  const metrics: {
    originalSensitivePixels: number;
    totalRegionPixelsInspected: number;
    remainingSensitivePixels: number;
    redactionCoveragePercent: number;
    unexpectedNonRedactedChanges: number;
  } = {
    originalSensitivePixels: 0,
    totalRegionPixelsInspected: 0,
    remainingSensitivePixels: 0,
    redactionCoveragePercent: 0,
    unexpectedNonRedactedChanges: 0,
  };

  const addCheck = (
    id: string,
    label: string,
    passed: boolean,
    detail?: Record<string, unknown>,
    reason?: string
  ): void => {
    checks.push({ id, label, passed, detail, ...(reason ? { reason } : {}) });
  };

  // ---- Original fixture sanity: sensitive content must exist before removal. ----
  // The original image is the authoritative proof of sensitive content. The
  // original TEXT region is treated as an additional sanity signal only when
  // the configured region actually contains dark content; a fixture that is an
  // image-only sensitive page still counts as a valid sensitive original.
  const origSensitiveImage = countSensitiveImagePixels(original, config.sensitiveImageRegion, SENSITIVE_IMAGE_RED, imageTolerance);
  const origTextPixels = countDarkPixels(original, config.sensitiveTextRegion);
  metrics.originalSensitivePixels = Math.max(origSensitiveImage, origTextPixels);

  addCheck(
    "ORIGINAL_SENSITIVE_CONTENT_PRESENT",
    "Original contains sensitive content (image and/or text)",
    metrics.originalSensitivePixels >= minSensitive,
    { imagePixels: origSensitiveImage, textPixels: origTextPixels, minRequired: minSensitive },
    metrics.originalSensitivePixels < minSensitive ? "ORIGINAL_SENSITIVE_MISSING" : undefined
  );

  // ---- Exported redaction region must be solid expected fill. ----
  const fillCount = inspectRedactionFill(exported, config.redactionRegion, config.expectedFill, fillTolerance, borderInset);
  const regionPx = normToPixelRect(config.redactionRegion, exported.width, exported.height);
  const regionTotal = Math.max(1, regionPx.width * regionPx.height);
  const coverage = regionTotal === 0 ? 0 : (fillCount.matching / regionTotal) * 100;
  metrics.redactionCoveragePercent = Math.round(coverage * 100) / 100;
  metrics.totalRegionPixelsInspected += fillCount.total;

  const interiorFilled = fillCount.mismatching === 0 && fillCount.total > 0;
  addCheck(
    "REDACTION_INTERIOR_SOLID_FILL",
    "Redaction interior is fully covered with the expected fill color",
    interiorFilled,
    { matching: fillCount.matching, mismatching: fillCount.mismatching, total: fillCount.total, coveragePercent: metrics.redactionCoveragePercent, expectedFill: config.expectedFill, tolerance: fillTolerance },
    interiorFilled ? undefined : "INSUFFICIENT_COVERAGE"
  );

  // ---- No exposed sensitive image pixels inside the redaction region. ----
  const remainingImage = countSensitiveImagePixels(exported, config.redactionRegion, SENSITIVE_IMAGE_RED, imageTolerance);
  // Count dark pixels that are NOT the redaction fill (i.e. exposed sensitive text).
  const rr = normToPixelRect(config.redactionRegion, exported.width, exported.height);
  let remainingDark = 0;
  const xEnd = Math.min(exported.width, rr.x + rr.width);
  const yEnd = Math.min(exported.height, rr.y + rr.height);
  for (let y = Math.max(0, rr.y); y < yEnd; y += 1) {
    for (let x = Math.max(0, rr.x); x < xEnd; x += 1) {
      const p = pixelAt(exported, x, y);
      const isFill = colorClose(p, config.expectedFill, fillTolerance);
      if (!isFill && p.r < 110 && p.g < 110 && p.b < 110) remainingDark += 1;
    }
  }
  const remainingSensitive = remainingImage + remainingDark;
  metrics.remainingSensitivePixels = remainingSensitive;
  addCheck(
    "NO_EXPOSED_SENSITIVE_IMAGE",
    "No sensitive image pixels remain inside the redaction region",
    remainingSensitive === 0,
    { pixels: remainingSensitive },
    remainingSensitive > 0 ? "EXPOSED_SENSITIVE_CONTENT" : undefined
  );

  // ---- Redaction boundaries: fill must not over-extend beyond the region. ----
  const fillOutside = countFillOutsideRegion(exported, config.redactionRegion, config.expectedFill, fillTolerance);
  addCheck(
    "REDACTION_NO_OVERFLOW",
    "Redaction fill does not extend outside the specified region",
    fillOutside === 0,
    { fillPixelsOutsideRegion: fillOutside },
    fillOutside > 0 ? "FILL_OVERFLOW" : undefined
  );

  // ---- Preserved reference markers (green & blue) intact in the export. ----
  const green = countColorInRegion(exported, config.preserveGreen, GREEN_MARKER, greenTolerance);
  metrics.totalRegionPixelsInspected += green.total;
  addCheck(
    "PRESERVED_GREEN_MARKER",
    "Green reference marker preserved",
    green.mismatching === 0 && green.total > 0,
    { matching: green.matching, mismatching: green.mismatching, total: green.total },
    green.mismatching > 0 || green.total === 0 ? "MISSING_REFERENCE_MARKER" : undefined
  );

  const blue = countColorInRegion(exported, config.preserveBlue, BLUE_MARKER, blueTolerance);
  metrics.totalRegionPixelsInspected += blue.total;
  addCheck(
    "PRESERVED_BLUE_MARKER",
    "Blue reference marker preserved",
    blue.mismatching === 0 && blue.total > 0,
    { matching: blue.matching, mismatching: blue.mismatching, total: blue.total },
    blue.mismatching > 0 || blue.total === 0 ? "MISSING_REFERENCE_MARKER" : undefined
  );

  // ---- No unexpected displacement/mirroring: content outside redaction unchanged. ----
  const outsideChanges = countChangesOutsideRegion(original, exported, config.redactionRegion, fillTolerance);
  metrics.unexpectedNonRedactedChanges = outsideChanges;
  const outsidePct = (outsideChanges / Math.max(1, exported.width * exported.height)) * 100;
  addCheck(
    "UNREDACTED_CONTENT_PRESERVED",
    "Content outside the redaction region unchanged (no displacement/mirroring)",
    outsidePct <= maxOutsidePercent,
    { differingPixels: outsideChanges, outsidePercent: Math.round(outsidePct * 100) / 100, maxAllowedPercent: maxOutsidePercent },
    outsidePct > maxOutsidePercent ? "UNEXPECTED_DISPLACEMENT" : undefined
  );

  // ---- Derive primary reason (ordered specificity). ----
  const failed = checks.filter((c) => !c.passed);
  let primaryReason: string | null = null;
  if (failed.length === 0) {
    primaryReason = null;
  } else {
    const byId = (id: string) => checks.find((c) => c.id === id);
    const origMissing = byId("ORIGINAL_SENSITIVE_CONTENT_PRESENT") && !byId("ORIGINAL_SENSITIVE_CONTENT_PRESENT")!.passed;
    const greenMissing = byId("PRESERVED_GREEN_MARKER") && !byId("PRESERVED_GREEN_MARKER")!.passed;
    const blueMissing = byId("PRESERVED_BLUE_MARKER") && !byId("PRESERVED_BLUE_MARKER")!.passed;

    // Derive primary reason (ordered specificity).
    if (origMissing) primaryReason = "ORIGINAL_SENSITIVE_MISSING";
    else if (interiorFilled && (greenMissing || blueMissing)) {
      primaryReason = "MISSING_REFERENCE_MARKER";
    } else if (!interiorFilled) {
      const fillCoverage = metrics.redactionCoveragePercent / 100;
      if (fillCoverage === 0) {
        const darkFrac = darkFractionInRegion(exported, config.redactionRegion);
        const fillElsewhere = countFillOutsideRegion(exported, config.redactionRegion, config.expectedFill, fillTolerance) > 0;
        if (fillElsewhere) primaryReason = "REGION_DISPLACED";
        else if (darkFrac > 0.5) primaryReason = "PARTIAL_TRANSPARENCY";
        else primaryReason = "SENSITIVE_CONTENT_NOT_REDACTED";
      } else {
        primaryReason = "INSUFFICIENT_COVERAGE";
      }
    } else if (byId("REDACTION_NO_OVERFLOW") && !byId("REDACTION_NO_OVERFLOW")!.passed) {
      primaryReason = "FILL_OVERFLOW";
    } else if (byId("UNREDACTED_CONTENT_PRESERVED") && !byId("UNREDACTED_CONTENT_PRESERVED")!.passed) {
      primaryReason = "UNEXPECTED_DISPLACEMENT";
    } else {
      primaryReason = "EXPOSED_SENSITIVE_CONTENT";
    }
  }

  const ok = failed.length === 0;
  return {
    ok,
    failedAssertions: failed.length,
    primaryReason,
    checks,
    metrics,
  };
}

function darkFractionInRegion(img: ImageSnapshot, region: RegionNorm): number {
  const rect = normToPixelRect(region, img.width, img.height);
  const xEnd = Math.min(img.width, rect.x + rect.width);
  const yEnd = Math.min(img.height, rect.y + rect.height);
  let dark = 0;
  let total = 0;
  for (let y = Math.max(0, rect.y); y < yEnd; y += 1) {
    for (let x = Math.max(0, rect.x); x < xEnd; x += 1) {
      total += 1;
      const p = pixelAt(img, x, y);
      if (p.r < 140 && p.g < 140 && p.b < 140) dark += 1;
    }
  }
  return total === 0 ? 0 : dark / total;
}

/** Count pixels outside `region` where original and exported differ beyond tolerance. */
export function countChangesOutsideRegion(
  original: ImageSnapshot,
  exported: ImageSnapshot,
  region: RegionNorm,
  tolerance: number
): number {
  const regionPx = normToPixelRect(region, original.width, original.height);
  const inRegion = new Set<number>();
  const xEnd = Math.min(original.width, regionPx.x + regionPx.width);
  const yEnd = Math.min(original.height, regionPx.y + regionPx.height);
  for (let y = Math.max(0, regionPx.y); y < yEnd; y += 1) {
    for (let x = Math.max(0, regionPx.x); x < xEnd; x += 1) {
      inRegion.add(y * original.width + x);
    }
  }
  let changes = 0;
  const w = Math.min(original.width, exported.width);
  const h = Math.min(original.height, exported.height);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (inRegion.has(y * original.width + x)) continue;
      const o = pixelAt(original, x, y);
      const e = pixelAt(exported, x, y);
      if (!colorClose(o, e, tolerance)) changes += 1;
    }
  }
  return changes;
}

/** Build an ImageSnapshot from raw RGBA bytes (e.g. from a canvas or test fixture). */
export function snapshotFromBytes(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): ImageSnapshot {
  return { data: data as Uint8ClampedArray, width, height };
}

/** Create a blank snapshot filled with a single color (for negative-control construction). */
export function solidSnapshot(width: number, height: number, color: RGB): ImageSnapshot {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = color.r;
    data[i * 4 + 1] = color.g;
    data[i * 4 + 2] = color.b;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height };
}
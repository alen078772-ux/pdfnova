import { describe, expect, it } from "vitest";
import {
  normalizeRedactionRect,
  regionNormToCanvasRect,
  computeSafeRenderScale,
} from "@/lib/processors/pdf/redact-pdf";

describe("redaction coordinate handling G.66.5", () => {
  it("01 normalize keeps valid rect", () => {
    const r = normalizeRedactionRect({ xNorm: 0.1, yNorm: 0.2, widthNorm: 0.3, heightNorm: 0.4 });
    expect(r).toEqual({ xNorm: 0.1, yNorm: 0.2, widthNorm: 0.3, heightNorm: 0.4 });
  });

  it("02 normalize flips negative width", () => {
    const r = normalizeRedactionRect({ xNorm: 0.4, yNorm: 0.2, widthNorm: -0.3, heightNorm: 0.4 });
    expect(r.xNorm).toBeCloseTo(0.1);
    expect(r.widthNorm).toBeCloseTo(0.3);
  });

  it("03 normalize flips negative height", () => {
    const r = normalizeRedactionRect({ xNorm: 0.1, yNorm: 0.6, widthNorm: 0.3, heightNorm: -0.4 });
    expect(r.yNorm).toBeCloseTo(0.2);
    expect(r.heightNorm).toBeCloseTo(0.4);
  });

  it("04 normalize clamps to bounds", () => {
    const r = normalizeRedactionRect({ xNorm: 0.9, yNorm: 0.9, widthNorm: 0.5, heightNorm: 0.5 });
    expect(r.xNorm + r.widthNorm).toBeLessThanOrEqual(1);
    expect(r.yNorm + r.heightNorm).toBeLessThanOrEqual(1);
  });

  it("05 normalize min dimensions", () => {
    const r = normalizeRedactionRect({ xNorm: 0, yNorm: 0, widthNorm: 0, heightNorm: 0 });
    expect(r.widthNorm).toBeGreaterThanOrEqual(0.005);
    expect(r.heightNorm).toBeGreaterThanOrEqual(0.005);
  });

  it("06 normalize handles non-finite", () => {
    const r = normalizeRedactionRect({ xNorm: NaN, yNorm: Infinity, widthNorm: NaN, heightNorm: -Infinity });
    expect(Number.isFinite(r.xNorm)).toBe(true);
    expect(Number.isFinite(r.widthNorm)).toBe(true);
  });

  it("07 canvas rect integer pixels", () => {
    const r = regionNormToCanvasRect({ xNorm: 0.1, yNorm: 0.2, widthNorm: 0.3, heightNorm: 0.4 }, 100, 200);
    expect(r.x).toBe(10);
    expect(r.y).toBe(40);
    expect(r.width).toBe(30);
    expect(r.height).toBeGreaterThanOrEqual(80);
  });

  it("08 canvas rect rounds outward", () => {
    const r = regionNormToCanvasRect({ xNorm: 0.123, yNorm: 0.456, widthNorm: 0.1, heightNorm: 0.1 }, 100, 100);
    expect(r.x).toBe(12);
    expect(r.y).toBe(45);
    expect(r.width).toBeGreaterThanOrEqual(10);
  });

  it("09 canvas rect clamps to canvas", () => {
    const r = regionNormToCanvasRect({ xNorm: 0.9, yNorm: 0.9, widthNorm: 0.5, heightNorm: 0.5 }, 100, 100);
    expect(r.x + r.width).toBeLessThanOrEqual(100);
    expect(r.y + r.height).toBeLessThanOrEqual(100);
  });

  it("10 canvas rect min size 1", () => {
    const r = regionNormToCanvasRect({ xNorm: 0, yNorm: 0, widthNorm: 0.001, heightNorm: 0.001 }, 100, 100);
    expect(r.width).toBeGreaterThanOrEqual(1);
    expect(r.height).toBeGreaterThanOrEqual(1);
  });

  it("11 safe scale computes", () => {
    const s = computeSafeRenderScale(595, 842, 2);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThanOrEqual(3);
  });

  it("12 safe scale invalid dims throws", () => {
    expect(() => computeSafeRenderScale(0, 842, 2)).toThrow();
    expect(() => computeSafeRenderScale(595, -1, 2)).toThrow();
  });

  it("13 safe scale min scale", () => {
    const s = computeSafeRenderScale(10000, 10000, 2);
    expect(s).toBeGreaterThanOrEqual(0.5);
  });

  it("14 rotation normalization visual dimensions", () => {
    // 90 degree visual swap sanity: helper returns normalized rect unchanged regardless of rotation
    const r = normalizeRedactionRect({ xNorm: 0.05, yNorm: 0.1, widthNorm: 0.2, heightNorm: 0.05 });
    expect(r.widthNorm).toBe(0.2);
    expect(r.heightNorm).toBe(0.05);
  });

  it("15 multiple coordinate combos", () => {
    for (const [w, h] of [[100, 100], [595, 842], [700, 500]]) {
      const r = regionNormToCanvasRect({ xNorm: 0.5, yNorm: 0.5, widthNorm: 0.1, heightNorm: 0.1 }, w, h);
      expect(r.x).toBe(Math.floor(0.5 * w));
      expect(r.y).toBe(Math.floor(0.5 * h));
    }
  });
});
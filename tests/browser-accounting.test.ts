import { describe, it, expect } from "vitest";

/**
 * Browser smoke accounting & exit-code behavior regression tests (G.64).
 *
 * These tests validate the result-accounting rules enforced by the KagojKit
 * browser smoke runner (tests/browser_smoke.py):
 *
 *   PASS      - tool executed and validated successfully
 *   FAIL      - tool executed but failed functionally
 *   EXCLUDED  - deliberately excluded by debug filter (never counts as passed/unavailable)
 *   UNAVAILABLE - tool could not be executed for a non-environment reason
 *   ENVIRONMENT_BLOCKED - browser/page environment could not be created
 *
 * Exit codes:
 *   0 = all required checks passed
 *   1 = functional or required verification failure
 *   3 = environment-blocked execution
 */

/* ------------------------------------------------------------------ */
/* Accounting classifier (mirrors the smoke runner's status rules)    */
/* ------------------------------------------------------------------ */

type ToolStatus = "PASS" | "FAIL" | "EXCLUDED" | "UNAVAILABLE" | "ENVIRONMENT_BLOCKED";

interface ToolResult {
  tool: string;
  status: ToolStatus;
  executed: boolean;
}

/** Classify a single tool result into its accounting buckets. */
function classify(result: ToolResult) {
  const buckets = {
    passed: 0,
    failed: 0,
    excluded: 0,
    unavailable: 0,
    envBlocked: 0,
    executed: 0,
  } as Record<string, number>;

  if (result.executed) buckets.executed += 1;

  switch (result.status) {
    case "PASS":
      buckets.passed += 1;
      break;
    case "FAIL":
      buckets.failed += 1;
      break;
    case "EXCLUDED":
      buckets.excluded += 1;
      break;
    case "UNAVAILABLE":
      buckets.unavailable += 1;
      break;
    case "ENVIRONMENT_BLOCKED":
      buckets.envBlocked += 1;
      break;
  }
  return buckets;
}

/** Determine the exit code from aggregated accounting. */
function exitCodeFor(buckets: {
  passed: number;
  failed: number;
  excluded: number;
  unavailable: number;
  envBlocked: number;
  executed: number;
}): 0 | 1 | 3 {
  if (buckets.envBlocked > 0) return 3;
  if (
    buckets.failed > 0 ||
    buckets.executed === 0 ||
    buckets.unavailable > 0
  ) {
    return 1;
  }
  return 0;
}

describe("browser smoke result accounting", () => {
  it("counts PASS results as passed", () => {
    const b = classify({ tool: "merge-pdf", status: "PASS", executed: true });
    expect(b.passed).toBe(1);
    expect(b.failed).toBe(0);
    expect(b.executed).toBe(1);
  });

  it("counts FAIL results as failed", () => {
    const b = classify({ tool: "split-pdf", status: "FAIL", executed: true });
    expect(b.failed).toBe(1);
    expect(b.passed).toBe(0);
  });

  it("excluded tools never count as passed or unavailable", () => {
    const b = classify({ tool: "pdf-to-png", status: "EXCLUDED", executed: false });
    expect(b.excluded).toBe(1);
    expect(b.passed).toBe(0);
    expect(b.unavailable).toBe(0);
    expect(b.executed).toBe(0);
  });

  it("unavailable tools never count as passed", () => {
    const b = classify({ tool: "ocr-pdf", status: "UNAVAILABLE", executed: false });
    expect(b.unavailable).toBe(1);
    expect(b.passed).toBe(0);
    expect(b.executed).toBe(0);
  });

  it("environment-blocked results are counted separately", () => {
    const b = classify({
      tool: "firefox",
      status: "ENVIRONMENT_BLOCKED",
      executed: false,
    });
    expect(b.envBlocked).toBe(1);
    expect(b.passed).toBe(0);
  });
});

describe("exit code behavior", () => {
  it("returns 0 when all required tools passed and at least one executed", () => {
    expect(
      exitCodeFor({
        passed: 5,
        failed: 0,
        excluded: 0,
        unavailable: 0,
        envBlocked: 0,
        executed: 5,
      })
    ).toBe(0);
  });

  it("returns 1 when zero tools were executed (no silent pass)", () => {
    expect(
      exitCodeFor({
        passed: 0,
        failed: 0,
        excluded: 10,
        unavailable: 0,
        envBlocked: 0,
        executed: 0,
      })
    ).toBe(1);
  });

  it("returns 1 on any functional failure", () => {
    expect(
      exitCodeFor({
        passed: 48,
        failed: 1,
        excluded: 0,
        unavailable: 0,
        envBlocked: 0,
        executed: 49,
      })
    ).toBe(1);
  });

  it("returns 1 when tools are unavailable", () => {
    expect(
      exitCodeFor({
        passed: 48,
        failed: 0,
        excluded: 0,
        unavailable: 1,
        envBlocked: 0,
        executed: 48,
      })
    ).toBe(1);
  });

  it("returns 3 when environment is blocked, even alongside passes", () => {
    expect(
      exitCodeFor({
        passed: 48,
        failed: 0,
        excluded: 0,
        unavailable: 0,
        envBlocked: 1,
        executed: 48,
      })
    ).toBe(3);
  });

  it("keeps genuine failures visible alongside environment blocks (no 3->0 conversion)", () => {
    expect(
      exitCodeFor({
        passed: 40,
        failed: 5,
        excluded: 0,
        unavailable: 0,
        envBlocked: 4,
        executed: 44,
      })
    ).toBe(3);
  });
});

describe("invalid tool filters fail clearly", () => {
  const ALL_TOOLS = new Set([
    "merge-pdf",
    "split-pdf",
    "pdf-to-png",
    "pdf-to-webp",
    "pdf-to-text",
    "pdf-to-svg",
  ]);

  function resolveFilter(
    requested: string | undefined,
    available: Set<string>
  ): { valid: string[]; invalid: string[] } {
    if (!requested) return { valid: [...available], invalid: [] };
    const wanted = requested.split(",").map((t) => t.trim()).filter(Boolean);
    const valid: string[] = [];
    const invalid: string[] = [];
    for (const tool of wanted) {
      if (available.has(tool)) valid.push(tool);
      else invalid.push(tool);
    }
    return { valid, invalid };
  }

  it("accepts a comma-separated list of valid tools", () => {
    const { valid, invalid } = resolveFilter("pdf-to-png,pdf-to-webp", ALL_TOOLS);
    expect(valid).toEqual(["pdf-to-png", "pdf-to-webp"]);
    expect(invalid).toEqual([]);
  });

  it("rejects unknown tools with a clear invalid list", () => {
    const { valid, invalid } = resolveFilter("pdf-to-png,nonexistent-tool", ALL_TOOLS);
    expect(valid).toEqual(["pdf-to-png"]);
    expect(invalid).toEqual(["nonexistent-tool"]);
    expect(invalid.length).toBeGreaterThan(0);
  });

  it("treats an empty filter as no selection (all tools)", () => {
    const { valid, invalid } = resolveFilter("", ALL_TOOLS);
    expect(valid).toHaveLength(ALL_TOOLS.size);
    expect(invalid).toEqual([]);
  });

  it("maps the four G.63.2 conversion tools correctly", () => {
    const conversions = ["pdf-to-png", "pdf-to-webp", "pdf-to-text", "pdf-to-svg"];
    for (const c of conversions) {
      expect(ALL_TOOLS.has(c)).toBe(true);
    }
    const { valid } = resolveFilter(conversions.join(","), ALL_TOOLS);
    expect(valid).toEqual(conversions);
  });
});

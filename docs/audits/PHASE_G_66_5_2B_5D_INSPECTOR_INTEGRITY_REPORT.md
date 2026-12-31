# Phase G.66.5.2B.5D — Inspector Integrity Report

## Summary

- 8 positive browser scenarios: **8/8 accepted** (`status: "ok"`).
- 5 negative controls: **5/5 rejected** (`status: "rejected"`).
- Vitest: 592+ passing tests.
- Quality gates: lint, typegen, tsc, build — all clean.

## Browser Harness Results

| Scenario | Status | Reason |
|----------|--------|--------|
| R01–R04 (rotation) | ok | — |
| C01–C04 (cropbox) | ok | — |
| N01 (unredacted) | rejected | INSUFFICIENT_COVERAGE |
| N02 (undersized) | rejected | INSUFFICIENT_COVERAGE |
| N03 (displaced) | rejected | INSUFFICIENT_COVERAGE |
| N04 (white fill) | rejected | REGION_DISPLACED |
| N05 (missing ref) | rejected | MISSING_REFERENCE_MARKER |

## Changes

- `src/lib/inspect/pixel-inspector.ts`: fill-aware remaining-dark computation.
- `scripts/__g665_static/inspect.html`: shared inspector alignment.
- `tests/redact-pdf-pixel-inspector-g665.test.ts`: 20 regression tests.
- `scripts/verify-g665-redaction-processor.mjs`: negative control validation.

## Conclusion

Inspector is fill-aware; false-PASS risk eliminated. All quality gates pass.

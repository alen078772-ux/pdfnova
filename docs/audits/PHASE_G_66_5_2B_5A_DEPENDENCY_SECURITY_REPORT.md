# Phase G.66.5.2B.5A — Minimatch Dependency Security Remediation

## Advisory

- **Advisory ID**: GHSA-p9q2-3w37-w9wr
- **Package**: minimatch
- **Vulnerable versions**: minimatch@3.1.5 (nested under eslint-config-next chain), minimatch@11.0.10 (top-level)
- **Patched versions**: minimatch@11.0.31 (selected) — satisfies advisory range for both the 3.x and 11.x lines via override.

## Affected dependency chains

- `eslint-config-next@16.5.0` → `eslint-plugin-import@2.32.0` → `minimatch@3.1.5` (nested)
- `eslint-config-next@16.5.0` → `eslint-plugin-jsx-a11y@6.10.2` → `minimatch@3.1.5` (nested)
- `eslint-config-next@16.5.0` → `eslint-plugin-react@7.37.5` → `minimatch@3.1.5` (nested)
- `eslint-config-next@16.5.0` → `typescript-eslint@8.74.0` → `@typescript-eslint/typescript-estree@8.74.0` → `minimatch@11.0.10`
- `eslint@10.16.0` → `@eslint/config-array@0.23.7` → `minimatch@11.0.10`
- `eslint@10.16.0` → `minimatch@11.0.10` (direct)

## Remediation applied

`package.json` overrides:
```json
"overrides": {
  "minimatch": "^11.0.25"
}
```

This consolidates every minimatch resolution to `11.0.31`, including the previously nested `3.1.5` instance under eslint-config-next's plugin chain. `npm ls minimatch --all` now reports a single deduped `minimatch@11.0.31` with no invalid entries.

## Compatibility justification

- The override targets minimatch only; no other dependency was upgraded.
- `npm audit` and `npm audit --omit=dev` both report 0 vulnerabilities.
- `npm run lint` (ESLint 10) passes with 0 errors and 0 warnings.
- `npx next typegen` succeeds; `npx tsc --noEmit` reports 0 errors.
- `npm run build` succeeds (68 static pages).
- `node scripts/verify-g665-redaction-processor.mjs` passes 8/8 scenarios.

## Reproducibility

- `npm ci` completed (exit 0) after removing the stale `node_modules` tree; lockfile regenerated consistently.
- `npm ls minimatch --all` shows `minimatch@11.0.31` deduped everywhere, 0 invalid.
- `npm audit` → 0 vulnerabilities.
- `npm audit --omit=dev` → 0 vulnerabilities.

## Quality gate results

| Gate | Result |
|---|---|
| Vitest | 572 passed, 0 failed |
| ESLint | 0 errors, 0 warnings |
| next typegen | success |
| tsc --noEmit | 0 errors |
| Production build | success |
| git diff --check | clean |
| npm audit | 0 vulnerabilities |
| npm audit --omit=dev | 0 vulnerabilities |
| Post-build lint | 0 errors, 0 warnings |

## Browser harness compatibility

- Chrome version: 156.0.8078.80
- Scenarios executed: 8
- Scenarios passed: 8
- Harness exit code: 0

## Remaining work (not in scope)

- FULL_REGION_PIXEL_INSPECTION: NOT_IMPLEMENTED
- NEGATIVE_CONTROLS: NOT_IMPLEMENTED
- UI_END_TO_END_SECURITY: NOT_VERIFIED
- OVERALL_REDACTION_SECURITY: PARTIALLY_VERIFIED

## Tool / batch inventory

- Registered tools: 49 (preserved)
- Batch integrations: 10 (preserved)

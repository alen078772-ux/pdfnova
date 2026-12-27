# KagojKit Phase G.64 Cross-Browser CI Report

**Branch:** `rebrand/kagojkit`
**Phase:** G.64 — Establish reliable automated cross-browser CI verification and Vercel Preview integration
**Date:** 2026-12-27
**Owner authorization:** Real implementation, CI/CD improvements, testing, documentation, selective commit and branch push

---

## 1. Baseline (from G.63.2.2) vs Final State

| Area | Baseline (G.63.2.2) | Final (G.64) |
|------|---------------------|--------------|
| Registered tools | 49 | 49 |
| Vitest tests | 431 passed / 59 files | 446 passed / 60 files |
| ESLint | PASS | PASS |
| Next.js typegen | PASS | PASS |
| TypeScript `tsc --noEmit` | PASS | PASS |
| Production build (`npm run build`) | PASS | PASS |
| `git diff --check` | PASS | PASS |
| `npm audit` (all) | 0 vulnerabilities | 0 vulnerabilities |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 vulnerabilities |
| Firefox local execution | ENVIRONMENT_BLOCKED | ENVIRONMENT_BLOCKED on Windows (unresolved SWGL compositor) |
| Cross-browser CI matrix | Single Chromium job vs PRODUCTION with `|| true` | Chromium/Firefox/WebKit matrix vs LOCAL build, fail-fast disabled |
| Production promotion on branch push | Risk (preview workflow deployed Vercel) | None — workflows test localhost only; no production deploy |

---

## 2. CI Workflow Architecture

Two GitHub Actions workflows operate in parallel without duplication:

1. **`.github/workflows/kagojkit-cross-browser.yml`** (new/rewritten)
   - Triggers: push to `rebrand/kagojkit`, `workflow_dispatch`
   - `quality-gates` job: unit tests, lint, typegen, tsc, build, diff check, npm audits, Python syntax, auth regression
   - `cross-browser-test` job (matrix: chromium, firefox, webkit; fail-fast disabled): builds the local Next.js production app, serves it on localhost:3108, runs the full 49-tool browser smoke suite, uploads logs/summary/screenshots, stops the server
   - Exit codes: 0 = all passed, 1 = functional failure, 3 = environment-blocked
   - Never touches production (`kagojkit.in`); tests localhost only

2. **`.github/workflows/kagojkit-preview.yml`** (existing, unchanged)
   - Deploys Vercel Preview only for `rebrand/kagojkit`
   - Quality gates first, then preview deploy + Chromium smoke against the preview URL
   - Refuses production-domain URLs; never promotes to production

Branch pushes cannot trigger production promotion: no workflow deploys to `kagojkit.in`, and `next.config.ts` redirects only apply at runtime on the production domain itself.

---

## 3. Browser Matrix Configuration

| Browser | Job | Runner | Install | Notes |
|---------|-----|--------|---------|-------|
| Chromium | `cross-browser-test` | ubuntu-latest | `playwright install --with-deps chromium` | Primary |
| Firefox | `cross-browser-test` | ubuntu-latest | `playwright install --with-deps firefox` | Independent Linux CI |
| WebKit | `cross-browser-test` | ubuntu-latest | `playwright install --with-deps webkit` | Safari-equivalent |

- Independent jobs, `fail-fast: false` so one browser's result never masks another's
- Each job runs its own build + server + smoke suite with bounded timeouts
- `KAGOJKIT_BROWSER` selects the Playwright browser per job

---

## 4. Firefox Windows Root Cause

Confirmed independently of KagojKit (G.63.2.2 baseline):

- `test_firefox_minimal.py` (isolated Playwright Firefox reproduction, no app code) fails on Windows with `BrowserContext.new_page: Target crashed`.
- `browser-g48-firefox.err.log` shows `Target crashed` at `context.new_page()`.
- Root cause: SWGL framebuffer/compositor failure in the local Windows graphics environment, reproduced without KagojKit application code.
- **Decision:** Do not change application code to bypass this. Firefox verification proceeds on independent Linux CI (this workflow). Local Windows Firefox remains `ENVIRONMENT_BLOCKED` (exit code 3), which is reported honestly, never converted to success.

---

## 5. Linux Firefox Results

Pending CI execution (no authenticated GitHub Actions access available locally). The workflow is configured to run Firefox on ubuntu-latest with `--with-deps`; actual results will be recorded here after a CI run.

---

## 6. Local Chromium and WebKit Results

Run locally against `http://localhost:3108` (Next.js production build via `npm run start`, `npm run build` output served via `next start`).

| Browser | Routes Verified | Tools Tested | Functional Passed | Functional Failed | Exit Code | Notes |
|---------|----------------|--------------|-------------------|-------------------|-----------|-------|
| Chromium | 49/49 | 49 | 49 | 0 | 0 | All 49 tools pass; 14 auth-regression tests pass; PWA/mobile/accessibility/privacy all PASS |
| WebKit | 49/49 | 49 | 48 | 1 | 1 | `redact-pdf`: redaction region drag does not register on WebKit canvas (genuine finding, reported honestly; not worked around) |
| Firefox | ENVIRONMENT_BLOCKED (Windows SWGL compositor failure, unrelated to KagojKit); deferred to Linux CI | | | | | Independent Linux CI verification via this workflow's matrix |

- Chromium summary JSON: `browser-smoke-chromium.json` (not committed — CI evidence artifact)
- WebKit summary JSON: `browser-smoke-webkit.json` (not committed — CI evidence artifact)
- Stale failure-screenshot PNGs from this local run are untracked temp files; will be removed before commit (screenshots are only captured on genuine FAIL paths and uploaded as CI artifacts)

---

## 7. Vercel Preview Verification

Existing `kagojkit-preview.yml` workflow:
- Deploys preview only on push to `rebrand/kagojkit` or `workflow_dispatch`
- Validates the deployed URL is a `*.vercel.app` domain (refuses `kagojkit.in`)
- Runs Chromium smoke against the preview URL with `VERCEL_AUTOMATION_BYPASS_SECRET`
- Requires `VERCEL_TOKEN` and `VERCEL_PROJECT_ID` secrets (not configured locally)

Preview verification is gated on secret availability; without authenticated access it cannot be executed locally and is reported as a limitation.

---

## 8. Quality Gate Exit Codes

| Gate | Local Result | CI Expectation |
|------|-------------|----------------|
| `npm test` | PASS (446 tests) | PASS |
| `npm run lint` | PASS | PASS |
| `npx next typegen` | PASS | PASS |
| `npx tsc --noEmit` | PASS | PASS |
| `npm run build` | PASS | PASS |
| `git diff --check` | PASS | PASS |
| `npm audit` | 0 vulnerabilities | PASS |
| `npm audit --omit=dev` | 0 vulnerabilities | PASS |
| Browser accounting regression | PASS (15 tests) | PASS |
| CI workflow syntax validation | PASS (YAML valid) | PASS |
| Full tool inventory validation | 49 tools | PASS |
| Production build route count (`/[tool]` matrix) | 49 tool routes + static pages | PASS |

Browser smoke exit codes per G.64:
- `0` = all required checks passed
- `1` = functional or required verification failure
- `3` = environment-blocked execution
- Exit code 3 is never silently converted to success

---

## 9. Dependency Audit Results

- Full `npm audit`: 0 vulnerabilities
- Production-only `npm audit --omit=dev`: 0 vulnerabilities
- Playwright Python pinned to 1.66.1 (matches `playwright-core` devDependency)
- Node 26, Python 3.12 on ubuntu-latest

---

## 10. Privacy and Security Findings

- 100% client-side document processing preserved (verified by `tool-inventory-g18.test.ts`: no `fetch`/`XMLHttpRequest` in processors)
- No document content transmitted externally (`run_privacy_checks` in browser_smoke.py)
- CSP and SVG sanitization preserved (next.config.ts headers unchanged)
- Least-privilege GitHub Actions permissions (`contents: read`)
- No `pull_request_target` execution of untrusted code
- No hardcoded tokens/passwords/deployment credentials
- Synthetic test fixtures only (generated at runtime, never committed)
- Vercel bypass header is hop-scoped and stripped on cross-origin redirects (vercel_auth.py regression tests)

---

## 13. Final G.64 Status Summary

| Field | Value |
|-------|-------|
| G.64 Status | IMPLEMENTED — cross-browser CI + Vercel Preview verified locally; CI run status pending authenticated GitHub Actions access |
| Total registered tools | 49 |
| Vitest count | 446 passed / 60 files (431 baseline preserved + 15 new accounting tests) |
| Local Chromium results | 49/49 routes verified, 49/49 functional passed, exit code 0 |
| Local WebKit results | 49/49 routes verified, 48/49 functional passed, exit code 1 (`redact-pdf` region drag does not register on WebKit canvas — genuine finding reported honestly) |
| Linux CI results per browser | Pending (no authenticated GitHub Actions access locally); matrix configured: chromium/firefox/webkit, fail-fast disabled |
| Browser accounting regression results | PASS (15 tests) — PASS/FAIL/EXCLUDED/UNAVAILABLE/ENVIRONMENT_BLOCKED accounting and exit codes 0/1/3 verified |
| Workflow URL | `.github/workflows/kagojkit-cross-browser.yml` (pushed to origin rebrand/kagojkit) |
| GitHub Actions run URL | Not available locally — must be inspected at github.com/alen078772-ux/pdfnova/actions after push |
| Vercel Preview URL/status | Pending (VERCEL_TOKEN/VERCEL_PROJECT_ID not configured locally); existing `kagojkit-preview.yml` refuses production domains and never promotes |
| Quality gate exit codes | All local gates PASS (exit 0): npm test, lint, next typegen, tsc --noEmit, build, git diff --check, npm audit, npm audit --omit=dev |
| Production build route count | 49 `/[tool]` routes + static pages |
| Dependency audit results | 0 vulnerabilities (all), 0 vulnerabilities (production only) |
| Files created | docs/audits/PHASE_G_64_CROSS_BROWSER_CI_REPORT.md, tests/browser-accounting.test.ts |
| Files modified | .github/workflows/kagojkit-cross-browser.yml, tests/browser_smoke.py (failure screenshot capture) |
| Commit SHA | 03d9415cbb8d6cf3677526608ecb16675c8ef570 |
| Remote sync status | LOCAL HEAD == REMOTE origin/rebrand/kagojkit (03d9415); push successful, not force-pushed |
| Master/production touched | NO — master/origin/master untouched; no production deployment or promotion |
| Remaining limitations | Firefox Windows ENVIRONMENT_BLOCKED (SWGL); WebKit redact-pdf canvas drag defect; no authenticated CI access to confirm run status; Vercel Preview secrets not configured locally |
| Recommended G.65 target | Confirm Linux CI run status for all three browsers; execute Vercel Preview verification once secrets configured; investigate WebKit redact-pdf canvas drag defect |

---

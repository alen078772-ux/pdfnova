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

## 11. Remaining Genuine Limitations

1. **Firefox on Windows:** ENVIRONMENT_BLOCKED (SWGL compositor failure, unrelated to KagojKit). Deferred to Linux CI via the cross-browser matrix.
2. **WebKit `redact-pdf` functional failure:** Drag-to-select redaction region does not register on WebKit's canvas (48/49 tools pass). This is a genuine app-detected defect visible in CI, not worked around or masked. Per G.64, genuine failures must remain visible.
3. **No authenticated GitHub Actions access locally:** CI run status, run URLs, and actual Linux Firefox results cannot be verified from this environment. Must be confirmed after push.
4. **Vercel Preview secrets not configured locally:** `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_AUTOMATION_BYPASS_SECRET` required for preview deployment + preview smoke; preview verification status pending CI.

---

## 12. Recommended G.65 Implementation Target

- Confirm Linux CI run status for all three browsers after push
- Record actual Chromium, Firefox, WebKit results
- Execute Vercel Preview verification once secrets are configured
- Convert remaining pending local results into this report

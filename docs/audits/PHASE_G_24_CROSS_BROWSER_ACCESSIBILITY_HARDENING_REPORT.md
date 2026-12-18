# Phase G.24 — Cross-Browser, Accessibility & Production Hardening Report

**Project:** KagojKit (`kagojkit`)  
**Branch:** `rebrand/kagojkit`  
**Baseline Commit:** `c7c3985e84ca457dcaeefb9e2511a699d94f090f`  
**Date:** 2026-12-18  

---

## 1. Browser Availability & Cross-Browser Testing

| Browser | Status | Executable Path | Exact Version |
| :--- | :--- | :--- | :--- |
| **Google Chrome** | **Available (Tested)** | `C:/Program Files/Google/Chrome/Application/chrome.exe` | `156.0.8078.80` |
| **Microsoft Edge** | **Unavailable** | Not installed on host | N/A |
| **Mozilla Firefox** | **Unavailable** | Not installed on host | N/A |

- **Tooling Decision:** Playwright was **not** added because real Chrome (`156.0.8078.80`) is driven directly via Chrome DevTools Protocol (CDP) in `scripts/verify-g23-browser-e2e.mjs` and `scripts/verify-g24-hardening.mjs`, and Edge/Firefox are not installed on the host.
- **Real Chrome E2E Results (`node scripts/verify-g23-browser-e2e.mjs`):**
  - **22/22 workflows passed:** `merge-pdf`, `split-pdf`, `rotate-pdf`, `organize-pdf`, `pdf-to-jpg`, `jpg-to-pdf`, `compress-pdf` (`/compress-pdf-kb`), `flatten-pdf`, `pdf-to-word`, `pdf-to-excel`, `pdf-to-powerpoint`, `word-to-pdf`, `excel-to-pdf`, `powerpoint-to-pdf`, `pdf-to-pdfa`, `edit-pdf-workspace`, `sign-pdf-workspace`, `redact-pdf-workspace`, `ocr-pdf-workspace`, `unicode-filename`, `corrupt-pdf-error`, `empty-pdf-error`.
  - **15/15 responsive viewport checks passed:** `320x568`, `375x812`, `430x932`, `768x1024`, `1365x768` across `/`, `/merge-pdf`, and `/redact-pdf` (zero horizontal overflow).

---

## 2. Accessibility Audit (WCAG 2.2 AA)

Executed via `axe-core` injected into real headless Chrome (`scripts/verify-g24-hardening.mjs`) against WCAG 2.0/2.1/2.2 Level A & AA tags (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`):

- **Defect Found & Fixed:**
  - Initial scan flagged **1 serious `color-contrast` violation** across 10 light-mode routes (`/`, `/merge-pdf`, `/compress-pdf-kb`, `/jpg-to-pdf`, `/edit-pdf`, `/redact-pdf`, `/sign-pdf`, `/ocr-pdf`, `/privacy`, `/about`): `--accent-privacy` (`#16a34a`) on `#e1f1ea` yielded a `2.82:1` contrast ratio (below the `4.5:1` WCAG AA minimum).
  - **Fix:** Darkened `--accent-privacy` in `:root` (`src/app/globals.css`) from `#16a34a` to `#166534`.
- **Post-Fix `axe-core` Results:** **0 violations** across all 14 scans:
  - `/` (light & dark), `/merge-pdf` (light & dark), `/compress-pdf-kb`, `/jpg-to-pdf`, `/edit-pdf`, `/redact-pdf`, `/sign-pdf`, `/ocr-pdf`, `/offline`, `/privacy`, `/about`, `/contact`.
- **Keyboard-Only Navigation:** 6 consecutive `Tab` presses from `/` moved focus cleanly across 6 distinct visible interactive elements (`Skip to main content`, `KagojKit`, `All Tools`, `Document Studio`, `PDF Tools`, `Image Tools`).
- **Reduced Motion:** Under emulated `prefers-reduced-motion: reduce`, `matchMedia('(prefers-reduced-motion: reduce)').matches === true`, `scrollBehavior === "auto"`, `transitionDuration === "1e-05s"`, and `animationDuration === "1e-05s"`.
- **Form Validation Announcements:** Uploading an empty PDF on `/merge-pdf` rendered an accessible `role="alert"` (implicit `aria-live="assertive"`) announcement: `"\"empty.pdf\" is empty (0 bytes) and cannot be processed."`

---

## 3. PWA Lifecycle Verification

Verified in real Chrome against `next start` + local update proxy (`scripts/verify-g24-hardening.mjs`) and `scripts/verify-g23-browser-e2e.mjs`:

- **First Installation:** `/sw.js` registered at scope `/`, `activeState: "activated"`, `kagojkit-shell-v2` cache populated with `/`, `/offline`, `/manifest.webmanifest`, `/pdf.worker.min.mjs`, icons, fonts, and static chunks.
- **Multi-Tab Update, Old Cache Cleanup & New Shell Activation (`v2` → `v3`):**
  - Opened Tab 1 (`/`) and Tab 2 (`/merge-pdf`).
  - Served updated `sw.js` (`kagojkit-shell-v3`) and triggered `registration.update()`.
  - Tab 1 detected `reg.waiting` and displayed `"A new version of KagojKit is available."` with the `Update` button.
  - Clicking `Update` posted `SKIP_WAITING`, activated `v3`, deleted `kagojkit-shell-v2` (leaving only `kagojkit-shell-v3`), and `controllerchange` reloaded both Tab 1 and Tab 2 cleanly.
- **Offline-to-Online & Failed Asset Recovery:**
  - `verify-g23-browser-e2e.mjs` verified cached home (`/`) offline, `/offline` fallback page offline, and online recovery.
  - `verify-g24-hardening.mjs` verified cached `/redact-pdf` offline and online recovery on `/protect-pdf`.
  - **Hardening Fix (`public/sw.js`):** Replaced `cache.addAll(SHELL_ASSETS)` in `install` with `Promise.allSettled(SHELL_ASSETS.map(...))` so a single transient asset failure does not abort caching the remaining app shell, and added `.catch(() => Response.error())` to static asset `fetch` handling.

---

## 4. Security Headers & Dependency Hardening

Observed HTTP response headers from `next start` on `/`, `/merge-pdf`, `/sw.js`, `/pdf.worker.min.mjs`, and `/manifest.webmanifest`:

- `Strict-Transport-Security`: `max-age=31536000; includeSubDomains`
- `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://pagead2.googlesyndication.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://pagead2.googlesyndication.com; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' blob: data: https://pagead2.googlesyndication.com; frame-src 'self' blob: https://googleads.g.doubleclick.net https://tpc.googlesyndication.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
- `X-Content-Type-Options`: `nosniff`
- `X-Frame-Options`: `DENY`
- `Referrer-Policy`: `strict-origin-when-cross-origin`
- `Permissions-Policy`: `camera=(), microphone=(), geolocation=()`
- `/sw.js` `Cache-Control`: `no-cache, no-store, must-revalidate` (prevents stale service worker caching)
- **HTTPS Redirects:** `next.config.ts` enforces permanent HTTP→HTTPS and `www.`→apex redirects for `kagojkit.in`.
- **Dependency Cleanup:** Removed unused runtime dependencies `sonner` and `class-variance-authority` from `package.json`.
- **Dependency Audits:** `npm audit` and `npm audit --omit=dev` both reported `found 0 vulnerabilities`.

---

## 5. Performance Measurements

Measured in real Chrome (`1365x900`) against production `next start`:

| Route | TTFB (ms) | FCP (ms) | LCP (ms) | CLS | INP | JS Requests | Decoded JS (KB) |
| :--- | ---: | ---: | ---: | ---: | :--- | ---: | ---: |
| `/` | 15 | 108 | 108 | 0 | `< 16 ms` (not emitted) | 19 | 1757.3 |
| `/merge-pdf` | 10 | 92 | 92 | 0 | `< 16 ms` (not emitted) | 22 | 1820.5 |
| `/compress-pdf-kb` | 10 | 100 | 100 | 0 | `< 16 ms` (not emitted) | 22 | 1854.3 |
| `/jpg-to-pdf` | 11 | 88 | 88 | 0 | `< 16 ms` (not emitted) | 22 | 1820.5 |
| `/ocr-pdf` | 10 | 92 | 92 | 0 | `< 16 ms` (not emitted) | 21 | 1784.7 |

- **Bundle Analysis (`.next/static/chunks/`):** Largest production JS chunks are `2-1o3b-ra1ogn.js` (`1320.04 KB`), `15tt7c4qhwyp7.js` (`436.72 KB`), and `1y-lblk-wh0ww.js` (`411.91 KB`).
- **Memory & Blob Cleanup:** All `URL.createObjectURL` call sites in `src/` have paired `URL.revokeObjectURL` cleanup.

---

## 6. Privacy Evidence

Monitored during a real `/merge-pdf` upload → merge → download workflow in Chrome:

- **Network Requests:** `41` local origin requests; `externalRequests: []` (0 external requests).
- **Console Errors:** `consoleErrors: []` (0 errors).
- **Persistent Storage:** `localStorageKeys: []`, `sessionStorageKeys: []`, `indexedDbCount: 0`, `cacheNames: ["kagojkit-shell-v2"]` (app shell assets only; zero document contents stored).
- **Blob URL Lifecycle:** `blobLog: { created: 1, revoked: 1 }` (verified `DownloadButton` revokes generated Blob URLs).

---

## 7. Remaining Limitations

- **Microsoft Edge & Mozilla Firefox:** Not installed on this Windows host, so cross-browser execution could only be performed on Google Chrome `156.0.8078.80`.
- **INP Threshold:** Neutral click interactions completed faster than Chrome's `16 ms` `PerformanceObserver` event-timing threshold, so no `event` entry was emitted (`inpMs: null`).

---

## 8. Mandatory Quality Gates

| Gate | Result | Notes |
| :--- | :--- | :--- |
| `npm test` | **PASS** | 45 test files, 287 tests passed |
| `npm run lint` | **PASS** | 0 errors |
| `npx next typegen` | **PASS** | Types generated successfully |
| `npx tsc --noEmit` | **PASS** | 0 type errors |
| `npm run build` | **PASS** | 58/58 static/SSG routes built |
| `git diff --check` | **PASS** | Clean |
| `npm audit` | **PASS** | `found 0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `found 0 vulnerabilities` |
| `node scripts/verify-g23-browser-e2e.mjs` | **PASS** | 22/22 workflows, 15/15 viewports, PWA offline/online |
| `node scripts/verify-g24-hardening.mjs` | **PASS** | 14/14 `axe-core` scans (0 violations), multi-tab PWA, headers, perf, privacy |


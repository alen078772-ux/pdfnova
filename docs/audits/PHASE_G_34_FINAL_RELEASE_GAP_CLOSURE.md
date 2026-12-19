# KagojKit — Phase G.34: Final Release Gap Closure

**Date:** 2026-12-19  
**Repository:** `C:\pdfnova`  
**Branch:** `rebrand/kagojkit`  
**Verified Baseline Commit:** `8451cb65816138e7798e5ec1288e9ad65854221a` (Phase G.33)  
**Scope:** Close all remaining G.33 release-readiness gaps (Firefox strict-CSP `eval` notices, live offline disconnect verification, object URL lifecycle & unmount cleanup, all 39 tool routes + `/document-studio` live browser sweep, Safari compatibility audit, and full quality gates). No production deployment performed; `master` and `origin/master` untouched.

---

## 1. Executive Summary

Phase G.34 investigated and closed every actionable release gap identified in Phase G.33 without relaxing CSP or introducing external dependencies:

1. **Firefox Strict-CSP `eval` Notices — RESOLVED (Root Cause Fixed):**
   - Previous audits attributed the Firefox CSP blocked-`eval` notices to JSZip's `Function("return this")()` probe. Live Firefox `162.0.1` WebDriver BiDi probing with `securitypolicyviolation` listeners identified the **exact** source: chunk `1rkx2774gqsin.js:1:156223`, executing `Function("return function*() {}")()` from `node_modules/next/dist/compiled/util/util.js` (bundled `is-generator-function`), pulled in because Turbopack resolved `jszip` to its Node entry (`jszip/lib/index` → `readable-stream` → `util`) instead of its browser distribution.
   - **Fix:** Added conditional `turbopack.resolveAlias.jszip.browser = "jszip/dist/jszip.min.js"` in `next.config.ts`.
   - **Verification:** Rebuilt `.next/static/chunks/*.js` contains **0** occurrences of `return function*()`. Live Firefox Stable `162.0.1` BiDi re-run across `/`, `/merge-pdf`, `/pdf-to-jpg`, `/image-converter`, `/resize-image-kb`, `/rotate-pdf`, `/ocr-pdf`, and `/document-studio` recorded **0** `securitypolicyviolation` events and **0** `log.entryAdded` errors/CSP notices. Strict CSP remains intact (NO `'unsafe-eval'`).
2. **Offline Verification (Real Network Disconnection) — PASS:**
   - Using `scripts/verify-g34-gaps.mjs` against production `next start`, the Service Worker installed, controlled the page, and served `/` and all 4 locally bundled Tesseract OCR assets with HTTP `200` while offline (`context.setOffline(true)`). Uncached navigation (`/terms`) gracefully rendered the `/offline` fallback shell (`"You are currently offline"`). Network was restored (`context.setOffline(false)`) and verified online.
3. **Object URL Lifecycle & Unmount Cleanup — PASS:**
   - Static audit confirmed every file in `src/` calling `URL.createObjectURL` also calls `URL.revokeObjectURL`.
   - Hardened `src/components/tools/BatchQueueWorkspace.tsx` to track pending download URLs in `pendingDownloadsRef`, extend revocation timeout from `1000`/`1500 ms` to `10_000 ms` (matching `DownloadButton.tsx` to avoid premature revocation on slower devices/Safari), and clear/revoke all pending URLs on unmount.
   - Live instrumentation verified: Clear resets active URLs to `0` (`3 created / 3 revoked / 0 active`), repeated processing creates valid outputs with zero runaway leaks, and SPA client-side unmount revokes **100%** of tracked URLs (`beforeUnmount: 3 active` → `afterSpaUnmount: 0 active`).
4. **Tool Route & Document Studio Live Regression Sweep — PASS (`40/40`):**
   - All 39 `/[tool]` routes plus `/document-studio` passed live Chrome `156.0.8078.80` verification (HTTP `200`, non-empty `<h1>`, zero horizontal overflow, zero console errors, zero page errors, `0` external requests, `0` non-GET requests).
   - Validated real binary outputs for `/merge-pdf` (valid `%PDF-`, 2 pages), `/rotate-pdf` (valid `%PDF-`, 1 page), `/image-converter` multi-file Unicode ZIP (`ছবি-এক.png` + `photo-two.png` → valid ZIP with 2 WebP entries), and `/document-studio` load.
5. **Safari Readiness Audit — DOCUMENTED (Physical macOS/iOS Testing Still Required):**
   - Audited Safari-specific APIs across `src/`. No File System Access API dependency; `createImageBitmap` has safe fallback. Documented exact manual verification checklist required on physical macOS/iOS Safari. Windows Playwright WebKit is explicitly **not** represented as Safari.

---

## 2. Firefox CSP Investigation & Fix

### Exact Root Cause
- **Probe script:** Firefox Stable `162.0.1` via WebDriver BiDi listening to `document.addEventListener("securitypolicyviolation", ...)` and `log.entryAdded`.
- **Before fix (`baseline 8451cb6`):**
  - 6 of 8 probed routes (`/merge-pdf`, `/pdf-to-jpg`, `/image-converter`, `/resize-image-kb`, `/rotate-pdf`, `/document-studio`) fired `blockedURI: "eval"`, `violatedDirective: "script-src"`, `sourceFile: .../_next/static/chunks/1rkx2774gqsin.js`, `lineNumber: 1`, `columnNumber: 156223`.
  - Code at that offset: `Function("return function*() {}")()` inside `is-generator-function` bundled by `node_modules/next/dist/compiled/util/util.js` (pulled in via `jszip/lib/index` → `readable-stream` → `util`).
- **Fix applied (`next.config.ts`):**
  ```ts
  turbopack: {
    resolveAlias: {
      jszip: {
        browser: "jszip/dist/jszip.min.js",
      },
    },
    ...
  }
  ```
- **Why safe & supported:**
  - Uses Next.js 16 Turbopack's documented conditional `resolveAlias` (`browser` target only; Node/Vitest server resolution unchanged).
  - Preserves strict CSP: `default-src 'self'`; `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://pagead2.googlesyndication.com`; `object-src 'none'`; `frame-ancestors 'none'` — **zero `'unsafe-eval'`**.
  - Note: `jszip/dist/jszip.min.js` retains `setimmediate`'s unreachable `if (typeof callback !== "function") new Function(...)` branch; it is never executed because JSZip passes function callbacks only.
- **After fix (Live Firefox `162.0.1` BiDi):**
  - `.next/static/chunks/*.js` search for `return function*()`: **0 matches**.
  - `SECURITYPOLICYVIOLATION` events across all 8 routes: **0** (`/` `[]`, `/merge-pdf` `[]`, `/pdf-to-jpg` `[]`, `/image-converter` `[]`, `/resize-image-kb` `[]`, `/rotate-pdf` `[]`, `/ocr-pdf` `[]`, `/document-studio` `[]`).
  - `log.entryAdded` error/CSP entries: **0** (`[]`).
- **Regression coverage:** Added `tests/release-gap-closure-g34.test.ts` asserting strict CSP (no `'unsafe-eval'`), `turbopack.resolveAlias.jszip.browser`, absence of `is-generator-function` probe in `jszip/dist/jszip.min.js`, and zero `eval(` / `new Function(` / raw DOM write sinks in `src/`.

---

## 3. Offline Verification Evidence (Actual Network Disconnection)

Executed via `scripts/verify-g34-gaps.mjs` in Chrome `156.0.8078.80` against production `next start`:

| Check | Status | Evidence |
| --- | --- | --- |
| Service Worker installed & controlling | **PASS** | `swControlled: true` after initial online load + reload |
| App shell (`/`) while offline | **PASS** | `offlineHomeOk: true`, `<h1>`: `"Fast, Private PDF & Image Tools in Your Browser"` |
| `/tesseract/worker.min.js` offline | **PASS** | HTTP `200`, `111,307 B` served from SW cache |
| `/tesseract/lang-data/eng.traineddata.gz` offline | **PASS** | HTTP `200`, `2,952,873 B` served from SW cache |
| `/tesseract/lang-data/ben.traineddata.gz` offline | **PASS** | HTTP `200`, `1,373,429 B` served from SW cache |
| `/tesseract/lang-data/hin.traineddata.gz` offline | **PASS** | HTTP `200`, `1,389,692 B` served from SW cache |
| Offline fallback on uncached route (`/terms`) | **PASS** | `offlineFallbackOk: true`, `<h1>`: `"You are currently offline"` |
| Network restored (`setOffline(false)`) | **PASS** | `networkRestoredOk: true` |
| Unintended external processing requests | **PASS** | `0` |
| Unintended non-GET requests | **PASS** | `0` |

---

## 4. Object URL Lifecycle Evidence

### Code Fix
- `src/components/tools/BatchQueueWorkspace.tsx`: tracked active download URLs/timers in `pendingDownloadsRef`, raised revocation delay from `1000`/`1500 ms` to `10_000 ms` (matching `DownloadButton.tsx`), and revoked all pending URLs with `clearTimeout` on unmount.

### Live Browser Instrumentation (`scripts/verify-g34-gaps.mjs`)

| Lifecycle Stage | Created | Revoked | Active | Notes |
| --- | ---: | ---: | ---: | --- |
| After processing (`/resize-image-kb`) | 2 | 0 | 2 | Active preview/output URLs |
| After Download click | 3 | 0 | 3 | Valid download blob (`1,545 B`) |
| After clicking Clear/Reset | 3 | 3 | **0** | All preview/output URLs revoked |
| After repeated upload + process + download | 6 | 3 | 3 | Valid second download blob (`1,801 B`) |
| Before SPA unmount (separate context) | 3 | 0 | 3 | Download completed before navigation |
| After SPA unmount (`<a href="/">` click) | 3 | 3 | **0** | `allRevokedOnUnmount: true` |

Static invariant enforced in `tests/release-gap-closure-g34.test.ts`: every non-test file in `src/` calling `URL.createObjectURL(` also calls `URL.revokeObjectURL(`.

---

## 5. Tool Route & Document Studio Regression Coverage

- **Total routes discovered & verified live:** **40/40 PASS** (`39` `/[tool]` routes + `/document-studio`) in Chrome `156.0.8078.80`.
- Every route verified: HTTP `200`, non-empty `<h1>`, zero horizontal overflow at `1440px`, zero console errors, zero page errors.
- **Live output-validity workflows:**
  - `/merge-pdf`: **PASS** (`1,223 B`, valid `%PDF-` header, `2` pages via `pdf-lib`)
  - `/rotate-pdf`: **PASS** (`948 B`, valid `%PDF-` header, `1` page via `pdf-lib`)
  - `/image-converter` multi-file ZIP (`ছবি-এক.png` + `photo-two.png`): **PASS** (`2,020 B`, valid ZIP via `JSZip.loadAsync`, entries `["image-1-1.webp", "photo-two-2.webp"]`)
  - `/document-studio`: **PASS** (`ok: true`, heading visible, zero console/page errors)
- **Additional Vitest coverage:** All tool processors (PDF, Office OOXML, OCR, signing, redaction, PDF/A, image conversion, studio) covered by `51/51` test files (`318/318` tests).

---

## 6. Safari Readiness & Platform Limitations

> **Explicit disclaimer:** Windows Playwright WebKit `27.2` (tested in G.33) validates the shared WebKit layout/JS/Canvas engine only. It is **NOT** macOS or iOS Safari and must not be represented as Safari certification.

### Source-Level Safari Risk Audit (`src/`)
- **File System Access API (`showSaveFilePicker` / `showOpenFilePicker` / `ClipboardItem` / `OffscreenCanvas` / `CompressionStream`):** Not used anywhere in `src/`. Safe.
- **`createImageBitmap`:** Properly feature-detected in `src/lib/processors/shared/canvas.ts:21` with `HTMLImageElement` + `URL.createObjectURL` fallback and `try/finally` revocation.
- **Object URL download revocation:** Standardized at `10_000 ms` across `DownloadButton.tsx` and `BatchQueueWorkspace.tsx` to avoid premature revocation on Safari.
- **Manual tests that still require physical macOS/iOS Safari:**
  1. **`blob:` PDF `<iframe>` preview:** `src/components/studio/ExportPrintPanels.tsx:256` renders a `blob:` PDF inside `<iframe>`. Verify multi-page preview/scroll behavior on iOS Safari.
  2. **`canvas.toBlob("image/webp")` encoding:** Verify WebP output format on target Safari versions (older Safari falls back to PNG).
  3. **HEIC decoding (`heic2any`):** Verify large HEIC decoding memory stability and `<input type="file">` picker behavior on physical iOS Safari.
  4. **PWA install & Service Worker lifecycle:** Verify Add to Home Screen (`apple-touch-icon.png`), offline caching under iOS Safari storage eviction, and Share Sheet download saving.

---

## 7. Security Findings

| Check | Status | Evidence |
| --- | --- | --- |
| Strict CSP intact (NO `'unsafe-eval'`) | **PASS** | Verified in `next.config.ts` and `tests/release-gap-closure-g34.test.ts` |
| Firefox CSP `eval` violations | **PASS** | `0` violations across all 8 probed routes |
| Zero `eval(` / `new Function(` / raw DOM write sinks in `src/` | **PASS** | Automated regression test in `tests/release-gap-closure-g34.test.ts` |
| External document-processing requests | **PASS** | `0` across all 40 routes and workflows |
| Non-GET requests | **PASS** | `0` across all 40 routes and workflows |
| `npm audit` | **PASS** | `0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `0 vulnerabilities` |

---

## 8. Quality Gate Results

| Gate | Status | Result |
| --- | --- | --- |
| `npm test` | **PASS** | `51/51` test files, `318/318` tests passed (`30.78 s`) |
| `npm run lint` | **PASS** | `0` errors, `0` warnings |
| `npx next typegen` | **PASS** | Types generated successfully |
| `npx tsc --noEmit` | **PASS** | `0` errors |
| `npm run build` | **PASS** | `58/58` static pages + `/ads.txt` dynamic route |
| `git diff --check` | **PASS** | Clean |
| `npm audit` | **PASS** | `0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `0 vulnerabilities` |

---

## 9. Remaining Blockers & Outstanding Requirements

- **Code / security / quality-gate blockers:** **None.**
- **Outstanding external (non-Windows) release requirements:**
  1. Physical **macOS Safari** and **iOS Safari** manual verification checklist (§6).
  2. Production deployment (explicitly **not performed** in Phase G.34 per owner instruction).
  3. Merging `rebrand/kagojkit` into production branch requires separate owner approval (`master` / `origin/master` remain untouched).

---

## 10. Release Recommendation

**Status: READY FOR OWNER-APPROVED STAGING / MACOS+IOS SAFARI SMOKE CHECK (NO CODE BLOCKERS)**

All G.33 gaps reproducible on this Windows host are now closed and backed by automated regression tests and live browser evidence: Firefox strict-CSP `eval` notices eliminated (`0` violations with strict CSP intact), offline PWA shell + all 4 Tesseract OCR assets + `/offline` fallback verified during real network disconnection, object URL lifecycle verified leak-free across clear/repeat/SPA unmount, all `40/40` tool and studio routes verified live with valid binary outputs on representative workflows, and `100%` of quality gates and dependency audits passing with zero vulnerabilities.

# KagojKit — Phase G.31: Cross-Browser Release Sign-Off

**Date:** 2026-12-19  
**Repository:** `C:\pdfnova`  
**Branch:** `rebrand/kagojkit`  
**Starting Commit:** `ceab8243624db03c25b73c9a20fc5ab2bcfa978a`  
**Scope:** Cross-browser validation for KagojKit's 39 tools, G.30 OCR error-message remediation, performance & privacy re-verification, and release readiness assessment. No production deployment performed; `master` and `origin/master` untouched.

---

## 1. Executive Summary

Phase G.31 introduced a minimal, pinned cross-browser harness (`playwright-core@1.66.1` in `devDependencies`, zero production dependency changes), resolved the misleading G.30 OCR network/language-cache error message in `src/lib/processors/pdf/ocr-pdf.ts`, and executed real automated browser validation against a production `next start` build (`http://127.0.0.1:3118`).

- **Fully Tested & Passing Browsers (2/4):**
  - **Google Chrome `156.0.8078.80`** — **PASS** (12/12 checks, 0 external requests, 0 non-GET requests, 0 page/console errors)
  - **WebKit `27.2`** (Safari-compatible engine via Playwright v2413) — **PASS** (12/12 checks, 0 external requests, 0 non-GET requests, 0 page/console errors)
- **Unavailable / Not Testable in This Environment (2/4):**
  - **Microsoft Edge** — **UNAVAILABLE** (no `msedge.exe` binary installed on host)
  - **Mozilla Firefox `162.0.1`** (Playwright v1589) — **UNAVAILABLE** (`browserContext.newPage: Target crashed` on Windows headless launch; cached `firefox-1538` Nightly `153.0` also hung on `newPage()`)

---

## 2. Browser Test Infrastructure

| Item | Detail |
| --- | --- |
| Harness script | `scripts/verify-g31-cross-browser.mjs` |
| Added dependency | `playwright-core@1.66.1` (`devDependencies`, exact pin, 0 vulnerabilities) |
| Production dependency changes | None |
| Existing Chrome CDP scripts | Preserved (`scripts/verify-g23-browser-e2e.mjs` – `scripts/verify-g26-full-acceptance.mjs`) |
| Target server | Local production build (`next start -H 127.0.0.1 -p 3118`) |
| Test fixtures | Generated dynamically in `%TEMP%\kagojkit-g31-cross-browser\fixtures` |

---

## 3. Cross-Browser Matrix Results

| Browser | Exact Version | Status | Startup & Nav | Responsive (390 / 768 / 1440) | Offline OCR Assets | PWA Assets & SW API | PDF Render & Lazy Worker | Merge PDF & DnD | Image Processing & Blob | Batch ZIP & Unicode | Cancel / Recovery | 1 MB / 10 MB / 50 MB | Privacy (External / Non-GET) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Google Chrome | `156.0.8078.80` | **PASS** | PASS (1272 ms) | PASS (600 ms) | PASS (871 ms) | PASS (10 ms) | PASS (2137 ms) | PASS (1255 ms) | PASS (1312 ms) | PASS (1576 ms) | PASS (1530 ms) | PASS / PASS / PASS | `0 / 0` |
| WebKit (Safari-compatible) | `27.2` | **PASS** | PASS (649 ms) | PASS (640 ms) | PASS (1149 ms) | PASS (17 ms) | PASS (2336 ms) | PASS (1509 ms) | PASS (1697 ms) | PASS (1783 ms) | PASS (1534 ms) | PASS / PASS / PASS | `0 / 0` |
| Microsoft Edge | N/A | **UNAVAILABLE** | — | — | — | — | — | — | — | — | — | — | — |
| Mozilla Firefox | `162.0.1` | **UNAVAILABLE** | — | — | — | — | — | — | — | — | — | — | — |

### Notable Runtime Artifacts Verified on Both Passing Browsers

- **Lazy PDF.js worker loading:** `pdf.worker.min.mjs` was **not** requested on `/` and **was** requested on `/pdf-to-jpg` during rendering.
- **PDF rendering output:** `sample-a-page-1.jpg` (`17,527 B` on Chrome, `16,905 B` on WebKit).
- **Merge PDF output:** `sample-a-merged.pdf` (2 valid pages, `1,232 B` on both Chrome and WebKit).
- **Image resize output:** `photo-two-50kb.jpg` (`1,533 B` on both Chrome and WebKit).
- **Batch ZIP & Unicode input handling:** Input files `ছবি-এক.png` and `photo-two.png` produced `kagojkit-converted-images-webp.zip` (`1,906 B`) containing sanitized cross-platform entries `["image-1-1.webp", "photo-two-2.webp"]`.
- **Object URL lifecycle note:** On `/resize-image-kb` immediately after clicking Download (prior to page unmount or clear), `created: 3, revoked: 0` was observed on both Chrome and WebKit because preview/download URLs remain active while mounted.
- **PWA checks:** Both Chrome and WebKit reported `"serviceWorker" in navigator === true`, `/manifest.webmanifest` HTTP `200`, and `/sw.js` HTTP `200`.

### Unavailable Browser Diagnostics

- **Microsoft Edge:** Neither `C:\Program Files\Microsoft\Edge\Application\msedge.exe` nor `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` is installed on this host. Because Edge shares the Chromium engine with Chrome, its code path is closely aligned, but **Edge itself was NOT tested**.
- **Mozilla Firefox:** Playwright downloaded Firefox `162.0.1` (`firefox-1589`), which launched (`browser.version()` returned `162.0.1`) but crashed when opening a page (`browserContext.newPage: Target crashed`). The pre-existing cached Nightly `153.0` (`firefox-1538`) also hung during `newPage()`. **Firefox was NOT tested** end-to-end.

---

## 4. G.30 OCR Error-Message Remediation

### Finding
In `src/lib/processors/pdf/ocr-pdf.ts` (line 389), `createBrowserOcrBackend()` previously threw:

> `Failed to initialize OCR language "${language}". Ensure network access is available on first load to cache language data (${message}).`

This wording was misleading because KagojKit bundles all Tesseract worker, WASM core, and traineddata assets locally under `public/tesseract/`:
- `/tesseract/worker.min.js` (111,307 B)
- `/tesseract/lang-data/eng.traineddata.gz` (2,952,873 B)
- `/tesseract/lang-data/ben.traineddata.gz` (1,373,429 B)
- `/tesseract/lang-data/hin.traineddata.gz` (1,389,692 B)

### Fix Applied
Updated `src/lib/processors/pdf/ocr-pdf.ts` line 389 to report:

> `Failed to initialize bundled local OCR assets for language "${language}" from ${OCR_LOCAL_LANG_PATH}. Reload the page or verify that the local Tesseract assets are accessible (${message}).`

All offline-first options (`workerPath`, `corePath`, `langPath`, `workerBlobURL: false`) are preserved.

### Regression Test
Added a test in `tests/ocr-pdf.test.ts` verifying:
1. All bundled local OCR files (`worker.min.js`, core directory, `eng/ben/hin.traineddata.gz`) exist in `public/`.
2. `createBrowserOcrBackend().createWorker("ben")` passes local paths and `workerBlobURL: false` to `tesseract.js`.
3. Initialization failures throw a `ProcessingError` referencing `OCR_LOCAL_LANG_PATH` and **not** containing `"ensure network access"`.

Live HTTP checks in both Chrome and WebKit confirmed HTTP `200` for `/tesseract/worker.min.js` and all three `.traineddata.gz` language packs.

---

## 5. Browser-Specific Defects & Harness Notes

- **Application defects found:** None reproducible across Chrome `156.0.8078.80` or WebKit `27.2`.
- **Harness fix during G.31:**
  - The initial draft of `verify-g31-cross-browser.mjs` used a generic `[role="button"], label, [data-testid]` selector for drag-and-drop testing on `/merge-pdf`, which did not match `FileUploadZone.tsx` (which correctly uses a plain container `<div>` wrapping `<input type="file">`). Updated the harness to dispatch `DragEvent("dragover")` / `DragEvent("dragleave")` on `input.parentElement` with a `DataTransfer` instance.
  - The initial synthetic performance fixture generator used repeating bytes with `doc.attach()`, which Flate-compressed down to a few KB. Replaced with `crypto.randomBytes()` inside an uncompressed catalog stream so the tested fixtures were genuinely **1 MB (`1,048,073 B`)**, **10 MB (`10,485,259 B`)**, and **50 MB (`52,428,299 B`)**.

---

## 6. Performance Measurements (1 MB / 10 MB / 50 MB PDFs)

Workflow: `/rotate-pdf` end-to-end (upload → process → download blob) against genuine incompressible PDF fixtures.

| Fixture Size | Input Bytes | Chrome `156.0.8078.80` Duration | Chrome Output Bytes | WebKit `27.2` Duration | WebKit Output Bytes |
| --- | --- | --- | --- | --- | --- |
| 1 MB | `1,048,073 B` | `1,149 ms` | `1,047,648 B` | `1,601 ms` | `1,047,647 B` |
| 10 MB | `10,485,259 B` | `1,300 ms` | `10,484,832 B` | `1,585 ms` | `10,484,828 B` |
| 50 MB | `52,428,299 B` | `1,962 ms` | `52,427,874 B` | `2,038 ms` | `52,427,874 B` |

---

## 7. Privacy & Security Verification

- **External requests during browser test runs:** `0` on Chrome, `0` on WebKit.
- **Non-GET/HEAD requests (uploads/POSTs/PUTs):** `0` on Chrome, `0` on WebKit.
- **Document bytes leaving browser:** None observed.
- **Uncaught `pageerror` exceptions:** `0` on Chrome, `0` on WebKit.
- **Console errors:** `0` on Chrome, `0` on WebKit.
- **OCR assets:** Served same-origin from `/tesseract/`; no external CDN calls required.
- **`npm audit` & `npm audit --omit=dev`:** `0 vulnerabilities`.

---

## 8. Remaining Limitations & Readiness Assessment

- **Remaining coverage gaps:**
  1. **Microsoft Edge** was not tested (binary unavailable on this Windows host).
  2. **Mozilla Firefox** was not tested end-to-end (Playwright Firefox `162.0.1` crashed on `newPage()` in this environment; cached `153.0` hung on `newPage()`).
  3. **macOS / iOS Safari** hardware was not tested directly; Safari engine compatibility was validated via **WebKit `27.2` on Windows**.
- **Readiness Verdict:**
  - **Chrome + WebKit Release Sign-Off:** **PASS / READY** — Codebase builds cleanly, all mandatory quality gates pass, G.30 OCR wording is fixed with a regression test, privacy guarantees hold at runtime, and 1 MB / 10 MB / 50 MB workflows complete in ~1.1–2.0 s on both Google Chrome `156.0.8078.80` and WebKit `27.2`.
  - **Full 4-Browser Certification:** **CONDITIONALLY READY** — Do not claim full 4-browser certification until **Microsoft Edge** and **Mozilla Firefox** are executed on a runner where those binaries launch cleanly (e.g., CI Linux/Windows runner or local desktop with Edge & Firefox installed).

---

## 9. Mandatory Quality Gate Results

| Gate | Result |
| --- | --- |
| `npm test` | **PASS** — 50 test files passed, 311 tests passed (28.46 s) |
| `npm run lint` | **PASS** — 0 errors, 0 warnings (after removing unused `TINY_PNG` in `verify-g31-cross-browser.mjs`) |
| `npx next typegen` | **PASS** — Types generated successfully |
| `npx tsc --noEmit` | **PASS** — 0 errors |
| `npm run build` | **PASS** — 58/58 static routes built |
| `git diff --check` | **PASS** — clean |
| `npm audit` | **PASS** — 0 vulnerabilities |
| `npm audit --omit=dev` | **PASS** — 0 vulnerabilities |

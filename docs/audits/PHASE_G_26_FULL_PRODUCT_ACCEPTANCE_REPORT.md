# Phase G.26 — Full Product Acceptance & Regression Report

**Project:** KagojKit  
**Branch:** `rebrand/kagojkit`  
**Baseline Commit:** `8b58541141e3d22ee90d84a01e02480b04ce7cf0`  
**Date:** 2026-12-18  

---

## 1. Executive Summary

Phase G.26 performed a full product-wide acceptance and regression audit across all **39 registered tools** in KagojKit, covering dynamic tool inventory consistency, end-to-end browser execution, batch processing and ZIP integrity, document output quality, privacy/storage isolation, mobile responsiveness across 5 viewports, and automated Vitest + Chromium CDP suites.

All mandatory quality gates (`npm test`, `npm run lint`, `npx next typegen`, `npx tsc --noEmit`, `npm run build`, `git diff --check`, `npm audit`, `npm audit --omit=dev`) and browser verification suites (G.23, G.24, G.25, and G.26) passed after final edits.

---

## 2. Complete Tool Inventory (39 Registered Tools)

Dynamically discovered from `src/config/tools.ts` and cross-checked against `src/config/tool-configs.ts`, `src/config/tool-faqs.ts`, `src/components/tools/ToolWorkspace.tsx`, and `src/app/sitemap.ts`:

- **Total tools:** 39 (all `status: "available"`, 0 `"coming-soon"`).
- **Config & FAQ parity:** 39/39 present in `toolUploadConfigs`, `toolSeoDetails`, `ToolWorkspace.tsx` switch cases, and `sitemap.ts` routes; all `relatedToolIds` resolve to valid tool IDs.
- **PDF Tools (31):** `merge-pdf`, `split-pdf`, `extract-pdf-pages`, `rotate-pdf`, `delete-pdf-pages`, `organize-pdf`, `pdf-metadata-editor`, `pdf-to-jpg`, `jpg-to-pdf`, `protect-pdf`, `unlock-pdf`, `watermark-pdf`, `page-numbers`, `crop-pdf`, `sign-pdf`, `edit-pdf`, `redact-pdf`, `fill-pdf-forms`, `flatten-pdf`, `pdf-form-creator`, `compare-pdf`, `repair-pdf`, `html-to-pdf`, `ocr-pdf`, `pdf-to-word`, `word-to-pdf`, `pdf-to-excel`, `excel-to-pdf`, `pdf-to-powerpoint`, `powerpoint-to-pdf`, `pdf-to-pdfa`.
- **Image Tools (2):** `resize-image-kb`, `image-converter`.
- **Smart Tools (6):** `compress-pdf-kb`, `photo-signature-maker`, `id-card-combiner`, `passport-photo-sheet`, `exam-photo-maker`, `webp-heic-converter`.
- **Orphaned Files Cleaned:** Removed 4 unused duplicate workspace files in `src/components/tools/workspaces/` (`OcrPdfWorkspace.tsx`, `PdfToExcelWorkspace.tsx`, `PdfToWordWorkspace.tsx`, `WordToPdfWorkspace.tsx`) that had been superseded by `src/components/tools/*Workspace.tsx`.

---

## 3. Test Coverage per Tool

- **Automated Vitest Suite (`47` files, `297` tests):** Covers all 39 tool inventories, core PDF processors, image/smart tools, Office OOXML conversions, OCR, PDF/A, security/hardening, batch queue, SEO/PWA, and G.26 acceptance (`tests/full-acceptance-g26.test.ts`).
- **Real-Browser Chrome CDP Suites:**
  - `scripts/verify-g26-full-acceptance.mjs`: Audited all **39/39** tool routes (`/{tool}`), verified interactive workspaces, `h1` rendering, zero console errors, zero page exceptions, and zero external requests; executed real-browser Batch Queue (ZIP) on `/rotate-pdf` and invalid-input -> reset -> Unicode recovery on `/compress-pdf-kb`.
  - `scripts/verify-g23-browser-e2e.mjs`: End-to-end file upload, processing, and signature-verified download across core PDF, image, Office, OCR, and PDF/A workflows plus error recovery and PWA offline mode.
  - `scripts/verify-g24-hardening.mjs`: Security headers, axe-core WCAG 2.2 AA scans (light & dark), keyboard navigation, reduced motion, privacy/storage audit, and PWA multi-tab update lifecycle.
  - `scripts/verify-g25-reliability-seo.mjs`: 49 routes audited, 1 MB / 10 MB / 50 MB PDF processing benchmarks, error recovery, and mobile viewport checks.

---

## 4. Batch Processing & ZIP Findings

- **25-File Batch Stress Test (`tests/full-acceptance-g26.test.ts`):** Verified queue ordering, duplicate filename disambiguation (`ensureUniqueFilename`), Unicode filename handling, failure isolation (23 valid + 1 empty + 1 unsupported extension), `resetFailedItemsForRetry`, and `JSZip` parsing of the resulting archive (`23` PDFs + `batch-manifest.json` + `batch-manifest.txt`).
- **Real-Browser Batch Queue (`scripts/verify-g26-full-acceptance.mjs` on `/rotate-pdf`):** Uploaded 4 files (`sample-2page.pdf`, duplicate `sample-2page.pdf`, `unicode-বাংলা-résumé.pdf`, `empty.pdf`), verified `completedCount: 3`, `failedOrSkippedCount: 1`, downloaded the ZIP, and validated all 5 ZIP entries and `batch-manifest.json`.
- **Hardening Fix:** Updated `src/components/tools/BatchQueueWorkspace.tsx` to sanitize download filenames via `sanitizeDownloadFilename` and set `rel="noopener"` on both single-item and ZIP download anchors.

---

## 5. Document Output Validation

Validated via `pdf-lib` parsing and `JSZip` inspection in `tests/full-acceptance-g26.test.ts` and browser download signature checks:
- **Page counts & dimensions:** Verified on `mergePdfBytes` (6 pages, `612x792`), `splitPdfBytes` (2 pages), `extractPdfPagesBytes` (2 pages), `deletePdfPagesBytes` (2 pages), `organizePdfBytes` (2 pages), and `cropPdfBytes` (`512x692` CropBox).
- **Rotation:** Verified selective page rotation (`180°` on pages 1 and 3, `0°` on page 2) via `rotatePdfBytes`.
- **Metadata:** Verified `updatePdfMetadataBytes` writes title/author and `inspectPdfMetadataBytes` reads them back accurately.
- **Watermark & Page Numbers:** Verified `watermarkPdfBytes` and `addPageNumbersBytes` preserve page counts and produce valid PDFs.
- **Forms, Redaction, Repair & PDF/A:** Verified `flattenPdfBytes` removes form fields (`getFields().length === 0`), `redactPdfBytes` rejects invalid raster PNG bytes cleanly and outputs valid 3-page PDFs on valid raster input, `repairPdfBytes` recovers valid PDFs, and `convertPdfBytesToPdfA` embeds XMP metadata and sRGB OutputIntent.
- **Unicode Filenames:** Verified `sanitizeDownloadFilename` handles mixed Unicode (`"বাংলা-নথি-résumé-日本語 (final).pdf"`) and pure Unicode (`"বাংলা-নথি.pdf"` -> `"kagojkit-output.pdf"`) without path traversal or empty filenames.

---

## 6. Privacy & Storage Evidence

- **Zero external document uploads:** `externalRequestsCount: 0` across all 39 tool routes and workflows in `verify-g26-full-acceptance.mjs`; `externalRequests: []` in `verify-g23-browser-e2e.mjs` and `verify-g24-hardening.mjs`.
- **Static processor audit:** Verified zero `fetch(`, `XMLHttpRequest`, or `sendBeacon` calls across all files in `src/lib/processors/`.
- **Storage & Blob URL cleanup:** Every `URL.createObjectURL` call in `src/` has a corresponding `URL.revokeObjectURL` cleanup path; only `ad-consent.ts` uses `localStorage` (`CONSENT_STORAGE_KEY`).

---

## 7. Mobile Acceptance Results

Tested in headless Chrome (`scripts/verify-g26-full-acceptance.mjs`) across **5 viewports** (`320x568`, `375x812`, `390x844`, `430x932`, `768x1024`) on `/`, `/merge-pdf`, `/compress-pdf-kb`, `/edit-pdf`, and `/document-studio`:
- **25/25 checks passed** with `scrollWidth <= clientWidth` (zero horizontal overflow) and zero console/page errors.

---

## 8. Defects Fixed

1. **`src/components/shared/PwaRegister.tsx`:** Fixed a bug where `navigator.serviceWorker` `controllerchange` triggered `window.location.reload()` on first-time service worker installation (`clients.claim()`), causing unexpected page reloads for first-time visitors and interrupting mid-page operations. Now tracks `hadController` so reloads only occur on actual SW updates.
2. **`src/components/tools/BatchQueueWorkspace.tsx`:** Applied `sanitizeDownloadFilename` and `rel="noopener"` to single-item and ZIP download triggers for consistent filename safety.
3. **`scripts/verify-g24-hardening.mjs`:** Hardened `waitForPageReady`, `CdpClient.send` error stack reporting, and post-SW-update reload synchronization.
4. **Orphaned workspace cleanup:** Removed 4 unused duplicate files under `src/components/tools/workspaces/`.

---

## 9. Outstanding Limitations

- Browser E2E verification ran on Windows Google Chrome (`156.0.8078.80`); Microsoft Edge and Mozilla Firefox binaries were not installed in this environment.
- Full-page OCR (`tesseract.js`) and HEIC (`heic2any`) conversions rely on browser WASM/worker capabilities and were verified via unit tests and route/workspace checks.

---

## 10. Quality Gate Results

| Check | Result | Details |
| :--- | :--- | :--- |
| `npm test` | **Passed** | 47 test files, 297 tests passed |
| `npm run lint` | **Passed** | 0 errors, 0 warnings |
| `npx next typegen` | **Passed** | Types generated cleanly |
| `npx tsc --noEmit` | **Passed** | 0 TypeScript errors |
| `npm run build` | **Passed** | 58 static/SSG routes built cleanly |
| `git diff --check` | **Passed** | Clean whitespace/EOF check |
| `npm audit` | **Passed** | 0 vulnerabilities |
| `npm audit --omit=dev` | **Passed** | 0 vulnerabilities |
| `node scripts/verify-g23-browser-e2e.mjs` | **Passed** | Chrome E2E, mobile, PWA offline |
| `node scripts/verify-g24-hardening.mjs` | **Passed** | Security headers, axe-core, PWA update, privacy |
| `node scripts/verify-g25-reliability-seo.mjs` | **Passed** | 49 routes, 1/10/50 MB PDFs, error recovery |
| `node scripts/verify-g26-full-acceptance.mjs` | **Passed** | 39 tools, Batch ZIP, Unicode recovery, 25 mobile checks |

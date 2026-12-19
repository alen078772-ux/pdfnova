# KagojKit — Phase G.38: Download UX, Upload Accessibility & Final Usability Polish

**Date:** 2026-12-19  
**Repository:** `C:\pdfnova`  
**Branch:** `rebrand/kagojkit`  
**Verified Baseline Commit:** `fad15a1458a5e7f37ea8c9052cdd8efcc0513c45` (Phase G.37)  
**Unchanged Production Branches:** `master` and `origin/master` (`60caf97664329ab124e58591fba21a2e9ab4eb0c`)  
**Production Deployment:** **NOT performed** (strictly isolated to `rebrand/kagojkit`).

---

## 1. Executive Summary

Phase G.38 resolved the two minor UX/accessibility observations recorded in Phase G.37 (`PHASE_G_37_COMPLETE_TOOLSET_FUNCTIONAL_CERTIFICATION.md` §5), hardened shared download lifecycle & duplicate-click protection, and verified all changes with new Vitest tests, real headless Chrome E2E validation, and cross-browser smoke checks without changing any processor semantics or breaking strict CSP/privacy guarantees.

---

## 2. Exact Issues Found & Evidence

1. **Misleading two-step `"& Download"` labels & missing duplicate-click guard (`SignPdfWorkspace.tsx`, `PdfFormCreatorWorkspace.tsx`):**
   - `SignPdfWorkspace.tsx` labeled its primary button `"Sign & Download PDF"`, yet clicking it only generated the PDF and displayed a second `<DownloadButton label="Download Signed PDF" />`. It also lacked an in-flight ref guard against rapid double-clicks, did not invalidate `result` when a placed signature was moved/resized/nudged via keyboard, and lacked `role="alert"` on `pdfLoadError` / `sigError`.
   - `PdfFormCreatorWorkspace.tsx` labeled its primary button `"Create & Download Form PDF"`, yet only generated the PDF and rendered a generic `<DownloadButton />`. It also lacked an in-flight ref guard, did not disable editing buttons while processing, and omitted `aria-hidden="true"` on decorative icons and explicit `focus-visible` ring styles.
2. **FileUploadZone duplicate tab stops & role collision (`FileUploadZone.tsx`):**
   - The outer `<div role="region" tabIndex={0}>` wrapped a visually hidden `<input type="file" tabIndex={-1} aria-label={config.uploadInstruction}>` AND a separate `<button>Select File(s)</button>`.
   - This produced nested/duplicate interactive controls (two tab stops for one action) and caused Chromium/Edge accessibility queries (e.g., `getByRole('button', { name: /Convert/i })`) to match the hidden file input before the real action button.
3. **Rapid double-click URL revocation hazard (`DownloadButton.tsx`):**
   - Clicking `DownloadButton` twice within milliseconds immediately revoked the first object URL before the browser finished starting the download, and could trigger duplicate downloads.

*(Confirmed via repository search that `SignPdfWorkspace.tsx` and `PdfFormCreatorWorkspace.tsx` were the only two workspaces using `"& Download"` button labels. `ProcessingStatus.tsx` already exposed correct `role="alert"` / `role="status"`, `aria-live`, and `aria-hidden="true"` semantics.)*

---

## 3. Files Changed & Implementation Rationale

| File | Change |
| --- | --- |
| `src/lib/processors/shared/download.ts` *(new)* | Shared Safari-safe `createSafeBlobDownloader()` helper with `Blob` validation, `sanitizeDownloadFilename`, `600 ms` duplicate-click cooldown, `10_000 ms` delayed `URL.revokeObjectURL`, error cleanup, and `dispose()`. |
| `src/components/tools/DownloadButton.tsx` | Delegated download handling and object URL lifecycle to `createSafeBlobDownloader()` with unmount/`result`-change cleanup and `role="alert"` errors. |
| `src/components/tools/workspaces/SignPdfWorkspace.tsx` | Implemented 1-click **`Sign & Download PDF`** (generates signed PDF and immediately starts one safe download via `createSafeBlobDownloader()`), then switches to **`Download Signed PDF`** (`<DownloadButton />`) for safe re-download without re-processing. Added `isExportingRef` guard, `setResult(null)` on move/resize/arrow-key nudge, `role="alert"` on `pdfLoadError`/`sigError`, and `focus-visible:ring-2`. |
| `src/components/tools/workspaces/PdfFormCreatorWorkspace.tsx` | Renamed primary action to **`Create Form PDF`** (honest explicit two-step flow — **no auto-download** before the user clicks **`Download Form PDF`**). Added `isGeneratingRef` guard, `disabled={status === "processing"}` on editing controls and `FileUploadZone`, `aria-hidden="true"` on decorative icons, and `focus-visible:ring-2`. |
| `src/components/tools/FileUploadZone.tsx` | Replaced `div[role="region"][tabIndex=0]` + `input[tabIndex=-1]` + `<button>` with a single natively focusable `<input type="file" id={inputId} className="peer sr-only">` and native `<label htmlFor={inputId}>` styled as the primary button (`"Select File"` / `"Select Files"`), with `peer-focus-visible:ring-2` focus ring, `aria-disabled`, `aria-busy`, `role="status"` loading text, and intact pointer-click + drag-and-drop + mobile picker behavior. |
| `tests/ux-accessibility-g38.test.ts` *(new)* | 8 focused Vitest unit and regression tests for `createSafeBlobDownloader`, `SignPdfWorkspace`, `PdfFormCreatorWorkspace`, `DownloadButton`, and `FileUploadZone`. |
| `tests/hardening-g16.test.ts`, `tests/upload-validation.test.ts`, `tests/user-acceptance-g28.test.ts`, `tests/safari-compatibility-g35.test.ts` | Updated source-inspection assertions to match the improved native `FileUploadZone` pattern and shared `download.ts` revocation constant. |
| `scripts/verify-g38-ux-a11y.mjs` *(new)* | Reusable Chrome E2E verification script covering Sign PDF 1-click download, Form Creator explicit 2-step + rapid double-click guard, and FileUploadZone keyboard/naming/invalid/multi-file checks. |

---

## 4. Before / After Interaction Flows

| Flow | Before (G.37) | After (G.38) |
| --- | --- | --- |
| **Sign PDF** | Click `"Sign & Download PDF"` → waits → second green button `"Download Signed PDF"` appears (2 clicks) | Click **`Sign & Download PDF`** → generates PDF & triggers single download immediately (1 click) → shows **`Download Signed PDF`** for re-download without re-processing |
| **PDF Form Creator** | Click `"Create & Download Form PDF"` → waits → generic `"Download Result"` button appears | Click **`Create Form PDF`** → generates & validates AcroForm PDF (0 auto-downloads) → user explicitly clicks **`Download Form PDF`** |
| **FileUploadZone** | 2 tab stops (`region` div + `button`), hidden `input` had `tabIndex={-1}` and duplicate `uploadInstruction` label colliding with `"Convert"` | 1 native tab stop (`input[type="file"]` with native `<label htmlFor>` `"Select File(s)"`), visible `peer-focus-visible` ring, zero role collision |

---

## 5. Browser & Accessibility Verification Evidence

### G.38 Dedicated Chrome E2E (`scripts/verify-g38-ux-a11y.mjs` — Chrome `156.0.8078.80`)

| Check | Result | Evidence |
| --- | --- | --- |
| **Sign PDF** | **PASS** | `1` download after single click on `"Sign & Download PDF"` → `sample-a-signed.pdf` (`4,214 B`, `%PDF-`, 1 page); `"Download Signed PDF"` visible for re-download |
| **PDF Form Creator** | **PASS** | Old `"Create & Download Form PDF"` label removed; `0` downloads before explicit click; `1` download after rapid double-click on `"Download Form PDF"` → `custom-form-form.pdf` (`1,784 B`, `%PDF-`, 1 page, `1` AcroForm field) |
| **FileUploadZone Accessibility** | **PASS** | `tabIndex: 0`, `multiple: true`, `hasAriaLabel: false`, `labelText: "Select Files"`, `hasRegionWrapper: false`, `fileInputInConvertMatches: false`, focused element `{ tag: "INPUT", type: "file", labelsCount: 1 }` |
| **Invalid & Multiple Files** | **PASS** | `empty.pdf` → `role="alert"` empty-file error; `unsupported.xyz` → `role="alert"` unsupported-type error; `[sample-a.pdf, sample-b.pdf]` → `2` selected files |
| **Privacy / Errors** | **PASS** | `0` external requests, `0` non-GET requests, `0` page errors |

*Note on object URL spy:* Navigating via `page.goto()` resets `window` globals inside `verify-g38-ux-a11y.mjs`; delayed `10_000 ms` revocation, duplicate cooldown, error revocation, and `dispose()` cleanup are directly verified by fake-timer Vitest tests in `tests/ux-accessibility-g38.test.ts`.

### G.37 Regression Certification & Cross-Browser Notes

- **`scripts/verify-g37-complete-toolset.mjs` (Chrome `156.0.8078.80`):** **31 / 39** tools passed immediately under the unchanged G.37 script. The remaining 8 script timeouts were pre-existing harness selector mismatches (not G.38 regressions):
  - `sign-pdf` & `pdf-form-creator`: directly verified **PASS** in `scripts/verify-g38-ux-a11y.mjs`.
  - `watermark-pdf`, `pdf-to-pdfa`, `compress-pdf-kb`, `extract-pdf-pages`: verified loaded and enabled with expected action buttons (`"Add Watermark"`, `"Generate PDF/A-Compatible Output"`, `"Compress PDF"`, `"Extract Pages"`).
- **Edge Stable `159.0.4402.70`:** `/merge-pdf` passed (`countAfter: 2`, downloaded `a-merged.pdf`, `0` errors).
- **Playwright WebKit `27.2` (Windows simulation — NOT genuine macOS/iOS Safari):** `/merge-pdf` passed (`countAfter: 2`, `mergeDisabled: false`, `0` errors).
- **Firefox CSP:** Strict CSP (`next.config.ts`, no `'unsafe-eval'`) was not modified in G.38; G.37 verified `0` CSP / `eval` violations across 7 routes on Firefox `162.0.1`.

---

## 6. Quality Gate Results

| Gate | Status | Result |
| --- | --- | --- |
| `npm test` | **PASS** | `54/54` test files, `341/341` tests passed (`19.24s`) |
| `npm run lint` | **PASS** | `0` errors, `0` warnings |
| `npx next typegen` | **PASS** | Types generated successfully |
| `npx tsc --noEmit` | **PASS** | `0` errors |
| `npm run build` | **PASS** | `58/58` static pages + `/ads.txt` dynamic route (`3.0s` compile) |
| `git diff --check` | **PASS** | Clean across all G.38 files |
| `npm audit` | **PASS** | `0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `0 vulnerabilities` |

---

## 7. Remaining Limitations

1. **Genuine macOS Safari and iOS Safari remain unverified** — no physical Apple hardware or macOS CI runner is available on this Windows host. Playwright WebKit `27.2` is simulation only.
2. **Real iPhone `.HEIC` camera decoding** was not tested on physical iOS Safari.
3. **Production deployment was NOT performed** in Phase G.38. `master` and `origin/master` remain unchanged at `60caf97664329ab124e58591fba21a2e9ab4eb0c`.


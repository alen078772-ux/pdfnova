# KagojKit — Phase G.22 Security, Privacy & Browser Compatibility Hardening Report

**Date:** 2026-12-17
**Branch:** `rebrand/kagojkit`
**Baseline Commit:** `d9b4151` (`feat(kagojkit): Phase G.21 advanced PDF editing and document intelligence`)
**Isolation Status:** `master` (`60caf97`) and `origin/master` untouched; no production/Vercel deployments modified.

---

## 1. Audit Scope & Files Changed

### Files Modified
- `src/lib/processors/shared/files.ts`: Hardened `sanitizeBaseName` against path traversal (`../`, `\` separators), control characters/null bytes, leading dots, and Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`). Added `sanitizeDownloadFilename`, `validateMagicSignature` (`pdf`, `png`, `jpeg`, `zip`, `webp`, `ole2`), and image dimension-bomb guards (`MAX_SAFE_IMAGE_DIMENSION = 16384`, `MAX_SAFE_IMAGE_PIXELS = 100_000_000`, `assertSafeImageDimensions`).
- `src/lib/processors/shared/pdf.ts`: Hardened `loadPdfDocument` to reject empty buffers, missing `%PDF-` magic headers (within first 1024 bytes), and 0-page PDFs with clear `ProcessingError` messages.
- `src/lib/processors/shared/canvas.ts`: Integrated `assertSafeImageDimensions` into `decodeImageFile` for both `createImageBitmap` and `HTMLImageElement` fallback paths, ensuring immediate `bitmap.close()` / `URL.revokeObjectURL()` cleanup on rejection.
- `src/lib/processors/shared/errors.ts`: Hardened `getErrorMessage` to strip control characters and fall back on overly long (>240 char) raw error dumps so internal parser fragments are not surfaced in UI alerts.
- `src/lib/upload-validation.ts`: Added `safeDisplayFilename` sanitization for error messages and rejected non-finite or `<= 0` byte file sizes.
- `src/components/tools/DownloadButton.tsx`: Enforced `sanitizeDownloadFilename(result.filename)` on `anchor.download`.
- `src/lib/processors/pdf/pdf-metadata.ts`: Updated `updatePdfMetadataBytes` / `updatePdfMetadataFile` to delete catalog XMP `Metadata` stream when `clearXmpMetadata: true` or when all standard Info fields (`title`, `author`, `subject`, `keywords`) are cleared to `""`.

### Files Added
- `tests/security-hardening-g22.test.ts`: 10 Vitest regression tests covering filename traversal/reserved-name sanitization, magic-byte validation, image dimension-bomb limits, error message sanitization, redaction residual text/XMP/AcroForm/EmbeddedFiles removal, form flattening, XMP clearing, malformed PDFs, and encrypted PDFs.

---

## 2. Client-Side Privacy & Network Findings

- **Zero document-transmission network calls:** Static search across `src/` found `0` occurrences of `fetch(`, `XMLHttpRequest`, `WebSocket`, or `navigator.sendBeacon`.
- **Zero sensitive console logging:** Static search across `src/` found `0` occurrences of `console.log`, `console.warn`, `console.error`, `console.info`, or `console.debug`.
- **Zero dynamic code execution:** Static search across `src/` found `0` occurrences of `eval(` or `new Function`.
- **Local worker & WASM loading:**
  - PDF.js worker loads from local `/pdf.worker.min.mjs`.
  - Tesseract.js OCR worker, WASM core, and language data load from local `/tesseract/worker.min.js`, `/tesseract`, and `/tesseract/lang-data`.
- **Service Worker (`public/sw.js`):** Explicitly ignores non-GET requests, cross-origin requests, `blob:` URLs, and `data:` URLs; caches only static app-shell assets (`/_next/static/`, `/tesseract/`, icons, manifest, `/pdf.worker.min.mjs`) and visited navigation routes with `/offline` fallback.
- **External scripts & CSP (`next.config.ts`):**
  - `AdSenseScript` (`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js`) is gated behind `adsConfig.enabled && adsConfig.clientId && consent === "granted"`.
  - Security headers in `next.config.ts` enforce HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and a restrictive `Content-Security-Policy` (`object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`).
- **DOM `dangerouslySetInnerHTML`:** Used only for JSON-LD structured data (`serializeJsonLd`) and pre-sanitized HTML previews in `HtmlToPdfWorkspace.tsx` and `WordToPdfWorkspace.tsx`.

---

## 3. File-Input Security Findings

- **Magic-byte & structural validation:** `loadPdfDocument` now checks non-empty bytes, `%PDF-` header presence, and `pageCount > 0` before returning a `PDFDocument`. `validateMagicSignature` supports `pdf`, `png`, `jpeg`, `zip`, `webp`, and `ole2`.
- **Decompression & dimension-bomb protection:**
  - `excel-to-pdf.ts` enforces `MAX_XLSX_COMPRESSED_BYTES` (50 MB), `MAX_XLSX_DECOMPRESSED_BYTES` (150 MB), `MAX_XLSX_ENTRY_COUNT` (2000), `MAX_XLSX_COMPRESSION_RATIO` (120), `MAX_WORKSHEET_COUNT` (100), `MAX_ROWS_PER_SHEET` (5000), `MAX_COLS_PER_SHEET` (150).
  - `powerpoint-to-pdf.ts` enforces `MAX_PPTX_COMPRESSED_BYTES` (50 MB), `MAX_PPTX_DECOMPRESSED_BYTES` (150 MB), `MAX_PPTX_ENTRY_COUNT` (2500), `MAX_PPTX_COMPRESSION_RATIO` (120), `MAX_PPTX_SLIDE_COUNT` (200).
  - `canvas.ts` (`decodeImageFile`) now enforces `MAX_SAFE_IMAGE_DIMENSION` (16,384 px) and `MAX_SAFE_IMAGE_PIXELS` (100 MP) before returning a decoded image source.
- **Object URL lifecycle:** All `URL.createObjectURL` usages across workspaces, `DownloadButton`, `BatchQueueWorkspace`, and `canvas.ts` pair creation with `URL.revokeObjectURL` cleanup on completion, error, or unmount.

---

## 4. PDF Redaction & Sanitization Limitations (Verified Evidence)

- **What IS sanitized by `redactPdfBytes` (verified by `tests/security-hardening-g22.test.ts`):**
  - Affected pages are rasterized to PNG via PDF.js (`MAX_REDACTION_CANVAS_PIXELS = 25_000_000`) with redaction rectangles burned into pixel data, then embedded onto fresh pages in a newly created `PDFDocument`.
  - Original text streams, vector paths, page annotations, and widget/AcroForm fields on affected pages are absent from the output PDF.
  - When `clearMetadata !== false` (default), document Info fields (`Title`, `Author`, `Subject`, `Keywords`) are cleared and catalog XMP `Metadata` is deleted.
  - Document-level catalog entries such as `AcroForm` and `Names`/`EmbeddedFiles` are not carried over to the fresh `outDoc`.
- **What IS sanitized by `updatePdfMetadataBytes` (verified by `tests/security-hardening-g22.test.ts`):**
  - Info dictionary fields (`Title`, `Author`, `Subject`, `Keywords`, `Creator`, `Producer`, `CreationDate`, `ModDate`), catalog `Lang`, and (when `clearXmpMetadata: true` or all basic Info fields are cleared) catalog XMP `Metadata` stream.
- **Known Limitations (explicitly documented, not overstated):**
  - **Unaffected pages in `redactPdfBytes`:** Pages without redaction regions are copied via `outDoc.copyPages(srcDoc, [i])` and retain their original text/vector streams and page-level annotations.
  - **`flattenPdfBytes`:** `pdf-lib`'s `form.flatten()` removes all interactive form fields (`formFieldCount === 0`) and widget annotations, though an empty `/AcroForm` dictionary entry may remain in the catalog.
  - **Timestamps on save:** `pdf-lib` writes `CreationDate`/`ModificationDate` on `doc.save()` unless explicitly stripped post-save.

---

## 5. Browser Compatibility & Environment Status

- **Google Chrome:** Installed locally (`C:\Program Files\Google\Chrome\Application\chrome.exe`).
- **Microsoft Edge:** Not installed at standard system paths (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` and `C:\Program Files\Microsoft\Edge\Application\msedge.exe` not present).
- **Mozilla Firefox:** Not installed (`C:\Program Files\Mozilla Firefox\firefox.exe` not present).
- **Playwright:** Python `playwright` module is not installed in the local Python environment, and `@playwright/test` is not in `package.json`. Live headless browser execution for Chrome/Edge/Firefox could not be run in this environment and is recorded as **unavailable / not executed** rather than claimed as passing.

---

## 6. Accessibility & UX Review

- **Keyboard & Focus:** `globals.css` enforces `:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }`; `layout.tsx` provides a `Skip to main content` link targeting `#main-content`; `FileUploadZone` supports keyboard `Enter`/`Space` activation and `aria-busy`.
- **Live Announcements:** `FileUploadZone` (`role="alert"`), `ProcessingStatus` (`role="status"`, `aria-live="polite"`), and `PwaRegister` (`role="status"`, `aria-live="polite"`) announce validation, processing, and offline/update states.
- **Reduced Motion:** `globals.css` includes `@media (prefers-reduced-motion: reduce)` disabling smooth scroll and reducing animation/transition durations to `0.01ms`.
- **Privacy Disclosures:** Workspaces (e.g. `WordToPdfWorkspace`, `RedactPdfWorkspace`, `OcrPdfWorkspace`) and `AdConsentBanner` clearly disclose 100% browser-side processing.

---

## 7. Dependency Audit Results

- `npm audit`: **PASS** — `found 0 vulnerabilities`
- `npm audit --omit=dev`: **PASS** — `found 0 vulnerabilities`
- No new packages were added and no major dependencies were upgraded.

---

## 8. Mandatory Quality Gates

| Gate | Status | Result |
| :--- | :--- | :--- |
| `npm test` | **PASS** | 45 test files passed, 287 tests passed |
| `npm run lint` | **PASS** | 0 errors |
| `npx next typegen` | **PASS** | Types generated successfully |
| `npx tsc --noEmit` | **PASS** | 0 type errors |
| `npm run build` | **PASS** | Next.js 16.5.0 Turbopack production build succeeded (58/58 static/SSG pages) |
| `git diff --check` | **PASS** | No whitespace/conflict-marker issues |
| `npm audit` | **PASS** | `found 0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `found 0 vulnerabilities` |

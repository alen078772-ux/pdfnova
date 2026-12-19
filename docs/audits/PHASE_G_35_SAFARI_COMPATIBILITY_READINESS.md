# KagojKit — Phase G.35: Safari Compatibility & Final Production Readiness

**Date:** 2026-12-19  
**Repository:** `C:\pdfnova`  
**Branch:** `rebrand/kagojkit`  
**Verified Baseline Commit:** `1a3ba3617bb4d7452440d550b30f96b399a88d17` (Phase G.34)  
**Scope:** Safari/iOS compatibility audit, targeted fixes, Windows WebKit `27.2` automation, macOS runner availability check, reproducible manual macOS/iOS Safari verification checklist, full quality gates, and final production-readiness recommendation. No production deployment performed; `master` and `origin/master` untouched.

---

## 1. Executive Summary & Platform Status

| Platform | Status | Basis |
| --- | --- | --- |
| **macOS Safari** | **UNVERIFIED (No macOS runner available)** | Code-level compatibility hardened & Windows Playwright WebKit `27.2` passed; genuine macOS Safari requires macOS hardware/runner |
| **iOS Safari** | **UNVERIFIED (No iOS device/simulator available)** | Viewport safe-area, native-first HEIC decode, PDF new-tab fallback, and `390×844` WebKit layout passed; genuine iOS Safari requires physical iOS hardware/simulator |
| **Playwright WebKit `27.2` (Windows)** | **PASS (`100%`)** | Shared WebKit engine simulation — **NOT** genuine macOS/iOS Safari certification |

> **Important:** No `.github/workflows` exist in this repository, and this execution host is Windows 10 with no connected macOS runner, Xcode, or iOS Simulator. We do **not** claim genuine macOS/iOS Safari certification.

---

## 2. Verified Safari Compatibility Fixes Implemented

1. **Mobile viewport safe-area & iOS Web App metadata (`src/app/layout.tsx`):**
   - Added `viewportFit: "cover"` to `export const viewport` so notched iPhones / Dynamic Island devices render properly with safe-area geometry.
   - Added `appleWebApp: { capable: true, title: siteConfig.name, statusBarStyle: "default" }` to `export const metadata` alongside the existing `/apple-touch-icon.png` icon.
2. **Document Studio `blob:` PDF `<iframe>` fallback (`src/components/studio/ExportPrintPanels.tsx`):**
   - Added an explicit **"Open PDF in New Tab"** link (`target="_blank" rel="noopener"`) and iOS Safari note alongside the `blob:` PDF `<iframe>` preview, ensuring users can always open the full multi-page native PDF viewer if inline `blob:` iframe rendering shows only page 1.
3. **Native-first HEIC decoding (`src/lib/processors/image/webp-heic-converter.ts`):**
   - When `isHeicFile(file)` is true, KagojKit now attempts native `decodeImageFile(file)` **first** (zero-WASM, zero extra memory overhead on macOS/iOS Safari where HEIC decoding is native) and falls back seamlessly to lazy-loaded `heic2any` WASM when native decoding is unsupported (Chrome/Firefox/Edge).
4. **Regression tests (`tests/safari-compatibility-g35.test.ts`):**
   - Added 8 automated tests enforcing `viewportFit: "cover"`, `appleWebApp` metadata, new-tab PDF fallback, native-first HEIC decode ordering, WebP→PNG fallback guards + `disposeCanvas`, `createImageBitmap` feature detection, zero File System Access API usage, `10_000 ms` download revocation delays, and strict CSP + `jszip` browser alias.

---

## 3. Safari & iOS Compatibility Audit Matrix

| Area | Finding | Status |
| --- | --- | --- |
| PDF `blob:` `<iframe>` preview | Inline preview retained + new-tab fallback link added in `ExportPrintPanels.tsx` | **HARDENED** (manual iOS check pending) |
| PDF download behavior | Standard `<a download>` + `blob:` URL with `10_000 ms` revocation delay | **PASS (WebKit)** / manual iOS Share Sheet check pending |
| `canvas.toBlob("image/webp")` | Guarded against silent WebP→PNG fallback in `image-converter.ts`, `webp-heic-converter.ts`, `resize-image-kb.ts` | **PASS (WebKit `image/webp`, `542 B`)** |
| HEIC conversion (`heic2any`) | Native-first `decodeImageFile` → lazy `heic2any` fallback reduces iOS WASM memory pressure | **HARDENED** (manual iOS HEIC check pending) |
| Large-file memory behavior | `disposeCanvas` zeros backing store; `1 MB`/`10 MB`/`50 MB` PDFs passed in G.33 WebKit | **PASS (WebKit)** / manual iOS tab-limit check pending |
| File picker compatibility | `FileUploadZone.tsx` supplies both MIME types and extensions in `accept` and resets `input.value = ""` | **PASS (code + WebKit)** |
| Drag-and-drop fallbacks | Full click/tap/keyboard fallback (`openFilePicker` → `inputRef.current?.click()`) | **PASS** |
| Object URL lifecycle | Verified leak-free in G.34 (`clear` and SPA `unmount` both `0` active); `10_000 ms` delay in both `DownloadButton.tsx` and `BatchQueueWorkspace.tsx` | **PASS** |
| Web Workers | Lazy `pdf.worker.min.mjs` + bundled Tesseract worker; zero unsupported APIs | **PASS** |
| OCR offline assets | All 4 locally bundled assets (`/tesseract/worker.min.js`, `eng`, `ben`, `hin.traineddata.gz`) return HTTP `200` | **PASS (WebKit)** |
| PWA installation | `manifest.webmanifest`, `apple-touch-icon.png`, `appleWebApp` metadata, `sw.js` shell caching (no `beforeinstallprompt` on iOS Safari — manual Share → Add to Home Screen) | **HARDENED** (manual iOS check pending) |
| iOS Share Sheet saving | Standard Blob `<a download>` triggers iOS Safari download bar / Files app | **MANUAL CHECK REQUIRED** |
| Mobile viewport & safe area | `width=device-width, initial-scale=1, viewport-fit=cover`; zero horizontal overflow at `390×844` on 5 tested routes | **PASS (WebKit `390×844`)** |
| Unsupported Safari APIs | Zero usage of `showSaveFilePicker`, `showOpenFilePicker`, `showDirectoryPicker`, `CompressionStream` in `src/` | **PASS** |

---

## 4. Playwright WebKit `27.2` Automation Evidence (Windows — NOT Safari)

Executed cleanly in isolation via `scripts/verify-g35-webkit-safari.mjs` against production `next start`:

| Check | Result |
| --- | --- |
| Engine | Playwright WebKit `27.2` (Windows — engine simulation only) |
| `viewport` meta | `width=device-width, initial-scale=1, viewport-fit=cover` |
| `mobile-web-app-capable` | `yes` |
| `apple-mobile-web-app-title` | `KagojKit` |
| `apple-touch-icon` | `/apple-touch-icon.png` |
| `canvas.toBlob("image/webp")` | `image/webp` (`542 B`) |
| OCR assets (`worker.min.js` + `eng`/`ben`/`hin`) | All HTTP `200` |
| `/merge-pdf` output | **PASS** (`1,112 B`, valid `%PDF-`, 2 pages) |
| `/image-converter` Unicode ZIP (`ছবি-এক.png` + `photo-two.png`) | **PASS** (`2,020 B`, `["image-1-1.webp", "photo-two-2.webp"]`) |
| `/document-studio` | **PASS** (heading visible) |
| Mobile `390×844` horizontal overflow (`/`, `/merge-pdf`, `/webp-heic-converter`, `/document-studio`, `/ocr-pdf`) | `false` on all 5 routes |
| External requests | `0` |
| Non-GET requests | `0` |
| Console errors | `0` |
| Page errors | `0` |

---

## 5. Manual macOS Safari & iOS Safari Verification Checklist

Since no authorized macOS/iOS runner is available in this environment, execute the following checklist on a genuine macOS Safari and iOS Safari device prior to declaring full Apple-platform parity:

1. **Document Studio PDF preview (`blob:` iframe):** Export a multi-page PDF on `/document-studio`; confirm inline preview and tap **Open PDF in New Tab** to verify all pages render in the native Safari viewer.
2. **PDF & ZIP downloads + Share Sheet:** On `/merge-pdf` and `/image-converter`, verify downloaded files save cleanly to Downloads / Files app with intact bytes and filenames.
3. **HEIC → WebP/JPG conversion:** On iOS Safari, upload a genuine iPhone `.HEIC` photo on `/webp-heic-converter`; verify conversion succeeds without tab crash and output opens properly.
4. **WebP encoding:** Verify WebP output on the target macOS/iOS Safari version (and verify clean error messaging if testing legacy Safari without WebP canvas encoding).
5. **Large PDF memory check:** Process a 10 MB+ PDF on `/rotate-pdf` on iOS Safari; verify completion without WebKit tab reload/OOM.
6. **PWA Add to Home Screen & Offline:** Install via Safari **Share → Add to Home Screen**; verify icon (`apple-touch-icon.png`), standalone launch, safe-area inset spacing, and offline `/offline` fallback when Airplane Mode is enabled.
7. **OCR offline check:** Load `/ocr-pdf` once online, enable Airplane Mode, and confirm bundled OCR assets remain available with zero external requests.

---

## 6. Security, Privacy & Quality Gates

| Gate | Status | Result |
| --- | --- | --- |
| Strict CSP (NO `'unsafe-eval'`) & `jszip` browser alias | **PASS** | Unchanged and regression-tested |
| External / non-GET requests (WebKit run) | **PASS** | `0` / `0` |
| `npm test` | **PASS** | `52/52` test files, `326/326` tests passed (`52.30 s`) |
| `npm run lint` | **PASS** | `0` errors, `0` warnings |
| `npx next typegen` | **PASS** | Types generated successfully |
| `npx tsc --noEmit` | **PASS** | `0` errors |
| `npm run build` | **PASS** | `58/58` static pages + `/ads.txt` dynamic route |
| `git diff --check` | **PASS** | Clean |
| `npm audit` | **PASS** | `0 vulnerabilities` |
| `npm audit --omit=dev` | **PASS** | `0 vulnerabilities` |

---

## 7. Final Production-Readiness Recommendation

**Status: CODE & FOUR-ENGINE AUTOMATION READY — PENDING GENUINE MACOS/IOS SAFARI SMOKE CHECK & OWNER DEPLOY APPROVAL**

- Zero code, security, CSP, object-URL, offline-shell, or dependency blockers remain on this Windows host.
- Genuine **macOS Safari** and **iOS Safari** sign-off remains **unverified** until a real macOS/iOS device or authorized macOS CI runner completes the checklist in §5.
- **No production deployment performed.** `master` and `origin/master` remain untouched.


# KagojKit — Phase G: Dependency Security Remediation & PWA Offline Reliability Report

- **Repository:** `C:\pdfnova`
- **Branch:** `rebrand/kagojkit`
- **Baseline Commit:** `fd64cc036131e2bac25b8adfeda1d3b2b9895602` (Phase F)
- **Protected Branches:** `master` and `origin/master` untouched at `60caf97664329ab124e58591fba21a2e9ab4eb0c`
- **Deployment Action:** **DEPLOYMENT NOT PERFORMED**

---

## 1. Dependency Security Audit (`npm audit --omit=dev`)

| Package Chain | Vulnerable Range / Installed | Advisories & Severity | Upstream Fix / Compatibility | Mitigation & Residual Risk |
|---|---|---|---|---|
| `xlsx` | `*` (`xlsx@0.18.5`) | `GHSA-4r6h-8v6p-xvw6` (Prototype Pollution, **High**), `GHSA-5pgg-2g8v-p4x9` (ReDoS, **High**) | No fix available on npm | Runs 100% in client browser memory; `excel-to-pdf.ts` validates ZIP structure, entry count, decompression size, and OLE2 headers via `JSZip` before calling `XLSX.read`. Residual risk: malformed BIFF `.xls` files parsed by SheetJS in the user's own browser tab. |
| `pptxgenjs` → `image-size` | `0.6.3 - 2.0.2` (`image-size@1.2.1` under `pptxgenjs@4.0.1`) | `GHSA-5p2g-fcmc-qvqq` (JXL/HEIF DoS loop, **High**), `GHSA-w3rx-r6r6-pgpr` (ICNS DoS loop, **High**) | Breaking change (`npm audit fix --force` downgrades `pptxgenjs` to `4.0.0`, and `image-size@2.x` changes API) | Left `pptxgenjs@4.0.1` intact to avoid breaking PPTX generation; `pdf-to-powerpoint.ts` passes locally rendered PNG data URLs only (never user-supplied JXL/HEIF/ICNS files). |

---

## 2. CSP Review & Security Headers (`next.config.ts`)
- **`Content-Security-Policy`:**
  - `default-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`.
  - `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://pagead2.googlesyndication.com`: `'unsafe-inline'` is retained for Next.js App Router static SSG hydration/theme scripts; `'wasm-unsafe-eval'` + `worker-src 'self' blob:` are required for client-side Tesseract.js WASM and Web Workers.
  - `connect-src 'self' blob: data: https://pagead2.googlesyndication.com`: blocks arbitrary external document exfiltration at the browser CSP layer.
- **Verified Live in Chrome (`156.0.8078.80`):** `/ocr-pdf` completed OCR processing under active CSP with `0` console errors and `0` page errors.
- **Regression Coverage:** `tests/seo-pwa-release.test.ts` asserts `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `object-src 'none'`, `frame-ancestors 'none'`, `worker-src 'self' blob:`, and `'wasm-unsafe-eval'`.

---

## 3. PWA Offline Reliability Investigation (`public/sw.js`)
- **Pre-cache & Activation (Chrome CDP Verified):**
  - `navigator.serviceWorker.ready` resolved with `activeState: "activated"` and `hasController: true` (`self.clients.claim()` active before and after `Page.reload()`).
  - `kagojkit-shell-v1` cache contained `/offline`, `/manifest.webmanifest`, `/icon.svg`, `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, `/apple-touch-icon.png`, `/pdf.worker.min.mjs`, `/`, and `/_next/static/*` assets only (`0` user blobs, `0` cross-origin entries).
- **Phase F Offline Observation Explained:**
  - In Chrome CDP, `Network.emulateNetworkConditions({ offline: true })` sent solely to the **Page** target did not fail `fetch(request)` inside the **Service Worker** target (`sw.js` fetched `/software` directly and rendered `"Software & Web App Info — KagojKit"`). True offline fallback (`caches.match("/offline")`) is verified in `public/sw.js` inspection and `tests/seo-pwa-release.test.ts`.
- **Online Recovery:** Verified `onlineRecoveryTitle: "Software & Web App Info — KagojKit"`.

---

## 4. Browser Coverage
- **Google Chrome (`156.0.8078.80`):** **PASS** (Phase E 38-route audit + Phase F/G CSP, SW cache, and `/ocr-pdf` WASM verification).
- **Microsoft Edge / Mozilla Firefox / WebKit:** **NOT RUN** (binaries not installed on this Windows host).

---

## 5. Quality Gates (After Final Code Edit)
- **`npm test`:** `35` test files passed, `230` tests passed, `0` failed, `0` skipped.
- **`npm run lint`:** `0` errors, `0` warnings.
- **`npx next typegen`:** Passed.
- **`npx tsc --noEmit`:** `0` errors.
- **`npm run build`:** `55/55` static/SSG/dynamic routes built cleanly.
- **`git diff --check`:** Passed.

---

## 6. Remaining Known Risks
- `xlsx@0.18.5` and `image-size@1.2.1` remain flagged by `npm audit --omit=dev` (3 high-severity advisories with no non-breaking upstream patch).
- First-visit offline fallback without a separate SW-target CDP offline session remains verified by SW code inspection + unit test rather than forced SW network failure.

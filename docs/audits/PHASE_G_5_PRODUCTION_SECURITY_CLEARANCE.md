# KAGOJKIT — PHASE G.5: PRODUCTION DEPENDENCY SECURITY CLEARANCE

- **Repository:** `C:\pdfnova`
- **Branch:** `rebrand/kagojkit`
- **Protected `master` / `origin/master`:** `60caf97664329ab124e58591fba21a2e9ab4eb0c` (untouched)
- **Deployment Status:** **DEPLOYMENT NOT PERFORMED**

---

## 1. Exact Production High Advisories (`npm audit --omit=dev --json`)

| # | Package & Installed Version | Dependency Path | Advisory IDs & Vulnerable Range | Severity | Upstream Fix on npm |
|---|---|---|---|---|---|
| 1 | `image-size@1.2.1` | `pptxgenjs@4.0.1 -> image-size@1.2.1` | `GHSA-5p2g-fcmc-qvqq` (`>=1.2.0 <=2.0.2`), `GHSA-w3rx-r6r6-pgpr` (`>=0.6.3 <=2.0.2`) | **High** | No non-breaking fix (`pptxgenjs@4.0.0` depends on `image-size@^1.1.1`, still vulnerable; `image-size@2.0.3` is a major breaking API change) |
| 2 | `pptxgenjs@4.0.1` | Direct (`pptxgenjs@4.0.1`) | Transitive via `image-size` (`>=4.0.1-beta.0`) | **High** | Wait for upstream `pptxgenjs` release supporting `image-size@^2.0.3` |
| 3 | `xlsx@0.18.5` | Direct (`xlsx@0.18.5`) | `GHSA-4r6h-8v6p-xvw6` (`<0.19.3`), `GHSA-5pgg-2g8v-p4x9` (`<0.20.2`) | **High** | `fixAvailable: false` on npm (`0.18.5` is the final npm registry release) |

- **Counts:**
  - `npm audit --omit=dev`: **`3` High**, **`0` Critical**
  - `npm audit` (full, including devDependencies): **`3` High**, **`0` Critical**, **`0` Moderate** (`vitest@4.1.12` eliminated all dev advisories in Phase G.4)

---

## 2. Evaluation of Alternatives & Why No Blind Downgrade / Replacement Was Forced
- **XLSX (`xlsx@0.18.5`):**
  - Modern `.xlsx` parsing in `src/lib/processors/pdf/excel-to-pdf.ts` already uses `JSZip` + XML directly (`parseXlsxWithJsZip`), bypassing `xlsx` for `.xlsx` files.
  - `xlsx@0.18.5` is retained specifically for legacy `.xls` (BIFF5/BIFF8) parsing in `excel-to-pdf.ts` and `.xlsx` export in `src/lib/pdf-to-excel.ts`; `exceljs@4.4.0` does not support legacy `.xls` BIFF workbooks.
  - **Active Mitigations:** 100% browser-local execution, `MAX_LEGACY_XLS_BYTES` (15 MB) cap before `XLSX.read`, and `FORBIDDEN_SHEET_KEYS` (`__proto__`, `constructor`, `prototype`) + `Object.prototype.hasOwnProperty` validation.
- **PptxGenJS / `image-size` (`pptxgenjs@4.0.1 -> image-size@1.2.1`):**
  - Verified `pptxgenjs@4.0.0` still depends on `image-size@^1.1.1` (also vulnerable to `GHSA-w3rx-r6r6-pgpr`), so downgrading `pptxgenjs` does not eliminate the advisory.
  - Verified `node_modules/pptxgenjs/package.json` sets `"browser": { "image-size": false }`, excluding `image-size` from browser client bundles.
  - **Active Mitigations:** `src/lib/pdf-to-powerpoint.ts` strictly validates `"data:image/png;base64,"` prefixes and positive slide dimensions before passing images to `PptxGenJS`.

---

## 3. Verification Results
- **`npm test` (`vitest@4.1.12`):** `35` test files passed, `231` tests passed (`0` failed, `0` skipped).
- **`npm run lint`:** `0` errors, `0` warnings.
- **`npx next typegen`:** Passed.
- **`npx tsc --noEmit`:** `0` errors.
- **`npm run build`:** `55/55` routes built cleanly; all `36` tools preserved.
- **`git diff --check`:** Passed.

---

## 4. Clearance Verdict
- **Production Security Clearance (`0` High / `0` Critical):** **NOT CLEARED** due to the `3` upstream npm advisories (`xlsx@0.18.5`, `pptxgenjs@4.0.1`, `image-size@1.2.1`) that have no compatible patched npm release without dropping `.xls` support or breaking `pptxgenjs`. All `3` are mitigated in-app for client-side browser usage and documented with regression tests.


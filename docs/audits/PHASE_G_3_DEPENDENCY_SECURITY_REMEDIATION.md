# KAGOJKIT — PHASE G.3: DEPENDENCY SECURITY REMEDIATION & REGRESSION VERIFICATION

- **Repository:** `C:\pdfnova`
- **Branch:** `rebrand/kagojkit`
- **Baseline HEAD:** `44e517957be64d4a9b083d7e6d4a98931f2d4088`
- **Protected `master` / `origin/master`:** `60caf97664329ab124e58591fba21a2e9ab4eb0c` (untouched)
- **Deployment Status:** **DEPLOYMENT NOT PERFORMED**

---

## 1. Initial & Final Vulnerability Inventory (`npm audit --omit=dev` & `npm audit`)

| Package | Installed | Path | Advisory IDs | Severity | Vulnerable Range | Upstream Fix |
|---|---|---|---|---|---|---|
| `xlsx` | `0.18.5` | Direct (`xlsx`) | `GHSA-4r6h-8v6p-xvw6` (Prototype Pollution), `GHSA-5pgg-2g8v-p4x9` (ReDoS) | **High** | `*` | None available on npm |
| `image-size` | `1.2.1` | `pptxgenjs@4.0.1 -> image-size@1.2.1` | `GHSA-5p2g-fcmc-qvqq` (JXL/HEIF DoS), `GHSA-w3rx-r6r6-pgpr` (ICNS DoS) | **High** | `0.6.3 - 2.0.2` | Only via breaking `pptxgenjs@4.0.0` downgrade or major `image-size@2.0.3` |
| `@vitest/mocker` *(dev only)* | `vitest@3.2.7` | `vitest -> @vitest/mocker` | `GHSA-82fw-gwwq-j7x9`, `GHSA-qxg6-89mg-rqv8` | Moderate | `<=4.1.11` | Breaking `vitest@5.1.2` |
| `tinypool` *(dev only)* | `vitest@3.2.7` | `vitest -> tinypool` | `GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr` | Critical *(dev)* | `<=2.1.1` | Breaking `vitest@5.1.2` |

- **Production Audit (`npm audit --omit=dev`):** `3` high-severity advisories (`0` critical).
- **Full Audit (`npm audit`):** `6` total advisories (`1` moderate, `3` high, `2` critical — all critical/moderate advisories are dev-only under `vitest@3.2.7`, never shipped in production browser bundles).

---

## 2. Forensic Analysis & Remediation Decisions
1. **`xlsx@0.18.5` (Mitigated — Unresolved Upstream):**
   - **Code Paths:** `src/lib/pdf-to-excel.ts` (workbook generation) and `src/lib/processors/pdf/excel-to-pdf.ts` (`parseLegacyXlsWithSheetJs` for legacy `.xls` BIFF5/BIFF8; modern `.xlsx` files are parsed natively via `JSZip` + XML without `xlsx`).
   - **Decision:** Retained `xlsx@0.18.5` (avoiding breaking legacy `.xls` support or adding heavy Node-centric dependencies like `exceljs`).
   - **Hardening Added (`src/lib/processors/pdf/excel-to-pdf.ts`):**
     - Added `MAX_LEGACY_XLS_BYTES = 15 * 1024 * 1024` (15 MB) cap before calling `XLSX.read(...)` to bound ReDoS/memory exposure.
     - Added `FORBIDDEN_SHEET_KEYS` (`__proto__`, `constructor`, `prototype`) and `Object.prototype.hasOwnProperty.call(wb.Sheets, sheetName)` guard against prototype pollution.
2. **`pptxgenjs@4.0.1` -> `image-size@1.2.1` (Mitigated — Unresolved Upstream):**
   - **Browser Isolation:** `node_modules/pptxgenjs/package.json` explicitly sets `"browser": { "image-size": false }`, so `image-size` is **never bundled into KagojKit's client-side browser code**.
   - **Decision:** Retained `pptxgenjs@4.0.1` rather than blindly forcing a breaking downgrade (`pptxgenjs@4.0.0`) or major `image-size@2.0.3` override.
   - **Hardening Added (`src/lib/pdf-to-powerpoint.ts`):** Enforced strict validation that every slide image passed to `PptxGenJS` begins with `"data:image/png;base64,"` and has positive finite dimensions (`box.w > 0 && box.h > 0`), preventing non-PNG (JXL/HEIF/ICNS) image streams from reaching `PptxGenJS`.

---

## 3. Regression Tests Added
- `tests/excel-to-pdf.test.ts`: Added regression check rejecting oversized legacy `.xls` files (> 15 MB safety limit).
- `src/lib/pdf-to-powerpoint.test.ts`: Added regression checks rejecting non-PNG (`data:image/jxl;base64,...`) image streams and zero-width slide dimensions.

---

## 4. Quality Gates & Final Audit
- **`npm test`:** `35` test files passed, `231` tests passed (`230` existing + `2` new assertions, `0` failed, `0` skipped).
- **`npm run lint`:** `0` errors, `0` warnings.
- **`npx next typegen`:** Passed.
- **`npx tsc --noEmit`:** `0` errors.
- **`npm run build`:** `55/55` routes built cleanly; all `36` tools preserved.
- **`git diff --check`:** Passed.
- **`npm audit --omit=dev`:** `3` high (`0` critical) — `xlsx` (`*`) and `image-size` (`1.2.1`) remain unresolved upstream without breaking changes.

---

## 5. Remaining Risks & Next Steps
- Legacy `.xls` files parsed in browser memory via `xlsx@0.18.5` remain exposed to upstream SheetJS BIFF quirks inside the user's own browser tab (mitigated by 15 MB limit + sheet-key validation).
- Commit and push Phase G.2/G.3 changes cleanly on `rebrand/kagojkit` only when authorized.

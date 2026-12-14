# Phase 8.1 — KagojKit Advanced PDF Tools Implementation Audit

**Project:** KagojKit (`https://kagojkit.in`)  
**Repository:** `C:\pdfnova` (branch `rebrand/kagojkit`, frozen release commit `ba736173e9b0b1fa11faa7e2b60244c36351e118`)  
**Roadmap Reference:** `docs/KAGOJKIT_MASTER_ROADMAP.md`  
**Audit Mode:** Read-only planning & architecture audit (no source edits, no dependency installs, no commits/deploys).

---

## 1. Existing PDF Tool & Reusable Component Audit

### Existing Baseline PDF Routes (11 routes)
- `/merge-pdf` (`src/lib/processors/pdf/merge-pdf.ts`)
- `/split-pdf` (`src/lib/processors/pdf/split-pdf.ts`)
- `/rotate-pdf` (`src/lib/processors/pdf/rotate-pdf.ts`)
- `/delete-pdf-pages` (`src/lib/processors/pdf/delete-pdf-pages.ts`)
- `/pdf-to-jpg` (`src/lib/processors/pdf/pdf-to-jpg.ts`)
- `/jpg-to-pdf` (`src/lib/processors/pdf/jpg-to-pdf.ts`)
- `/protect-pdf` (`src/lib/processors/pdf/protect-pdf.ts`)
- `/unlock-pdf` (`src/lib/processors/pdf/unlock-pdf.ts`)
- `/watermark-pdf` (`src/lib/processors/pdf/watermark-pdf.ts`)
- `/page-numbers` (`src/lib/processors/pdf/page-numbers.ts`)
- `/compress-pdf-kb` (`src/lib/processors/smart/compress-pdf-kb.ts`)

### Reusable Infrastructure (Avoid Duplication)
- **Shared PDF helpers (`src/lib/processors/shared/pdf.ts`):** `loadPdfDocument` (handles corrupt & encrypted errors), `savePdfBlob`, `parsePageRanges` (1-based ranges with bounds validation).
- **Shared File & Canvas helpers (`src/lib/processors/shared/files.ts`, `canvas.ts`, `errors.ts`):** `readFileAsBytes`, `createBlob`, `buildOutputFilename`, `sanitizeBaseName`, `ProcessingError`, `getErrorMessage`.
- **Browser PDF.js loader (`src/lib/processors/pdf/pdfjs.ts`):** `getPdfJs()` dynamically imports `pdfjs-dist` and pins `GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"` (already cached in `public/sw.js` for offline use).
- **Tool UI Shell & Components (`src/components/tools/`):** `ToolPageLayout`, `ToolSeoSections`, `ToolWorkspace`, `FileUploadZone`, `DownloadButton`, `ProcessingStatus`, `CorePdfWorkspaces`, `SecurityPdfWorkspaces`.
- **Installed Libraries (`package.json`):** `pdf-lib` (`^1.17.1`), `pdfjs-dist` (`^6.5.438`), `jszip` (`^3.10.2`), `jspdf` (`^4.2.1`), `@pdfsmaller/pdf-encrypt-lite` (`^1.2.0`) — **no new npm packages are needed for Phase 8**.

---

## 2. Phase 8 Feature Gap Matrix

| # | Feature | Planned / Existing Route | Classification | Notes |
|---|---|---|---|---|
| 1 | **Organize PDF** | `/organize-pdf` | **Not implemented** | Needs visual thumbnail grid (reorder, duplicate, rotate, delete across 1+ PDFs). |
| 2 | **Edit PDF** | `/edit-pdf` | **Not implemented** | Needs interactive page canvas overlay for text, highlight, shapes, freehand, and image stamps. |
| 3 | **Watermark PDF** | `/watermark-pdf` *(existing)* | **Requires enhancement** | Currently supports text watermark (diagonal/horizontal, color, opacity, scope). Needs optional tiled pattern, preset positions, and image/logo watermark. |
| 4 | **Add Page Numbers** | `/page-numbers` *(existing)* | **Requires enhancement** | Pure processor (`page-numbers.ts`) already supports `format` (`{n}`, `{total}`) and `marginPt`; workspace UI needs format template selector, margin control, and skip-first-page option. |
| 5 | **Crop PDF** | `/crop-pdf` | **Not implemented** | Needs visual crop rectangle overlay on `pdfjs-dist` preview + `pdf-lib` `setCropBox`/`setMediaBox`. |
| 6 | **Extract PDF Pages** | `/extract-pdf-pages` | **Partially implemented** | `splitPdfBytes` (`split-pdf.ts`) already extracts ranges (`range-single` / `range-separate`), but lacks visual thumbnail selection and a dedicated `/extract-pdf-pages` route. |
| 7 | **Delete PDF Pages** | `/delete-pdf-pages` *(existing)* | **Already implemented and verified** | Works end-to-end with `deletePdfPagesBytes` + unit tests + Playwright smoke; preserve intact. |
| 8 | **Compare PDF** | `/compare-pdf` | **Not implemented** | Needs dual-PDF `pdfjs-dist` page rendering, Canvas pixel-diff overlay, and text-diff summary. |
| 9 | **Repair PDF** | `/repair-pdf` | **Not implemented** | Needs best-effort `pdf-lib` structural re-serialization + `pdfjs-dist` raster-rebuild fallback. |
| 10 | **Sign PDF** | `/sign-pdf` | **Not implemented** | Needs Canvas signature pad (draw/type/upload) + placement overlay + `pdf-lib` PNG embedding. |

---

## 3. Implementation Design (Missing & Incomplete Features)

### Shared Phase 8 Reusable Component to Build First
- **`PdfThumbnailGrid` (`src/components/tools/shared/PdfThumbnailGrid.tsx`):** Lazy-renders page thumbnails via `getPdfJs()` at low scale (`~0.35`), revokes/cleans Canvas resources on unmount, caps concurrent page renders, and supports click-selection, reordering, and rotation badges. Reused by **Organize PDF**, **Extract PDF Pages**, **Crop PDF**, **Edit PDF**, and **Sign PDF**.

### Per-Feature Technical Design

1. **Organize PDF (`/organize-pdf`)**
   - **UI Layout:** Multi-PDF `FileUploadZone` → `PdfThumbnailGrid` with per-page rotate (`90°`), duplicate, delete, move left/right (keyboard + pointer) → `DownloadButton`.
   - **Architecture:** `organizePdfBytes(sources[], pagePlan[])` in `src/lib/processors/pdf/organize-pdf.ts` using `PDFDocument.create()` + `copyPages()` + `setRotation()`.
   - **Libraries & Offline:** `pdf-lib`, `pdfjs-dist` (100% offline via `/pdf.worker.min.mjs`).
   - **File Size & Errors:** Warn on >50 MB or >100 pages; lazy thumbnail rendering via `IntersectionObserver`; reject empty output or encrypted PDFs via `loadPdfDocument`.
   - **Tests:** Unit tests for reorder/duplicate/rotate/multi-doc index mapping; Playwright test reordering a 3-page synthetic PDF and downloading output.

2. **Watermark PDF Enhancement (`/watermark-pdf`)**
   - **UI Layout:** Preserve existing text controls; add mode toggle (`Text` / `Image`), `Tiled Diagonal` placement option, and corner presets.
   - **Architecture:** Extend `WatermarkPdfOptions` in `src/lib/processors/pdf/watermark-pdf.ts` backward-compatibly (`mode?: "text" | "image"`, `tiled?: boolean`, `imageBytes?: Uint8Array`, `imageMime?: "image/png" | "image/jpeg"`).
   - **Libraries & Offline:** `pdf-lib` (`embedPng`/`embedJpg`). Full offline.
   - **File Size & Errors:** Validate image MIME and non-zero dimensions; preserve existing text-only defaults.
   - **Tests:** Existing text watermark tests + tiled/image unit tests; Playwright regression on `/watermark-pdf`.

3. **Add Page Numbers Enhancement (`/page-numbers`)**
   - **UI Layout:** Preserve existing controls in `CorePdfWorkspaces.tsx`; expose format preset selector (`{n}`, `Page {n} of {total}`, `{n}/{total}`), `marginPt` input, and `skipFirstPage` toggle.
   - **Architecture:** Pure processor `addPageNumbersBytes` already supports `format` and `marginPt`; add optional `skipFirstPage?: boolean` cleanly.
   - **Libraries & Offline:** `pdf-lib`. Full offline.
   - **Tests:** Unit tests for `skipFirstPage` + `{n} of {total}` formatting; Playwright regression on `/page-numbers`.

4. **Crop PDF (`/crop-pdf`)**
   - **UI Layout:** Single-PDF upload → interactive page preview with draggable normalized crop box + numeric margin inputs (`top`, `right`, `bottom`, `left` in pt/mm) + scope (`all` / `selected` pages) → `DownloadButton`.
   - **Architecture:** `cropPdfBytes(bytes, filename, { box, scope, pageRange })` in `src/lib/processors/pdf/crop-pdf.ts` converting normalized `[0..1]` box to PDF points and applying `page.setCropBox(x, y, w, h)` while accounting for `page.getRotation()`.
   - **Libraries & Offline:** `pdfjs-dist` + `pdf-lib`. Full offline.
   - **File Size & Errors:** Enforce minimum crop dimensions (`>= 10 pt`) and clamp inside `MediaBox`.
   - **Tests:** Unit tests for coordinate clamping and rotated page crop-box math; Playwright crop & download test.

5. **Extract PDF Pages (`/extract-pdf-pages`)**
   - **UI Layout:** Single-PDF upload → `PdfThumbnailGrid` (click pages to toggle selection, synced with `parsePageRanges` text input) + export mode (`Single PDF` vs `ZIP of individual PDFs`) → `DownloadButton`.
   - **Architecture:** Reuse `splitPdfBytes` (`src/lib/processors/pdf/split-pdf.ts`) with `range-single` / `range-separate` modes.
   - **Libraries & Offline:** `pdf-lib`, `jszip`, `pdfjs-dist`. Full offline.
   - **Tests:** Existing `splitPdfBytes` unit tests + thumbnail selection sync test; Playwright single-PDF and ZIP extraction test.

6. **Edit PDF (`/edit-pdf`)**
   - **UI Layout:** Single-PDF upload → page selector sidebar + main Canvas workspace with toolbar (`Select`, `Text`, `Highlight`, `Rectangle`, `Draw`, `Image Stamp`, `Undo/Delete`) + property inspector (color, font size, stroke width) → `DownloadButton`.
   - **Architecture:** Store annotations as normalized `[0..1]` page-relative vector objects in React state; `editPdfBytes(bytes, filename, annotations[])` in `src/lib/processors/pdf/edit-pdf.ts` renders annotations into `pdf-lib` (`drawText`, `drawRectangle`, `drawSvgPath` / `drawLine`, `embedPng`).
   - **Libraries & Offline:** `pdfjs-dist` + `pdf-lib`. Full offline.
   - **File Size & Errors:** Cap image stamp size; render only active page at `1.5x` scale to bound memory.
   - **Tests:** Unit tests for normalized-to-PDF-point coordinate mapping and annotation serialization; Playwright text/shape placement & download test.

7. **Sign PDF (`/sign-pdf`)**
   - **UI Layout:** Single-PDF upload → Signature Creator modal/panel (`Draw` pad, `Type` styled text-to-canvas, `Upload` PNG/JPG with optional white-background removal) → page preview click/drag placement + resize → `DownloadButton`.
   - **Architecture:** Capture signature as transparent PNG `Uint8Array`; `signPdfBytes(bytes, filename, placements[])` embeds PNG via `pdf-lib` `embedPng()`. Display clear note that visual signatures do not add a cryptographic CA digital certificate.
   - **Libraries & Offline:** HTML5 Canvas + `pdf-lib` + `pdfjs-dist`. Full offline.
   - **Tests:** Unit tests for signature placement clamping and valid PDF output; Playwright draw-and-place smoke test.

8. **Compare PDF (`/compare-pdf`)**
   - **UI Layout:** Dual `FileUploadZone` (Original PDF vs Revised PDF) → page pair navigator + view mode (`Side-by-Side`, `Visual Diff Overlay`, `Text Diff`) → optional diff summary download.
   - **Architecture:** Render matching page pairs at equal DPI via `pdfjs-dist` onto offscreen Canvases, compute pixel difference percentage & highlight changed pixels in red/magenta, and compare `page.getTextContent()` line items.
   - **Libraries & Offline:** `pdfjs-dist` + HTML5 Canvas. Full offline.
   - **File Size & Errors:** Cap comparison rendering DPI (`~1.25x`) and handle unequal page counts gracefully.
   - **Tests:** Unit tests for pixel-diff ratio calculation and text-diff helper; Playwright comparison test with two distinct synthetic PDFs.

9. **Repair PDF (`/repair-pdf`)**
   - **UI Layout:** Single-PDF upload → automatic structural check → recovery mode (`Structural Re-save` or `Raster Page Rebuild` fallback) + clear status log → `DownloadButton`.
   - **Architecture:** `repairPdfBytes(bytes, filename)` attempts `PDFDocument.load(bytes, { ignoreEncryption: false, throwOnInvalidObject: false })` and re-saves; if `pdf-lib` fails (non-encryption structural error), falls back in browser to `pdfjs-dist` page rendering → Canvas → new `PDFDocument` (`embedJpg`).
   - **Libraries & Offline:** `pdf-lib` + `pdfjs-dist`. Full offline.
   - **File Size & Errors:** Explicitly reject encrypted/non-PDF files with clear messaging; never silently return an empty PDF.
   - **Tests:** Unit tests for valid/recoverable PDFs and non-PDF rejection; Playwright smoke test.

---

## 4. Finalized Development Order & Dependencies

1. **Shared `PdfThumbnailGrid` + `Organize PDF` (`/organize-pdf`)** — establishes reusable lazy thumbnail rendering used by subsequent tools.
2. **Watermark PDF Enhancement (`/watermark-pdf`)** — low-risk backward-compatible extension of `watermark-pdf.ts`.
3. **Page Numbers Enhancement (`/page-numbers`)** — low-risk UI exposure of existing `page-numbers.ts` options + `skipFirstPage`.
4. **Crop PDF (`/crop-pdf`)** — builds single-page interactive overlay pattern on `pdfjs-dist`.
5. **Extract PDF Pages (`/extract-pdf-pages`)** — reuses `PdfThumbnailGrid` + existing `splitPdfBytes`.
6. **Edit PDF (`/edit-pdf`)** — builds full multi-tool annotation overlay on the single-page canvas pattern.
7. **Sign PDF (`/sign-pdf`)** — reuses annotation placement & `embedPng` pattern from Edit/Watermark.
8. **Compare PDF (`/compare-pdf`)** — standalone dual-PDF `pdfjs-dist` canvas/text comparison.
9. **Repair PDF (`/repair-pdf`)** — standalone structural + raster recovery processor.

---

## 5. Privacy & Security Requirements (Mandatory for All Phase 8 Work)
- **100% Client-Side Execution:** All PDF parsing, rendering, cropping, signing, comparing, and repairing runs in browser memory.
- **Zero Server Uploads / Zero External APIs:** No new `/api/` routes, no `"use server"` actions, and zero external requests during file processing.
- **Preserve Existing Tools & Release Freeze:** Existing 18 tools, `master` branch (`60caf97`), and `PDFNova` production remain untouched.
- **PWA & Memory Hygiene:** Continue excluding `blob:` URLs from `public/sw.js` and revoking temporary Blob URLs on reset/unmount.

---

## 6. Phase 8 Completion Acceptance Criteria
- Every new route registered in `src/config/tools.ts`, `src/config/tool-faqs.ts`, `src/app/sitemap.ts`, and `src/lib/seo.ts` (unique title, description, canonical, Open Graph image, JSON-LD).
- Vitest unit tests (`npm test`), ESLint (`npm run lint`), TypeScript (`npx tsc --noEmit`), Next.js production build (`npm run build`), and `git diff --check` pass with `0` errors.
- Playwright browser tests verify desktop (`1280x800`) and mobile (`390x844`) layouts, synthetic PDF processing, local Blob downloads, and `0` upload/external network requests.


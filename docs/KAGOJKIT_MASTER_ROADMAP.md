# KagojKit Master Development Roadmap (Phases 8–14)

**Project:** KagojKit (`https://kagojkit.in`)  
**Repository:** `C:\pdfnova` (branch `rebrand/kagojkit`, baseline commit `ba736173e9b0b1fa11faa7e2b60244c36351e118`)  
**Baseline Status:** Phases 1–7 Complete & Release-Frozen (18 active tools, Document Studio, Help/Tutorials/Software/Donate/About/Contact/Privacy/Terms, PWA shell, SEO, AdSense & Donation safety frameworks).

---

## 1. Architecture & Privacy Requirements

All future phases (8–14) **must** adhere to KagojKit's core technical and privacy invariants:

- **100% Client-Side Processing:** Every PDF, image, OCR, and document operation executes locally in browser memory (JavaScript, HTML5 Canvas, Web Workers, WebAssembly).
- **Zero Server-Side File Uploads:** No API routes, server actions, or external endpoints may receive user files, filenames, or Blob payloads.
- **No External File-Processing APIs:** Zero third-party cloud conversion or OCR APIs. All libraries must bundle and run locally in the browser.
- **Core Stack:** Next.js App Router (`16.5.0`), TypeScript (`^5`), Tailwind CSS (`4.3.3`), React (`19.3.1`), Vitest (`3.2.7`), and Playwright browser verification.
- **Baseline Installed Processing Libraries:** `pdf-lib`, `pdfjs-dist`, `@pdfsmaller/pdf-encrypt-lite`, `jspdf`, `jszip`, `heic2any`.
- **Preserve Completed Baseline (Phases 1–7):** Do not rebuild existing working tools; extend or enhance only where explicitly scoped by a future phase.

---

## 2. Phase Management Protocol

Every phase from **Phase 8** through **Phase 14** must strictly follow this 6-step gate sequence:

1. **Implementation:** Build scoped tools/features using modular pure processors in `src/lib/processors/` and reusable workspace UIs.
2. **Unit Testing:** Add deterministic Vitest tests covering happy paths, invalid inputs, and boundary conditions (`npm test`).
3. **Browser Testing:** Verify desktop (`1280x800`) and mobile (`390x844`) rendering, synthetic file processing, local Blob download, and zero console/page errors via Playwright.
4. **Security & Privacy Audit:** Verify zero file-upload requests, zero external processing calls, safe Blob URL cleanup, and `npm run lint` / `npx tsc --noEmit` / `npm run build`.
5. **Documentation:** Update tool registry (`src/config/tools.ts`), FAQs, Help/Tutorials, and sitemap metadata.
6. **Completion Report:** Produce a phase sign-off report before authorizing the next phase.

> **Gate Rule:** Never start the next phase before the current phase is completed, tested, and verified.

---

## 3. Existing Baseline (Phases 1–7 — Do Not Rebuild)

- **PDF Tools (10):** `/merge-pdf`, `/split-pdf`, `/rotate-pdf`, `/delete-pdf-pages`, `/pdf-to-jpg`, `/jpg-to-pdf`, `/protect-pdf`, `/unlock-pdf`, `/watermark-pdf`, `/page-numbers`, `/compress-pdf-kb` (11 PDF routes total).
- **Image Tools (3):** `/resize-image-kb`, `/image-converter`, `/webp-heic-converter`.
- **Smart & Exam Tools (4):** `/photo-signature-maker`, `/id-card-combiner`, `/passport-photo-sheet`, `/exam-photo-maker`.
- **Studio & Platform Pages:** `/document-studio`, `/help`, `/tutorials`, `/software`, `/donate`, `/about`, `/contact`, `/privacy`, `/terms`.

---

## PHASE 8 — Advanced PDF Tools

> Note: `/watermark-pdf`, `/page-numbers`, and `/delete-pdf-pages` already exist in the baseline; Phase 8 preserves them and adds net-new advanced PDF tools (or non-breaking enhancements where noted).

### 8.1 Organize PDF
- **Planned route:** `/organize-pdf`
- **Feature description:** Visual thumbnail grid to reorder, duplicate, rotate, and delete pages across one or more PDFs before exporting a single PDF.
- **Recommended client-side library:** `pdfjs-dist` (thumbnails) + `pdf-lib` (page assembly).
- **Offline compatibility:** Full (static bundle + cached `pdf.worker.min.mjs`).
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Drag/button reorder updates page sequence accurately; supports multi-file page import; produces valid downloadable PDF with zero server requests.
- **Required tests:** Unit tests for page-order index mapping and multi-document copy; Playwright test reordering a 3-page synthetic PDF and downloading output.

### 8.2 Edit PDF
- **Planned route:** `/edit-pdf`
- **Feature description:** Client-side PDF annotation and overlay editor supporting text boxes, highlights, shapes, freehand ink, and image stamps on rendered PDF pages.
- **Recommended client-side library:** `pdfjs-dist` + HTML5 Canvas overlay + `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** High.
- **Acceptance criteria:** Users can place text/image annotations at accurate normalized coordinates across pages and flatten/save into a valid PDF.
- **Required tests:** Unit tests for coordinate-space conversion (Canvas viewport ↔ PDF points); Playwright test adding text annotation and verifying PDF download.

### 8.3 Watermark PDF *(Baseline Enhancement)*
- **Planned route:** `/watermark-pdf` *(existing route)*
- **Feature description:** Preserve existing text watermark workflow while optionally adding image/logo watermark, opacity presets, and tiled diagonal patterns.
- **Recommended client-side library:** `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Existing text watermark behavior remains 100% backward-compatible; optional tiled/image options export valid PDFs.
- **Required tests:** Existing watermark unit tests + new tiled/opacity unit cases; Playwright regression on `/watermark-pdf`.

### 8.4 Add Page Numbers *(Baseline Enhancement)*
- **Planned route:** `/page-numbers` *(existing route)*
- **Feature description:** Preserve existing numbering tool while adding custom prefix/suffix templates (e.g., `Page {n} of {total}`), starting offset, and margin controls.
- **Recommended client-side library:** `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Existing numbering output stays intact; custom templates render cleanly without clipping page content.
- **Required tests:** Unit tests for label formatting and skip-first-page offset; Playwright smoke test.

### 8.5 Crop PDF
- **Planned route:** `/crop-pdf`
- **Feature description:** Interactive crop box selector to trim margins (`CropBox` / `MediaBox`) on all pages or selected page ranges.
- **Recommended client-side library:** `pdfjs-dist` (preview) + `pdf-lib` (`setCropBox` / `setMediaBox`).
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Normalized crop rectangle maps accurately to PDF user-space coordinates across rotated and unrotated pages.
- **Required tests:** Unit tests for crop-box coordinate clamping and rotation handling; Playwright test cropping a synthetic PDF.

### 8.6 Extract Pages
- **Planned route:** `/extract-pdf-pages`
- **Feature description:** Select specific pages or ranges from a PDF and export either a combined PDF of extracted pages or individual single-page PDFs in a ZIP.
- **Recommended client-side library:** `pdf-lib` + `jszip`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Accurate page range parsing; supports single-PDF or ZIP-of-PDFs export without modifying the source file.
- **Required tests:** Unit tests for `parsePageRanges` and single/ZIP output generation; Playwright download test.

### 8.7 Delete Pages *(Baseline Preserved)*
- **Planned route:** `/delete-pdf-pages` *(existing route)*
- **Feature description:** Already implemented baseline tool; preserve existing functionality and optionally add thumbnail preview selection.
- **Recommended client-side library:** `pdf-lib` (+ optional `pdfjs-dist` thumbnails).
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Deleting a subset of pages succeeds; attempting to delete all pages shows a clear validation error.
- **Required tests:** Existing `deletePdfPagesBytes` unit tests + Playwright regression.

### 8.8 Compare PDF
- **Planned route:** `/compare-pdf`
- **Feature description:** Side-by-side and visual pixel-diff comparison of two PDFs page by page using Canvas rendering, plus extracted text diff summary.
- **Recommended client-side library:** `pdfjs-dist` + HTML5 Canvas diffing.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Highlights visual differences per page pair in the browser without uploading either document.
- **Required tests:** Unit tests for pixel-diff threshold calculation and page-count mismatch handling; Playwright test comparing two synthetic PDFs.

### 8.9 Repair PDF
- **Planned route:** `/repair-pdf`
- **Feature description:** Best-effort client-side PDF structural recovery by re-parsing and re-serializing xref/streams, or raster-rebuilding unreadable pages when structural parsing fails.
- **Recommended client-side library:** `pdf-lib` (`ignoreEncryption` / re-save) + `pdfjs-dist` fallback raster rebuild.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Clearly distinguishes structural re-serialization from raster fallback and reports unrecoverable/encrypted files gracefully.
- **Required tests:** Unit tests with malformed/recoverable PDF fixtures and invalid non-PDF rejection; Playwright smoke test.

### 8.10 Sign PDF
- **Planned route:** `/sign-pdf`
- **Feature description:** Draw (mouse/touch), type, or upload a signature image (with optional transparent background cleanup) and place it onto PDF pages.
- **Recommended client-side library:** HTML5 Canvas signature pad + `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Smooth touch/mouse signature capture, resize/drag placement, and clean visual embedding in exported PDF (explicitly disclosed as visual signature, not cryptographic CA digital certificate).
- **Required tests:** Unit tests for signature PNG embedding and placement bounds; Playwright test placing a signature and downloading PDF.

---

## PHASE 9 — PDF Conversion

### 9.1 PDF to Word
- **Planned route:** `/pdf-to-word`
- **Feature description:** Client-side text and basic layout extraction from PDFs into downloadable `.docx` documents (with transparent disclosure for scanned/image-only PDFs).
- **Recommended client-side library:** `pdfjs-dist` (text/position extraction) + `docx` (browser `.docx` builder).
- **Offline compatibility:** Full.
- **Implementation complexity:** High.
- **Acceptance criteria:** Extracts multi-page paragraphs into a valid `.docx` file; warns when a PDF is scanned/image-only and suggests OCR.
- **Required tests:** Unit tests for text-line grouping and `.docx` Blob generation; Playwright download test.

### 9.2 Word to PDF
- **Planned route:** `/word-to-pdf`
- **Feature description:** Convert `.docx` documents to PDF locally in the browser by rendering structured HTML/CSS and printing/paginating to PDF.
- **Recommended client-side library:** `mammoth` (`.docx` → HTML) + `jspdf` / `html2canvas` or structured Canvas pagination.
- **Offline compatibility:** Full.
- **Implementation complexity:** High.
- **Acceptance criteria:** Renders headings, lists, and tables from `.docx` into multi-page PDF without server round-trips; rejects legacy binary `.doc` with clear guidance.
- **Required tests:** Unit tests for `.docx` validation and HTML sanitization; Playwright conversion smoke test.

### 9.3 Excel to PDF
- **Planned route:** `/excel-to-pdf`
- **Feature description:** Convert `.xlsx` / `.csv` spreadsheets into clean tabular PDF pages with sheet selection and landscape/portrait auto-fit.
- **Recommended client-side library:** `xlsx` (SheetJS) or `read-excel-file` + `jspdf` (`jspdf-autotable`).
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Supports multi-sheet workbooks and `.csv`, fits columns cleanly on A4/Letter, and downloads valid PDF.
- **Required tests:** Unit tests for CSV/sheet table extraction and column-width layout; Playwright smoke test.

### 9.4 PPT to PDF
- **Planned route:** `/ppt-to-pdf`
- **Feature description:** Client-side `.pptx` slide text/image parser and renderer to multi-page landscape PDF slides.
- **Recommended client-side library:** `jszip` (OOXML slide XML/media extraction) + `jspdf` / HTML5 Canvas.
- **Offline compatibility:** Full.
- **Implementation complexity:** High.
- **Acceptance criteria:** Extracts slide order, embedded images, and primary text blocks into 16:9 or 4:3 PDF pages with clear disclosure of complex animation/SmartArt limits.
- **Required tests:** Unit tests for PPTX slide XML ordering and invalid archive rejection; Playwright smoke test.

### 9.5 HTML to PDF
- **Planned route:** `/html-to-pdf`
- **Feature description:** Convert pasted sanitized HTML snippets or uploaded `.html` files into paginated A4/Letter PDFs locally in a sandboxed container.
- **Recommended client-side library:** `dompurify` (strict sanitization) + `jspdf` / Canvas renderer.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Strips `<script>` and event handlers before rendering; supports page-size and margin selection.
- **Required tests:** Security unit tests verifying XSS/script stripping; Playwright PDF export test.

### 9.6 OCR PDF
- **Planned route:** `/ocr-pdf`
- **Feature description:** Extract editable text (English, Bengali, Hindi, etc.) from scanned PDFs and images locally using WebAssembly OCR.
- **Recommended client-side library:** `pdfjs-dist` + `tesseract.js` (with Web Worker).
- **Offline compatibility:** Partial offline (requires traineddata language packs; works fully offline once cached or bundled).
- **Implementation complexity:** High.
- **Acceptance criteria:** Displays per-page progress, extracts text to `.txt` or clipboard, and handles Web Worker cancellation cleanly.
- **Required tests:** Unit tests for OCR worker lifecycle and language-pack validation; Playwright smoke test with synthetic high-contrast text image.

### 9.7 Searchable PDF
- **Planned route:** `/searchable-pdf`
- **Feature description:** Run client-side OCR on scanned PDFs and embed an invisible selectable text layer behind the original page image.
- **Recommended client-side library:** `pdfjs-dist` + `tesseract.js` + `pdf-lib` (invisible text layer `renderMode` / `opacity: 0`).
- **Offline compatibility:** Partial offline (depends on cached OCR traineddata).
- **Implementation complexity:** High.
- **Acceptance criteria:** Output PDF preserves original scan appearance while allowing text selection and Ctrl+F search.
- **Required tests:** Unit tests for bounding-box coordinate mapping from Tesseract to `pdf-lib`; Playwright verification of output PDF size and download.

---

## PHASE 10 — Security & Compression

### 10.1 Unlock PDF *(Baseline Preserved / Enhanced)*
- **Planned route:** `/unlock-pdf` *(existing route)*
- **Feature description:** Preserve existing authorized-password PDF unlocking; improve password prompt UX and preserve vector pages where supported.
- **Recommended client-side library:** `pdfjs-dist` + `pdf-lib` / `@pdfsmaller/pdf-encrypt-lite`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Unlocks user-authorized password-protected PDFs; clearly displays wrong-password errors without crashing.
- **Required tests:** Unit tests for wrong-password error handling and legal authorization notice; Playwright regression.

### 10.2 Advanced Protect PDF
- **Planned route:** `/protect-pdf` *(existing route enhanced)*
- **Feature description:** Extend password protection with separate user (open) and owner (permissions) passwords, plus print/copy/modify permission flags.
- **Recommended client-side library:** `@pdfsmaller/pdf-encrypt-lite` + `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Enforces password strength feedback, owner/user password distinction, and exports encrypted PDF locally.
- **Required tests:** Unit tests verifying encrypted output bytes and permission flag inputs; Playwright test.

### 10.3 Smart Compression
- **Planned route:** `/compress-pdf` *(or integrated preset mode in `/compress-pdf-kb`)*
- **Feature description:** One-click compression presets (Low / Recommended / Extreme) balancing image downsampling DPI and JPEG quality against readability.
- **Recommended client-side library:** `pdfjs-dist` + HTML5 Canvas + `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Displays before/after file size and percentage reduction; warns if output would exceed input size.
- **Required tests:** Unit tests for preset DPI/quality mapping and size comparison; Playwright test.

### 10.4 Exact KB/MB Compression *(Baseline Preserved / Enhanced)*
- **Planned route:** `/compress-pdf-kb` *(existing route)*
- **Feature description:** Preserve existing binary-search target KB PDF compressor; add MB unit toggle and multi-page quality floor warnings.
- **Recommended client-side library:** `pdfjs-dist` + HTML5 Canvas + `pdf-lib`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Hits target KB/MB where mathematically feasible via iterative quality/scale search and explains floor limits clearly.
- **Required tests:** Existing compression unit tests + MB unit conversion tests; Playwright regression.

### 10.5 Batch PDF Processing
- **Planned route:** `/batch-pdf`
- **Feature description:** Apply a single operation (compress, rotate, watermark, page numbers, or protect) across multiple PDFs simultaneously with a ZIP download.
- **Recommended client-side library:** Existing pure PDF processors + `jszip`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Processes files sequentially or with bounded concurrency to prevent mobile OOM, reports per-file status, and bundles outputs into one ZIP.
- **Required tests:** Unit tests for per-file error isolation (one bad file does not abort the batch) and ZIP naming; Playwright multi-file batch test.

---

## PHASE 11 — Image Utilities

### 11.1 Image Compressor
- **Planned route:** `/compress-image`
- **Feature description:** Visual quality slider and target-size image compressor for JPG, PNG, and WebP with live side-by-side size/preview comparison.
- **Recommended client-side library:** HTML5 Canvas (`toBlob`) / `browser-image-compression` (Web Worker).
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Shows original vs compressed byte size and dimensions; preserves aspect ratio.
- **Required tests:** Unit tests for quality clamping and output MIME handling; Playwright test.

### 11.2 Image Resizer *(Baseline Preserved / Dimension Mode)*
- **Planned route:** `/resize-image-kb` *(existing route)* + optional pixel/percentage resize mode.
- **Feature description:** Preserve existing KB target resizer while supporting exact pixel (`width × height`), percentage, and aspect-ratio lock modes.
- **Recommended client-side library:** HTML5 Canvas + existing `src/lib/processors/image/` helpers.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Resizes accurately to target dimensions or KB without distorting aspect ratio when locked.
- **Required tests:** Unit tests for aspect-ratio math and KB binary search; Playwright regression.

### 11.3 Image Cropper
- **Planned route:** `/crop-image`
- **Feature description:** Interactive drag-and-resize image cropper with freeform and preset aspect ratios (`1:1`, `4:3`, `16:9`, `35×45 mm`, signature ratios) plus rotation/flip.
- **Recommended client-side library:** HTML5 Canvas (`computePixelCropRect` reuse) + React pointer controls.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Keyboard/touch/mouse accessible crop handles; exports cropped PNG/JPG/WebP cleanly.
- **Required tests:** Existing `computePixelCropRect` unit tests + aspect-ratio clamping tests; Playwright crop & download test.

### 11.4 Image Format Converter *(Baseline Preserved)*
- **Planned route:** `/image-converter` *(existing route)*
- **Feature description:** Preserve existing JPG/PNG/WebP conversion workspace and ensure consistent metadata/UI parity.
- **Recommended client-side library:** HTML5 Canvas.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Converts between JPG, PNG, and WebP cleanly in browser memory.
- **Required tests:** Existing Playwright & unit tests.

### 11.5 Bulk Image Converter *(Baseline Preserved / Extended)*
- **Planned route:** `/webp-heic-converter` *(existing route)* + multi-format bulk support.
- **Feature description:** Preserve existing WebP/HEIC batch-to-ZIP converter and optionally generalize bulk conversion for JPG/PNG/WebP/HEIC/AVIF.
- **Recommended client-side library:** `heic2any` + HTML5 Canvas + `jszip`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Batch converts multiple images locally, isolates per-file errors, and downloads a single ZIP archive.
- **Required tests:** Existing `tests/webp-heic-batch.test.ts` + Playwright batch test.

---

## PHASE 12 — Indian Exam & Document Studio

> Note: `/exam-photo-maker`, `/photo-signature-maker`, `/passport-photo-sheet`, `/id-card-combiner`, and `/document-studio` already exist in the baseline. Phase 12 enhances them with Indian exam/government presets without breaking existing behavior.

### 12.1 Exam Photo Maker *(Baseline Enhanced)*
- **Planned route:** `/exam-photo-maker` *(existing route)*
- **Feature description:** Enhance with one-click presets for UPSC, SSC, IBPS, RRB, NEET, JEE, and state PSC pixel/KB limits.
- **Recommended client-side library:** HTML5 Canvas.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Presets enforce exact pixel dimensions and KB ceiling reliably.
- **Required tests:** Unit tests for each exam preset's dimension/KB bounds; Playwright regression.

### 12.2 Name & Date Strip
- **Planned route:** `/photo-name-date` *(or integrated toggle inside `/exam-photo-maker`)*
- **Feature description:** Automatically add a clean white bottom strip with candidate Name and Date of Photograph (`DOP`) onto exam photos per Indian exam rules.
- **Recommended client-side library:** HTML5 Canvas text/box composition.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Text auto-scales to remain legible inside standard exam photo dimensions while still meeting KB target limits.
- **Required tests:** Unit tests for strip height/font scaling and date formatting; Playwright smoke test.

### 12.3 Signature Resizer *(Baseline Enhanced)*
- **Planned route:** `/photo-signature-maker` *(existing route)*
- **Feature description:** Add dedicated signature-only ink contrast cleanup (whitening paper background) and `140×60` / `150×50` / `10–20 KB` presets.
- **Recommended client-side library:** HTML5 Canvas pixel thresholding.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Enhances ink legibility on photographed paper signatures and meets strict 10–20 KB exam limits.
- **Required tests:** Unit tests for background threshold cleanup and KB sizing; Playwright regression.

### 12.4 Passport Photo Sheet *(Baseline Enhanced)*
- **Planned route:** `/passport-photo-sheet` *(existing route)*
- **Feature description:** Preserve existing A4 sheet generator; add optional cut-line guides, 4×6 inch photo paper size, and Indian/US/Schengen size presets.
- **Recommended client-side library:** HTML5 Canvas + `pdf-lib` (`computePassportSheetGrid` reuse).
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Accurate millimeter-to-point grid layout with zero image clipping.
- **Required tests:** Existing `computePassportSheetGrid` unit tests + new paper-size cases; Playwright regression.

### 12.5 ID Card Combiner *(Baseline Enhanced)*
- **Planned route:** `/id-card-combiner` *(existing route)*
- **Feature description:** Preserve front+back A4 combiner for Aadhaar, PAN, Voter ID, and Driving License; add optional perspective-crop shortcut before combining.
- **Recommended client-side library:** HTML5 Canvas + `pdf-lib` (`computeIdCardPlacement` reuse).
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Combines front and back scans onto A4 portrait/landscape cleanly with zero uploads.
- **Required tests:** Existing `computeIdCardPlacement` unit tests; Playwright regression.

### 12.6 A4 Document Maker *(Baseline Document Studio)*
- **Planned route:** `/document-studio` *(existing route)*
- **Feature description:** Preserve Document Studio multi-page scan, perspective crop, enhance, and A4/A3/A5 PDF export; add saved print/export presets.
- **Recommended client-side library:** `pdf-lib`, `pdfjs-dist`, `jszip`, HTML5 Canvas.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Existing Document Studio workflows remain intact and offline-capable.
- **Required tests:** Existing `tests/studio.test.ts` + Playwright Document Studio smoke test.

### 12.7 Government Form Presets
- **Planned route:** `/govt-form-presets` *(or centralized preset directory linking to tools)*
- **Feature description:** Searchable directory of Indian portal document requirements (Passport Seva, DigiLocker/PAN, UPSC, SSC, EPFO, Scholarship portals) that deep-link into preconfigured KagojKit tools.
- **Recommended client-side library:** Static TypeScript preset registry (`src/config/`).
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Every preset links cleanly to the corresponding tool with prefilled dimensions/KB parameters and clear accuracy disclaimers.
- **Required tests:** Unit tests validating all preset target routes and numeric bounds; Playwright link-integrity test.

---

## PHASE 13 — Batch & Productivity

### 13.1 Multi-file Processing & Processing Queue
- **Planned route:** Shared workspace infrastructure (`src/components/tools/`, `src/lib/queue/`)
- **Feature description:** Unified client-side job queue with sequential/concurrency-limited execution, per-file progress bar, cancel/retry controls, and OOM protection.
- **Recommended client-side library:** Native TypeScript async queue + Web Workers.
- **Offline compatibility:** Full.
- **Implementation complexity:** Medium.
- **Acceptance criteria:** Cancelling or failing one item cleanly revokes its Blob URLs and leaves remaining queue items intact.
- **Required tests:** Unit tests for queue concurrency, cancellation, and error isolation.

### 13.2 ZIP Downloads
- **Planned route:** Shared export helper (`src/lib/processors/shared/`)
- **Feature description:** Standardized multi-output ZIP bundler with deterministic filenames and duplicate-name collision handling.
- **Recommended client-side library:** `jszip`.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Duplicate input filenames receive unique suffixes inside the ZIP; archive opens cleanly across OS extractors.
- **Required tests:** Unit tests for filename deduplication and valid ZIP header generation.

### 13.3 File Preview
- **Planned route:** Shared UI component (`src/components/tools/`)
- **Feature description:** Lightweight in-browser modal/inline preview for PDF pages and processed images before downloading, with automatic `URL.revokeObjectURL` cleanup.
- **Recommended client-side library:** `pdfjs-dist` + HTML5 Canvas + Blob URL lifecycle hooks.
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Zero Blob URL memory leaks on unmount/reset; responsive on mobile viewports.
- **Required tests:** Unit/component tests for Blob URL revocation on reset/unmount.

### 13.4 Local Download History & Clear Temporary Data
- **Planned route:** Shared client-side session state (optional IndexedDB/in-memory session list, disabled or opt-in for sensitive docs)
- **Feature description:** Session-scoped list of generated outputs with one-click **Clear Temporary Data** button to revoke all Blob URLs and purge temporary browser state immediately.
- **Recommended client-side library:** Browser `URL.revokeObjectURL`, `sessionStorage` / IndexedDB (strictly local, never synced).
- **Offline compatibility:** Full.
- **Implementation complexity:** Low.
- **Acceptance criteria:** Clicking **Clear Temporary Data** immediately clears all in-memory/temporary session records and revokes active Blob URLs.
- **Required tests:** Unit tests verifying state reset and Blob URL revocation; Playwright reset/clear verification.

---

## PHASE 14 — SEO, PWA & Certification

### 14.1 Tool-Specific SEO, FAQs & Structured Data
- **Scope:** Ensure every new tool added in Phases 8–13 is registered in `src/config/tools.ts`, `src/config/tool-faqs.ts`, `src/app/sitemap.ts`, and `src/lib/seo.ts` with unique title, description, canonical URL, Open Graph image, `BreadcrumbList`, `SoftwareApplication`, and `FAQPage` JSON-LD.
- **Acceptance criteria:** Zero duplicate titles/descriptions/canonicals; 100% valid JSON-LD across all sitemap routes.
- **Required tests:** Extended `tests/seo-pwa-release.test.ts` covering all new routes.

### 14.2 Offline PWA & Performance Optimization
- **Scope:** Update `public/sw.js` cache version cleanly on release, keep `pdf.worker.min.mjs` and static shell cached while never caching user Blobs, optimize lazy-loading of heavy libraries (`tesseract.js`, `docx`, `xlsx`) via dynamic `import()`.
- **Acceptance criteria:** Lighthouse/Core Web Vitals remain healthy; offline navigation works cleanly; initial bundle size of homepage stays minimal.
- **Required tests:** Playwright offline navigation + dynamic chunk verification.

### 14.3 Accessibility, Security Audit & Final Production Certification
- **Scope:** WCAG 2.1 AA keyboard/focus/contrast audit across all tools, CSP/security header verification, zero server uploads / zero external API audit, and full production smoke certification on `https://kagojkit.in`.
- **Acceptance criteria:** `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, `git diff --check`, and full Playwright E2E suite pass with `0` critical/high findings.
- **Required tests:** Full regression + Playwright E2E + security header/network audit.


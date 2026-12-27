# KagojKit Expansion Roadmap (G.60-G.67)

## Philosophy

- **Client-first**: All new features must remain 100% client-side; no server-side document processing.
- **No governance holds**: Features implemented or skipped based on technical feasibility, not governance.
- **Privacy-preserving**: No document transmission, no filename telemetry, no content collection.
- **Reuse before new**: Prefer enhancing existing workspaces over creating redundant standalone tools.
- **Quick wins first**: Prioritize features that can be implemented with existing architecture and dependencies.

---

## PHASE G.60 — PDF Organization Expansion

### Missing Capabilities (Prioritized)

| # | Feature | User Value | Feasibility | Dependencies | Implementation Approach |
|---|---------|------------|-------------|--------------|----------------------|
| 1 | **Insert blank pages** | High — users need to add pages to documents | B | Existing `organize-pdf` workspace; canvas API for page rendering | Extend `OrganizePDFWorkspace.tsx` with "Insert 1/2/3 blank pages" option; reuse existing page-drawing logic |
| 2 | **Duplicate PDF pages** | High — common workflow: duplicate then reorder | B | Existing `organize-pdf` workspace; state tracking already present | Extend `OrganizePDFWorkspace.tsx` with duplicate handle; reuse existing drag-drop flow |
| 3 | **Reverse PDF page order** | Medium — simple workflow need | B | Existing `organize-pdf` workspace; reverse array operation | Extend `OrganizePDFWorkspace.tsx` with "Reverse pages" button; minimal logic |
| 4 | **Alternate and mix pages** | Low — niche workflow | C | Requires complex state management; two-array interleaving | Deferred to G.62 or later |
| 5 | **N-up PDF** (2-up, 4-up) | Low — printing-focused | C | Requires page scaling and layout engine | Deferred to G.62 |
| 6 | **Booklet creation** | Low — niche publishing need | C | Requires nested signatures and impose logic | Deferred |

### Implementation Plan

**G.60.1 — Insert blank pages** (sprint 1-2)
- Extend `OrganizePDFWorkspace.tsx` state with `insertMode` (1/2/3 pages)
- Add UI: "Insert blank pages" handle with spinner count selector
- Implement: render blank page with same dimensions as source; same sRGB OutputIntent; same font handling
- Test: Chromium/Firefox/WebKit — insert 1/2/3 pages; verify output page count; verify download
- **Acceptance**: Insert blank pages functional; page count increases by selected number; download produces valid PDF

**G.60.2 — Duplicate PDF pages** (sprint 2-3)
- Extend `OrganizePDFWorkspace.tsx` state with `duplicateMode` (single/multiple)
- Add UI: duplicate handle with number selector
- Implement: clone selected page(s) into workspace; preserve all resources (fonts, colorspaces)
- Test: duplicate 1-3 pages; verify page count; verify download integrity
- **Acceptance**: Pages duplicated; output has correct page count; no resource loss

**G.60.3 — Reverse PDF page order** (sprint 3)
- Add "Reverse page order" button to `OrganizePDFWorkspace.tsx`
- Implement: reverse the pages array; maintain all resource references
- Test: reverse 3-5 page document; verify download; verify page order correct
- **Acceptance**: Pages in reverse order; download produces valid PDF; all content preserved

### G.60 Delivery Criteria

- ✅ Insert blank pages: functional in Chromium, Firefox, WebKit
- ✅ Duplicate PDF pages: functional in all three browsers
- ✅ Reverse PDF page order: functional in all three browsers
- ✅ No new standalone routes (enhance existing `organize-pdf`)
- ✅ 39 tools preserved
- ✅ 100% client-side processing maintained
- ✅ Quality gates pass (build, lint, tsc, typegen, npm test)

---

## PHASE G.61 — Image Tool Expansion (DELIVERED as G.61.1)

**Status: implemented and verified on branch `rebrand/kagojkit` (45 tools total).**

The original G.61 plan below was superseded by the approved G.61.1 delivery after parity review. The six capabilities were delivered as standalone client-side tools (rather than modes inside `image-converter`) and all share the `BatchQueueWorkspace` infrastructure for multi-file queues, per-file status, individual downloads, and ZIP export (up to 25 files, 25 MB each, JPG/PNG/WebP).

### Delivered Capabilities

| # | Feature | Route | Status | Notes |
|---|---------|-------|--------|-------|
| 1 | **Compress Image** | `/compress-image` | ✅ Delivered | Presets, custom quality, and best-effort target file size with honest "target not reached" feedback |
| 2 | **Crop Image** | `/crop-image` | ✅ Delivered | Percent crop controls, aspect presets (including per-file centered crop in batch), optional resize; canvas re-encode |
| 3 | **Rotate and Flip Image** | `/rotate-image` | ✅ Delivered | 90°/180°/270° rotation and horizontal/vertical flip |
| 4 | **Remove Image Metadata** | `/remove-image-metadata` | ✅ Delivered | JPEG/PNG/WebP metadata inspection and canvas re-encode removal; GPS never logged; honest disclosure that canvas re-encoding is not lossless |
| 5 | **Watermark Image** | `/watermark-image` | ✅ Delivered | Text or logo watermark with placement, opacity, rotation, margin, tiling, quality/format options |
| 6 | **Change Image DPI** | `/change-image-dpi` | ✅ Delivered | JFIF/EXIF/pHYs/WebP resolution metadata with JFIF+EXIF sync, optional resampling; documents WebP print-app limitations and PNG pHYs rounding |
| — | **Background removal** | — | ❌ Declined | Requires neural network/external processing; conflicts with 100% client-side privacy-first architecture |

### Delivered Implementation Notes

- Added six workspace components and six processors under `src/lib/processors/image/` plus shared `image-output.ts` and `image-workspace-utils.ts`.
- Added `ChangeImageDPIWorkspace.tsx` and updated `tool-configs.ts`, `tool-faqs.ts`, and `tools.ts` registrations for 45 tools.
- All six workspaces support single mode (preserving existing upload/reset/action/download UX) and batch mode via `BatchModeSwitch` + `BatchQueueWorkspace` with ZIP base names `kagojkit-*-images`.
- Batch processing reuses current UI options per run; Crop aspect presets are computed per decoded file via `computeAspectCropRect`; Change DPI and Watermark validate options before starting.
- Campaign-required regression tests were added in `tests/image-tools-expansion.test.ts` covering crop aspect geometry, JFIF/EXIF DPI conflict sync, PNG pHYs dedupe/placement, WebP EXIF resolution updates and metadata inspection, and batch upload config.
- Browser smoke coverage (`tests/browser_smoke.py`) includes all 45 routes, new-tool functional tests, privacy flows, batch ZIP checks, and mobile checks at 375×667, 390×844, 430×932, 768×1024.
- Monitoring/health check route inventory updated to 45 tools in `scripts/health_check.py` and `tests/test_monitoring_regression.py`.

### Honest Limitations

- Canvas re-encoding may be lossy and may drop color profiles/EXIF/XMP/IPTC; no universal lossless claim is made.
- Change DPI updates metadata and, when requested, resamples pixels; print applications may ignore WebP DPI metadata; PNG pHYs stores pixels-per-meter so DPI is rounded.
- Remove Metadata removes metadata by re-encoding pixels rather than byte-preserving stripping.
- Compress target-size mode is best-effort and reports when the requested target is not reached.

### G.61 Delivery Criteria

- ✅ Six image tools functional in Chromium, Firefox, WebKit (recorded in `docs/audits/PHASE_G_61_ADVANCED_IMAGE_TOOLS_REPORT.md`)
- ✅ Batch/ZIP support on all six new tools
- ✅ 45 tools total (39 original preserved)
- ✅ 100% client-side processing maintained; no uploads/telemetry/credentials
- ✅ Quality gates documented with actual measured results in the G.61 report

---

## PHASE G.62 — PDF Conversion Expansion

### Missing Capabilities (Prioritized)

| # | Feature | User Value | Feasibility | Dependencies | Implementation Approach |
|---|---------|------------|-------------|--------------|----------------------|
| 1 | **PDF to PNG** | High — image extraction need | B | Existing `pdf-to-jpg` canvas rendering; differ output format | Extend `PdfToJpegWorkspace.tsx` with "Export as PNG" option; use canvas `toDataURL('image/png')` |
| 2 | **PDF to WebP** | Medium — modern format; smaller filesize | B | Canvas `toDataURL('image/webp')`; requires WebP support (all modern browsers) | Same as PNG; add WebP option alongside PNG |
| 3 | **PDF to Text** | High — content extraction need | C | Requires text extraction from PDF DOM; `pdf-lib` text extraction; or Tesseract.js (WASM) | Extract text via `pdf-lib` `getText()`; add as downloadable TXT; Deferred if WASM needed |
| 4 | **PDF to SVG** | Low — vector preservation need | C | Requires path extraction from PDF; `pdf-lib` path rendering; significant engineering | Deferred |
| 5 | **Additional image-to-PDF formats** | Medium | B | Extend `jpg-to-pdf` and `png-to-pdf` (if added) | Add BMP, TIFF support to existing converter if needed |

### Implementation Plan

**G.62.1 — PDF to PNG** (sprint 1-2)
- Extend `PdfToJpegWorkspace.tsx` (or create `pdf-to-png` as sub-mode) with "Export as PNG" radio option
- Implement: render PDF page to canvas; `canvas.toDataURL('image/png')`; download as `.png`
- Add: DPI selector (72/150/300); single/multi-page option
- Test: Chromium/Firefox/WebKit — convert 1-3 page PDF to PNG; verify transparency (if present); verify file size
- **Acceptance**: PDF converts to PNG; transparent areas preserved (if composited correctly); download produces valid PNG; DPI selector works

**G.62.2 — PDF to WebP** (sprint 2-3)
- Add "Export as WebP" option alongside PNG
- Implement: `canvas.toDataURL('image/webp', quality)`; quality slider (0.1-1.0)
- Test: all browsers — WebP output; verify smaller filesize vs PNG; validate WebP decode
- **Acceptance**: WebP output functional; quality slider works; filesize smaller than equivalent PNG

**G.62.3 — PDF to Text** (sprint 3-4, deferred if complex)
- Extract text via `pdf-lib` `pdfDoc.getText()` 
- Implement: collect all text strings from all pages; concatenate; download as `.txt`
- Caveat: linear extraction only; preserves no layout; good for simple documents
- Test: Chromium/Firefox — convert PDF with text content to TXT; verify content accuracy
- **Acceptance**: Text extracted; download produces .txt; content matches ~80% of source (linear extraction limit acknowledged)

### G.62 Delivery Criteria

- ✅ PDF to PNG: functional in all three browsers; DPI selector works; transparency handled
- ✅ PDF to WebP: functional in all three browsers; quality slider works; filesize advantage vs PNG
- ✅ PDF to Text: functional (linear extraction); content extraction documented as approximate
- ✅ No new standalone routes (extend existing pdf-to-jpg/infrastructure)
- ✅ 39 tools preserved
- ✅ 100% client-side processing maintained
- ✅ Quality gates pass

---

## PHASE G.63 — Advanced PDF Editing

### Missing Capabilities (Prioritized)

| # | Feature | User Value | Feasibility | Dependencies | Implementation Approach |
|---|---------|------------|-------------|--------------|----------------------|
| 1 | **Image insertion** | High — users need to add images to PDFs | B | `pdf-lib` `embedFont` + `addPage` + `drawImage`; canvas-to-PDF drawing | Extend `EditPDFWorkspace.tsx` with "Insert image" handle; file selector; position via x,y coordinates |
| 2 | **Shape drawing** | Medium — annotations need | B | `pdf-lib` `drawRectangle`, `drawCircle`; or canvas rendering then back-port | Add shape toolbar to `edit-pdf`: rectangle, ellipse, line; render on canvas; export with `pdf-lib` shapes |
| 3 | **Highlighting** | High — common review need | B | `pdf-lib` `addHighlight`; or overlay annotation layer | Add highlight handle: select text region; apply `pdf-lib` `addHighlight` annotation |
| 4 | **Hyperlink insertion** | Medium — PDF navigation need | C | `pdf-lib` `setLink`; requires destination page/location; more complex | Deferred to G.63 late sprint; implement basic link insertion to specific page URI |
| 5 | **Headers and footers** | Medium — document formatting need | C | Requires page margin analysis; `pdf-lib` content placement; complex layout | Deferred |
| 6 | ** Improved existing-content editing** | High — redline/review workflow | B | `pdf-lib` content extraction + re-render; careful preservation | Incremental improvements to `edit-pdf`: select-and-modify text; font preservation |

### Implementation Plan

**G.63.1 — Image insertion** (sprint 1-2)
- Extend `EditPDFWorkspace.tsx` with "Insert image" button
- Implement: file picker; render preview; on select, `pdfDoc.registerFont` if needed; `page.drawImage(imageRef, x, y)`; preserve existing content
- Add: position inputs (x, y); scale selector; "Replace existing content" toggle
- Test: insert image into 1-2 page PDF; verify position; verify download; verify text still selectable
- **Acceptance**: Image inserted at specified position; download produces valid PDF; text remains selectable

**G.63.2 — Highlighting** (sprint 2-3)
- Add highlight handle to `edit-pdf`: select text region → apply highlight
- Implement: `pdf-lib` `addHighlightAnnotation`; text selection via DOM Range; apply annotation to page
- Test: select text → highlight → download; verify highlight persists
- **Acceptance**: Highlight applied to selected text; persists in downloaded PDF

**G.63.3 — Shape drawing** (sprint 3-4, deferred if complex)
- Add shape tools (rectangle, line, arrow) to edit-pdf toolbar
- Implement: `pdf-lib` `addRectangleAnnotation` / `addLineAnnotation`; or canvas-based drawing then export
- Test: add shape → download; verify shape appears in PDF viewer
- **Acceptance**: Shape drawn; persists in PDF; basic styling (color, width) available

### G.63 Delivery Criteria

- ✅ Image insertion: functional in all three browsers; positionable; download valid
- ✅ Highlighting: functional; text selectable after highlight; download valid
- ✅ Shape drawing: functional (basic rectangle/line); basic styling available
- ✅ No new standalone routes (enhance existing `edit-pdf`)
- ✅ 39 tools preserved
- ✅ 100% client-side processing maintained
- ✅ Quality gates pass

---

## PHASE G.64 — Document Security

### Missing Capabilities (Prioritized)

| # | Feature | User Value | Feasibility | Dependencies | Implementation Approach |
|---|---------|------------ | ----------|--------------|----------------------|
| 1 | **Metadata removal** | High — privacy; strip author/keywords | B/C | `pdf-lib` metadata API; can clear `doc.setTitle('')` etc.; but retroactive removal may not strip all | Clear all metadata fields on export; add "Strip metadata" toggle to `pdf-metadata-editor`; acknowledge limitation that some metadata may remain in xref/filter |
| 2 | **PDF sanitization** | High — remove unsafe actions/content | C | `pdf-lib` action stripping already in pipeline; full sanitization requires content inspection | Extend existing unsafe-action stripping; add "Sanitize" button to relevant workspaces; document limitations |
| 3 | **Attachment removal** | Medium — remove embedded files | C | `pdf-lib` `deleteEmbeddedFile`; but embedded attachments rare; implement as option | Add "Remove embedded files" option to `protect-pdf` or `pdf-metadata-editor`; document that this only removes visible attachments |
| 4 | **Signature verification research** | Low — cryptographic, not client-side | D | Would require Web Crypto API + external CA validation; beyond client-side scope | Explicitly declined for G.59; not aligned with privacy-first client-side model |
| 5 | **Security regression coverage** | High — test coverage | A | Add Vitest regression tests for existing security features (redact, unlock, protect) | Add tests to `tests/` directory; run as part of `npm test` |

### Implementation Plan

**G.64.1 — Metadata removal** (sprint 1)
- Add "Strip metadata" toggle to `pdf-metadata-editor`
- Implement: on toggle, call `doc.setTitle('')`, `doc.setAuthor('')`, `doc.setSubject('')`, `doc.setKeywords('')`, `doc.setProducer('')`, `doc.setCreator('')`; export with stripped metadata
- Test: set metadata → strip → verify downloaded PDF has no metadata; compare before/after using PDF reader
- **Acceptance**: Metadata fields cleared on export; download produces PDF with empty metadata fields

**G.64.2 — PDF sanitization** (sprint 1-2, extended)
- Add "Sanitize" option to `redact-pdf` and `protect-pdf` workspaces
- Implement: ensure all unsafe actions are already stripped (existing pipeline); add toggle that re-runs the existing stripping logic; document that this re-validates rather than adds new sanitization
- Test: run sanitize → verify no JavaScript actions; verify no embedded dangerous content
- **Acceptance**: Sanitize option re-validates security; no JavaScript in output; existing security features maintained

**G.64.3 — Attachment removal** (sprint 2, deferred if complex)
- Add "Remove attachments" option to `protect-pdf`
- Implement: `pdfDoc.getEmbeddedFileNames()` → list files → provide "Remove all" button; `pdfDoc.deleteEmbeddedFile(name)`
- Test: PDF with embedded file → remove → verify embedded file list empty in output
- **Acceptance**: Embedded files removed (if present); download valid; no data loss for non-attached PDFs

**G.64.4 — Security regression tests** (sprint 1, concurrent)
- Add Vitest tests for: redact-pdf output has no JavaScript actions; protect-pdf output requires password; unlock-pdf works on password-protected input
- Run as part of `npm test`
- **Acceptance**: All 22 authentication + 14 browser authentication regression tests pass; new security tests pass

### G.64 Delivery Criteria

- ✅ Metadata removal: functional; fields cleared on export
- ✅ PDF sanitization: functional; re-validates existing security; no JavaScript in output
- ✅ Attachment removal: functional (if attachments present)
- ✅ Security regression tests: 36/36 security tests pass (22 auth unit + 14 browser auth + new)
- ✅ No new standalone routes (enhance existing workspaces)
- ✅ 39 tools preserved
- ✅ 100% client-side processing maintained
- ✅ Quality gates pass

---

## PHASE G.65 — India-Specific Utilities

### Missing Capabilities (Prioritized)

| # | Feature | User Value | Feasibility | Dependencies | Implementation Approach |
|---|---------|------------|-------------|--------------|----------------------|
| 1 | **Custom exam upload profiles** | High — SSC/UPSC/PAN candidates | B | JSON profile config; map to existing `photo-signature-maker` + `id-card-combiner` | Add profile selector to `photo-signature-maker`; pre-configured dimensions for SSC, UPSC, PAN; save/load profiles |
| 2 | **Custom photo and signature requirements** | High — form-specific needs | B | Dimension inputs; save as reusable profile | Add dimension inputs to existing `photo-signature-maker`; "Save profile" to localStorage |
| 3 | **Print-ready document layouts** | Medium — professional printing | C | Requires layout engine; A4/letter setup; bleed margins | Deferred to G.63 or later; would require significant UI redesign |
| 3 | **Improved passport photo preparation** | Medium | B | Enhance existing `passport-photo-sheet`; add grid preview; resize to official specs | Add "Official passport specs" preset to `passport-photo-sheet`; add grid overlay; dimension validation |
| 4 | **Additional target-size utilities** | Medium | B | Extend `resize-image-kb` with common target sizes (20KB, 50KB, 100KB, 200KB) | Add preset size buttons to `resize-image-kb`; save user preference |

### Implementation Plan

**G.65.1 — Custom exam upload profiles** (sprint 1-2)
- Add profile selector to `photo-signature-maker`: SSC, UPSC, PAN, Government ID, Custom
- Implement: each profile has pre-configured photo dimensions (e.g., SSC: 3500×2100px at 300DPI), signature dimensions; store in localStorage
- Test: select profile → dimensions auto-populate → generate output → verify dimensions match profile
- **Acceptance**: Profile selection auto-fills dimensions; output matches profile spec; save/load profile works

**G.65.2 — Improved passport photo preparation** (sprint 1)
- Enhance `passport-photo-sheet` with "Official passport specs" preset
- Implement: add grid overlay matching passport photo layout (rows/columns); add "Print sheet" button with A4 layout
- Test: load photos → grid preview → A4 sheet download; verify grid alignment matches passport requirements
- **Acceptance**: Grid overlay present; A4 sheet layout correct per passport specs; photos fit grid cells

**G.65.3 — Additional target-size utilities** (sprint 2)
- Add preset size buttons to `resize-image-kb`: 20KB, 50KB, 100KB, 200KB
- Implement: each preset sets quality slider to approximate target; user can adjust; save preference to localStorage
- Test: select preset → quality adjusts → output meets approx. target; compare file sizes
- **Acceptance**: Preset quality settings produce approx. target file sizes; user can fine-tune; preference saved

### G.65 Delivery Criteria

- ✅ Custom exam upload profiles: functional; profiles auto-dimensions; save/load works
- ✅ Improved passport photo preparation: functional; grid overlay; A4 sheet download
- ✅ Additional target-size utilities: functional; preset quality settings
- ✅ No new standalone routes (enhance existing `photo-signature-maker`, `passport-photo-sheet`, `resize-image-kb`)
- ✅ 39 tools preserved
- ✅ 100% client-side processing maintained
- ✅ Quality gates pass

---

## PHASE G.66 — Advanced Client-Side Processing

### Evaluation of Advanced Features

| Feature | Feasibility | Reasoning |
|---------|-------------|-----------|
| **Advanced OCR** (Tesseract.js) | C | Can run in browser via WebAssembly; but large dependency (~5MB+); performance variable; may violate "no external processing" if not careful; acceptable if bundled size managed |
| **Searchable PDF improvements** | B | Already have `ocr-pdf`; improvements could add search indexing UI; client-side only | Enhance `ocr-pdf` with language selection; add search UI; not new tool but feature improvement |
| **Local background removal** | D | Would require TensorFlow.js or CNN model in-browser; large bundle; contradicts "lightweight" philosophy; explicitly declined for G.59 |
| **Advanced image optimization** | B | mozJPEG, oxipng via WebAssembly possible; but bundle size concern; can implement basic optiions (quality, dimensions) | Add quality slider; progressive rendering; acceptable within limits |
| **High-fidelity document conversion** | C | Would require complex layout-engine emulation; beyond current scope; would compromise client-side only model | Declined; would require server-side or fundamentally different architecture |
| **Additional offline capabilities** | A | Already offline-capable via PWA/service worker; can add "export as offline package" zip; no new processing needed | Add "Save offline package" to organize-pdf; zip selected files; local only |

### G.66 Delivery Criteria (Negative — what we decline)

- ❌ Advanced OCR with TensorFlow.js: not implemented (bundle size, performance concerns)
- ❌ Local background removal via neural network: not implemented (violates lightweight philosophy)
- ❌ High-fidelity document conversion (Office-format parity): not implemented (would require architecture change)
- ❌ Server-side anyprocessing: explicitly not implemented (privacy-first model)

### G.66 Delivery Criteria (Positive)

- ✅ Searchable PDF improvements: language selection in `ocr-pdf`; enhanced UI
- ✅ Advanced image optimization: quality presets; progressive export; acceptable bundle impact
- ✅ Additional offline capabilities: "Save offline package" feature in `organize-pdf`; zip selected pages/local only

---

## PHASE G.67 — Product Polish

### Prioritized Improvements

| # | Feature | User Value | Feasibility | Implementation |
|---|---------|------------|-------------|---------------|
| 1 | **Multilingual interface** | High — usability | C | i18n framework (format.js or react-i18next); translate all 39 tool names, UI strings; 13+ languages like competitors; deferred due to scope |
| 2 | **Accessibility improvements** | High — inclusivity | B | Add ARIA labels, keyboard navigation, focus management to all workspaces; WCAG AA target; can be incremental | Add `aria-label` to all buttons; implement keyboard navigation (Tab order); focus management modals; run axe-core audit |
| 3 | **Document Studio integration** | Medium — workflow unity | B | Ensure all tools integrate with `document-studio`; share state; drag-between tools | Add studio integration hooks to new features (G.60-G.65); not retroactive to all 39 |
| 4 | **Batch processing improvements** | Medium — efficiency | C | Queue system for multiple files; drag-and-drop batch; progress tracking | Deferred to post-G.59; would require queue state management |
| 5 | **Large-file reliability** | High — stability | B | Increase memory thresholds; chunk processing for large PDFs; prevent OOM; add progress indicator | Add "Large file" warning; chunk processing if > 50MB; add progress bar |
| 6 | **Search and navigation improvements** | Medium | B | Global search across tools; breadcrumb navigation; recent tools list | Add recent-tools dropdown; global header search (deferred scope) |

### G.67 Delivery Criteria

- ✅ Accessibility improvements: WCAG AA audit passed; ARIA labels on all interactive elements; keyboard navigation functional
- ✅ Document Studio integration: new features (G.60-G.65) integrate; shared state where appropriate
- ✅ Large-file reliability: OOM prevented for PDFs > 50MB; progress indicator visible; no crashes
- ✅ No new standalone routes required (improvements to existing)
- ✅ 39 tools preserved
- ✅ 100% client-side processing maintained
- ✅ Quality gates pass

---

## Roadmap Summary and Prioritization

### Quick Wins (G.60-G.61, sprints 1-3)
| Feature | Phase | Estimated effort | User value | Browser compatibility |
|---------|-------|-----------------|------------|---------------------|
| Insert blank pages | G.60 | Medium | High | ✅ ✅ ✅ |
| Duplicate PDF pages | G.60 | Medium | High | ✅ ✅ ✅ |
| Reverse PDF page order | G.60 | Low-Medium | Medium | ✅ ✅ ✅ |
| Crop Image | G.61 | Medium | High | ✅ ✅ ✅ |
| Rotate/Flip Image | G.61 | Low-Medium | Medium | ✅ ✅ ✅ |
| Remove Image Metadata | G.61 | Low | High (privacy) | ✅ ✅ ✅ |
| PDF to PNG | G.62 | Medium | High | ✅ ✅ ✅ |
| PDF to WebP | G.62 | Medium | Medium | ✅ ✅ ✅ |

### High-Impact Improvements (G.62-G.63, sprints 4-8)
| Feature | Phase | Estimated effort | User value | Browser compatibility |
|---------|-------|-----------------|------------|---------------------|
| PDF to Text | G.62 | Medium-High | High | ✅ ✅ ⚠️ (linear extraction) |
| Image insertion (edit-pdf) | G.63 | Medium | High | ✅ ✅ ✅ |
| Highlighting (edit-pdf) | G.63 | Medium | High | ✅ ✅ ✅ |
| Shape drawing (edit-pdf) | G.63 | Medium | Medium | ✅ ✅ ✅ |
| Metadata removal | G.64 | Low-Medium | High (privacy) | ✅ ✅ ✅ |

### Advanced Features (G.64-G.67, sprints 9+)
| Feature | Phase | Estimated effort | User value | Should G.59 include? |
|---------|-------|-----------------|------------|---------------------|
| Metadata removal (full) | G.64 | Medium | High | ✅ (limited scope) |
| PDF sanitization | G.64 | Medium | High | ✅ (re-validate existing) |
| Multilingual interface | G.67 | High | High | ❌ (scope > G.59) |
| Accessibility WCAG AA | G.67 | Medium-High | High | ❌ (scope > G.59, but add baseline) |
| Batch processing | G.67 | High | High | ❌ (scope > G.59) |

### Features Unsuitable for Current Architecture
- Digital signature verification (cryptographic, requires PKI)
- High-fidelity Office conversion (would require server-side or fundamentally different architecture)
- Local background removal via neural networks (bundle size, performance, philosophy violation)
- PDF/A-3 embedded-files-as-visible-content (PDF/A-2b limitation documented)
- Any feature requiring user document upload to external service

### G.59 Quick-Win Selection

**Selected quick-win feature: PDF to PNG**

**Rationale:**
1. Reuses existing `pdf-to-jpeg` canvas rendering infrastructure — no new route needed
2. Low compatibility risk — `toDataURL('image/png')` supported in all three browsers (Chromium/Firefox/WebKit)
3. Clear user value — users frequently need to extract PDF pages as images
4. Fully testable — automated cross-browser functional tests can verify output validity
5. No external dependencies — uses standard HTML5 Canvas API
6. Privacy-preserving — 100% client-side; no document transmission
7. Can be implemented as a mode within existing `pdf-to-jpeg` workspace, extending rather than creating new

**Alternative considered but rejected:** Remove Image Metadata — while high privacy value, it's a toggle enhancement rather than a standalone capability; lower immediate user demand than PDF-to-image conversion.

**Implementation approach:**
- Extend `PdfToJpegWorkspace.tsx` with "Export format" radio: JPEG (default) / PNG
- Add PNG-specific options: DPI selector (72/150/300); transparency handling notes; multi-page checkbox
- Implement: render page to canvas; `canvas.toDataURL('image/png')`; download handling
- Test: Chromium/Firefox/WebKit — convert 1-3 page PDFs to PNG; verify; document limitations (transparency compositing, font rendering differences)
- Commit to `rebrand/kagojkit`; verify quality gates; update feature parity matrix

### Execution Order for G.59

1. **Week 1-2**: PDF to PNG implementation in `pdf-to-jpeg` workspace; functional tests in Chromium
2. **Week 2-3**: PDF to WebP addition; cross-browser test; quality slider
3. **Week 3-4**: Remove Image Metadata enhancement to `image-converter`; EXIF stripping toggle
4. **Week 4-5**: Insert blank pages + duplicate pages + reverse order in `organize-pdf`; functional tests all browsers
5. **Week 5-6**: Image crop + rotate/flip in `image-converter`; functional tests all browsers
6. **Week 6**: Quality gates (build, lint, tsc, typegen, npm test); verify 39 tools preserved; 100% client-side
7. **Week 6**: Commit and push to `origin rebrand/kagojkit`; update PHASE_G_59 report

### G.59 Non-Goals (Explicitly Out of Scope for This Phase)
- AI-powered features (summarizer, translator, OCR with TensorFlow.js)
- Dark mode (UI theme switching)
- Multilingual interface (13+ languages)
- Batch processing queue system
- Large-file OOM prevention (beyond current file sizes handled)
- Digital signature cryptographic verification
- any server-side document processing
- Features requiring new routes (all must enhance existing workspaces)

---
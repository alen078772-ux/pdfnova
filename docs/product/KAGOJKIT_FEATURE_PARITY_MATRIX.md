# KagojKit Feature Parity Matrix

## Competitor Research Sources and Dates

| Competitor | URL | Research Date | Key Observation |
|------------|-----|---------------|-----------------|
| **iLovePDF** | https://www.ilovepdf.com | 2026-12-25 | 30+ tools organized into workflows: Organize, Optimize, Convert, Edit, Security, Intelligence. Free tier with limitations; Premium required for advanced features (AI, offline desktop, e-signatures). ISO27001 certified, HTTPS, PDF Association trusted. |
| **smallpdf** | https://smallpdf.com | 2026-12-25 | 30+ tools with free tier; AI PDF Assistant, Chat with PDF, Summarizer, Question Generator. 256-bit TLS encryption, ISO/IEC 27001 certified, GDPR/CCPA/nFADP compliant. Free trial (7-day) for premium features. Mobile apps (iOS/Android). |
| **pdf24.org** | https://tools.pdf24.org | 2026-12-25 | Open-source focused; desktop app available; range of basic PDF tools; no prominent AI features; emphasis on offline/local processing. |

---

## Authoritative Current KagojKit Tool Inventory (45 Tools)

| # | Tool ID | Tool Name | Category | Route | Popular |
|---|---------|-----------|----------|-------|---------|
| 1 | merge-pdf | Merge PDF | pdf | /merge-pdf | ✅ |
| 2 | split-pdf | Split PDF | pdf | /split-pdf | ✅ |
| 3 | extract-pdf-pages | Extract PDF Pages | pdf | /extract-pdf-pages | ❌ |
| 4 | rotate-pdf | Rotate PDF | pdf | /rotate-pdf | ❌ |
| 5 | delete-pdf-pages | Delete PDF Pages | pdf | /delete-pdf-pages | ❌ |
| 6 | organize-pdf | Organize PDF | pdf | /organize-pdf | ✅ |
| 7 | pdf-metadata-editor | PDF Metadata Editor | pdf | /pdf-metadata-editor | ❌ |
| 8 | pdf-to-jpg | PDF to JPG | pdf | /pdf-to-jpg | ✅ |
| 9 | jpg-to-pdf | JPG to PDF | pdf | /jpg-to-pdf | ✅ |
| 10 | protect-pdf | Protect PDF | pdf | /protect-pdf | ❌ |
| 11 | unlock-pdf | Unlock PDF | pdf | /unlock-pdf | ❌ |
| 12 | watermark-pdf | Add Watermark | pdf | /watermark-pdf | ❌ |
| 13 | page-numbers | Add Page Numbers | pdf | /page-numbers | ❌ |
| 11 | crop-pdf | Crop PDF | pdf | /crop-pdf | ❌ |
| 12 | sign-pdf | Sign PDF | pdf | /sign-pdf | ✅ |
| 13 | edit-pdf | Edit PDF | pdf | /edit-pdf | ✅ |
| 14 | redact-pdf | Redact PDF | pdf | /redact-pdf | ❌ |
| 15 | fill-pdf-forms | Fill PDF Forms | pdf | /fill-pdf-forms | ✅ |
| 16 | flatten-pdf | Flatten PDF | pdf | /flatten-pdf | ❌ |
| 17 | pdf-form-creator | PDF Form Creator | pdf | /pdf-form-creator | ❌ |
| 18 | compare-pdf | Compare PDF | pdf | /compare-pdf | ❌ |
| 19 | repair-pdf | Repair PDF | pdf | /repair-pdf | ❌ |
| 20 | html-to-pdf | HTML & Text to PDF | pdf | /html-to-pdf | ❌ |
| 21 | ocr-pdf | OCR PDF | pdf | /ocr-pdf | ✅ |
| 22 | pdf-to-word | PDF to Word (DOCX) | pdf | /pdf-to-word | ✅ |
| 23 | word-to-pdf | Word to PDF (DOCX) | pdf | /word-to-pdf | ✅ |
| 24 | pdf-to-excel | PDF to Excel (XLSX) | pdf | /pdf-to-excel | ✅ |
| 25 | excel-to-pdf | Excel to PDF (XLSX) | pdf | /excel-to-pdf | ✅ |
| 26 | pdf-to-powerpoint | PDF to PowerPoint (PPTX) | pdf | /pdf-to-powerpoint | ✅ |
| 27 | powerpoint-to-pdf | PowerPoint to PDF (PPTX) | pdf | /powerpoint-to-pdf | ✅ |
| 28 | pdf-to-pdfa | PDF to PDF/A | pdf | /pdf-to-pdfa | ❌ |
| 21 | resize-image-kb | Resize Image to KB | image | /resize-image-kb | ✅ |
| 22 | image-converter | Image Format Converter | image | /image-converter | ❌ |
| 23 | compress-pdf-kb | Compress PDF to KB | smart | /compress-pdf-kb | ✅ |
| 24 | photo-signature-maker | Photo & Signature Maker | smart | /photo-signature-maker | ❌ |
| 25 | id-card-combiner | ID Card Combiner | smart | /id-card-combiner | ❌ |
| 26 | passport-photo-sheet | Passport Photo Sheet | smart | /passport-photo-sheet | ❌ |
| 27 | exam-photo-maker | Exam Photo Maker | smart | /exam-photo-maker | ✅ |
| 28 | webp-heic-converter | WebP / HEIC Converter | image | /webp-heic-converter | ✅ |
| 29 | compress-image | Compress Image | image | /compress-image | ❌ |
| 30 | crop-image | Crop Image | image | /crop-image | ✅ |
| 31 | rotate-image | Rotate / Flip Image | image | /rotate-image | ❌ |
| 32 | remove-image-metadata | Remove Image Metadata | image | /remove-image-metadata | ❌ |
| 33 | watermark-image | Watermark Image | image | /watermark-image | ❌ |
| 34 | change-image-dpi | Change Image DPI | image | /change-image-dpi | ❌ |

**Category breakdown:** PDF: 31, Image: 9, Smart: 5 = 45 total. (Rows 1–28 retain the historical inventory; the six G.61 image tools are listed after them as rows 29–34 for readability.)

---

## Competitor Feature Comparison

### A. PDF Organization

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Merge PDF | ✅ | ✅ | ✅ (merge-pdf) |
| Split PDF | ✅ | ✅ | ✅ (split-pdf) |
| Extract pages | ✅ (organize PDF) | ✅ (extract-pdf-pages) | ✅ (extract-pdf-pages) |
| Rotate pages | ✅ | ✅ | ✅ (rotate-pdf) |
| Delete pages | ✅ | ✅ | ✅ (delete-pdf-pages) |
| Reorder pages | ✅ (organize PDF) | ✅ (organize PDF) | ✅ (organize-pdf) |
| Duplicate pages | ❌ | ❌ | ❌ |
| Insert blank pages | ❌ | ❌ | ❌ |
| Reverse page order | ❌ | ❌ | ❌ |
| Alternate and mix pages | ❌ | ❌ | ❌ |
| N-up PDF | ❌ | ❌ | ❌ |
| Booklet creation | ❌ | ❌ | ❌ |
| Page size normalization | ❌ | ❌ | ❌ |

### B. PDF Editing

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Text editing | ✅ (edit PDF) | ✅ (edit PDF) | ✅ (edit-pdf) |
| Text annotations | ✅ | ✅ (PDF Annotator) | ❌ |
| Image insertion | ✅ | ✅ | ❌ (partial in edit-pdf) |
| Shape drawing | ✅ | ✅ | ❌ |
| Freehand drawing | ✅ | ✅ | ❌ |
| Highlighting | ✅ | ✅ | ❌ |
| Underlining | ✅ | ❌ | ❌ |
| Strikethrough | ✅ | ❌ | ❌ |
| Hyperlink insertion | ❌ | ❌ | ❌ |
| Watermarks | ✅ | ✅ (Watermark PDF) | ✅ (watermark-pdf) |
| Page numbering | ✅ (Add page numbers) | ✅ (Number Pages) | ✅ (page-numbers) |
| Headers and footers | ❌ | ❌ | ❌ |
| Background modification | ❌ | ❌ | ❌ |
| Crop PDF | ✅ | ✅ | ✅ (crop-pdf) |
| PDF form creation | ❌ | ✅ (PDF Form Filler) | ✅ (pdf-form-creator) |
| PDF form filling | ✅ | ✅ (PDF Form Filler) | ✅ (fill-pdf-forms) |

### C. PDF Conversion

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| PDF to Word | ✅ | ✅ | ✅ (pdf-to-word) |
| Word to PDF | ✅ | ✅ | ✅ (word-to-pdf) |
| PDF to Excel | ✅ | ✅ | ✅ (pdf-to-excel) |
| Excel to PDF | ✅ | ✅ | ✅ (excel-to-pdf) |
| PDF to PowerPoint | ✅ | ✅ | ✅ (pdf-to-powerpoint) |
| PowerPoint to PDF | ✅ | ✅ | ✅ (powerpoint-to-pdf) |
| PDF to JPG | ✅ | ✅ | ✅ (pdf-to-jpg) |
| JPG to PDF | ✅ | ✅ | ✅ (jpg-to-pdf) |
| PDF to PNG | ❌ | ✅ (pdf-to-png in converter) | ❌ |
| PDF to WebP | ❌ | ❌ | ❌ |
| PDF to Text | ❌ | ✅ (TXT to PDF bidirectional) | ❌ |
| PDF to SVG | ❌ | ❌ | ❌ |
| PDF to PDF/A | ✅ (convert-pdf-to-pdfa) | ✅ (pdf-to-pdfa) | ✅ (pdf-to-pdfa) |
| EPUB to PDF | ❌ | ✅ (epub-to-pdf) | ❌ |
| HTML to PDF | ✅ | ✅ | ✅ (html-to-pdf) |

### C. PDF Security

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Unlock PDF | ✅ | ✅ | ✅ (unlock-pdf) |
| Protect PDF (password) | ✅ | ✅ | ✅ (protect-pdf) |
| Sign PDF | ✅ | ✅ | ✅ (sign-pdf) |
| Digital signature verification | ❌ | ❌ | ❌ |
| Redact PDF | ✅ | ✅ | ✅ (redact-pdf) |
| Metadata editing | ✅ (PDF metadata editor) | ❌ | ✅ (pdf-metadata-editor) |
| Metadata removal | ❌ | ❌ | ❌ |
| Embedded attachment removal | ❌ | ❌ | ❌ |
| PDF sanitization | ❌ | ❌ | ❌ |

### D. PDF Optimization

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Compress PDF | ✅ | ✅ | ✅ (compress-pdf-kb) |
| Target file size compression | ✅ | ✅ | ❌ |
| Smart compression presets | ✅ | ✅ | ❌ |
| Image optimization | ✅ | ✅ | ❌ |
| Font optimization | ❌ | ❌ | ❌ |
| Duplicate resource removal | ❌ | ❌ | ❌ |
| Repair PDF | ✅ | ✅ | ✅ (repair-pdf) |
| Compare PDF | ✅ | ❌ | ✅ (compare-pdf) |
| OCR PDF | ✅ | ✅ (PDF OCR) | ✅ (ocr-pdf) |
| Searchable PDF | ✅ | ✅ | ❌ (dependent on OCR) |
| Scan to PDF | ✅ (mobile) | ✅ (PDF Scanner) | ❌ |

### E. Image Tools

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Compress Image | ✅ (iLoveIMG) | ❌ (separate site) | ✅ (compress-image, resize-image-kb) |
| Resize Image | ✅ (iLoveIMG) | ❌ | ✅ (resize-image-kb) |
| Crop Image | ✅ (iLoveIMG) | ❌ | ✅ (crop-image, aspect presets + batch) |
| Rotate Image | ✅ (iLoveIMG) | ❌ | ✅ (rotate-image) |
| Flip Image | ❌ | ❌ | ✅ (rotate-image) |
| Image format conversion | ✅ (iLoveIMG) | ✅ (image-converter) | ✅ (image-converter) |
| Bulk image conversion | ❌ | ❌ | ✅ (image-converter; batch queue on six G.61 image tools) |
| Watermark Image | ❌ | ❌ | ✅ (watermark-image, text or logo) |
| Remove Image Metadata | ❌ | ❌ | ✅ (remove-image-metadata; JPEG/PNG/WebP) |
| Image DPI adjustment | ❌ | ❌ | ✅ (change-image-dpi; JPEG/PNG/WebP metadata + optional resampling) |
| Image to Base64 | ❌ | ❌ | ❌ |
| Base64 to Image | ❌ | ❌ | ❌ |
| Image collage | ❌ | ❌ | ❌ |
| Background removal | ✅ (AI) | ❌ | ❌ (declined: not privacy-first client-side) |
| Image enhancement | ✅ (AI) | ❌ | ❌ |

### F. India-Specific Document Utilities

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Passport photo preparation | ❌ (iLoveIMG) | ❌ | ✅ (photo-signature-maker) |
| Passport photo sheet | ❌ (iLoveIMG) | ❌ | ✅ (passport-photo-sheet) |
| Exam photo preparation | ❌ (iLoveIMG) | ❌ | ✅ (exam-photo-maker) |
| Photo & signature preparation | ✅ (photo-signature-maker) | ❌ | ✅ (photo-signature-maker) |
| ID card combining | ❌ (iLoveIMG) | ❌ | ✅ (id-card-combiner) |
| Target KB resizing | ❌ | ❌ | ✅ (compress-pdf-kb, resize-image-kb) |
| Custom document upload requirements | ❌ | ❌ | ❌ |
| Custom photo dimensions | ❌ | ❌ | ❌ |
| Custom signature dimensions | ❌ | ❌ | ❌ |
| Print-ready photo layouts | ❌ | ❌ | ❌ |

### G. Platform Capabilities

| Feature | iLovePDF | smallpdf | KagojKit |
|---------|----------|----------|----------|
| Batch processing | ❌ (Premium) | ❌ (limited) | ✅ (shared Batch Queue with per-file status, concurrency limit, retry, individual download; available on rotate-pdf and the six G.61 image tools) |
| ZIP downloads | ✅ (organize PDF) | ✅ | ✅ (organize-pdf, rotate-pdf, six G.61 image tools) |
| Multi-file queues | ❌ | ❌ | ✅ (eligible batch workspaces; up to 25 files per queue) |
| Drag-and-drop | ✅ | ✅ | ❌ (partial) |
| Mobile responsiveness | ✅ | ✅ | ✅ (PWA) |
| Offline PWA | ✅ (Desktop app) | ✅ (Mobile app) | ✅ (service worker) |
| Dark mode | ❌ | ❌ | ✅ (theme toggle with persistence) |
| Keyboard accessibility | ✅ | ✅ | ❌ (partial) |
| Document Studio integration | ❌ | ❌ | ✅ (integrated) |
| Search and tool discovery | ✅ | ✅ | ✅ |
| Privacy-first architecture | ✅ | ⚠️ (cloud processing) | ✅ (100% client-side) |
| Local processing | ✅ (Desktop) | ⚠️ (mixed) | ✅ (100% client-side) |
| Multilingual interface | ✅ (13+ languages) | ✅ (30+ languages) | ❌ (English only) |
| Error recovery | ✅ | ✅ | ❌ |

---

## Existing KagojKit Feature Limitations

### Confirmed Missing (Structural/Functional Gaps)

| Category | Missing Features | Feasibility |
|----------|-----------------|-------------|
| **PDF Organization** | Insert blank pages, Duplicate pages, Reverse page order, N-up PDF, Booklet creation, Page size normalization | C (substantial engineering) |
| **PDF Editing** | Text annotations, Shape drawing, Freehand drawing, Hyperlink insertion, Headers/footers, Background modification, Advanced content editing | C (substantial engineering) |
| **PDF Conversion** | PDF to PNG, PDF to WebP, PDF to Text, PDF to SVG | B/C (client-side possible, depends on canvas) |
| **PDF Security** | Digital signature verification, Metadata removal, PDF sanitization, Embedded attachment removal | D (technically constrained client-side) |
| **PDF Optimization** | Smart compression presets, Image optimization, Font optimization, Duplicate resource removal | B (possible with existing libraries) |
| **Image Tools** | Image-to-Base64/Base64-to-Image, image collage, background removal, image enhancement | B/C/D (background removal/enhancement declined for privacy-first client-side scope) |
| **India-Specific** | Custom exam upload profiles, Print-ready layouts, Additional passport/photo utilities | B (context-specific) |
| **Platform** | Multilingual interface, deeper keyboard/accessibility enhancements, batch queue on remaining tools | B/C (UI/i18n dependent) |

---

## Client-Side Feasibility Classification

| Classification | Description | Example Features |
|----------------|-------------|----------------|
| **A — Existing architecture sufficient** | Feature can be implemented with minor extensions to existing codepaths; reuses existing dependencies; low compatibility risk. | Page numbering (page-numbers), Form filling (fill-pdf-forms), basic watermark (watermark-pdf), simple compression (compress-pdf-kb) |
| **B — Additional client-side implementation or dependencies required** | Feature requires new client-side code but is feasible within browser capabilities; may need new dependencies (e.g., canvas APIs, ICC libraries); moderate compatibility risk. | PDF rotation/organization improvements, OCR enhancement, image conversion, compress-to-target-KB |
| **C — Advanced browser or WASM implementation required** | Feature requires substantial engineering; may need Web Workers, WASM, or significant architectural changes; higher compatibility risk across browsers. | PDF to PNG/WebP rasterization, advanced OCR, shape drawing, freehand annotations, dark mode, multilingual UI |
| **D — Cannot currently deliver reliable parity without compromising architecture** | Feature would require server-side processing or fundamental architecture changes contrary to client-side privacy-first model. | Digital signature verification (cryptographic), metadata removal with full content inspection, large-file batch processing, true Office conversion fidelity |

---

## Competitive Parity Assessment

**KagojKit currently has 45 tools; the six G.61 advanced image tools cover crop, rotate/flip, watermark, metadata removal, compression, and DPI adjustment with batch/ZIP support.**

**KagojKit leads on:** 100% client-side processing, privacy preservation, deployment protection, no document transmission, open-source transparency, and client-side batch/ZIP workflows on the six G.61 image tools.

**Competitors lead on:** AI features (summarizer, translator), desktop offline apps, broader mobile app ecosystems, wider format support (EPUB, SVG, TIFF), multilingual interfaces, and deeper editing annotations.

**Unique KagojKit differentiators:** 
- 100% client-side (no document transmission)
- Privacy-first by design
- No recurring monitoring or data collection
- GPL-permissive open architecture
- 45 standalone tools in single codebase
- Batch queue + ZIP export on G.61 image tools and rotate-pdf

### G.61 Advanced Image Tool Notes and Limitations

- **Compress Image**: quality/preset and target-size modes; target size is best-effort and the UI reports when the target is not reached. Canvas re-encoding is lossy for JPEG/WebP and may drop color profiles/EXIF metadata.
- **Crop Image**: percent-based crop controls, aspect presets, optional output resize; batch mode applies an aspect preset per decoded file and custom percentages to every file. Output is re-encoded via canvas.
- **Rotate / Flip Image**: 90°/180°/270° rotation plus horizontal/vertical flip; EXIF orientation is normalized by canvas decoding and metadata is not preserved.
- **Remove Image Metadata**: re-encodes pixels via canvas, which removes EXIF/XMP/IPTC and PNG text chunks but is not a byte-preserving lossless strip; output quality depends on format. GPS values are never logged.
- **Watermark Image**: text or logo overlay with placement, opacity, rotation, tiling and margin; batch applies the same watermark options to each file.
- **Change Image DPI**: patches JFIF/EXIF/pHYs/WebP metadata (keeps JFIF and EXIF resolution in sync when both exist) and optionally resamples pixels. Print applications may ignore WebP resolution metadata; PNG uses pHYs (meters) so DPI is rounded; canvas re-encoding may drop color profiles.

---

## Quick-Win Feature Candidates (G.59 Task 8)

**G.60 completed** insert blank pages, duplicate pages, reverse/mix/N-up/normalize inside Organize PDF.
**G.61 completed** six standalone advanced image tools (Compress, Crop, Rotate/Flip, Remove Metadata, Watermark, Change DPI) with batch/ZIP support.

**Remaining candidates:** PDF to PNG, PDF to WebP, PDF to Text, additional PDF editing annotations, custom India-specific upload profiles.

**Preferred candidates (reusing existing workspaces, NOT creating new routes):**

- **Remove Image Metadata** - Can be implemented as a utility within existing image-converter or as a standalone enhancement to compress-pdf-kb without new route
- **PDF to PNG** - Can leverage existing pdf-to-jpg infrastructure with canvas export; natural extension rather than entirely new tool

**Recommendation:** Implement **PDF to PNG** as a mode within the existing `pdf-to-jpg` workspace, adding a "Flatten to PNG" option. This reuses the existing PDF rendering pipeline, requires no new route, and provides immediate user value.

**Alternative quick win:** **Remove Image Metadata** as a feature enhancement to `image-converter` or `compress-pdf-kb`, adding an "Strip Metadata" toggle. No new route needed; enhances existing tool.

---
# KagojKit — Release Notes

## v0.3.0 (KagojKit Rebrand)

- Rebranded application from PDFNova to **KagojKit** (`https://kagojkit.in`) with tagline *"Your Files. Your Tools. Your Privacy."*
- Updated visual identity to emerald green (`#059669`) with a document-inspired `K` monogram across `public/icon.svg`, PNG PWA icons (`192×192`, `512×512`, maskable `512×512`), `apple-touch-icon.png`, `favicon.ico`, and `opengraph-image.tsx`.
- Updated processor output filenames (`kagojkit-*`), Service Worker cache namespace (`kagojkit-shell-v1`, automatically cleaning up legacy `pdfnova-shell-*` caches), SEO metadata, FAQs, and `package.json`.

---

## v0.2.0

### Highlights
- **Phase 3 — Smart Target Size Compression:**
  - Upgraded `/resize-image-kb` with KB/MB target unit selection, `20/50/100/200/500 KB` presets, custom width/height + aspect ratio lock, max quality slider, PNG/WebP transparency preservation, and before/after previews.
  - Upgraded `/compress-pdf-kb` with KB/MB target unit selection, `100 KB–2 MB` presets, original page count display, real compression progress indicator, and before/after size & reduction comparison.
- **Phase 4 — Exam, ID, Passport & WebP/HEIC Tools:**
  - Added **Exam Photo Maker** (`/exam-photo-maker`) with interactive draggable/resizable crop box, aspect presets, custom pixel dimensions, and customizable Name & Date strip.
  - Added **WebP / HEIC Converter** (`/webp-heic-converter`) with lazy-loaded `heic2any` HEIC/HEIF decoding, quality control, transparency preservation, and converted preview.
  - Upgraded **ID Card Combiner** (`/id-card-combiner`) to `jsPDF` with A4 portrait/landscape orientation, card width/spacing sliders, and live A4 composition preview.
  - Upgraded **Passport Photo Sheet** (`/passport-photo-sheet`) with `A4`, `4×6 in`, and custom paper sizes, custom rows/columns, horizontal/vertical spacing, cut guides, overflow validation, and live grid preview.
- **Phase 5 — SEO, FAQs, PWA & Audit:**
  - Unified all **18** tools in the central registry, homepage, SmartSearch, `sitemap.xml`, and `ToolSeoSections` (`FAQPage` JSON-LD + Related Tools).
  - Enhanced Service Worker with safe visited-route app-shell caching, `/offline` fallback, and `beforeinstallprompt` install support in `PwaRegister`.

---

## v0.1.0

- Initial production release candidate (originally PDFNova) with 16 PDF, Image, and Smart tools, design system, dark/light theme, SEO metadata, and PWA app shell.

# KagojKit

Your Files. Your Tools. Your Privacy. — 100% client-side, privacy-first document and image utilities running directly in your browser.

## Features & All 39 Tool Routes

The authoritative inventory is `src/config/tools.ts` (39 standalone tools).
**Document Studio** (`/document-studio`) is a separate all-in-one surface and
is not counted as a 40th tool.

### PDF Tools (31)
Merge PDF (`/merge-pdf`) · Split PDF (`/split-pdf`) · Extract PDF Pages
(`/extract-pdf-pages`) · Rotate PDF (`/rotate-pdf`) · Delete PDF Pages
(`/delete-pdf-pages`) · Organize PDF (`/organize-pdf`) · PDF Metadata Editor
(`/pdf-metadata-editor`) · PDF to JPG (`/pdf-to-jpg`) · JPG to PDF
(`/jpg-to-pdf`) · Protect PDF (`/protect-pdf`) · Unlock PDF (`/unlock-pdf`) ·
Add Watermark (`/watermark-pdf`) · Add Page Numbers (`/page-numbers`) · Crop
PDF (`/crop-pdf`) · Sign PDF (`/sign-pdf`) · Edit PDF (`/edit-pdf`) · Redact
PDF (`/redact-pdf`) · Fill PDF Forms (`/fill-pdf-forms`) · Flatten PDF
(`/flatten-pdf`) · PDF Form Creator (`/pdf-form-creator`) · Compare PDF
(`/compare-pdf`) · Repair PDF (`/repair-pdf`) · HTML & Text to PDF
(`/html-to-pdf`) · OCR PDF (`/ocr-pdf`) · PDF to Word (`/pdf-to-word`) · Word
to PDF (`/word-to-pdf`) · PDF to Excel (`/pdf-to-excel`) · Excel to PDF
(`/excel-to-pdf`) · PDF to PowerPoint (`/pdf-to-powerpoint`) · PowerPoint to
PDF (`/powerpoint-to-pdf`) · PDF to PDF/A (`/pdf-to-pdfa`)

### Image Tools (3)
Resize Image to KB (`/resize-image-kb`) · Image Format Converter
(`/image-converter`) · WebP / HEIC Converter (`/webp-heic-converter`)

### Smart Tools (5)
Compress PDF to KB (`/compress-pdf-kb`) · Photo & Signature Maker
(`/photo-signature-maker`) · ID Card Combiner (`/id-card-combiner`) ·
Passport Photo Sheet (`/passport-photo-sheet`) · Exam Photo Maker
(`/exam-photo-maker`)

## Privacy Guarantees

- **100% Client-Side Processing:** All PDF and image operations run locally in browser memory using `pdf-lib`, `pdfjs-dist` (local worker at `/pdf.worker.min.mjs`), `jszip`, `@pdfsmaller/pdf-encrypt-lite`, and HTML5 Canvas.
- **No Server Uploads:** There are no file-upload API routes, backend storage, databases, or third-party processing services.
- **No File Persistence:** User-selected files and generated `Blob` outputs are never written to `localStorage`, `sessionStorage`, or Service Worker caches.

## Installation & Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Validation Commands

```bash
npm test
npm run lint
npx tsc --noEmit
npm run build
```

To run the Playwright browser smoke suite against a running local production server (`npm run start -- -p 3108`), ensure Python Playwright is installed and run:

```bash
py -3.14 tests/browser_smoke.py
```

## Environment Configuration

Copy `.env.example` to `.env.local` and set your production URL:

```bash
NEXT_PUBLIC_SITE_URL=https://kagojkit.in
```

This value drives `metadataBase`, canonical URLs, Open Graph URLs, `/sitemap.xml`, and `/robots.txt`.

## Production Build & Start

```bash
npm run build
npm run start
```

## PWA & Offline App Shell

- **Installable Manifest:** Served at `/manifest.webmanifest` with `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, and `/icon.svg`.
- **Safe Service Worker (`public/sw.js`):** Uses `kagojkit-shell-v2` and is registered in production via `PwaRegister`. Caches only same-origin static shell assets (`/_next/static/`, `/icon.svg`, `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, `/apple-touch-icon.png`, `/manifest.webmanifest`, `/pdf.worker.min.mjs`, `/`, `/offline`). Never caches `blob:` URLs, `POST` requests, user-uploaded files, or generated documents.
- **Offline Fallback & Limitations:** Uncached navigation requests fall back to `/offline` when offline. Tools and static routes work offline only if their page and static chunks were previously cached while online; unvisited routes show `/offline` until connectivity returns.
- **Updates:** When a new Service Worker is waiting, an in-app update banner prompts the user to reload safely.

## Deployment Compatibility & Instructions

- **Vercel (Recommended):**
  1. Push the repository to GitHub/GitLab/Bitbucket and import it into Vercel, or deploy from your local machine using the Vercel CLI.
  2. Set `NEXT_PUBLIC_SITE_URL` in **Project Settings → Environment Variables** (e.g. `https://kagojkit.in`). If omitted on Vercel, `siteConfig.url` automatically falls back to `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`.
  3. Keep the default Next.js Framework Preset (`npm run build`).
  4. `next.config.ts` applies security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), disables CDN caching on `/sw.js` (`no-cache, no-store, must-revalidate`), and caches `/pdf.worker.min.mjs`.
- **Standard Node.js Hosting:** Requires Node.js `>= 20`, run `npm ci && npm run build`, set `NEXT_PUBLIC_SITE_URL`, and start with `npm run start` (port `3000` by default).
- **Next.js App Router Production Mode (`output: "export"` not enabled):** All 39 tool routes (`● (SSG)`) and metadata/legal routes are statically prerendered during `next build`. `output: "export"` is intentionally not enabled because `next.config.ts` custom `headers()` and `opengraph-image` metadata generation require standard Next.js production hosting (Vercel or `next start`). No database, API routes, or server-side session state are used.

## Known Limitations

- **Protect PDF:** Uses RC4 128-bit standard PDF encryption (`PDFDocEncoding` / ASCII-Latin passwords). AES-256 encryption and re-encrypting already-encrypted PDFs are not supported.
- **Unlock PDF & Compress PDF to KB:** Re-render pages via `pdfjs-dist` + Canvas into JPEG-backed PDF pages (vector text is rasterized). Unlock PDF requires the document's authorized password.
- **Image Format Converter:** Supports JPG, PNG, and WebP via native browser Canvas codecs; HEIC/HEIF conversion is supported through the dedicated `/webp-heic-converter` tool using its local `heic2any` decoder.
- **Exact KB Targets:** Lossless PNG output and extreme KB targets may not be physically reachable; KagojKit reports the closest achievable output size honestly.

# PDFNova

Your All-in-One PDF & Image Toolkit — 100% client-side, privacy-first document and image utilities running directly in your browser.

## Features & All 18 Tool Routes

### PDF Tools (10)
| Tool | Route | Description |
| --- | --- | --- |
| Merge PDF | `/merge-pdf` | Combine multiple PDFs in selected order |
| Split PDF | `/split-pdf` | Extract page ranges or split all pages into a ZIP |
| Rotate PDF | `/rotate-pdf` | Rotate all or selected pages by 90°, 180°, or 270° |
| Delete PDF Pages | `/delete-pdf-pages` | Remove selected pages while preventing empty output |
| PDF to JPG | `/pdf-to-jpg` | Render PDF pages to JPG or ZIP via local PDF.js worker |
| JPG to PDF | `/jpg-to-pdf` | Convert JPG/JPEG images to A4, Letter, or Fit PDF |
| Protect PDF | `/protect-pdf` | Encrypt unencrypted PDFs with RC4 128-bit password |
| Unlock PDF | `/unlock-pdf` | Decrypt password-protected PDFs using authorized password |
| Add Watermark | `/watermark-pdf` | Stamp customizable diagonal/horizontal text watermarks |
| Add Page Numbers | `/page-numbers` | Insert formatted page numbers on top/bottom margins |

### Image Tools (3)
| Tool | Route | Description |
| --- | --- | --- |
| Resize Image to KB | `/resize-image-kb` | Iterative Canvas compression to KB/MB presets/custom sizes with before/after preview |
| Image Format Converter | `/image-converter` | Single or batch (ZIP) conversion among JPG, PNG, and WebP |
| WebP / HEIC Converter | `/webp-heic-converter` | Convert JPG, PNG, WebP, and HEIC/HEIF (`heic2any`) locally |

### Smart Tools (5)
| Tool | Route | Description |
| --- | --- | --- |
| Compress PDF to KB | `/compress-pdf-kb` | Iterative PDF page optimization toward target KB/MB with progress |
| Photo & Signature Maker | `/photo-signature-maker` | Resize/crop photo & signature with optional name/date strip |
| ID Card Combiner | `/id-card-combiner` | Arrange front and back ID images onto A4 portrait/landscape PDF (`jsPDF`) |
| Passport Photo Sheet | `/passport-photo-sheet` | Generate printable A4/4×6/custom passport photo sheets (PDF or JPG) |
| Exam Photo Maker | `/exam-photo-maker` | Interactive crop + custom pixel dimensions + Name & Date strip |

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
npm run lint
npx tsc --noEmit
npm run build
```

## Environment Configuration

Copy `.env.example` to `.env.local` and set your production URL:

```bash
NEXT_PUBLIC_SITE_URL=https://your-domain.com
```

This value drives `metadataBase`, canonical URLs, Open Graph URLs, `/sitemap.xml`, and `/robots.txt`.

## Production Build & Start

```bash
npm run build
npm run start
```

## PWA & Offline App Shell

- **Installable Manifest:** Served at `/manifest.webmanifest` with `/icon.svg`.
- **Safe Service Worker (`public/sw.js`):** Registered in production via `PwaRegister`. Caches only same-origin static shell assets (`/_next/static/`, `/icon.svg`, `/pdf.worker.min.mjs`, `/`, `/offline`). Never caches `blob:` URLs, `POST` requests, user-uploaded files, or generated documents.
- **Offline Fallback:** Uncached navigation requests fall back to `/offline` when offline.
- **Updates:** When a new Service Worker is waiting, an in-app update banner prompts the user to reload safely.

## Deployment Compatibility & Instructions

- **Vercel (Recommended):**
  1. Push the repository to GitHub/GitLab/Bitbucket and import it into Vercel, or deploy from your local machine using the Vercel CLI.
  2. Set `NEXT_PUBLIC_SITE_URL` in **Project Settings → Environment Variables** (e.g. `https://your-domain.com`). If omitted on Vercel, `siteConfig.url` automatically falls back to `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`.
  3. Keep the default Next.js Framework Preset (`npm run build`).
  4. `next.config.ts` applies security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), disables CDN caching on `/sw.js` (`no-cache, no-store, must-revalidate`), and caches `/pdf.worker.min.mjs`.
- **Standard Node.js Hosting:** Requires Node.js `>= 20`, run `npm ci && npm run build`, set `NEXT_PUBLIC_SITE_URL`, and start with `npm run start` (port `3000` by default).
- **Next.js App Router Production Mode:** All 18 tool routes are statically prerendered (`● (SSG)`) via `generateStaticParams()`. No database, API routes, or server-side session state are required.

## Known Limitations

- **Protect PDF:** Uses RC4 128-bit standard PDF encryption (`PDFDocEncoding` / ASCII-Latin passwords). AES-256 encryption and re-encrypting already-encrypted PDFs are not supported.
- **Unlock PDF & Compress PDF to KB:** Re-render pages via `pdfjs-dist` + Canvas into JPEG-backed PDF pages (vector text is rasterized). Unlock PDF requires the document's authorized password.
- **Image Format Converter:** Supports JPG, PNG, and WebP via native browser Canvas codecs; HEIC/HEIF is not supported without a dedicated decoder.
- **Exact KB Targets:** Lossless PNG output and extreme KB targets may not be physically reachable; PDFNova reports the closest achievable output size honestly.

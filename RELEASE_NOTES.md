# PDFNova — Release Notes (v0.1.0)

## Summary

Initial production release candidate for **PDFNova**, a 100% client-side PDF and Image utility web application built with Next.js 16 App Router, React 19, TypeScript (strict mode), and Tailwind CSS v4.

## Included Capabilities

- **10 PDF Tools:** Merge PDF, Split PDF, Rotate PDF, Delete PDF Pages, PDF to JPG, JPG to PDF, Protect PDF (RC4 128-bit), Unlock PDF (authorized password), Add Watermark, Add Page Numbers.
- **2 Image Tools:** Resize Image to Exact KB, Image Format Converter (JPG, PNG, WebP, single or batch ZIP).
- **4 Smart Tools:** Compress PDF to Exact KB, Photo & Signature Maker, ID Card Combiner, Passport Photo Sheet.
- **Discovery & UX:** Centralized 16-tool registry, Smart Instant Search with keyboard navigation, light/dark/system theme switching, responsive mobile/tablet/desktop layout.
- **SEO & PWA:** Dynamic `sitemap.xml`, `robots.txt`, canonical/OG/Twitter metadata, tool-specific FAQs with `FAQPage` JSON-LD, `manifest.webmanifest`, `/offline` fallback, and static-shell Service Worker (`public/sw.js`).

## Privacy & Security

- Zero server-side file uploads, API routes, or external processing calls.
- Zero `localStorage`/`sessionStorage` or Service Worker caching of user documents.
- Local `pdfjs-dist` worker (`/pdf.worker.min.mjs`) with no remote CDN dependency.
- Automatic Canvas disposal and `URL.revokeObjectURL` memory cleanup.

## Known Limitations

- Protect PDF uses RC4 128-bit encryption (ASCII/Latin passwords; AES-256 not supported).
- Unlock PDF and Compress PDF to KB rasterize pages via PDF.js + Canvas.
- Image Format Converter supports JPG, PNG, and WebP (HEIC excluded).


import type { Metadata } from "next";
import Link from "next/link";
import { DocumentStudioApp } from "@/components/studio/DocumentStudioApp";
import { siteConfig } from "@/config/site";
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildPageMetadata,
  buildWebApplicationSchema,
  serializeJsonLd,
} from "@/lib/seo";

const title = `Document Studio — ${siteConfig.name}`;
const description = `All-in-one client-side document scanner, perspective crop, enhance, PDF export, duplex print, passport photo, and ID card studio in ${siteConfig.name}.`;

export const metadata: Metadata = buildPageMetadata({
  title,
  description,
  path: "/document-studio",
});

const studioCapabilities = [
  {
    title: "Multi-Format Import & Project Backup",
    body: "Import JPG, PNG, and WebP images or extract pages from existing PDF documents directly in your browser. You can also export and restore a full workspace backup as a local ZIP file.",
  },
  {
    title: "Perspective Crop, Rotate & Reorder",
    body: "Use automatic boundary detection or drag four corner handles to straighten skewed camera scans. Rotate pages in 90-degree steps, duplicate, reorder, or remove pages in one workspace.",
  },
  {
    title: "Document Scan & Image Enhancement",
    body: "Apply Document Scan or BG Cleanup presets, fine-tune brightness, contrast, and sharpness, and compare results with a Before/After preview before saving.",
  },
  {
    title: "Flexible PDF Export & Print Layouts",
    body: "Export multi-page PDFs using A4, A3, A5, Letter, Legal, or custom millimeter dimensions with 1, 2, or 4 pages per sheet and adjustable margins.",
  },
  {
    title: "Photo Studio & ID Card Studio",
    body: "Prepare passport or exam photos with background color replacement and printable A4 grids, or place front and back ID card scans together on a single A4 sheet.",
  },
  {
    title: "Browser-Controlled Duplex Printing",
    body: "Configure front/back orientation, long-edge or short-edge flip guidance, and margins for printing. Final two-sided (duplex) paper feeding is controlled by your browser print dialog and printer hardware.",
  },
] as const;

const studioFaqs = [
  {
    question: "Are my scanned documents or ID cards uploaded to a server in Document Studio?",
    answer:
      "No. Document Studio runs 100% client-side in your browser memory using HTML5 Canvas and client-side PDF libraries. Your images and PDFs are not uploaded to remote servers.",
  },
  {
    question: "Which file formats can I import into Document Studio?",
    answer:
      "You can import JPG, PNG, and WebP images, import pages from PDF files, and restore previously saved Document Studio project backup ZIP archives.",
  },
  {
    question: "Which paper sizes are supported for PDF export?",
    answer:
      "Document Studio supports A4, A3, A5, Letter, Legal, and custom millimeter page sizes, along with 1, 2, or 4 images per sheet and configurable page margins.",
  },
  {
    question: "How does duplex printing work in the browser?",
    answer:
      "Document Studio arranges front and back pages with alignment and flip-edge guidance, then opens your browser print dialog. Actual automatic or manual two-sided printing depends on your printer driver and browser print settings.",
  },
] as const;

const studioFaqSchema = buildFaqSchema(studioFaqs);
const studioBreadcrumbSchema = buildBreadcrumbSchema([
  { name: siteConfig.name, url: siteConfig.url },
  { name: "Document Studio", url: `${siteConfig.url}/document-studio` },
]);
const studioWebAppSchema = buildWebApplicationSchema({
  name: title,
  description,
  url: `${siteConfig.url}/document-studio`,
  featureList: [
    "Multi-page document scanner and perspective crop",
    "Image enhancement and background cleanup",
    "Passport Photo and ID Card Studio",
    "Client-side PDF export and ZIP project backup",
  ],
});

export default function DocumentStudioPage() {
  return (
    <>
      {studioFaqSchema ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(studioFaqSchema) }}
        />
      ) : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(studioBreadcrumbSchema),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(studioWebAppSchema),
        }}
      />
      <DocumentStudioApp />

      <section
        aria-label="Document Studio guide and capabilities"
        className="container-app border-t border-border/70 py-10 sm:py-14"
      >
        <div className="mx-auto max-w-5xl space-y-10">
          <div className="space-y-3">
            <h2 className="heading-section text-foreground">
              About {siteConfig.name} Document Studio
            </h2>
            <p className="text-body max-w-3xl text-muted-foreground">
              {siteConfig.name} Document Studio combines multi-page document
              scanning, perspective correction, image cleanup, Photo Studio, ID
              Card layout, and printable PDF export in a single local browser
              workspace—without sign-ups or server file uploads.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {studioCapabilities.map((item) => (
              <article
                key={item.title}
                className="space-y-2 rounded-2xl border border-border bg-card p-5 shadow-xs"
              >
                <h3 className="text-base font-semibold text-card-foreground">
                  {item.title}
                </h3>
                <p className="text-muted-desc text-sm leading-relaxed">
                  {item.body}
                </p>
              </article>
            ))}
          </div>

          <div className="space-y-4">
            <h2 className="heading-section text-foreground">
              Document Studio Frequently Asked Questions
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {studioFaqs.map((faq) => (
                <article
                  key={faq.question}
                  className="space-y-2 rounded-2xl border border-border bg-card p-5 shadow-xs"
                >
                  <h3 className="text-sm font-semibold text-card-foreground">
                    {faq.question}
                  </h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {faq.answer}
                  </p>
                </article>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <Link href="/help" className="font-medium text-primary underline">
              Read Help Center Guides
            </Link>
            <Link href="/tutorials" className="font-medium text-primary underline">
              View Step-by-Step Tutorials
            </Link>
            <Link href="/privacy" className="font-medium text-primary underline">
              Privacy Policy
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

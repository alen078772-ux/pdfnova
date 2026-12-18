import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Cpu, FileCheck2, Globe, ShieldCheck } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `About ${siteConfig.name} — Client-Side PDF & Image Toolkit`,
  description: `Learn how ${siteConfig.name} provides free, browser-based PDF, image, photo ID, and document studio utilities without uploading user files to a server.`,
  path: "/about",
});

const capabilities = [
  {
    title: "PDF Utilities",
    description:
      "Merge, split, rotate, delete pages, add page numbers, add watermarks, protect with passwords, unlock with authorized passwords, convert PDF to JPG, and compress PDFs.",
  },
  {
    title: "Image & Format Tools",
    description:
      "Resize images to exact KB targets, convert JPG/PNG/WebP/HEIC/HEIF in the browser, and assemble JPG images into multi-page PDF documents.",
  },
  {
    title: "Smart ID & Print Workflows",
    description:
      "Prepare exam photos and signatures, combine front and back ID cards onto one sheet, build printable passport photo grids, and use the multi-page Document Studio.",
  },
] as const;

export default function AboutPage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb("About", "/about");

  return (
    <div className="container-app py-10 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
      <article className="mx-auto max-w-3xl space-y-8">
        <div className="space-y-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to all tools</span>
          </Link>

          <div className="inline-flex items-center gap-2 rounded-full border border-accent-privacy/25 bg-accent-privacy/10 px-3.5 py-1.5 text-xs font-semibold text-accent-privacy">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Browser-Based • No File Uploads</span>
          </div>

          <h1 className="heading-main text-foreground">About {siteConfig.name}</h1>
          <p className="text-body text-muted-foreground">
            {siteConfig.name} ({siteConfig.tagline}) is an independent web
            application published at{" "}
            <span className="font-medium text-foreground">{siteConfig.url}</span>{" "}
            to make everyday PDF, image, and printable document tasks simple,
            fast, and private.
          </p>
        </div>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          <div className="flex items-center gap-2 text-card-foreground">
            <Cpu className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="heading-section">How Browser-Based Processing Works</h2>
          </div>
          <p className="text-muted-desc leading-relaxed">
            When you open a tool on {siteConfig.name} and select a PDF or image,
            your browser reads and processes the file directly in local device
            memory using client-side web technologies such as HTML5 Canvas and
            JavaScript PDF libraries. Your documents are not uploaded to{" "}
            {siteConfig.name} servers, and there are no user accounts or remote
            document storage databases.
          </p>
          <p className="text-muted-desc leading-relaxed">
            Generated outputs stay in temporary browser memory (such as Blob URLs)
            until you download them or close the tab. Because processing runs on
            your own device, speed and maximum file capacity depend on your
            device hardware and browser memory.
          </p>
        </section>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          <div className="flex items-center gap-2 text-card-foreground">
            <FileCheck2 className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="heading-section">What You Can Do with {siteConfig.name}</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {capabilities.map((item) => (
              <div
                key={item.title}
                className="space-y-1.5 rounded-xl border border-border/80 bg-background p-4"
              >
                <h3 className="text-sm font-semibold text-foreground">
                  {item.title}
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          <div className="flex items-center gap-2 text-card-foreground">
            <Globe className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="heading-section">Publisher & Transparency</h2>
          </div>
          <p className="text-muted-desc leading-relaxed">
            {siteConfig.name} is maintained as a free web utility suite focused on
            accessible document preparation—especially for forms, exam uploads,
            ID cards, and printable A4 sheets—with bilingual English and Bengali
            guidance in our{" "}
            <Link href="/help" className="font-medium text-primary underline">
              Help Center
            </Link>{" "}
            and{" "}
            <Link href="/tutorials" className="font-medium text-primary underline">
              Tutorials
            </Link>
            .
          </p>
          <div className="flex flex-wrap gap-3 pt-1 text-sm">
            <Link href="/document-studio" className="font-medium text-primary underline">
              Open Document Studio
            </Link>
            <Link href="/privacy" className="font-medium text-primary underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="font-medium text-primary underline">
              Terms of Service
            </Link>
            <Link href="/contact" className="font-medium text-primary underline">
              Contact Information
            </Link>
          </div>
        </section>
      </article>
    </div>
  );
}

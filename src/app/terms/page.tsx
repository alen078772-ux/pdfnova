import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Terms of Service | ${siteConfig.name}`,
  description: `Terms of Service governing your use of ${siteConfig.name}'s client-side PDF and image browser utilities.`,
  path: "/terms",
});

const termsSections = [
  {
    title: "1. Acceptable Use",
    body: `By accessing or using ${siteConfig.name}, you agree to use the tools only for lawful purposes and in a manner that does not interfere with the availability or normal operation of the website for others.`,
  },
  {
    title: "2. File Ownership & User Responsibility",
    body: `You retain full ownership and responsibility for all documents, photos, and other files you select and process with ${siteConfig.name}. You are solely responsible for ensuring that you have the legal right and authorization to view, modify, convert, watermark, encrypt, or unlock any file you process—including entering authorized passwords when using Unlock PDF.`,
  },
  {
    title: "3. Processing Limitations & Output Verification",
    body: `All ${siteConfig.name} tools run locally in your web browser and depend on your browser's capabilities, available device memory, and supported file formats. Certain operations—such as rasterizing pages during compression or unlocking, or aiming for strict KB targets with lossless formats—have technical limits. Always review and verify generated outputs before submitting or sharing important documents.`,
  },
  {
    title: "4. Service Availability",
    body: `${siteConfig.name} is provided as a free browser-based utility suite. Features, supported tools, and offline availability may be updated, modified, or discontinued at any time without prior notice.`,
  },
  {
    title: "5. Disclaimers",
    body: `${siteConfig.name} is provided on an "as is" and "as available" basis without warranties of any kind, whether express or implied, including implied warranties of merchantability, fitness for a particular purpose, or non-infringement. Keep backup copies of your original files before processing.`,
  },
  {
    title: "6. Updates to These Terms",
    body: `These Terms of Service may be revised periodically. Continued use of ${siteConfig.name} after updated terms are posted on this page constitutes acceptance of the revised terms.`,
  },
] as const;

export default function TermsPage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb(
    "Terms of Service",
    "/terms"
  );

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

          <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary">
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{siteConfig.name} Usage Terms</span>
          </div>

          <h1 className="heading-main text-foreground">Terms of Service</h1>
          <p className="text-body text-muted-foreground">
            Please read these terms carefully before using {siteConfig.name}{" "}
            client-side PDF and image tools.
          </p>
        </div>

        <div className="space-y-6 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          {termsSections.map((section) => (
            <section key={section.title} className="space-y-2">
              <h2 className="heading-section text-card-foreground">
                {section.title}
              </h2>
              <p className="text-muted-desc leading-relaxed">{section.body}</p>
            </section>
          ))}
        </div>

        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/about" className="font-medium text-primary underline">
            About {siteConfig.name}
          </Link>
          <Link href="/contact" className="font-medium text-primary underline">
            Contact Information
          </Link>
          <Link href="/privacy" className="font-medium text-primary underline">
            Privacy Policy
          </Link>
        </div>
      </article>
    </div>
  );
}

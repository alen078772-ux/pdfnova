import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BookOpen, Info, Mail, ShieldCheck } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Contact ${siteConfig.name} — Support & Inquiries`,
  description: `Official contact and support channel status for ${siteConfig.name}, plus links to documentation, privacy policy, and terms of service.`,
  path: "/contact",
});

export default function ContactPage() {
  const supportEmail = siteConfig.supportEmail;
  const breadcrumbSchema = buildStaticPageBreadcrumb("Contact", "/contact");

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
            <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Support &amp; Inquiries</span>
          </div>

          <h1 className="heading-main text-foreground">Contact {siteConfig.name}</h1>
          <p className="text-body text-muted-foreground">
            Information about reaching {siteConfig.name} and finding self-service
            guides for our client-side PDF and image utilities.
          </p>
        </div>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          <div className="flex items-center gap-2 text-card-foreground">
            <Info className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="heading-section">Official Support Channel</h2>
          </div>

          {supportEmail ? (
            <div className="space-y-3">
              <p className="text-muted-desc leading-relaxed">
                For general feedback, bug reports, or policy inquiries regarding{" "}
                {siteConfig.name}, you can contact us directly at:
              </p>
              <a
                href={`mailto:${supportEmail}`}
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-secondary"
              >
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{supportEmail}</span>
              </a>
              <p className="text-xs text-muted-foreground">
                Please do not attach sensitive personal documents to support
                emails unless specifically requested—{siteConfig.name} tools run
                locally in your browser and never require file uploads.
              </p>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-border/80 bg-background p-4">
              <p className="text-sm font-medium text-foreground">
                Official support contact channel is not yet published.
              </p>
              <p className="text-muted-desc leading-relaxed">
                A verified support email address is not currently configured for
                this deployment of {siteConfig.name}. Rather than providing an
                unmonitored form, this page will display the official contact
                address once it is published in site configuration.
              </p>
            </div>
          )}
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center gap-2 text-card-foreground">
              <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold">Help &amp; Guides</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Browse step-by-step English and Bengali instructions for Document
              Studio, Photo Studio, ID Card layouts, and PDF tools.
            </p>
            <div className="flex gap-3 pt-1 text-xs font-medium">
              <Link href="/help" className="text-primary underline">
                Help Center
              </Link>
              <Link href="/tutorials" className="text-primary underline">
                Tutorials
              </Link>
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center gap-2 text-card-foreground">
              <ShieldCheck className="h-4 w-4 text-accent-privacy" aria-hidden="true" />
              <h2 className="text-base font-semibold">Privacy &amp; Terms</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Review how {siteConfig.name} handles local browser processing,
              temporary Blob URLs, and usage terms.
            </p>
            <div className="flex gap-3 pt-1 text-xs font-medium">
              <Link href="/about" className="text-primary underline">
                About
              </Link>
              <Link href="/privacy" className="text-primary underline">
                Privacy Policy
              </Link>
              <Link href="/terms" className="text-primary underline">
                Terms of Service
              </Link>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
}

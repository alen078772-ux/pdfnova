import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DonationPanel } from "@/components/donation/DonationPanel";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Support ${siteConfig.name} — Voluntary UPI Donation`,
  description: `Support ${siteConfig.name} voluntarily via UPI while keeping all PDF, image, and document tools 100% free and client-side.`,
  path: "/donate",
});

export default function DonatePage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb("Support", "/donate");

  return (
    <div className="container-app py-10 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
      <div className="mx-auto max-w-3xl space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to all tools</span>
        </Link>

        <div className="space-y-2">
          <h1 className="heading-main text-foreground">
            Support {siteConfig.name}
          </h1>
          <p className="text-body text-muted-foreground">
            {siteConfig.name} is free to use without sign-ups or file uploads.
            Voluntary contributions help keep the platform running.
          </p>
        </div>

        <DonationPanel />
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { AppWindow, CheckCircle2, Info, Laptop, ShieldCheck } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildSoftwareApplicationSchema,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Software & Web App Info — ${siteConfig.name}`,
  description: `Information about ${siteConfig.name}'s browser-based PWA installation, offline-ready app shell, and current status of standalone desktop installers.`,
  path: "/software",
});

const pwaSteps = [
  "Open KagojKit in Chrome, Edge, or another Chromium-based browser on desktop or Android.",
  "Select the Install icon in the browser address bar (or Add to Home Screen in the browser menu).",
  "Launch KagojKit in its own standalone window while keeping all PDF and image processing 100% local in your browser.",
] as const;

export default function SoftwarePage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb(
    "Software Center",
    "/software"
  );
  const softwareAppSchema = buildSoftwareApplicationSchema({
    name: `${siteConfig.name} Web App`,
    description: `Installable Progressive Web App (PWA) for client-side PDF, image, and document processing in ${siteConfig.name}.`,
    url: `${siteConfig.url}/software`,
    featureList: [
      "Installable PWA for desktop and mobile browsers",
      "Offline-ready static app shell",
      "100% client-side file processing",
    ],
  });

  return (
    <div className="container-app space-y-8 py-10 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(softwareAppSchema) }}
      />
      <div className="mx-auto max-w-3xl space-y-3">
        <span className="text-label inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-primary">
          <AppWindow className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Software &amp; App Info</span>
        </span>
        <h1 className="heading-main text-foreground">
          {siteConfig.name} Software Center
        </h1>
        <p className="text-body text-muted-foreground">
          {siteConfig.name} runs directly in your web browser with zero
          installation required. Standalone desktop installers are not currently
          published on this site.
        </p>
      </div>

      <div className="mx-auto grid max-w-3xl gap-6">
        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
          <div className="flex items-center gap-2 text-card-foreground">
            <Info className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="heading-section">Desktop Installer Availability</h2>
          </div>
          <p className="text-muted-desc leading-relaxed">
            Verified standalone desktop installers are not currently published
            for download. To protect users from unverified binaries,{" "}
            {siteConfig.name} does not host placeholder download links or
            third-party mirrors.
          </p>
          <p className="text-muted-desc leading-relaxed">
            All document scanning, perspective cropping, PDF merging, splitting,
            compression, photo background editing, and ID card layout tools are
            available immediately in{" "}
            <Link href="/document-studio" className="font-medium text-primary underline">
              KagojKit Document Studio
            </Link>{" "}
            and our{" "}
            <Link href="/" className="font-medium text-primary underline">
              individual tool pages
            </Link>
            .
          </p>
        </section>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
          <div className="flex items-center gap-2 text-card-foreground">
            <Laptop className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="heading-section">
              Install {siteConfig.name} as a Desktop or Mobile Web App (PWA)
            </h2>
          </div>
          <p className="text-muted-desc leading-relaxed">
            If you prefer a dedicated app icon and standalone window on Windows,
            macOS, Linux, or Android, you can install {siteConfig.name} directly
            through your browser as a Progressive Web App:
          </p>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            {pwaSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <div className="grid gap-3 pt-2 sm:grid-cols-2">
            <div className="flex items-start gap-2 rounded-xl border border-border/80 bg-background p-3.5 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-privacy" aria-hidden="true" />
              <span>
                Files stay in your browser memory—no server upload or account is
                needed.
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-border/80 bg-background p-3.5 text-xs text-muted-foreground">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                Static app shell assets are cached for faster repeat launches.
              </span>
            </div>
          </div>
        </section>

        <section className="flex flex-wrap gap-4 text-sm">
          <Link href="/document-studio" className="font-medium text-primary underline">
            Open Document Studio
          </Link>
          <Link href="/help" className="font-medium text-primary underline">
            Help Center
          </Link>
          <Link href="/tutorials" className="font-medium text-primary underline">
            Tutorials
          </Link>
        </section>
      </div>
    </div>
  );
}

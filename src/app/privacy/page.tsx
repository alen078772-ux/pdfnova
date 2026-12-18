import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Privacy Policy | ${siteConfig.name}`,
  description: `${siteConfig.name} processes PDFs and images locally in your browser without uploading your files to remote servers.`,
  path: "/privacy",
});

const privacySections = [
  {
    title: "1. Local Browser-Based File Processing",
    body: `${siteConfig.name} is built around 100% client-side execution. When you select a PDF or image in any tool, the file is read and processed directly inside your browser memory on your own device. Files are not uploaded to ${siteConfig.name} servers, and there are no file-upload API routes, user accounts, or remote document databases.`,
  },
  {
    title: "2. Data Handling & Document Retention",
    body: `Because processing occurs locally on your device, ${siteConfig.name} does not collect, view, store, or retain copies of the documents or images you process. Generated outputs exist only as temporary in-memory browser objects (such as Blob URLs) until you download them or close/reload the tab.`,
  },
  {
    title: "3. Local Storage, Cookies, Advertising & Service Worker Caching",
    body: `${siteConfig.name} stores your light/dark theme preference and optional advertising consent choice in browser local storage. When Google AdSense is disabled, no advertising scripts or ad cookies are loaded. If Google AdSense is enabled and you grant consent, Google and its partners may use cookies or device identifiers to serve and measure ads (you can manage ad personalization at https://adssettings.google.com). User-selected PDFs and images are never uploaded to or shared with Google AdSense or any advertising network. If the PWA Service Worker is active, it caches only static app shell assets and explicitly skips user files, generated documents, and blob URLs.`,
  },
  {
    title: "4. Hosting & Standard Network Requests",
    body: `When you load the ${siteConfig.name} website itself, standard HTTP request metadata (such as requested page URL, IP address, user agent, and timestamp) may be processed by the hosting and CDN infrastructure delivering the static pages and assets. Your selected PDFs and images are never part of those network requests.`,
  },
  {
    title: "5. Security Considerations",
    body: `Keeping file processing on your own device eliminates server-side transmission and storage exposure for your documents. You remain responsible for securing your own device, browser session, and downloaded files, especially when using shared or public computers.`,
  },
  {
    title: "6. Policy Updates",
    body: `This Privacy Policy may be updated from time to time to reflect changes in ${siteConfig.name} features or browser capabilities. Updated versions take effect when published on this page.`,
  },
] as const;

export default function PrivacyPage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb(
    "Privacy Policy",
    "/privacy"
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

          <div className="inline-flex items-center gap-2 rounded-full border border-accent-privacy/25 bg-accent-privacy/10 px-3.5 py-1.5 text-xs font-semibold text-accent-privacy">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>100% Client-Side • Zero File Uploads</span>
          </div>

          <h1 className="heading-main text-foreground">Privacy Policy</h1>
          <p className="text-body text-muted-foreground">
            {siteConfig.name} ({siteConfig.tagline}) is designed so your PDFs and
            images stay on your device from start to finish.
          </p>
        </div>

        <div className="space-y-6 rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
          {privacySections.map((section) => (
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
          <Link href="/terms" className="font-medium text-primary underline">
            Terms of Service
          </Link>
        </div>
      </article>
    </div>
  );
}

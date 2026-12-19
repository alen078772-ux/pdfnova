import type { Metadata } from "next";
import Link from "next/link";
import { Layers, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { AdSlot } from "@/components/ads/AdSlot";
import { SmartSearch } from "@/components/home/SmartSearch";
import { ToolCard } from "@/components/home/ToolCard";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { siteConfig } from "@/config/site";
import { getPopularTools, getToolsByCategory, tools } from "@/config/tools";
import { buildFaqSchema, buildPageMetadata, buildSoftwareApplicationSchema, serializeJsonLd } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `${siteConfig.name} — ${siteConfig.tagline}`,
  description: siteConfig.description,
  path: "/",
});

const whyFeatures = [
  {
    title: "Privacy-First Browser Processing",
    description:
      "KagojKit is designed around 100% client-side execution so your documents and photos are intended to stay on your own device.",
    icon: ShieldCheck,
    accentClass: "text-accent-privacy bg-accent-privacy/10",
  },
  {
    title: "Simple, Focused Workflow",
    description:
      "Clean interfaces without account walls or clutter—pick a tool, adjust your options, and get the output you need.",
    icon: Zap,
    accentClass: "text-accent-image bg-accent-image/10",
  },
  {
    title: "Everyday & Form-Ready Utilities",
    description:
      `From merging PDFs to resizing photos to exact KB limits and preparing passport sheets, all ${tools.length} utilities live in one place.`,
    icon: Layers,
    accentClass: "text-accent-smart bg-accent-smart/10",
  },
] as const;

const homeFaqs = [
  {
    question: "Are my files uploaded to KagojKit servers?",
    answer:
      "No. All KagojKit tools run 100% locally in your browser using client-side JavaScript, Canvas, and WebAssembly. Your PDFs, images, and documents never leave your device.",
  },
  {
    question: "Is KagojKit free to use?",
    answer:
      "Yes. All 39 PDF, image, and smart document tools are completely free with no sign-ups, accounts, or usage limits.",
  },
  {
    question: "Does KagojKit work offline?",
    answer:
      "Yes. Once loaded, the app shell and tools work offline via Service Worker caching. Note that user files and generated documents are never cached—only static assets are.",
  },
  {
    question: "Which browsers are supported?",
    answer:
      "KagojKit works in all modern browsers: Chrome, Edge, Firefox, Safari (macOS/iOS), and other Chromium/WebKit-based browsers. JavaScript and WebAssembly must be enabled.",
  },
  {
    question: "Can I use KagojKit for commercial purposes?",
    answer:
      "Yes. KagojKit tools are free for personal and commercial use. You retain full ownership of your processed documents. See Terms of Service for details.",
  },
] as const;

const homeFaqSchema = buildFaqSchema(homeFaqs);

export default function Home() {
  const popularTools = getPopularTools();
  const pdfTools = getToolsByCategory("pdf");
  const imageTools = getToolsByCategory("image");
  const smartTools = getToolsByCategory("smart");

  const softwareAppSchema = buildSoftwareApplicationSchema({
    name: siteConfig.name,
    description: siteConfig.description,
    url: siteConfig.url,
    featureList: [
      `${tools.length} browser-local PDF, image, and smart document utilities`,
      "100% client-side processing with zero server uploads",
      "Document Studio with perspective crop, photo grid, and ID card layout",
    ],
  });

  return (
    <div className="container-app space-y-16 py-10 sm:space-y-20 sm:py-16">
      {homeFaqSchema ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(homeFaqSchema),
          }}
        />
      ) : null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(softwareAppSchema),
        }}
      />
      {/* Hero Section */}
      <section
        aria-labelledby="hero-heading"
        className="mx-auto max-w-3xl space-y-6 text-center"
      >
        <div className="inline-flex items-center gap-2 rounded-full border border-accent-privacy/25 bg-accent-privacy/10 px-3.5 py-1.5 text-xs font-semibold text-accent-privacy sm:text-sm">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>100% Private • Browser-Based Processing</span>
        </div>

        <div className="space-y-3">
          <h1 id="hero-heading" className="heading-main text-foreground">
            Fast, Private PDF &amp; Image Tools in Your Browser
          </h1>
          <p className="text-body mx-auto max-w-2xl text-muted-foreground">
            Merge, split, convert, and optimize documents and images with a
            clean toolkit built so files stay in your browser—no sign-ups or
            server uploads required.
          </p>
        </div>

        <div className="pt-2">
          <SmartSearch />
        </div>

        <p className="text-xs text-muted-foreground">
          Built with a client-side architecture so your files remain on your
          device.
        </p>
      </section>

      {/* Popular Tools */}
      <section aria-labelledby="popular-tools-heading" className="space-y-6">
        <SectionHeading
          id="popular-tools-heading"
          title="Popular Tools"
          description="Quick access to the most frequently used PDF, image, and smart document utilities."
          actionLabel="View all tools"
          actionHref="/"
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {popularTools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}
        </div>
      </section>

      <AdSlot slot="headerBanner" />

      {/* PDF Tools Section */}
      <section
        id="pdf-tools"
        aria-labelledby="pdf-tools-heading"
        className="scroll-mt-20 space-y-6"
      >
        <SectionHeading
          id="pdf-tools-heading"
          title="PDF Tools"
          description="Merge, split, rotate, convert, protect, and organize PDF files effortlessly."
          actionLabel="View all PDF tools"
          actionHref="/#pdf-tools"
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {pdfTools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}
        </div>
        <p className="text-center text-sm text-muted-foreground">
          <Link href="/" className="font-medium text-primary underline hover:no-underline">
            Browse all {pdfTools.length} PDF tools &rarr;
          </Link>
        </p>
      </section>

      {/* Image Tools Section */}
      <section
        id="image-tools"
        aria-labelledby="image-tools-heading"
        className="scroll-mt-20 space-y-6"
      >
        <SectionHeading
          id="image-tools-heading"
          title="Image Tools"
          description="Resize photos to exact KB targets and convert between modern image formats."
          actionLabel="View all image tools"
          actionHref="/#image-tools"
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {imageTools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}
        </div>
        <p className="text-center text-sm text-muted-foreground">
          <Link href="/" className="font-medium text-primary underline hover:no-underline">
            Browse all {imageTools.length} image tools &rarr;
          </Link>
        </p>
      </section>

      {/* Smart Tools Section */}
      <section
        id="smart-tools"
        aria-labelledby="smart-tools-heading"
        className="scroll-mt-20 space-y-6"
      >
        <SectionHeading
          id="smart-tools-heading"
          title="Smart Tools"
          description="Purpose-built utilities for compressed PDFs, exam photos, ID cards, and passport sheets."
          actionLabel="View all smart tools"
          actionHref="/#smart-tools"
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {smartTools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}
        </div>
        <p className="text-center text-sm text-muted-foreground">
          <Link href="/" className="font-medium text-primary underline hover:no-underline">
            Browse all {smartTools.length} smart tools &rarr;
          </Link>
        </p>
      </section>

      <AdSlot slot="inContent" />

      {/* FAQ Section */}
      <section aria-labelledby="faq-heading" className="space-y-6 scroll-mt-20">
        <SectionHeading
          id="faq-heading"
          title="Frequently Asked Questions"
          description="Quick answers about how KagojKit works, privacy, and browser support."
        />
        <div className="grid gap-4 md:grid-cols-2">
          {homeFaqs.map((faq) => (
            <article
              key={faq.question}
              className="rounded-2xl border border-border bg-card p-5 shadow-xs"
            >
              <h3 className="card-title text-card-foreground">{faq.question}</h3>
              <p className="text-muted-desc mt-2">{faq.answer}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Why KagojKit Section */}
      <section
        id="about"
        aria-labelledby="about-heading"
        className="scroll-mt-20 space-y-8 rounded-3xl border border-border bg-card p-6 shadow-xs sm:p-8 lg:p-10"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <span className="text-label inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-primary">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Why KagojKit
            </span>
            <h2 id="about-heading" className="heading-section text-card-foreground">
              Designed for Privacy, Speed, and Everyday Simplicity
            </h2>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {whyFeatures.map((feature) => {
            const Icon = feature.icon;
            return (
              <div
                key={feature.title}
                className="space-y-3 rounded-2xl border border-border bg-background p-5"
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${feature.accentClass}`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="card-title text-foreground">{feature.title}</h3>
                <p className="text-muted-desc">{feature.description}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

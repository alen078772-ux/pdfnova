import type { Metadata } from "next";
import { isPreviewEnvironment, siteConfig } from "@/config/site";
import type { ToolFaqItem } from "@/config/tool-faqs";
import type { ToolDefinition } from "@/types/tool";

/**
 * Safely serialize structured data for inline <script type="application/ld+json"> tags.
 * Escapes "<" to prevent premature </script> termination.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

interface PageMetadataOptions {
  readonly title: string;
  readonly description: string;
  readonly path: string;
  readonly index?: boolean;
  readonly openGraphType?: "website" | "article";
  readonly twitterCard?: "summary" | "summary_large_image";
  readonly ogImageAlt?: string;
}

/**
 * Build consistent Next.js Metadata with canonical, Open Graph, Twitter, and robots tags.
 */
export function buildPageMetadata({
  title,
  description,
  path,
  index = true,
  openGraphType = "website",
  twitterCard = "summary_large_image",
  ogImageAlt,
}: PageMetadataOptions): Metadata {
  const fullUrl = path.startsWith("http") ? path : `${siteConfig.url}${path}`;
  const imageAlt = ogImageAlt ?? title;
  // Preview deployments are always noindex regardless of caller intent.
  const effectiveIndex = index && !isPreviewEnvironment();

  return {
    title,
    description,
    alternates: {
      canonical: fullUrl,
    },
    robots: effectiveIndex
      ? { index: true, follow: true }
      : { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: fullUrl,
      siteName: siteConfig.name,
      type: openGraphType,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: imageAlt,
        },
      ],
    },
    twitter: {
      card: twitterCard,
      title,
      description,
      images: [
        {
          url: "/opengraph-image",
          alt: imageAlt,
        },
      ],
    },
  };
}

interface ToolMetadataOptions {
  readonly tool: ToolDefinition;
  readonly categoryLabel: string;
}

/**
 * Build enhanced metadata specifically for tool pages with category context.
 */
export function buildToolPageMetadata({
  tool,
  categoryLabel,
}: ToolMetadataOptions): Metadata {
  const title = `${tool.name} — ${siteConfig.name}`;
  const description = tool.description;
  const fullUrl = `${siteConfig.url}${tool.href}`;
  const imageAlt = `${tool.name} — ${siteConfig.name} (${categoryLabel})`;

  return {
    title,
    description,
    alternates: {
      canonical: fullUrl,
    },
    robots: isPreviewEnvironment()
      ? { index: false, follow: false }
      : { index: true, follow: true },
    openGraph: {
      title,
      description,
      url: fullUrl,
      siteName: siteConfig.name,
      type: "website",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: imageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [
        {
          url: "/opengraph-image",
          alt: imageAlt,
        },
      ],
    },
    other: {
      "tool:category": tool.category,
      "tool:name": tool.name,
    },
  };
}

export function buildOrganizationSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: siteConfig.name,
    url: siteConfig.url,
    logo: `${siteConfig.url}/icon-192.png`,
    description: siteConfig.description,
  };
}

export function buildWebsiteSchema() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: siteConfig.name,
    url: siteConfig.url,
    description: siteConfig.description,
    inLanguage: siteConfig.defaultLanguage,
  };
}

export interface BreadcrumbItem {
  readonly name: string;
  readonly url: string;
}

export function buildBreadcrumbSchema(items: readonly BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export interface WebApplicationSchemaOptions {
  readonly name: string;
  readonly description: string;
  readonly url: string;
  readonly featureList?: readonly string[];
}

export function buildWebApplicationSchema({
  name,
  description,
  url,
  featureList,
}: WebApplicationSchemaOptions) {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name,
    description,
    url,
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any (Web Browser)",
    browserRequirements: "Requires JavaScript. Runs locally in modern browsers.",
    isAccessibleForFree: true,
    ...(featureList && featureList.length > 0 ? { featureList } : {}),
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };
}

export function buildSoftwareApplicationSchema({
  name,
  description,
  url,
  featureList,
}: WebApplicationSchemaOptions) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name,
    description,
    url,
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any (Web Browser)",
    isAccessibleForFree: true,
    ...(featureList && featureList.length > 0 ? { featureList } : {}),
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };
}

export function buildStaticPageBreadcrumb(name: string, path: string) {
  return buildBreadcrumbSchema([
    { name: "Home", url: siteConfig.url },
    { name, url: `${siteConfig.url}${path}` },
  ]);
}

export function buildFaqSchema(faqs: readonly ToolFaqItem[]) {
  if (faqs.length === 0) {
    return null;
  }
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

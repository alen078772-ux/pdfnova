import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import type { ToolFaqItem } from "@/config/tool-faqs";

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
}

/**
 * Build consistent Next.js Metadata with canonical, Open Graph, Twitter, and robots tags.
 */
export function buildPageMetadata({
  title,
  description,
  path,
  index = true,
}: PageMetadataOptions): Metadata {
  return {
    title,
    description,
    alternates: {
      canonical: path,
    },
    robots: index
      ? { index: true, follow: true }
      : { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: path,
      siteName: siteConfig.name,
      type: "website",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: title,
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
          alt: title,
        },
      ],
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

import type { Metadata } from "next";
import { siteConfig } from "@/config/site";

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
}

/**
 * Build consistent Next.js Metadata with canonical, Open Graph, and Twitter tags.
 */
export function buildPageMetadata({
  title,
  description,
  path,
}: PageMetadataOptions): Metadata {
  return {
    title,
    description,
    alternates: {
      canonical: path,
    },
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

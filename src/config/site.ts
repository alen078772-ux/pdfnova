export interface NavLink {
  readonly label: string;
  readonly href: string;
}

export interface SiteConfig {
  readonly name: string;
  readonly tagline: string;
  readonly description: string;
  readonly footerDescription: string;
  readonly defaultLanguage: string;
  readonly url: string;
  readonly navLinks: readonly NavLink[];
}

function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "http://localhost:3000";
}

/**
 * Centralized site metadata and navigation configuration for PDFNova.
 */
export const siteConfig: SiteConfig = {
  name: "PDFNova",
  tagline: "Your All-in-One PDF & Image Toolkit",
  description:
    "Fast, private, 100% client-side PDF and image utilities right in your browser.",
  footerDescription:
    "Free online PDF and image tools designed to make document tasks simple, fast and private.",
  defaultLanguage: "en",
  url: resolveSiteUrl(),
  navLinks: [
    { label: "All Tools", href: "/" },
    { label: "PDF Tools", href: "/#pdf-tools" },
    { label: "Image Tools", href: "/#image-tools" },
    { label: "About", href: "/#about" },
  ],
};

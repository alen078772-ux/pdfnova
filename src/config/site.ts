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
  readonly supportEmail: string | null;
  readonly navLinks: readonly NavLink[];
}

function resolveSupportEmail(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  if (!raw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
    return null;
  }
  return raw;
}

function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) {
    const cleaned = explicit.replace(/\/+$/, "");
    // Enforce canonical https://kagojkit.in if configured with http:// or www.
    if (/^https?:\/\/(www\.)?kagojkit\.in$/i.test(cleaned)) {
      return "https://kagojkit.in";
    }
    return cleaned;
  }
  return "https://kagojkit.in";
}

/**
 * Centralized site metadata and navigation configuration for KagojKit.
 */
export const siteConfig: SiteConfig = {
  name: "KagojKit",
  tagline: "Your Files. Your Tools. Your Privacy.",
  description:
    "Fast, private, 100% client-side PDF and image utilities right in your browser.",
  footerDescription:
    "Free online PDF and image tools designed to make document tasks simple, fast and private.",
  defaultLanguage: "en",
  url: resolveSiteUrl(),
  supportEmail: resolveSupportEmail(),
  navLinks: [
    { label: "All Tools", href: "/" },
    { label: "Document Studio", href: "/document-studio" },
    { label: "PDF Tools", href: "/#pdf-tools" },
    { label: "Image Tools", href: "/#image-tools" },
    { label: "Smart Tools", href: "/#smart-tools" },
    { label: "Help", href: "/help" },
    { label: "Support", href: "/donate" },
    { label: "About", href: "/about" },
    { label: "Contact", href: "/contact" },
  ],
};

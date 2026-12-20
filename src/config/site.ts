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

/**
 * Validates and resolves the site URL from environment variable.
 * Returns the canonical production URL as a safe fallback for any invalid/empty input.
 * 
 * Handles: undefined, empty, whitespace-only, malformed, protocol-only, and valid URLs.
 */
function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  
  // Handle undefined, empty, or whitespace-only values
  if (!explicit) {
    return "https://kagojkit.in";
  }
  
  // Handle protocol-less Vercel hostnames (e.g., "my-project.vercel.app")
  // These need http:// prefixed for URL parsing
  const protocolledUrl = explicit.startsWith("//") 
    ? `https:${explicit}` 
    : (explicit.startsWith("http") ? explicit : `https://${explicit}`);
  
  // Validate the URL - if invalid, fall back to production
  if (!isValidHttpUrl(protocolledUrl)) {
    return "https://kagojkit.in";
  }
  
  const url = new URL(protocolledUrl);
  
  // For kagojkit.in domain (with or without www.), enforce canonical HTTPS
  if (/^https?:\/\/(www\.)?kagojkit\.in$/i.test(explicit)) {
    return "https://kagojkit.in";
  }
  
  // Return the validated URL with protocol
  return url.toString();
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

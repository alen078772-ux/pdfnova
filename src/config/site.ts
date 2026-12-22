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

/**
 * Resolve the canonical site URL.
 *
 * Normalization rules (Phase G.48): the returned value is always a bare
 * origin (`scheme://host[:port]`) with no trailing slash, path, query,
 * fragment, or embedded credentials, so consumers can safely interpolate
 * `${siteConfig.url}/route` without producing double slashes or leaking
 * credential material into metadata. Any malformed, non-HTTP(S), or
 * credential-bearing input cannot throw and falls back / normalizes to a
 * safe HTTPS origin so a bad environment variable cannot break the build.
 */
export function resolveSiteUrl(): string {
  const fallback = "https://kagojkit.in";
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();

  if (!explicit) {
    return fallback;
  }

  // Reject any explicit non-HTTP(S) scheme (ftp:, file:, ...) outright.
  if (/^[a-z][a-z0-9+.-]*:/i.test(explicit) && !/^https?:\/\//i.test(explicit)) {
    return fallback;
  }

  const protocolledUrl = explicit.startsWith("//")
    ? `https:${explicit}`
    : /^https?:\/\//i.test(explicit)
      ? explicit
      : `https://${explicit}`;

  if (!isValidHttpUrl(protocolledUrl)) {
    return fallback;
  }

  const url = new URL(protocolledUrl);
  const hostname = url.hostname.toLowerCase();

  // Canonical production host: always https://kagojkit.in (www/http collapse).
  if (hostname === "kagojkit.in" || hostname === "www.kagojkit.in") {
    return fallback;
  }

  // Bare origin only: strips path, query, fragment, and userinfo.
  return url.origin;
}

const PRODUCTION_HOSTS: ReadonlySet<string> = new Set([
  "kagojkit.in",
  "www.kagojkit.in",
]);

/**
 * True when the current deployment must be treated as the production site:
 * Vercel production environment, or no Vercel environment with a production
 * host. Preview/development deployments and non-production hosts return
 * false so robots/metadata can force noindex (Phase G.48, Step 5).
 */
export function isProductionDeployment(): boolean {
  const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
  if (vercelEnv) {
    return vercelEnv === "production";
  }
  try {
    return PRODUCTION_HOSTS.has(new URL(resolveSiteUrl()).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isPreviewEnvironment(): boolean {
  return !isProductionDeployment();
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

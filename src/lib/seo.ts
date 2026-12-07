/**
 * Safely serialize structured data for inline <script type="application/ld+json"> tags.
 * Escapes "<" to prevent premature </script> termination.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

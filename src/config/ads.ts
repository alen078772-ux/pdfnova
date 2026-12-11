export type AdSlotKey = "headerBanner" | "inContent" | "toolResult";

export interface AdsConfig {
  readonly enabled: boolean;
  readonly clientId: string | null;
  readonly slots: Readonly<Record<AdSlotKey, string | null>>;
}

const CLIENT_ID_PATTERN = /^ca-pub-\d{10,20}$/;
const SLOT_ID_PATTERN = /^\d{6,20}$/;

/**
 * Validate a Google AdSense Publisher client ID (e.g. "ca-pub-1234567890123456").
 */
export function isValidAdSenseClientId(value: string | undefined): value is string {
  return Boolean(value && CLIENT_ID_PATTERN.test(value.trim()));
}

/**
 * Validate a Google AdSense numeric ad slot ID.
 */
export function isValidAdSenseSlotId(value: string | undefined): value is string {
  return Boolean(value && SLOT_ID_PATTERN.test(value.trim()));
}

/**
 * Resolve centralized AdSense configuration from environment variables.
 * Ads stay disabled unless explicitly enabled AND a valid Publisher ID is present.
 */
export function resolveAdsConfig(
  env: Readonly<Record<string, string | undefined>>
): AdsConfig {
  const flagEnabled = env.NEXT_PUBLIC_ADSENSE_ENABLED?.trim().toLowerCase() === "true";
  const rawClient = env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim();
  const clientId = isValidAdSenseClientId(rawClient) ? rawClient : null;

  const headerSlot = env.NEXT_PUBLIC_ADSENSE_SLOT_HEADER?.trim();
  const inContentSlot = env.NEXT_PUBLIC_ADSENSE_SLOT_IN_CONTENT?.trim();
  const toolResultSlot = env.NEXT_PUBLIC_ADSENSE_SLOT_TOOL_RESULT?.trim();

  const enabled = flagEnabled && clientId !== null;

  return {
    enabled,
    clientId: enabled ? clientId : null,
    slots: {
      headerBanner: enabled && isValidAdSenseSlotId(headerSlot) ? headerSlot : null,
      inContent: enabled && isValidAdSenseSlotId(inContentSlot) ? inContentSlot : null,
      toolResult: enabled && isValidAdSenseSlotId(toolResultSlot) ? toolResultSlot : null,
    },
  };
}

/**
 * Format an ads.txt entry for a validated AdSense Publisher ID.
 */
export function formatAdsTxtLine(clientId: string | null): string | null {
  if (!clientId || !isValidAdSenseClientId(clientId)) {
    return null;
  }
  const publisherId = clientId.replace(/^ca-/, "");
  return `google.com, ${publisherId}, DIRECT, f08c47fec0942fa0`;
}

/**
 * Single centralized AdSense configuration for KagojKit.
 */
export const adsConfig: AdsConfig = resolveAdsConfig({
  NEXT_PUBLIC_ADSENSE_ENABLED: process.env.NEXT_PUBLIC_ADSENSE_ENABLED,
  NEXT_PUBLIC_ADSENSE_CLIENT_ID: process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID,
  NEXT_PUBLIC_ADSENSE_SLOT_HEADER: process.env.NEXT_PUBLIC_ADSENSE_SLOT_HEADER,
  NEXT_PUBLIC_ADSENSE_SLOT_IN_CONTENT: process.env.NEXT_PUBLIC_ADSENSE_SLOT_IN_CONTENT,
  NEXT_PUBLIC_ADSENSE_SLOT_TOOL_RESULT: process.env.NEXT_PUBLIC_ADSENSE_SLOT_TOOL_RESULT,
});

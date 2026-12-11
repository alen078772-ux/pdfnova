"use client";

import Script from "next/script";
import { adsConfig } from "@/config/ads";
import { useAdConsent } from "@/components/ads/ad-consent";

/**
 * Conditionally loads the Google AdSense script only when ads are enabled
 * with a valid Publisher ID and the user has granted consent.
 */
export function AdSenseScript() {
  const consent = useAdConsent();

  if (!adsConfig.enabled || !adsConfig.clientId || consent !== "granted") {
    return null;
  }

  return (
    <Script
      id="kagojkit-adsense-script"
      async
      strategy="afterInteractive"
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
        adsConfig.clientId
      )}`}
    />
  );
}

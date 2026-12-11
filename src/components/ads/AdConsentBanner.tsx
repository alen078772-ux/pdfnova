"use client";

import Link from "next/link";
import { adsConfig } from "@/config/ads";
import { setAdConsent, useAdConsent } from "@/components/ads/ad-consent";

/**
 * Non-intrusive consent banner shown only when AdSense is configured and consent is unset.
 */
export function AdConsentBanner() {
  const consent = useAdConsent();

  if (!adsConfig.enabled || consent !== "unset") {
    return null;
  }

  return (
    <aside
      aria-label="Advertising consent"
      className="fixed right-4 bottom-4 left-4 z-40 mx-auto max-w-xl rounded-2xl border border-border bg-card p-4 text-sm text-card-foreground shadow-lg sm:left-auto"
    >
      <div className="space-y-3">
        <p className="text-muted-desc leading-relaxed">
          KagojKit processes all files locally in your browser. To support free
          tools, we can display Google AdSense ads if you consent to advertising
          cookies. See our{" "}
          <Link
            href="/privacy"
            className="font-medium text-primary underline underline-offset-2"
          >
            Privacy Policy
          </Link>
          .
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setAdConsent("denied")}
            className="inline-flex h-9 items-center justify-center rounded-lg border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Decline Ads
          </button>
          <button
            type="button"
            onClick={() => setAdConsent("granted")}
            className="inline-flex h-9 items-center justify-center rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Accept Ads
          </button>
        </div>
      </div>
    </aside>
  );
}

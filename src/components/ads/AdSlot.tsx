"use client";

import { useEffect, useRef } from "react";
import { adsConfig, type AdSlotKey } from "@/config/ads";
import { useAdConsent } from "@/components/ads/ad-consent";
import { cn } from "@/lib/utils";

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

export interface AdSlotProps {
  readonly slot: AdSlotKey;
  readonly className?: string;
}

const SLOT_FORMAT_STYLES: Record<AdSlotKey, string> = {
  headerBanner: "min-h-[100px]",
  inContent: "min-h-[250px]",
  toolResult: "min-h-[120px]",
};

/**
 * Reusable CLS-safe Google AdSense container completely isolated from file processing.
 * Renders nothing when AdSense is disabled, slot ID is missing, or consent is not granted.
 */
export function AdSlot({ slot, className }: AdSlotProps) {
  const consent = useAdConsent();
  const pushedRef = useRef(false);
  const slotId = adsConfig.slots[slot];

  const shouldRender =
    adsConfig.enabled &&
    Boolean(adsConfig.clientId) &&
    Boolean(slotId) &&
    consent === "granted";

  useEffect(() => {
    if (!shouldRender || pushedRef.current) {
      return;
    }
    try {
      window.adsbygoogle = window.adsbygoogle ?? [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      // Ignore AdSense initialization errors in blocked/offline browsers
    }
  }, [shouldRender]);

  if (!shouldRender || !adsConfig.clientId || !slotId) {
    return null;
  }

  return (
    <aside
      aria-label="Advertisement"
      className={cn(
        "w-full overflow-hidden rounded-2xl border border-border bg-card/60 p-3 text-center",
        SLOT_FORMAT_STYLES[slot],
        className
      )}
    >
      <p className="mb-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        Advertisement
      </p>
      <ins
        className="adsbygoogle block w-full"
        data-ad-client={adsConfig.clientId}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
}

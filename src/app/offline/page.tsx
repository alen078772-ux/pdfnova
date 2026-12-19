import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Offline — ${siteConfig.name}`,
  description: `Offline fallback page for ${siteConfig.name}.`,
  robots: {
    index: false,
    follow: false,
  },
};

export default function OfflinePage() {
  return (
    <div className="container-app flex flex-1 flex-col items-center justify-center py-20 text-center">
      <div className="max-w-md space-y-4 rounded-2xl border border-border bg-card p-8 shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <WifiOff className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="heading-section text-card-foreground">
          You are currently offline
        </h1>
        <p className="text-muted-desc">
          This route was not cached for offline viewing. Reconnect to load new
          pages, or return to the cached homepage to use previously loaded tools.
        </p>
        <p className="text-xs text-muted-foreground">
          Note: User files and generated documents are never cached by the
          service worker. On Safari/iOS, install KagojKit via Share &rarr; Add to
          Home Screen.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Go to Homepage
          </Link>
        </div>
      </div>
    </div>
  );
}

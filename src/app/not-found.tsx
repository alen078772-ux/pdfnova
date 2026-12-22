import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page Not Found — KagojKit",
  description: "The requested KagojKit page could not be found.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <section className="mx-auto w-full max-w-2xl px-4 py-16 text-center sm:py-24">
      <p className="text-sm font-semibold tracking-wide text-muted-desc uppercase">
        404
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
        Page not found
      </h1>
      <p className="mt-4 text-base text-muted-desc">
        The page you requested does not exist or may have moved. Your files are
        unaffected — KagojKit never uploads them.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Go to all tools
        </Link>
        <Link
          href="/document-studio"
          className="rounded-lg border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Open Document Studio
        </Link>
      </div>
    </section>
  );
}

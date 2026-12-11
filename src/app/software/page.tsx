import type { Metadata } from "next";
import Link from "next/link";
import { DownloadCloud, Info } from "lucide-react";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Software Center — ${siteConfig.name}`,
  description: `Software downloads and installation notes for Easy Docs and EG-Docs Editor on ${siteConfig.name}.`,
  alternates: { canonical: "/software" },
};

const softwareList = [
  {
    name: "Easy Docs",
    status: "Verified Official Download Link Pending",
    description:
      "Desktop document utility companion. Official verified installer link will be published here once released and checksum-verified.",
    steps: [
      "Download the official Easy Docs installer from the verified release link once published.",
      "Verify the file checksum/publisher before running the installer.",
      "Follow the on-screen setup wizard and launch Easy Docs.",
    ],
  },
  {
    name: "EG-Docs Editor",
    status: "Verified Official Download Link Pending",
    description:
      "Desktop document editor companion. Official verified installer link will be published here once released and checksum-verified.",
    steps: [
      "Download the official EG-Docs Editor package from the verified release link once published.",
      "Verify the file checksum/publisher before installation.",
      "Complete installation and open your local documents.",
    ],
  },
] as const;

export default function SoftwarePage() {
  return (
    <div className="container-app space-y-8 py-10 sm:py-16">
      <div className="mx-auto max-w-3xl space-y-3">
        <span className="text-label inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-primary">
          <DownloadCloud className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Software Center</span>
        </span>
        <h1 className="heading-main text-foreground">KagojKit Software Center</h1>
        <p className="text-body text-muted-foreground">
          Official desktop companion software and installation instructions. For
          instant browser-based editing with zero installation, use{" "}
          <Link href="/document-studio" className="font-medium text-primary underline">
            KagojKit Document Studio
          </Link>
          .
        </p>
      </div>

      <div className="mx-auto grid max-w-3xl gap-6">
        {softwareList.map((item) => (
          <section
            key={item.name}
            className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="heading-section text-card-foreground">{item.name}</h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.status}</span>
              </span>
            </div>
            <p className="text-muted-desc">{item.description}</p>
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Installation Instructions
              </h3>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                {item.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <button
              type="button"
              disabled
              className="inline-flex h-9 cursor-not-allowed items-center gap-2 rounded-lg border border-border bg-muted px-4 text-xs font-medium text-muted-foreground opacity-70"
            >
              <DownloadCloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download Link Pending Verification</span>
            </button>
          </section>
        ))}
      </div>
    </div>
  );
}

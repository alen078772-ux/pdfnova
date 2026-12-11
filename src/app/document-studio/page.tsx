import type { Metadata } from "next";
import { DocumentStudioApp } from "@/components/studio/DocumentStudioApp";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Document Studio — ${siteConfig.name}`,
  description: `All-in-one client-side document scanner, perspective crop, enhance, PDF export, duplex print, passport photo, and ID card studio in ${siteConfig.name}.`,
  alternates: {
    canonical: "/document-studio",
  },
  openGraph: {
    title: `Document Studio — ${siteConfig.name}`,
    description: `All-in-one client-side document scanner, crop, enhance, PDF export, photo & ID card studio in ${siteConfig.name}.`,
    url: "/document-studio",
    siteName: siteConfig.name,
    type: "website",
  },
};

export default function DocumentStudioPage() {
  return <DocumentStudioApp />;
}

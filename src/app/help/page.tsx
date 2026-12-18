import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, HelpCircle } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Help Center — ${siteConfig.name}`,
  description: `English and Bengali help guides, scanning tips, photo editing instructions, PDF export, and printing FAQs for ${siteConfig.name}.`,
  path: "/help",
});

const guides = [
  {
    title: "1. Document Scanning & Perspective Crop (ডকুমেন্ট স্ক্যান ও ক্রপ)",
    en: "Open Document Studio, click Add Images or Import PDF, then open the Crop tab. Click Auto Detect or drag the 4 corner handles and click Apply Perspective Crop.",
    bn: "Document Studio খুলে Add Images বা Import PDF-এ ক্লিক করুন, এরপর Crop ট্যাবে যান। Auto Detect চাপুন অথবা ৪টি কোণা হাতে ঠিক করে Apply Perspective Crop-এ ক্লিক করুন।",
  },
  {
    title: "2. Enhance & Background Cleanup (ছবি ও ডকুমেন্ট পরিষ্কার করা)",
    en: "In Enhance, choose Document Scan or BG Cleanup, adjust Brightness/Contrast/Sharpness, check Before/After, and click Apply.",
    bn: "Enhance ট্যাবে Document Scan বা BG Cleanup বেছে নিন, Brightness/Contrast ঠিক করুন, Before/After দেখে Apply-এ ক্লিক করুন।",
  },
  {
    title: "3. PDF Export & Paper Sizes (PDF এক্সপোর্ট)",
    en: "Open Export, pick A4, A3, A5, Letter, Legal, or Custom mm, set 1/2/4 images per sheet and margins, then click Export PDF.",
    bn: "Export ট্যাবে A4, Letter বা Custom মাপ নির্বাচন করুন, প্রতি পাতায় ছবির সংখ্যা ও মার্জিন সেট করে Export PDF চাপুন।",
  },
  {
    title: "4. Duplex / Both-Side Printing (উভয় দিকে প্রিন্ট)",
    en: "In Print, enable Both-Side, pick your Front page and Back image, adjust back scale/rotation, generate a 2-page Duplex PDF, or use Open Print Dialog and choose Two-Sided in your OS printer dialog.",
    bn: "Print ট্যাবে Both-Side চালু করে সামনের ও পেছনের ছবি যুক্ত করুন, Duplex PDF তৈরি করুন অথবা Open Print Dialog থেকে প্রিন্টারের Two-Sided অপশন ব্যবহার করুন।",
  },
] as const;

export default function HelpPage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb("Help Center", "/help");

  return (
    <div className="container-app space-y-8 py-10 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
      <div className="mx-auto max-w-3xl space-y-3">
        <span className="text-label inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-primary">
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>English &amp; বাংলা Help Center</span>
        </span>
        <h1 className="heading-main text-foreground">KagojKit Help Center</h1>
        <p className="text-body text-muted-foreground">
          Step-by-step instructions for scanning, photo editing, PDF export, and
          printing—100% locally in your browser.
        </p>
        <div className="flex flex-wrap gap-3 pt-1 text-sm">
          <Link href="/document-studio" className="font-medium text-primary underline">
            Open Document Studio
          </Link>
          <Link href="/tutorials" className="font-medium text-primary underline">
            View Full Tutorials
          </Link>
          <Link href="/software" className="font-medium text-primary underline">
            Software Center
          </Link>
          <Link href="/donate" className="font-medium text-primary underline">
            Support KagojKit
          </Link>
        </div>
      </div>

      <div className="mx-auto grid max-w-3xl gap-4">
        {guides.map((g) => (
          <section
            key={g.title}
            className="space-y-2 rounded-2xl border border-border bg-card p-6 shadow-xs"
          >
            <h2 className="card-title flex items-center gap-2 text-card-foreground">
              <HelpCircle className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>{g.title}</span>
            </h2>
            <p className="text-muted-desc">{g.en}</p>
            <p className="text-muted-desc border-t border-border pt-2">{g.bn}</p>
          </section>
        ))}
      </div>
    </div>
  );
}

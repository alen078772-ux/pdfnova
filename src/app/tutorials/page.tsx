import type { Metadata } from "next";
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { siteConfig } from "@/config/site";
import {
  buildPageMetadata,
  buildStaticPageBreadcrumb,
  serializeJsonLd,
} from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: `Tutorials — ${siteConfig.name}`,
  description: `English and Bengali tutorials for ${siteConfig.name} Document Studio, Photo Studio, ID Card Studio, and PDF tools.`,
  path: "/tutorials",
});

const tutorials = [
  {
    title: "Passport & Exam Photo Tutorial (পাসপোর্ট ও পরীক্ষার ছবি তৈরি)",
    stepsEn: [
      "Open Document Studio → Photo Studio (or /exam-photo-maker).",
      "Import a portrait photo taken against a plain wall.",
      "Choose White, Blue, or Custom background replacement and adjust sensitivity.",
      "Pick Passport (35×45 mm) or Exam Photo, set rows/columns, and Export A4 Sheet (PDF).",
    ],
    stepsBn: [
      "Document Studio → Photo Studio খুলুন এবং সাধারণ ব্যাকগ্রাউন্ডের ছবি আপলোড করুন।",
      "White, Blue বা পছন্দমতো ব্যাকগ্রাউন্ড রঙ নির্বাচন করুন।",
      "Passport বা Exam Photo মাপ ও A4 গ্রিড ঠিক করে PDF ডাউনলোড করুন।",
    ],
  },
  {
    title: "ID Card Front & Back Print Tutorial (আইডি কার্ড প্রিন্ট টিউটোরিয়াল)",
    stepsEn: [
      "Open Document Studio → ID Card Studio.",
      "Select Aadhaar, PAN, Voter ID, or Generic template and Front + Back on A4 or PVC layout.",
      "Import Front and Back images, click Auto Crop if needed, optionally click Mask Aadhaar No., and Export ID PDF.",
    ],
    stepsBn: [
      "ID Card Studio-তে Aadhaar, PAN, বা Voter ID টেমপ্লেট বেছে নিন।",
      "সামনের ও পেছনের ছবি আপলোড করে Auto Crop বা প্রয়োজনে Mask Aadhaar No. ব্যবহার করুন।",
      "Export ID PDF চাপুন এবং প্রিন্ট করুন।",
    ],
  },
] as const;

export default function TutorialsPage() {
  const breadcrumbSchema = buildStaticPageBreadcrumb(
    "Tutorials",
    "/tutorials"
  );

  return (
    <div className="container-app space-y-8 py-10 sm:py-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
      <div className="mx-auto max-w-3xl space-y-3">
        <span className="text-label inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-primary">
          <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
          <span>English &amp; বাংলা Tutorials</span>
        </span>
        <h1 className="heading-main text-foreground">KagojKit Tutorials</h1>
        <p className="text-body text-muted-foreground">
          Practical step-by-step guides in English and Bengali.
        </p>
        <Link
          href="/document-studio"
          className="inline-block text-sm font-medium text-primary underline"
        >
          Launch Document Studio &rarr;
        </Link>
      </div>

      <div className="mx-auto grid max-w-3xl gap-6">
        {tutorials.map((t) => (
          <article
            key={t.title}
            className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs"
          >
            <h2 className="heading-section text-card-foreground">{t.title}</h2>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
              {t.stepsEn.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <ol className="list-decimal space-y-1.5 border-t border-border pt-3 pl-5 text-sm text-muted-foreground">
              {t.stepsBn.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </article>
        ))}
      </div>
    </div>
  );
}

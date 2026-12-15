import Link from "next/link";
import { FileCheck2, HelpCircle, Lock, Sparkles } from "lucide-react";
import { ToolCard } from "@/components/home/ToolCard";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { getToolUploadConfig } from "@/config/tool-configs";
import { toolSeoDetails } from "@/config/tool-faqs";
import { getToolById } from "@/config/tools";
import { buildFaqSchema, serializeJsonLd } from "@/lib/seo";
import type { ToolDefinition } from "@/types/tool";

export interface ToolSeoSectionsProps {
  readonly tool: ToolDefinition;
}

/**
 * Server-rendered tool guide, format & privacy summary, FAQ section,
 * FAQPage JSON-LD, and related tool internal links.
 */
export function ToolSeoSections({ tool }: ToolSeoSectionsProps) {
  const details = toolSeoDetails[tool.id];
  const uploadConfig = getToolUploadConfig(tool.id);

  const relatedTools = (details?.relatedToolIds ?? [])
    .map((id) => getToolById(id))
    .filter((item): item is ToolDefinition => Boolean(item))
    .filter((item) => item.id !== tool.id);

  const faqSchema = details ? buildFaqSchema(details.faqs) : null;
  const maxSizeMb = Math.round(uploadConfig.maxFileSizeBytes / (1024 * 1024));

  return (
    <div className="space-y-12 pt-4">
      {faqSchema ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqSchema) }}
        />
      ) : null}

      {/* How-To & Format / Privacy Guide */}
      <section
        aria-labelledby="tool-guide-heading"
        className="grid gap-6 rounded-2xl border border-border bg-card p-6 shadow-xs lg:grid-cols-3"
      >
        <div className="space-y-3 lg:col-span-2">
          <h2
            id="tool-guide-heading"
            className="text-lg font-semibold text-card-foreground"
          >
            How to Use {tool.name}
          </h2>
          <ol className="space-y-2.5 text-sm text-muted-foreground">
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                1
              </span>
              <span>
                <strong className="text-foreground">Add your files:</strong>{" "}
                {uploadConfig.uploadInstruction}
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                2
              </span>
              <span>
                <strong className="text-foreground">Configure options:</strong>{" "}
                Adjust the available {tool.name} settings directly in your
                browser before starting.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                3
              </span>
              <span>
                <strong className="text-foreground">Download locally:</strong>{" "}
                Save your processed file straight to your device—no account or
                server upload required.
              </span>
            </li>
          </ol>
        </div>

        <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4 text-sm">
          <div className="space-y-1">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-foreground">
              <FileCheck2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Supported Formats &amp; Limits
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {uploadConfig.acceptExtensions.join(", ")} (up to {maxSizeMb} MB
              per file{uploadConfig.multiple ? ", multiple files supported" : ""}).{" "}
              {uploadConfig.inputGuidance}
            </p>
          </div>

          <div className="space-y-1 border-t border-border pt-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-foreground">
              <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Browser-Local Privacy
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              All {tool.name} processing runs locally in browser memory. Files
              never leave your device.{" "}
              <Link
                href="/privacy"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                Read Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      {details && details.faqs.length > 0 ? (
        <section aria-labelledby="tool-faq-heading" className="space-y-4">
          <SectionHeading
            id="tool-faq-heading"
            title={`${tool.name} — Frequently Asked Questions`}
          />
          <div className="grid gap-4 md:grid-cols-2">
            {details.faqs.map((faq) => (
              <article
                key={faq.question}
                className="rounded-2xl border border-border bg-card p-5 shadow-xs"
              >
                <h3 className="card-title flex items-start gap-2 text-card-foreground">
                  <HelpCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>{faq.question}</span>
                </h3>
                <p className="text-muted-desc mt-2">{faq.answer}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {relatedTools.length > 0 ? (
        <section aria-labelledby="related-tools-heading" className="space-y-4">
          <SectionHeading
            id="related-tools-heading"
            title="Related Tools"
            actionLabel="View all tools"
            actionHref="/"
          />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {relatedTools.map((related) => (
              <ToolCard key={related.id} tool={related} />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Need scanning, perspective crop, or combined print layouts?
            </span>
            <Link
              href="/document-studio"
              className="font-semibold text-primary underline-offset-2 hover:underline"
            >
              Open Document Studio &rarr;
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

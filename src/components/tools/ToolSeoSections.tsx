import { HelpCircle } from "lucide-react";
import { ToolCard } from "@/components/home/ToolCard";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { toolSeoDetails } from "@/config/tool-faqs";
import { getToolById } from "@/config/tools";
import { serializeJsonLd } from "@/lib/seo";
import type { ToolDefinition } from "@/types/tool";

export interface ToolSeoSectionsProps {
  readonly tool: ToolDefinition;
}

/**
 * Server-rendered FAQ section, FAQPage JSON-LD, and related tool internal links.
 */
export function ToolSeoSections({ tool }: ToolSeoSectionsProps) {
  const details = toolSeoDetails[tool.id];
  if (!details) {
    return null;
  }

  const relatedTools = details.relatedToolIds
    .map((id) => getToolById(id))
    .filter((item): item is ToolDefinition => Boolean(item));

  const faqSchema =
    details.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: details.faqs.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer,
            },
          })),
        }
      : null;

  return (
    <div className="space-y-12 pt-4">
      {faqSchema ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqSchema) }}
        />
      ) : null}

      {details.faqs.length > 0 ? (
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
        </section>
      ) : null}
    </div>
  );
}


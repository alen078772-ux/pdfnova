import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/ads/AdSlot";
import { ToolPageLayout } from "@/components/tools/ToolPageLayout";
import { ToolSeoSections } from "@/components/tools/ToolSeoSections";
import { ToolWorkspace } from "@/components/tools/ToolWorkspace";
import { siteConfig } from "@/config/site";
import { getToolUploadConfig } from "@/config/tool-configs";
import { getToolById, tools } from "@/config/tools";
import {
  buildBreadcrumbSchema,
  buildToolPageMetadata,
  buildWebApplicationSchema,
  serializeJsonLd,
} from "@/lib/seo";

interface ToolPageProps {
  readonly params: Promise<{ tool: string }>;
}

export function generateStaticParams(): Array<{ tool: string }> {
  return tools.map((tool) => ({ tool: tool.id }));
}

export async function generateMetadata({
  params,
}: ToolPageProps): Promise<Metadata> {
  const { tool: toolId } = await params;
  const toolDef = getToolById(toolId);

  if (!toolDef) {
    return {
      title: `Tool Not Found — ${siteConfig.name}`,
      robots: { index: false, follow: false },
    };
  }

  const categoryMeta =
    toolDef.category === "pdf"
      ? { label: "PDF Tools", href: "/#pdf-tools" }
      : toolDef.category === "image"
        ? { label: "Image Tools", href: "/#image-tools" }
        : { label: "Smart Tools", href: "/#smart-tools" };

  return buildToolPageMetadata({
    tool: toolDef,
    categoryLabel: categoryMeta.label,
  });
}

export default async function ToolPage({ params }: ToolPageProps) {
  const { tool: toolId } = await params;
  const toolDef = getToolById(toolId);

  if (!toolDef) {
    notFound();
  }

  const uploadConfig = getToolUploadConfig(toolDef.id);

  const categoryMeta =
    toolDef.category === "pdf"
      ? { label: "PDF Tools", href: "/#pdf-tools" }
      : toolDef.category === "image"
        ? { label: "Image Tools", href: "/#image-tools" }
        : { label: "Smart Tools", href: "/#smart-tools" };

  const toolUrl = `${siteConfig.url}${toolDef.href}`;
  const breadcrumbSchema = buildBreadcrumbSchema([
    { name: "Home", url: siteConfig.url },
    { name: categoryMeta.label, url: `${siteConfig.url}${categoryMeta.href}` },
    { name: toolDef.name, url: toolUrl },
  ]);

  const webAppSchema = buildWebApplicationSchema({
    name: `${toolDef.name} — ${siteConfig.name}`,
    description: toolDef.description,
    url: toolUrl,
    featureList: [
      "100% client-side browser processing",
      `Supports ${uploadConfig.acceptExtensions.join(", ")}`,
      "No file uploads to external servers",
    ],
  });

  return (
    <ToolPageLayout tool={toolDef}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(webAppSchema) }}
      />
      <ToolWorkspace
        toolId={toolDef.id}
        toolName={toolDef.name}
        toolStatus={toolDef.status}
        uploadConfig={uploadConfig}
      />
      <AdSlot slot="toolResult" />
      <ToolSeoSections tool={toolDef} />
    </ToolPageLayout>
  );
}


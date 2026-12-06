import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ToolPageLayout } from "@/components/tools/ToolPageLayout";
import { ToolSeoSections } from "@/components/tools/ToolSeoSections";
import { ToolWorkspace } from "@/components/tools/ToolWorkspace";
import { siteConfig } from "@/config/site";
import { getToolUploadConfig } from "@/config/tool-configs";
import { getToolById, tools } from "@/config/tools";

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
    };
  }

  const title = `${toolDef.name} — ${siteConfig.name}`;

  return {
    title,
    description: toolDef.description,
    alternates: {
      canonical: toolDef.href,
    },
    openGraph: {
      title,
      description: toolDef.description,
      url: toolDef.href,
      siteName: siteConfig.name,
      type: "website",
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: toolDef.description,
      images: [
        {
          url: "/opengraph-image",
          alt: title,
        },
      ],
    },
  };
}

export default async function ToolPage({ params }: ToolPageProps) {
  const { tool: toolId } = await params;
  const toolDef = getToolById(toolId);

  if (!toolDef) {
    notFound();
  }

  const uploadConfig = getToolUploadConfig(toolDef.id);

  return (
    <ToolPageLayout tool={toolDef}>
      <ToolWorkspace
        toolId={toolDef.id}
        toolName={toolDef.name}
        toolStatus={toolDef.status}
        uploadConfig={uploadConfig}
      />
      <ToolSeoSections tool={toolDef} />
    </ToolPageLayout>
  );
}


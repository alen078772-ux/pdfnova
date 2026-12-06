import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, ShieldCheck } from "lucide-react";
import type { ToolCategory, ToolDefinition } from "@/types/tool";
import { cn } from "@/lib/utils";

const CATEGORY_META: Record<
  ToolCategory,
  { readonly label: string; readonly href: string }
> = {
  pdf: { label: "PDF Tools", href: "/#pdf-tools" },
  image: { label: "Image Tools", href: "/#image-tools" },
  smart: { label: "Smart Tools", href: "/#smart-tools" },
};

export interface ToolPageLayoutProps {
  readonly tool: ToolDefinition;
  readonly children: ReactNode;
}

/**
 * Consistent server-rendered shell for all individual tool pages with breadcrumb and privacy notice.
 */
export function ToolPageLayout({ tool, children }: ToolPageLayoutProps) {
  const Icon = tool.icon;
  const categoryMeta = CATEGORY_META[tool.category];

  return (
    <div className="container-app space-y-8 py-8 sm:py-12">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:text-sm"
      >
        <Link
          href="/"
          className="rounded-md px-1 py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Home
        </Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <Link
          href={categoryMeta.href}
          className="rounded-md px-1 py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {categoryMeta.label}
        </Link>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="font-medium text-foreground" aria-current="page">
          {tool.name}
        </span>
      </nav>

      <header className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className={cn(
              "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl",
              tool.color
            )}
          >
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="heading-main text-foreground">{tool.name}</h1>
              {tool.status === "coming-soon" ? (
                <span className="text-label rounded-full border border-border bg-muted px-2.5 py-0.5 text-muted-foreground">
                  Coming Soon
                </span>
              ) : null}
            </div>
            <p className="text-body mt-1 text-muted-foreground">
              {tool.description}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-2 rounded-xl border border-accent-privacy/25 bg-accent-privacy/10 px-3.5 py-2 text-xs font-medium text-accent-privacy sm:text-sm">
          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            100% browser-local architecture — selected files stay on your
            device and are never uploaded to a server.
          </span>
        </div>
      </header>

      {children}

      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-lg text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to all tools</span>
        </Link>
      </div>
    </div>
  );
}


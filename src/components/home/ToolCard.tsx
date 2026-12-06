import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ToolCategory, ToolDefinition } from "@/types/tool";
import { cn } from "@/lib/utils";

const CATEGORY_LABELS: Record<ToolCategory, string> = {
  pdf: "PDF",
  image: "Image",
  smart: "Smart",
};

export interface ToolCardProps {
  readonly tool: ToolDefinition;
  readonly className?: string;
}

/**
 * Reusable tool navigation card linking directly to the tool route.
 */
export function ToolCard({ tool, className }: ToolCardProps) {
  const Icon = tool.icon;

  return (
    <Link
      href={tool.href}
      className={cn(
        "group flex h-full flex-col justify-between rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
              tool.color
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="text-label rounded-full border border-border bg-muted px-2.5 py-0.5 text-muted-foreground">
            {CATEGORY_LABELS[tool.category]}
          </span>
        </div>

        <h3 className="card-title mt-4 text-card-foreground transition-colors group-hover:text-primary">
          {tool.name}
        </h3>
        <p className="text-muted-desc mt-1.5">{tool.description}</p>
      </div>

      <div className="mt-4 flex items-center justify-between pt-2 text-xs font-medium text-muted-foreground">
        <span>
          {tool.status === "available" ? "Open tool" : "Coming soon"}
        </span>
        <ArrowRight
          className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary"
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}


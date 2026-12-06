import type { LucideIcon } from "lucide-react";

export type ToolCategory = "pdf" | "image" | "smart";

export type ToolStatus = "coming-soon" | "available";

export interface ToolDefinition {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly href: string;
  readonly category: ToolCategory;
  readonly icon: LucideIcon;
  readonly keywords: readonly string[];
  readonly color: string;
  readonly status: ToolStatus;
  readonly popular: boolean;
}


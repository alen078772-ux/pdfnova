import Link from "next/link";
import { Logo } from "@/components/shared/Logo";
import { siteConfig } from "@/config/site";
import { getToolsByCategory, tools } from "@/config/tools";

interface FooterItem {
  readonly label: string;
  readonly href?: string;
}

interface FooterColumn {
  readonly title: string;
  readonly items: readonly FooterItem[];
}

/**
 * Generate footer columns dynamically from the tools registry.
 * Shows popular tools per category plus "View all" link.
 */
function generateFooterColumns(): readonly FooterColumn[] {
  const categories = ["pdf", "image", "smart"] as const;
  const categoryLabels = { pdf: "PDF Tools", image: "Image Tools", smart: "Smart Tools" };

  const toolColumns = categories.map((category) => {
    const categoryTools = getToolsByCategory(category);
    const popularTools = categoryTools.filter((t) => t.popular);
    const displayTools = popularTools.length > 0 ? popularTools : categoryTools.slice(0, 4);

    return {
      title: categoryLabels[category],
      items: [
        ...displayTools.map((tool) => ({ label: tool.name, href: tool.href })),
        { label: `View all ${categoryTools.length} ${category} tools`, href: `/#${category}-tools` },
      ],
    } as FooterColumn;
  });

  const companyColumn: FooterColumn = {
    title: "Company",
    items: [
      { label: "Document Studio", href: "/document-studio" },
      { label: "Help & Tutorials", href: "/help" },
      { label: "Software Center", href: "/software" },
      { label: "Support KagojKit", href: "/donate" },
      { label: "About", href: "/about" },
      { label: "Contact", href: "/contact" },
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms of Service", href: "/terms" },
    ],
  };

  return [...toolColumns, companyColumn];
}

/**
 * Global responsive footer with brand summary, tool category columns, and copyright.
 */
export function Footer() {
  const currentYear = new Date().getFullYear();
  const footerColumns = generateFooterColumns();
  const totalTools = tools.length;

  return (
    <footer className="border-t border-border bg-card text-card-foreground">
      <div className="container-app py-12">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <Logo />
            <p className="text-muted-desc max-w-sm">
              {siteConfig.footerDescription}
            </p>
            <p className="text-xs text-muted-foreground">
              {totalTools} free browser-based tools — no sign-ups, no uploads.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
            {footerColumns.map((column) => (
              <div key={column.title} className="space-y-3">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  {column.title}
                </h2>
                <ul className="space-y-2.5 text-sm">
                  {column.items.map((item) => (
                    <li key={item.label}>
                      {item.href ? (
                        <Link
                          href={item.href}
                          className="text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {item.label}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">
                          {item.label}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
          <p>
            &copy; {currentYear} {siteConfig.name}. All rights reserved.
          </p>
          <p>100% client-side processing — files stay on your device.</p>
        </div>
      </div>
    </footer>
  );
}


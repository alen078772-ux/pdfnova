import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";
import { tools } from "@/config/tools";

/**
 * Returns a deterministic lastModified date for content-based pages.
 * In a real deployment, this could be derived from git history or CMS.
 * For now, we use a fixed date that represents the last content update.
 */
function getContentLastModified(): Date {
  // This date should be updated when content substantively changes
  return new Date("2026-12-19");
}

export default function sitemap(): MetadataRoute.Sitemap {
  const contentLastModified = getContentLastModified();

  const homeEntry: MetadataRoute.Sitemap[number] = {
    url: siteConfig.url,
    lastModified: contentLastModified,
    changeFrequency: "weekly",
    priority: 1,
  };

  const toolEntries: MetadataRoute.Sitemap = tools.map((tool) => ({
    url: `${siteConfig.url}${tool.href}`,
    lastModified: contentLastModified,
    changeFrequency: tool.popular ? "weekly" : "monthly",
    priority: tool.popular ? 0.9 : 0.8,
  }));

  const extraEntries: MetadataRoute.Sitemap = [
    {
      url: `${siteConfig.url}/document-studio`,
      lastModified: contentLastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${siteConfig.url}/help`,
      lastModified: contentLastModified,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${siteConfig.url}/tutorials`,
      lastModified: contentLastModified,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteConfig.url}/software`,
      lastModified: contentLastModified,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${siteConfig.url}/donate`,
      lastModified: contentLastModified,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${siteConfig.url}/about`,
      lastModified: contentLastModified,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteConfig.url}/contact`,
      lastModified: contentLastModified,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${siteConfig.url}/privacy`,
      lastModified: contentLastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${siteConfig.url}/terms`,
      lastModified: contentLastModified,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];

  return [homeEntry, ...toolEntries, ...extraEntries];
}


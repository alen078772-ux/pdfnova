import type { MetadataRoute } from "next";
import { isPreviewEnvironment, siteConfig } from "@/config/site";

export default function robots(): MetadataRoute.Robots {
  // Preview/development deployments must never be indexed (Phase G.48).
  if (isPreviewEnvironment()) {
    return {
      rules: {
        userAgent: "*",
        disallow: "/",
      },
    };
  }

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/offline",
        "/favicon.ico",
        "/[tool]/*/process*",
        "/[tool]/*/download*",
        "/[tool]/*/blob*",
      ],
    },
    sitemap: `${siteConfig.url}/sitemap.xml`,
    host: siteConfig.url.replace(/^https?:\/\//, ""),
  };
}

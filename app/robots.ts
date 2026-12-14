import type { MetadataRoute } from "next";
import { publicAppUrl } from "@/lib/config/app-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/dashboard", "/api", "/live/_dev"]
    },
    sitemap: `${publicAppUrl()}/sitemap.xml`
  };
}

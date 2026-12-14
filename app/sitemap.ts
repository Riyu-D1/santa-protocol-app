import type { MetadataRoute } from "next";
import { publicAppUrl } from "@/lib/config/app-url";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicAppUrl();
  const lastModified = new Date("2026-12-14T00:00:00.000Z");
  return ["", "/privacy", "/terms", "/live"].map((path) => ({
    url: `${base}${path}`,
    lastModified,
    changeFrequency: path === "" ? "weekly" : "monthly",
    priority: path === "" ? 1 : 0.6
  }));
}

import type { MetadataRoute } from "next";
import {
  fetchCatalogInitialMedia,
  fetchAllCollectionsForServer,
} from "@/lib/server-media";

export const revalidate = 3600;

function safeDate(val?: unknown): Date {
  if (!val) return new Date();
  const d = new Date(val as any);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const canonicalDomain = "https://moviezen.me";
  const entries: MetadataRoute.Sitemap = [
    { url: `${canonicalDomain}/`, changeFrequency: "daily", priority: 1.0 },
    { url: `${canonicalDomain}/discover`, changeFrequency: "daily", priority: 0.9 },
    { url: `${canonicalDomain}/movies`, changeFrequency: "daily", priority: 0.9 },
    { url: `${canonicalDomain}/tv-series`, changeFrequency: "daily", priority: 0.9 },
    { url: `${canonicalDomain}/collections`, changeFrequency: "daily", priority: 0.9 },
  ];

  const seenUrls = new Set(entries.map((e) => e.url));

  // 1. Include all published media (Supabase + local catalog)
  try {
    const allMedia = await fetchCatalogInitialMedia();
    for (const item of allMedia) {
      const typePath = item.type === "MOVIE" ? "movie" : "tv";
      const urlPath = item.slug || item.id;
      const url = `${canonicalDomain}/${typePath}/${urlPath}`;
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        entries.push({
          url,
          lastModified: safeDate(item.createdAt),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  } catch (err) {
    console.warn("Sitemap media query warning:", err);
  }

  // 2. Include server-cached Supabase collections
  try {
    const cols = await fetchAllCollectionsForServer();
    for (const col of cols) {
      const url = `${canonicalDomain}/collections/${col.slug || col.id}`;
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        entries.push({
          url,
          lastModified: safeDate(col.updatedAt || col.createdAt),
          changeFrequency: "weekly",
          priority: 0.8,
        });
      }
    }
  } catch (error) {
    console.warn("Supabase sitemap query warning:", error);
  }

  return entries;
}

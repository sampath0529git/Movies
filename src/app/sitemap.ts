import type { MetadataRoute } from "next";
import {
  fetchCatalogInitialMedia,
  getServerSupabase,
  shouldSkipServerSupabase,
  markServerSupabaseUnhealthy,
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

  // 2. Include Supabase collections
  if (!shouldSkipServerSupabase()) {
    try {
      const supabase = getServerSupabase();
      const colRes = await supabase
        .from("collections")
        .select("id, slug, updated_at, created_at")
        .limit(500);

      if (colRes.error) {
        const msg = String(colRes.error?.message || "");
        if (msg.includes("ENOTFOUND") || msg.includes("fetch failed")) {
          markServerSupabaseUnhealthy(true);
        }
      } else if (colRes.data) {
        colRes.data.forEach((col: any) => {
          const url = `${canonicalDomain}/collections/${col.slug || col.id}`;
          if (!seenUrls.has(url)) {
            seenUrls.add(url);
            entries.push({
              url,
              lastModified: safeDate(col.updated_at || col.created_at),
              changeFrequency: "weekly",
              priority: 0.8,
            });
          }
        });
      }
    } catch (error) {
      markServerSupabaseUnhealthy(true);
      console.warn("Supabase sitemap query warning:", error);
    }
  }

  return entries;
}

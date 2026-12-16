import { NextRequest, NextResponse } from "next/server";
import {
  fetchSharedMediaPool,
  getServerSupabase,
  shouldSkipServerSupabase,
  markServerSupabaseUnhealthy,
} from "@/lib/server-media";

const SEARCH_COLUMNS =
  "id, title, type, image_url, banner_url, rating, year, quality, genre, country, network, custom_slug, itemStatus:subtitles->>status";

const SEARCH_CACHE_TTL_MS = 300_000;
const searchResultCache = new Map<string, { results: any[]; expiresAt: number }>();

const SEARCH_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get("q") || "").trim();
    if (q.length < 2) {
      return NextResponse.json({ results: [] }, { headers: SEARCH_CACHE_HEADERS });
    }

    const queryLower = q.toLowerCase();
    const cached = searchResultCache.get(queryLower);
    if (cached && Date.now() < cached.expiresAt) {
      return NextResponse.json(
        { results: cached.results },
        { headers: SEARCH_CACHE_HEADERS }
      );
    }

    const results: any[] = [];
    const seenIds = new Set<string>();

    // 1. Search cached shared media pool first (avoids per-keystroke Supabase egress)
    try {
      const fullPool = await fetchSharedMediaPool();
      for (const item of fullPool) {
        if (seenIds.has(item.id)) continue;
        const titleStr = String(item.title || "").toLowerCase();
        if (titleStr.includes(queryLower)) {
          seenIds.add(item.id);
          results.push(item);
        }
      }
    } catch {
      // Ignore pool fallback error
    }

    // 2. Query Supabase lightweight columns only if cached pool yielded nothing
    if (results.length === 0 && !shouldSkipServerSupabase()) {
      try {
        const supabase = getServerSupabase();
        const { data, error } = await supabase
          .from("media")
          .select(SEARCH_COLUMNS)
          .ilike("title", `%${q}%`)
          .range(0, 19);
        if (error) {
          const msg = String(error?.message || error?.details || "");
          if (msg.includes("ENOTFOUND") || msg.includes("fetch failed") || msg.includes("AbortError")) {
            markServerSupabaseUnhealthy(true);
          }
        } else if (data) {
          data.forEach((d: any) => {
            if (d.itemStatus === "Draft") return;
            seenIds.add(d.id);
            results.push({
              id: d.id,
              title: d.title || "Untitled",
              type: d.type === "TV" || d.type === "TV_SHOW" ? "TV" : "MOVIE",
              imageUrl: d.image_url || "",
              rating: d.rating || "",
              year: d.year || "",
              quality: d.quality || "HD",
              genre: d.genre || "",
              country: d.country || "",
              network: d.network || "",
              slug: d.custom_slug || "",
              bannerUrl: d.banner_url || "",
            });
          });
        }
      } catch (err) {
        markServerSupabaseUnhealthy(true);
        console.warn("Supabase search fallback:", err);
      }
    }

    results.sort((a, b) => {
      const aTitle = String(a.title || "").toLowerCase();
      const bTitle = String(b.title || "").toLowerCase();
      const aStarts = aTitle.startsWith(queryLower);
      const bStarts = bTitle.startsWith(queryLower);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      const aRating = parseFloat(String(a.rating || 0)) || 0;
      const bRating = parseFloat(String(b.rating || 0)) || 0;
      return bRating - aRating || aTitle.localeCompare(bTitle);
    });

    const sliced = results.slice(0, 20);
    if (searchResultCache.size > 300) {
      searchResultCache.clear();
    }
    searchResultCache.set(queryLower, {
      results: sliced,
      expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    });

    return NextResponse.json(
      { results: sliced },
      { headers: SEARCH_CACHE_HEADERS }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

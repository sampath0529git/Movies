import { NextRequest, NextResponse } from "next/server";
import { buildTmdbAuth, resolveServerTmdbApiKey } from "@/lib/tmdb-server-key";
import type { ImageVariant } from "@/utils/image";

const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const NEGATIVE_CACHE_TTL_MS = 1000 * 60; // 60 seconds
const MAX_CACHE_ENTRIES = 500;
const TMDB_FETCH_TIMEOUT_MS = 6000;

const posterCache = new Map<string, { imageUrl: string | null; expiresAt: number }>();
const inFlightLookups = new Map<string, Promise<string | null>>();

function stripDiacritics(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeTitleKey(title: string): string {
  return stripDiacritics(String(title || "").trim())
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getSizeForVariant(variant: ImageVariant, kind: "poster" | "backdrop"): string {
  if (kind === "backdrop") {
    return variant === "hero" ? "w1280" : "w780";
  }
  if (variant === "thumb") return "w185";
  if (variant === "hero") return "w780";
  return "w342";
}

function buildTmdbImageUrl(
  filePath: string,
  variant: ImageVariant,
  kind: "poster" | "backdrop"
): string {
  const cleanPath = filePath.startsWith("/") ? filePath : `/${filePath}`;
  return `https://image.tmdb.org/t/p/${getSizeForVariant(variant, kind)}${cleanPath}`;
}

async function fetchJsonWithTimeout(url: string, headers?: HeadersInit): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TMDB_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: NextRequest) {
  try {
    const tmdbId = (request.nextUrl.searchParams.get("tmdbId") || "").trim();
  const title = (request.nextUrl.searchParams.get("title") || "").trim().slice(0, 160);
  const year = (request.nextUrl.searchParams.get("year") || "").trim().slice(0, 12);
  const mediaType = (request.nextUrl.searchParams.get("type") || "MOVIE").trim().toUpperCase();
  const kind: "poster" | "backdrop" =
    request.nextUrl.searchParams.get("kind") === "backdrop" ? "backdrop" : "poster";
  const rawVariant = request.nextUrl.searchParams.get("variant");
  const variant: ImageVariant =
    rawVariant === "thumb" || rawVariant === "hero" ? rawVariant : "poster";

  if (!tmdbId && !title) {
    return NextResponse.json({ imageUrl: null }, { status: 400 });
  }

  const resolvedKey = await resolveServerTmdbApiKey(request.headers.get("x-tmdb-api-key"));
  const tmdbKey = resolvedKey.key;
  if (!tmdbKey) {
    return NextResponse.json(
      { imageUrl: null, tmdbConfigured: false },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }

  const tmdbType = mediaType === "TV" ? "tv" : "movie";
  const yearMatch = year.match(/\b(19|20)\d{2}\b/);
  const cleanYear = yearMatch ? yearMatch[0] : "";
  const cacheKey = `${kind}:${variant}:${tmdbType}:${tmdbId || normalizeTitleKey(title)}:${cleanYear}`;

  const cached = posterCache.get(cacheKey);
  if (cached && Date.now() <= cached.expiresAt) {
    return NextResponse.json(
      { imageUrl: cached.imageUrl, tmdbConfigured: true },
      {
        headers: {
          "Cache-Control": cached.imageUrl
            ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
            : "no-store, no-cache, must-revalidate",
        },
      }
    );
  }

  const existing = inFlightLookups.get(cacheKey);
  if (existing) {
    const imageUrl = await existing;
    return NextResponse.json(
      { imageUrl, tmdbConfigured: true },
      {
        headers: {
          "Cache-Control": imageUrl
            ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
            : "no-store, no-cache, must-revalidate",
        },
      }
    );
  }

  const auth = buildTmdbAuth(tmdbKey);

  const lookupPromise = (async (): Promise<string | null> => {
    let posterPath = "";
    let backdropPath = "";

    if (/^\d+$/.test(tmdbId)) {
      const details = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/${tmdbType}/${tmdbId}?language=en-US${auth.keyParam}`,
        auth.headers
      );
      if (details) {
        posterPath = String(details.poster_path || "");
        backdropPath = String(details.backdrop_path || "");
      }
    }

    if (!posterPath && !backdropPath && title) {
      const yearParam = cleanYear
        ? tmdbType === "tv"
          ? `&first_air_date_year=${cleanYear}`
          : `&primary_release_year=${cleanYear}`
        : "";

      let searchData = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/search/${tmdbType}?query=${encodeURIComponent(
          title
        )}&include_adult=false&language=en-US&page=1${yearParam}${auth.keyParam}`,
        auth.headers
      );

      if ((!searchData?.results || searchData.results.length === 0) && yearParam) {
        searchData = await fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/search/${tmdbType}?query=${encodeURIComponent(
            title
          )}&include_adult=false&language=en-US&page=1${auth.keyParam}`,
          auth.headers
        );
      }

      const results = Array.isArray(searchData?.results) ? searchData.results : [];
      if (results.length > 0) {
        const targetNorm = normalizeTitleKey(title);
        const exactTitleYear = results.find((r: any) => {
          const candidateTitle = normalizeTitleKey(
            String(r?.title || r?.name || r?.original_title || r?.original_name || "")
          );
          const dateStr = String(r?.release_date || r?.first_air_date || "");
          return candidateTitle === targetNorm && (!cleanYear || dateStr.startsWith(cleanYear));
        });
        const exactTitle = results.find((r: any) => {
          const candidateTitle = normalizeTitleKey(
            String(r?.title || r?.name || r?.original_title || r?.original_name || "")
          );
          return candidateTitle === targetNorm;
        });
        const withImage = results.find((r: any) => r?.poster_path || r?.backdrop_path);
        const chosen = exactTitleYear || exactTitle || withImage || results[0];
        if (chosen) {
          posterPath = String(chosen.poster_path || "");
          backdropPath = String(chosen.backdrop_path || "");
        }
      }
    }

    const pickedPath =
      kind === "backdrop" ? backdropPath || posterPath : posterPath || backdropPath;

    const imageUrl = pickedPath ? buildTmdbImageUrl(pickedPath, variant, kind) : null;

    if (posterCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = posterCache.keys().next().value;
      if (oldest) posterCache.delete(oldest);
    }
    posterCache.set(cacheKey, {
      imageUrl,
      expiresAt: Date.now() + (imageUrl ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
    });

    return imageUrl;
  })().finally(() => {
    inFlightLookups.delete(cacheKey);
  });

  inFlightLookups.set(cacheKey, lookupPromise);
  const imageUrl = await lookupPromise;

    return NextResponse.json(
      { imageUrl, tmdbConfigured: true },
      {
        headers: {
          "Cache-Control": imageUrl
            ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
            : "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err) {
    console.warn("tmdb-poster route fallback:", err);
    return NextResponse.json(
      { imageUrl: null, tmdbConfigured: false },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }
}

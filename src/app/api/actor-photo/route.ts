import { NextRequest, NextResponse } from "next/server";
import { buildTmdbAuth, resolveServerTmdbApiKey } from "@/lib/tmdb-server-key";

const WIKIPEDIA_USER_AGENT = "MovieZen/1.0 (https://moviezen.me)";
const ACTOR_DESC_REGEX =
  /\b(actor|actress|film|television|comedian|filmmaker|director|producer|singer|voice|entertainer|model|screenwriter|musician|stunt)\b/i;

const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours for resolved photos
const NEGATIVE_CACHE_TTL_MS = 1000 * 60; // 60 seconds for confirmed misses
const MAX_CACHE_ENTRIES = 600;
const TMDB_FETCH_TIMEOUT_MS = 6000;

const actorPhotoCache = new Map<
  string,
  { imageUrl: string | null; source: "tmdb" | "wikipedia" | null; expiresAt: number }
>();
const creditsCache = new Map<string, { castMap: Map<string, string>; expiresAt: number }>();
const titleLookupCache = new Map<string, { tmdbId: string | null; expiresAt: number }>();

const inFlightCreditsRequests = new Map<string, Promise<Map<string, string> | null>>();
const inFlightTitleLookups = new Map<string, Promise<string | null>>();

function stripDiacritics(input: string): string {
  return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeActorKey(name: string): string {
  return stripDiacritics(String(name || "").trim())
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeTitleKey(title: string): string {
  return stripDiacritics(String(title || "").trim())
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getCached(
  key: string
): { imageUrl: string | null; source: "tmdb" | "wikipedia" | null } | undefined {
  const entry = actorPhotoCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    actorPhotoCache.delete(key);
    return undefined;
  }
  return { imageUrl: entry.imageUrl, source: entry.source };
}

function setCached(
  key: string,
  imageUrl: string | null,
  source: "tmdb" | "wikipedia" | null,
  ttlMs = CACHE_TTL_MS
) {
  if (actorPhotoCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = actorPhotoCache.keys().next().value;
    if (firstKey) actorPhotoCache.delete(firstKey);
  }
  actorPhotoCache.set(key, {
    imageUrl,
    source,
    expiresAt: Date.now() + ttlMs,
  });
}

async function fetchJsonWithTimeout(url: string, headers?: HeadersInit): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TMDB_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildTmdbProfileUrl(profilePath: string, size: "small" | "large"): string {
  const width = size === "large" ? "w342" : "w185";
  const cleanPath = profilePath.startsWith("/") ? profilePath : `/${profilePath}`;
  return `https://image.tmdb.org/t/p/${width}${cleanPath}`;
}

async function resolveTmdbIdByTitle(
  title: string,
  year: string,
  mediaType: string,
  tmdbKey: string
): Promise<string | null> {
  const cleanTitle = title.trim().slice(0, 160);
  if (!cleanTitle) return null;

  const tmdbType = mediaType.toUpperCase() === "TV" ? "tv" : "movie";
  const yearMatch = year.match(/\b(19|20)\d{2}\b/);
  const cleanYear = yearMatch ? yearMatch[0] : "";
  const lookupKey = `${tmdbType}:${cleanYear}:${cleanTitle.toLowerCase()}`;

  const cached = titleLookupCache.get(lookupKey);
  if (cached && Date.now() <= cached.expiresAt) {
    return cached.tmdbId;
  }

  const existing = inFlightTitleLookups.get(lookupKey);
  if (existing) return existing;

  const auth = buildTmdbAuth(tmdbKey);
  const promise = (async () => {
    const yearParam = cleanYear
      ? tmdbType === "tv"
        ? `&first_air_date_year=${cleanYear}`
        : `&primary_release_year=${cleanYear}`
      : "";

    let data = await fetchJsonWithTimeout(
      `https://api.themoviedb.org/3/search/${tmdbType}?query=${encodeURIComponent(
        cleanTitle
      )}&include_adult=false&language=en-US&page=1${yearParam}${auth.keyParam}`,
      auth.headers
    );

    if ((!data?.results || data.results.length === 0) && yearParam) {
      data = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/search/${tmdbType}?query=${encodeURIComponent(
          cleanTitle
        )}&include_adult=false&language=en-US&page=1${auth.keyParam}`,
        auth.headers
      );
    }

    const results = Array.isArray(data?.results) ? data.results : [];
    if (results.length === 0) return null;

    const targetNorm = normalizeTitleKey(cleanTitle);
    const exactTitleAndYear = results.find((r: any) => {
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

    const chosen = exactTitleAndYear || exactTitle || results[0];
    const resolvedId = chosen?.id ? String(chosen.id) : null;

    if (titleLookupCache.size >= 250) {
      const oldest = titleLookupCache.keys().next().value;
      if (oldest) titleLookupCache.delete(oldest);
    }
    titleLookupCache.set(lookupKey, {
      tmdbId: resolvedId,
      expiresAt: Date.now() + (resolvedId ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
    });

    return resolvedId;
  })().finally(() => {
    inFlightTitleLookups.delete(lookupKey);
  });

  inFlightTitleLookups.set(lookupKey, promise);
  return promise;
}

async function getTmdbCastMap(
  tmdbId: string,
  mediaType: string,
  tmdbKey: string,
  useAggregate = false
): Promise<Map<string, string> | null> {
  const cleanId = tmdbId.trim();
  if (!/^\d+$/.test(cleanId)) return null;

  const tmdbType = mediaType.toUpperCase() === "TV" ? "tv" : "movie";
  const endpoint = useAggregate && tmdbType === "tv" ? "aggregate_credits" : "credits";
  const creditsKey = `${tmdbType}:${cleanId}:${endpoint}`;

  const cachedCredits = creditsCache.get(creditsKey);
  if (cachedCredits && Date.now() <= cachedCredits.expiresAt) {
    return cachedCredits.castMap;
  }

  const existing = inFlightCreditsRequests.get(creditsKey);
  if (existing) return existing;

  const auth = buildTmdbAuth(tmdbKey);
  const promise = (async () => {
    const url = `https://api.themoviedb.org/3/${tmdbType}/${cleanId}/${endpoint}?language=en-US${auth.keyParam}`;
    const data = await fetchJsonWithTimeout(url, auth.headers);
    if (!data) return null;

    const castMap = new Map<string, string>();
    const list = Array.isArray(data?.cast) ? data.cast : [];
    for (const member of list) {
      const profilePath = member?.profile_path ? String(member.profile_path) : "";
      if (!profilePath) continue;

      if (member?.name) {
        const raw = String(member.name).trim().toLowerCase();
        const norm = normalizeActorKey(String(member.name));
        if (!castMap.has(raw)) castMap.set(raw, profilePath);
        if (!castMap.has(norm)) castMap.set(norm, profilePath);
      }
      if (member?.original_name) {
        const rawOrig = String(member.original_name).trim().toLowerCase();
        const normOrig = normalizeActorKey(String(member.original_name));
        if (!castMap.has(rawOrig)) castMap.set(rawOrig, profilePath);
        if (!castMap.has(normOrig)) castMap.set(normOrig, profilePath);
      }
    }

    if (creditsCache.size >= 250) {
      const oldest = creditsCache.keys().next().value;
      if (oldest) creditsCache.delete(oldest);
    }
    creditsCache.set(creditsKey, {
      castMap,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return castMap;
  })().finally(() => {
    inFlightCreditsRequests.delete(creditsKey);
  });

  inFlightCreditsRequests.set(creditsKey, promise);
  return promise;
}

async function resolveFromTmdbCredits(
  actorName: string,
  tmdbId: string,
  mediaType: string,
  size: "small" | "large",
  tmdbKey: string
): Promise<string | null> {
  const rawLookup = actorName.trim().toLowerCase();
  const normLookup = normalizeActorKey(actorName);

  const castMap = await getTmdbCastMap(tmdbId, mediaType, tmdbKey, false);
  const directPath = castMap?.get(rawLookup) || castMap?.get(normLookup);
  if (directPath) {
    return buildTmdbProfileUrl(directPath, size);
  }

  if (mediaType.toUpperCase() === "TV") {
    const aggMap = await getTmdbCastMap(tmdbId, mediaType, tmdbKey, true);
    const aggPath = aggMap?.get(rawLookup) || aggMap?.get(normLookup);
    if (aggPath) {
      return buildTmdbProfileUrl(aggPath, size);
    }
  }

  return null;
}

async function resolveFromTmdbPersonSearch(
  actorName: string,
  size: "small" | "large",
  tmdbKey: string
): Promise<string | null> {
  const auth = buildTmdbAuth(tmdbKey);

  const queryPerson = async (query: string) => {
    const url = `https://api.themoviedb.org/3/search/person?query=${encodeURIComponent(
      query
    )}&include_adult=false&language=en-US&page=1${auth.keyParam}`;
    const data = await fetchJsonWithTimeout(url, auth.headers);
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.filter((p: any) => Boolean(p?.profile_path));
  };

  let withPhoto = await queryPerson(actorName);
  if (withPhoto.length === 0) {
    const asciiName = stripDiacritics(actorName).trim();
    if (asciiName && asciiName !== actorName.trim()) {
      withPhoto = await queryPerson(asciiName);
    }
  }
  if (withPhoto.length === 0) return null;

  const targetNorm = normalizeActorKey(actorName);
  const exactActing = withPhoto.find(
    (p: any) =>
      normalizeActorKey(String(p?.name || "")) === targetNorm &&
      p?.known_for_department === "Acting"
  );
  const exactAny = withPhoto.find(
    (p: any) => normalizeActorKey(String(p?.name || "")) === targetNorm
  );
  const acting = withPhoto.find((p: any) => p?.known_for_department === "Acting");
  const byPopularity = [...withPhoto].sort(
    (a: any, b: any) => (Number(b?.popularity) || 0) - (Number(a?.popularity) || 0)
  );
  const chosen = exactActing || exactAny || acting || byPopularity[0];

  return chosen?.profile_path ? buildTmdbProfileUrl(chosen.profile_path, size) : null;
}

function pickBestWikipediaPage(pagesObj: Record<string, any> | undefined): string | null {
  if (!pagesObj) return null;
  const pages = Object.values(pagesObj).filter(
    (p: any) => p && !("missing" in p) && p.thumbnail?.source
  );
  if (pages.length === 0) return null;

  const preferred = pages.find((p: any) => {
    const desc = Array.isArray(p?.terms?.description)
      ? p.terms.description.join(" ")
      : String(p?.terms?.description || "");
    return ACTOR_DESC_REGEX.test(desc);
  });

  return (preferred || pages[0])?.thumbnail?.source || null;
}

async function resolveFromWikipedia(rawName: string): Promise<string | null> {
  const name = rawName.trim();
  if (!name) return null;

  const titles = [name, `${name} (actor)`, `${name} (actress)`].join("|");
  const batchUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=pageimages|pageterms&redirects=1&titles=${encodeURIComponent(
    titles
  )}&format=json&pithumbsize=300`;

  const batchData = await fetchJsonWithTimeout(batchUrl, {
    "User-Agent": WIKIPEDIA_USER_AGENT,
    Accept: "application/json",
  });
  const batchMatch = pickBestWikipediaPage(batchData?.query?.pages);
  if (batchMatch) return batchMatch;

  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    `${name} actor`
  )}&gsrlimit=3&prop=pageimages|pageterms&pithumbsize=300&format=json`;

  const searchData = await fetchJsonWithTimeout(searchUrl, {
    "User-Agent": WIKIPEDIA_USER_AGENT,
    Accept: "application/json",
  });
  const searchMatch = pickBestWikipediaPage(searchData?.query?.pages);
  if (searchMatch) return searchMatch;

  return null;
}

export async function GET(request: NextRequest) {
  try {
    const rawName = request.nextUrl.searchParams.get("name") || "";
  const cleanName = rawName.trim().slice(0, 120);
  const tmdbIdParam = (request.nextUrl.searchParams.get("tmdbId") || "").trim();
  const titleParam = (request.nextUrl.searchParams.get("title") || "").trim().slice(0, 160);
  const yearParam = (request.nextUrl.searchParams.get("year") || "").trim().slice(0, 12);
  const mediaType = (request.nextUrl.searchParams.get("type") || "MOVIE").trim();
  const size: "small" | "large" =
    request.nextUrl.searchParams.get("size") === "large" ? "large" : "small";

  if (!cleanName) {
    return NextResponse.json({ imageUrl: null }, { status: 400 });
  }

  const tmdbResolved = await resolveServerTmdbApiKey(request.headers.get("x-tmdb-api-key"));
  const tmdbKey = tmdbResolved.key;

  const cacheContext = tmdbIdParam
    ? `${mediaType}:${tmdbIdParam}:`
    : titleParam
      ? `${mediaType}:title:${titleParam.toLowerCase()}:${yearParam}:`
      : "";
  const cacheKey = `${size}:${tmdbKey ? "tmdb" : "notmdb"}:${cacheContext}${normalizeActorKey(
    cleanName
  )}`;

  const cached = getCached(cacheKey);
  if (cached !== undefined) {
    return NextResponse.json(
      { imageUrl: cached.imageUrl, source: cached.source, tmdbConfigured: Boolean(tmdbKey) },
      {
        headers: {
          "Cache-Control": cached.imageUrl
            ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
            : "no-store, no-cache, must-revalidate",
        },
      }
    );
  }

  let imageUrl: string | null = null;
  let source: "tmdb" | "wikipedia" | null = null;

  // 1. Primary: TMDB API (credits by tmdbId -> credits by title/year search -> person search)
  if (tmdbKey) {
    let resolvedTmdbId = /^\d+$/.test(tmdbIdParam) ? tmdbIdParam : "";

    if (resolvedTmdbId) {
      imageUrl = await resolveFromTmdbCredits(cleanName, resolvedTmdbId, mediaType, size, tmdbKey);
    }

    if (!imageUrl && titleParam) {
      const foundId = await resolveTmdbIdByTitle(titleParam, yearParam, mediaType, tmdbKey);
      if (foundId && foundId !== resolvedTmdbId) {
        resolvedTmdbId = foundId;
        imageUrl = await resolveFromTmdbCredits(cleanName, resolvedTmdbId, mediaType, size, tmdbKey);
      }
    }

    if (!imageUrl) {
      imageUrl = await resolveFromTmdbPersonSearch(cleanName, size, tmdbKey);
    }

    if (imageUrl) {
      source = "tmdb";
    }
  }

  // 2. Fallback: Wikipedia portrait lookup only when TMDB returned no portrait
  if (!imageUrl) {
    const wikiUrl = await resolveFromWikipedia(cleanName);
    if (wikiUrl) {
      imageUrl = wikiUrl;
      source = "wikipedia";
    }
  }

  if (imageUrl) {
    setCached(cacheKey, imageUrl, source, CACHE_TTL_MS);
  } else if (tmdbKey) {
    setCached(cacheKey, null, null, NEGATIVE_CACHE_TTL_MS);
  }

    return NextResponse.json(
      { imageUrl, source, tmdbConfigured: Boolean(tmdbKey) },
      {
        headers: {
          "Cache-Control": imageUrl
            ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
            : "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (err) {
    console.warn("actor-photo route fallback:", err);
    return NextResponse.json(
      { imageUrl: null, source: null, tmdbConfigured: false },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }
}

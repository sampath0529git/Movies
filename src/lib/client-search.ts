import type { MediaItem } from "../types";

const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const clientSearchCache = new Map<string, { results: MediaItem[]; expiresAt: number }>();
const inFlightSearches = new Map<string, Promise<MediaItem[]>>();

export function getCachedClientSearch(query: string): MediaItem[] | null {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 2) return [];
  const entry = clientSearchCache.get(normalized);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    clientSearchCache.delete(normalized);
    return null;
  }
  return entry.results;
}

export async function fetchCachedSearch(
  query: string,
  signal?: AbortSignal
): Promise<MediaItem[]> {
  const clean = query.trim();
  const normalized = clean.toLowerCase();
  if (normalized.length < 2) return [];

  const cached = getCachedClientSearch(normalized);
  if (cached !== null) {
    return cached;
  }

  const existing = inFlightSearches.get(normalized);
  if (existing) {
    return existing;
  }

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "";
  const request = fetch(`${apiBase}/api/search?q=${encodeURIComponent(clean)}`, {
    signal,
  })
    .then((res) => (res.ok ? res.json() : { results: [] }))
    .then((data) => {
      const results: MediaItem[] = Array.isArray(data?.results) ? data.results : [];
      if (clientSearchCache.size > 150) {
        clientSearchCache.clear();
      }
      clientSearchCache.set(normalized, {
        results,
        expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
      });
      return results;
    })
    .finally(() => {
      inFlightSearches.delete(normalized);
    });

  inFlightSearches.set(normalized, request);
  return request;
}

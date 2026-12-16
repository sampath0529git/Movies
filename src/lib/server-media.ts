import fs from "fs";
import path from "path";
import dns from "dns";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { MediaItem } from "@/types";
import { readLocalMediaItems, findLocalMediaItem } from "./local-media-store";
import { deduplicateMediaList } from "./media-dedupe";

const DEAD_PLACEHOLDER_SUPABASE_HOST = "haeospomrrhjhkyxyfpq.supabase.co";
const SERVER_POOL_CACHE_TTL_MS = 300_000;
const SERVER_ITEM_CACHE_TTL_MS = 300_000;
const SERVER_COLLECTIONS_CACHE_TTL_MS = 300_000;
const SERVER_ACTOR_CACHE_TTL_MS = 300_000;

let supabaseUnhealthyUntil = 0;
let serverPoolCache: { items: MediaItem[]; expiresAt: number } | null = null;
let inFlightPoolPromise: Promise<MediaItem[]> | null = null;
const serverItemCache = new Map<string, { item: MediaItem; expiresAt: number }>();
let serverCollectionsCache: { items: any[]; expiresAt: number } | null = null;
let inFlightCollectionsPromise: Promise<any[]> | null = null;
const serverActorCache = new Map<string, { items: MediaItem[]; expiresAt: number }>();
let serverSiteSettingsMemoryCache: { settings: Record<string, any>; expiresAt: number } | null = null;

export function invalidateServerMediaCache(idOrSlug?: string) {
  serverPoolCache = null;
  serverActorCache.clear();
  if (idOrSlug) {
    serverItemCache.delete(idOrSlug);
  } else {
    serverItemCache.clear();
  }
}

export function invalidateServerCollectionsCache() {
  serverCollectionsCache = null;
}

export function invalidateServerSiteSettingsCache() {
  serverSiteSettingsMemoryCache = null;
}

export function hasCustomServerSupabaseEnv(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
  return Boolean(
    url &&
      key &&
      !url.includes(DEAD_PLACEHOLDER_SUPABASE_HOST)
  );
}

function getServerSupabaseHost(): string {
  const rawUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    "";
  if (!rawUrl) return "";
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "";
  }
}

async function isSupabaseDnsReachable(): Promise<boolean> {
  if (!hasCustomServerSupabaseEnv()) return false;
  const host = getServerSupabaseHost();
  if (!host || host === DEAD_PLACEHOLDER_SUPABASE_HOST) return false;
  if (typeof dns?.promises?.lookup !== "function") {
    return true;
  }
  try {
    const ok = await Promise.race([
      dns.promises
        .lookup(host)
        .then(() => true)
        .catch((err: any) => {
          const msg = String(err?.message || err?.code || "").toLowerCase();
          if (msg.includes("not implemented") || msg.includes("enosys")) {
            return true;
          }
          return false;
        }),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000)),
    ]);
    if (!ok) {
      markServerSupabaseUnhealthy(true);
    }
    return ok;
  } catch {
    return true;
  }
}

export function shouldSkipServerSupabase(): boolean {
  if (!hasCustomServerSupabaseEnv()) return true;
  return Date.now() < supabaseUnhealthyUntil;
}

export function markServerSupabaseUnhealthy(isPermanentDnsError = false) {
  // Short cooldown so transient cold-starts or blips never hide movies for minutes
  const ttlMs = isPermanentDnsError ? 20_000 : 5_000;
  supabaseUnhealthyUntil = Date.now() + ttlMs;
}

async function runSupabaseWithTimeout<T>(
  fn: (supabase: ReturnType<typeof getServerSupabase>) => PromiseLike<T>,
  timeoutMs = 6000
): Promise<T | null> {
  if (shouldSkipServerSupabase()) return null;
  if (!(await isSupabaseDnsReachable())) return null;
  try {
    const supabase = getServerSupabase();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        markServerSupabaseUnhealthy(false);
        resolve(null);
      }, timeoutMs);
    });
    const res = await Promise.race([
      Promise.resolve(fn(supabase)).catch((err: any) => {
        const msg = String(err?.message || err?.cause?.code || err || "");
        const isDns =
          msg.includes("ENOTFOUND") ||
          msg.includes("EAI_AGAIN") ||
          msg.includes("fetch failed");
        markServerSupabaseUnhealthy(isDns);
        return null;
      }),
      timeoutPromise,
    ]);
    if (timer) clearTimeout(timer);
    if (res && typeof res === "object" && "error" in (res as any) && (res as any).error) {
      const errObj = (res as any).error;
      const msg = String(errObj?.message || errObj?.details || "");
      if (msg.includes("ENOTFOUND") || msg.includes("fetch failed")) {
        markServerSupabaseUnhealthy(true);
      }
    }
    return res as T | null;
  } catch {
    markServerSupabaseUnhealthy(true);
    return null;
  }
}

export function getServerSupabase() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    `https://${DEAD_PLACEHOLDER_SUPABASE_HOST}`;
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhhZW9zcG9tcnJoamhreXh5ZnBxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3Mjg5MDgsImV4cCI6MjA5ODMwNDkwOH0.h_RbTvPwJNHQSXtF10gepz_rilykisKPdHgqnrzb2aU";
  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      fetch: (input, init) => {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          hasCustomServerSupabaseEnv() ? 8000 : 1000
        );
        if (init?.signal) {
          init.signal.addEventListener("abort", () => controller.abort(), { once: true });
        }
        return fetch(input, { ...init, signal: controller.signal }).finally(() =>
          clearTimeout(timeout)
        );
      },
    },
  });
}

function mapSupabaseMediaFull(d: any): MediaItem {
  const extra = d.subtitles && typeof d.subtitles === "object" ? d.subtitles : {};
  const normalizedType: "MOVIE" | "TV" =
    d.type === "TV" || d.type === "TV_SHOW" ? "TV" : "MOVIE";
  const rawGenres = d.genres ?? d.itemGenres ?? extra.genres;
  const genres =
    Array.isArray(rawGenres) && rawGenres.length > 0
      ? rawGenres
      : d.genre
        ? String(d.genre)
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean)
        : [];
  const releaseDate = d.release_date || d.releaseDate || extra.releaseDate || "";
  const createdAtMillis = getServerCreatedTimestamp(d.created_at);

  return {
    id: String(d.id),
    title: d.title || "Untitled",
    type: normalizedType,
    imageUrl: d.image_url || "",
    bannerUrl: d.banner_url || extra.bannerUrl || "",
    description: d.description || "",
    year: d.year ? String(d.year) : releaseDate ? String(releaseDate).slice(0, 4) : "",
    releaseDate,
    duration: d.duration || extra.duration || "",
    quality: d.quality || "HD",
    rating: d.rating ? String(d.rating) : "",
    genre: d.genre || genres[0] || "",
    genres,
    country: d.country || "",
    network: d.network || "",
    slug: d.custom_slug || "",
    tmdbId: d.tmdbId || d.tmdb_id || extra.tmdbId || "",
    videoUrl: d.stream_url || "",
    trailerUrl: d.trailerUrl || d.trailer_url || extra.trailerUrl || "",
    subtitleUrl: extra.subtitleUrl || "",
    subtitle_vtt: extra.subtitle_vtt || "",
    language: d.language || extra.language || "",
    cast: Array.isArray(d.cast_list) ? d.cast_list : [],
    seasons: Array.isArray(d.seasons) ? d.seasons : [],
    players: d.players || extra.players || undefined,
    downloads: d.downloads || extra.downloads || undefined,
    featured: parseBooleanFlag(d.featured),
    trending: parseBooleanFlag(d.trending),
    isUpcoming: parseBooleanFlag(d.is_upcoming ?? d.isUpcoming ?? extra.isUpcoming),
    status: (d.status || d.itemStatus || extra.status || "Published") as "Published" | "Draft",
    seoTitle: d.seo_title || extra.seoTitle || undefined,
    metaDescription: d.meta_description || extra.metaDescription || undefined,
    keywords: Array.isArray(d.keywords)
      ? d.keywords
      : Array.isArray(extra.keywords)
        ? extra.keywords
        : undefined,
    articleBody: d.article_body || extra.articleBody || "",
    schemaMarkup: d.schema_markup || extra.schemaMarkup || undefined,
    createdAt:
      Number.isFinite(createdAtMillis) && createdAtMillis > 0
        ? new Date(createdAtMillis).toISOString()
        : undefined,
    _isSummary: false,
  };
}

const SERVER_DETAIL_MEDIA_COLUMNS =
  "id, title, type, image_url, banner_url, rating, year, quality, genre, country, network, description, cast_list, seasons, featured, trending, custom_slug, stream_url, downloads, players, subtitles, created_at";
const SERVER_DETAIL_MEDIA_COLUMNS_LEGACY =
  "id, title, type, image_url, rating, year, quality, genre, country, network, description, cast_list, seasons, featured, trending, custom_slug, stream_url, subtitles, created_at";
const SERVER_COLLECTION_COLUMNS =
  "id, title, slug, description, backdrop_url, poster_url, category, featured, item_ids, created_at, updated_at";
const SERVER_SETTINGS_COLUMNS =
  "id, ad_direct_link, telegram_link, discord_link, facebook_link, ad_banner_header, ad_banner_header_mobile, ad_banner_watch_top, ad_banner_watch_top_mobile, ad_banner_watch_bottom, ad_banner_watch_bottom_mobile, ad_banner_in_feed, ad_banner_in_feed_mobile, ad_banner_footer, ad_banner_footer_mobile, show_ad_placeholders";

function isMissingServerColumnError(err: any): boolean {
  const msg = String(err?.message || err?.details || "").toLowerCase();
  return msg.includes("column") && (msg.includes("schema cache") || msg.includes("does not exist"));
}

export const fetchMediaItemForSEO = cache(async (idOrSlug: string): Promise<MediaItem | null> => {
  try {
    const clean = String(idOrSlug || "").trim();
    if (!clean) return null;

    const cached = serverItemCache.get(clean);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.item;
    }

    let found: MediaItem | null = null;

    if (hasCustomServerSupabaseEnv()) {
      let bySlugRes: any = await runSupabaseWithTimeout(async (supabase) =>
        supabase
          .from("media")
          .select(SERVER_DETAIL_MEDIA_COLUMNS)
          .eq("custom_slug", clean)
          .limit(1)
      );
      if (bySlugRes?.error && isMissingServerColumnError(bySlugRes.error)) {
        bySlugRes = await runSupabaseWithTimeout(async (supabase) =>
          supabase
            .from("media")
            .select(SERVER_DETAIL_MEDIA_COLUMNS_LEGACY)
            .eq("custom_slug", clean)
            .limit(1)
        );
      }
      if (bySlugRes?.data && bySlugRes.data[0]) {
        found = mapSupabaseMediaFull(bySlugRes.data[0]);
      }
      if (!found && !shouldSkipServerSupabase()) {
        let byIdRes: any = await runSupabaseWithTimeout(async (supabase) =>
          supabase
            .from("media")
            .select(SERVER_DETAIL_MEDIA_COLUMNS)
            .eq("id", clean)
            .maybeSingle()
        );
        if (byIdRes?.error && isMissingServerColumnError(byIdRes.error)) {
          byIdRes = await runSupabaseWithTimeout(async (supabase) =>
            supabase
              .from("media")
              .select(SERVER_DETAIL_MEDIA_COLUMNS_LEGACY)
              .eq("id", clean)
              .maybeSingle()
          );
        }
        if (byIdRes?.data) {
          found = mapSupabaseMediaFull(byIdRes.data);
        }
      }
    }

    if (!found) {
      found = findLocalMediaItem(clean);
    }

    if (found) {
      serverItemCache.set(clean, {
        item: found,
        expiresAt: Date.now() + SERVER_ITEM_CACHE_TTL_MS,
      });
    }

    return found;
  } catch (err) {
    console.warn("fetchMediaItemForSEO fallback:", err);
    return null;
  }
});

export async function fetchAllCollectionsForServer(): Promise<any[]> {
  if (serverCollectionsCache && Date.now() < serverCollectionsCache.expiresAt) {
    return serverCollectionsCache.items;
  }

  if (inFlightCollectionsPromise) {
    return inFlightCollectionsPromise;
  }

  inFlightCollectionsPromise = (async () => {
    try {
      if (!hasCustomServerSupabaseEnv()) {
        return [];
      }

      const res: any = await runSupabaseWithTimeout(
        async (supabase) =>
          supabase
            .from("collections")
            .select(SERVER_COLLECTION_COLUMNS)
            .order("created_at", { ascending: false })
            .limit(200),
        6000
      );

      if (res && !res.error && Array.isArray(res.data)) {
        const mapped = res.data.map((d: any) => ({
          id: d.id,
          title: d.title,
          slug: d.slug,
          description: d.description || "",
          backdropUrl: d.backdrop_url || "",
          posterUrl: d.poster_url || "",
          category: d.category || "Curated",
          featured: Boolean(d.featured),
          itemIds: Array.isArray(d.item_ids) ? d.item_ids : [],
          createdAt: d.created_at,
          updatedAt: d.updated_at,
        }));
        serverCollectionsCache = {
          items: mapped,
          expiresAt: Date.now() + SERVER_COLLECTIONS_CACHE_TTL_MS,
        };
        return mapped;
      }

      return serverCollectionsCache?.items || [];
    } catch (err) {
      console.warn("fetchAllCollectionsForServer fallback:", err);
      return serverCollectionsCache?.items || [];
    }
  })().finally(() => {
    inFlightCollectionsPromise = null;
  });

  return inFlightCollectionsPromise;
}

export async function fetchCollectionForSEO(slugOrId: string): Promise<any | null> {
  try {
    const cachedList = await fetchAllCollectionsForServer();
    const fromList = cachedList.find((c) => c.slug === slugOrId || c.id === slugOrId);
    if (fromList) return fromList;

    if (hasCustomServerSupabaseEnv()) {
      const bySlugRes: any = await runSupabaseWithTimeout(async (supabase) =>
        supabase
          .from("collections")
          .select(SERVER_COLLECTION_COLUMNS)
          .eq("slug", slugOrId)
          .limit(1)
      );
      if (bySlugRes?.data && bySlugRes.data[0]) {
        const bySlug = bySlugRes.data[0];
        return {
          id: bySlug.id,
          title: bySlug.title,
          slug: bySlug.slug,
          description: bySlug.description,
          backdropUrl: bySlug.backdrop_url,
          posterUrl: bySlug.poster_url,
          category: bySlug.category,
          featured: bySlug.featured,
          itemIds: bySlug.item_ids || [],
        };
      }
      if (!shouldSkipServerSupabase()) {
        const byIdRes: any = await runSupabaseWithTimeout(async (supabase) =>
          supabase
            .from("collections")
            .select(SERVER_COLLECTION_COLUMNS)
            .eq("id", slugOrId)
            .maybeSingle()
        );
        if (byIdRes?.data) {
          const byId = byIdRes.data;
          return {
            id: byId.id,
            title: byId.title,
            slug: byId.slug,
            description: byId.description,
            backdropUrl: byId.backdrop_url,
            posterUrl: byId.poster_url,
            category: byId.category,
            featured: byId.featured,
            itemIds: byId.item_ids || [],
          };
        }
      }
    }
  } catch (err) {
    console.warn("fetchCollectionForSEO fallback:", err);
  }

  return null;
}

function parseBooleanFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1";
  }
  return value === 1;
}

function toSummaryMediaItem(raw: any): MediaItem {
  const extra = raw.subtitles && typeof raw.subtitles === "object" ? raw.subtitles : {};
  const normalizedType: "MOVIE" | "TV" =
    raw.type === "TV" || raw.type === "TV_SHOW" ? "TV" : "MOVIE";
  const rawGenres = raw.genres ?? raw.itemGenres ?? extra.genres;
  const genres =
    Array.isArray(rawGenres) && rawGenres.length > 0
      ? rawGenres
      : raw.genre
        ? String(raw.genre)
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean)
        : [];
  const releaseDate = raw.release_date || raw.releaseDate || extra.releaseDate || "";

  const rawCreatedAt = raw.created_at ?? raw.createdAt;
  const createdAtMillis = getServerCreatedTimestamp(rawCreatedAt);

  return {
    id: String(raw.id),
    title: raw.title || "Untitled",
    type: normalizedType,
    imageUrl: raw.image_url || raw.imageUrl || "",
    bannerUrl: raw.banner_url || raw.bannerUrl || extra.bannerUrl || "",
    rating: raw.rating ? String(raw.rating) : "",
    year: raw.year ? String(raw.year) : releaseDate ? String(releaseDate).slice(0, 4) : "",
    releaseDate,
    duration: raw.duration || extra.duration || "",
    quality: raw.quality || "HD",
    genre: raw.genre || genres[0] || "",
    genres,
    country: raw.country || "",
    network: raw.network || "",
    language: raw.language || extra.language || "",
    description: "",
    slug: raw.custom_slug || raw.slug || "",
    tmdbId: raw.tmdbId || raw.tmdb_id || extra.tmdbId || "",
    isUpcoming: parseBooleanFlag(raw.is_upcoming ?? raw.isUpcoming ?? extra.isUpcoming),
    status: (raw.status || raw.itemStatus || extra.status || "Published") as "Published" | "Draft",
    trending: parseBooleanFlag(raw.trending),
    featured: parseBooleanFlag(raw.featured),
    createdAt:
      Number.isFinite(createdAtMillis) && createdAtMillis > 0
        ? new Date(createdAtMillis).toISOString()
        : undefined,
    _isSummary: true,
  };
}

function getServerReleaseTimestamp(item: Pick<MediaItem, "releaseDate" | "year">): number {
  const rd = String(item.releaseDate || "").trim();
  if (rd) {
    const parsed = Date.parse(rd);
    if (!Number.isNaN(parsed)) return parsed;
  }
  const yearMatch = /\b(19|20)\d{2}\b/.exec(String(item.year || ""));
  if (yearMatch) {
    const parsedYear = Date.parse(`${yearMatch[0]}-01-01`);
    if (!Number.isNaN(parsedYear)) return parsedYear;
  }
  return 0;
}

function getServerCreatedTimestamp(createdAt: any): number {
  if (!createdAt) return 0;
  if (typeof createdAt?.toMillis === "function") return createdAt.toMillis();
  if (typeof createdAt?.seconds === "number") return createdAt.seconds * 1000;
  const parsed = Date.parse(String(createdAt));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function compareServerMediaDesc(a: MediaItem, b: MediaItem): number {
  const diff = getServerReleaseTimestamp(b) - getServerReleaseTimestamp(a);
  if (diff !== 0) return diff;
  return getServerCreatedTimestamp(b.createdAt) - getServerCreatedTimestamp(a.createdAt);
}

const SERVER_LIGHTWEIGHT_COLUMNS =
  "id, title, type, image_url, banner_url, rating, year, quality, genre, country, network, custom_slug, featured, trending, created_at, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId";
const SERVER_LIGHTWEIGHT_COLUMNS_LEGACY =
  "id, title, type, image_url, rating, year, quality, genre, country, network, custom_slug, featured, trending, created_at, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId";

async function fetchAllSupabaseMediaPool(): Promise<{ ok: boolean; items: MediaItem[] }> {
  if (!hasCustomServerSupabaseEnv()) {
    return { ok: true, items: [] };
  }

  const BATCH_SIZE = 500;
  const MAX_PAGES = 20;
  const allRows: any[] = [];
  let useLegacyFallback = false;
  let hadError = false;

  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * BATCH_SIZE;
    const to = from + BATCH_SIZE - 1;

    let res: any = await runSupabaseWithTimeout(
      async (supabase) =>
        supabase
          .from("media")
          .select((useLegacyFallback ? SERVER_LIGHTWEIGHT_COLUMNS_LEGACY : SERVER_LIGHTWEIGHT_COLUMNS) as string)
          .order("created_at", { ascending: false })
          .range(from, to),
      6000
    );

    if (res?.error && !useLegacyFallback && isMissingServerColumnError(res.error)) {
      useLegacyFallback = true;
      res = await runSupabaseWithTimeout(
        async (supabase) =>
          supabase
            .from("media")
            .select(SERVER_LIGHTWEIGHT_COLUMNS_LEGACY)
            .order("created_at", { ascending: false })
            .range(from, to),
        6000
      );
    }

    if (!res || res.error || !Array.isArray(res.data)) {
      hadError = true;
      break;
    }

    allRows.push(...res.data);
    if (res.data.length < BATCH_SIZE) {
      break;
    }
  }

  const items: MediaItem[] = [];
  for (const row of allRows) {
    const mapped = toSummaryMediaItem(row);
    if (mapped.status !== "Draft") {
      items.push(mapped);
    }
  }

  return { ok: !hadError || items.length > 0, items };
}

export async function fetchSharedMediaPool(): Promise<MediaItem[]> {
  if (serverPoolCache && Date.now() < serverPoolCache.expiresAt) {
    return serverPoolCache.items;
  }

  if (inFlightPoolPromise) {
    return inFlightPoolPromise;
  }

  inFlightPoolPromise = (async () => {
    try {
      const [{ ok: supabaseOk, items: sbItems }, localItems] = await Promise.all([
        fetchAllSupabaseMediaPool(),
        Promise.resolve(readLocalMediaItems()),
      ]);

      const mergedMap = new Map<string, MediaItem>();
      for (const item of sbItems) {
        if (item?.id && item.status !== "Draft") {
          mergedMap.set(item.id, item);
        }
      }
      for (const item of localItems) {
        if (item?.id && item.status !== "Draft" && !mergedMap.has(item.id)) {
          mergedMap.set(item.id, toSummaryMediaItem(item));
        }
      }

      const sorted = deduplicateMediaList(Array.from(mergedMap.values())).sort(compareServerMediaDesc);

      // Never poison cache when Supabase failed and stale cache exists
      if (!supabaseOk && serverPoolCache && serverPoolCache.items.length > 0 && sorted.length === 0) {
        return serverPoolCache.items;
      }

      if (supabaseOk || sorted.length > 0) {
        serverPoolCache = {
          items: sorted,
          expiresAt: Date.now() + SERVER_POOL_CACHE_TTL_MS,
        };
      }

      return sorted;
    } catch (err) {
      console.warn("fetchSharedMediaPool fallback:", err);
      return serverPoolCache?.items || [];
    }
  })().finally(() => {
    inFlightPoolPromise = null;
  });

  return inFlightPoolPromise;
}

function normalizeServerActorName(name: string): string {
  try {
    return decodeURIComponent(name || "")
      .toLowerCase()
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  } catch {
    return String(name || "")
      .toLowerCase()
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
}

export async function fetchActorMediaForServer(actorName: string): Promise<MediaItem[]> {
  const target = normalizeServerActorName(actorName);
  if (!target) return [];

  const cached = serverActorCache.get(target);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.items;
  }

  const matched: MediaItem[] = [];
  const seenIds = new Set<string>();

  if (hasCustomServerSupabaseEnv()) {
    const BATCH_SIZE = 500;
    const MAX_PAGES = 20;
    const ACTOR_COLUMNS =
      "id, title, type, image_url, banner_url, rating, year, quality, genre, country, network, custom_slug, featured, trending, created_at, cast_list, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId";

    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * BATCH_SIZE;
      const to = from + BATCH_SIZE - 1;
      const res: any = await runSupabaseWithTimeout(
        async (supabase) =>
          supabase
            .from("media")
            .select(ACTOR_COLUMNS)
            .order("created_at", { ascending: false })
            .range(from, to),
        6000
      );
      if (!res || res.error || !Array.isArray(res.data)) break;

      for (const row of res.data) {
        const castArr = Array.isArray(row.cast_list) ? row.cast_list : [];
        const hasActor = castArr.some(
          (member: unknown) =>
            typeof member === "string" && normalizeServerActorName(member) === target
        );
        if (!hasActor) continue;
        const summary = toSummaryMediaItem(row);
        if (summary.status === "Draft" || seenIds.has(summary.id)) continue;
        summary.cast = castArr;
        seenIds.add(summary.id);
        matched.push(summary);
      }

      if (res.data.length < BATCH_SIZE) break;
    }
  }

  for (const localItem of readLocalMediaItems()) {
    if (localItem.status === "Draft" || seenIds.has(localItem.id)) continue;
    const castArr = Array.isArray(localItem.cast) ? localItem.cast : [];
    const hasActor = castArr.some(
      (member) => typeof member === "string" && normalizeServerActorName(member) === target
    );
    if (hasActor) {
      seenIds.add(localItem.id);
      matched.push(localItem);
    }
  }

  const sorted = deduplicateMediaList(matched).sort(compareServerMediaDesc);
  if (serverActorCache.size > 200) {
    serverActorCache.clear();
  }
  serverActorCache.set(target, {
    items: sorted,
    expiresAt: Date.now() + SERVER_ACTOR_CACHE_TTL_MS,
  });
  return sorted;
}

export async function fetchHomeTrendingMedia(): Promise<MediaItem[]> {
  try {
    const pool = await fetchSharedMediaPool();
    return pool
      .filter((m) => Boolean(m.imageUrl))
      .sort((a, b) => parseFloat(String(b.rating) || "0") - parseFloat(String(a.rating) || "0"))
      .slice(0, 12);
  } catch (err) {
    console.warn("fetchHomeTrendingMedia fallback:", err);
    return [];
  }
}

export async function fetchCatalogInitialMedia(
  typeFilter?: "MOVIE" | "TV",
  limit = 32
): Promise<MediaItem[]> {
  try {
    const pool = await fetchSharedMediaPool();
    const filtered = typeFilter ? pool.filter((m) => m.type === typeFilter) : pool;
    return limit > 0 ? filtered.slice(0, limit) : filtered;
  } catch (err) {
    console.warn("fetchCatalogInitialMedia fallback:", err);
    return [];
  }
}

export async function fetchPaginatedMediaPool(options: {
  type?: "MOVIE" | "TV";
  offset?: number;
  limit?: number;
}): Promise<{ items: MediaItem[]; total: number; hasMore: boolean }> {
  const pool = await fetchSharedMediaPool();
  const filtered = options.type ? pool.filter((m) => m.type === options.type) : pool;
  const offset = Math.max(0, Number(options.offset) || 0);
  const limit = Math.min(200, Math.max(1, Number(options.limit) || 48));
  const items = filtered.slice(offset, offset + limit);
  return {
    items,
    total: filtered.length,
    hasMore: offset + items.length < filtered.length,
  };
}

function normalizeGenreSet(genreInput: string | string[]): Set<string> {
  const rawList = Array.isArray(genreInput) ? genreInput : [genreInput];
  const out = new Set<string>();
  for (const entry of rawList) {
    if (!entry) continue;
    for (const part of String(entry).split(",")) {
      const clean = part.trim().toLowerCase();
      if (clean) out.add(clean);
    }
  }
  return out;
}

export async function fetchRelatedMediaForServer(
  type: "MOVIE" | "TV",
  genre: string | string[],
  excludeId: string
): Promise<MediaItem[]> {
  const basePool = await fetchSharedMediaPool();
  const pool = basePool.filter((m) => m.id !== excludeId && m.status !== "Draft");
  if (pool.length === 0) return [];

  const targetGenres = normalizeGenreSet(genre);
  const scoreItem = (candidate: MediaItem): number => {
    let score = 0;
    if (candidate.type === type) score += 2;
    const candidateGenres = normalizeGenreSet(
      candidate.genres && candidate.genres.length > 0 ? candidate.genres : candidate.genre || ""
    );
    let sharedGenres = 0;
    targetGenres.forEach((g) => {
      if (candidateGenres.has(g)) sharedGenres += 1;
    });
    score += sharedGenres * 5;
    const ratingVal = parseFloat(String(candidate.rating || "0")) || 0;
    score += Math.min(ratingVal, 10) * 0.1;
    return score;
  };

  const ranked = [...pool].sort((a, b) => scoreItem(b) - scoreItem(a));
  const sameType = ranked.filter((m) => m.type === type).slice(0, 8);
  const crossType = ranked.filter((m) => m.type !== type).slice(0, 6);
  const pickedIds = new Set<string>();
  const combined: MediaItem[] = [];

  for (const m of [...sameType, ...crossType, ...ranked]) {
    if (pickedIds.has(m.id)) continue;
    pickedIds.add(m.id);
    combined.push(m);
    if (combined.length >= 14) break;
  }

  return combined;
}

async function loadSiteSettingsForServerDirect(): Promise<Record<string, any>> {
  let fileSettings: Record<string, any> = {};
  try {
    const baseDir = typeof process?.cwd === "function" ? process.cwd() : "/tmp";
    const settingsPath = path.resolve(baseDir, ".data", "site-settings.json");
    if (typeof fs?.existsSync === "function" && fs.existsSync(settingsPath)) {
      const raw = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      if (raw && typeof raw === "object") {
        fileSettings = raw;
      }
    }
  } catch {
    // ignore
  }

  let sbSettings: Record<string, any> = {};
  if (hasCustomServerSupabaseEnv()) {
    let sbRes: any = await runSupabaseWithTimeout(
      async (supabase) =>
        supabase
          .from("settings")
          .select(SERVER_SETTINGS_COLUMNS)
          .in("id", ["global", "global_extended_v1"]),
      4000
    );
    if (sbRes?.error && isMissingServerColumnError(sbRes.error)) {
      sbRes = await runSupabaseWithTimeout(
        async (supabase) =>
          supabase
            .from("settings")
            .select("id, ad_direct_link")
            .in("id", ["global", "global_extended_v1"]),
        4000
      );
    }
    if (sbRes?.data && Array.isArray(sbRes.data)) {
      const globalRow = sbRes.data.find((r: any) => r.id === "global");
      const extendedRow = sbRes.data.find((r: any) => r.id === "global_extended_v1");
      if (globalRow) {
        sbSettings = {
          adDirectLink: globalRow.ad_direct_link || "",
          telegramLink: globalRow.telegram_link || "",
          discordLink: globalRow.discord_link || "",
          facebookLink: globalRow.facebook_link || "",
          adBannerHeader: globalRow.ad_banner_header || "",
          adBannerHeaderMobile: globalRow.ad_banner_header_mobile || "",
          adBannerWatchTop: globalRow.ad_banner_watch_top || "",
          adBannerWatchTopMobile: globalRow.ad_banner_watch_top_mobile || "",
          adBannerWatchBottom: globalRow.ad_banner_watch_bottom || "",
          adBannerWatchBottomMobile: globalRow.ad_banner_watch_bottom_mobile || "",
          adBannerInFeed: globalRow.ad_banner_in_feed || "",
          adBannerInFeedMobile: globalRow.ad_banner_in_feed_mobile || "",
          adBannerFooter: globalRow.ad_banner_footer || "",
          adBannerFooterMobile: globalRow.ad_banner_footer_mobile || "",
          showAdPlaceholders: globalRow.show_ad_placeholders,
        };
      }
      if (
        extendedRow &&
        typeof extendedRow.ad_direct_link === "string" &&
        extendedRow.ad_direct_link.trim().startsWith("{")
      ) {
        try {
          const parsed = JSON.parse(extendedRow.ad_direct_link);
          sbSettings = { ...sbSettings, ...parsed };
        } catch {}
      }
    }
  }

  return {
    adDirectLink: fileSettings.adDirectLink || sbSettings.adDirectLink || "",
    telegramLink: fileSettings.telegramLink || sbSettings.telegramLink || "",
    discordLink: fileSettings.discordLink || sbSettings.discordLink || "",
    facebookLink: fileSettings.facebookLink || sbSettings.facebookLink || "",
    adBannerHeader: fileSettings.adBannerHeader || sbSettings.adBannerHeader || "",
    adBannerHeaderMobile: fileSettings.adBannerHeaderMobile || sbSettings.adBannerHeaderMobile || "",
    adBannerWatchTop: fileSettings.adBannerWatchTop || sbSettings.adBannerWatchTop || "",
    adBannerWatchTopMobile: fileSettings.adBannerWatchTopMobile || sbSettings.adBannerWatchTopMobile || "",
    adBannerWatchBottom: fileSettings.adBannerWatchBottom || sbSettings.adBannerWatchBottom || "",
    adBannerWatchBottomMobile: fileSettings.adBannerWatchBottomMobile || sbSettings.adBannerWatchBottomMobile || "",
    adBannerInFeed: fileSettings.adBannerInFeed || sbSettings.adBannerInFeed || "",
    adBannerInFeedMobile: fileSettings.adBannerInFeedMobile || sbSettings.adBannerInFeedMobile || "",
    adBannerFooter: fileSettings.adBannerFooter || sbSettings.adBannerFooter || "",
    adBannerFooterMobile: fileSettings.adBannerFooterMobile || sbSettings.adBannerFooterMobile || "",
    showAdPlaceholders:
      typeof fileSettings.showAdPlaceholders === "boolean" && fileSettings.updatedAt > 0
        ? fileSettings.showAdPlaceholders
        : typeof sbSettings.showAdPlaceholders === "boolean"
          ? sbSettings.showAdPlaceholders
          : true,
    shareNoticeEnabled:
      typeof fileSettings.shareNoticeEnabled === "boolean" && fileSettings.updatedAt > 0
        ? fileSettings.shareNoticeEnabled
        : typeof sbSettings.shareNoticeEnabled === "boolean"
          ? sbSettings.shareNoticeEnabled
          : true,
    shareNoticeTitle: fileSettings.shareNoticeTitle || sbSettings.shareNoticeTitle || "",
    shareNoticeMessage: fileSettings.shareNoticeMessage || sbSettings.shareNoticeMessage || "",
    shareNoticeUrl: fileSettings.shareNoticeUrl || sbSettings.shareNoticeUrl || "",
    updatedAt: typeof fileSettings.updatedAt === "number" ? fileSettings.updatedAt : 0,
  };
}

const getCachedSiteSettings = unstable_cache(
  loadSiteSettingsForServerDirect,
  ["server-site-settings-v3"],
  { revalidate: 600, tags: ["server-site-settings"] }
);

export async function fetchSiteSettingsForServer(): Promise<Record<string, any>> {
  if (serverSiteSettingsMemoryCache && Date.now() < serverSiteSettingsMemoryCache.expiresAt) {
    return serverSiteSettingsMemoryCache.settings;
  }
  try {
    const resolved = await getCachedSiteSettings();
    serverSiteSettingsMemoryCache = {
      settings: resolved,
      expiresAt: Date.now() + 300_000,
    };
    return resolved;
  } catch {
    try {
      const resolved = await loadSiteSettingsForServerDirect();
      serverSiteSettingsMemoryCache = {
        settings: resolved,
        expiresAt: Date.now() + 300_000,
      };
      return resolved;
    } catch {
      return {};
    }
  }
}

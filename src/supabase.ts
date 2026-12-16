'use client';

import { createClient, type User as SupabaseUser } from '@supabase/supabase-js';
import { useState, useEffect, useCallback, useRef } from 'react';
import { MediaItem, BlogPost, MovieCollection } from './types';
import {
  normalizeMediaTypeValue,
  normalizeCanonicalTitle,
  normalizeCanonicalYear,
  getCanonicalMediaKeys,
  isSameMediaIdentity,
  findMatchingDuplicate,
  groupDuplicateMediaItems,
  deduplicateMediaList,
} from './lib/media-dedupe';

export interface UnifiedAuthUser {
  id: string;
  uid: string;
  email: string | null;
  email_verified: boolean;
  app_metadata?: Record<string, any>;
  user_metadata: {
    avatar_url?: string;
    full_name?: string;
    display_name?: string;
    [key: string]: any;
  };
}

let cachedAuthUser: UnifiedAuthUser | null = null;
let cachedAccessToken: string | null = null;

const CLIENT_MEDIA_CACHE_TTL_MS = 5 * 60 * 1000;
const mediaDetailCache = new Map<string, { value: MediaItem | null; expiresAt: number }>();
const inFlightMediaDetailLookups = new Map<string, Promise<MediaItem | null>>();
const relatedMediaCache = new Map<string, { value: MediaItem[]; expiresAt: number }>();
const inFlightRelatedLookups = new Map<string, Promise<MediaItem[]>>();

function getCachedMediaLookup(key: string): MediaItem | null | undefined {
  const entry = mediaDetailCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    mediaDetailCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCachedMediaLookup(key: string, value: MediaItem | null) {
  const expiresAt = Date.now() + CLIENT_MEDIA_CACHE_TTL_MS;
  mediaDetailCache.set(key, { value, expiresAt });
  if (value) {
    if (value.id) {
      mediaDetailCache.set(`id:${value.id}`, { value, expiresAt });
    }
    if (value.slug) {
      mediaDetailCache.set(`slug:${value.slug}`, { value, expiresAt });
    }
  }
}

const CLIENT_CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
const CLIENT_CATALOG_STORAGE_KEY = 'moviezen_catalog_cache_v2';
let cachedPublicCatalog: { items: MediaItem[]; hasMore: boolean; expiresAt: number } | null = null;
const publicCatalogPageCache = new Map<
  string,
  { items: MediaItem[]; hasMore: boolean; expiresAt: number }
>();
const inFlightPublicCatalogPageFetches = new Map<
  string,
  Promise<{ items: MediaItem[]; hasMore: boolean } | null>
>();
let inFlightPublicCatalogFetch: Promise<MediaItem[] | null> | null = null;

function readClientCatalogPageCache(
  offset: number,
  limit: number
): { items: MediaItem[]; hasMore: boolean } | null {
  const key = `${offset}:${limit}`;
  const mem = publicCatalogPageCache.get(key);
  if (mem && Date.now() < mem.expiresAt) {
    return { items: mem.items, hasMore: mem.hasMore };
  }
  if (offset === 0 && typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(`${CLIENT_CATALOG_STORAGE_KEY}_${key}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          Array.isArray(parsed.items) &&
          typeof parsed.expiresAt === 'number' &&
          Date.now() < parsed.expiresAt
        ) {
          publicCatalogPageCache.set(key, parsed);
          return { items: parsed.items, hasMore: Boolean(parsed.hasMore) };
        }
      }
    } catch {}
  }
  return null;
}

function writeClientCatalogPageCache(
  offset: number,
  limit: number,
  items: MediaItem[],
  hasMore: boolean
) {
  const key = `${offset}:${limit}`;
  const entry = { items, hasMore, expiresAt: Date.now() + CLIENT_CATALOG_CACHE_TTL_MS };
  publicCatalogPageCache.set(key, entry);
  if (offset === 0 && typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(`${CLIENT_CATALOG_STORAGE_KEY}_${key}`, JSON.stringify(entry));
    } catch {}
  }
}

function readClientCatalogCache(): MediaItem[] | null {
  if (cachedPublicCatalog && Date.now() < cachedPublicCatalog.expiresAt) {
    return cachedPublicCatalog.items;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(CLIENT_CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.items) && typeof parsed.expiresAt === 'number' && Date.now() < parsed.expiresAt) {
      cachedPublicCatalog = {
        items: parsed.items,
        hasMore: Boolean(parsed.hasMore),
        expiresAt: parsed.expiresAt,
      };
      return parsed.items;
    }
  } catch {}
  return null;
}

function writeClientCatalogCache(items: MediaItem[], hasMore = false) {
  const expiresAt = Date.now() + CLIENT_CATALOG_CACHE_TTL_MS;
  cachedPublicCatalog = { items, hasMore, expiresAt };
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(CLIENT_CATALOG_STORAGE_KEY, JSON.stringify({ items, hasMore, expiresAt }));
  } catch {
    // Ignore QuotaExceededError on very large catalogs
  }
}

export function clearClientCatalogCache() {
  cachedPublicCatalog = null;
  publicCatalogPageCache.clear();
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(CLIENT_CATALOG_STORAGE_KEY);
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(CLIENT_CATALOG_STORAGE_KEY)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {}
}

export function clearMediaClientCache(idOrSlug?: string) {
  clearClientCatalogCache();
  if (!idOrSlug) {
    mediaDetailCache.clear();
    relatedMediaCache.clear();
    return;
  }
  mediaDetailCache.delete(`id:${idOrSlug}`);
  mediaDetailCache.delete(`slug:${idOrSlug}`);
  relatedMediaCache.clear();
}

type MediaMutationEvent =
  | { type: 'upsert'; item: MediaItem }
  | { type: 'delete'; id: string };

const recentlyDeletedMediaIds = new Set<string>();
const mediaMutationSubscribers = new Set<(event: MediaMutationEvent) => void>();
let revalidateTimer: ReturnType<typeof setTimeout> | null = null;

export function isMediaRecentlyDeleted(id?: string): boolean {
  return Boolean(id && recentlyDeletedMediaIds.has(id));
}

function broadcastMediaMutation(event: MediaMutationEvent) {
  if (event.type === 'delete') {
    recentlyDeletedMediaIds.add(event.id);
  } else if (event.item?.id) {
    recentlyDeletedMediaIds.delete(event.item.id);
  }
  mediaMutationSubscribers.forEach((cb) => cb(event));
}

function triggerMediaCatalogRevalidation() {
  if (typeof window === 'undefined') return;
  if (revalidateTimer) clearTimeout(revalidateTimer);
  revalidateTimer = setTimeout(async () => {
    revalidateTimer = null;
    try {
      const token = await getActiveAuthBearerToken();
      if (!token) return;
      await fetch('/api/media/revalidate', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      // Non-fatal background cache invalidation
    }
  }, 500);
}

function toUnifiedAuthUser(sbUser: SupabaseUser): UnifiedAuthUser {
  const userMeta = sbUser.user_metadata || {};
  return {
    id: sbUser.id,
    uid: sbUser.id,
    email: sbUser.email || null,
    email_verified: Boolean(sbUser.email_confirmed_at),
    app_metadata: sbUser.app_metadata,
    user_metadata: {
      ...userMeta,
      avatar_url: userMeta.avatar_url || userMeta.picture || undefined,
      full_name: userMeta.full_name || userMeta.name || undefined,
      display_name: userMeta.display_name || userMeta.full_name || userMeta.name || undefined,
    },
  };
}

export function getCurrentAuthUser(): UnifiedAuthUser | null {
  return cachedAuthUser;
}

export function markAuthSessionHint(hasSession: boolean) {
  if (typeof window === 'undefined') return;
  try {
    if (hasSession) {
      localStorage.setItem('moviezen_has_auth', '1');
    } else {
      localStorage.removeItem('moviezen_has_auth');
    }
  } catch {}
}

export function hasLikelyAuthSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem('moviezen_has_auth') === '1') return true;
    if (
      window.location.search.includes('code=') ||
      window.location.hash.includes('access_token=')
    ) {
      return true;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        return true;
      }
    }
  } catch {}
  return false;
}

const envSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const envSupabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const supabaseUrl = envSupabaseUrl || 'https://haeospomrrhjhkyxyfpq.supabase.co';
const supabaseAnonKey =
  envSupabaseAnonKey ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhhZW9zcG9tcnJoamhreXh5ZnBxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3Mjg5MDgsImV4cCI6MjA5ODMwNDkwOH0.h_RbTvPwJNHQSXtF10gepz_rilykisKPdHgqnrzb2aU';

export const isUsingCustomSupabaseEnv = Boolean(envSupabaseUrl && envSupabaseAnonKey);
const DEAD_PLACEHOLDER_SUPABASE_HOST = 'haeospomrrhjhkyxyfpq.supabase.co';
export const hasReachableSupabaseConfig =
  isUsingCustomSupabaseEnv || !supabaseUrl.includes(DEAD_PLACEHOLDER_SUPABASE_HOST);

export const supabaseProjectHost = (() => {
  try {
    return new URL(supabaseUrl).host;
  } catch {
    return supabaseUrl;
  }
})();

const SUPABASE_CONFIG_ERROR =
  'Supabase is not configured. Using local server storage until NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are added.';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export const db = supabase; // Exported for compatibility
export const storage = supabase.storage;

async function getSupabaseUidAsync(): Promise<string | null> {
  if (cachedAuthUser?.id) return cachedAuthUser.id;
  if (typeof window === 'undefined' || !hasReachableSupabaseConfig) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const sbUser = data?.session?.user;
    if (sbUser) {
      cachedAuthUser = toUnifiedAuthUser(sbUser);
      cachedAccessToken = data.session?.access_token || null;
      return sbUser.id;
    }
    return null;
  } catch {
    return null;
  }
}

export interface SupabaseResourceStatus {
  name: string;
  ok: boolean;
  count?: number;
  error?: string;
}

export interface SupabaseDiagnostics {
  connected: boolean;
  host: string;
  usingCustomEnv: boolean;
  checkedAt: string;
  resources: SupabaseResourceStatus[];
}

export async function testSupabaseConnection(): Promise<SupabaseDiagnostics> {
  const tables = ['media', 'collections', 'reports', 'settings'] as const;
  const resources: SupabaseResourceStatus[] = [];

  if (!hasReachableSupabaseConfig) {
    for (const table of tables) {
      resources.push({ name: table, ok: false, error: SUPABASE_CONFIG_ERROR });
    }
    resources.push({ name: 'storage:files', ok: false, error: SUPABASE_CONFIG_ERROR });
    return {
      connected: false,
      host: supabaseProjectHost,
      usingCustomEnv: isUsingCustomSupabaseEnv,
      checkedAt: new Date().toISOString(),
      resources,
    };
  }

  for (const table of tables) {
    try {
      const { count, error } = await supabase
        .from(table)
        .select('id', { count: 'exact', head: true });
      if (error) {
        resources.push({
          name: table,
          ok: false,
          error: error.message || 'Table unavailable or permission denied',
        });
      } else {
        resources.push({
          name: table,
          ok: true,
          count: count ?? 0,
        });
      }
    } catch (err: any) {
      resources.push({
        name: table,
        ok: false,
        error: err?.message || 'Network request failed',
      });
    }
  }

  try {
    const { data, error } = await supabase.storage.from('files').list('', { limit: 1 });
    if (error) {
      resources.push({
        name: 'storage:files',
        ok: false,
        error: error.message || 'Bucket "files" not accessible',
      });
    } else {
      resources.push({
        name: 'storage:files',
        ok: true,
        count: data?.length ?? 0,
      });
    }
  } catch (err: any) {
    resources.push({
      name: 'storage:files',
      ok: false,
      error: err?.message || 'Storage check failed',
    });
  }

  return {
    connected: resources.every((r) => r.ok),
    host: supabaseProjectHost,
    usingCustomEnv: isUsingCustomSupabaseEnv,
    checkedAt: new Date().toISOString(),
    resources,
  };
}

export async function saveFormSubmission(usernameOrEmail: string) {
  if (!hasReachableSupabaseConfig) return false;
  const userId = await getSupabaseUidAsync();
  const { error } = await supabase.from('submissions').insert({
    id: `sub_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    username_or_email: usernameOrEmail,
    user_id: userId,
  });
  if (error) {
    console.warn('Supabase saveFormSubmission warning:', error.message);
  }
  return true;
}

export async function saveReport(mediaItemId: string, reason: string, details?: string) {
  if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);
  const userId = (await getSupabaseUidAsync()) || 'anonymous';

  const { error } = await supabase.from('reports').insert({
    id: `report_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    user_id: userId,
    media_item_id: mediaItemId,
    reason,
    details: details || '',
    status: 'pending',
  });
  if (error) throw error;
  return true;
}

export async function saveToWatchlist(mediaItemId: string) {
  const userId = await getSupabaseUidAsync();
  if (!userId) throw new Error('User must be authenticated to add to watchlist');
  if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);

  const { error } = await supabase.from('watchlist').upsert({
    id: `wl_${userId}_${mediaItemId}`,
    user_id: userId,
    media_item_id: mediaItemId,
  });
  if (error) throw error;
  return true;
}

export async function toggleFavorite(mediaItemId: string, isFavorited: boolean) {
  const userId = await getSupabaseUidAsync();
  if (!userId) throw new Error('User must be authenticated to favorite an item');
  if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);

  const favoriteId = `fav_${userId}_${mediaItemId}`;

  if (isFavorited) {
    const { error } = await supabase.from('favorites').delete().eq('id', favoriteId);
    if (error) throw error;
    return false;
  } else {
    const { error } = await supabase.from('favorites').upsert({
      id: favoriteId,
      user_id: userId,
      media_item_id: mediaItemId,
    });
    if (error) throw error;
    return true;
  }
}

export async function checkIsFavorite(mediaItemId: string) {
  if (!hasReachableSupabaseConfig) return false;
  const userId = await getSupabaseUidAsync();
  if (!userId) return false;

  const favoriteId = `fav_${userId}_${mediaItemId}`;
  const { data } = await supabase.from('favorites').select('id').eq('id', favoriteId).maybeSingle();
  return !!data;
}

export async function fetchFavoriteIds(userId?: string | null): Promise<Set<string>> {
  if (!hasReachableSupabaseConfig) return new Set();
  const activeUserId = userId || (await getSupabaseUidAsync());
  if (!activeUserId) return new Set();
  try {
    const { data, error } = await supabase
      .from('favorites')
      .select('media_item_id')
      .eq('user_id', activeUserId);
    if (!error && data) {
      return new Set(data.map((row: any) => String(row.media_item_id)));
    }
  } catch {}
  return new Set();
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function buildSupabaseMediaPayload(mediaData: any) {
  const derivedYear =
    mediaData.year ||
    (typeof mediaData.releaseDate === 'string' && mediaData.releaseDate.length >= 4
      ? mediaData.releaseDate.slice(0, 4)
      : '');
  const cleanPlayers = mediaData.players ? stripUndefinedDeep(mediaData.players) : null;
  const cleanDownloads = mediaData.downloads ? stripUndefinedDeep(mediaData.downloads) : null;
  return {
    title: mediaData.title,
    type: mediaData.type || 'MOVIE',
    image_url: mediaData.imageUrl || '',
    rating: mediaData.rating || '',
    year: derivedYear,
    quality: mediaData.quality || 'HD',
    genre: mediaData.genre || (Array.isArray(mediaData.genres) ? mediaData.genres[0] || '' : ''),
    country: mediaData.country || '',
    network: mediaData.network || '',
    description: mediaData.description || '',
    cast_list: Array.isArray(mediaData.cast) ? mediaData.cast : [],
    seasons: Array.isArray(mediaData.seasons) ? stripUndefinedDeep(mediaData.seasons) : [],
    featured: Boolean(mediaData.featured),
    trending: Boolean(mediaData.trending),
    custom_slug: mediaData.slug || '',
    stream_url: mediaData.videoUrl || '',
    banner_url: mediaData.bannerUrl || '',
    downloads: cleanDownloads,
    players: cleanPlayers,
    // Store extended form fields inside the existing `subtitles` JSONB column so both legacy and upgraded schemas persist everything
    subtitles: {
      subtitleUrl: mediaData.subtitleUrl || '',
      subtitle_vtt: mediaData.subtitle_vtt || '',
      trailerUrl: mediaData.trailerUrl || '',
      language: mediaData.language || '',
      duration: mediaData.duration || '',
      releaseDate: mediaData.releaseDate || '',
      genres: Array.isArray(mediaData.genres) ? mediaData.genres : [],
      isUpcoming: Boolean(mediaData.isUpcoming),
      status: mediaData.status || 'Published',
      seoTitle: mediaData.seoTitle || '',
      metaDescription: mediaData.metaDescription || '',
      keywords: Array.isArray(mediaData.keywords) ? mediaData.keywords : [],
      articleBody: mediaData.articleBody || '',
      schemaMarkup: mediaData.schemaMarkup || '',
      tmdbId: mediaData.tmdbId ? String(mediaData.tmdbId).trim() : '',
      bannerUrl: mediaData.bannerUrl || '',
      players: cleanPlayers,
      downloads: cleanDownloads,
    },
  };
}

function isMissingColumnError(err: any): boolean {
  const msg = String(err?.message || err?.details || '').toLowerCase();
  return msg.includes('column') && (msg.includes('schema cache') || msg.includes('does not exist'));
}

function extractMissingColumnName(err: any): string | null {
  const raw = String(err?.message || err?.details || '');
  const schemaCacheMatch = /could not find the '([^']+)' column/i.exec(raw);
  if (schemaCacheMatch?.[1]) return schemaCacheMatch[1];
  const pgMatch = /column\s+"?([a-zA-Z0-9_]+)"?\s+(?:of relation|does not exist)/i.exec(raw);
  if (pgMatch?.[1]) return pgMatch[1];
  return null;
}

function stripOptionalSupabaseColumns(
  payload: Record<string, any>,
  missingCol?: string | null
): Record<string, any> {
  const next = { ...payload };
  if (missingCol && missingCol in next) {
    delete next[missingCol];
    return next;
  }
  delete next.banner_url;
  delete next.downloads;
  delete next.players;
  return next;
}

function buildLocalMediaItem(id: string, mediaData: any, createdAt?: any): MediaItem {
  const derivedYear =
    mediaData.year ||
    (typeof mediaData.releaseDate === 'string' && mediaData.releaseDate.length >= 4
      ? mediaData.releaseDate.slice(0, 4)
      : '');
  const genresList = Array.isArray(mediaData.genres) ? mediaData.genres.filter(Boolean) : [];
  const primaryGenre = String(mediaData.genre || genresList[0] || '').slice(0, 50);

  return {
    id,
    title: String(mediaData.title || 'Untitled').slice(0, 200),
    type: mediaData.type === 'TV' || mediaData.type === 'TV_SHOW' ? 'TV' : 'MOVIE',
    imageUrl: String(mediaData.imageUrl || '').slice(0, 5000),
    bannerUrl: String(mediaData.bannerUrl || '').slice(0, 5000),
    videoUrl: String(mediaData.videoUrl || '').slice(0, 5000),
    trailerUrl: String(mediaData.trailerUrl || '').trim(),
    tmdbId: mediaData.tmdbId ? String(mediaData.tmdbId).trim() : '',
    subtitleUrl: String(mediaData.subtitleUrl || ''),
    subtitle_vtt: String(mediaData.subtitle_vtt || ''),
    rating: String(mediaData.rating || '').slice(0, 10),
    year: String(derivedYear || '').slice(0, 10),
    releaseDate: String(mediaData.releaseDate || ''),
    quality: String(mediaData.quality || 'HD').slice(0, 10),
    genre: primaryGenre,
    genres: genresList,
    country: String(mediaData.country || '').slice(0, 50),
    network: String(mediaData.network || '').slice(0, 50),
    description: String(mediaData.description || '').slice(0, 5000),
    duration: String(mediaData.duration || ''),
    cast: Array.isArray(mediaData.cast) ? mediaData.cast.slice(0, 100) : [],
    seasons: Array.isArray(mediaData.seasons) ? stripUndefinedDeep(mediaData.seasons.slice(0, 50)) : [],
    featured: Boolean(mediaData.featured),
    trending: Boolean(mediaData.trending),
    isUpcoming: Boolean(mediaData.isUpcoming),
    status: mediaData.status === 'Draft' ? 'Draft' : 'Published',
    slug: String(mediaData.slug || ''),
    seoTitle: String(mediaData.seoTitle || ''),
    metaDescription: String(mediaData.metaDescription || ''),
    keywords: Array.isArray(mediaData.keywords) ? mediaData.keywords : undefined,
    articleBody: String(mediaData.articleBody || ''),
    schemaMarkup: String(mediaData.schemaMarkup || ''),
    players: mediaData.players ? stripUndefinedDeep(mediaData.players) : undefined,
    downloads: mediaData.downloads ? stripUndefinedDeep(mediaData.downloads) : undefined,
    createdAt: createdAt || mediaData.createdAt || new Date().toISOString(),
    _isSummary: false,
  };
}

const sessionMediaById = new Map<string, MediaItem>();
const sessionMediaByKey = new Map<string, MediaItem>();
const inFlightMediaSaves = new Map<string, Promise<any>>();

function recordSessionMediaItems(items: MediaItem[]) {
  for (const item of items) {
    if (!item?.id) continue;
    sessionMediaById.set(item.id, item);
    const keys = getCanonicalMediaKeys(item);
    for (const k of keys) {
      sessionMediaByKey.set(k, item);
    }
    const normTitle = normalizeCanonicalTitle(item.title);
    if (normTitle) {
      sessionMediaByKey.set(`${normalizeMediaTypeValue(item.type)}:titleonly:${normTitle}`, item);
    }
  }
}

export async function findExistingMediaItem(
  type: string,
  title: string,
  year?: string,
  tmdbId?: string,
  slug?: string,
  excludeId?: string
): Promise<MediaItem | null> {
  const normType = normalizeMediaTypeValue(type);
  const cleanTitle = String(title || '').trim();
  const normTitle = normalizeCanonicalTitle(cleanTitle);
  const normYear = normalizeCanonicalYear(year);
  const cleanTmdb = String(tmdbId || '').trim();
  const cleanSlug = String(slug || '').trim();

  const candidate = {
    type: normType,
    title: cleanTitle,
    year: normYear,
    tmdbId: cleanTmdb,
    slug: cleanSlug,
  };

  // 1. Instant in-memory check across keys and all loaded catalog items (including summaries)
  if (cleanTmdb) {
    const byTmdb = sessionMediaByKey.get(`${normType}:tmdb:${cleanTmdb}`);
    if (byTmdb && byTmdb.id !== excludeId && !isMediaRecentlyDeleted(byTmdb.id)) {
      return byTmdb;
    }
  }
  if (normTitle) {
    const byTitleYear = sessionMediaByKey.get(`${normType}:title:${normTitle}::${normYear}`);
    if (byTitleYear && byTitleYear.id !== excludeId && !isMediaRecentlyDeleted(byTitleYear.id)) {
      if (isSameMediaIdentity(candidate, byTitleYear)) return byTitleYear;
    }
  }
  if (cleanSlug) {
    const bySlug = sessionMediaByKey.get(`${normType}:slug:${cleanSlug.toLowerCase()}`);
    if (bySlug && bySlug.id !== excludeId && !isMediaRecentlyDeleted(bySlug.id)) {
      if (isSameMediaIdentity(candidate, bySlug)) return bySlug;
    }
  }

  if (sessionMediaById.size > 0) {
    const activeLoaded = Array.from(sessionMediaById.values()).filter(
      (item) => item?.id && !isMediaRecentlyDeleted(item.id)
    );
    const loadedMatch = findMatchingDuplicate(candidate, activeLoaded, excludeId);
    if (loadedMatch) return loadedMatch;
  }

  // 2. Supabase lookup (lightweight columns + limit to avoid SELECT *)
  if (hasReachableSupabaseConfig) {
    try {
      const DUPLICATE_CHECK_COLUMNS =
        'id, title, type, year, custom_slug, tmdbId:subtitles->>tmdbId';
      if (cleanTmdb) {
        const { data: tmdbRows } = await supabase
          .from('media')
          .select(DUPLICATE_CHECK_COLUMNS)
          .eq('type', normType)
          .filter('subtitles->>tmdbId', 'eq', cleanTmdb)
          .limit(5);
        const match = (tmdbRows || [])
          .map(mapSupabaseMedia)
          .find((item) => item.id !== excludeId && !isMediaRecentlyDeleted(item.id));
        if (match) return match;
      }

      if (cleanTitle) {
        const { data: titleRows } = await supabase
          .from('media')
          .select(DUPLICATE_CHECK_COLUMNS)
          .eq('type', normType)
          .ilike('title', cleanTitle)
          .limit(10);
        const exactMatch = (titleRows || [])
          .map(mapSupabaseMedia)
          .find(
            (item) =>
              item.id !== excludeId &&
              !isMediaRecentlyDeleted(item.id) &&
              isSameMediaIdentity(candidate, item)
          );
        if (exactMatch) return exactMatch;

        // Fuzzy token fallback catches punctuation/spacing differences (e.g. "Spider-Man: Home" vs "Spider Man Home")
        const tokens = normTitle.split(' ').filter((t) => t.length >= 3);
        const anchorToken = tokens.sort((a, b) => b.length - a.length)[0];
        if (anchorToken) {
          const { data: fuzzyRows } = await supabase
            .from('media')
            .select(DUPLICATE_CHECK_COLUMNS)
            .eq('type', normType)
            .ilike('title', `%${anchorToken}%`)
            .limit(25);
          const fuzzyMatch = (fuzzyRows || [])
            .map(mapSupabaseMedia)
            .find(
              (item) =>
                item.id !== excludeId &&
                !isMediaRecentlyDeleted(item.id) &&
                isSameMediaIdentity(candidate, item)
            );
          if (fuzzyMatch) return fuzzyMatch;
        }
      }

      if (cleanSlug) {
        const { data: slugRows } = await supabase
          .from('media')
          .select(DUPLICATE_CHECK_COLUMNS)
          .eq('custom_slug', cleanSlug)
          .eq('type', normType)
          .limit(5);
        const slugMatch = (slugRows || [])
          .map(mapSupabaseMedia)
          .find((item) => item.id !== excludeId && !isMediaRecentlyDeleted(item.id));
        if (slugMatch) return slugMatch;
      }
    } catch {}
  } else if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/media?includeDrafts=1', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        const items: MediaItem[] = Array.isArray(json?.items) ? json.items : [];
        const matched = findMatchingDuplicate(candidate, items, excludeId);
        if (matched) return matched;
      }
    } catch {}
  }

  return null;
}

async function saveLocalApiMediaItem(
  item: MediaItem,
  onDuplicate: 'throw' | 'skip' | 'update' = 'throw'
): Promise<MediaItem> {
  const token = await getActiveAuthBearerToken();
  if (!token) {
    throw new Error('Please sign in as an admin to save movies and TV shows.');
  }
  const res = await fetch(`/api/media?onDuplicate=${encodeURIComponent(onDuplicate)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(item),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `Failed to save media item (HTTP ${res.status})`);
  }
  return json?.item || item;
}

export async function saveMediaItem(
  mediaData: any,
  options?: { onDuplicate?: 'throw' | 'skip' | 'update' }
) {
  const normType = normalizeMediaTypeValue(mediaData?.type);
  const derivedYear =
    mediaData?.year ||
    (typeof mediaData?.releaseDate === 'string' && mediaData.releaseDate.length >= 4
      ? mediaData.releaseDate.slice(0, 4)
      : '');
  const primaryKey =
    getCanonicalMediaKeys({
      type: normType,
      title: mediaData?.title || '',
      year: derivedYear,
      tmdbId: mediaData?.tmdbId,
      slug: mediaData?.slug,
    })[0] || '';

  if (primaryKey && inFlightMediaSaves.has(primaryKey)) {
    return inFlightMediaSaves.get(primaryKey)!;
  }

  const runSave = async () => {
    const duplicateMode = options?.onDuplicate || 'throw';
    let existing = await findExistingMediaItem(
      normType,
      mediaData?.title || '',
      derivedYear,
      mediaData?.tmdbId,
      mediaData?.slug
    );

    if (existing) {
      if (duplicateMode === 'skip') {
        return existing;
      }
      if (duplicateMode === 'update') {
        if (existing._isSummary && existing.id) {
          const fullExisting = await fetchMediaByIdUncached(existing.id).catch(() => null);
          if (fullExisting) existing = fullExisting;
        }
        const merged = {
          ...existing,
          ...mediaData,
          players: {
            ...(existing.players || {}),
            ...(mediaData?.players || {}),
          },
          seasons:
            Array.isArray(mediaData?.seasons) && mediaData.seasons.length > 0
              ? mediaData.seasons
              : existing.seasons || [],
        };
        await updateMediaItem(existing.id, merged, { skipDuplicateCheck: true });
        return { ...existing, ...merged, id: existing.id };
      }
      throw new Error(
        `A ${normType === 'MOVIE' ? 'Movie' : 'TV Show'} named "${existing.title || mediaData?.title || 'this title'}" already exists.`
      );
    }

    clearMediaClientCache();
    const mediaId = `media_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const localItem = buildLocalMediaItem(mediaId, mediaData, new Date().toISOString());

    let saved: MediaItem;
    if (hasReachableSupabaseConfig) {
      let payload: Record<string, any> = buildSupabaseMediaPayload(mediaData);
      let data: any = null;
      let error: any = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        const res = await supabase
          .from('media')
          .insert({ id: mediaId, ...payload })
          .select(
            'id, title, type, image_url, rating, year, quality, genre, country, network, description, cast_list, seasons, featured, trending, custom_slug, stream_url, subtitles, created_at'
          )
          .limit(1);
        data = res.data?.[0] || null;
        error = res.error;
        if (!error || !isMissingColumnError(error)) break;
        const missingCol = extractMissingColumnName(error);
        const nextPayload = stripOptionalSupabaseColumns(payload, missingCol);
        if (Object.keys(nextPayload).length === Object.keys(payload).length) break;
        payload = nextPayload;
      }

      if (error) {
        throw new Error(`Failed to save to Supabase: ${error.message}`);
      }

      saved = data ? mapSupabaseMedia(data) : localItem;
    } else {
      saved = await saveLocalApiMediaItem(localItem, duplicateMode);
    }

    recordSessionMediaItems([saved]);
    broadcastMediaMutation({ type: 'upsert', item: saved });
    triggerMediaCatalogRevalidation();
    return saved;
  };

  const promise = runSave().finally(() => {
    if (primaryKey) inFlightMediaSaves.delete(primaryKey);
  });
  if (primaryKey) inFlightMediaSaves.set(primaryKey, promise);
  return promise;
}

export async function updateMediaItem(
  mediaId: string,
  mediaData: any,
  options?: { skipDuplicateCheck?: boolean }
) {
  if (!options?.skipDuplicateCheck) {
    const normType = normalizeMediaTypeValue(mediaData?.type);
    const derivedYear =
      mediaData?.year ||
      (typeof mediaData?.releaseDate === 'string' && mediaData.releaseDate.length >= 4
        ? mediaData.releaseDate.slice(0, 4)
        : '');
    const conflict = await findExistingMediaItem(
      normType,
      mediaData?.title || '',
      derivedYear,
      mediaData?.tmdbId,
      mediaData?.slug,
      mediaId
    );
    if (conflict) {
      throw new Error(
        `Cannot update: another ${normType === 'MOVIE' ? 'Movie' : 'TV Show'} named "${conflict.title}" already exists.`
      );
    }
  }

  clearMediaClientCache(mediaId);
  const localUpdatedItem = buildLocalMediaItem(mediaId, mediaData);

  if (hasReachableSupabaseConfig) {
    let payload: Record<string, any> = buildSupabaseMediaPayload(mediaData);
    let error: any = null;

    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await supabase.from('media').update(payload).eq('id', mediaId);
      error = res.error;
      if (!error || !isMissingColumnError(error)) break;
      const missingCol = extractMissingColumnName(error);
      const nextPayload = stripOptionalSupabaseColumns(payload, missingCol);
      if (Object.keys(nextPayload).length === Object.keys(payload).length) break;
      payload = nextPayload;
    }

    if (error) {
      throw new Error(`Failed to update media in Supabase: ${error.message}`);
    }
  } else {
    await saveLocalApiMediaItem(localUpdatedItem, 'throw');
  }

  recordSessionMediaItems([localUpdatedItem]);
  broadcastMediaMutation({ type: 'upsert', item: localUpdatedItem });
  triggerMediaCatalogRevalidation();
  return true;
}

function purgeSessionMediaById(mediaId: string) {
  sessionMediaById.delete(mediaId);
  for (const [k, v] of sessionMediaByKey.entries()) {
    if (v.id === mediaId) {
      sessionMediaByKey.delete(k);
    }
  }
}

export async function deleteMediaItem(mediaId: string) {
  clearMediaClientCache(mediaId);
  if (hasReachableSupabaseConfig) {
    const { error } = await supabase.from('media').delete().eq('id', mediaId);
    if (error) {
      throw new Error(`Failed to delete media in Supabase: ${error.message}`);
    }
  } else {
    const token = await getActiveAuthBearerToken();
    if (!token) {
      throw new Error('Please sign in as an admin to delete items.');
    }
    const res = await fetch(`/api/media?id=${encodeURIComponent(mediaId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Failed to delete media item (HTTP ${res.status})`);
    }
  }

  purgeSessionMediaById(mediaId);
  broadcastMediaMutation({ type: 'delete', id: mediaId });
  triggerMediaCatalogRevalidation();
  return true;
}

export async function cleanupDuplicateMediaItems(): Promise<{
  groupsCleaned: number;
  deletedCount: number;
  deletedTitles: string[];
}> {
  let deletedCount = 0;
  let groupsCleaned = 0;
  const deletedTitles: string[] = [];

  if (hasReachableSupabaseConfig) {
    // Load explicit detail columns so we merge players/seasons/downloads before deleting duplicates
    const fullItems: MediaItem[] = [];
    const BATCH_SIZE = 500;
    let useLegacyCols = false;
    for (let page = 0; page < 20; page++) {
      const from = page * BATCH_SIZE;
      const to = from + BATCH_SIZE - 1;
      let res: any = await supabase
        .from('media')
        .select((useLegacyCols ? DETAIL_MEDIA_COLUMNS_LEGACY : DETAIL_MEDIA_COLUMNS) as string)
        .order('created_at', { ascending: false })
        .range(from, to);
      if (res.error && !useLegacyCols && isMissingColumnError(res.error)) {
        useLegacyCols = true;
        res = await supabase
          .from('media')
          .select(DETAIL_MEDIA_COLUMNS_LEGACY as string)
          .order('created_at', { ascending: false })
          .range(from, to);
      }
      if (res.error) {
        throw new Error(`Failed to scan Supabase for duplicates: ${res.error.message}`);
      }
      if (!Array.isArray(res.data) || res.data.length === 0) break;
      fullItems.push(...res.data.map(mapSupabaseMedia));
      if (res.data.length < BATCH_SIZE) break;
    }

    const groups = groupDuplicateMediaItems(fullItems);
    groupsCleaned = groups.length;

    const idsToDelete: string[] = [];
    for (const group of groups) {
      if (group.primaryNeedsUpdate) {
        await updateMediaItem(group.primary.id, group.mergedPrimary, {
          skipDuplicateCheck: true,
        });
      }
      for (const dup of group.duplicates) {
        idsToDelete.push(dup.id);
        deletedTitles.push(dup.title);
      }
    }

    for (let i = 0; i < idsToDelete.length; i += 50) {
      const chunk = idsToDelete.slice(i, i + 50);
      const { error } = await supabase.from('media').delete().in('id', chunk);
      if (error) {
        // Fallback to single deletes if batch delete fails
        for (const id of chunk) {
          await deleteMediaItem(id);
          deletedCount += 1;
        }
      } else {
        for (const id of chunk) {
          clearMediaClientCache(id);
          purgeSessionMediaById(id);
          broadcastMediaMutation({ type: 'delete', id });
          deletedCount += 1;
        }
      }
    }
  }

  // Also deduplicate local server catalog (.data/media-catalog.json)
  if (typeof window !== 'undefined') {
    const token = await getActiveAuthBearerToken();
    if (token) {
      try {
        const res = await fetch('/api/media/deduplicate', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const json = await res.json();
          const localRemovedIds: string[] = Array.isArray(json?.removedIds) ? json.removedIds : [];
          const localRemovedTitles: string[] = Array.isArray(json?.removedTitles)
            ? json.removedTitles
            : [];
          if (!hasReachableSupabaseConfig) {
            deletedCount = localRemovedIds.length;
            groupsCleaned = localRemovedIds.length > 0 ? 1 : 0;
            deletedTitles.push(...localRemovedTitles);
          }
          for (const id of localRemovedIds) {
            clearMediaClientCache(id);
            purgeSessionMediaById(id);
            broadcastMediaMutation({ type: 'delete', id });
          }
        } else if (!hasReachableSupabaseConfig) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.error || `Failed to clean duplicates (HTTP ${res.status})`);
        }
      } catch (err) {
        if (!hasReachableSupabaseConfig) throw err;
      }
    } else if (!hasReachableSupabaseConfig) {
      throw new Error('Please sign in as an admin to delete duplicate items.');
    }
  }

  if (deletedCount > 0) {
    clearMediaClientCache();
    triggerMediaCatalogRevalidation();
  }

  return { groupsCleaned, deletedCount, deletedTitles };
}

export async function uploadSubtitleFile(file: File): Promise<string> {
  if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `subtitles/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from('files').upload(filePath, file, { upsert: true });
  if (error) {
    throw new Error(`Supabase storage upload failed: ${error.message}`);
  }
  return supabase.storage.from('files').getPublicUrl(filePath).data.publicUrl;
}

export async function uploadImageFile(file: File): Promise<string> {
  if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);
  const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'image';
  const ext = file.name.split('.').pop()?.toLowerCase() || 'webp';
  const filePath = `images/${Date.now()}_${baseName}.${ext}`;
  const { error } = await supabase.storage.from('files').upload(filePath, file, { upsert: true });
  if (error) {
    throw new Error(`Supabase image upload failed: ${error.message}`);
  }
  return supabase.storage.from('files').getPublicUrl(filePath).data.publicUrl;
}

export interface Report {
  id: string;
  userId: string;
  mediaItemId: string;
  reason: string;
  details: string;
  status: 'pending' | 'reviewed' | 'resolved';
  createdAt: any;
}

export function useReportsData() {
  const [data, setData] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!hasReachableSupabaseConfig) {
        setData([]);
        setError(SUPABASE_CONFIG_ERROR);
        return;
      }
      const { data: rows, error: sbError } = await supabase
        .from('reports')
        .select('id, user_id, media_item_id, reason, details, status, created_at')
        .order('created_at', { ascending: false })
        .limit(200);
      if (sbError) {
        setError(sbError.message);
      } else if (rows) {
        setData(
          rows.map(
            (d) =>
              ({
                id: d.id,
                userId: d.user_id,
                mediaItemId: d.media_item_id,
                reason: d.reason,
                details: d.details,
                status: d.status || 'pending',
                createdAt: d.created_at,
              }) as Report
          )
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  return { data, loading, error, refresh: fetchReports };
}

export async function updateReportStatus(reportId: string, status: 'pending' | 'reviewed' | 'resolved') {
  if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);
  const { error } = await supabase.from('reports').update({ status }).eq('id', reportId);
  if (error) throw error;
  return true;
}

export interface SiteSettings {
  adDirectLink?: string;
  telegramLink?: string;
  discordLink?: string;
  facebookLink?: string;
  adBannerHeader?: string;
  adBannerHeaderMobile?: string;
  adBannerWatchTop?: string;
  adBannerWatchTopMobile?: string;
  adBannerWatchBottom?: string;
  adBannerWatchBottomMobile?: string;
  adBannerInFeed?: string;
  adBannerInFeedMobile?: string;
  adBannerFooter?: string;
  adBannerFooterMobile?: string;
  showAdPlaceholders?: boolean;
  shareNoticeEnabled?: boolean;
  shareNoticeTitle?: string;
  shareNoticeMessage?: string;
  shareNoticeUrl?: string;
  [key: string]: any;
}

export function normalizeExternalUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim().slice(0, 1000);
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function sanitizeBannerCode(raw?: string | null): string {
  return String(raw || '').trim().slice(0, 10000);
}

let cachedSiteSettings: SiteSettings | null = null;
let siteSettingsFetchPromise: Promise<SiteSettings> | null = null;
const siteSettingsSubscribers = new Set<(s: SiteSettings) => void>();

export async function getActiveAuthBearerToken(): Promise<string | null> {
  if (typeof window === 'undefined' || !hasReachableSupabaseConfig) return null;
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      cachedAccessToken = data.session.access_token;
      if (data.session.user) {
        cachedAuthUser = toUnifiedAuthUser(data.session.user);
      }
      return data.session.access_token;
    }
  } catch {
    // ignore
  }

  return cachedAccessToken;
}

function normalizeSiteSettingsRecord(raw: any): SiteSettings {
  if (!raw || typeof raw !== 'object') return {};
  return {
    adDirectLink: raw.ad_direct_link || raw.adDirectLink || '',
    telegramLink: raw.telegram_link || raw.telegramLink || '',
    discordLink: raw.discord_link || raw.discordLink || '',
    facebookLink: raw.facebook_link || raw.facebookLink || '',
    adBannerHeader: raw.ad_banner_header || raw.adBannerHeader || '',
    adBannerHeaderMobile: raw.ad_banner_header_mobile || raw.adBannerHeaderMobile || '',
    adBannerWatchTop: raw.ad_banner_watch_top || raw.adBannerWatchTop || '',
    adBannerWatchTopMobile: raw.ad_banner_watch_top_mobile || raw.adBannerWatchTopMobile || '',
    adBannerWatchBottom: raw.ad_banner_watch_bottom || raw.adBannerWatchBottom || '',
    adBannerWatchBottomMobile: raw.ad_banner_watch_bottom_mobile || raw.adBannerWatchBottomMobile || '',
    adBannerInFeed: raw.ad_banner_in_feed || raw.adBannerInFeed || '',
    adBannerInFeedMobile: raw.ad_banner_in_feed_mobile || raw.adBannerInFeedMobile || '',
    adBannerFooter: raw.ad_banner_footer || raw.adBannerFooter || '',
    adBannerFooterMobile: raw.ad_banner_footer_mobile || raw.adBannerFooterMobile || '',
    showAdPlaceholders:
      typeof raw.show_ad_placeholders === 'boolean'
        ? raw.show_ad_placeholders
        : typeof raw.showAdPlaceholders === 'boolean'
          ? raw.showAdPlaceholders
          : true,
    shareNoticeEnabled:
      typeof raw.share_notice_enabled === 'boolean'
        ? raw.share_notice_enabled
        : typeof raw.shareNoticeEnabled === 'boolean'
          ? raw.shareNoticeEnabled
          : true,
    shareNoticeTitle: raw.share_notice_title || raw.shareNoticeTitle || '',
    shareNoticeMessage: raw.share_notice_message || raw.shareNoticeMessage || '',
    shareNoticeUrl: raw.share_notice_url || raw.shareNoticeUrl || '',
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

function mergeNonEmptySettings(base: SiteSettings, overlay: SiteSettings): SiteSettings {
  const result: SiteSettings = { ...base };
  const stringKeys: (keyof SiteSettings)[] = [
    'adDirectLink',
    'telegramLink',
    'discordLink',
    'facebookLink',
    'adBannerHeader',
    'adBannerHeaderMobile',
    'adBannerWatchTop',
    'adBannerWatchTopMobile',
    'adBannerWatchBottom',
    'adBannerWatchBottomMobile',
    'adBannerInFeed',
    'adBannerInFeedMobile',
    'adBannerFooter',
    'adBannerFooterMobile',
    'shareNoticeTitle',
    'shareNoticeMessage',
    'shareNoticeUrl',
  ];
  for (const key of stringKeys) {
    if (overlay[key]) {
      result[key] = overlay[key];
    } else if (typeof result[key] !== 'string') {
      result[key] = '';
    }
  }
  if (typeof overlay.showAdPlaceholders === 'boolean') {
    result.showAdPlaceholders = overlay.showAdPlaceholders;
  } else if (typeof result.showAdPlaceholders !== 'boolean') {
    result.showAdPlaceholders = true;
  }
  if (typeof overlay.shareNoticeEnabled === 'boolean') {
    result.shareNoticeEnabled = overlay.shareNoticeEnabled;
  } else if (typeof result.shareNoticeEnabled !== 'boolean') {
    result.shareNoticeEnabled = true;
  }
  return result;
}

export function hydrateSiteSettingsCache(initialSettings?: SiteSettings | null) {
  if (!initialSettings || typeof initialSettings !== 'object') return;
  if (!cachedSiteSettings) {
    cachedSiteSettings = normalizeSiteSettingsRecord(initialSettings);
  }
}

const SETTINGS_SESSION_KEY = 'moviezen_site_settings_cache_v1';
const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000;

async function loadSiteSettingsOnce(force = false): Promise<SiteSettings> {
  if (!force && cachedSiteSettings) return cachedSiteSettings;
  if (!force && typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(SETTINGS_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.settings && typeof parsed.expiresAt === 'number' && Date.now() < parsed.expiresAt) {
          cachedSiteSettings = parsed.settings;
          return cachedSiteSettings!;
        }
      }
    } catch {}
  }
  if (!force && siteSettingsFetchPromise) return siteSettingsFetchPromise;

  siteSettingsFetchPromise = (async () => {
    let apiSettings: SiteSettings = {};
    let apiOk = false;

    if (typeof window !== 'undefined') {
      try {
        const res = await fetch('/api/settings', force ? { cache: 'no-store' } : undefined);
        if (res.ok) {
          const json = await res.json();
          if (json?.settings) {
            apiSettings = normalizeSiteSettingsRecord(json.settings);
            apiOk = true;
          }
        }
      } catch {}
    }

    let sbGlobalSettings: SiteSettings = {};
    let sbExtendedSettings: SiteSettings = {};
    // Only query Supabase directly from the browser if /api/settings did not succeed or when force-refreshing in admin
    if ((!apiOk || force) && isUsingCustomSupabaseEnv) {
      try {
        let sbRes: any = await supabase
          .from('settings')
          .select(
            'id, ad_direct_link, telegram_link, discord_link, facebook_link, ad_banner_header, ad_banner_header_mobile, ad_banner_watch_top, ad_banner_watch_top_mobile, ad_banner_watch_bottom, ad_banner_watch_bottom_mobile, ad_banner_in_feed, ad_banner_in_feed_mobile, ad_banner_footer, ad_banner_footer_mobile, show_ad_placeholders'
          )
          .in('id', ['global', 'global_extended_v1']);
        if (sbRes.error && isMissingColumnError(sbRes.error)) {
          sbRes = await supabase
            .from('settings')
            .select('id, ad_direct_link')
            .in('id', ['global', 'global_extended_v1']);
        }
        if (!sbRes.error && Array.isArray(sbRes.data)) {
          const globalRow = sbRes.data.find((r: any) => r.id === 'global');
          const extendedRow = sbRes.data.find((r: any) => r.id === 'global_extended_v1');
          if (globalRow) {
            sbGlobalSettings = normalizeSiteSettingsRecord(globalRow);
          }
          if (
            extendedRow &&
            typeof extendedRow.ad_direct_link === 'string' &&
            extendedRow.ad_direct_link.trim().startsWith('{')
          ) {
            try {
              sbExtendedSettings = normalizeSiteSettingsRecord(JSON.parse(extendedRow.ad_direct_link));
            } catch {
              // ignore invalid JSON fallback
            }
          }
        }
      } catch {}
    }

    let resolved = mergeNonEmptySettings({}, sbGlobalSettings);

    // Apply timestamped sources in chronological order so explicit clears & edits always win
    const timestampedSources = [sbExtendedSettings, apiSettings]
      .filter((src) => typeof src.updatedAt === 'number' && src.updatedAt > 0)
      .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));

    for (const src of timestampedSources) {
      resolved = {
        ...resolved,
        ...src,
        adDirectLink: src.adDirectLink || resolved.adDirectLink || '',
      };
    }

    if (apiOk && timestampedSources.length === 0) {
      resolved = mergeNonEmptySettings(resolved, apiSettings);
    }

    if (typeof resolved.showAdPlaceholders !== 'boolean') {
      resolved.showAdPlaceholders = true;
    }
    if (typeof resolved.shareNoticeEnabled !== 'boolean') {
      resolved.shareNoticeEnabled = true;
    }

    cachedSiteSettings = resolved;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(
          SETTINGS_SESSION_KEY,
          JSON.stringify({ settings: resolved, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS })
        );
      } catch {}
    }
    siteSettingsSubscribers.forEach((cb) => cb(resolved));
    return resolved;
  })().finally(() => {
    siteSettingsFetchPromise = null;
  });

  return siteSettingsFetchPromise;
}

export function useSiteSettings(initialSettings?: SiteSettings | null) {
  if (initialSettings && !cachedSiteSettings) {
    hydrateSiteSettingsCache(initialSettings);
  }
  const [settings, setSettings] = useState<SiteSettings>(() => cachedSiteSettings || initialSettings || {});
  const [loading, setLoading] = useState(!cachedSiteSettings && !initialSettings);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await loadSiteSettingsOnce(true);
      setSettings(next);
    } catch (err: any) {
      setError(err?.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const listener = (s: SiteSettings) => {
      if (active) setSettings(s);
    };
    siteSettingsSubscribers.add(listener);

    if (!cachedSiteSettings) {
      loadSiteSettingsOnce(false)
        .then((next) => {
          if (active) {
            setSettings(next);
            setLoading(false);
          }
        })
        .catch(() => {
          if (active) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
      siteSettingsSubscribers.delete(listener);
    };
  }, []);

  return { settings, loading, error, refresh };
}

export async function saveSiteSettings(settings: Partial<SiteSettings>) {
  if (!cachedSiteSettings) {
    await loadSiteSettingsOnce(false).catch(() => ({}));
  }

  const merged: SiteSettings = {
    ...(cachedSiteSettings || {}),
    ...settings,
  };

  const settingsPayload = {
    adDirectLink: normalizeExternalUrl(merged.adDirectLink),
    telegramLink: normalizeExternalUrl(merged.telegramLink),
    discordLink: normalizeExternalUrl(merged.discordLink),
    facebookLink: normalizeExternalUrl(merged.facebookLink),
    adBannerHeader: sanitizeBannerCode(merged.adBannerHeader),
    adBannerHeaderMobile: sanitizeBannerCode(merged.adBannerHeaderMobile),
    adBannerWatchTop: sanitizeBannerCode(merged.adBannerWatchTop),
    adBannerWatchTopMobile: sanitizeBannerCode(merged.adBannerWatchTopMobile),
    adBannerWatchBottom: sanitizeBannerCode(merged.adBannerWatchBottom),
    adBannerWatchBottomMobile: sanitizeBannerCode(merged.adBannerWatchBottomMobile),
    adBannerInFeed: sanitizeBannerCode(merged.adBannerInFeed),
    adBannerInFeedMobile: sanitizeBannerCode(merged.adBannerInFeedMobile),
    adBannerFooter: sanitizeBannerCode(merged.adBannerFooter),
    adBannerFooterMobile: sanitizeBannerCode(merged.adBannerFooterMobile),
    showAdPlaceholders: merged.showAdPlaceholders !== false,
    shareNoticeEnabled: merged.shareNoticeEnabled !== false,
    shareNoticeTitle: String(merged.shareNoticeTitle || '').trim().slice(0, 120),
    shareNoticeMessage: String(merged.shareNoticeMessage || '').trim().slice(0, 300),
    shareNoticeUrl: normalizeExternalUrl(merged.shareNoticeUrl),
  };

  const updatedAt = Date.now();
  let savedToServer = false;
  let savedToSupabase = false;
  let lastError: any = null;

  // 1. Save to Next.js Server API (/api/settings) so banners work immediately across all visitors
  if (typeof window !== 'undefined') {
    try {
      const token = await getActiveAuthBearerToken();
      if (token) {
        const res = await fetch('/api/settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(settingsPayload),
        });
        if (res.ok) {
          savedToServer = true;
        } else {
          const errData = await res.json().catch(() => ({}));
          lastError = new Error(errData?.error || `Settings API failed (HTTP ${res.status})`);
        }
      }
    } catch (err) {
      lastError = err;
    }
  }

  // 2. Save to Supabase settings table
  if (isUsingCustomSupabaseEnv) {
    try {
      const { error } = await supabase.from('settings').upsert({
        id: 'global',
        ad_direct_link: settingsPayload.adDirectLink,
        telegram_link: settingsPayload.telegramLink,
        discord_link: settingsPayload.discordLink,
        facebook_link: settingsPayload.facebookLink,
        ad_banner_header: settingsPayload.adBannerHeader,
        ad_banner_header_mobile: settingsPayload.adBannerHeaderMobile,
        ad_banner_watch_top: settingsPayload.adBannerWatchTop,
        ad_banner_watch_top_mobile: settingsPayload.adBannerWatchTopMobile,
        ad_banner_watch_bottom: settingsPayload.adBannerWatchBottom,
        ad_banner_watch_bottom_mobile: settingsPayload.adBannerWatchBottomMobile,
        ad_banner_in_feed: settingsPayload.adBannerInFeed,
        ad_banner_in_feed_mobile: settingsPayload.adBannerInFeedMobile,
        ad_banner_footer: settingsPayload.adBannerFooter,
        ad_banner_footer_mobile: settingsPayload.adBannerFooterMobile,
        show_ad_placeholders: settingsPayload.showAdPlaceholders,
      });
      if (error) {
        // Store full extended settings in JSON row so banners still persist even before ALTER TABLE is run
        const [legacyGlobalRes, extendedRes] = await Promise.all([
          supabase.from('settings').upsert({
            id: 'global',
            ad_direct_link: settingsPayload.adDirectLink,
          }),
          supabase.from('settings').upsert({
            id: 'global_extended_v1',
            ad_direct_link: JSON.stringify({ ...settingsPayload, updatedAt }),
          }),
        ]);
        if (!extendedRes.error && !legacyGlobalRes.error) {
          savedToSupabase = true;
        } else {
          lastError = extendedRes.error || legacyGlobalRes.error || error;
        }
      } else {
        await supabase.from('settings').upsert({
          id: 'global_extended_v1',
          ad_direct_link: JSON.stringify({ ...settingsPayload, updatedAt }),
        });
        savedToSupabase = true;
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (!savedToServer && !savedToSupabase) {
    throw lastError || new Error('Failed to save settings. Please ensure you are signed in as an admin.');
  }

  cachedSiteSettings = { ...(cachedSiteSettings || {}), ...settingsPayload, updatedAt };
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem(SETTINGS_SESSION_KEY);
    } catch {}
  }
  siteSettingsSubscribers.forEach((cb) => cb(cachedSiteSettings!));
  return true;
}

async function fetchMediaByIdUncached(id: string): Promise<MediaItem | null> {
  if (id.startsWith('wp_')) {
    const rawId = id.replace('wp_', '');
    const cleanUrl = WP_API_URL ? WP_API_URL.replace(/\/+$/, '') : null;
    if (cleanUrl) {
      try {
        const [mRes, tRes] = await Promise.allSettled([
          fetch(`${cleanUrl}/movie/${rawId}`).then((r) => (r.ok ? r.json() : null)),
          fetch(`${cleanUrl}/tv_show/${rawId}`).then((r) => (r.ok ? r.json() : null)),
        ]);
        const post =
          mRes.status === 'fulfilled' && mRes.value
            ? mRes.value
            : tRes.status === 'fulfilled' && tRes.value
              ? tRes.value
              : null;
        if (post) return mapWordPressMedia(post);
      } catch (err) {
        console.warn('WP getMediaById error:', err);
      }
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(`/api/media?id=${encodeURIComponent(id)}`);
      if (res.ok) {
        const json = await res.json();
        if (json?.item) return json.item;
      }
    } catch {}
  }

  if (hasReachableSupabaseConfig) {
    try {
      let res: any = await supabase
        .from('media')
        .select(DETAIL_MEDIA_COLUMNS)
        .eq('id', id)
        .maybeSingle();
      if (res.error && isMissingColumnError(res.error)) {
        res = await supabase
          .from('media')
          .select(DETAIL_MEDIA_COLUMNS_LEGACY)
          .eq('id', id)
          .maybeSingle();
      }
      if (res.data) return mapSupabaseMedia(res.data);
    } catch (err) {
      console.warn('Supabase getMediaById error:', err);
    }
  }

  return null;
}

export async function getMediaById(id: string): Promise<MediaItem | null> {
  const cacheKey = `id:${id}`;
  const cached = getCachedMediaLookup(cacheKey);
  if (cached !== undefined) return cached;

  const existing = inFlightMediaDetailLookups.get(cacheKey);
  if (existing) return existing;

  const request = fetchMediaByIdUncached(id)
    .then((result) => {
      setCachedMediaLookup(cacheKey, result);
      return result;
    })
    .finally(() => {
      inFlightMediaDetailLookups.delete(cacheKey);
    });

  inFlightMediaDetailLookups.set(cacheKey, request);
  return request;
}

export async function checkDuplicateMedia(
  type: string,
  title: string,
  year: string,
  tmdbId?: string,
  slug?: string,
  excludeId?: string
): Promise<boolean> {
  const existing = await findExistingMediaItem(type, title, year, tmdbId, slug, excludeId);
  return Boolean(existing);
}

async function fetchMediaBySlugUncached(slug: string): Promise<MediaItem | null> {
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(`/api/media?slug=${encodeURIComponent(slug)}`);
      if (res.ok) {
        const json = await res.json();
        if (json?.item) return json.item;
      }
    } catch {}
  }

  if (hasReachableSupabaseConfig) {
    try {
      let res: any = await supabase
        .from('media')
        .select(DETAIL_MEDIA_COLUMNS)
        .eq('custom_slug', slug)
        .limit(1);
      if (res.error && isMissingColumnError(res.error)) {
        res = await supabase
          .from('media')
          .select(DETAIL_MEDIA_COLUMNS_LEGACY)
          .eq('custom_slug', slug)
          .limit(1);
      }
      if (res.data && res.data[0]) return mapSupabaseMedia(res.data[0]);
    } catch (err) {
      console.warn('Supabase getMediaBySlug error:', err);
    }
  }

  if (WP_API_URL) {
    try {
      const cleanUrl = WP_API_URL.replace(/\/+$/, '');
      const [mRes, tRes] = await Promise.allSettled([
        fetch(`${cleanUrl}/movie?slug=${encodeURIComponent(slug)}`).then((r) => (r.ok ? r.json() : [])),
        fetch(`${cleanUrl}/tv_show?slug=${encodeURIComponent(slug)}`).then((r) => (r.ok ? r.json() : [])),
      ]);
      const mList = mRes.status === 'fulfilled' && Array.isArray(mRes.value) ? mRes.value : [];
      const tList = tRes.status === 'fulfilled' && Array.isArray(tRes.value) ? tRes.value : [];
      const post = mList[0] || tList[0];
      if (post) return mapWordPressMedia(post);
    } catch (err) {
      console.warn('WP getMediaBySlug error:', err);
    }
  }

  return null;
}

export async function getMediaBySlug(slug: string): Promise<MediaItem | null> {
  const cacheKey = `slug:${slug}`;
  const cached = getCachedMediaLookup(cacheKey);
  if (cached !== undefined) return cached;

  const existing = inFlightMediaDetailLookups.get(cacheKey);
  if (existing) return existing;

  const request = fetchMediaBySlugUncached(slug)
    .then((result) => {
      setCachedMediaLookup(cacheKey, result);
      return result;
    })
    .finally(() => {
      inFlightMediaDetailLookups.delete(cacheKey);
    });

  inFlightMediaDetailLookups.set(cacheKey, request);
  return request;
}

function extractNormalizedGenres(genreInput: string | string[] | undefined): Set<string> {
  const rawList = Array.isArray(genreInput) ? genreInput : [genreInput || ''];
  const out = new Set<string>();
  for (const entry of rawList) {
    if (!entry) continue;
    for (const part of String(entry).split(',')) {
      const clean = part.trim().toLowerCase();
      if (clean) out.add(clean);
    }
  }
  return out;
}

function rankRelatedCandidates(
  candidates: MediaItem[],
  type: string,
  genre: string | string[],
  excludeId: string
): MediaItem[] {
  const targetGenres = extractNormalizedGenres(genre);
  const filtered = candidates.filter((m) => m.id !== excludeId && m.status !== 'Draft');
  if (filtered.length === 0) return [];

  const scoreItem = (candidate: MediaItem): number => {
    let score = candidate.type === type ? 2 : 0;
    const candidateGenres = extractNormalizedGenres(
      candidate.genres && candidate.genres.length > 0 ? candidate.genres : candidate.genre
    );
    let shared = 0;
    targetGenres.forEach((g) => {
      if (candidateGenres.has(g)) shared += 1;
    });
    score += shared * 5;
    const ratingVal = parseFloat(String(candidate.rating || '0')) || 0;
    score += Math.min(ratingVal, 10) * 0.1;
    return score;
  };

  const ranked = [...filtered].sort((a, b) => scoreItem(b) - scoreItem(a));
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

export async function getRelatedMedia(
  type: string,
  genre: string | string[],
  excludeId: string,
  catalogHint?: MediaItem[]
): Promise<MediaItem[]> {
  if (Array.isArray(catalogHint) && catalogHint.length >= 12) {
    const instant = rankRelatedCandidates(catalogHint, type, genre, excludeId);
    if (instant.length >= 6) {
      return instant;
    }
  }

  const genreKey = Array.from(extractNormalizedGenres(genre)).sort().join(',');
  const cacheKey = `${type}:${genreKey}:${excludeId}`;
  const cached = relatedMediaCache.get(cacheKey);
  if (cached && Date.now() <= cached.expiresAt) {
    return cached.value;
  }

  const existing = inFlightRelatedLookups.get(cacheKey);
  if (existing) return existing;

  const request = (async () => {
    let pool: MediaItem[] = [];

    const clientCached = readClientCatalogCache();
    if (clientCached && clientCached.length > 0) {
      pool = clientCached;
    } else if (typeof window !== 'undefined') {
      try {
        const res = await fetch('/api/media?offset=0&limit=60');
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.items)) {
            pool = json.items;
          }
        }
      } catch {}
    }

    if (pool.length === 0 && hasReachableSupabaseConfig) {
      try {
        const { data } = await supabase
          .from('media')
          .select(LIGHTWEIGHT_MEDIA_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(60);
        pool = (data || []).map(mapSupabaseMedia);
      } catch (err) {
        console.warn('Supabase getRelatedMedia error:', err);
      }
    }

    const combinedPool = Array.isArray(catalogHint) && catalogHint.length > 0
      ? [...catalogHint, ...pool]
      : pool;
    const dedupMap = new Map<string, MediaItem>();
    for (const item of combinedPool) {
      if (item?.id && !dedupMap.has(item.id) && !isMediaRecentlyDeleted(item.id)) {
        dedupMap.set(item.id, item);
      }
    }

    const ranked = rankRelatedCandidates(Array.from(dedupMap.values()), type, genre, excludeId);
    relatedMediaCache.set(cacheKey, {
      value: ranked,
      expiresAt: Date.now() + CLIENT_MEDIA_CACHE_TTL_MS,
    });
    return ranked;
  })().finally(() => {
    inFlightRelatedLookups.delete(cacheKey);
  });

  inFlightRelatedLookups.set(cacheKey, request);
  return request;
}

export function normalizeActorName(name: string): string {
  return decodeURIComponent(name || '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findMatchingActorName(cast: string[] | undefined, queryName: string): string | null {
  if (!Array.isArray(cast) || cast.length === 0) return null;
  const target = normalizeActorName(queryName);
  if (!target) return null;
  for (const member of cast) {
    if (typeof member === 'string' && normalizeActorName(member) === target) {
      return member.trim();
    }
  }
  return null;
}

export function getCreatedTimestamp(createdAt: any): number {
  if (!createdAt) return 0;
  if (typeof createdAt.toMillis === 'function') return createdAt.toMillis();
  if (typeof createdAt.seconds === 'number') return createdAt.seconds * 1000;
  const parsed = Date.parse(String(createdAt));
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function getReleaseTimestamp(item: Pick<MediaItem, 'releaseDate' | 'year'>): number {
  const rd = String(item.releaseDate || '').trim();
  if (rd) {
    const parsed = Date.parse(rd);
    if (!Number.isNaN(parsed)) return parsed;
  }
  const yearMatch = /\b(19|20)\d{2}\b/.exec(String(item.year || ''));
  if (yearMatch) {
    const parsedYear = Date.parse(`${yearMatch[0]}-01-01`);
    if (!Number.isNaN(parsedYear)) return parsedYear;
  }
  return 0;
}

export function compareMediaByReleaseDateDesc(a: MediaItem, b: MediaItem): number {
  const diff = getReleaseTimestamp(b) - getReleaseTimestamp(a);
  if (diff !== 0) return diff;
  return getCreatedTimestamp(b.createdAt) - getCreatedTimestamp(a.createdAt);
}

export async function getMediaByActor(actorName: string): Promise<MediaItem[]> {
  const target = normalizeActorName(actorName);
  if (!target) return [];

  let sbItems: MediaItem[] = [];
  let loadedFromApi = false;

  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(`/api/media?actor=${encodeURIComponent(actorName)}`);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.items)) {
          sbItems = json.items;
          loadedFromApi = true;
        }
      }
    } catch {}
  }

  if (!loadedFromApi && hasReachableSupabaseConfig) {
    try {
      const BATCH_SIZE = 500;
      for (let page = 0; page < 20; page++) {
        const from = page * BATCH_SIZE;
        const to = from + BATCH_SIZE - 1;
        const sbResult = await supabase
          .from('media')
          .select(ACTOR_MEDIA_COLUMNS)
          .order('created_at', { ascending: false })
          .range(from, to);
        if (sbResult.error || !Array.isArray(sbResult.data)) break;
        sbItems.push(...sbResult.data.map(mapSupabaseMedia));
        if (sbResult.data.length < BATCH_SIZE) break;
      }
    } catch {}
  }

  const wpItems = WP_API_URL ? await fetchFromWordPress() : [];
  const allItems = [...sbItems, ...wpItems];

  const seen = new Set<string>();
  const matched: MediaItem[] = [];
  for (const item of allItems) {
    if (seen.has(item.id)) continue;
    if (item.status === 'Draft') continue;
    if (loadedFromApi || findMatchingActorName(item.cast, target)) {
      seen.add(item.id);
      matched.push(item);
    }
  }

  return matched.sort(compareMediaByReleaseDateDesc);
}

function parseBooleanFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === '1';
  }
  return value === 1;
}

export const mapSupabaseMedia = (d: any): MediaItem => {
  const extra = d.subtitles && typeof d.subtitles === 'object' ? d.subtitles : {};
  const normalizedType: 'MOVIE' | 'TV' =
    d.type === 'TV' || d.type === 'TV_SHOW' ? 'TV' : 'MOVIE';
  const rawGenres = d.genres ?? d.itemGenres ?? extra.genres;
  const genres =
    Array.isArray(rawGenres) && rawGenres.length > 0
      ? rawGenres
      : d.genre
        ? String(d.genre)
            .split(',')
            .map((g) => g.trim())
            .filter(Boolean)
        : [];
  const releaseDate = d.release_date || d.releaseDate || extra.releaseDate || '';
  const isSummary = d.seasons === undefined && d.players === undefined && d.downloads === undefined;

  return {
    id: d.id,
    title: d.title || 'Untitled',
    type: normalizedType,
    imageUrl: d.image_url || '',
    rating: d.rating || '',
    year: d.year || (releaseDate ? String(releaseDate).slice(0, 4) : ''),
    releaseDate,
    quality: d.quality || 'HD',
    genre: d.genre || genres[0] || '',
    genres,
    country: d.country || '',
    network: d.network || '',
    description: d.description || '',
    duration: d.duration || extra.duration || '',
    cast: d.cast_list || [],
    seasons: d.seasons || [],
    featured: parseBooleanFlag(d.featured),
    trending: parseBooleanFlag(d.trending),
    isUpcoming: parseBooleanFlag(d.is_upcoming ?? d.isUpcoming ?? extra.isUpcoming),
    status: (d.status || d.itemStatus || extra.status || 'Published') as 'Published' | 'Draft',
    slug: d.custom_slug || '',
    tmdbId: d.tmdbId || d.tmdb_id || extra.tmdbId || '',
    videoUrl: d.stream_url || '',
    bannerUrl: d.banner_url || extra.bannerUrl || '',
    downloads: d.downloads || extra.downloads || undefined,
    players: d.players || extra.players || undefined,
    subtitleUrl: extra.subtitleUrl || '',
    subtitle_vtt: extra.subtitle_vtt || '',
    trailerUrl: d.trailerUrl || d.trailer_url || extra.trailerUrl || '',
    language: d.language || extra.language || '',
    seoTitle: d.seo_title || extra.seoTitle || '',
    metaDescription: d.meta_description || extra.metaDescription || '',
    keywords: Array.isArray(d.keywords)
      ? d.keywords
      : Array.isArray(extra.keywords)
        ? extra.keywords
        : undefined,
    articleBody: d.article_body || extra.articleBody || '',
    schemaMarkup: d.schema_markup || extra.schemaMarkup || '',
    createdAt: d.created_at || undefined,
    _isSummary: isSummary,
  };
};

export const mapWordPressMedia = (post: any): MediaItem => {
  const meta = post.cinemax_data || {};
  const seo = meta.seo || {};
  const isMovie = post.type === 'movie' || !post.type || post.type === 'post';
  const rawDesc = post.content?.rendered || post.excerpt?.rendered || '';
  const cleanDesc = rawDesc.replace(/<[^>]+>/g, '').trim();

  let keywords: string[] | undefined = undefined;
  if (seo.focus_keyword) {
    if (typeof seo.focus_keyword === 'string') {
      keywords = seo.focus_keyword
        .split(',')
        .map((k: string) => k.trim())
        .filter(Boolean);
    } else if (Array.isArray(seo.focus_keyword)) {
      keywords = seo.focus_keyword;
    }
  }

  return {
    id: `wp_${post.id}`,
    title: post.title?.rendered
      ? post.title.rendered
          .replace(/<[^>]+>/g, '')
          .replace(/&#(\d+);/g, (_: any, n: string) => String.fromCharCode(Number(n)))
      : post.title || 'Untitled',
    type: isMovie ? 'MOVIE' : 'TV',
    imageUrl: meta.poster_url || meta.banner_url || '',
    rating: meta.rating || '7.8',
    year: String(meta.year || (meta.release_date ? String(meta.release_date).slice(0, 4) : '')),
    releaseDate: meta.release_date || '',
    quality: meta.quality || 'HD',
    genre: Array.isArray(meta.genres) ? meta.genres.join(', ') : meta.genres || '',
    country: meta.country || '',
    network: meta.network || '',
    description: cleanDesc,
    cast:
      typeof meta.cast === 'string'
        ? meta.cast.split(',').map((s: string) => s.trim())
        : meta.cast || [],
    seasons: meta.seasons || [],
    featured: !!meta.featured,
    trending: !!meta.trending,
    slug: post.slug || `wp-${post.id}`,
    videoUrl: meta.servers?.player1 || '',
    bannerUrl: meta.banner_url || meta.poster_url || '',
    downloads: meta.downloads || undefined,
    players: meta.servers
      ? {
          player1: meta.servers.player1,
          player2: meta.servers.player2,
          player3: meta.servers.player3,
          player4: meta.servers.player4,
        }
      : undefined,
    trailerUrl: meta.trailer_url || '',
    language: meta.language || '',
    seoTitle: seo.title || undefined,
    metaDescription: seo.description || undefined,
    keywords: keywords && keywords.length > 0 ? keywords : undefined,
    canonicalUrl: seo.canonical_url || undefined,
    robots: seo.robots || undefined,
    schemaMarkup: seo.schema || undefined,
  };
};

const WP_API_URL = process.env.NEXT_PUBLIC_WP_API_URL;

async function fetchFromWordPress(): Promise<MediaItem[]> {
  if (!WP_API_URL) return [];
  try {
    const cleanUrl = WP_API_URL.replace(/\/+$/, '');
    const [moviesRes, tvRes] = await Promise.allSettled([
      fetch(`${cleanUrl}/movie?per_page=100&_embed`).then((r) => (r.ok ? r.json() : [])),
      fetch(`${cleanUrl}/tv_show?per_page=100&_embed`).then((r) => (r.ok ? r.json() : [])),
    ]);

    const items: MediaItem[] = [];
    if (moviesRes.status === 'fulfilled' && Array.isArray(moviesRes.value)) {
      items.push(...moviesRes.value.map(mapWordPressMedia));
    }
    if (tvRes.status === 'fulfilled' && Array.isArray(tvRes.value)) {
      items.push(...tvRes.value.map(mapWordPressMedia));
    }
    return items;
  } catch (err) {
    console.warn('WordPress REST API fetch failed:', err);
    return [];
  }
}

export const LIGHTWEIGHT_MEDIA_COLUMNS =
  'id, title, type, image_url, rating, year, quality, genre, country, network, featured, trending, custom_slug, banner_url, created_at, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId';

const LIGHTWEIGHT_MEDIA_COLUMNS_LEGACY =
  'id, title, type, image_url, rating, year, quality, genre, country, network, featured, trending, custom_slug, created_at, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId';

const ACTOR_MEDIA_COLUMNS =
  'id, title, type, image_url, rating, year, quality, genre, country, network, cast_list, featured, trending, custom_slug, banner_url, created_at, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId';

const DETAIL_MEDIA_COLUMNS =
  'id, title, type, image_url, banner_url, rating, year, quality, genre, country, network, description, cast_list, seasons, featured, trending, custom_slug, stream_url, downloads, players, subtitles, created_at';

const DETAIL_MEDIA_COLUMNS_LEGACY =
  'id, title, type, image_url, rating, year, quality, genre, country, network, description, cast_list, seasons, featured, trending, custom_slug, stream_url, subtitles, created_at';

const ADMIN_MEDIA_COLUMNS =
  'id, title, type, image_url, rating, year, quality, genre, country, network, description, cast_list, featured, trending, custom_slug, banner_url, created_at, releaseDate:subtitles->>releaseDate, duration:subtitles->>duration, isUpcoming:subtitles->isUpcoming, itemStatus:subtitles->>status, language:subtitles->>language, itemGenres:subtitles->genres, tmdbId:subtitles->>tmdbId, trailerUrl:subtitles->>trailerUrl';

async function fetchSupabaseMediaBatch(
  from: number,
  to: number,
  useLegacy: boolean,
  includeDrafts = false
): Promise<{ rows: any[]; error: any; usedLegacy: boolean }> {
  const columns: string = useLegacy
    ? LIGHTWEIGHT_MEDIA_COLUMNS_LEGACY
    : includeDrafts
      ? ADMIN_MEDIA_COLUMNS
      : LIGHTWEIGHT_MEDIA_COLUMNS;
  const res: any = await supabase
    .from('media')
    .select(columns)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (res.error && !useLegacy && isMissingColumnError(res.error)) {
    const retry = await supabase
      .from('media')
      .select(LIGHTWEIGHT_MEDIA_COLUMNS_LEGACY)
      .order('created_at', { ascending: false })
      .range(from, to);
    return {
      rows: Array.isArray(retry.data) ? retry.data : [],
      error: retry.error,
      usedLegacy: true,
    };
  }

  return {
    rows: Array.isArray(res.data) ? res.data : [],
    error: res.error,
    usedLegacy: useLegacy,
  };
}

async function fetchPublicCatalogViaApi(): Promise<MediaItem[] | null> {
  if (typeof window === 'undefined') return null;
  const cached = readClientCatalogCache();
  if (cached) return cached;

  if (inFlightPublicCatalogFetch) return inFlightPublicCatalogFetch;

  inFlightPublicCatalogFetch = (async () => {
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
      const res = await fetch(`${apiBase}/api/media`);
      if (!res.ok) return null;
      const json = await res.json();
      if (!Array.isArray(json?.items)) return null;
      writeClientCatalogCache(json.items, false);
      return json.items as MediaItem[];
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightPublicCatalogFetch = null;
  });

  return inFlightPublicCatalogFetch;
}

async function fetchPublicCatalogPageViaApi(
  offset: number,
  limit: number
): Promise<{ items: MediaItem[]; hasMore: boolean } | null> {
  if (typeof window === 'undefined') return null;
  const cached = readClientCatalogPageCache(offset, limit);
  if (cached) return cached;

  const key = `${offset}:${limit}`;
  const inFlight = inFlightPublicCatalogPageFetches.get(key);
  if (inFlight) return inFlight;

  const request = (async () => {
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
      const res = await fetch(`${apiBase}/api/media?offset=${offset}&limit=${limit}`);
      if (!res.ok) return null;
      const json = await res.json();
      if (!Array.isArray(json?.items)) return null;
      const pageResult = {
        items: json.items as MediaItem[],
        hasMore: Boolean(json?.hasMore),
      };
      writeClientCatalogPageCache(offset, limit, pageResult.items, pageResult.hasMore);
      return pageResult;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightPublicCatalogPageFetches.delete(key);
  });

  inFlightPublicCatalogPageFetches.set(key, request);
  return request;
}

export function useMediaData(
  pageSize = 48,
  options?: {
    defer?: boolean;
    onDemand?: boolean;
    autoLoadAll?: boolean;
    includeDrafts?: boolean;
  }
) {
  const defer = Boolean(options?.defer);
  const onDemand = Boolean(options?.onDemand);
  const autoLoadAll = options?.autoLoadAll !== false;
  const includeDrafts = Boolean(options?.includeDrafts);

  const [data, setData] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(!defer && !onDemand);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [isAuthoritative, setIsAuthoritative] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const pageRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const inFlightRef = useRef(false);
  const useWildcardRef = useRef(false);
  const fetchGenerationRef = useRef(0);

  const fetchMedia = useCallback(
    async (isLoadMore = false, forceBypassCache = false) => {
      if (inFlightRef.current && isLoadMore) return;
      inFlightRef.current = true;
      const myGeneration = isLoadMore ? fetchGenerationRef.current : ++fetchGenerationRef.current;

      try {
        if (isLoadMore) setLoadingMore(true);
        else setLoading(true);
        setError(null);

        // Public catalog reads go through cached /api/media (server + CDN + sessionStorage cache)
        // with pagination (?offset=...&limit=...) so we never fetch the entire catalog unless autoLoadAll is requested.
        if (!includeDrafts && typeof window !== 'undefined') {
          if (forceBypassCache) {
            clearClientCatalogCache();
          }

          if (autoLoadAll && !isLoadMore) {
            const [apiItems, wpItems] = await Promise.all([
              fetchPublicCatalogViaApi(),
              WP_API_URL ? fetchFromWordPress() : Promise.resolve([]),
            ]);

            if (myGeneration !== fetchGenerationRef.current) return;

            if (apiItems !== null) {
              const combinedRaw = [...apiItems, ...wpItems]
                .filter((item) => !isMediaRecentlyDeleted(item.id))
                .sort(compareMediaByReleaseDateDesc);
              const combined = deduplicateMediaList(combinedRaw);

              recordSessionMediaItems(combined);
              setData(combined);
              setHasMore(false);
              setIsAuthoritative(true);
              hasLoadedOnceRef.current = true;
              pageRef.current = 0;
              setPage(0);
              return;
            }
          } else if (!autoLoadAll) {
            const targetPage = isLoadMore ? pageRef.current + 1 : 0;
            const offset = targetPage * pageSize;
            const [apiPage, wpItems] = await Promise.all([
              fetchPublicCatalogPageViaApi(offset, pageSize),
              !isLoadMore && WP_API_URL ? fetchFromWordPress() : Promise.resolve([]),
            ]);

            if (myGeneration !== fetchGenerationRef.current) return;

            if (apiPage !== null) {
              const pageItems = [...apiPage.items, ...wpItems]
                .filter((item) => !isMediaRecentlyDeleted(item.id))
                .sort(compareMediaByReleaseDateDesc);
              recordSessionMediaItems(pageItems);

              if (isLoadMore) {
                setData((prev) => {
                  const existingIds = new Set(prev.map((p) => p.id));
                  const next = pageItems.filter((item) => !existingIds.has(item.id));
                  return deduplicateMediaList([...prev, ...next]).sort(compareMediaByReleaseDateDesc);
                });
                pageRef.current = targetPage;
                setPage(targetPage);
              } else {
                const combined = deduplicateMediaList(pageItems);
                setData(combined);
                pageRef.current = 0;
                setPage(0);
                hasLoadedOnceRef.current = true;
              }

              setHasMore(apiPage.hasMore);
              setIsAuthoritative(!apiPage.hasMore);
              return;
            }
          }
        }

        if (!hasReachableSupabaseConfig) {
          const [apiRes, wpItems] = await Promise.all([
            typeof window !== 'undefined'
              ? fetch(`/api/media${includeDrafts ? '?includeDrafts=1' : ''}`, {
                  cache: 'no-store',
                }).then(async (r) => {
                  if (!r.ok) throw new Error(`Failed to fetch catalog (HTTP ${r.status})`);
                  return r.json();
                })
              : Promise.resolve({ items: [] }),
            WP_API_URL ? fetchFromWordPress() : Promise.resolve([]),
          ]);

          if (myGeneration !== fetchGenerationRef.current) return;

          const localItems: MediaItem[] = Array.isArray(apiRes?.items) ? apiRes.items : [];
          const combinedRaw = [...localItems, ...wpItems]
            .filter((item) => !isMediaRecentlyDeleted(item.id))
            .sort(compareMediaByReleaseDateDesc);
          const combined = includeDrafts ? combinedRaw : deduplicateMediaList(combinedRaw);

          recordSessionMediaItems(combined);
          setData(combined);
          setHasMore(false);
          setIsAuthoritative(true);
          hasLoadedOnceRef.current = true;
          pageRef.current = 0;
          setPage(0);
          return;
        }

        const currentPage = isLoadMore ? pageRef.current + 1 : 0;
        const from = currentPage * pageSize;
        const to = from + pageSize - 1;

        const [sbBatch, wpItems] = await Promise.all([
          fetchSupabaseMediaBatch(from, to, useWildcardRef.current, includeDrafts),
          !isLoadMore && WP_API_URL ? fetchFromWordPress() : Promise.resolve([]),
        ]);

        if (myGeneration !== fetchGenerationRef.current) return;
        useWildcardRef.current = sbBatch.usedLegacy;

        if (sbBatch.error) {
          setError(sbBatch.error.message || 'Failed to load media from Supabase');
          // Do NOT wipe existing items on transient error
          return;
        }

        const sbItems = sbBatch.rows.map(mapSupabaseMedia);
        const batchRaw = [...wpItems, ...sbItems]
          .filter((item) => !isMediaRecentlyDeleted(item.id))
          .sort(compareMediaByReleaseDateDesc);
        const batchCombined = includeDrafts ? batchRaw : deduplicateMediaList(batchRaw);

        recordSessionMediaItems(batchCombined);

        let moreRemaining = sbItems.length >= pageSize;

        if (isLoadMore) {
          setData((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const newItems = batchCombined.filter((item) => !existingIds.has(item.id));
            const merged = [...prev, ...newItems].sort(compareMediaByReleaseDateDesc);
            return includeDrafts ? merged : deduplicateMediaList(merged);
          });
          pageRef.current = currentPage;
          setPage(currentPage);
        } else {
          setData(batchCombined);
          pageRef.current = 0;
          setPage(0);
          hasLoadedOnceRef.current = true;
        }

        setHasMore(moreRemaining);
        setLoading(false);

        // Automatically fetch any remaining batches so every single Movie & TV show is visible
        if (!isLoadMore && autoLoadAll && moreRemaining) {
          let nextPage = 1;
          const MAX_AUTO_PAGES = 20;
          while (moreRemaining && nextPage < MAX_AUTO_PAGES) {
            if (myGeneration !== fetchGenerationRef.current) break;
            const nextFrom = nextPage * pageSize;
            const nextTo = nextFrom + pageSize - 1;
            const nextBatch = await fetchSupabaseMediaBatch(
              nextFrom,
              nextTo,
              useWildcardRef.current,
              includeDrafts
            );
            if (myGeneration !== fetchGenerationRef.current) break;
            useWildcardRef.current = nextBatch.usedLegacy;

            if (nextBatch.error) {
              setError(nextBatch.error.message || 'Failed to load additional media');
              break;
            }

            const nextItems = nextBatch.rows
              .map(mapSupabaseMedia)
              .filter((item) => !isMediaRecentlyDeleted(item.id));

            if (nextItems.length > 0) {
              recordSessionMediaItems(nextItems);
              setData((prev) => {
                const existingIds = new Set(prev.map((p) => p.id));
                const deduped = nextItems.filter((item) => !existingIds.has(item.id));
                if (deduped.length === 0) return prev;
                const merged = [...prev, ...deduped].sort(compareMediaByReleaseDateDesc);
                return includeDrafts ? merged : deduplicateMediaList(merged);
              });
            }

            pageRef.current = nextPage;
            setPage(nextPage);
            moreRemaining = nextBatch.rows.length >= pageSize;
            setHasMore(moreRemaining);
            nextPage += 1;
          }
        }

        if (!moreRemaining) {
          setIsAuthoritative(true);
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to fetch media catalog');
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [pageSize, autoLoadAll, includeDrafts]
  );

  useEffect(() => {
    const onMutation = (event: MediaMutationEvent) => {
      setData((prev) => {
        if (event.type === 'delete') {
          return prev.filter((item) => item.id !== event.id);
        }
        const incoming = event.item;
        const idx = prev.findIndex((item) => item.id === incoming.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            ...incoming,
            createdAt: incoming.createdAt || next[idx].createdAt,
          };
          return next.sort(compareMediaByReleaseDateDesc);
        }
        const next = [incoming, ...prev].sort(compareMediaByReleaseDateDesc);
        return includeDrafts ? next : deduplicateMediaList(next);
      });
    };
    mediaMutationSubscribers.add(onMutation);
    return () => {
      mediaMutationSubscribers.delete(onMutation);
    };
  }, [includeDrafts]);

  useEffect(() => {
    if (onDemand) return;
    if (hasLoadedOnceRef.current) {
      if (autoLoadAll && hasMore && !isAuthoritative && !inFlightRef.current) {
        fetchMedia(false);
      }
      return;
    }
    if (!defer) {
      fetchMedia(false);
      return;
    }

    let cancelled = false;
    const runDeferred = () => {
      if (!cancelled && !hasLoadedOnceRef.current) {
        fetchMedia(false);
      }
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(runDeferred, { timeout: 1500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
      };
    }

    const timer = setTimeout(runDeferred, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pageSize, defer, onDemand, autoLoadAll, hasMore, isAuthoritative, fetchMedia]);

  const loadMore = useCallback(() => {
    if (!loadingMore && hasMore) {
      fetchMedia(true);
    }
  }, [loadingMore, hasMore, fetchMedia]);

  const ensureLoaded = useCallback(() => {
    if (inFlightRef.current) return;
    if (!hasLoadedOnceRef.current || (autoLoadAll && hasMore && !isAuthoritative)) {
      fetchMedia(false);
    }
  }, [autoLoadAll, hasMore, isAuthoritative, fetchMedia]);

  const refresh = useCallback(() => fetchMedia(false, true), [fetchMedia]);

  return {
    data,
    loading,
    loadingMore,
    hasMore,
    isAuthoritative,
    error,
    loadMore,
    refresh,
    ensureLoaded,
  };
}

export function useCollectionsData() {
  const [data, setData] = useState<MovieCollection[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchCollections = useCallback(async (force = false) => {
    setLoading(true);
    if (!force && typeof window !== 'undefined') {
      try {
        const storedTs = Number(localStorage.getItem('moviezen_collections_ts') || 0);
        const stored = localStorage.getItem('moviezen_collections');
        if (stored && storedTs && Date.now() - storedTs < 5 * 60 * 1000) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setData(parsed);
            setLoading(false);
            return;
          }
        }
      } catch {}
    }

    if (typeof window !== 'undefined') {
      try {
        const res = await fetch('/api/collections');
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.collections) && json.collections.length > 0) {
            setData(json.collections);
            try {
              localStorage.setItem('moviezen_collections', JSON.stringify(json.collections));
              localStorage.setItem('moviezen_collections_ts', String(Date.now()));
            } catch {}
            setLoading(false);
            return;
          }
        }
      } catch {}
    }

    if (hasReachableSupabaseConfig) {
      try {
        const { data: rows, error } = await supabase
          .from('collections')
          .select('id, title, slug, description, backdrop_url, poster_url, category, featured, item_ids, created_at, updated_at')
          .order('created_at', { ascending: false })
          .limit(200);

        if (!error && rows && rows.length > 0) {
          const mapped: MovieCollection[] = rows.map((d: any) => ({
            id: d.id,
            title: d.title,
            slug: d.slug,
            description: d.description || '',
            backdropUrl: d.backdrop_url || '',
            posterUrl: d.poster_url || '',
            category: d.category || 'Curated',
            featured: Boolean(d.featured),
            itemIds: Array.isArray(d.item_ids) ? d.item_ids : [],
            createdAt: d.created_at,
            updatedAt: d.updated_at,
          }));
          setData(mapped);
          if (typeof window !== 'undefined') {
            localStorage.setItem('moviezen_collections', JSON.stringify(mapped));
            localStorage.setItem('moviezen_collections_ts', String(Date.now()));
          }
          setLoading(false);
          return;
        }
      } catch (err) {
        console.warn('Supabase fetchCollections notice:', err);
      }
    }

    const { defaultCollections } = await import('./data/defaultCollections');
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('moviezen_collections');
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setData(parsed);
            setLoading(false);
            return;
          }
        } catch (_) {}
      }
      localStorage.setItem('moviezen_collections', JSON.stringify(defaultCollections));
    }

    setData(defaultCollections);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchCollections();
  }, [fetchCollections]);

  const saveCollection = async (item: MovieCollection) => {
    if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);
    const { error } = await supabase.from('collections').upsert({
      id: item.id,
      title: item.title,
      slug: item.slug,
      description: item.description || '',
      backdrop_url: item.backdropUrl || '',
      poster_url: item.posterUrl || '',
      category: item.category || 'Curated',
      featured: Boolean(item.featured),
      item_ids: Array.isArray(item.itemIds) ? item.itemIds : [],
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;

    setData((prev) => {
      const exists = prev.some((c) => c.id === item.id);
      const next = exists ? prev.map((c) => (c.id === item.id ? item : c)) : [item, ...prev];
      if (typeof window !== 'undefined') {
        localStorage.setItem('moviezen_collections', JSON.stringify(next));
        localStorage.setItem('moviezen_collections_ts', String(Date.now()));
      }
      return next;
    });
    getActiveAuthBearerToken().then((token) => {
      if (token) {
        fetch('/api/collections', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
      }
    }).catch(() => {});
  };

  const deleteCollection = async (id: string) => {
    if (!hasReachableSupabaseConfig) throw new Error(SUPABASE_CONFIG_ERROR);
    const { error } = await supabase.from('collections').delete().eq('id', id);
    if (error) throw error;

    setData((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (typeof window !== 'undefined') {
        localStorage.setItem('moviezen_collections', JSON.stringify(next));
        localStorage.setItem('moviezen_collections_ts', String(Date.now()));
      }
      return next;
    });
    getActiveAuthBearerToken().then((token) => {
      if (token) {
        fetch('/api/collections', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
      }
    }).catch(() => {});
  };

  const refreshCollections = useCallback(() => fetchCollections(true), [fetchCollections]);

  return { data, loading, refresh: refreshCollections, saveCollection, deleteCollection };
}

export function useBlogData() {
  const [data, setData] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    if (hasReachableSupabaseConfig) {
      try {
        const { data: rows } = await supabase
          .from('blog_posts')
          .select('id, title, slug, content, excerpt, image_url, created_at')
          .order('created_at', { ascending: false })
          .limit(100);
        if (rows) {
          setData(
            rows.map((d: any) => ({
              id: d.id,
              title: d.title || '',
              slug: d.slug || d.id,
              content: d.content || '',
              excerpt: d.excerpt || '',
              coverImage: d.image_url || '',
              createdAt: d.created_at,
            }))
          );
        }
      } catch (_) {}
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  return { data, loading, refresh: fetchPosts };
}

interface AuthSnapshot {
  user: any | null;
  isAdmin: boolean;
  loading: boolean;
}

function computeIsAdmin(email: string | null | undefined, userObj?: any): boolean {
  if (
    userObj?.app_metadata?.role === 'admin' ||
    userObj?.app_metadata?.is_admin === true ||
    userObj?.user_metadata?.role === 'admin'
  ) {
    return true;
  }

  const adminEmails = [
    'moviesclip808@gmail.com',
    'admin@admin.com',
    'sampat0529@gmail.com',
    'sampathwork888@gmail.com',
  ];
  const adminEmailsConfig = process.env.NEXT_PUBLIC_ADMIN_EMAILS;
  if (adminEmailsConfig) {
    adminEmails.push(...adminEmailsConfig.split(',').map((e: string) => e.trim()));
  }
  const normalizedEmail = email?.trim().toLowerCase();
  return Boolean(
    normalizedEmail && adminEmails.some((allowed) => allowed.toLowerCase() === normalizedEmail)
  );
}

let sharedAuthSnapshot: AuthSnapshot = { user: null, isAdmin: false, loading: false };
let authInitStarted = false;
let authIdleScheduled = false;
const authSubscribers = new Set<(snap: AuthSnapshot) => void>();

function publishAuthSnapshot(next: AuthSnapshot) {
  sharedAuthSnapshot = next;
  authSubscribers.forEach((cb) => cb(next));
}

let authSubscription: { unsubscribe: () => void } | null = null;

function applySupabaseSession(
  session: { user?: SupabaseUser | null; access_token?: string | null } | null
) {
  const sbUser = session?.user || null;
  cachedAccessToken = session?.access_token || null;
  if (sbUser) {
    markAuthSessionHint(true);
    const unifiedUser = toUnifiedAuthUser(sbUser);
    cachedAuthUser = unifiedUser;
    publishAuthSnapshot({
      user: unifiedUser,
      isAdmin: computeIsAdmin(sbUser.email, unifiedUser),
      loading: false,
    });
  } else {
    cachedAuthUser = null;
    markAuthSessionHint(false);
    publishAuthSnapshot({ user: null, isAdmin: false, loading: false });
  }
}

export async function ensureAuthInitialized() {
  if (authInitStarted || typeof window === 'undefined') return;
  authInitStarted = true;

  if (!sharedAuthSnapshot.user) {
    publishAuthSnapshot({ ...sharedAuthSnapshot, loading: true });
  }

  if (!hasReachableSupabaseConfig) {
    publishAuthSnapshot({ user: null, isAdmin: false, loading: false });
    return;
  }

  try {
    const { data: listenerData } = supabase.auth.onAuthStateChange((_event, session) => {
      applySupabaseSession(session);
    });
    authSubscription = listenerData?.subscription || null;

    const { data, error } = await supabase.auth.getSession();
    if (error) {
      applySupabaseSession(null);
      return;
    }
    applySupabaseSession(data?.session || null);
  } catch {
    applySupabaseSession(null);
  }
}

function scheduleAuthListeners(eager = false) {
  if (authInitStarted || typeof window === 'undefined') return;
  if (eager || hasLikelyAuthSession()) {
    ensureAuthInitialized();
    return;
  }
  if (authIdleScheduled) return;
  authIdleScheduled = true;

  const trigger = () => {
    ensureAuthInitialized();
  };

  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(trigger, { timeout: 4500 });
  } else {
    setTimeout(trigger, 3000);
  }
}

export function useAuth(options?: { eager?: boolean }) {
  const eager = Boolean(options?.eager);
  const [authState, setAuthState] = useState<AuthSnapshot>(() =>
    eager && !authInitStarted ? { user: null, isAdmin: false, loading: true } : sharedAuthSnapshot
  );

  useEffect(() => {
    scheduleAuthListeners(eager);
    setAuthState(sharedAuthSnapshot);
    const listener = (snap: AuthSnapshot) => setAuthState(snap);
    authSubscribers.add(listener);
    return () => {
      authSubscribers.delete(listener);
    };
  }, [eager]);

  return authState;
}

export async function signOutUser() {
  markAuthSessionHint(false);
  cachedAuthUser = null;
  cachedAccessToken = null;
  try {
    if (hasReachableSupabaseConfig) {
      await supabase.auth.signOut();
    }
  } catch (_) {}
  publishAuthSnapshot({ user: null, isAdmin: false, loading: false });
}

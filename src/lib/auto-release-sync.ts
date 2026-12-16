'use client';

import { MediaItem } from '../types';
import {
  saveMediaItem,
  checkDuplicateMedia,
  getCurrentAuthUser,
  getActiveAuthBearerToken,
  supabase,
  isUsingCustomSupabaseEnv,
  mapSupabaseMedia,
} from '../supabase';
import { buildVidyMovieUrl, normalizeVidyEmbedInput } from './vidy';
import { buildVidFastMovieUrl, normalizeVidFastEmbedInput } from './vidfast';
import { buildEmbedMasterMovieUrl, normalizeEmbedMasterInput } from './embedmaster';
import { buildVidSrcMovieUrl, normalizeVidSrcInput } from './vidsrc';
import { buildVidaeasyMovieUrl, normalizeVidaeasyInput } from './vidaeasy';
import { buildVidNestMovieUrl, normalizeVidNestInput } from './vidnest';
import { broadcastMovieAlert } from './social-alerts';
import { normalizeCanonicalTitle } from './media-dedupe';
import { resolveTmdbLanguageName } from './tmdb-languages';

export type AutoEmbedKey = 'vidy' | 'vidfast' | 'embedmaster' | 'vidsrc' | 'vidaeasy' | 'vidnest';

export interface AutoReleaseConfig {
  enabled: boolean;
  intervalMinutes: number;
  lookbackDays: number;
  includeNowPlaying: boolean;
  minVotes: number;
  minRating: number;
  maxPerSync: number;
  quality: 'HD' | 'CAM';
  status: 'Published' | 'Draft';
  autoSocialAlert: boolean;
  vidSrcUseImdb: boolean;
  enabledProviders: Record<AutoEmbedKey, boolean>;
}

export interface AutoReleaseHistoryItem {
  id: string;
  tmdbId: string;
  imdbId?: string;
  title: string;
  year: string;
  releaseDate: string;
  rating: string;
  imageUrl: string;
  slug: string;
  addedAt: number;
  source: 'auto' | 'manual';
  embedCount: number;
}

export interface AutoReleaseState {
  lastRunAt: number;
  lastSuccessAt: number;
  lastAddedCount: number;
  lastError: string;
  history: AutoReleaseHistoryItem[];
}

export interface DiscoveredReleaseCandidate {
  tmdbId: string;
  imdbId: string;
  title: string;
  year: string;
  releaseDate: string;
  rating: string;
  voteCount: number;
  popularity: number;
  genres: string[];
  country: string;
  language: string;
  duration: string;
  description: string;
  imageUrl: string;
  bannerUrl: string;
  trailerUrl: string;
  cast: string[];
  players: Record<AutoEmbedKey, string>;
  alreadyAdded: boolean;
}

export const DEFAULT_AUTO_RELEASE_CONFIG: AutoReleaseConfig = {
  enabled: true,
  intervalMinutes: 360, // Every 6 hours
  lookbackDays: 14,
  includeNowPlaying: true,
  minVotes: 15,
  minRating: 0,
  maxPerSync: 10,
  quality: 'HD',
  status: 'Published',
  autoSocialAlert: false,
  vidSrcUseImdb: false,
  enabledProviders: {
    vidy: true,
    vidfast: true,
    embedmaster: true,
    vidsrc: true,
    vidaeasy: true,
    vidnest: true,
  },
};

export const DEFAULT_AUTO_RELEASE_STATE: AutoReleaseState = {
  lastRunAt: 0,
  lastSuccessAt: 0,
  lastAddedCount: 0,
  lastError: '',
  history: [],
};

const CONFIG_STORAGE_KEY = 'moviezen_autorelease_config_v1';
const STATE_STORAGE_KEY = 'moviezen_autorelease_state_v1';
const LOCK_STORAGE_KEY = 'moviezen_autorelease_lock_until';

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

export function subscribeAutoReleaseUpdates(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getAutoReleaseConfig(): AutoReleaseConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_AUTO_RELEASE_CONFIG };
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUTO_RELEASE_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_AUTO_RELEASE_CONFIG,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      enabledProviders: {
        ...DEFAULT_AUTO_RELEASE_CONFIG.enabledProviders,
        ...(parsed?.enabledProviders && typeof parsed.enabledProviders === 'object'
          ? parsed.enabledProviders
          : {}),
      },
    };
  } catch {
    return { ...DEFAULT_AUTO_RELEASE_CONFIG };
  }
}

export function saveAutoReleaseConfig(next: AutoReleaseConfig): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next));
  notifyListeners();
}

export function getAutoReleaseState(): AutoReleaseState {
  if (typeof window === 'undefined') return { ...DEFAULT_AUTO_RELEASE_STATE };
  try {
    const raw = localStorage.getItem(STATE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUTO_RELEASE_STATE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_AUTO_RELEASE_STATE,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      history: Array.isArray(parsed?.history) ? parsed.history : [],
    };
  } catch {
    return { ...DEFAULT_AUTO_RELEASE_STATE };
  }
}

function saveAutoReleaseState(next: AutoReleaseState): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(next));
  notifyListeners();
}

export function clearAutoReleaseHistory(): void {
  const cur = getAutoReleaseState();
  saveAutoReleaseState({ ...cur, history: [], lastError: '' });
}

const TMDB_GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

const COUNTRY_MAP: Record<string, string> = {
  US: 'USA',
  GB: 'UK',
  CA: 'Canada',
  AU: 'Australia',
  JP: 'Japan',
  KR: 'South Korea',
  IN: 'India',
  FR: 'France',
  DE: 'Germany',
  ES: 'Spain',
  IT: 'Italy',
  CN: 'China',
  HK: 'China',
  TW: 'China',
  BR: 'Brazil',
  MX: 'Mexico',
};

function formatDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildTmdbAuth(rawKey: string) {
  const trimmed = rawKey.trim();
  const isBearer = trimmed.startsWith('eyJ');
  const headers: HeadersInit | undefined = isBearer
    ? { Authorization: `Bearer ${trimmed}` }
    : undefined;
  const keyParam = isBearer ? '' : `&api_key=${encodeURIComponent(trimmed)}`;
  return { headers, keyParam };
}

function buildEmbedUrls(
  tmdbId: string,
  imdbId: string,
  config: AutoReleaseConfig
): Record<AutoEmbedKey, string> {
  const vidsrcId =
    config.vidSrcUseImdb && imdbId && /^tt\d+$/i.test(imdbId) ? imdbId : tmdbId;
  return {
    vidy: config.enabledProviders.vidy ? normalizeVidyEmbedInput(buildVidyMovieUrl(tmdbId)) : '',
    vidfast: config.enabledProviders.vidfast
      ? normalizeVidFastEmbedInput(buildVidFastMovieUrl(tmdbId))
      : '',
    embedmaster: config.enabledProviders.embedmaster
      ? normalizeEmbedMasterInput(buildEmbedMasterMovieUrl(tmdbId))
      : '',
    vidsrc: config.enabledProviders.vidsrc ? normalizeVidSrcInput(buildVidSrcMovieUrl(vidsrcId)) : '',
    vidaeasy: config.enabledProviders.vidaeasy
      ? normalizeVidaeasyInput(buildVidaeasyMovieUrl(tmdbId))
      : '',
    vidnest: config.enabledProviders.vidnest
      ? normalizeVidNestInput(buildVidNestMovieUrl(tmdbId))
      : '',
  };
}

async function resolveExistingMovies(existingMedia?: MediaItem[]): Promise<MediaItem[]> {
  if (Array.isArray(existingMedia) && existingMedia.length > 0) {
    return existingMedia;
  }
  if (!isUsingCustomSupabaseEnv) {
    try {
      const res = await fetch('/api/media?includeDrafts=1', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        return Array.isArray(json?.items) ? json.items : [];
      }
    } catch {}
    return [];
  }
  try {
    const items: MediaItem[] = [];
    const BATCH_SIZE = 500;
    for (let page = 0; page < 20; page++) {
      const from = page * BATCH_SIZE;
      const to = from + BATCH_SIZE - 1;
      const { data, error } = await supabase
        .from('media')
        .select('id, title, type, year, custom_slug, tmdbId:subtitles->>tmdbId, releaseDate:subtitles->>releaseDate')
        .eq('type', 'MOVIE')
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error || !data) break;
      items.push(...data.map(mapSupabaseMedia));
      if (data.length < BATCH_SIZE) break;
    }
    return items;
  } catch {
    return [];
  }
}

function buildExistingLookups(items: MediaItem[]) {
  const tmdbIds = new Set<string>();
  const titleYears = new Set<string>();
  for (const item of items) {
    if (item.type !== 'MOVIE') continue;
    if (item.tmdbId) tmdbIds.add(String(item.tmdbId).trim());
    if (item.title) {
      titleYears.add(`${normalizeCanonicalTitle(item.title)}::${String(item.year || '').trim()}`);
    }
  }
  return { tmdbIds, titleYears };
}

export async function fetchNewReleasesFromTmdb(options: {
  tmdbApiKey: string;
  config: AutoReleaseConfig;
  existingMedia?: MediaItem[];
  signal?: AbortSignal;
}): Promise<DiscoveredReleaseCandidate[]> {
  const { tmdbApiKey, config, existingMedia, signal } = options;
  const key = tmdbApiKey.trim();
  if (!key) {
    throw new Error('TMDB API Key is required.');
  }

  const { headers, keyParam } = buildTmdbAuth(key);

  const now = new Date();
  const todayStr = formatDateIso(now);
  const fromDate = new Date(now.getTime() - config.lookbackDays * 24 * 60 * 60 * 1000);
  const fromDateStr = formatDateIso(fromDate);
  const nowPlayingCutoff = new Date(now.getTime() - Math.max(config.lookbackDays, 35) * 24 * 60 * 60 * 1000);
  const nowPlayingCutoffStr = formatDateIso(nowPlayingCutoff);

  const discoverUrls = [
    `https://api.themoviedb.org/3/discover/movie?primary_release_date.gte=${fromDateStr}&primary_release_date.lte=${todayStr}&sort_by=popularity.desc&vote_count.gte=${Math.max(0, config.minVotes)}&include_adult=false&language=en-US&page=1${keyParam}`,
    `https://api.themoviedb.org/3/discover/movie?primary_release_date.gte=${fromDateStr}&primary_release_date.lte=${todayStr}&sort_by=primary_release_date.desc&vote_count.gte=${Math.max(0, config.minVotes)}&include_adult=false&language=en-US&page=1${keyParam}`,
  ];

  if (config.includeNowPlaying) {
    discoverUrls.push(
      `https://api.themoviedb.org/3/movie/now_playing?language=en-US&page=1${keyParam}`
    );
  }

  const responses = await Promise.allSettled(
    discoverUrls.map(async (url, idx) => {
      const res = await fetch(url, { headers, signal });
      const json = await res.json();
      if (!res.ok || json.status_message) {
        if (idx === 0) {
          throw new Error(json.status_message || `TMDB HTTP ${res.status}`);
        }
        return [];
      }
      return Array.isArray(json.results) ? json.results : [];
    })
  );

  if (responses[0].status === 'rejected') {
    throw responses[0].reason;
  }

  const rawById = new Map<number, any>();
  responses.forEach((res, idx) => {
    if (res.status !== 'fulfilled') return;
    for (const item of res.value) {
      if (!item?.id || !item?.poster_path) continue;
      const rd = String(item.release_date || '');
      if (!rd || rd > todayStr) continue;
      if (idx === 2 && rd < nowPlayingCutoffStr) continue;
      if (Number(item.vote_count ?? 0) < config.minVotes) continue;
      if (config.minRating > 0 && Number(item.vote_average ?? 0) < config.minRating) continue;
      if (!rawById.has(item.id)) {
        rawById.set(item.id, item);
      }
    }
  });

  const existingList = await resolveExistingMovies(existingMedia);
  const { tmdbIds: existingTmdbIds, titleYears: existingTitleYears } = buildExistingLookups(existingList);

  const sortedRaw = Array.from(rawById.values()).sort((a, b) => {
    const rdA = String(a.release_date || '');
    const rdB = String(b.release_date || '');
    if (rdA !== rdB) return rdB.localeCompare(rdA);
    return Number(b.popularity || 0) - Number(a.popularity || 0);
  });

  // Prioritize unseen movies up to maxPerSync + show existing ones if previewing
  const unseenRaw: any[] = [];
  const seenRaw: any[] = [];
  for (const raw of sortedRaw) {
    const idStr = String(raw.id);
    const titleStr = normalizeCanonicalTitle(raw.title);
    const yearStr = String(raw.release_date || '').slice(0, 4);
    const isDup =
      existingTmdbIds.has(idStr) || existingTitleYears.has(`${titleStr}::${yearStr}`);
    if (isDup) seenRaw.push(raw);
    else unseenRaw.push(raw);
  }

  const targets = [...unseenRaw.slice(0, config.maxPerSync), ...seenRaw.slice(0, 5)];
  const enriched: DiscoveredReleaseCandidate[] = [];

  for (let i = 0; i < targets.length; i += 5) {
    if (signal?.aborted) break;
    const batch = targets.slice(i, i + 5);
    const batchRes = await Promise.all(
      batch.map(async (basic): Promise<DiscoveredReleaseCandidate> => {
        const tmdbId = String(basic.id);
        let details: any = null;
        try {
          const detailRes = await fetch(
            `https://api.themoviedb.org/3/movie/${tmdbId}?append_to_response=credits,videos,external_ids${keyParam}`,
            { headers, signal }
          );
          if (detailRes.ok) {
            details = await detailRes.json();
          }
        } catch {}

        const title = String(details?.title || basic.title || 'Untitled').trim().slice(0, 200);
        const releaseDate = String(details?.release_date || basic.release_date || todayStr);
        const year = releaseDate ? releaseDate.slice(0, 4) : String(now.getFullYear());
        const voteAvg = Number(details?.vote_average ?? basic.vote_average ?? 0);
        const rating = voteAvg > 0 ? voteAvg.toFixed(1) : '';
        const imdbId = String(details?.external_ids?.imdb_id || details?.imdb_id || '').trim();

        const genres: string[] =
          Array.isArray(details?.genres) && details.genres.length > 0
            ? details.genres
                .slice(0, 3)
                .map((g: any) => (g.name === 'Science Fiction' ? 'Sci-Fi' : g.name))
                .filter(Boolean)
            : Array.isArray(basic.genre_ids)
              ? basic.genre_ids
                  .slice(0, 3)
                  .map((gid: number) => TMDB_GENRE_MAP[gid])
                  .filter(Boolean)
              : [];

        const rawCountry = details?.production_countries?.[0]?.iso_3166_1 || '';
        const country = rawCountry ? COUNTRY_MAP[String(rawCountry).toUpperCase()] || 'Other' : '';

        const rawLang = String(details?.original_language || basic.original_language || '').toLowerCase();
        const language = resolveTmdbLanguageName(rawLang);

        let duration = '';
        if (details?.runtime && Number(details.runtime) > 0) {
          const minsTotal = Number(details.runtime);
          const hrs = Math.floor(minsTotal / 60);
          const mins = minsTotal % 60;
          duration = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
        }

        const ytVideos = Array.isArray(details?.videos?.results)
          ? details.videos.results.filter((v: any) => v?.site === 'YouTube' && v?.key)
          : [];
        const bestTrailer =
          ytVideos.find((v: any) => v.type === 'Trailer' && v.official) ||
          ytVideos.find((v: any) => v.type === 'Trailer') ||
          ytVideos[0];

        const cast = Array.isArray(details?.credits?.cast)
          ? details.credits.cast.slice(0, 7).map((c: any) => c.name).filter(Boolean)
          : [];

        const posterPath = details?.poster_path || basic.poster_path;
        const backdropPath = details?.backdrop_path || basic.backdrop_path;
        const imageUrl = posterPath
          ? `https://image.tmdb.org/t/p/w500${posterPath}`
          : backdropPath
            ? `https://image.tmdb.org/t/p/w500${backdropPath}`
            : '/logo.png';
        const bannerUrl = backdropPath ? `https://image.tmdb.org/t/p/w1280${backdropPath}` : imageUrl;

        const alreadyAdded =
          existingTmdbIds.has(tmdbId) ||
          existingTitleYears.has(`${normalizeCanonicalTitle(title)}::${year}`);

        return {
          tmdbId,
          imdbId,
          title,
          year,
          releaseDate,
          rating,
          voteCount: Number(details?.vote_count ?? basic.vote_count ?? 0),
          popularity: Number(details?.popularity ?? basic.popularity ?? 0),
          genres,
          country,
          language,
          duration,
          description: String(details?.overview || basic.overview || '').slice(0, 5000),
          imageUrl,
          bannerUrl,
          trailerUrl: bestTrailer?.key ? `https://www.youtube.com/watch?v=${bestTrailer.key}` : '',
          cast,
          players: buildEmbedUrls(tmdbId, imdbId, config),
          alreadyAdded,
        };
      })
    );
    enriched.push(...batchRes);
  }

  return enriched;
}

export async function saveDiscoveredRelease(
  movie: DiscoveredReleaseCandidate,
  config: AutoReleaseConfig,
  source: 'auto' | 'manual'
): Promise<AutoReleaseHistoryItem | null> {
  const slug = `${movie.title} ${movie.year} ${config.quality}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  // Double-check against Firestore/Supabase so no duplicates are ever created
  const duplicateInDb = await checkDuplicateMedia('MOVIE', movie.title, movie.year, movie.tmdbId, slug);
  if (duplicateInDb) {
    return null;
  }

  const players: Record<string, string> = {};
  let embedCount = 0;
  for (const [k, v] of Object.entries(movie.players)) {
    if (v) {
      players[k] = v;
      embedCount += 1;
    }
  }

  const saved = await saveMediaItem({
    title: movie.title,
    type: 'MOVIE' as const,
    tmdbId: movie.tmdbId,
    imageUrl: movie.imageUrl,
    bannerUrl: movie.bannerUrl,
    rating: movie.rating,
    year: movie.year,
    releaseDate: movie.releaseDate,
    quality: config.quality,
    genre: movie.genres[0] || '',
    genres: movie.genres,
    country: movie.country,
    network: '',
    language: movie.language,
    duration: movie.duration,
    description: movie.description,
    cast: movie.cast,
    trailerUrl: movie.trailerUrl,
    slug,
    status: config.status,
    featured: false,
    trending: false,
    isUpcoming: false,
    videoUrl: '',
    players,
  }, { onDuplicate: 'skip' });

  if (config.autoSocialAlert && config.status === 'Published') {
    try {
      await broadcastMovieAlert({
        id: saved?.id,
        slug,
        title: movie.title,
        type: 'MOVIE',
        year: movie.year,
        quality: config.quality,
        rating: movie.rating,
        genres: movie.genres,
        description: movie.description,
        imageUrl: movie.imageUrl,
        bannerUrl: movie.bannerUrl,
      });
    } catch {
      // Do not fail sync if social channels aren't configured
    }
  }

  return {
    id: saved?.id || `media_${Date.now()}`,
    tmdbId: movie.tmdbId,
    imdbId: movie.imdbId || undefined,
    title: movie.title,
    year: movie.year,
    releaseDate: movie.releaseDate,
    rating: movie.rating,
    imageUrl: movie.imageUrl,
    slug,
    addedAt: Date.now(),
    source,
    embedCount,
  };
}

export async function syncNewReleases(options: {
  tmdbApiKey: string;
  config?: AutoReleaseConfig;
  existingMedia?: MediaItem[];
  source: 'auto' | 'manual';
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<{
  added: number;
  skipped: number;
  failed: number;
  addedItems: AutoReleaseHistoryItem[];
}> {
  const config = options.config || getAutoReleaseConfig();
  const prevState = getAutoReleaseState();

  try {
    const candidates = await fetchNewReleasesFromTmdb({
      tmdbApiKey: options.tmdbApiKey,
      config,
      existingMedia: options.existingMedia,
      signal: options.signal,
    });

    const toAdd = candidates.filter((c) => !c.alreadyAdded).slice(0, config.maxPerSync);
    const addedItems: AutoReleaseHistoryItem[] = [];
    let skipped = candidates.length - toAdd.length;
    let failed = 0;

    for (let i = 0; i < toAdd.length; i++) {
      if (options.signal?.aborted) break;
      const candidate = toAdd[i];
      try {
        const entry = await saveDiscoveredRelease(candidate, config, options.source);
        if (entry) {
          addedItems.push(entry);
        } else {
          skipped += 1;
        }
      } catch (err: any) {
        failed += 1;
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('quota') || msg.includes('permission')) {
          throw err;
        }
      }
      options.onProgress?.(i + 1, toAdd.length);
    }

    const now = Date.now();
    const nextHistory = [...addedItems, ...prevState.history].slice(0, 100);
    saveAutoReleaseState({
      lastRunAt: now,
      lastSuccessAt: now,
      lastAddedCount: addedItems.length,
      lastError: '',
      history: nextHistory,
    });

    return { added: addedItems.length, skipped, failed, addedItems };
  } catch (err: any) {
    saveAutoReleaseState({
      ...prevState,
      lastRunAt: Date.now(),
      lastError: err?.message || 'Auto-sync failed',
    });
    throw err;
  }
}

async function hasActiveSupabaseSession(): Promise<boolean> {
  if (getCurrentAuthUser()) return true;
  try {
    const token = await getActiveAuthBearerToken();
    return Boolean(token);
  } catch {
    return false;
  }
}

export async function runScheduledAutoReleaseSyncIfDue(
  existingMedia?: MediaItem[],
  onAdded?: (count: number) => void
): Promise<number> {
  if (typeof window === 'undefined') return 0;

  const config = getAutoReleaseConfig();
  if (!config.enabled) return 0;

  const tmdbApiKey = (localStorage.getItem('tmdbApiKey') || '').trim();
  if (!tmdbApiKey) return 0;

  const state = getAutoReleaseState();
  const intervalMs = Math.max(15, config.intervalMinutes) * 60 * 1000;
  if (Date.now() - state.lastRunAt < intervalMs) {
    return 0;
  }

  const lockUntil = Number(localStorage.getItem(LOCK_STORAGE_KEY) || 0);
  if (Date.now() < lockUntil) {
    return 0;
  }

  const hasSbAuth = await hasActiveSupabaseSession();
  if (!hasSbAuth) {
    return 0;
  }

  // Acquire 2-minute cross-tab lock
  localStorage.setItem(LOCK_STORAGE_KEY, String(Date.now() + 120_000));

  try {
    const res = await syncNewReleases({
      tmdbApiKey,
      config,
      existingMedia,
      source: 'auto',
    });
    if (res.added > 0) {
      onAdded?.(res.added);
    }
    return res.added;
  } catch {
    return 0;
  } finally {
    localStorage.removeItem(LOCK_STORAGE_KEY);
  }
}

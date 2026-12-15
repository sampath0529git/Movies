'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Image from 'next/image';
import { isOptimizableImageSrc, optimizeImageUrl } from '../../utils/image';
import {
  Download,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Film,
  Star,
  Calendar,
  Key,
  CheckSquare,
  Square,
  Sparkles,
  XCircle,
  Play,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  Languages,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { MediaItem } from '../../types';
import { saveMediaItem, updateMediaItem } from '../../supabase';
import { findMatchingDuplicate, normalizeCanonicalTitle } from '../../lib/media-dedupe';
import {
  POPULAR_TMDB_LANGUAGES,
  OTHER_TMDB_LANGUAGES,
  POPULAR_LANGUAGE_NAMES,
  OTHER_TMDB_LANGUAGE_NAMES,
  resolveTmdbLanguageName,
} from '../../lib/tmdb-languages';
import { buildVidyMovieUrl, normalizeVidyEmbedInput } from '../../lib/vidy';
import { buildVidFastMovieUrl, normalizeVidFastEmbedInput } from '../../lib/vidfast';
import { buildEmbedMasterMovieUrl, normalizeEmbedMasterInput } from '../../lib/embedmaster';
import { buildVidSrcMovieUrl, normalizeVidSrcInput } from '../../lib/vidsrc';
import { buildVidaeasyMovieUrl, normalizeVidaeasyInput } from '../../lib/vidaeasy';
import { buildVidNestMovieUrl, normalizeVidNestInput } from '../../lib/vidnest';

interface BulkImporterProps {
  existingMedia: MediaItem[];
  onRefresh: () => void;
  onGoToMovies?: () => void;
}

type EmbedProviderKey = 'vidy' | 'vidfast' | 'embedmaster' | 'vidsrc' | 'vidaeasy' | 'vidnest';

type EmbedPlayersMap = Record<EmbedProviderKey, string>;

interface PreviewMovie {
  tmdbId: string;
  imdbId: string;
  title: string;
  year: string;
  releaseDate: string;
  rating: string;
  voteCount: number;
  genres: string[];
  country: string;
  language: string;
  duration: string;
  description: string;
  imageUrl: string;
  bannerUrl: string;
  trailerUrl: string;
  cast: string[];
  players: EmbedPlayersMap;
  existingId?: string;
  existingItem?: MediaItem;
  isDuplicate: boolean;
  missingEmbeds: boolean;
  selected: boolean;
  importStatus?: 'pending' | 'importing' | 'done' | 'error';
  errorMsg?: string;
}

type SortMode = 'top_rated' | 'popular' | 'revenue';

const EMBED_PROVIDERS: {
  key: EmbedProviderKey;
  label: string;
  domain: string;
  build: (id: string) => string;
  normalize: (raw?: string | null) => string;
}[] = [
  {
    key: 'vidy',
    label: 'Vidy',
    domain: 'vidy.st',
    build: (id) => buildVidyMovieUrl(id),
    normalize: normalizeVidyEmbedInput,
  },
  {
    key: 'vidfast',
    label: 'VidFast',
    domain: 'vidfast.pro',
    build: (id) => buildVidFastMovieUrl(id),
    normalize: normalizeVidFastEmbedInput,
  },
  {
    key: 'embedmaster',
    label: 'EmbedMaster',
    domain: 'embedmaster.link',
    build: (id) => buildEmbedMasterMovieUrl(id),
    normalize: normalizeEmbedMasterInput,
  },
  {
    key: 'vidsrc',
    label: 'VidSrc',
    domain: 'vidsrc.sh',
    build: (id) => buildVidSrcMovieUrl(id),
    normalize: normalizeVidSrcInput,
  },
  {
    key: 'vidaeasy',
    label: 'Vidaeasy',
    domain: 'videasy.xyz',
    build: (id) => buildVidaeasyMovieUrl(id),
    normalize: normalizeVidaeasyInput,
  },
  {
    key: 'vidnest',
    label: 'VidNest',
    domain: 'vidnest.fun',
    build: (id) => buildVidNestMovieUrl(id),
    normalize: normalizeVidNestInput,
  },
];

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

const QUICK_YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018, 2015, 2010, 2000];

function buildEmbedPlayersMap(
  tmdbId: string,
  imdbId?: string,
  preferImdbForVidSrc = false
): EmbedPlayersMap {
  const vidsrcId = preferImdbForVidSrc && imdbId && /^tt\d+$/i.test(imdbId) ? imdbId : tmdbId;
  return {
    vidy: buildVidyMovieUrl(tmdbId),
    vidfast: buildVidFastMovieUrl(tmdbId),
    embedmaster: buildEmbedMasterMovieUrl(tmdbId),
    vidsrc: buildVidSrcMovieUrl(vidsrcId),
    vidaeasy: buildVidaeasyMovieUrl(tmdbId),
    vidnest: buildVidNestMovieUrl(tmdbId),
  };
}

function hasAnySavedEmbed(item?: MediaItem): boolean {
  if (!item?.players) return false;
  return Boolean(
    item.players.vidy?.trim() ||
      item.players.vidfast?.trim() ||
      item.players.embedmaster?.trim() ||
      item.players.vidsrc?.trim() ||
      item.players.vidaeasy?.trim() ||
      item.players.vidnest?.trim()
  );
}

export default function BulkImporter({
  existingMedia,
  onRefresh,
  onGoToMovies,
}: BulkImporterProps) {
  const [tmdbApiKey, setTmdbApiKey] = useState('');
  const [year, setYear] = useState<number>(2020);
  const [count, setCount] = useState<number>(100);
  const [sortMode, setSortMode] = useState<SortMode>('top_rated');
  const [minVotes, setMinVotes] = useState<number>(250);
  const [quality, setQuality] = useState<'HD' | 'CAM'>('HD');
  const [status, setStatus] = useState<'Published' | 'Draft'>('Published');
  const [sourceLanguageCode, setSourceLanguageCode] = useState<string>('');
  const [uploadLanguage, setUploadLanguage] = useState<string>('AUTO');
  const [fetchFullDetails, setFetchFullDetails] = useState<boolean>(true);
  const [vidSrcUseImdb, setVidSrcUseImdb] = useState<boolean>(false);
  const [enabledProviders, setEnabledProviders] = useState<Record<EmbedProviderKey, boolean>>({
    vidy: true,
    vidfast: true,
    embedmaster: true,
    vidsrc: true,
    vidaeasy: true,
    vidnest: true,
  });

  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgress, setFetchProgress] = useState({ current: 0, total: 0 });
  const [previewList, setPreviewList] = useState<PreviewMovie[]>([]);
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({ done: 0, total: 0, failed: 0 });

  const abortRef = useRef<AbortController | null>(null);
  const cancelImportRef = useRef<boolean>(false);

  useEffect(() => {
    const saved = localStorage.getItem('tmdbApiKey') || '';
    setTmdbApiKey(saved);
  }, []);

  const handleSaveApiKey = (val: string) => {
    setTmdbApiKey(val);
    const trimmed = val.trim();
    if (trimmed) {
      localStorage.setItem('tmdbApiKey', trimmed);
    } else {
      localStorage.removeItem('tmdbApiKey');
    }
  };

  const { existingByTmdbId, existingByTitleYear, existingMoviesList } = useMemo(() => {
    const tmdbMap = new Map<string, MediaItem>();
    const titleYearMap = new Map<string, MediaItem>();
    const moviesList: MediaItem[] = [];
    for (const item of existingMedia) {
      if (item.type !== 'MOVIE') continue;
      moviesList.push(item);
      if (item.tmdbId) {
        tmdbMap.set(String(item.tmdbId).trim(), item);
      }
      if (item.title) {
        titleYearMap.set(`${normalizeCanonicalTitle(item.title)}::${String(item.year || '').trim()}`, item);
      }
    }
    return { existingByTmdbId: tmdbMap, existingByTitleYear: titleYearMap, existingMoviesList: moviesList };
  }, [existingMedia]);

  const enabledProviderCount = useMemo(
    () => EMBED_PROVIDERS.filter((p) => enabledProviders[p.key]).length,
    [enabledProviders]
  );

  const buildTmdbAuth = (rawKey: string) => {
    const trimmed = rawKey.trim();
    const isBearer = trimmed.startsWith('eyJ');
    const headers: HeadersInit | undefined = isBearer
      ? { Authorization: `Bearer ${trimmed}` }
      : undefined;
    const keyParam = isBearer ? '' : `&api_key=${encodeURIComponent(trimmed)}`;
    return { headers, keyParam };
  };

  const toggleProvider = (key: EmbedProviderKey) => {
    setEnabledProviders((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleToggleVidSrcImdb = (checked: boolean) => {
    setVidSrcUseImdb(checked);
    setPreviewList((prev) =>
      prev.map((movie) => ({
        ...movie,
        players: {
          ...movie.players,
          vidsrc: buildVidSrcMovieUrl(
            checked && movie.imdbId && /^tt\d+$/i.test(movie.imdbId) ? movie.imdbId : movie.tmdbId
          ),
        },
      }))
    );
  };

  const handlePlayerUrlChange = (tmdbId: string, key: EmbedProviderKey, value: string) => {
    setPreviewList((prev) =>
      prev.map((m) =>
        m.tmdbId === tmdbId
          ? { ...m, players: { ...m.players, [key]: value } }
          : m
      )
    );
  };

  const handlePlayerUrlBlur = (tmdbId: string, key: EmbedProviderKey, value: string) => {
    const provider = EMBED_PROVIDERS.find((p) => p.key === key);
    if (!provider) return;
    const normalized = provider.normalize(value);
    if (normalized !== value) {
      handlePlayerUrlChange(tmdbId, key, normalized);
    }
  };

  const handleMovieLanguageChange = (tmdbId: string, nextLanguage: string) => {
    setPreviewList((prev) =>
      prev.map((m) => (m.tmdbId === tmdbId ? { ...m, language: nextLanguage } : m))
    );
  };

  const handleRegenerateMovieEmbeds = (tmdbId: string) => {
    setPreviewList((prev) =>
      prev.map((m) =>
        m.tmdbId === tmdbId
          ? { ...m, players: buildEmbedPlayersMap(m.tmdbId, m.imdbId, vidSrcUseImdb) }
          : m
      )
    );
    toast.success('Embed URLs regenerated from TMDB ID.');
  };

  const handleCopyUrl = async (copyId: string, url: string) => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedField(copyId);
      setTimeout(() => setCopiedField((cur) => (cur === copyId ? null : cur)), 1500);
    } catch {
      toast.error('Could not copy URL');
    }
  };

  const handleFetchMovies = async () => {
    const key = tmdbApiKey.trim();
    if (!key) {
      toast.error('Please enter your TMDB API Key first.');
      return;
    }

    if (year < 1900 || year > new Date().getFullYear() + 2) {
      toast.error('Please enter a valid release year.');
      return;
    }

    localStorage.setItem('tmdbApiKey', key);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsFetching(true);
    setPreviewList([]);
    setExpandedRows({});
    setFetchProgress({ current: 0, total: count });

    try {
      const { headers, keyParam } = buildTmdbAuth(key);
      const sortParam =
        sortMode === 'top_rated'
          ? 'vote_average.desc'
          : sortMode === 'revenue'
            ? 'revenue.desc'
            : 'popularity.desc';

      const pagesNeeded = Math.ceil(count / 20);
      const discoveredRaw: any[] = [];
      const seenIds = new Set<number>();

      for (let page = 1; page <= pagesNeeded; page++) {
        if (controller.signal.aborted) break;

        const voteFilter = sortMode === 'top_rated' && minVotes > 0 ? `&vote_count.gte=${minVotes}` : '';
        const langFilter = sourceLanguageCode
          ? `&with_original_language=${encodeURIComponent(sourceLanguageCode)}`
          : '';
        const url = `https://api.themoviedb.org/3/discover/movie?primary_release_year=${year}&sort_by=${sortParam}${voteFilter}${langFilter}&include_adult=false&language=en-US&page=${page}${keyParam}`;
        const res = await fetch(url, { headers, signal: controller.signal });
        const json = await res.json();

        if (!res.ok || json.status_message) {
          throw new Error(json.status_message || `TMDB HTTP ${res.status}`);
        }

        const results: any[] = Array.isArray(json.results) ? json.results : [];
        if (results.length === 0) break;

        for (const r of results) {
          if (!r?.id || seenIds.has(r.id)) continue;
          seenIds.add(r.id);
          discoveredRaw.push(r);
          if (discoveredRaw.length >= count) break;
        }

        if (page >= (json.total_pages || 1) || discoveredRaw.length >= count) {
          break;
        }
      }

      if (discoveredRaw.length === 0) {
        toast.error(`No movies found for ${year}. Try lowering Min Votes.`);
        setIsFetching(false);
        return;
      }

      setFetchProgress({ current: 0, total: discoveredRaw.length });

      const mappedMovies: PreviewMovie[] = [];
      const batchSize = fetchFullDetails ? 5 : 25;

      for (let i = 0; i < discoveredRaw.length; i += batchSize) {
        if (controller.signal.aborted) break;
        const batch = discoveredRaw.slice(i, i + batchSize);

        const batchResults = await Promise.all(
          batch.map(async (basic): Promise<PreviewMovie> => {
            const tmdbId = String(basic.id);
            let details: any = null;

            if (fetchFullDetails) {
              try {
                const detailRes = await fetch(
                  `https://api.themoviedb.org/3/movie/${tmdbId}?append_to_response=credits,videos,external_ids${keyParam}`,
                  { headers, signal: controller.signal }
                );
                if (detailRes.ok) {
                  details = await detailRes.json();
                }
              } catch {
                // Fall back cleanly to discover payload if a single detail request fails
              }
            }

            const title = String(details?.title || basic.title || 'Untitled').trim().slice(0, 200);
            const releaseDate = String(details?.release_date || basic.release_date || `${year}-01-01`);
            const resolvedYear = releaseDate ? releaseDate.slice(0, 4) : String(year);
            const voteAvg = Number(details?.vote_average ?? basic.vote_average ?? 0);
            const rating = voteAvg > 0 ? voteAvg.toFixed(1) : '';
            const imdbId = String(details?.external_ids?.imdb_id || details?.imdb_id || '').trim();

            const genres: string[] = Array.isArray(details?.genres) && details.genres.length > 0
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
            const bannerUrl = backdropPath
              ? `https://image.tmdb.org/t/p/w1280${backdropPath}`
              : imageUrl;

            const existingMatch =
              existingByTmdbId.get(tmdbId) ||
              existingByTitleYear.get(`${normalizeCanonicalTitle(title)}::${resolvedYear}`) ||
              findMatchingDuplicate(
                { type: 'MOVIE', title, year: resolvedYear, releaseDate, tmdbId },
                existingMoviesList
              ) ||
              undefined;
            const isDuplicate = Boolean(existingMatch);
            const missingEmbeds = Boolean(existingMatch && !hasAnySavedEmbed(existingMatch));

            const players = buildEmbedPlayersMap(tmdbId, imdbId, vidSrcUseImdb);

            return {
              tmdbId,
              imdbId,
              title,
              year: resolvedYear,
              releaseDate,
              rating,
              voteCount: Number(details?.vote_count ?? basic.vote_count ?? 0),
              genres,
              country,
              language,
              duration,
              description: String(details?.overview || basic.overview || '').slice(0, 5000),
              imageUrl,
              bannerUrl,
              trailerUrl: bestTrailer?.key ? `https://www.youtube.com/watch?v=${bestTrailer.key}` : '',
              cast,
              players,
              existingId: existingMatch?.id,
              existingItem: existingMatch,
              isDuplicate,
              missingEmbeds,
              selected: !isDuplicate,
              importStatus: 'pending',
            };
          })
        );

        mappedMovies.push(...batchResults);
        setPreviewList([...mappedMovies]);
        setFetchProgress({ current: mappedMovies.length, total: discoveredRaw.length });
      }

      if (!controller.signal.aborted) {
        const newCount = mappedMovies.filter((m) => !m.isDuplicate).length;
        toast.success(
          `Loaded ${mappedMovies.length} movies & ${enabledProviderCount} embed URLs each (${newCount} new).`
        );
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('TMDB bulk fetch error:', err);
        toast.error(err?.message || 'Failed to fetch movies from TMDB.');
      }
    } finally {
      setIsFetching(false);
    }
  };

  const selectedMovies = useMemo(
    () => previewList.filter((m) => m.selected && m.importStatus !== 'done'),
    [previewList]
  );

  const missingEmbedExistingCount = useMemo(
    () => previewList.filter((m) => m.isDuplicate && m.missingEmbeds).length,
    [previewList]
  );

  const toggleSelectAllNew = (checked: boolean) => {
    setPreviewList((prev) =>
      prev.map((m) =>
        m.isDuplicate || m.importStatus === 'done' ? m : { ...m, selected: checked }
      )
    );
  };

  const selectExistingMissingEmbeds = () => {
    setPreviewList((prev) =>
      prev.map((m) =>
        m.importStatus === 'done'
          ? m
          : m.isDuplicate && m.missingEmbeds
            ? { ...m, selected: true }
            : m
      )
    );
    toast.success('Selected existing movies that are missing embed URLs.');
  };

  const toggleItem = (tmdbId: string) => {
    setPreviewList((prev) =>
      prev.map((m) => (m.tmdbId === tmdbId ? { ...m, selected: !m.selected } : m))
    );
  };

  const toggleRowExpanded = (tmdbId: string) => {
    setExpandedRows((prev) => ({ ...prev, [tmdbId]: !prev[tmdbId] }));
  };

  const resolvePlayersPayload = (movie: PreviewMovie): Partial<Record<EmbedProviderKey, string>> => {
    const out: Partial<Record<EmbedProviderKey, string>> = {};
    for (const provider of EMBED_PROVIDERS) {
      if (!enabledProviders[provider.key]) {
        out[provider.key] = '';
        continue;
      }
      const rawValue = movie.players?.[provider.key] || '';
      const normalized = provider.normalize(rawValue);
      if (normalized) {
        out[provider.key] = normalized;
      } else {
        const fallbackId =
          provider.key === 'vidsrc' && vidSrcUseImdb && movie.imdbId && /^tt\d+$/i.test(movie.imdbId)
            ? movie.imdbId
            : movie.tmdbId;
        out[provider.key] = provider.build(fallbackId);
      }
    }
    return out;
  };

  const handleBulkImport = async () => {
    if (selectedMovies.length === 0) {
      toast.error('Select at least one movie to import.');
      return;
    }

    if (enabledProviderCount === 0) {
      toast.error('Enable at least one Embed Player server before importing.');
      return;
    }

    cancelImportRef.current = false;
    setIsImporting(true);
    const total = selectedMovies.length;
    let done = 0;
    let failed = 0;
    setImportProgress({ done: 0, total, failed: 0 });

    const queue = [...selectedMovies];

    for (const movie of queue) {
      if (cancelImportRef.current) {
        toast('Import stopped by user.', { icon: '⏹️' });
        break;
      }

      setPreviewList((prev) =>
        prev.map((m) => (m.tmdbId === movie.tmdbId ? { ...m, importStatus: 'importing' } : m))
      );

      try {
        const playersPayload = resolvePlayersPayload(movie);
        const slug = `${movie.title} ${movie.year} ${quality}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');

        const resolvedLanguage =
          uploadLanguage !== 'AUTO' ? uploadLanguage : movie.language;

        if (movie.existingId && movie.existingItem) {
          const existing = movie.existingItem;
          const mergedPayload = {
            ...existing,
            title: existing.title || movie.title,
            type: 'MOVIE' as const,
            tmdbId: existing.tmdbId || movie.tmdbId,
            imageUrl: existing.imageUrl || movie.imageUrl,
            bannerUrl: existing.bannerUrl || movie.bannerUrl,
            rating: existing.rating || movie.rating,
            year: existing.year || movie.year,
            releaseDate: existing.releaseDate || movie.releaseDate,
            quality: existing.quality || quality,
            genre: existing.genre || movie.genres[0] || '',
            genres: existing.genres && existing.genres.length > 0 ? existing.genres : movie.genres,
            country: existing.country || movie.country,
            network: existing.network || '',
            language:
              uploadLanguage !== 'AUTO'
                ? uploadLanguage
                : existing.language || movie.language,
            duration: existing.duration || movie.duration,
            description: existing.description || movie.description,
            cast: existing.cast && existing.cast.length > 0 ? existing.cast : movie.cast,
            trailerUrl: existing.trailerUrl || movie.trailerUrl,
            slug: existing.slug || slug,
            status: existing.status || status,
            isUpcoming: false,
            players: {
              ...(existing.players || {}),
              ...playersPayload,
            },
          };
          await updateMediaItem(movie.existingId, mergedPayload);
        } else {
          const payload = {
            title: movie.title,
            type: 'MOVIE' as const,
            tmdbId: movie.tmdbId,
            imageUrl: movie.imageUrl,
            bannerUrl: movie.bannerUrl,
            rating: movie.rating,
            year: movie.year,
            releaseDate: movie.releaseDate,
            quality,
            genre: movie.genres[0] || '',
            genres: movie.genres,
            country: movie.country,
            network: '',
            language: resolvedLanguage,
            duration: movie.duration,
            description: movie.description,
            cast: movie.cast,
            trailerUrl: movie.trailerUrl,
            slug,
            status,
            featured: false,
            trending: false,
            isUpcoming: false,
            videoUrl: '',
            players: playersPayload,
          };

          await saveMediaItem(payload, { onDuplicate: 'skip' });
        }

        done += 1;

        setPreviewList((prev) =>
          prev.map((m) =>
            m.tmdbId === movie.tmdbId
              ? {
                  ...m,
                  importStatus: 'done',
                  selected: false,
                  isDuplicate: true,
                  missingEmbeds: false,
                }
              : m
          )
        );
      } catch (err: any) {
        failed += 1;
        const msg = err?.message || 'Failed to save';
        setPreviewList((prev) =>
          prev.map((m) =>
            m.tmdbId === movie.tmdbId
              ? { ...m, importStatus: 'error', errorMsg: msg }
              : m
          )
        );
        if (msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('permission')) {
          toast.error(`Import stopped: ${msg}`);
          setImportProgress({ done, total, failed });
          break;
        }
      }

      setImportProgress({ done, total, failed });
    }

    setIsImporting(false);
    if (done > 0) {
      onRefresh();
      toast.success(
        failed > 0
          ? `Saved ${done} movies with ${enabledProviderCount} embed URLs each (${failed} failed).`
          : `Successfully saved ${done} movies (${year}) with all ${enabledProviderCount} embed URLs!`
      );
    } else if (failed > 0) {
      toast.error(`Failed to import ${failed} movies.`);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-red-500" />
            Bulk Movie Importer (By Year)
          </h2>
          <p className="text-gray-400 text-sm mt-1">
            Fetch the top 100 IMDb/TMDB movies for any release year with auto-fetched Embed URLs (Vidy, VidFast, EmbedMaster, VidSrc, Vidaeasy, VidNest), posters, trailers &amp; cast.
          </p>
        </div>

        {onGoToMovies && (
          <button
            type="button"
            onClick={onGoToMovies}
            className="px-4 py-2 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-sm font-semibold text-gray-200 transition-colors self-start md:self-auto"
          >
            View Movies List
          </button>
        )}
      </div>

      {/* Configuration Card */}
      <div className="bg-[#18181b] border border-[#2a2a2a] rounded-2xl p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Key className="w-3.5 h-3.5 text-yellow-400" />
              TMDB API Key (or Read Access Token)
            </label>
            <input
              type="password"
              value={tmdbApiKey}
              onChange={(e) => handleSaveApiKey(e.target.value)}
              placeholder="Paste your TMDB v3 API Key or v4 Bearer Token"
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-red-500"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Calendar className="w-3.5 h-3.5 text-red-400" />
              Release Year
            </label>
            <input
              type="number"
              min={1900}
              max={new Date().getFullYear() + 2}
              value={year}
              onChange={(e) => setYear(Number(e.target.value) || 2020)}
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Film className="w-3.5 h-3.5 text-emerald-400" />
              Movie Count
            </label>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
            >
              <option value={20}>Top 20 Movies</option>
              <option value={50}>Top 50 Movies</option>
              <option value={100}>Top 100 Movies</option>
              <option value={150}>Top 150 Movies</option>
              <option value={200}>Top 200 Movies</option>
            </select>
          </div>
        </div>

        {/* Quick Year Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-gray-400 mr-1">Quick Years:</span>
          {QUICK_YEARS.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYear(y)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors border ${
                year === y
                  ? 'bg-red-600 text-white border-red-500'
                  : 'bg-[#111111] text-gray-300 border-[#2a2a2a] hover:border-gray-500 hover:text-white'
              }`}
            >
              {y}
            </button>
          ))}
        </div>

        {/* Auto-Fetch Embed Servers Configuration */}
        <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Play className="w-4 h-4 text-red-500 fill-red-500" />
              <span className="text-xs font-bold uppercase tracking-wider text-red-400">
                Auto-Fetch &amp; Save Embed Player URLs ({enabledProviderCount}/6 Active)
              </span>
            </div>
            <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={vidSrcUseImdb}
                onChange={(e) => handleToggleVidSrcImdb(e.target.checked)}
                className="accent-red-600 w-3.5 h-3.5 rounded"
              />
              Prefer IMDb ID (tt...) for VidSrc when available
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {EMBED_PROVIDERS.map((provider) => {
              const isOn = enabledProviders[provider.key];
              return (
                <button
                  key={provider.key}
                  type="button"
                  onClick={() => toggleProvider(provider.key)}
                  className={`flex flex-col items-start px-3 py-2 rounded-xl border text-left transition-colors ${
                    isOn
                      ? 'bg-red-600/15 border-red-500/40 text-white'
                      : 'bg-[#111111] border-[#2a2a2a] text-gray-500 hover:text-gray-300'
                  }`}
                >
                  <span className="text-xs font-bold flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full ${isOn ? 'bg-emerald-400' : 'bg-gray-600'}`}
                    />
                    {provider.label}
                  </span>
                  <span className="text-[11px] text-gray-400 truncate w-full mt-0.5">
                    {provider.domain}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-[#2a2a2a]">
          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-2">
              Ranking Mode
            </label>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
            >
              <option value="top_rated">Top Rated (IMDb / Vote Avg)</option>
              <option value="popular">Most Popular</option>
              <option value="revenue">Highest Box Office</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-2">
              Min Votes (Top Rated)
            </label>
            <select
              value={minVotes}
              onChange={(e) => setMinVotes(Number(e.target.value))}
              disabled={sortMode !== 'top_rated'}
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-red-500 disabled:opacity-50"
            >
              <option value={0}>Any (0+ votes)</option>
              <option value={50}>50+ votes</option>
              <option value={150}>150+ votes</option>
              <option value={250}>250+ votes (Recommended)</option>
              <option value={500}>500+ votes (Major Hits)</option>
              <option value={1000}>1000+ votes (Blockbusters)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-2">
              Quality &amp; Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as 'HD' | 'CAM')}
                className="bg-[#111111] border border-[#2a2a2a] rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
              >
                <option value="HD">HD</option>
                <option value="CAM">CAM</option>
              </select>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'Published' | 'Draft')}
                className="bg-[#111111] border border-[#2a2a2a] rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
              >
                <option value="Published">Published</option>
                <option value="Draft">Draft</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col justify-end">
            <label className="flex items-center gap-2.5 text-xs font-medium text-gray-300 cursor-pointer mb-2.5">
              <input
                type="checkbox"
                checked={fetchFullDetails}
                onChange={(e) => setFetchFullDetails(e.target.checked)}
                className="accent-red-600 w-4 h-4 rounded"
              />
              Fetch full cast, runtime, IMDb ID &amp; trailers
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleFetchMovies}
                disabled={isFetching || isImporting}
                className="flex-1 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold px-5 py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm transition-colors"
              >
                {isFetching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Fetching ({fetchProgress.current}/{fetchProgress.total})
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    Fetch Top {count} ({year})
                  </>
                )}
              </button>

              {isFetching && (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="px-3 py-2.5 rounded-xl bg-[#222222] hover:bg-[#2a2a2a] text-gray-200 text-xs font-bold"
                >
                  Stop
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Language Selection (TMDB Fetch Filter + Upload Assignment) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#2a2a2a]">
          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Languages className="w-3.5 h-3.5 text-sky-400" />
              TMDB Fetch Language Filter
            </label>
            <select
              value={sourceLanguageCode}
              onChange={(e) => setSourceLanguageCode(e.target.value)}
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
            >
              <option value="">All Languages (Any Original Language)</option>
              <optgroup label="Popular Languages">
                {POPULAR_TMDB_LANGUAGES.map((lang) => (
                  <option key={`src-pop-${lang.code}`} value={lang.code}>
                    {lang.name} ({lang.code})
                  </option>
                ))}
              </optgroup>
              <optgroup label="All TMDB Languages (A–Z)">
                {OTHER_TMDB_LANGUAGES.map((lang) => (
                  <option key={`src-all-${lang.code}`} value={lang.code}>
                    {lang.name} ({lang.code})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mb-2">
              <Languages className="w-3.5 h-3.5 text-emerald-400" />
              Upload Language (Saved to Website)
            </label>
            <select
              value={uploadLanguage}
              onChange={(e) => setUploadLanguage(e.target.value)}
              className="w-full bg-[#111111] border border-[#2a2a2a] rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-red-500"
            >
              <option value="AUTO">Auto (Detect from TMDB)</option>
              <optgroup label="Popular Languages">
                {POPULAR_LANGUAGE_NAMES.map((name) => (
                  <option key={`up-pop-${name}`} value={name}>
                    {name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="All TMDB Languages (A–Z)">
                {OTHER_TMDB_LANGUAGE_NAMES.map((name) => (
                  <option key={`up-all-${name}`} value={name}>
                    {name}
                  </option>
                ))}
              </optgroup>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
      </div>

      {/* Preview & Import Bar */}
      {previewList.length > 0 && (
        <div className="bg-[#18181b] border border-[#2a2a2a] rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-[#2a2a2a] flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#141417]">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isImporting}
                onClick={() => toggleSelectAllNew(true)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-bold text-gray-200 flex items-center gap-1.5"
              >
                <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                Select All New
              </button>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => toggleSelectAllNew(false)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-bold text-gray-300 flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" />
                Deselect All
              </button>
              {missingEmbedExistingCount > 0 && (
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={selectExistingMissingEmbeds}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-bold text-amber-300 flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Fill Embeds ({missingEmbedExistingCount} existing)
                </button>
              )}
              <span className="text-xs text-gray-400 font-medium">
                {selectedMovies.length} selected • {previewList.length} loaded
              </span>
            </div>

            <div className="flex items-center gap-3">
              {isImporting && (
                <div className="text-xs font-bold text-emerald-400">
                  Saving {importProgress.done}/{importProgress.total}
                  {importProgress.failed > 0 ? ` (${importProgress.failed} failed)` : ''}
                </div>
              )}

              {isImporting ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelImportRef.current = true;
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold flex items-center gap-2"
                >
                  <XCircle className="w-4 h-4" />
                  Stop Import
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleBulkImport}
                  disabled={selectedMovies.length === 0 || isFetching}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold flex items-center gap-2 transition-colors shadow-lg shadow-emerald-950/40"
                >
                  <Download className="w-4 h-4" />
                  Save {selectedMovies.length} Movies + Embed URLs
                </button>
              )}
            </div>
          </div>

          {isImporting && importProgress.total > 0 && (
            <div className="w-full h-1.5 bg-[#111111]">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{
                  width: `${Math.round(((importProgress.done + importProgress.failed) / importProgress.total) * 100)}%`,
                }}
              />
            </div>
          )}

          <div className="max-h-[600px] overflow-y-auto divide-y divide-white/5">
            {previewList.map((movie, idx) => {
              const isExpanded = Boolean(expandedRows[movie.tmdbId]);
              const activeEmbedCount = EMBED_PROVIDERS.filter(
                (p) => enabledProviders[p.key] && Boolean(movie.players?.[p.key])
              ).length;

              return (
                <div key={movie.tmdbId} className={movie.selected ? 'bg-white/[0.02]' : ''}>
                  <div
                    onClick={() => {
                      if (!isImporting && movie.importStatus !== 'done') {
                        toggleItem(movie.tmdbId);
                      }
                    }}
                    className={`flex items-center gap-3 sm:gap-4 p-3 sm:p-4 transition-colors ${
                      movie.importStatus !== 'done' && !isImporting ? 'cursor-pointer hover:bg-white/5' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={movie.selected}
                      disabled={isImporting || movie.importStatus === 'done'}
                      onChange={() => {}}
                      aria-label={`Select ${movie.title}`}
                      className="accent-emerald-500 w-4 h-4 shrink-0"
                    />

                    <span className="text-xs font-mono text-gray-500 w-7 shrink-0 text-right">
                      #{idx + 1}
                    </span>

                    <div className="relative w-10 h-14 rounded overflow-hidden bg-[#222222] shrink-0">
                      {isOptimizableImageSrc(optimizeImageUrl(movie.imageUrl, 'thumb')) && (
                        <Image
                          src={optimizeImageUrl(movie.imageUrl, 'thumb')}
                          alt={movie.title}
                          width={40}
                          height={60}
                          sizes="40px"
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white text-sm truncate">
                          {movie.title}
                        </span>
                        <span className="text-xs text-gray-400">({movie.year})</span>
                        {movie.rating && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-yellow-400">
                            <Star className="w-3 h-3 fill-yellow-400" />
                            {movie.rating}
                          </span>
                        )}
                        {movie.duration && (
                          <span className="text-xs text-gray-400">{movie.duration}</span>
                        )}
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5 truncate">
                        {movie.genres.join(', ') || 'Movie'}
                        {(uploadLanguage !== 'AUTO' ? uploadLanguage : movie.language)
                          ? ` • ${uploadLanguage !== 'AUTO' ? uploadLanguage : movie.language}`
                          : ''}
                        {movie.trailerUrl ? ' • Trailer ready' : ''}
                        {` • TMDB #${movie.tmdbId}`}
                        {movie.imdbId ? ` (${movie.imdbId})` : ''}
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => toggleRowExpanded(movie.tmdbId)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 transition-colors"
                        title="View or edit auto-fetched Embed URLs"
                      >
                        <Play className="w-3 h-3 text-red-400 fill-red-400" />
                        <span>{activeEmbedCount} Embeds</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                        )}
                      </button>

                      {movie.importStatus === 'importing' && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-400 bg-blue-500/10 px-2.5 py-1 rounded-full">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Saving
                        </span>
                      )}
                      {movie.importStatus === 'done' && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Saved
                        </span>
                      )}
                      {movie.importStatus === 'error' && (
                        <span
                          title={movie.errorMsg}
                          className="inline-flex items-center gap-1 text-xs font-bold text-red-400 bg-red-500/10 px-2.5 py-1 rounded-full"
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                          Failed
                        </span>
                      )}
                      {(!movie.importStatus || movie.importStatus === 'pending') &&
                        (movie.isDuplicate ? (
                          <span
                            className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                              movie.missingEmbeds
                                ? 'text-amber-300 bg-amber-500/15'
                                : 'text-amber-400 bg-amber-500/10'
                            }`}
                          >
                            {movie.missingEmbeds ? 'Missing Embeds' : 'Already Added'}
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded-full">
                            New
                          </span>
                        ))}
                    </div>
                  </div>

                  {/* Expandable Auto-Fetched Embed URLs Panel */}
                  {isExpanded && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="px-4 pb-4 pt-2 bg-[#111114] border-t border-white/5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                          Auto-Fetched Embed URLs &amp; Language for {movie.title}
                        </span>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-300">
                            <span>Language:</span>
                            <select
                              value={uploadLanguage !== 'AUTO' ? uploadLanguage : movie.language}
                              disabled={uploadLanguage !== 'AUTO' || isImporting}
                              onChange={(e) =>
                                handleMovieLanguageChange(movie.tmdbId, e.target.value)
                              }
                              className="bg-[#18181b] border border-[#2a2a2a] rounded-lg px-2 py-1 text-[11px] text-white focus:outline-none focus:border-red-500 disabled:opacity-60"
                            >
                              <option value="">Not Set</option>
                              <optgroup label="Popular Languages">
                                {POPULAR_LANGUAGE_NAMES.map((name) => (
                                  <option key={`row-pop-${name}`} value={name}>
                                    {name}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="All TMDB Languages (A–Z)">
                                {OTHER_TMDB_LANGUAGE_NAMES.map((name) => (
                                  <option key={`row-all-${name}`} value={name}>
                                    {name}
                                  </option>
                                ))}
                              </optgroup>
                              <option value="Other">Other</option>
                            </select>
                          </label>
                          <button
                            type="button"
                            onClick={() => handleRegenerateMovieEmbeds(movie.tmdbId)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-red-400 hover:text-red-300"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Regenerate All
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {EMBED_PROVIDERS.map((provider) => {
                          const isEnabled = enabledProviders[provider.key];
                          const val = movie.players?.[provider.key] || '';
                          const copyId = `${movie.tmdbId}:${provider.key}`;
                          return (
                            <div
                              key={provider.key}
                              className={`p-2.5 rounded-xl border ${
                                isEnabled
                                  ? 'bg-[#18181b] border-[#2a2a2a]'
                                  : 'bg-[#141417] border-[#222225] opacity-55'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-[11px] font-bold text-gray-300">
                                  {provider.label}
                                  {!isEnabled && ' (Disabled)'}
                                </span>
                                <div className="flex items-center gap-2">
                                  {val && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyUrl(copyId, val)}
                                        className="text-gray-400 hover:text-white transition-colors"
                                        title="Copy embed URL"
                                      >
                                        {copiedField === copyId ? (
                                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                                        ) : (
                                          <Copy className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <a
                                        href={val}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-gray-400 hover:text-white transition-colors"
                                        title={`Open ${provider.label} embed in new tab`}
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                      </a>
                                    </>
                                  )}
                                </div>
                              </div>
                              <input
                                type="text"
                                value={val}
                                disabled={!isEnabled || isImporting}
                                onChange={(e) =>
                                  handlePlayerUrlChange(movie.tmdbId, provider.key, e.target.value)
                                }
                                onBlur={(e) =>
                                  handlePlayerUrlBlur(movie.tmdbId, provider.key, e.target.value)
                                }
                                placeholder={`https://${provider.domain}/... or paste <iframe>`}
                                className="w-full bg-[#111111] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 text-xs font-mono text-gray-200 focus:outline-none focus:border-red-500"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

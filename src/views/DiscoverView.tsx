'use client';

import { ChevronDown, RotateCcw, Filter, X, Loader2 } from "lucide-react";
import { Suspense, useCallback, useState, useMemo, useEffect } from "react";
import dynamic from "next/dynamic";
import MovieCard from "../components/MovieCard";
import Pagination from "../components/Pagination";
import SectionHeader from "../components/SectionHeader";
import { MediaItem } from "../types";
import { useTranslation } from "react-i18next";
import { useSearchParams, useRouter } from "next/navigation";
import SEO from "../components/SEO";
import { compareMediaByReleaseDateDesc, isMediaRecentlyDeleted } from "../supabase";
import { fetchCachedSearch, getCachedClientSearch } from "../lib/client-search";
import {
  POPULAR_LANGUAGE_NAMES,
  OTHER_TMDB_LANGUAGE_NAMES,
  matchesLanguageFilter,
} from "../lib/tmdb-languages";

const DiscoverHero = dynamic(() => import("../components/DiscoverHero"), {
  loading: () => <div className="w-full h-[360px] sm:h-[460px] rounded-2xl bg-[#1a1a1a] border border-white/5 animate-pulse mb-12" />,
});
const PopularOfWeek = dynamic(() => import("../components/PopularOfWeek"), {
  loading: () => <div className="w-full h-56 rounded-2xl bg-[#161618] border border-white/5 animate-pulse" />,
});
const AdBannerSlot = dynamic(() => import("../components/AdBannerSlot"), { ssr: false });

function DiscoverUrlParamsSync({
  onSync,
}: {
  onSync: (q: string, genre: string, year: string) => void;
}) {
  const searchParams = useSearchParams();
  const q = searchParams.get("q") || "";
  const g = searchParams.get("genre") || "All";
  const y = searchParams.get("year") || "All";

  useEffect(() => {
    onSync(q, g, y);
  }, [q, g, y, onSync]);

  return null;
}

interface DiscoverViewProps {
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
  initialMedia?: MediaItem[];
  hasMore?: boolean;
  loadMore?: () => void;
  loadingMore?: boolean;
  isAuthoritativeCatalog?: boolean;
}

export default function DiscoverView({
  onSelectMedia,
  customMedia = [],
  initialMedia = [],
  hasMore,
  loadMore,
  loadingMore,
  isAuthoritativeCatalog = false,
}: DiscoverViewProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const [queryParam, setQueryParam] = useState("");
  const [urlGenreParam, setUrlGenreParam] = useState("All");
  const [urlYearParam, setUrlYearParam] = useState("All");
  const [remoteSearchResults, setRemoteSearchResults] = useState<MediaItem[]>([]);

  const [mediaType, setMediaType] = useState<string>("All");
  const [quality, setQuality] = useState("All");
  const [genre, setGenre] = useState("All");
  const [year, setYear] = useState("All");
  const [rating, setRating] = useState(0);
  const [country, setCountry] = useState("All");
  const [language, setLanguage] = useState("All");
  const [network, setNetwork] = useState("All");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 32;

  const handleUrlSync = useCallback((q: string, g: string, y: string) => {
    setQueryParam(q);
    setUrlGenreParam(g);
    setUrlYearParam(y);
    setGenre(g);
    setYear(y);
  }, []);

  const genres = [
    "All",
    "Action",
    "Adventure",
    "Animation",
    "Comedy",
    "Crime",
    "Documentary",
    "Drama",
    "Family",
    "Fantasy",
    "Horror",
    "Mystery",
    "Romance",
    "Sci-Fi",
    "Thriller",
    "War",
    "Western"
  ];
  
  const years = ["All", "2026", "2025", "2024", "2023", "2022", "2021", "2020", "2019", "2018", "2015", "2010"];
  const countries = [
    "All",
    "USA",
    "UK",
    "Japan",
    "South Korea",
    "France",
    "Germany",
    "India",
    "Canada"
  ];
  const networks = [
    "All",
    "Netflix",
    "Amazon",
    "Disney",
    "HBO Max",
    "Apple TV",
    "Hulu",
    "Paramount"
  ];
  const qualities = ["All", "Ultra HD", "HD", "CAM"];
  const mediaTypes = ["All", "Movies", "TV Series"];

  const hasActiveFilters = 
    mediaType !== "All" ||
    quality !== "All" || 
    genre !== "All" || 
    year !== "All" || 
    rating > 0 || 
    country !== "All" || 
    language !== "All" ||
    network !== "All" || 
    Boolean(queryParam);

  const handleResetFilters = () => {
    setMediaType("All");
    setQuality("All");
    setGenre("All");
    setYear("All");
    setRating(0);
    setCountry("All");
    setLanguage("All");
    setNetwork("All");
    if (queryParam || urlGenreParam !== "All" || urlYearParam !== "All") {
      router.push('/discover');
    }
  };

  useEffect(() => {
    const q = queryParam.trim();
    if (q.length < 2) {
      setRemoteSearchResults([]);
      return;
    }
    const cached = getCachedClientSearch(q);
    if (cached !== null) {
      setRemoteSearchResults(cached);
      return;
    }
    const controller = new AbortController();
    fetchCachedSearch(q, controller.signal)
      .then((results) => {
        if (!controller.signal.aborted) {
          setRemoteSearchResults(results);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [queryParam]);

  const catalog = useMemo(() => {
    const mergedMap = new Map<string, MediaItem>();
    const sourceList = isAuthoritativeCatalog
      ? customMedia || []
      : [...(initialMedia || []), ...(customMedia || [])];
    for (const item of sourceList) {
      if (item?.id && !isMediaRecentlyDeleted(item.id)) {
        mergedMap.set(item.id, item);
      }
    }
    if (queryParam && remoteSearchResults.length > 0) {
      for (const item of remoteSearchResults) {
        if (item?.id && !mergedMap.has(item.id) && !isMediaRecentlyDeleted(item.id)) {
          mergedMap.set(item.id, item);
        }
      }
    }
    return Array.from(mergedMap.values());
  }, [customMedia, initialMedia, isAuthoritativeCatalog, queryParam, remoteSearchResults]);

  const filteredMovies = useMemo(() => {
    return catalog
      .filter((item) => {
        if (item.status === "Draft") return false;
        // Type filter
        if (mediaType === "Movies" && item.type !== "MOVIE") return false;
        if (mediaType === "TV Series" && item.type === "MOVIE") return false;

        // Quality filter
        if (quality !== "All" && item.quality !== quality) return false;

        // Genre filter
        if (genre !== "All") {
          const itemGenres = item.genres && item.genres.length > 0 
            ? item.genres 
            : (item.genre ? item.genre.split(',').map(g => g.trim()) : []);
          if (!itemGenres.some(g => g.toLowerCase() === genre.toLowerCase())) return false;
        }

        // Year filter
        if (year !== "All" && String(item.year) !== year) return false;

        // Country filter
        if (country !== "All" && item.country !== country) return false;

        // Language filter
        if (!matchesLanguageFilter(item.language, language)) return false;

        // Network filter
        if (network !== "All" && item.network !== network) return false;

        // IMDb Rating filter
        if (parseFloat(String(item.rating) || "0") < rating) return false;
        
        // Search query filter
        if (queryParam) {
          const q = queryParam.toLowerCase();
          const titleMatch = item.title?.toLowerCase().includes(q);
          const descMatch = item.description?.toLowerCase().includes(q);
          if (!titleMatch && !descMatch) return false;
        }
        
        return true;
      })
      .sort(compareMediaByReleaseDateDesc);
  }, [mediaType, quality, genre, year, rating, country, language, network, catalog, queryParam]);

  // Reset page when any filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [mediaType, quality, genre, year, rating, country, language, network, queryParam]);

  const totalPages = Math.ceil(filteredMovies.length / itemsPerPage);
  const currentMovies = filteredMovies.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    if (pageNumber >= totalPages && hasMore && loadMore && !loadingMore) {
      loadMore();
    }
    const anchor = document.getElementById("discover-catalog-top");
    if (anchor) {
      anchor.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const selectClassName =
    "w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg px-3.5 py-2.5 text-xs sm:text-sm text-gray-200 font-medium hover:border-gray-600 focus:outline-none focus:border-red-600/60 appearance-none cursor-pointer transition-colors shadow-inner";

  const heroItems = useMemo(() => {
    return [...catalog]
      .filter((m) => m.heroUrl || m.bannerUrl || m.imageUrl)
      .slice(0, 5);
  }, [catalog]);

  const popularItems = useMemo(() => {
    return [...catalog]
      .sort((a, b) => parseFloat(String(b.rating) || "0") - parseFloat(String(a.rating) || "0"))
      .slice(0, 10);
  }, [catalog]);

  return (
    <div className="p-4 sm:p-6 md:p-10 max-w-[1600px] mx-auto w-full">
      <Suspense fallback={null}>
        <DiscoverUrlParamsSync onSync={handleUrlSync} />
      </Suspense>
      <SEO 
        title="Discover Free Movie Streaming Websites & Collections" 
        description="Explore the best free online movie streaming sites collections. MovieZen is one of the top free sites to watch movies, offering personalized recommendations."
        keywords={["free movie streaming websites", "free online movie streaming sites", "free sites to watch movies", "discover movies", "trending movies", "top rated tv series", "moviezen discover"]}
      />

      {/* 1. DISCOVER HERO CAROUSEL */}
      {!queryParam && heroItems.length > 0 && (
        <div className="mb-10">
          <DiscoverHero items={heroItems} onSelectMedia={onSelectMedia} />
        </div>
      )}

      {/* Search Header if active */}
      {queryParam && (
        <div className="mb-8 flex items-center justify-between flex-wrap gap-4 bg-[#1a1a1a]/60 border border-white/5 rounded-2xl p-6">
          <div>
            <span className="text-xs uppercase font-bold tracking-widest text-red-500">{t("discover.search_results", "Search Results")}</span>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
              "{queryParam}"
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              {filteredMovies.length} {t("discover.titles", "titles")}
            </p>
          </div>
          <button
            onClick={() => router.push('/discover')}
            className="px-4 py-2 bg-[#222222] hover:bg-[#333333] text-gray-300 hover:text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-2 border border-white/10"
          >
            <X className="w-4 h-4" /> {t("discover.clear_search", "Clear Search")}
          </button>
        </div>
      )}

      {/* 2. POPULAR OF THE WEEK (Shown on standard discover mode) */}
      <AdBannerSlot slot="header" className="mb-8" />

      {!queryParam && popularItems.length > 0 && (
        <div className="mb-10">
          <PopularOfWeek items={popularItems} />
        </div>
      )}

      {/* 3. UNIFIED INTERACTIVE FILTER BAR */}
      <div className="bg-[#141414] border border-[#262626] rounded-2xl p-4 sm:p-6 mb-10 shadow-2xl">
        <div className="flex items-center justify-between mb-5 pb-3 border-b border-white/5">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-red-500" aria-hidden="true" />
            <span className="text-sm font-black uppercase tracking-wider text-white">{t("discover.filter_explore", "Filter & Explore")}</span>
            <span className="text-xs text-gray-400 font-semibold">({filteredMovies.length} {t("discover.available", "Available")})</span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs text-red-400 hover:text-red-300 font-bold flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> {t("discover.reset_filters", "Reset Filters")}
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-4">
          {/* Type Filter */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-type" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase">
              {t("discover.type", "TYPE")}
            </label>
            <div className="relative">
              <select
                id="discover-type"
                aria-label="Filter by media type"
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value)}
                className={selectClassName}
              >
                {mediaTypes.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt === "All"
                      ? t("discover.all_label", "All")
                      : mt === "Movies"
                      ? t("discover.movies_label", "Movies")
                      : t("discover.tv_series_label", "TV Series")}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>

          {/* Quality Filter */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-quality" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase">
              {t("discover.quality", "QUALITY")}
            </label>
            <div className="relative">
              <select
                id="discover-quality"
                aria-label="Filter by video quality"
                value={quality}
                onChange={(e) => setQuality(e.target.value)}
                className={selectClassName}
              >
                {qualities.map((q) => (
                  <option key={q} value={q}>{q === "All" ? t("discover.all_qualities", "All Qualities") : q}</option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>

          {/* Genre Filter */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-genre" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase">
              {t("discover.genre", "GENRE")}
            </label>
            <div className="relative">
              <select
                id="discover-genre"
                aria-label="Filter by genre"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className={selectClassName}
              >
                {genres.map((g) => (
                  <option key={g} value={g}>{g === "All" ? t("discover.all_genres", "All Genres") : g}</option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>

          {/* Year Filter */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-year" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase">
              {t("discover.year", "BY YEAR")}
            </label>
            <div className="relative">
              <select
                id="discover-year"
                aria-label="Filter by release year"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className={selectClassName}
              >
                {years.map((y) => (
                  <option key={y} value={y}>{y === "All" ? t("discover.all_years", "All Years") : y}</option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>

          {/* IMDb Rating Slider */}
          <div className="flex flex-col gap-1.5 col-span-2 sm:col-span-1">
            <label htmlFor="discover-rating" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase flex justify-between">
              <span>{t("discover.rating", "IMDB RATING")}</span>
              <span className="text-yellow-400 font-bold">{rating > 0 ? `${rating}+` : t("discover.any", "Any")}</span>
            </label>
            <div className="h-[42px] flex items-center gap-3 bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg px-3">
              <input
                id="discover-rating"
                aria-label="Minimum IMDb rating"
                type="range"
                min="0"
                max="10"
                step="0.5"
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full accent-yellow-500 h-1.5 bg-[#2a2a2a] rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, #eab308 ${rating * 10}%, #2a2a2a ${rating * 10}%)`,
                }}
              />
            </div>
          </div>

          {/* Language Filter */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-language" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase">
              {t("discover.language", "LANGUAGE")}
            </label>
            <div className="relative">
              <select
                id="discover-language"
                aria-label="Filter by language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className={selectClassName}
              >
                <option value="All">{t("discover.all_languages", "All Languages")}</option>
                <optgroup label="Popular Languages">
                  {POPULAR_LANGUAGE_NAMES.map((lang) => (
                    <option key={`pop-${lang}`} value={lang}>{lang}</option>
                  ))}
                </optgroup>
                <optgroup label="All TMDB Languages (A–Z)">
                  {OTHER_TMDB_LANGUAGE_NAMES.map((lang) => (
                    <option key={`tmdb-${lang}`} value={lang}>{lang}</option>
                  ))}
                </optgroup>
                <option value="Other">Other</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>

          {/* Network Filter */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discover-network" className="text-[10px] font-bold text-gray-300 tracking-wider uppercase">
              {t("discover.network", "NETWORK")}
            </label>
            <div className="relative">
              <select
                id="discover-network"
                aria-label="Filter by streaming network"
                value={network}
                onChange={(e) => setNetwork(e.target.value)}
                className={selectClassName}
              >
                {networks.map((n) => (
                  <option key={n} value={n}>{n === "All" ? t("discover.all_networks", "All Networks") : n}</option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>

      {/* 4. DISCOVER CATALOG SECTION */}
      <div id="discover-catalog-top" className="scroll-mt-24 mb-6 flex items-center justify-between flex-wrap gap-4">
        <SectionHeader 
          title={
            queryParam 
              ? `${t("discover.search_results", "Search Results")}: "${queryParam}"`
              : genre !== "All"
              ? `${genre}`
              : mediaType !== "All"
              ? (mediaType === "Movies" ? t("discover.movies_label", "Movies") : t("discover.tv_series_label", "TV Series"))
              : t("discover.title", "Explore Catalog")
          } 
        />
        <div className="text-xs text-gray-300 font-medium">
          {t("discover.showing", "Showing")} <span className="text-white font-bold">{currentMovies.length}</span> {t("discover.of", "of")} <span className="text-white font-bold">{filteredMovies.length}</span> {t("discover.titles", "titles")}
        </div>
      </div>

      {/* 5. MEDIA GRID */}
      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 sm:gap-4">
        {currentMovies.length > 0 ? (
          currentMovies.map((movie) => (
            <MovieCard
              key={movie.id}
              item={movie}
              onClick={() => onSelectMedia(movie)}
            />
          ))
        ) : (
          <div className="col-span-full flex flex-col items-center justify-center py-24 text-center px-4 bg-[#141414] rounded-2xl border border-white/5 my-4">
            <Filter className="w-12 h-12 text-gray-400 mb-4 stroke-1" aria-hidden="true" />
            <h3 className="text-lg font-bold text-white mb-2">{t("discover.no_movies", "No matching movies or series found")}</h3>
            <p className="text-sm text-gray-300 max-w-md mb-6">
              {t("discover.no_movies_desc", "We couldn't find any titles that match your active filter selections. Try broadening your criteria or resetting filters.")}
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-6 py-2.5 bg-red-700 hover:bg-red-600 text-white rounded-lg font-bold text-xs uppercase tracking-wider transition-colors shadow-lg shadow-red-600/20"
            >
              {t("discover.reset_all_filters", "Reset All Filters")}
            </button>
          </div>
        )}
      </div>

      {/* 6. NUMBERED PAGINATION */}
      <AdBannerSlot slot="inFeed" className="mt-10 mb-2" />

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={filteredMovies.length}
        itemsPerPage={itemsPerPage}
        onPageChange={paginate}
      />

      {hasMore && loadMore && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="px-6 py-3 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] text-white font-bold text-xs sm:text-sm transition-colors flex items-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {loadingMore && <Loader2 className="w-4 h-4 animate-spin text-red-500" />}
            {loadingMore ? t("discover.loading_more", "Loading more titles...") : t("discover.load_more", "Load More Titles")}
          </button>
        </div>
      )}

    </div>
  );
}

'use client';

import { ChevronDown, Loader2 } from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import dynamic from "next/dynamic";
import SectionHeader from "../components/SectionHeader";
import MovieCard from "../components/MovieCard";
import Pagination from "../components/Pagination";
import { MediaItem } from "../types";
import { useTranslation } from "react-i18next";
import PageSearchBar from "../components/PageSearchBar";
import SEO from "../components/SEO";
import { compareMediaByReleaseDateDesc, isMediaRecentlyDeleted } from "../supabase";
import {
  POPULAR_LANGUAGE_NAMES,
  OTHER_TMDB_LANGUAGE_NAMES,
  matchesLanguageFilter,
} from "../lib/tmdb-languages";

const HeroCarousel = dynamic(() => import("../components/HeroCarousel"), {
  loading: () => <div className="w-full h-[280px] sm:h-[360px] rounded-xl bg-[#1a1a1a] border border-white/5 animate-pulse" />,
});
const AdBannerSlot = dynamic(() => import("../components/AdBannerSlot"), { ssr: false });

interface TvSeriesViewProps {
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
  initialMedia?: MediaItem[];
  hasMore?: boolean;
  loadMore?: () => void;
  loadingMore?: boolean;
  isAuthoritativeCatalog?: boolean;
}

export default function TvSeriesView({
  onSelectMedia,
  customMedia = [],
  initialMedia = [],
  hasMore,
  loadMore,
  loadingMore,
  isAuthoritativeCatalog = false,
}: TvSeriesViewProps) {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState("");
  const [quality, setQuality] = useState("All");
  const [genre, setGenre] = useState("All");
  const [year, setYear] = useState("All");
  const [rating, setRating] = useState(0);
  const [country, setCountry] = useState("All");
  const [language, setLanguage] = useState("All");
  const [network, setNetwork] = useState("All");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 32;

  const genres = [
    "All",
    "Action",
    "Comedy",
    "Drama",
    "Romance",
    "Sci-Fi",
    "Horror",
    "Thriller",
  ];
  const years = ["All", "2026", "2025", "2024", "2019", "2005"];
  const countries = [
    "All",
    "USA",
    "UK",
    "Japan",
    "France",
    "Germany",
    "South Korea",
  ];
  const networks = [
    "All",
    "Netflix",
    "Amazon",
    "Disney",
    "HBO Max",
    "Apple TV",
    "Hulu",
  ];
  const qualities = ["All", "HD", "CAM"];

  const catalog = useMemo(() => {
    const map = new Map<string, MediaItem>();
    const sourceList = isAuthoritativeCatalog
      ? customMedia || []
      : [...(initialMedia || []), ...(customMedia || [])];
    for (const item of sourceList) {
      if (item?.id && !isMediaRecentlyDeleted(item.id)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values());
  }, [customMedia, initialMedia, isAuthoritativeCatalog]);
  const combined = useMemo(
    () => catalog.filter((m) => m.type === "TV" && m.status !== "Draft"),
    [catalog]
  );

  const filteredTv = useMemo(() => {
    return combined
      .filter((tv) => {
        if (searchTerm && !tv.title.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        if (quality !== "All" && tv.quality !== quality) return false;
        if (genre !== "All") {
          const itemGenres = tv.genres && tv.genres.length > 0 
            ? tv.genres 
            : (tv.genre ? tv.genre.split(',').map(g => g.trim()) : []);
          if (!itemGenres.includes(genre)) return false;
        }
        if (year !== "All" && tv.year !== year) return false;
        if (country !== "All" && tv.country !== country) return false;
        if (!matchesLanguageFilter(tv.language, language)) return false;
        if (network !== "All" && tv.network !== network) return false;
        if (parseFloat(tv.rating as string) < rating) return false;
        return true;
      })
      .sort(compareMediaByReleaseDateDesc);
  }, [combined, searchTerm, quality, genre, year, rating, country, language, network]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, quality, genre, year, rating, country, language, network]);

  const totalPages = Math.ceil(filteredTv.length / itemsPerPage);
  const currentTv = filteredTv.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    if (pageNumber >= totalPages && hasMore && loadMore && !loadingMore) {
      loadMore();
    }
    const anchor = document.getElementById("tv-catalog-top");
    if (anchor) {
      anchor.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const selectClassName =
    "w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-md px-4 py-2.5 text-sm text-gray-300 font-medium hover:bg-[#1a1a1a] focus:outline-none appearance-none cursor-pointer";

  // Use featured/trending for hero slider, fallback to top 10
  let heroItems = combined.filter((m) => m.featured || m.trending);
  if (heroItems.length < 4) {
    const additional = combined.filter(m => !heroItems.includes(m)).slice(0, 10 - heroItems.length);
    heroItems = [...heroItems, ...additional];
  } else {
    heroItems = heroItems.slice(0, 10);
  }

  const carouselItems = heroItems.map((item) => ({
    ...item,
    heroUrl: item.bannerUrl || item.imageUrl,
  }));

  const leftItems = carouselItems.filter((_, i) => i % 2 === 0);
  const rightItems = carouselItems.filter((_, i) => i % 2 === 1);

  return (
    <div className="p-6 md:p-10 max-w-[1600px] mx-auto w-full flex-grow">
      <SEO 
        title="Best Free TV & Free Movie Streaming Websites" 
        description="Looking for free online movie streaming sites and TV shows? MovieZen is among the leading free sites to watch movies and TV series in HD."
        keywords={["free movie streaming websites", "free online movie streaming sites", "free sites to watch movies", "watch tv shows online", "free tv series", "fmovies tv", "123movies tv"]}
      />
      <div className="mb-6">
        <PageSearchBar 
          onSelectMedia={onSelectMedia} 
          placeholder={t("nav.search", "Search for TV shows...")}
          defaultLocalSearch={setSearchTerm}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8 mb-8 md:mb-12">
        {leftItems.length > 0 && (
          <div className="block flex flex-col">
            <HeroCarousel items={leftItems} onSelectMedia={onSelectMedia} interval={7000} />
          </div>
        )}
        {rightItems.length > 0 && (
          <div className="block flex flex-col">
            <HeroCarousel items={rightItems} onSelectMedia={onSelectMedia} interval={8500} />
          </div>
        )}
      </div>

      <AdBannerSlot slot="header" className="mb-8" />

      <div id="tv-catalog-top" className="scroll-mt-24 mb-6 flex items-center justify-between flex-wrap gap-4">
        <SectionHeader title={t("tv.latest", "Latest TV Series")} />
        <div className="text-xs text-gray-300 font-medium">
          {t("discover.showing", "Showing")} <span className="text-white font-bold">{currentTv.length}</span> {t("discover.of", "of")} <span className="text-white font-bold">{filteredTv.length}</span> {t("discover.titles", "titles")}
        </div>
      </div>

      <div className="flex flex-wrap gap-6 mb-10 pb-6 border-b border-[#2a2a2a]">
        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="tv-quality" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.quality", "QUALITY")}
          </label>
          <div className="relative">
            <select
              id="tv-quality"
              aria-label="Filter by quality"
              value={quality}
              onChange={(e) => setQuality(e.target.value)}
              className={selectClassName}
            >
              {qualities.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="tv-genre" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.genre", "GENRE")}
          </label>
          <div className="relative">
            <select
              id="tv-genre"
              aria-label="Filter by genre"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className={selectClassName}
            >
              {genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="tv-year" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.year", "BY YEAR")}
          </label>
          <div className="relative">
            <select
              id="tv-year"
              aria-label="Filter by year"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={selectClassName}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="tv-rating" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.rating", "IMDB RATING")}
          </label>
          <div className="h-[42px] flex items-center gap-4 bg-transparent px-2">
            <input
              id="tv-rating"
              aria-label="Minimum IMDb rating"
              type="range"
              min="0"
              max="10"
              step="1"
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              className="w-full accent-yellow-500 h-1 bg-[#222222] rounded-full appearance-none cursor-pointer"
              style={{
                background: `linear-gradient(to right, #eab308 ${rating * 10}%, #2a2a2a ${rating * 10}%)`,
              }}
            />
            <span className="text-sm font-bold text-yellow-400 w-6">
              {rating}+
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="tv-country" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.country", "COUNTRY")}
          </label>
          <div className="relative">
            <select
              id="tv-country"
              aria-label="Filter by country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className={selectClassName}
            >
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[160px] flex-1 max-w-[220px]">
          <label htmlFor="tv-language" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.language", "LANGUAGE")}
          </label>
          <div className="relative">
            <select
              id="tv-language"
              aria-label="Filter by language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={selectClassName}
            >
              <option value="All">{t("discover.all_languages", "All Languages")}</option>
              <optgroup label="Popular Languages">
                {POPULAR_LANGUAGE_NAMES.map((lang) => (
                  <option key={`pop-${lang}`} value={lang}>
                    {lang}
                  </option>
                ))}
              </optgroup>
              <optgroup label="All TMDB Languages (A–Z)">
                {OTHER_TMDB_LANGUAGE_NAMES.map((lang) => (
                  <option key={`tmdb-${lang}`} value={lang}>
                    {lang}
                  </option>
                ))}
              </optgroup>
              <option value="Other">Other</option>
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="tv-network" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.network", "NETWORK")}
          </label>
          <div className="relative">
            <select
              id="tv-network"
              aria-label="Filter by network"
              value={network}
              onChange={(e) => setNetwork(e.target.value)}
              className={selectClassName}
            >
              {networks.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-6 sm:gap-x-4 sm:gap-y-7">
        {currentTv.length > 0 ? (
          currentTv.map((tv) => (
            <MovieCard
              key={tv.id}
              item={tv}
              onClick={() => onSelectMedia(tv)}
            />
          ))
        ) : (
          <div className="col-span-full flex justify-center py-20 text-gray-400">
            {t("tv.no_match", "No TV series match the selected filters.")}
          </div>
        )}
      </div>

      <AdBannerSlot slot="inFeed" className="mt-10 mb-2" />

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={filteredTv.length}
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
            {loadingMore ? t("discover.loading_more", "Loading more titles...") : t("tv.load_more", "Load More TV Shows")}
          </button>
        </div>
      )}

    </div>
  );
}

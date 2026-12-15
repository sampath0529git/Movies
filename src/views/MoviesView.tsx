'use client';

import SectionHeader from "../components/SectionHeader";
import MovieCard from "../components/MovieCard";
import Pagination from "../components/Pagination";
import { MediaItem } from "../types";
import { useState, useMemo, useEffect } from "react";
import dynamic from "next/dynamic";
import { useTranslation } from "react-i18next";
import PageSearchBar from "../components/PageSearchBar";
import { ChevronDown, Loader2 } from "lucide-react";
import SEO from "../components/SEO";
import { compareMediaByReleaseDateDesc, isMediaRecentlyDeleted } from "../supabase";
import {
  POPULAR_LANGUAGE_NAMES,
  OTHER_TMDB_LANGUAGE_NAMES,
  matchesLanguageFilter,
} from "../lib/tmdb-languages";

const AdBannerSlot = dynamic(() => import("../components/AdBannerSlot"), { ssr: false });

interface MoviesViewProps {
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
  initialMedia?: MediaItem[];
  hasMore?: boolean;
  loadMore?: () => void;
  loadingMore?: boolean;
  isAuthoritativeCatalog?: boolean;
}

const genres = [

  "All", "Action", "Comedy", "Drama", "Romance", "Sci-Fi", "Horror", "Thriller"
];
const qualities = ["All", "HD", "CAM"];
const sortOptions = ["Release Date", "Title", "Rating", "Year"];
const QUICK_MOVIE_LANGUAGES = [
  "All",
  "English",
  "Hindi",
  "Korean",
  "Chinese",
  "Cantonese",
  "Japanese",
  "Thai",
  "Telugu",
  "Tamil",
  "Kannada",
  "Malayalam",
  "Sinhala",
  "Spanish",
  "French",
  "German",
];

const selectClassName = "w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded-md px-4 py-2.5 text-sm text-gray-200 font-medium hover:bg-[#1a1a1a] focus:outline-none appearance-none cursor-pointer";

export default function MoviesView({
  onSelectMedia,
  customMedia = [],
  initialMedia = [],
  hasMore,
  loadMore,
  loadingMore,
  isAuthoritativeCatalog = false,
}: MoviesViewProps) {
  const { t } = useTranslation();
  const [searchTerm, setSearchTerm] = useState("");
  const [genre, setGenre] = useState("All");
  const [quality, setQuality] = useState("All");
  const [sortBy, setSortBy] = useState("Release Date");
  const [language, setLanguage] = useState("All");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 32;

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
  const combinedMovies = useMemo(
    () => catalog.filter((m) => m.type === "MOVIE" && m.status !== "Draft"),
    [catalog]
  );
  
  const filteredMovies = useMemo(() => {
    let result = combinedMovies.filter(m => 
      m.title.toLowerCase().includes(searchTerm.toLowerCase())
    );

    if (genre !== "All") {
      result = result.filter(m => {
        const itemGenres = m.genres && m.genres.length > 0 
          ? m.genres 
          : (m.genre ? m.genre.split(',').map(g => g.trim()) : []);
        return itemGenres.includes(genre);
      });
    }
    if (quality !== "All") {
      result = result.filter(m => m.quality === quality);
    }
    if (language !== "All") {
      result = result.filter(m => matchesLanguageFilter(m.language, language));
    }

    if (sortBy === "Title") {
      result.sort((a, b) => a.title.localeCompare(b.title));
    } else if (sortBy === "Rating") {
      result.sort((a, b) => parseFloat(String(b.rating || "0")) - parseFloat(String(a.rating || "0")));
    } else {
      result.sort(compareMediaByReleaseDateDesc);
    }

    return result;
  }, [combinedMovies, searchTerm, genre, quality, language, sortBy]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, genre, quality, sortBy, language]);

  const totalPages = Math.ceil(filteredMovies.length / itemsPerPage);
  const currentMovies = filteredMovies.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    if (pageNumber >= totalPages && hasMore && loadMore && !loadingMore) {
      loadMore();
    }
    const anchor = document.getElementById("movies-catalog-top");
    if (anchor) {
      anchor.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="p-6 md:p-10 max-w-[1600px] mx-auto w-full flex-grow">
      <SEO 
        title="Top Free Movie Streaming Websites - Watch HD Movies" 
        description="Discover the best free online movie streaming sites to watch HD movies. MovieZen is one of the top free sites to watch movies without any registration."
        keywords={["free movie streaming websites", "free online movie streaming sites", "free sites to watch movies", "watch free movies", "123movies", "fmovies", "moviezen movies"]}
      />
      
      <div className="mb-6">
        <PageSearchBar 
          onSelectMedia={onSelectMedia} 
          placeholder={t("nav.search", "Search for movies...")}
          defaultLocalSearch={setSearchTerm}
        />
      </div>

      <AdBannerSlot slot="header" className="mb-8" />

      <div className="flex flex-wrap gap-4 md:gap-6 mb-10 pb-6 border-b border-[#2a2a2a]">
        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="genre-select" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.genre", "GENRE")}
          </label>
          <div className="relative">
            <select
              id="genre-select"
              aria-label={t("discover.genre", "GENRE")}
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className={selectClassName}
            >
              {genres.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="quality-select" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.quality", "QUALITY")}
          </label>
          <div className="relative">
            <select
              id="quality-select"
              aria-label={t("discover.quality", "QUALITY")}
              value={quality}
              onChange={(e) => setQuality(e.target.value)}
              className={selectClassName}
            >
              {qualities.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[160px] flex-1 max-w-[220px]">
          <label htmlFor="language-select" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.language", "LANGUAGE")}
          </label>
          <div className="relative">
            <select
              id="language-select"
              aria-label={t("discover.language", "LANGUAGE")}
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
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-2 min-w-[140px] flex-1 max-w-[200px]">
          <label htmlFor="sort-select" className="text-[11px] font-bold text-gray-300 tracking-wider uppercase">
            {t("discover.sort", "SORT BY")}
          </label>
          <div className="relative">
            <select
              id="sort-select"
              aria-label={t("discover.sort", "SORT BY")}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className={selectClassName}
            >
              {sortOptions.map((s) => (
                <option key={s} value={s}>
                  {s === "Release Date"
                    ? t("movies.sort_release_date", s)
                    : s === "Title"
                    ? t("movies.sort_title", s)
                    : s === "Rating"
                    ? t("movies.sort_rating", s)
                    : s === "Year"
                    ? t("movies.sort_year", s)
                    : s}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          </div>
        </div>
      </div>

      <div className="flex gap-3 overflow-x-auto scrollbar-hide mb-8 pb-2 mt-4 snap-x">
        {(language !== "All" && !QUICK_MOVIE_LANGUAGES.includes(language)
          ? ["All", language, ...QUICK_MOVIE_LANGUAGES.slice(1)]
          : QUICK_MOVIE_LANGUAGES
        ).map((lang) => (
          <button
            type="button"
            key={lang}
            onClick={() => setLanguage(lang)}
            className={`px-5 py-2 rounded-full font-bold text-sm whitespace-nowrap transition-colors snap-start flex-shrink-0 ${
              language === lang
                ? "bg-[#e50914] text-white shadow-[0_0_15px_rgba(229,9,20,0.4)]"
                : "bg-[#1a1a1a] text-gray-300 hover:bg-[#222222] hover:text-white"
            }`}
          >
            {lang}
          </button>
        ))}
      </div>

      <div id="movies-catalog-top" className="scroll-mt-24 mb-6 flex items-center justify-between flex-wrap gap-4">
        <SectionHeader title={t("movies.latest", "Latest Movies")} />
        <div className="text-xs text-gray-300 font-medium">
          {t("discover.showing", "Showing")} <span className="text-white font-bold">{currentMovies.length}</span> {t("discover.of", "of")} <span className="text-white font-bold">{filteredMovies.length}</span> {t("discover.titles", "titles")}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-x-3 gap-y-6 sm:gap-x-4 sm:gap-y-7" role="list" aria-label="Movies list">
        {currentMovies.length > 0 ? (
          currentMovies.map((movie) => (
            <div key={movie.id} role="listitem">
              <MovieCard
                item={movie}
                onClick={() => onSelectMedia(movie)}
              />
            </div>
          ))
        ) : (
          <div className="col-span-full flex justify-center py-20 text-gray-400" role="status" aria-live="polite">
            {t("movies.no_match", "No movies match the selected filters.")}
          </div>
        )}
      </div>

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
            {loadingMore ? t("discover.loading_more", "Loading more titles...") : t("movies.load_more", "Load More Movies")}
          </button>
        </div>
      )}

    </div>
  );
}

'use client';

import React, { useState, useMemo } from "react";
import { 
  Bookmark, 
  Trash2, 
  Search, 
  Filter, 
  Play, 
  Film, 
  Tv, 
  Sparkles, 
  ArrowUpDown, 
  SlidersHorizontal,
  X,
  LogIn,
  CheckCircle2
} from "lucide-react";
import { MediaItem } from "../types";
import { useWatchlist } from "../services/watchlist";
import { useAuth } from "../supabase";
import { useRouter } from "next/navigation";
import MovieCard from "../components/MovieCard";
import Pagination from "../components/Pagination";
import SEO from "../components/SEO";
import { toast } from "react-hot-toast";

interface WatchlistViewProps {
  onSelectMedia: (item: MediaItem) => void;
  onLoginClick: () => void;
}

export default function WatchlistView({ onSelectMedia, onLoginClick }: WatchlistViewProps) {
  const { user } = useAuth();
  const { watchlist, loading, removeFromWatchlist, clearWatchlist } = useWatchlist(user);
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<"all" | "movie" | "tv">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "rating" | "year" | "title">("recent");
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 32;

  // Filter items
  const filteredItems = useMemo(() => {
    let result = [...watchlist];

    // Filter by type
    if (activeTab === "movie") {
      result = result.filter((item) => item.type?.toUpperCase() === "MOVIE");
    } else if (activeTab === "tv") {
      result = result.filter((item) => item.type?.toUpperCase() === "TV");
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (item) =>
          item.title?.toLowerCase().includes(q) ||
          item.genre?.toLowerCase().includes(q) ||
          item.year?.includes(q)
      );
    }

    // Sort items
    result.sort((a, b) => {
      if (sortBy === "rating") {
        const ratingA = parseFloat(a.rating) || 0;
        const ratingB = parseFloat(b.rating) || 0;
        return ratingB - ratingA;
      }
      if (sortBy === "year") {
        const yearA = parseInt(a.year, 10) || 0;
        const yearB = parseInt(b.year, 10) || 0;
        return yearB - yearA;
      }
      if (sortBy === "title") {
        return (a.title || "").localeCompare(b.title || "");
      }
      // 'recent' maintains insertion order (latest first)
      return 0;
    });

    return result;
  }, [watchlist, activeTab, searchQuery, sortBy]);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchQuery, sortBy]);

  const totalPages = Math.ceil(filteredItems.length / itemsPerPage);

  React.useEffect(() => {
    if (totalPages > 0 && currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const displayedItems = useMemo(
    () => filteredItems.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filteredItems, currentPage]
  );

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    const anchor = document.getElementById("watchlist-catalog-top");
    if (anchor) {
      anchor.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const movieCount = useMemo(
    () => watchlist.filter((i) => i.type?.toUpperCase() === "MOVIE").length,
    [watchlist]
  );
  const tvCount = useMemo(
    () => watchlist.filter((i) => i.type?.toUpperCase() === "TV").length,
    [watchlist]
  );

  const handleRemove = async (e: React.MouseEvent, itemId: string, itemTitle: string) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await removeFromWatchlist(itemId);
      toast.success(`Removed "${itemTitle}" from My List`);
    } catch (_) {
      toast.error("Failed to remove item");
    }
  };

  const handleClearAll = async () => {
    try {
      await clearWatchlist();
      setShowClearConfirm(false);
      toast.success("Watchlist cleared");
    } catch (_) {
      toast.error("Failed to clear watchlist");
    }
  };

  return (
    <div className="flex-grow w-full max-w-[1600px] mx-auto px-4 sm:px-6 md:px-10 py-8 md:py-12 animate-in fade-in duration-300">
      <SEO 
        title="My List - Personal Saved Movies & TV Shows | MovieZen"
        description="Access and organize your personal MovieZen watchlist. Resume your favorite movies, track ongoing TV shows, and stream anytime."
      />

      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-red-950/40 via-[#181818] to-[#121212] border border-white/10 p-6 md:p-10 mb-8 shadow-2xl">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-red-600/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 md:w-16 md:h-16 rounded-xl bg-gradient-to-br from-red-600 to-red-800 flex items-center justify-center shadow-[0_8px_20px_rgba(220,38,38,0.35)] shrink-0">
              <Bookmark className="w-6 h-6 md:w-8 md:h-8 text-white fill-white/20" />
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl md:text-4xl font-extrabold text-white tracking-tight">
                  My List
                </h1>
                <span className="px-2.5 py-0.5 text-xs md:text-sm font-semibold rounded-full bg-red-600/20 text-red-400 border border-red-500/30">
                  {watchlist.length} {watchlist.length === 1 ? "Title" : "Titles"} Saved
                </span>
              </div>
              <p className="text-sm md:text-base text-gray-400 mt-1.5 max-w-2xl">
                Your personalized library of handpicked movies and series. Tap any poster to watch instantly.
              </p>
            </div>
          </div>

          {/* User Status / Quick Actions */}
          <div className="flex items-center gap-3 shrink-0">
            {!user ? (
              <button
                onClick={onLoginClick}
                className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg transition-all flex items-center gap-2 shadow-lg shadow-red-900/30 text-sm hover:scale-105"
              >
                <LogIn className="w-4 h-4" /> Sign In to Sync
              </button>
            ) : watchlist.length > 0 ? (
              <button
                onClick={() => setShowClearConfirm(true)}
                className="px-3.5 py-2 bg-[#222222] hover:bg-red-900/30 border border-white/10 hover:border-red-500/40 text-gray-300 hover:text-red-400 rounded-lg text-xs md:text-sm font-medium transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" /> Clear All
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="bg-[#1c1c1c] border border-white/10 rounded-xl p-6 max-w-sm w-full shadow-2xl">
            <h3 className="text-lg font-bold text-white mb-2">Clear Your Watchlist?</h3>
            <p className="text-sm text-gray-400 mb-6">
              This will remove all {watchlist.length} saved titles from your personal list. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-2 rounded-lg bg-[#2a2a2a] hover:bg-[#333333] text-gray-300 text-sm font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleClearAll}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors"
              >
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Controls Bar: Filters, Search & Sort */}
      {watchlist.length > 0 && (
        <div id="watchlist-catalog-top" className="scroll-mt-24 flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 bg-[#181818]/60 backdrop-blur-md p-3 sm:p-4 rounded-xl border border-white/5">
          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => setActiveTab("all")}
              className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                activeTab === "all"
                  ? "bg-red-600 text-white shadow-md shadow-red-900/40"
                  : "bg-[#222222] text-gray-400 hover:text-white hover:bg-[#2a2a2a]"
              }`}
            >
              All ({watchlist.length})
            </button>
            <button
              onClick={() => setActiveTab("movie")}
              className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === "movie"
                  ? "bg-red-600 text-white shadow-md shadow-red-900/40"
                  : "bg-[#222222] text-gray-400 hover:text-white hover:bg-[#2a2a2a]"
              }`}
            >
              <Film className="w-3.5 h-3.5" /> Movies ({movieCount})
            </button>
            <button
              onClick={() => setActiveTab("tv")}
              className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 ${
                activeTab === "tv"
                  ? "bg-red-600 text-white shadow-md shadow-red-900/40"
                  : "bg-[#222222] text-gray-400 hover:text-white hover:bg-[#2a2a2a]"
              }`}
            >
              <Tv className="w-3.5 h-3.5" /> Shows ({tvCount})
            </button>
          </div>

          {/* Search within List & Sort */}
          <div className="flex items-center gap-2 sm:gap-3 flex-1 md:max-w-md justify-end">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search saved titles..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-[#121212] border border-white/10 rounded-lg pl-9 pr-8 py-1.5 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:border-red-500 transition-colors"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <ArrowUpDown className="w-4 h-4 text-gray-400 hidden sm:block" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-[#121212] border border-white/10 text-gray-300 text-xs sm:text-sm rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-red-500 cursor-pointer"
              >
                <option value="recent">Recently Added</option>
                <option value="rating">Highest Rating</option>
                <option value="year">Release Year</option>
                <option value="title">Alphabetical (A-Z)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {loading ? (
        <div className="flex flex-col items-center justify-center min-h-[40vh]">
          <div className="w-10 h-10 border-3 border-red-600 border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-gray-400 text-sm">Loading your personal watchlist...</p>
        </div>
      ) : watchlist.length === 0 ? (
        /* Empty Watchlist State */
        <div className="flex flex-col items-center justify-center min-h-[45vh] text-center px-4 py-12 bg-[#161616]/40 border border-white/5 rounded-2xl">
          <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-red-900/30 via-red-600/20 to-transparent flex items-center justify-center mb-6 border border-red-500/20 shadow-inner">
            <Bookmark className="w-9 h-9 text-red-500" />
          </div>
          <h2 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight mb-2">
            Your Watchlist is Empty
          </h2>
          <p className="text-gray-400 text-sm md:text-base max-w-md mb-8">
            Don't lose track of what you want to watch. Tap the{" "}
            <span className="text-white font-bold inline-flex items-center gap-1 mx-1 px-1.5 py-0.5 bg-[#252525] rounded text-xs">
              + Bookmark
            </span>{" "}
            button on any movie or TV series card to save it right here.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <button
              onClick={() => router.push("/movies")}
              className="px-6 py-2.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg transition-all shadow-lg shadow-red-900/30 text-sm hover:scale-105 flex items-center gap-2"
            >
              <Film className="w-4 h-4" /> Browse Movies
            </button>
            <button
              onClick={() => router.push("/tv-series")}
              className="px-6 py-2.5 bg-[#242424] hover:bg-[#303030] text-gray-200 hover:text-white font-semibold rounded-lg border border-white/10 transition-all text-sm hover:scale-105 flex items-center gap-2"
            >
              <Tv className="w-4 h-4" /> Explore TV Series
            </button>
            {!user && (
              <button
                onClick={onLoginClick}
                className="px-6 py-2.5 bg-transparent hover:bg-white/5 text-gray-300 hover:text-white font-semibold rounded-lg border border-white/20 transition-all text-sm flex items-center gap-2"
              >
                <LogIn className="w-4 h-4" /> Sign In
              </button>
            )}
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        /* Filter / Search Returned 0 Items */
        <div className="flex flex-col items-center justify-center min-h-[30vh] text-center px-4 py-8 bg-[#161616]/40 border border-white/5 rounded-2xl">
          <Search className="w-12 h-12 text-gray-500 mb-3" />
          <h3 className="text-lg font-bold text-white mb-1">No matching saved titles found</h3>
          <p className="text-sm text-gray-400 mb-4 max-w-sm">
            We couldn't find any titles in your watchlist matching "{searchQuery}".
          </p>
          <button
            onClick={() => {
              setSearchQuery("");
              setActiveTab("all");
            }}
            className="px-4 py-2 bg-[#2a2a2a] hover:bg-[#333333] text-white rounded-lg text-xs font-semibold transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        /* Grid of Watchlist Items */
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 sm:gap-4">
            {displayedItems.map((item) => (
              <div key={item.id} className="relative group">
                <MovieCard 
                  item={item} 
                  onClick={() => onSelectMedia(item)} 
                />
                {/* Quick Remove Overlay button */}
                <button
                  type="button"
                  onClick={(e) => handleRemove(e, item.id, item.title)}
                  title="Remove from My List"
                  aria-label={`Remove ${item.title} from My List`}
                  className="absolute top-2 left-2 z-30 p-1.5 rounded-md bg-black/80 hover:bg-red-700 text-gray-300 hover:text-white border border-white/20 transition-all opacity-0 group-hover:opacity-100 shadow-lg backdrop-blur-sm cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredItems.length}
            itemsPerPage={itemsPerPage}
            onPageChange={paginate}
          />
        </>
      )}
    </div>
  );
}

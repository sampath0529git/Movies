'use client';

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Search, Star, X, Film } from "lucide-react";
import { MediaItem } from "../types";
import { useTranslation } from "react-i18next";
import { optimizeImageUrl } from "../utils/image";
import ResilientImage from "./ResilientImage";
import { fetchCachedSearch, getCachedClientSearch } from "../lib/client-search";

interface PageSearchBarProps {
  onSelectMedia: (item: MediaItem) => void;
  placeholder?: string;
  defaultLocalSearch?: (query: string) => void;
  className?: string;
}

const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default function PageSearchBar({ onSelectMedia, placeholder, defaultLocalSearch, className }: PageSearchBarProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [apiResults, setApiResults] = useState<MediaItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (defaultLocalSearch) {
      defaultLocalSearch(searchQuery);
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery, defaultLocalSearch]);

  useEffect(() => {
    const q = debouncedQuery.trim();
    if (q.length >= 2) {
      const cached = getCachedClientSearch(q);
      if (cached !== null) {
        setApiResults(cached);
        setIsSearchOpen(true);
        setIsSearching(false);
        return;
      }

      const controller = new AbortController();
      setIsSearching(true);
      fetchCachedSearch(q, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) {
            setApiResults(results);
            setIsSearchOpen(true);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setIsSearching(false);
        });
      return () => controller.abort();
    } else {
      setApiResults([]);
      setIsSearching(false);
    }
  }, [debouncedQuery]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    setIsSearchOpen(false);
    router.push(`/discover?q=${encodeURIComponent(q)}`);
  };

  const HighlightMatch = ({ text, highlight }: { text: string; highlight: string }) => {
    if (!highlight.trim() || highlight.trim().length < 2) return <span>{text}</span>;
    try {
      const regex = new RegExp(`(${escapeRegex(highlight.trim())})`, "gi");
      const parts = text.split(regex);
      return (
        <span>
          {parts.map((part, i) =>
            regex.test(part) ? (
              <span key={i} className="text-red-400 font-bold bg-red-950/40 rounded px-0.5">
                {part}
              </span>
            ) : (
              <span key={i}>{part}</span>
            )
          )}
        </span>
      );
    } catch {
      return <span>{text}</span>;
    }
  };

  return (
    <div className={className || "w-full relative mb-6 md:hidden"} ref={searchRef}>
      <form
        onSubmit={handleSubmit}
        className={`flex items-center bg-[#18181b] border rounded-full pl-4 pr-1.5 py-1 focus-within:border-red-500/70 focus-within:ring-2 focus-within:ring-red-600/20 transition-all ${
          isSearchOpen && searchQuery.trim().length >= 2 ? "border-zinc-500" : "border-[#2e2e32]"
        }`}
      >
        <Search className="w-4 h-4 text-gray-400 shrink-0 mr-2" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          enterKeyHint="search"
          aria-label={placeholder || t("nav.search", "Search...")}
          placeholder={placeholder || t("nav.search", "Search...")}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => {
            if (searchQuery.trim().length >= 2) setIsSearchOpen(true);
          }}
          className="flex-1 min-w-0 bg-transparent text-white placeholder-gray-400 py-2 text-sm focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setSearchQuery("");
              setIsSearchOpen(false);
              defaultLocalSearch?.("");
              inputRef.current?.focus();
            }}
            className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-white/10 transition-colors mr-1 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="submit"
          aria-label={t("home.search_button", "Search")}
          className="bg-red-600 hover:bg-red-500 active:scale-95 text-white rounded-full min-h-[38px] px-3.5 py-1.5 flex items-center gap-1.5 text-xs font-bold transition-all shrink-0 cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t("home.search_button", "Search")}</span>
        </button>
      </form>

      {isSearchOpen && searchQuery.trim().length >= 2 && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-[#161618] border border-[#2e2e32] rounded-xl shadow-2xl overflow-hidden z-50">
          <div className="p-4 max-h-[60vh] overflow-y-auto custom-scrollbar">
            <h3 className="text-gray-300 text-xs font-bold uppercase tracking-wider mb-4">
              Search Results
            </h3>
            {isSearching ? (
              <div className="text-center py-8 text-gray-300 text-sm flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-red-600 border-t-transparent rounded-full animate-spin"></div>
                Searching...
              </div>
            ) : apiResults.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {apiResults.map((item) => (
                  <div
                    key={item.id}
                    className="group cursor-pointer flex flex-col gap-2 p-2 rounded-lg transition-colors hover:bg-[#222222] border border-transparent"
                    onClick={() => {
                      onSelectMedia(item);
                      setIsSearchOpen(false);
                      setSearchQuery("");
                    }}
                  >
                    <div className="relative aspect-[2/3] overflow-hidden rounded bg-[#222222]">
                      <ResilientImage
                        src={optimizeImageUrl(item.imageUrl, "thumb")}
                        alt={`${item.title} Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Series'} Poster`}
                        width={120}
                        height={180}
                        sizes="120px"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        loading="lazy"
                        tmdbFallback={{
                          tmdbId: item.tmdbId,
                          title: item.title,
                          year: item.year,
                          mediaType: item.type,
                          kind: "poster",
                          variant: "thumb",
                        }}
                        fallbackNode={
                          <div className="w-full h-full bg-[#1a1a1a] flex items-center justify-center">
                            <Film className="w-5 h-5 text-gray-600" aria-hidden="true" />
                          </div>
                        }
                      />
                      <div className="absolute top-1 left-1 bg-[#1a1a1a]/95 text-white text-[9px] px-1 py-0.5 rounded flex items-center gap-1 font-bold border border-[#2a2a2a]">
                        <Star className="w-2.5 h-2.5 fill-yellow-500 text-yellow-500" aria-hidden="true" />{" "}
                        {item.rating}
                      </div>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white truncate">
                        <HighlightMatch text={item.title} highlight={debouncedQuery} />
                      </h4>
                      <div className="flex items-center gap-1 mt-1 justify-between">
                        <span className={`text-[8px] font-bold px-1 py-0.5 rounded-sm ${item.type === "MOVIE" ? "bg-yellow-600/20 text-yellow-400" : "bg-red-700/20 text-red-400"}`}>
                          {item.type}
                        </span>
                        <span className="text-[10px] text-gray-300">
                          {item.year || "-"}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-gray-400 text-sm">
                No results found for &ldquo;{searchQuery}&rdquo;
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import {
  Search,
  ChevronDown,
  Star,
  LogOut,
  User as UserIcon,
  TrendingUp,
  Menu,
  X,
  Home,
  Crown,
  Sparkles,
  Compass,
  Film,
  Tv,
  Bookmark,
  ArrowUpLeft,
  ArrowRight,
  Layers,
  Check,
} from "lucide-react";
import { ViewState, MediaItem } from "../types";
import { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { signOutUser } from "../supabase";
import { fetchCachedSearch, getCachedClientSearch } from "../lib/client-search";
import { useAppContext } from "./MediaContext";
import { optimizeImageUrl } from "../utils/image";
import ResilientImage from "./ResilientImage";
import { useTranslation } from "react-i18next";
import FlagIcon from "./FlagIcon";
import {
  SUPPORTED_LANGUAGES,
  SupportedCountryCode,
  normalizeLanguageCode,
  changeAppLanguage,
  getTrendingRegionLabel,
} from "../i18n";

interface NavbarProps {
  currentView: ViewState;
  setCurrentView: (view: ViewState) => void;
  onLoginClick: () => void;
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
  isAdmin?: boolean;
  user?: any;
}

export default function Navbar({
  currentView,
  setCurrentView,
  onLoginClick,
  onSelectMedia,
  customMedia = [],
  isAdmin = false,
  user = null,
}: NavbarProps) {
  const { t, i18n } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [remoteSuggestions, setRemoteSuggestions] = useState<MediaItem[]>([]);
  const [isRemoteSearching, setIsRemoteSearching] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [isMobileNavVisible, setIsMobileNavVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const lastNavVisibleRef = useRef(true);

  useEffect(() => {
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const currentScrollY = window.scrollY;
        const nextVisible = !(currentScrollY > lastScrollYRef.current && currentScrollY > 100);
        if (nextVisible !== lastNavVisibleRef.current) {
          lastNavVisibleRef.current = nextVisible;
          setIsMobileNavVisible(nextVisible);
        }
        lastScrollYRef.current = currentScrollY;
      });
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // Trending dummy data for empty state
  const trendingSearches = [
    "Inception",
    "Breaking Bad",
    "Avengers",
    "Stranger Things",
  ];

  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [country, setCountry] = useState<SupportedCountryCode>(() =>
    normalizeLanguageCode(i18n.language)
  );
  useEffect(() => {
    setCountry(normalizeLanguageCode(i18n.language));
  }, [i18n.language]);
  const [isLanguageDropdownOpen, setIsLanguageDropdownOpen] = useState(false);
  const langRef = useRef<HTMLDivElement>(null);

  const languages = SUPPORTED_LANGUAGES;

  const handleSelectLanguage = async (code: SupportedCountryCode) => {
    setCountry(code);
    setIsLanguageDropdownOpen(false);
    await changeAppLanguage(code);
  };

  useEffect(() => {
    const handleClickOutsideLang = (event: MouseEvent | TouchEvent) => {
      if (
        langRef.current &&
        !langRef.current.contains(event.target as Node)
      ) {
        setIsLanguageDropdownOpen(false);
      }
    };
    const handleKeyDownLang = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsLanguageDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutsideLang);
    document.addEventListener("touchstart", handleClickOutsideLang);
    document.addEventListener("keydown", handleKeyDownLang);
    return () => {
      document.removeEventListener("mousedown", handleClickOutsideLang);
      document.removeEventListener("touchstart", handleClickOutsideLang);
      document.removeEventListener("keydown", handleKeyDownLang);
    };
  }, []);

  useEffect(() => {
    const stored = localStorage.getItem("recentSearches");
    if (stored) {
      try {
        setRecentSearches(JSON.parse(stored));
      } catch (e) {
        // ignore JSON parse error
      }
    }
  }, []);

  const router = useRouter();

  const handleSearchCommit = (query: string) => {
    if (!query.trim()) return;
    const q = query.trim();
    const updatedSearches = [q, ...recentSearches.filter((s) => s !== q)].slice(
      0,
      5,
    );
    setRecentSearches(updatedSearches);
    localStorage.setItem("recentSearches", JSON.stringify(updatedSearches));
    setIsSearchOpen(false);
    setIsMobileSearchOpen(false);
    router.push(`/discover?q=${encodeURIComponent(q)}`);
  };

  const prefetchedRoutesRef = useRef<Set<string>>(new Set());
  const prefetchView = (view: ViewState) => {
    const target = view === "home" ? "/" : `/${view}`;
    if (prefetchedRoutesRef.current.has(target)) return;
    prefetchedRoutesRef.current.add(target);
    router.prefetch(target);
  };

  // Debounced API search fallback (400ms + client cache to avoid per-keystroke query spikes)
  useEffect(() => {
    if (!isSearchOpen && !isMobileSearchOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRemoteSuggestions([]);
      setIsRemoteSearching(false);
      return;
    }

    const cached = getCachedClientSearch(q);
    if (cached !== null) {
      setRemoteSuggestions(cached);
      setIsRemoteSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsRemoteSearching(true);
    const timer = setTimeout(() => {
      fetchCachedSearch(q, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) {
            setRemoteSuggestions(results);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setIsRemoteSearching(false);
        });
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, isSearchOpen, isMobileSearchOpen]);

  // Global keyboard shortcut: Ctrl+K / Cmd+K or "/" focuses search
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setIsMobileSearchOpen(true);
        } else {
          setIsSearchOpen(true);
          desktopInputRef.current?.focus();
        }
      } else if (e.key === "/" && !isTyping) {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setIsMobileSearchOpen(true);
        } else {
          setIsSearchOpen(true);
          desktopInputRef.current?.focus();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, []);

  // Real-time movie title suggestions combining loaded catalog + remote API results
  const titleSuggestions = useMemo(() => {
    if (!isSearchOpen && !isMobileSearchOpen) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const combinedMap = new Map<string, MediaItem>();
    for (const item of customMedia || []) {
      if (item.title && item.title.toLowerCase().includes(q)) {
        combinedMap.set(item.id, item);
      }
    }
    for (const item of remoteSuggestions) {
      if (item?.id && item.title && !combinedMap.has(item.id)) {
        combinedMap.set(item.id, item);
      }
    }

    const matches = Array.from(combinedMap.values());

    matches.sort((a, b) => {
      const aTitle = a.title.toLowerCase();
      const bTitle = b.title.toLowerCase();

      const aStarts = aTitle.startsWith(q);
      const bStarts = bTitle.startsWith(q);

      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;

      const aWord = aTitle.includes(" " + q);
      const bWord = bTitle.includes(" " + q);
      if (aWord && !bWord) return -1;
      if (!aWord && bWord) return 1;

      const aRating = parseFloat(String(a.rating || 0)) || 0;
      const bRating = parseFloat(String(b.rating || 0)) || 0;
      return bRating - aRating || aTitle.localeCompare(bTitle);
    });

    return matches.slice(0, 8);
  }, [searchQuery, customMedia, remoteSuggestions, isSearchOpen, isMobileSearchOpen]);

  useEffect(() => {
    setSelectedIndex(-1);
  }, [searchQuery]);

  useEffect(() => {
    if (selectedIndex >= 0) {
      const el = document.getElementById(`search-sug-${selectedIndex}`);
      if (el) {
        el.scrollIntoView({ block: "nearest" });
      }
    }
  }, [selectedIndex]);

  const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const HighlightMatch = ({
    text,
    highlight,
  }: {
    text: string;
    highlight: string;
  }) => {
    if (!highlight.trim()) return <span>{text}</span>;
    try {
      const regex = new RegExp(`(${escapeRegex(highlight.trim())})`, "gi");
      const parts = text.split(regex);
      return (
        <span>
          {parts.map((part, i) =>
            regex.test(part) ? (
              <span key={i} className="text-red-400 font-extrabold bg-red-950/40 px-0.5 rounded">
                {part}
              </span>
            ) : (
              <span key={i}>{part}</span>
            ),
          )}
        </span>
      );
    } catch {
      return <span>{text}</span>;
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchRef.current &&
        !searchRef.current.contains(event.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const { watchlistCount, ensureCatalogLoaded } = useAppContext();

  const navItems: { label: string; view: ViewState; badge?: number }[] = [
    { label: t("nav.home", "Home"), view: "home" },
    { label: t("nav.discover", "Discover"), view: "discover" },
    { label: t("nav.movies", "Movies"), view: "movies" },
    { label: t("nav.tv_series", "TV Series"), view: "tv-series" },
    { label: t("nav.collections", "Collections"), view: "collections" },
    { label: t("nav.watchlist", "My List"), view: "watchlist", badge: watchlistCount },
  ];

  if (isAdmin) {
    navItems.push({ label: t("nav.admin", "Admin"), view: "admin" });
  }

  return (
    <>
      <nav className="flex items-center justify-between px-3 md:px-6 py-4 bg-[#111111]/40 backdrop-blur-xl sticky top-0 z-40 border-b border-white/10 gap-3 shadow-[0_4px_30px_rgba(0,0,0,0.1)]">
      <div className="flex items-center gap-4 lg:gap-6 xl:gap-8 min-w-0 flex-1">
        <div
          className="flex items-center gap-0 sm:gap-1 cursor-pointer shrink-0"
          onClick={() => setCurrentView("home")}
        >
          <span className="text-red-600 font-black text-lg sm:text-xl md:text-2xl tracking-tighter">
            Movie
          </span>
          <span className="text-white font-black text-lg sm:text-xl md:text-2xl tracking-tighter">
            Zen
          </span>
        </div>

        <div className="hidden lg:flex items-center gap-4 xl:gap-6 text-sm xl:text-[15px] min-w-0 overflow-x-auto scrollbar-hide">
          {navItems
            .filter((item) => item.view !== "watchlist")
            .map((item) => (
            <button
              key={item.view}
              onClick={() => setCurrentView(item.view)}
              onMouseEnter={() => prefetchView(item.view)}
              onFocus={() => prefetchView(item.view)}
              className={`relative font-medium transition-colors hover:text-white whitespace-nowrap shrink-0 group flex items-center gap-1.5 py-1 ${
                currentView === item.view ? "text-white font-bold" : "text-gray-400"
              }`}
            >
              <span>{item.label}</span>
              <span className={`absolute bottom-0 left-0 w-full h-[2px] bg-red-600 transition-transform duration-300 origin-left ${currentView === item.view ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100'}`} />
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 justify-end shrink-0">
        <button
          type="button"
          aria-label={t("nav.search", "Search")}
          className="md:hidden text-gray-200 hover:text-white shrink-0 bg-[#1a1a1a] hover:bg-[#252525] border border-[#2e2e32] hover:border-red-500/40 min-h-[40px] px-3 py-1.5 rounded-full transition-all flex items-center gap-1.5 text-xs font-semibold cursor-pointer active:scale-95"
          onClick={() => {
            ensureCatalogLoaded();
            setIsMobileSearchOpen(true);
          }}
        >
          <Search className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">{t("home.search_button", "Search")}</span>
        </button>

        <div className="relative hidden md:flex shrink-0" ref={searchRef}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (selectedIndex >= 0 && selectedIndex < titleSuggestions.length) {
                const item = titleSuggestions[selectedIndex];
                handleSearchCommit(item.title);
                onSelectMedia(item);
                setIsSearchOpen(false);
                setSearchQuery("");
              } else if (searchQuery.trim()) {
                handleSearchCommit(searchQuery);
              } else {
                ensureCatalogLoaded();
                setIsSearchOpen(true);
                desktopInputRef.current?.focus();
              }
            }}
            className={`flex items-center bg-[#18181b] rounded-full pl-3 pr-1.5 py-1 border focus-within:border-red-500/70 focus-within:ring-2 focus-within:ring-red-600/20 transition-all duration-200 ${isSearchOpen && searchQuery ? "border-zinc-500" : "border-[#2e2e32] hover:border-zinc-600"}`}
          >
            <Search className="w-4 h-4 text-gray-400 shrink-0 mr-2" aria-hidden="true" />
            <input
              ref={desktopInputRef}
              type="text"
              enterKeyHint="search"
              aria-label={t("nav.search", "Search...")}
              placeholder={t("nav.search", "Search movies, series...")}
              value={searchQuery}
              onChange={(e) => {
                ensureCatalogLoaded();
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSelectedIndex((prev) =>
                    Math.min(prev + 1, titleSuggestions.length - 1),
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSelectedIndex((prev) => Math.max(prev - 1, -1));
                } else if (e.key === "Escape") {
                  setIsSearchOpen(false);
                  desktopInputRef.current?.blur();
                }
              }}
              onFocus={() => {
                ensureCatalogLoaded();
                setIsSearchOpen(true);
              }}
              className="bg-transparent text-sm text-white placeholder-gray-400 focus:outline-none w-28 lg:w-36 xl:w-48 focus:w-40 lg:focus:w-52 xl:focus:w-64 transition-all duration-200"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  desktopInputRef.current?.focus();
                }}
                className="p-1 text-gray-400 hover:text-white rounded-full hover:bg-white/10 transition-colors mr-1 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-gray-400 bg-[#252528] border border-white/10 rounded mr-1.5 select-none pointer-events-none">
                /
              </kbd>
            )}
            <button
              type="submit"
              aria-label={t("home.search_button", "Search")}
              className="bg-red-600 hover:bg-red-500 active:scale-95 text-white text-xs font-bold px-3.5 py-1.5 min-h-[34px] rounded-full transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap shadow-sm shadow-red-600/25 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t("home.search_button", "Search")}</span>
            </button>
          </form>

          {isSearchOpen && (
            <div className="absolute top-full right-0 mt-2 w-[340px] sm:w-[540px] max-w-[calc(100vw-24px)] md:max-w-[90vw] bg-[#161618] border border-[#2e2e32] rounded-2xl shadow-2xl overflow-hidden z-50">
              <div className="p-4 max-h-[75vh] overflow-y-auto custom-scrollbar" id="search-results-container">
                {searchQuery.trim().length > 0 ? (
                  <div className="flex flex-col gap-3">
                    {/* Autocomplete Title Suggestions Header */}
                    <div className="flex items-center justify-between pb-2 border-b border-[#2a2a2a]">
                      <div className="flex items-center gap-2 text-xs font-bold text-gray-200">
                        <Sparkles className="w-3.5 h-3.5 text-red-500" />
                        <span>{t("nav.suggestions_title", "Movie Title Suggestions")}</span>
                      </div>
                      {isRemoteSearching ? (
                        <span className="text-[10px] text-gray-400 font-medium animate-pulse">
                          Searching catalog...
                        </span>
                      ) : titleSuggestions.length > 0 && (
                        <span className="text-[10px] text-gray-500 font-medium">
                          {titleSuggestions.length} suggestions • Use ↑↓ to navigate
                        </span>
                      )}
                    </div>

                    {titleSuggestions.length > 0 ? (
                      <>
                        {/* Real-time title suggestions list */}
                        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto custom-scrollbar">
                          {titleSuggestions.map((item, index) => {
                            const isSelected = selectedIndex === index;
                            return (
                              <div
                                key={`sug-${item.id}`}
                                id={`search-sug-${index}`}
                                className={`group flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition-all ${
                                  isSelected
                                    ? "bg-red-600/20 text-white ring-1 ring-red-500/50"
                                    : "hover:bg-[#222222] text-gray-300 hover:text-white"
                                }`}
                                onClick={() => {
                                  handleSearchCommit(item.title);
                                  onSelectMedia(item);
                                  setIsSearchOpen(false);
                                  setSearchQuery("");
                                }}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-[#222222] shrink-0 text-gray-400 group-hover:text-red-500 group-hover:bg-red-500/10 transition-colors">
                                    {item.type === "MOVIE" ? <Film className="w-3.5 h-3.5" /> : <Tv className="w-3.5 h-3.5" />}
                                  </div>
                                  <div className="truncate min-w-0 flex-1">
                                    <span className="text-sm font-semibold truncate block">
                                      <HighlightMatch text={item.title} highlight={searchQuery} />
                                    </span>
                                    <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
                                      <span className={`px-1.5 py-0.2 rounded font-bold text-[9px] ${item.type === "MOVIE" ? "text-yellow-400 bg-yellow-400/10" : "text-red-400 bg-red-400/10"}`}>
                                        {item.type}
                                      </span>
                                      {item.year && <span>{item.year}</span>}
                                      {item.rating && (
                                        <span className="flex items-center gap-0.5 text-yellow-500 font-semibold">
                                          <Star className="w-2.5 h-2.5 fill-yellow-500" />
                                          {item.rating}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  title="Fill title into search box"
                                  aria-label={`Fill ${item.title} into search box`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSearchQuery(item.title);
                                  }}
                                  className="p-1.5 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white shrink-0 ml-2 transition-colors"
                                >
                                  <ArrowUpLeft className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        {/* Top Matches Visual Cards */}
                        <div className="pt-2.5 border-t border-[#2a2a2a]">
                          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-2">
                            {t("nav.quick_previews", "Quick Poster Previews")}
                          </span>
                          <div className="grid grid-cols-3 gap-2.5">
                            {titleSuggestions.slice(0, 3).map((item) => (
                              <div
                                key={`thumb-${item.id}`}
                                className="group cursor-pointer flex flex-col gap-1.5 p-1.5 rounded-xl hover:bg-[#222222] transition-colors"
                                onClick={() => {
                                  handleSearchCommit(item.title);
                                  onSelectMedia(item);
                                  setIsSearchOpen(false);
                                  setSearchQuery("");
                                }}
                              >
                                <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-[#222222]">
                                  <ResilientImage
                                    src={optimizeImageUrl(item.imageUrl, "thumb")}
                                    alt={item.title}
                                    width={120}
                                    height={180}
                                    sizes="120px"
                                    referrerPolicy="no-referrer"
                                    loading="lazy"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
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
                                  <div className="absolute top-1 left-1 bg-[#1a1a1a]/95 text-white text-[9px] px-1 py-0.5 rounded flex items-center gap-0.5 font-bold border border-[#2a2a2a]">
                                    <Star className="w-2 h-2 fill-yellow-500 text-yellow-500" />
                                    {item.rating}
                                  </div>
                                </div>
                                <span className="text-xs font-medium text-white truncate group-hover:text-red-400">
                                  {item.title}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* See all results action */}
                        <button
                          onClick={() => handleSearchCommit(searchQuery)}
                          className="w-full py-2.5 px-3 bg-[#222222] hover:bg-red-600 hover:text-white text-gray-300 text-xs font-bold rounded-xl flex items-center justify-between transition-all mt-1"
                        >
                          <span>{t("nav.see_all_results", "See all results for")} &ldquo;{searchQuery}&rdquo;</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </>
                    ) : (
                      <div className="text-center py-6 text-gray-400 text-sm">
                        <p className="mb-2">{t("nav.no_title_match", "No movie titles match")} &ldquo;{searchQuery}&rdquo;</p>
                        <button
                          onClick={() => handleSearchCommit(searchQuery)}
                          className="text-xs text-red-500 hover:text-red-400 underline font-semibold"
                        >
                          {t("nav.search_discover", "Search everywhere on Discover")} &rarr;
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                   <div className="flex gap-6 relative">
                    {recentSearches.length > 0 && (
                      <div className="flex-1 flex flex-col gap-2 border-r border-[#2a2a2a] pr-4">
                        <h3 className="text-gray-400 text-xs font-bold uppercase tracking-wider mb-2">
                          {t("nav.recent_searches", "Recent Searches")}
                        </h3>
                        {recentSearches.map((query, i) => (
                          <div
                            key={i}
                            className="flex items-center gap-3 px-3 py-2 hover:bg-[#222222] rounded-lg cursor-pointer text-sm text-white transition-colors"
                            onClick={() => setSearchQuery(query)}
                          >
                            <Search className="w-4 h-4 text-gray-500" />
                            {query}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex-1 flex flex-col gap-2 pl-2">
                      <h3 className="text-gray-400 text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-red-600" /> {t("nav.trending_in", "Trending in")} {getTrendingRegionLabel(i18n.language)}
                      </h3>
                      {trendingSearches.map((query, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-3 px-3 py-2 hover:bg-[#222222] rounded-lg cursor-pointer text-sm text-gray-300 hover:text-white transition-colors"
                          onClick={() => setSearchQuery(query)}
                        >
                          {query}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="relative shrink-0" ref={langRef}>
          <button
            type="button"
            aria-label={t("nav.select_language", "Select language")}
            aria-haspopup="listbox"
            aria-expanded={isLanguageDropdownOpen}
            className="flex items-center bg-[#1a1a1a] hover:bg-[#2a2a2a] border border-[#2a2a2a] pl-2 pr-1.5 py-1.5 rounded-md cursor-pointer transition-colors focus:outline-none focus:border-gray-500"
            onClick={() => setIsLanguageDropdownOpen((prev) => !prev)}
          >
            <FlagIcon code={country} className="rounded-sm mr-1 w-6 h-4 shrink-0" />
            <ChevronDown
              className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${isLanguageDropdownOpen ? "rotate-180 text-white" : ""}`}
              aria-hidden="true"
            />
          </button>

          {isLanguageDropdownOpen && (
            <div
              role="listbox"
              aria-label={t("nav.language", "Language")}
              className="absolute top-full right-0 mt-2 w-48 max-w-[calc(100vw-24px)] bg-[#1a1a1a] border border-[#2a2a2a] rounded-md shadow-2xl z-[60] max-h-72 overflow-y-auto custom-scrollbar"
            >
              {languages.map((lang) => {
                const isSelected = country === lang.code;
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    key={lang.code}
                    className={`w-full text-left flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer transition-colors ${isSelected ? 'bg-[#5c2d3a] hover:bg-[#6c3544]' : 'hover:bg-[#222222]'}`}
                    onClick={() => {
                      void handleSelectLanguage(lang.code);
                    }}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <FlagIcon code={lang.code} className="rounded-sm w-6 h-4 shrink-0" />
                      <span className="text-white text-sm truncate">{lang.name}</span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {user ? (
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              aria-label={t("nav.watchlist", "My Watchlist")}
              onClick={() => setCurrentView("watchlist")}
              className={`min-w-[28px] min-h-[28px] p-1.5 sm:px-3 sm:py-1.5 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                currentView === "watchlist"
                  ? "bg-red-700/90 border-red-500 text-white shadow-[0_0_15px_rgba(220,38,38,0.4)]"
                  : "bg-[#181818] hover:bg-[#252525] border-white/10 text-gray-200 hover:text-white"
              }`}
              title={t("nav.watchlist", "My List")}
            >
              <Bookmark className="w-4 h-4 text-red-400 fill-red-400/30 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t("nav.watchlist", "My List")}</span>
              {watchlistCount > 0 && (
                <span className="bg-red-700 text-white text-[10px] px-1.5 py-0.2 rounded-full font-extrabold">
                  {watchlistCount}
                </span>
              )}
            </button>
            <div className="flex items-center gap-2 text-sm text-gray-200 shrink-0">
              {user.user_metadata?.avatar_url ? (
                <ResilientImage
                  src={user.user_metadata.avatar_url}
                  alt="User"
                  width={32}
                  height={32}
                  sizes="32px"
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full border border-[#2a2a2a] shrink-0 object-cover"
                  fallbackNode={
                    <div className="w-8 h-8 rounded-full bg-[#222222] border border-[#2a2a2a] flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4" aria-hidden="true" />
                    </div>
                  }
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#222222] border border-[#2a2a2a] flex items-center justify-center shrink-0">
                  <UserIcon className="w-4 h-4" aria-hidden="true" />
                </div>
              )}
              <span className="max-w-[70px] xl:max-w-[100px] truncate hidden md:inline">
                {user.user_metadata?.full_name || user.user_metadata?.display_name || user.email?.split("@")[0]}
              </span>
            </div>
            <button
              type="button"
              onClick={() => signOutUser()}
              aria-label={t("nav.sign_out", "Sign Out")}
              className="bg-[#1a1a1a] hover:bg-[#2a2a2a] border border-[#2a2a2a] text-gray-200 hover:text-white p-2 rounded-md transition-colors shrink-0"
              title={t("nav.sign_out", "Sign Out")}
            >
              <LogOut className="w-4 h-4 md:w-5 md:h-5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label={t("nav.watchlist", "My Watchlist")}
              onClick={() => setCurrentView("watchlist")}
              className={`min-w-[28px] min-h-[28px] p-1.5 sm:px-3 sm:py-1.5 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                currentView === "watchlist"
                  ? "bg-red-700/90 border-red-500 text-white"
                  : "bg-[#181818] hover:bg-[#252525] border-white/10 text-gray-200 hover:text-white"
              }`}
              title={t("nav.watchlist", "My List")}
            >
              <Bookmark className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t("nav.watchlist", "My List")}</span>
              {watchlistCount > 0 && (
                <span className="bg-red-700 text-white text-[10px] px-1.5 py-0.2 rounded-full font-extrabold">
                  {watchlistCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onLoginClick}
              className="bg-[#1a1a1a] hover:bg-[#2a2a2a] border border-[#2a2a2a] hover:border-[#2a2a2a] hover:shadow-[0_0_15px_rgba(220,38,38,0.4)] text-white px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm inline-flex font-semibold rounded-md transition-transform duration-200 whitespace-nowrap shrink-0 hover:scale-105"
            >
              {t("nav.sign_in", "Sign In")}
            </button>
          </div>
        )}
      </div>

      {/* Mobile Menu Overlay */}
      {isMobileMenuOpen && createPortal(
        <div className="lg:hidden fixed inset-0 z-[100] flex">
          {/* Overlay background */}
          <div 
             className="fixed inset-0 bg-black/80 backdrop-blur-sm transition-opacity" 
             onClick={() => setIsMobileMenuOpen(false)}
          />
          {/* Sidebar */}
          <div className="relative w-[80%] max-w-[320px] h-full bg-[#1a1a1a] border-r border-[#2a2a2a] flex flex-col animate-in slide-in-from-left shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-[#2a2a2a]/50">
              <div
                className="flex items-center gap-0 sm:gap-1 cursor-pointer shrink-0"
                onClick={() => {
                  setCurrentView("home");
                  setIsMobileMenuOpen(false);
                }}
              >
                <span className="text-red-600 font-black text-xl tracking-tighter">
                  Movie
                </span>
                <span className="text-white font-black text-xl tracking-tighter">
                  Zen
                </span>
              </div>
              <button
                type="button"
                aria-label="Close menu"
                className="text-gray-300 hover:text-white shrink-0"
                onClick={() => setIsMobileMenuOpen(false)}
              >
                <X className="w-6 h-6" aria-hidden="true" />
              </button>
            </div>
            
            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto py-2">
              {navItems.map((item) => (
                <button
                  key={item.view}
                  onClick={() => {
                    setCurrentView(item.view);
                    setIsMobileMenuOpen(false);
                  }}
                  className={`flex items-center w-full text-left py-3.5 px-6 font-bold transition-colors text-[15px] ${
                    currentView === item.view
                      ? "text-white bg-[#2a171a] border-l-[3px] border-red-700"
                      : "text-gray-300 hover:text-white border-l-[3px] border-transparent"
                  }`}
                >
                  {item.view === "home" && <Home className="w-5 h-5 mr-3 shrink-0" />}
                  {item.view === "discover" && <Compass className="w-5 h-5 mr-3 shrink-0" />}
                  {item.view === "movies" && <Film className="w-5 h-5 mr-3 shrink-0" />}
                  {item.view === "tv-series" && <Tv className="w-5 h-5 mr-3 shrink-0" />}
                  {item.view === "collections" && <Layers className="w-5 h-5 mr-3 shrink-0" />}
                  {item.view === "watchlist" && <Bookmark className="w-5 h-5 mr-3 text-red-500 fill-red-500/20 shrink-0" />}
                  <span className={["home", "discover", "movies", "tv-series", "collections", "watchlist"].includes(item.view) ? "" : "ml-8"}>
                    {item.label}
                  </span>
                  {typeof item.badge === "number" && item.badge > 0 && (
                    <span className="ml-auto bg-red-600 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                      {item.badge}
                    </span>
                  )}
                </button>
              ))}

              <div className="my-3 mx-6 border-t border-[#2a2a2a]/50"></div>

              <button className="flex items-center justify-between w-full text-left py-3.5 px-6 font-bold text-gray-300 hover:text-white transition-colors text-[15px] border-l-[3px] border-transparent">
                <span className="ml-8">{t("nav.genres", "Genres")}</span>
                <ChevronDown className="w-4 h-4 text-gray-400" />
              </button>

              <div className="px-6 mt-6 mb-8">
                {user ? (
                   <button 
                     onClick={() => { signOutUser(); setIsMobileMenuOpen(false); }}
                     className="w-full bg-[#222222] hover:bg-[#1a1a1a] text-white py-3 rounded-md font-semibold transition-colors flex items-center justify-center gap-2 text-[15px]"
                   >
                     <LogOut className="w-4 h-4" /> {t("nav.sign_out", "Sign Out")}
                   </button>
                ) : (
                   <button 
                     onClick={() => { onLoginClick(); setIsMobileMenuOpen(false); }}
                     className="w-full bg-[#222222] hover:bg-[#1a1a1a] text-white py-3 rounded-md font-semibold transition-colors text-[15px]"
                   >
                     {t("nav.sign_in", "Sign In")}
                   </button>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Mobile & Tablet Search Overlay */}
      {isMobileSearchOpen && createPortal(
        <div className="md:hidden fixed inset-0 z-[110] bg-[#111111] flex flex-col animate-in fade-in zoom-in-95">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSearchCommit(searchQuery);
            }}
            className="flex items-center gap-2 p-3 sm:p-4 border-b border-[#2a2a2a]"
          >
            <div className="flex-1 flex items-center gap-2 bg-[#1a1a1d] border border-[#2e2e32] focus-within:border-red-500/70 rounded-full pl-3.5 pr-1.5 py-1.5 min-h-[44px]">
              <Search className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
              <input
                type="text"
                enterKeyHint="search"
                autoFocus
                aria-label={t("nav.search", "Search for movies, TV shows...")}
                placeholder={t("nav.search", "Search movies, TV shows...")}
                value={searchQuery}
                onChange={(e) => {
                  ensureCatalogLoaded();
                  setSearchQuery(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setIsMobileSearchOpen(false);
                  }
                }}
                className="flex-1 bg-transparent text-white placeholder-gray-400 focus:outline-none text-sm sm:text-base min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                  className="text-gray-300 hover:text-white p-1.5 rounded-full hover:bg-white/10 shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="submit"
                aria-label={t("home.search_button", "Search")}
                className="bg-red-600 hover:bg-red-500 active:scale-95 text-white px-3 py-1.5 min-h-[34px] rounded-full text-xs font-bold shrink-0 cursor-pointer transition-all"
              >
                {t("home.search_button", "Search")}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsMobileSearchOpen(false);
                setSearchQuery("");
              }}
              className="text-gray-300 hover:text-white text-sm font-semibold px-2 min-h-[44px] shrink-0 cursor-pointer"
            >
              {t("nav.cancel", "Cancel")}
            </button>
          </form>
          
          <div className="flex-1 overflow-y-auto p-4 max-h-[calc(100svh-65px)] custom-scrollbar">
            {searchQuery.trim().length > 0 ? (
              <div className="flex flex-col gap-4">
                {/* Autocomplete Title Suggestions Header */}
                <div className="flex items-center justify-between pb-2 border-b border-[#2a2a2a]">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-200">
                    <Sparkles className="w-3.5 h-3.5 text-red-500" />
                    <span>{t("nav.suggestions_title", "Movie Title Suggestions")}</span>
                  </div>
                  {titleSuggestions.length > 0 && (
                    <span className="text-[10px] text-gray-500 font-medium">
                      {titleSuggestions.length} found
                    </span>
                  )}
                </div>

                {titleSuggestions.length > 0 ? (
                  <>
                    {/* List of matching titles */}
                    <div className="flex flex-col gap-1.5">
                      {titleSuggestions.map((item) => (
                        <div
                          key={`mob-sug-${item.id}`}
                          className="flex items-center justify-between p-2.5 bg-[#18181b] hover:bg-[#222222] rounded-xl cursor-pointer transition-colors border border-white/5 active:scale-[0.99]"
                          onClick={() => {
                            handleSearchCommit(item.title);
                            onSelectMedia(item);
                            setIsMobileSearchOpen(false);
                            setSearchQuery("");
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[#252528] shrink-0 text-red-400">
                              {item.type === "MOVIE" ? <Film className="w-4 h-4" /> : <Tv className="w-4 h-4" />}
                            </div>
                            <div className="truncate min-w-0 flex-1">
                              <span className="text-sm font-semibold text-white truncate block">
                                <HighlightMatch text={item.title} highlight={searchQuery} />
                              </span>
                              <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
                                <span className={`px-1.5 py-0.2 rounded font-bold text-[9px] ${item.type === "MOVIE" ? "text-yellow-400 bg-yellow-400/10" : "text-red-400 bg-red-400/10"}`}>
                                  {item.type}
                                </span>
                                {item.year && <span>{item.year}</span>}
                                {item.rating && (
                                  <span className="flex items-center gap-0.5 text-yellow-500 font-semibold">
                                    <Star className="w-2.5 h-2.5 fill-yellow-500" />
                                    {item.rating}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            title="Auto-fill into search"
                            aria-label={`Fill ${item.title} into search box`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSearchQuery(item.title);
                            }}
                            className="p-2 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white shrink-0 ml-2"
                          >
                            <ArrowUpLeft className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Quick Poster Cards */}
                    <div className="pt-2">
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-3">
                        {t("nav.quick_posters", "Quick Posters")}
                      </span>
                      <div className="grid grid-cols-2 gap-3">
                        {titleSuggestions.slice(0, 4).map((item) => (
                          <div
                            key={`mob-poster-${item.id}`}
                            className="group cursor-pointer flex flex-col gap-1.5 p-1.5 rounded-xl bg-[#18181b] border border-white/5"
                            onClick={() => {
                              handleSearchCommit(item.title);
                              onSelectMedia(item);
                              setIsMobileSearchOpen(false);
                              setSearchQuery("");
                            }}
                          >
                            <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-[#222222]">
                              <ResilientImage
                                src={optimizeImageUrl(item.imageUrl, "thumb")}
                                alt={item.title}
                                width={120}
                                height={180}
                                sizes="120px"
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover"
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
                              <div className="absolute top-1 left-1 bg-[#1a1a1a]/95 text-white text-[9px] px-1 py-0.5 rounded flex items-center gap-0.5 font-bold border border-[#2a2a2a]">
                                <Star className="w-2.5 h-2.5 fill-yellow-500 text-yellow-500" />
                                {item.rating}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-white truncate">
                              {item.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* View All Button */}
                    <button
                      onClick={() => handleSearchCommit(searchQuery)}
                      className="w-full py-3 px-4 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl flex items-center justify-center gap-2 text-sm shadow-lg shadow-red-600/30 transition-all mt-2"
                    >
                      <span>{t("nav.see_all_results", "See all results for")} &ldquo;{searchQuery}&rdquo;</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <div className="text-center py-8 text-gray-400 text-sm">
                    <p className="mb-2">{t("nav.no_title_match", "No movie titles match")} &ldquo;{searchQuery}&rdquo;</p>
                    <button
                      onClick={() => handleSearchCommit(searchQuery)}
                      className="text-sm text-red-500 underline font-semibold"
                    >
                      {t("nav.search_discover", "Search everywhere")} &rarr;
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-8">
                {recentSearches.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <h3 className="text-gray-400 text-xs font-bold uppercase tracking-wider mb-1">
                      {t("nav.recent_searches", "Recent Searches")}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {recentSearches.map((query, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2 px-4 py-2 bg-[#1a1a1a] border border-[#2a2a2a] hover:border-gray-500 hover:bg-[#222222] rounded-full cursor-pointer text-sm text-white transition-colors"
                          onClick={() => setSearchQuery(query)}
                        >
                          <Search className="w-3.5 h-3.5 text-gray-500" />
                          {query}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                <div className="flex flex-col gap-3">
                  <h3 className="text-gray-400 text-xs font-bold uppercase tracking-wider mb-1 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-red-600" /> {t("nav.trending_in", "Trending in")} {getTrendingRegionLabel(i18n.language)}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {trendingSearches.map((query, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 px-4 py-2 bg-[#222222] text-gray-300 hover:text-white hover:bg-[#222222] rounded-full cursor-pointer text-sm transition-colors"
                        onClick={() => setSearchQuery(query)}
                      >
                        {query}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </nav>

    {/* Mobile Bottom Navigation Bar */}
    <div 
      className={`lg:hidden fixed bottom-4 left-4 right-4 bg-[#111111]/40 backdrop-blur-xl border border-white/10 rounded-full z-40 px-4 py-2 flex items-center justify-between shadow-[0_8px_32px_rgba(0,0,0,0.3)] transition-transform duration-300 ${isMobileNavVisible ? 'translate-y-0' : 'translate-y-[150%]'}`}
    >
      <button 
        type="button"
        aria-label={t("nav.home", "Home")}
        onClick={() => setCurrentView('home')} 
        onTouchStart={() => prefetchView('home')}
        className={`flex flex-col items-center justify-center p-2 transition-colors w-16 ${currentView === 'home' ? 'text-red-400' : 'text-gray-300 hover:text-white'}`}
      >
        <Home className={`w-6 h-6 ${currentView === 'home' ? 'mb-1 stroke-[2.5]' : 'stroke-2'}`} aria-hidden="true" />
        {currentView === 'home' && <span className="text-[11px] font-bold tracking-wider truncate max-w-full">{t("nav.home", "Home")}</span>}
      </button>
      
      <button 
        type="button"
        aria-label={t("nav.discover", "Discover")}
        onClick={() => setCurrentView('discover')} 
        onTouchStart={() => prefetchView('discover')}
        className={`flex flex-col items-center justify-center p-2 transition-colors w-16 ${currentView === 'discover' ? 'text-red-400' : 'text-gray-300 hover:text-white'}`}
      >
        <Compass className={`w-6 h-6 ${currentView === 'discover' ? 'mb-1 stroke-[2.5]' : 'stroke-2'}`} aria-hidden="true" />
        {currentView === 'discover' && <span className="text-[11px] font-bold tracking-wider truncate max-w-full">{t("nav.discover", "Discover")}</span>}
      </button>
      
      <button 
        type="button"
        aria-label={t("nav.movies", "Movies")}
        onClick={() => setCurrentView('movies')} 
        onTouchStart={() => prefetchView('movies')}
        className={`flex flex-col items-center justify-center p-2 transition-colors w-16 ${currentView === 'movies' ? 'text-red-400' : 'text-gray-300 hover:text-white'}`}
      >
        <Film className={`w-6 h-6 ${currentView === 'movies' ? 'mb-1 stroke-[2.5]' : 'stroke-2'}`} aria-hidden="true" />
        {currentView === 'movies' && <span className="text-[11px] font-bold tracking-wider truncate max-w-full">{t("nav.movies", "Movies")}</span>}
      </button>
      
      <button 
        type="button"
        aria-label={t("nav.tv_series", "TV Series")}
        onClick={() => setCurrentView('tv-series')} 
        onTouchStart={() => prefetchView('tv-series')}
        className={`flex flex-col items-center justify-center p-2 transition-colors w-16 ${currentView === 'tv-series' ? 'text-red-400' : 'text-gray-300 hover:text-white'}`}
      >
        <Tv className={`w-6 h-6 ${currentView === 'tv-series' ? 'mb-1 stroke-[2.5]' : 'stroke-2'}`} aria-hidden="true" />
        {currentView === 'tv-series' && <span className="text-[11px] font-bold tracking-wider truncate max-w-full">{t("nav.tv_series", "TV")}</span>}
      </button>

      <button 
        type="button"
        aria-label={t("nav.watchlist", "My List")}
        onClick={() => setCurrentView('watchlist')} 
        onTouchStart={() => prefetchView('watchlist')}
        className={`flex flex-col items-center justify-center p-2 transition-colors w-16 relative ${currentView === 'watchlist' ? 'text-red-400' : 'text-gray-300 hover:text-white'}`}
      >
        <div className="relative">
          <Bookmark className={`w-6 h-6 ${currentView === 'watchlist' ? 'mb-1 stroke-[2.5] fill-red-400/30' : 'stroke-2'}`} aria-hidden="true" />
          {watchlistCount > 0 && (
            <span className="absolute -top-1 -right-2 bg-red-700 text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
              {watchlistCount}
            </span>
          )}
        </div>
        {currentView === 'watchlist' && <span className="text-[11px] font-bold tracking-wider truncate max-w-full">{t("nav.watchlist", "My List")}</span>}
      </button>
      
      <button 
        type="button"
        aria-label="Open navigation menu"
        onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} 
        className={`flex flex-col items-center justify-center p-2 transition-colors w-16 ${isMobileMenuOpen ? 'text-red-400' : 'text-gray-300 hover:text-white'}`}
      >
        <Menu className={`w-6 h-6 ${isMobileMenuOpen ? 'stroke-[2.5]' : 'stroke-2'}`} aria-hidden="true" />
      </button>
    </div>
  </>
  );
}

'use client';

import { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import { MediaItem } from "../types";
import { ChevronLeft, ChevronRight, Play, Bookmark, Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { channelsData } from "../data";
import { useAppContext } from "./MediaContext";
import { optimizeImageUrl } from "../utils/image";
import ResilientImage from "./ResilientImage";
import { toast } from "react-hot-toast";

interface DiscoverHeroProps {
  items: MediaItem[];
  onSelectMedia?: (item: MediaItem) => void;
  interval?: number;
}

export default function DiscoverHero({
  items,
  interval = 7000,
}: DiscoverHeroProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const router = useRouter();
  const { adDirectLink, isInWatchlist, toggleWatchlistItem } = useAppContext();

  const nextSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev === items.length - 1 ? 0 : prev + 1));
  }, [items.length]);

  const prevSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev === 0 ? items.length - 1 : prev - 1));
  }, [items.length]);

  useEffect(() => {
    if (isPaused || items.length <= 1) return;
    const timer = setInterval(nextSlide, interval);
    return () => clearInterval(timer);
  }, [nextSlide, isPaused, interval, items.length]);

  if (!items || items.length === 0) return null;

  const marqueeLogos = [...channelsData, ...channelsData];
  const currentItem = items[currentIndex] || items[0];

  return (
    <div
      className="w-full bg-[#111111] overflow-hidden rounded-2xl border border-white/5 flex flex-col mb-12 group shadow-[0_20px_50px_rgba(0,0,0,0.5)] relative"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="relative aspect-[16/9] sm:aspect-[21/9] min-h-[350px] sm:min-h-[450px] lg:min-h-[500px] w-full overflow-hidden bg-black">
        {items.map((item, index) => {
          const isActive = index === currentIndex;
          const heroSrc = optimizeImageUrl(item.heroUrl || item.bannerUrl || item.imageUrl, "hero");
          const fallbackSrc = optimizeImageUrl(item.imageUrl, "hero");
          return (
            <div
              key={item.id}
              aria-hidden={!isActive}
              ref={(el) => {
                if (el) el.inert = !isActive;
              }}
              className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                isActive ? "opacity-100 z-10" : "opacity-0 z-0 pointer-events-none"
              }`}
            >
              <div className="relative w-full h-full">
                <ResilientImage
                  src={heroSrc}
                  fallbackSrc={fallbackSrc}
                  alt={`${item.title} Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Series'} Poster`}
                  fill
                  sizes="(max-width: 768px) 100vw, (max-width: 1280px) 92vw, 1500px"
                  referrerPolicy="no-referrer"
                  priority={index === 0}
                  loading={index === 0 ? "eager" : "lazy"}
                  className="object-cover lg:object-[center_20%] opacity-75 md:opacity-90"
                  tmdbFallback={{
                    tmdbId: item.tmdbId,
                    title: item.title,
                    year: item.year,
                    mediaType: item.type,
                    kind: "backdrop",
                    variant: "hero",
                  }}
                  fallbackNode={<div className="w-full h-full bg-[#141414]" />}
                />
              </div>

              <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-[#111111]/40 to-transparent md:bg-gradient-to-r md:from-[#111111] md:via-[#111111]/80 md:via-30% md:to-transparent" />

              <div className="absolute inset-y-0 left-0 flex flex-col justify-end xl:justify-center px-6 pb-14 xl:pb-0 sm:px-10 lg:px-16 w-full xl:w-2/3 pointer-events-none">
                <div className="pointer-events-auto max-w-2xl">
                  <div className="mb-4 lg:mb-6">
                    <span className="bg-[#222222]/90 text-white text-[10px] font-black px-3 py-1 rounded-sm uppercase tracking-[0.2em] shadow-lg shadow-red-600/20">
                      {item.type === "MOVIE" ? "Featured Movie" : "Series Premiere"}
                    </span>
                  </div>

                  <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white mb-3 lg:mb-4 leading-[1.1] tracking-tighter drop-shadow-2xl line-clamp-2">
                    {item.title}
                  </h2>

                  <p className="text-gray-200 text-xs sm:text-sm lg:text-base line-clamp-2 md:line-clamp-3 mb-4 lg:mb-6 font-medium leading-relaxed max-w-2xl">
                    {item.description ||
                      "Experience the thrilling and compelling story. This critically acclaimed masterpiece brings unexpected twists, powerful drama, and unforgettable moments."}
                  </p>

                  <div className="flex items-center gap-3 text-xs sm:text-sm font-bold text-gray-300 mb-6 lg:mb-8">
                    <span className="text-white">{item.year || new Date().getFullYear()}</span>
                    <span className="w-1 h-1 rounded-full bg-gray-500" aria-hidden="true" />
                    <span className="text-red-400">
                      {item.genres?.[0] || (item.genre ? item.genre.split(',')[0] : "Action")}
                    </span>
                    <span className="w-1 h-1 rounded-full bg-gray-500" aria-hidden="true" />
                    <span className="border border-white/25 text-gray-200 text-[10px] px-1.5 py-0.5 rounded uppercase font-black">
                      {item.quality || "Ultra HD"}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3 sm:gap-4">
                    <button
                      type="button"
                      tabIndex={isActive ? undefined : -1}
                      onClick={() => {
                        if (adDirectLink) {
                          const newWin = window.open(adDirectLink, '_blank');
                          if (newWin) {
                            newWin.blur();
                            window.focus();
                          }
                        }
                        router.push(`/${item.type === "MOVIE" ? "movie" : "tv"}/${item.slug || item.id}`);
                      }}
                      className="bg-white hover:bg-[#222222] hover:text-white text-black px-6 py-3 rounded-full flex items-center justify-center gap-2 font-black transition-transform duration-200 hover:scale-105 active:scale-95 shadow-xl w-full sm:w-auto text-sm"
                    >
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" /> WATCH NOW
                    </button>
                    <button
                      type="button"
                      tabIndex={isActive ? undefined : -1}
                      aria-label={
                        isInWatchlist(item.id)
                          ? `Remove ${item.title} from My List`
                          : `Add ${item.title} to My List`
                      }
                      onClick={async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                          const added = await toggleWatchlistItem(item);
                          if (added) {
                            toast.success(`Saved "${item.title}" to My List!`, { icon: '🔖' });
                          } else {
                            toast.success(`Removed "${item.title}" from My List`);
                          }
                        } catch (err: any) {
                          toast.error(err.message || "Please sign in to save titles to your personal Watchlist.");
                        }
                      }}
                      className={`border px-6 py-3 rounded-full flex items-center justify-center gap-2 font-bold transition-colors duration-200 w-full sm:w-auto text-sm cursor-pointer ${
                        isInWatchlist(item.id)
                          ? "bg-red-700/90 border-red-500 text-white shadow-lg shadow-red-950/40"
                          : "bg-white/10 hover:bg-white/15 border-white/25 text-white"
                      }`}
                      title={isInWatchlist(item.id) ? "Remove from My List" : "Add to My List"}
                    >
                      {isInWatchlist(item.id) ? (
                        <>
                          <Check className="w-4 h-4 text-white stroke-[2.5]" aria-hidden="true" /> IN LIST
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-4 h-4" aria-hidden="true" /> ADD TO LIST
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Navigation Arrows */}
        <div className="absolute inset-y-0 left-0 w-16 sm:w-20 flex items-center justify-center z-20 pointer-events-none">
          <button
            type="button"
            aria-label={`Previous featured title (currently ${currentItem.title})`}
            onClick={prevSlide}
            className="pointer-events-auto w-11 h-11 rounded-full bg-black/50 hover:bg-[#222222]/90 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-300"
          >
            <ChevronLeft className="w-6 h-6 mr-0.5" aria-hidden="true" />
          </button>
        </div>
        <div className="absolute inset-y-0 right-0 w-16 sm:w-20 flex items-center justify-center z-20 pointer-events-none">
          <button
            type="button"
            aria-label={`Next featured title (currently ${currentItem.title})`}
            onClick={nextSlide}
            className="pointer-events-auto w-11 h-11 rounded-full bg-black/50 hover:bg-[#222222]/90 border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-300"
          >
            <ChevronRight className="w-6 h-6 ml-0.5" aria-hidden="true" />
          </button>
        </div>

        {/* Slide Indicators with >= 28px accessible touch targets */}
        <div className="absolute bottom-6 sm:bottom-8 right-6 lg:right-16 flex items-center gap-2 z-30">
          {items.map((slideItem, idx) => (
            <button
              key={slideItem.id || idx}
              type="button"
              aria-label={`Show slide ${idx + 1}: ${slideItem.title}`}
              aria-current={idx === currentIndex ? "true" : undefined}
              onClick={() => setCurrentIndex(idx)}
              className="group/indicator relative min-w-[28px] min-h-[28px] px-1 flex items-center justify-center"
            >
              <span
                className={`block h-1.5 rounded-full transition-opacity duration-200 ${
                  idx === currentIndex
                    ? "w-7 bg-white opacity-100"
                    : "w-4 bg-white/40 group-hover/indicator:bg-white/75"
                }`}
              />
            </button>
          ))}
        </div>
      </div>

      {/* Lightweight CSS Marquee Provider Line */}
      <div className="bg-black/40 w-full py-6 sm:py-8 flex items-center border-t border-white/5 overflow-hidden whitespace-nowrap relative pause-marquee">
        <div aria-hidden="true" className="absolute inset-y-0 left-0 w-24 sm:w-32 bg-gradient-to-r from-[#111111] to-transparent z-10 pointer-events-none" />
        <div aria-hidden="true" className="absolute inset-y-0 right-0 w-24 sm:w-32 bg-gradient-to-l from-[#111111] to-transparent z-10 pointer-events-none" />

        <div className="flex w-max animate-marquee gap-14 lg:gap-24 px-12 items-center">
          {marqueeLogos.map((p, idx) => {
            const isDup = idx >= channelsData.length;
            return (
              <div
                key={`${p.name}-${idx}`}
                aria-hidden={isDup || undefined}
                className="flex-shrink-0 flex items-center justify-center px-2"
              >
                <div className="relative group flex items-center justify-center min-w-[100px]">
                  <Image
                    src={p.logoUrl}
                    alt={isDup ? "" : p.name}
                    width={100}
                    height={32}
                    sizes="100px"
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className={`relative z-10 h-6 lg:h-8 w-auto object-contain opacity-80 group-hover:opacity-100 transition-opacity duration-300 ${(p as any).invert ? 'brightness-0 invert' : ''}`}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                      e.currentTarget.parentElement?.querySelector('span')?.classList.remove('hidden');
                    }}
                  />
                  <span className="hidden relative z-10 text-white/80 font-black text-xl tracking-wider">
                    {p.name}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

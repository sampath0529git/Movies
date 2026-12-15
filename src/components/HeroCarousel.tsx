'use client';

import { useState, useEffect, useCallback } from "react";
import { MediaItem } from "../types";
import { useAppContext } from "./MediaContext";
import { optimizeImageUrl } from "../utils/image";
import ResilientImage from "./ResilientImage";

interface HeroCarouselProps {
  items: (MediaItem & { heroUrl?: string })[];
  onSelectMedia: (item: MediaItem) => void;
  interval?: number;
}

export default function HeroCarousel({
  items,
  onSelectMedia,
  interval = 7000,
}: HeroCarouselProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const { adDirectLink } = useAppContext();

  const nextSlide = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % items.length);
  }, [items.length]);

  useEffect(() => {
    if (isPaused) return;
    const timer = setInterval(nextSlide, interval);
    return () => clearInterval(timer);
  }, [nextSlide, isPaused, interval]);

  if (!items || items.length === 0) return null;

  return (
    <div
      className="relative rounded-2xl overflow-hidden aspect-video min-h-[200px] sm:min-h-[250px] bg-gray-900 group shadow-2xl"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {items.map((item, index) => {
        const isActive = index === currentIndex;
        const nextIndex = (currentIndex + 1) % items.length;
        const prevIndex = (currentIndex - 1 + items.length) % items.length;
        const shouldRenderSlide = isActive || index === nextIndex || index === prevIndex;
        if (!shouldRenderSlide) return null;

        const heroSrc = optimizeImageUrl(item.heroUrl || item.bannerUrl || item.imageUrl, "hero");
        const fallbackSrc = optimizeImageUrl(item.imageUrl, "hero");
        return (
          <div
            key={item.id}
            className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
              isActive ? "opacity-100 z-10 pointer-events-auto" : "opacity-0 z-0 pointer-events-none"
            }`}
          >
            {/* Background Image */}
            <div
              className={`relative w-full h-full transition-transform duration-700 ease-out ${isActive ? "scale-100 group-hover:scale-105" : "scale-100"}`}
            >
              <ResilientImage
                src={heroSrc}
                fallbackSrc={fallbackSrc}
                alt={`${item.title} Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Series'} Poster`}
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                referrerPolicy="no-referrer"
                priority={index === 0}
                loading={index === 0 ? "eager" : "lazy"}
                decoding="async"
                className="object-cover opacity-70 group-hover:opacity-90 transition-opacity duration-500 lg:object-[center_20%]"
                tmdbFallback={{
                  tmdbId: item.tmdbId,
                  title: item.title,
                  year: item.year,
                  mediaType: item.type,
                  kind: "backdrop",
                  variant: "hero",
                }}
              />
            </div>

            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent"></div>

            <div className="absolute inset-x-4 md:inset-x-8 bottom-4 md:bottom-6 flex flex-col justify-end pointer-events-none">
              <h2 className="text-xl sm:text-2xl lg:text-3xl font-black text-white mb-2 drop-shadow-lg tracking-tight line-clamp-1">
                {item.title}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] sm:text-xs text-gray-200 font-medium mb-2.5 drop-shadow-md">
                <span className="border border-gray-400/60 px-1.5 py-0.5 rounded text-[9px] bg-black/20 font-bold">
                  IMDb
                </span>{" "}
                <span className="text-white font-semibold">{item.rating || "N/A"}</span>
                <span className="text-gray-400" aria-hidden="true">•</span>
                <span>
                  <span className="text-gray-300">Genre:</span>{" "}
                  <span className="text-white font-medium">{item.genre || "Various"}</span>
                </span>
                {item.duration && (
                  <>
                    <span className="text-gray-400" aria-hidden="true">•</span>
                    <span>
                      <span className="text-gray-300">Duration:</span>{" "}
                      <span className="text-white font-medium">{item.duration}</span>
                    </span>
                  </>
                )}
              </div>
              <div className="flex flex-col mb-4">
                <p className="text-gray-200 text-xs sm:text-sm line-clamp-2 max-w-xl pointer-events-auto leading-relaxed drop-shadow">
                  {item.description ||
                    "No description available for this content."}
                </p>
              </div>
              
              <div className="flex items-center justify-between pointer-events-auto mt-2">
                <div className="flex gap-1 items-center">
                  {items.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Go to slide ${idx + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCurrentIndex(idx);
                      }}
                      className="min-w-[24px] min-h-[24px] flex items-center justify-center"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-opacity duration-200 ${
                          idx === currentIndex
                            ? "bg-red-500 w-5"
                            : "bg-gray-400 hover:bg-gray-300 w-2"
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (adDirectLink) {
                      const newWin = window.open(adDirectLink, '_blank');
                      if (newWin) {
                        newWin.blur();
                        window.focus();
                      }
                    }
                    onSelectMedia(item);
                  }}
                  className="bg-red-700 hover:bg-red-600 shadow-[0_4px_14px_rgba(220,38,38,0.3)] text-white px-4 py-2 rounded-md flex items-center gap-1.5 font-bold transition-transform duration-200 hover:scale-105 text-sm"
                >
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>{" "}
                  Watch Now
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

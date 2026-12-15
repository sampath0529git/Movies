'use client';

import React, { useState, memo, useRef, useCallback } from "react";
import { Star, Plus, Check, Heart, Film } from "lucide-react";
import { toast } from "react-hot-toast";
import { MediaItem } from "../types";
import { useAppContext } from "./MediaContext";
import { optimizeImageUrl } from "../utils/image";
import Link from "next/link";
import ResilientImage from "./ResilientImage";
import { useRouter } from "next/navigation";

interface MovieCardProps {
  item: MediaItem;
  key?: React.Key;
  onClick?: () => void;
  priority?: boolean;
  isDuplicate?: boolean;
}

function MovieCardBase({ item, onClick, priority = false, isDuplicate = false }: MovieCardProps) {
  const router = useRouter();
  const hasPrefetchedRef = useRef(false);
  const [isAdding, setIsAdding] = useState(false);
  const [isFavoriting, setIsFavoriting] = useState(false);

  const {
    adDirectLink,
    isInWatchlist,
    toggleWatchlistItem,
    isFavorite: checkFavorite,
    toggleFavoriteItem,
  } = useAppContext();

  const isAdded = isInWatchlist(item.id);
  const isFavorite = checkFavorite(item.id);

  const handleToggleFavorite = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setIsFavoriting(true);
    try {
      const newStatus = await toggleFavoriteItem(item.id);
      if (newStatus) {
        toast.success("Added to favorites!");
      } else {
        toast.success("Removed from favorites");
      }
    } catch (error: any) {
      toast.error(error.message || "Failed to update favorites. Are you logged in?");
    } finally {
      setIsFavoriting(false);
    }
  };

  const handleToggleWatchlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setIsAdding(true);
    try {
      const added = await toggleWatchlistItem(item);
      if (added) {
        toast.success(`Saved "${item.title}" to My List!`, {
          icon: '🔖'
        });
      } else {
        toast.success(`Removed "${item.title}" from My List`);
      }
    } catch (error: any) {
      toast.error(error.message || "Please sign in to save titles to your personal Watchlist.");
    } finally {
      setIsAdding(false);
    }
  };

  const urlPath = `/${String(item.type || "MOVIE").toLowerCase() === 'movie' ? 'movie' : 'tv'}/${item.slug || item.id}`;
  const optimizedSrc = optimizeImageUrl(item.imageUrl, "poster");
  const fallbackBannerSrc = optimizeImageUrl(item.bannerUrl, "poster");

  const handlePrefetch = useCallback(() => {
    if (hasPrefetchedRef.current || isDuplicate) return;
    hasPrefetchedRef.current = true;
    router.prefetch(urlPath);
  }, [router, urlPath, isDuplicate]);

  return (
    <Link
      href={urlPath}
      prefetch={false}
      onMouseEnter={handlePrefetch}
      onTouchStart={handlePrefetch}
      tabIndex={isDuplicate ? -1 : undefined}
      className="group cursor-pointer flex flex-col gap-2 relative transition-transform duration-300 hover:scale-[1.03] hover:-translate-y-1 hover:z-10 focus-within:z-10"
      onClick={() => {
        if (adDirectLink) {
          const newWin = window.open(adDirectLink, '_blank');
          if (newWin) {
            newWin.blur();
            window.focus();
          }
        }

        if (onClick) {
          onClick();
        }
      }}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-[#222222] shadow-[0_4px_10px_rgba(0,0,0,0.5)] border-2 border-transparent group-hover:border-[#2a2a2a]/60">
        <ResilientImage
          src={optimizedSrc}
          fallbackSrc={fallbackBannerSrc}
          alt={`${item.title} Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Series'} Poster`}
          fill
          sizes="(max-width: 640px) 46vw, (max-width: 1024px) 17vw, 13vw"
          referrerPolicy="no-referrer"
          priority={priority}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
          tmdbFallback={{
            tmdbId: item.tmdbId,
            title: item.title,
            year: item.year,
            mediaType: item.type,
            kind: "poster",
            variant: "poster",
          }}
          fallbackNode={
            <div className="w-full h-full bg-gradient-to-br from-[#232329] via-[#17171c] to-[#101014] flex flex-col items-center justify-center p-3 text-center">
              <Film className="w-7 h-7 text-gray-600 mb-2" aria-hidden="true" />
              <span className="text-[11px] font-bold text-gray-400 line-clamp-3 leading-snug">
                {item.title}
              </span>
            </div>
          }
        />
        
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-80 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />

        {item.isUpcoming && (
          <div className="absolute top-1.5 left-1.5 bg-yellow-500 text-black text-[9px] sm:text-[10px] font-black px-1.5 py-0.5 rounded shadow-[0_4px_12px_rgba(0,0,0,0.5)] z-20">
            UPCOMING
          </div>
        )}

        {item.rating && (
          <div className="absolute top-1.5 right-1.5 bg-[#f5c518] text-black text-[10px] px-1.5 py-0.5 rounded flex items-center shadow-[0_4px_12px_rgba(0,0,0,0.5)] z-20">
            <span className="flex items-center gap-0.5 font-black">
              <Star className="w-2.5 h-2.5 fill-black text-black" aria-hidden="true" />
              <span className="text-[11px] leading-none">{item.rating}</span>
            </span>
          </div>
        )}

        <div className="absolute bottom-1.5 left-1.5 right-1.5 flex justify-between items-end z-20 gap-0.5 sm:gap-1">
          <div className="flex gap-0.5 sm:gap-1 min-w-0">
            <span
              className={`text-[8px] sm:text-[9px] font-bold px-1 py-0.5 rounded-sm border leading-none ${
                item.quality === "HD"
                  ? "bg-[#1a1a1a] text-white border-white/20"
                  : "bg-[#1a1a1a] text-red-400 border-[#2a2a2a]/50"
              }`}
            >
              {item.quality}
            </span>
            <span
              className={`text-[8px] sm:text-[9px] font-bold px-1 py-0.5 rounded-sm leading-none ${
                item.type === "MOVIE"
                  ? "bg-yellow-500 text-black"
                  : "bg-red-700 text-white"
              }`}
            >
              {item.type}
            </span>
          </div>

          <div className="flex justify-end gap-0.5 sm:gap-1 z-20 shrink-0">
            <button
              type="button"
              tabIndex={isDuplicate ? -1 : undefined}
              onClick={handleToggleFavorite}
              disabled={isFavoriting}
              aria-label={isFavorite ? `Remove ${item.title} from Favorites` : `Add ${item.title} to Favorites`}
              title={isFavorite ? "Remove from Favorites" : "Add to Favorites"}
              className={`w-[22px] h-[22px] sm:w-6 sm:h-6 p-1 rounded flex items-center justify-center transition-colors ${
                isFavorite
                  ? "bg-red-700 text-white hover:bg-red-600 border border-transparent"
                  : "bg-black/80 text-white hover:bg-[#222222] border border-white/20 hover:border-[#2a2a2a]"
              }`}
            >
              <Heart className={`w-3 h-3 sm:w-3.5 sm:h-3.5 ${isFavorite ? "fill-current" : ""}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={isDuplicate ? -1 : undefined}
              onClick={handleToggleWatchlist}
              disabled={isAdding}
              aria-label={isAdded ? `Remove ${item.title} from My List` : `Add ${item.title} to My List`}
              title={isAdded ? "Remove from My List" : "Add to My List"}
              className={`w-[22px] h-[22px] sm:w-6 sm:h-6 p-1 rounded flex items-center justify-center transition-colors ${
                isAdded
                  ? "bg-red-700 text-white hover:bg-red-600 shadow-md shadow-red-950/50 border border-transparent"
                  : "bg-black/80 text-white hover:bg-[#222222] border border-white/20 hover:border-[#2a2a2a]"
              }`}
            >
              {isAdded ? (
                <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
              ) : (
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      <div>
        <h3 className="text-[12px] sm:text-[13px] font-bold text-white truncate group-hover:text-red-400 transition-colors leading-snug">
          {item.title}
        </h3>
        <div className="flex justify-between items-center text-[11px] text-gray-400 mt-0.5">
          <span>{item.year}</span>
          {item.duration && <span className="truncate ml-1">{item.duration}</span>}
        </div>
      </div>
    </Link>
  );
}

const MovieCard = memo(MovieCardBase);
export default MovieCard;

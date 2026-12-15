'use client';

import { MediaItem } from "../types";
import Link from "next/link";
import { Star, Film } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppContext } from "./MediaContext";
import { optimizeImageUrl } from "../utils/image";
import ResilientImage from "./ResilientImage";

interface PopularOfWeekProps {
  items: MediaItem[];
}

export default function PopularOfWeek({ items }: PopularOfWeekProps) {
  const { t } = useTranslation();
  const { adDirectLink } = useAppContext();

  if (!items || items.length === 0) return null;

  return (
    <div className="mb-12 -mx-6 md:-mx-10 overflow-hidden pause-marquee">
      <h2 className="text-2xl md:text-3xl font-black text-white tracking-tight mb-6 px-6 md:px-10">
        {t("discover.popular_of_week", "Popular Of The Week")}
      </h2>
      <div className="flex w-max animate-marquee gap-4 md:gap-6 pb-4 px-6 md:px-10">
        {[...items, ...items].map((item, index) => {
          const isDuplicate = index >= items.length;
          const originalIndex = index % items.length;
          const number = originalIndex + 1;
          const displayGenres = item.genres && item.genres.length > 0 
            ? item.genres 
            : (item.genre ? item.genre.split(',').map(g => g.trim()) : []);

          const watchPath = item.type?.toLowerCase() === "tv" || item.type?.toLowerCase() === "series" || item.type?.toLowerCase() === "tv_show"
            ? `/tv/${item.slug || item.id}`
            : `/movie/${item.slug || item.id}`;
          const optimizedSrc = optimizeImageUrl(item.imageUrl, "poster");

          return (
            <Link
              key={`${item.id}-${index}`}
              href={watchPath}
              onClick={() => {
                if (adDirectLink) {
                  const newWin = window.open(adDirectLink, '_blank');
                  if (newWin) {
                    newWin.blur();
                    window.focus();
                  }
                }
              }}
              className="flex items-center flex-shrink-0 group w-[300px] md:w-[350px] pl-4 md:pl-0"
              aria-hidden={isDuplicate || undefined}
              tabIndex={isDuplicate ? -1 : undefined}
              ref={(el) => {
                if (el) el.inert = isDuplicate;
              }}
            >
              {/* Number */}
              <div aria-hidden="true" className="text-[120px] md:text-[180px] font-black leading-none text-[#2a2a2a] select-none tracking-tighter w-[60px] md:w-[90px] flex-shrink-0 -mr-4 md:-mr-8 z-0 flex justify-end overflow-visible">
                {number}
              </div>
              
              {/* Poster */}
              <div className="relative w-[100px] md:w-[120px] aspect-[2/3] rounded-lg overflow-hidden flex-shrink-0 shadow-[0_0_15px_rgba(0,0,0,0.5)] z-10 bg-[#1a1a1a]">
                <ResilientImage
                  src={optimizedSrc}
                  alt={item.title}
                  fill
                  sizes="120px"
                  referrerPolicy="no-referrer"
                  className="object-cover group-hover:scale-105 transition-transform duration-300"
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
                    <div className="w-full h-full bg-[#1a1a1a] flex items-center justify-center p-2 text-center">
                      <Film className="w-6 h-6 text-gray-600" aria-hidden="true" />
                    </div>
                  }
                />
              </div>
              
              {/* Details */}
              <div className="flex flex-col gap-1.5 ml-3 md:ml-4 flex-1 min-w-0 z-10">
                <div>
                  <span className="px-1.5 py-0.5 border border-gray-500 rounded text-[10px] font-bold text-gray-200 bg-[#111]">
                    {item.quality || "HD"}
                  </span>
                </div>
                <h3 className="text-white font-bold text-sm md:text-base truncate group-hover:text-yellow-400 transition-colors">
                  {item.title}
                </h3>
                <div className="flex items-center gap-1.5 text-xs text-gray-300 truncate">
                  <div className="w-1 h-1 bg-gray-400 flex-shrink-0" aria-hidden="true" />
                  <span className="truncate">{displayGenres.join(" • ")}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-300 mt-0.5">
                  <div className="flex items-center text-yellow-400 font-medium">
                    <Star className="w-3.5 h-3.5 fill-current mr-1" aria-hidden="true" />
                    {item.rating || "N/A"}
                  </div>
                  <span aria-hidden="true">|</span>
                  <span>{item.type === "MOVIE" ? "Movie" : "TV"}</span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

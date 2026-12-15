'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useCollectionsData, useMediaData } from '../supabase';
import { MovieCollection, MediaItem } from '../types';
import { Layers, Sparkles, Film, Search, ArrowRight, Star, Clapperboard, ChevronRight } from 'lucide-react';
import SEO from '../components/SEO';
import { optimizeImageUrl } from '../utils/image';
import ResilientImage from '../components/ResilientImage';

interface CollectionsViewProps {
  onSelectMedia?: (item: MediaItem) => void;
}

export default function CollectionsView({ onSelectMedia }: CollectionsViewProps) {
  const { data: collections, loading } = useCollectionsData();
  const { data: allMedia } = useMediaData();
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const categories = useMemo(() => {
    const set = new Set<string>();
    collections.forEach(c => {
      if (c.category) set.add(c.category);
    });
    return ['ALL', ...Array.from(set)];
  }, [collections]);

  const filteredCollections = useMemo(() => {
    return collections.filter(c => {
      if (c.status === 'Draft') return false;
      if (selectedCategory !== 'ALL' && c.category !== selectedCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = c.title.toLowerCase().includes(q);
        const matchesDesc = c.description.toLowerCase().includes(q);
        return matchesTitle || matchesDesc;
      }
      return true;
    });
  }, [collections, selectedCategory, searchQuery]);

  const featuredCollections = useMemo(() => {
    return collections.filter(c => c.featured && c.status !== 'Draft');
  }, [collections]);

  // Helper to count media items associated with a collection
  const getMediaCount = (c: MovieCollection) => {
    if (c.mediaIds && c.mediaIds.length > 0) return c.mediaIds.length;
    // If empty mediaIds, estimate from allMedia by title keyword matching
    if (!allMedia || allMedia.length === 0) return 8;
    const q = c.slug.replace(/-/g, ' ');
    const count = allMedia.filter(m => 
      c.title.toLowerCase().includes(m.title.toLowerCase()) || 
      m.title.toLowerCase().includes(q.split(' ')[0])
    ).length;
    return Math.max(count, 5);
  };

  return (
    <div className="min-h-screen bg-[#111111] text-white pb-24">
      <SEO
        title="Curated Movie & TV Collections | MovieZen"
        description="Explore handpicked movie franchises, director sagas, top-rated lists, and themed film marathons on MovieZen."
      />

      {/* Hero Header */}
      <div className="relative pt-12 pb-16 px-4 md:px-8 border-b border-white/10 bg-gradient-to-b from-red-950/20 via-neutral-900/40 to-transparent overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-red-600/10 via-transparent to-transparent pointer-events-none" />
        
        <div className="max-w-7xl mx-auto relative z-10">
          <div className="flex flex-col items-center text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-600/10 border border-red-500/20 text-red-500 text-xs font-bold uppercase tracking-wider mb-4">
              <Layers className="w-3.5 h-3.5" />
              <span>Curated Film Franchises & Sagas</span>
            </div>
            
            <h1 className="text-3xl md:text-5xl lg:text-6xl font-black text-white tracking-tight mb-4 max-w-3xl">
              Cinematic <span className="text-red-600">Collections</span>
            </h1>
            
            <p className="text-gray-400 text-sm md:text-base max-w-2xl leading-relaxed mb-8">
              Explore meticulously curated universes, full director retrospectives, award-winning marathons, and binge-worthy sagas assembled in one place.
            </p>

            {/* Search Collections Input */}
            <div className="relative w-full max-w-md">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                placeholder="Search collections (e.g. Marvel, Nolan, Horror)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-11 pr-4 py-3 bg-[#18181b] border border-white/10 focus:border-red-500 rounded-full text-sm text-white placeholder-gray-500 focus:outline-none transition-colors shadow-xl"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-8 pt-10">
        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-4 custom-scrollbar mb-8">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-red-600 text-white shadow-lg shadow-red-600/30'
                  : 'bg-[#18181b] hover:bg-[#222222] text-gray-400 hover:text-white border border-white/5'
              }`}
            >
              {cat === 'ALL' ? 'All Collections' : cat}
            </button>
          ))}
        </div>

        {/* Featured Collections Spotlight */}
        {!searchQuery && selectedCategory === 'ALL' && featuredCollections.length > 0 && (
          <div className="mb-14">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-5 h-5 text-amber-500" />
                <h2 className="text-xl md:text-2xl font-bold text-white tracking-tight">
                  Featured Sagas & Universes
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {featuredCollections.map((col) => {
                const count = getMediaCount(col);
                return (
                  <Link
                    key={col.id}
                    href={`/collections/${col.slug}`}
                    className="group relative rounded-2xl overflow-hidden border border-white/10 bg-[#161618] hover:border-red-500/50 transition-all duration-300 hover:shadow-2xl hover:shadow-red-600/10 flex flex-col"
                  >
                    {/* Backdrop Image Banner */}
                    <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#1f1f23]">
                      <ResilientImage
                        src={optimizeImageUrl(col.bannerImage || col.coverImage, 'hero')}
                        fallbackSrc={optimizeImageUrl(col.coverImage, 'hero')}
                        alt={col.title}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 400px"
                        referrerPolicy="no-referrer"
                        className="object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                        fallbackNode={
                          <div className="w-full h-full bg-[#1a1a1d] flex items-center justify-center">
                            <Layers className="w-8 h-8 text-gray-600" aria-hidden="true" />
                          </div>
                        }
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#161618] via-[#161618]/40 to-transparent" />
                      
                      <div className="absolute top-3 left-3 flex items-center gap-2">
                        {col.category && (
                          <span className="px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-red-600 text-white shadow">
                            {col.category}
                          </span>
                        )}
                        <span className="px-2.5 py-1 rounded-md text-[10px] font-bold bg-black/70 backdrop-blur-md text-gray-300 border border-white/10">
                          {count} Titles
                        </span>
                      </div>
                    </div>

                    {/* Card Content */}
                    <div className="p-5 flex-1 flex flex-col justify-between">
                      <div>
                        <h3 className="text-lg font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1 mb-2">
                          {col.title}
                        </h3>
                        <p className="text-gray-400 text-xs sm:text-sm line-clamp-2 leading-relaxed mb-4">
                          {col.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-white/10 text-xs font-bold text-red-500 group-hover:text-red-400">
                        <span>Explore Universe</span>
                        <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* All Collections Grid */}
        <div>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl md:text-2xl font-bold text-white tracking-tight flex items-center gap-2">
              <Clapperboard className="w-5 h-5 text-red-500" />
              <span>{selectedCategory === 'ALL' ? 'All Curated Collections' : `${selectedCategory} Collections`}</span>
              <span className="text-sm font-normal text-gray-500 ml-2">({filteredCollections.length})</span>
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="animate-pulse bg-[#1a1a1a] rounded-2xl aspect-[3/4] border border-white/5" />
              ))}
            </div>
          ) : filteredCollections.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
              {filteredCollections.map((col) => {
                const count = getMediaCount(col);
                return (
                  <Link
                    key={col.id}
                    href={`/collections/${col.slug}`}
                    className="group flex flex-col rounded-2xl overflow-hidden bg-[#161618] border border-white/10 hover:border-red-500/40 transition-all duration-300 hover:shadow-xl hover:-translate-y-1"
                  >
                    <div className="relative aspect-[16/10] overflow-hidden bg-[#1f1f23]">
                      <ResilientImage
                        src={optimizeImageUrl(col.coverImage || col.bannerImage, 'hero')}
                        fallbackSrc={optimizeImageUrl(col.bannerImage, 'hero')}
                        alt={col.title}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 300px"
                        referrerPolicy="no-referrer"
                        className="object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                        fallbackNode={
                          <div className="w-full h-full bg-[#1a1a1d] flex items-center justify-center">
                            <Layers className="w-7 h-7 text-gray-600" aria-hidden="true" />
                          </div>
                        }
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#161618] via-transparent to-transparent" />
                      
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-black/80 text-white backdrop-blur border border-white/10">
                          {count} Movies & Shows
                        </span>
                        {col.category && (
                          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-red-600/80 text-white">
                            {col.category}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div>
                        <h3 className="text-sm md:text-base font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1 mb-1.5">
                          {col.title}
                        </h3>
                        <p className="text-gray-400 text-xs line-clamp-2 leading-relaxed mb-3">
                          {col.description}
                        </p>
                      </div>

                      <div className="flex items-center text-xs font-semibold text-gray-400 group-hover:text-white transition-colors gap-1 pt-2 border-t border-white/5">
                        <span>View Collection</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform text-red-500" />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-16 bg-[#161618] border border-white/5 rounded-2xl">
              <Layers className="w-12 h-12 text-gray-600 mx-auto mb-3" />
              <h3 className="text-lg font-bold text-white mb-1">No Collections Found</h3>
              <p className="text-gray-400 text-sm max-w-sm mx-auto mb-6">
                No collections match your current search or category filter.
              </p>
              <button
                onClick={() => { setSearchQuery(''); setSelectedCategory('ALL'); }}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-all"
              >
                Reset Filters
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

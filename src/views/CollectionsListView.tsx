'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { Layers, Film, Search, Sparkles, ChevronRight, Play } from 'lucide-react';
import { MediaItem, MediaCollection } from '../types';
import { useCollections } from '../services/collections';
import Pagination from '../components/Pagination';
import SEO from '../components/SEO';
import { optimizeImageUrl } from '../utils/image';
import ResilientImage from '../components/ResilientImage';

interface CollectionsListViewProps {
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
}

export default function CollectionsListView({ onSelectMedia, customMedia = [] }: CollectionsListViewProps) {
  const { collections, loading } = useCollections();
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const itemsPerPage = 12;

  // Extract categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    collections.forEach((c) => {
      if (c.category) set.add(c.category);
    });
    return ['All', ...Array.from(set)];
  }, [collections]);

  // Featured collection for hero banner
  const featuredCollection = useMemo(() => {
    return collections.find((c) => c.featured) || collections[0];
  }, [collections]);

  // Filtered collections
  const filteredCollections = useMemo(() => {
    return collections.filter((c) => {
      const matchCat = selectedCategory === 'All' || c.category === selectedCategory;
      const matchQuery =
        !searchQuery.trim() ||
        c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.category && c.category.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchCat && matchQuery;
    });
  }, [collections, selectedCategory, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, searchQuery]);

  const totalPages = Math.ceil(filteredCollections.length / itemsPerPage);

  const displayedCollections = useMemo(
    () => filteredCollections.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [filteredCollections, currentPage]
  );

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    const anchor = document.getElementById('collections-grid-top');
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Helper to get preview posters for a collection
  const getCollectionPreviewMedia = (col: MediaCollection): MediaItem[] => {
    if (!customMedia || customMedia.length === 0) return [];
    if (col.itemIds && col.itemIds.length > 0) {
      const matched = customMedia.filter((m) => col.itemIds.includes(m.id) || col.itemIds.includes(m.slug || ''));
      if (matched.length > 0) return matched.slice(0, 4);
    }
    // If no specific itemIds assigned, derive matching movies by title/genre keywords
    const keywords = col.title.toLowerCase().split(' ').filter((w) => w.length > 3);
    const related = customMedia.filter((m) => {
      const t = m.title.toLowerCase();
      const g = (m.genre || '').toLowerCase();
      return keywords.some((k) => t.includes(k) || g.includes(k));
    });
    return (related.length > 0 ? related : customMedia).slice(0, 4);
  };

  return (
    <div className="flex-grow flex flex-col w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-in fade-in duration-300">
      <SEO
        title="Curated Movie Collections & Sagas | MovieZen"
        description="Explore handpicked movie sagas, cinematic universes, director filmographies, and curated streaming collections on MovieZen."
      />

      {/* Page Title & Breadcrumb */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 text-xs text-red-500 font-bold uppercase tracking-wider mb-2">
            <Layers className="w-4 h-4" />
            <span>Curated Anthologies</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-white tracking-tight">
            Movie & TV Collections
          </h1>
          <p className="text-gray-400 text-sm sm:text-base mt-1 max-w-2xl">
            Dive into complete film sagas, cinematic universes, director retrospectives, and themed binge-lists.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-72">
          <input
            type="text"
            placeholder="Search collections..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#18181b] border border-[#2a2a2a] text-white rounded-full pl-10 pr-4 py-2.5 text-sm focus:outline-none focus:border-red-500 transition-colors"
          />
          <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-3" />
        </div>
      </div>

      {/* Featured Collection Hero Banner */}
      {featuredCollection && selectedCategory === 'All' && !searchQuery.trim() && (
        <div className="relative rounded-3xl overflow-hidden mb-12 border border-white/10 shadow-2xl group">
          <div className="absolute inset-0 z-0">
            <ResilientImage
              src={optimizeImageUrl(featuredCollection.backdropUrl || featuredCollection.posterUrl, 'hero')}
              fallbackSrc={optimizeImageUrl(featuredCollection.posterUrl, 'hero')}
              alt={featuredCollection.title}
              fill
              priority
              sizes="(max-width: 1280px) 100vw, 1280px"
              referrerPolicy="no-referrer"
              className="object-cover group-hover:scale-105 transition-transform duration-700 brightness-[0.4]"
              fallbackNode={<div className="w-full h-full bg-[#18181b]" />}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-[#111111]/70 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#111111] via-[#111111]/60 to-transparent" />
          </div>

          <div className="relative z-10 p-6 sm:p-10 md:p-12 flex flex-col justify-end min-h-[380px] max-w-3xl">
            <div className="flex items-center gap-2 mb-3">
              <span className="px-3 py-1 bg-red-600 text-white text-xs font-black uppercase rounded-full tracking-wider flex items-center gap-1.5 shadow-lg shadow-red-600/40">
                <Sparkles className="w-3 h-3" />
                Featured Collection
              </span>
              {featuredCollection.category && (
                <span className="px-3 py-1 bg-white/10 backdrop-blur-md text-gray-200 text-xs font-bold rounded-full border border-white/10">
                  {featuredCollection.category}
                </span>
              )}
            </div>

            <h2 className="text-2xl sm:text-4xl md:text-5xl font-black text-white mb-3 tracking-tight drop-shadow-md">
              {featuredCollection.title}
            </h2>

            <p className="text-gray-300 text-sm sm:text-base leading-relaxed mb-6 line-clamp-2 md:line-clamp-3">
              {featuredCollection.description}
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <Link
                href={`/collections/${featuredCollection.slug}`}
                className="px-6 py-3 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl flex items-center gap-2 text-sm shadow-xl shadow-red-600/30 transition-all hover:scale-105"
              >
                <Play className="w-4 h-4 fill-white" />
                Explore Collection
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Category Filter Pills */}
      <div id="collections-grid-top" className="scroll-mt-24 flex items-center gap-2 overflow-x-auto pb-4 mb-8 custom-scrollbar">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all cursor-pointer ${
              selectedCategory === cat
                ? 'bg-red-600 text-white shadow-lg shadow-red-600/30'
                : 'bg-[#18181b] text-gray-400 hover:text-white hover:bg-[#222222] border border-[#2a2a2a]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Collections Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <div className="w-10 h-10 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : filteredCollections.length > 0 ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayedCollections.map((col) => {
              const previewMedia = getCollectionPreviewMedia(col);
              const coverSrc = optimizeImageUrl(col.backdropUrl || col.posterUrl, 'hero');
              return (
                <Link
                  key={col.id}
                  href={`/collections/${col.slug}`}
                  className="group flex flex-col bg-[#161618] border border-[#2a2a2a] hover:border-red-500/50 rounded-2xl overflow-hidden transition-all duration-300 hover:shadow-2xl hover:shadow-red-950/30 hover:-translate-y-1"
                >
                  {/* Backdrop Cover */}
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#222222]">
                    <ResilientImage
                      src={coverSrc}
                      fallbackSrc={optimizeImageUrl(col.posterUrl, 'hero')}
                      alt={col.title}
                      fill
                      sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 400px"
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="object-cover group-hover:scale-105 transition-transform duration-500"
                      fallbackNode={
                        <div className="w-full h-full bg-[#1a1a1d] flex items-center justify-center">
                          <Layers className="w-8 h-8 text-gray-600" aria-hidden="true" />
                        </div>
                      }
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#161618] via-[#161618]/30 to-transparent" />

                    {col.category && (
                      <div className="absolute top-3 left-3 bg-[#111111]/80 backdrop-blur-md text-red-400 border border-white/10 text-[10px] font-black uppercase px-2.5 py-1 rounded-md">
                        {col.category}
                      </div>
                    )}

                    {col.featured && (
                      <div className="absolute top-3 right-3 bg-red-600 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-md flex items-center gap-1 shadow-md">
                        <Sparkles className="w-2.5 h-2.5" />
                        Featured
                      </div>
                    )}
                  </div>

                  {/* Content Info */}
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-lg font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1 mb-2">
                        {col.title}
                      </h3>
                      <p className="text-xs text-gray-400 line-clamp-2 leading-relaxed mb-4">
                        {col.description}
                      </p>
                    </div>

                    {/* Preview poster thumbnails */}
                    <div>
                      <div className="flex items-center justify-between text-xs text-gray-400 mb-2">
                        <span className="font-semibold flex items-center gap-1.5 text-gray-300">
                          <Film className="w-3.5 h-3.5 text-red-500" />
                          {col.itemIds?.length > 0 ? `${col.itemIds.length} Titles` : 'Curated Titles'}
                        </span>
                        <span className="text-red-400 group-hover:translate-x-1 transition-transform flex items-center gap-0.5 font-bold">
                          View Saga <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </div>

                      {previewMedia.length > 0 && (
                        <div className="flex items-center gap-2 pt-2 border-t border-[#2a2a2a]/60">
                          {previewMedia.map((m) => {
                            const thumbSrc = optimizeImageUrl(m.imageUrl, 'thumb');
                            return (
                              <div
                                key={m.id}
                                className="relative w-12 h-16 rounded-md overflow-hidden bg-[#222222] shrink-0 border border-white/5"
                              >
                                <ResilientImage
                                  src={thumbSrc}
                                  alt={m.title}
                                  fill
                                  sizes="48px"
                                  referrerPolicy="no-referrer"
                                  loading="lazy"
                                  className="object-cover"
                                  tmdbFallback={{
                                    tmdbId: m.tmdbId,
                                    title: m.title,
                                    year: m.year,
                                    mediaType: m.type,
                                    kind: 'poster',
                                    variant: 'thumb',
                                  }}
                                  fallbackNode={
                                    <div className="w-full h-full bg-[#1a1a1a] flex items-center justify-center">
                                      <Film className="w-3.5 h-3.5 text-gray-600" aria-hidden="true" />
                                    </div>
                                  }
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredCollections.length}
            itemsPerPage={itemsPerPage}
            itemLabel="collections"
            onPageChange={paginate}
          />
        </>
      ) : (
        <div className="text-center py-16 bg-[#161618] border border-[#2a2a2a] rounded-2xl p-8">
          <Layers className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <h3 className="text-lg font-bold text-white mb-1">No Collections Found</h3>
          <p className="text-sm text-gray-400 mb-4">
            No collections matched &ldquo;{searchQuery}&rdquo;. Try another keyword or browse all categories.
          </p>
          <button
            onClick={() => {
              setSelectedCategory('All');
              setSearchQuery('');
            }}
            className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-500 transition-colors"
          >
            Clear Filters
          </button>
        </div>
      )}
    </div>
  );
}

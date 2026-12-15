'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Layers, Film, Share2, Sparkles, Star, Play } from 'lucide-react';
import { MediaItem } from '../types';
import { useCollections } from '../services/collections';
import MovieCard from '../components/MovieCard';
import Pagination from '../components/Pagination';
import SEO from '../components/SEO';
import toast from 'react-hot-toast';
import { optimizeImageUrl } from '../utils/image';
import ResilientImage from '../components/ResilientImage';

interface CollectionDetailViewProps {
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
}

export default function CollectionDetailView({ onSelectMedia, customMedia = [] }: CollectionDetailViewProps) {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug;
  const router = useRouter();
  const { collections, loading } = useCollections();
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 32;

  const collection = useMemo(() => {
    return collections.find((c) => c.slug === slug || c.id === slug);
  }, [collections, slug]);

  // Find all items belonging to this collection
  const collectionItems = useMemo(() => {
    if (!collection || !customMedia || customMedia.length === 0) return [];

    if (collection.itemIds && collection.itemIds.length > 0) {
      const explicit = customMedia.filter((m) =>
        collection.itemIds.includes(m.id) || collection.itemIds.includes(m.slug || '')
      );
      if (explicit.length > 0) return explicit;
    }

    // Keyword matching fallback
    const keywords = collection.title.toLowerCase().split(' ').filter((w) => w.length > 3);
    const matched = customMedia.filter((m) => {
      const t = m.title.toLowerCase();
      const g = (m.genre || '').toLowerCase();
      const d = (m.description || '').toLowerCase();
      return keywords.some((k) => t.includes(k) || g.includes(k) || d.includes(k));
    });

    return matched.length > 0 ? matched : customMedia.slice(0, 8);
  }, [collection, customMedia]);

  useEffect(() => {
    setCurrentPage(1);
  }, [slug]);

  const totalPages = Math.ceil(collectionItems.length / itemsPerPage);
  const paginatedItems = useMemo(
    () => collectionItems.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [collectionItems, currentPage]
  );

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    const anchor = document.getElementById('collection-catalog-top');
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      toast.success('Collection link copied to clipboard!');
    }
  };

  if (loading) {
    return (
      <div className="flex-grow flex items-center justify-center py-24 text-white">
        <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!collection) {
    return (
      <div className="flex-grow flex flex-col items-center justify-center py-20 px-4 text-center">
        <Layers className="w-16 h-16 text-gray-600 mb-4" />
        <h2 className="text-2xl font-bold text-white mb-2">Collection Not Found</h2>
        <p className="text-gray-400 mb-6 max-w-md">
          The requested movie collection does not exist or has been updated.
        </p>
        <Link
          href="/collections"
          className="px-6 py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl transition-all"
        >
          Back to All Collections
        </Link>
      </div>
    );
  }

  return (
    <div className="flex-grow flex flex-col w-full pb-16 animate-in fade-in duration-300">
      <SEO
        title={`${collection.title} - Complete Movie Collection | MovieZen`}
        description={collection.description || `Watch all movies and TV shows from ${collection.title} in HD on MovieZen.`}
        image={collection.backdropUrl || collection.posterUrl}
      />

      {/* Hero Header */}
      <div className="relative w-full overflow-hidden bg-[#111111] border-b border-white/10 min-h-[420px] md:min-h-[500px] flex items-end">
        {/* Backdrop Image */}
        <div className="absolute inset-0 z-0">
          <ResilientImage
            src={optimizeImageUrl(collection.backdropUrl || collection.posterUrl, 'hero')}
            fallbackSrc={optimizeImageUrl(collection.posterUrl, 'hero')}
            alt={collection.title}
            fill
            priority
            sizes="100vw"
            referrerPolicy="no-referrer"
            className="object-cover brightness-[0.35] scale-105"
            fallbackNode={<div className="w-full h-full bg-[#141416]" />}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111111] via-[#111111]/80 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#111111] via-[#111111]/60 to-transparent" />
        </div>

        {/* Content Inside Hero */}
        <div className="relative z-10 w-full max-w-[1600px] mx-auto px-4 sm:px-6 md:px-10 py-10 sm:py-16">
          <Link
            href="/collections"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-gray-400 hover:text-white transition-colors mb-6 group bg-black/40 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/10 w-fit"
          >
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            <span>All Collections</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2.5 mb-3">
            {collection.category && (
              <span className="px-3 py-1 bg-red-600 text-white text-xs font-black uppercase rounded-full shadow-lg shadow-red-600/40 tracking-wider">
                {collection.category}
              </span>
            )}
            <span className="px-3 py-1 bg-white/10 backdrop-blur-md text-gray-300 text-xs font-semibold rounded-full border border-white/10 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-red-400" />
              {collectionItems.length} Titles
            </span>
            {collection.featured && (
              <span className="px-3 py-1 bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-bold rounded-full flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-400" />
                Featured Anthology
              </span>
            )}
          </div>

          <h1 className="text-3xl sm:text-5xl md:text-6xl font-black text-white tracking-tight drop-shadow-lg mb-4 max-w-4xl">
            {collection.title}
          </h1>

          <p className="text-gray-300 text-sm sm:text-base md:text-lg leading-relaxed max-w-3xl mb-8 drop-shadow">
            {collection.description}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {collectionItems.length > 0 && (
              <button
                onClick={() => onSelectMedia(collectionItems[0])}
                className="px-6 py-3 bg-red-600 hover:bg-red-500 text-white font-bold rounded-xl flex items-center gap-2 text-sm shadow-xl shadow-red-600/30 transition-all hover:scale-105 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                Start Watching ({collectionItems[0].title})
              </button>
            )}
            <button
              onClick={handleShare}
              className="px-4 py-3 bg-[#18181b]/80 hover:bg-[#252528] text-gray-200 font-semibold rounded-xl border border-white/10 flex items-center gap-2 text-sm backdrop-blur-md transition-all cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              Share Collection
            </button>
          </div>
        </div>
      </div>

      {/* Media Grid Section */}
      <div id="collection-catalog-top" className="scroll-mt-24 w-full max-w-[1600px] mx-auto px-4 sm:px-6 md:px-10 py-10">
        <div className="flex items-center justify-between mb-8 pb-4 border-b border-[#2a2a2a]">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <Film className="w-5 h-5 text-red-500" />
              Anthology Tracklist ({collectionItems.length})
            </h2>
            <p className="text-gray-400 text-xs sm:text-sm mt-0.5">
              Available in 1080p Full HD with English subtitles.
            </p>
          </div>
        </div>

        {collectionItems.length > 0 ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 sm:gap-4">
              {paginatedItems.map((item, idx) => (
                <div key={item.id} className="relative group">
                  <div className="absolute top-2 left-2 z-20 w-6 h-6 rounded-full bg-black/80 backdrop-blur-md text-white text-[11px] font-black flex items-center justify-center border border-white/20 shadow-md">
                    #{(currentPage - 1) * itemsPerPage + idx + 1}
                  </div>
                  <MovieCard item={item} onClick={() => onSelectMedia(item)} />
                </div>
              ))}
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={collectionItems.length}
              itemsPerPage={itemsPerPage}
              onPageChange={paginate}
            />
          </>
        ) : (
          <div className="text-center py-16 bg-[#161618] border border-[#2a2a2a] rounded-2xl p-8">
            <Film className="w-12 h-12 text-gray-600 mx-auto mb-3" />
            <h3 className="text-base font-bold text-white mb-1">No Movies Added Yet</h3>
            <p className="text-xs text-gray-400 max-w-md mx-auto mb-4">
              The administrator has not attached movies to this collection yet. Browse other collections or discover movies.
            </p>
            <Link
              href="/discover"
              className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-500 transition-colors inline-block"
            >
              Explore Discover
            </Link>
          </div>
        )}

        {/* Other Collections Carousel / Recommendations */}
        <div className="mt-16 pt-10 border-t border-[#2a2a2a]">
          <h3 className="text-xl font-bold text-white mb-6">More Curated Collections</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {collections
              .filter((c) => c.id !== collection.id)
              .slice(0, 4)
              .map((c) => (
                <Link
                  key={c.id}
                  href={`/collections/${c.slug}`}
                  className="group p-4 bg-[#161618] border border-[#2a2a2a] hover:border-red-500/40 rounded-xl transition-all flex flex-col justify-between"
                >
                  <div className="relative aspect-[16/9] w-full rounded-lg overflow-hidden bg-[#222222] mb-3">
                    <ResilientImage
                      src={optimizeImageUrl(c.backdropUrl || c.posterUrl, 'hero')}
                      fallbackSrc={optimizeImageUrl(c.posterUrl, 'hero')}
                      alt={c.title}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 300px"
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="object-cover group-hover:scale-105 transition-transform"
                      fallbackNode={
                        <div className="w-full h-full bg-[#1a1a1d] flex items-center justify-center">
                          <Layers className="w-6 h-6 text-gray-600" aria-hidden="true" />
                        </div>
                      }
                    />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-red-400 uppercase tracking-wider block mb-1">
                      {c.category || 'Collection'}
                    </span>
                    <h4 className="text-sm font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1">
                      {c.title}
                    </h4>
                  </div>
                </Link>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

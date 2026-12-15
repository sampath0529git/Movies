'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Film, Tv, Clapperboard, User } from 'lucide-react';
import { MediaItem } from '../types';
import {
  compareMediaByReleaseDateDesc,
  findMatchingActorName,
  getMediaByActor,
  normalizeActorName,
} from '../supabase';
import MovieCard from '../components/MovieCard';
import Pagination from '../components/Pagination';
import SEO from '../components/SEO';
import ResilientImage from '../components/ResilientImage';

interface ActorViewProps {
  onSelectMedia: (item: MediaItem) => void;
  customMedia?: MediaItem[];
}

export default function ActorView({ onSelectMedia, customMedia = [] }: ActorViewProps) {
  const params = useParams<{ name: string }>();
  const router = useRouter();
  const rawName = params?.name || '';
  const decodedName = useMemo(() => {
    try {
      return decodeURIComponent(rawName).trim();
    } catch {
      return rawName.trim();
    }
  }, [rawName]);

  const [remoteItems, setRemoteItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actorImage, setActorImage] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'MOVIE' | 'TV'>('ALL');
  const [sortBy, setSortBy] = useState<'default' | 'newest' | 'rating' | 'title'>('default');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 32;

  // Query all matching movies & TV shows on the website for this actor
  useEffect(() => {
    let active = true;
    const loadActorMedia = async () => {
      if (!decodedName) {
        setRemoteItems([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const items = await getMediaByActor(decodedName);
        if (active) {
          setRemoteItems(items);
        }
      } catch (err) {
        console.error('Failed to load actor media:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadActorMedia();
    return () => {
      active = false;
    };
  }, [decodedName]);

  // Combine Supabase/WP full query results with already-loaded context items (deduplicated)
  const actorItems = useMemo(() => {
    const target = normalizeActorName(decodedName);
    if (!target) return [];

    const mergedMap = new Map<string, MediaItem>();
    for (const item of remoteItems) {
      mergedMap.set(item.id, item);
    }
    for (const item of customMedia) {
      if (item.status === 'Draft') continue;
      if (!mergedMap.has(item.id) && findMatchingActorName(item.cast, target)) {
        mergedMap.set(item.id, item);
      }
    }

    return Array.from(mergedMap.values());
  }, [remoteItems, customMedia, decodedName]);

  // Resolve canonical actor name capitalization from matched cast entries
  const displayName = useMemo(() => {
    for (const item of actorItems) {
      const exact = findMatchingActorName(item.cast, decodedName);
      if (exact) return exact;
    }
    if (decodedName.includes('-') && !decodedName.includes(' ')) {
      return decodedName
        .split('-')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ');
    }
    return decodedName || 'Actor';
  }, [actorItems, decodedName]);

  const primaryCredit = actorItems[0];
  const primaryTmdbId = String(primaryCredit?.tmdbId || '').trim();
  const primaryMediaType = primaryCredit?.type || '';
  const primaryTitle = String(primaryCredit?.title || '').trim();
  const primaryYear = String(primaryCredit?.year || '').trim();

  // Fetch actor portrait via server API (same source as CastMember)
  useEffect(() => {
    let mounted = true;
    if (!displayName) return;

    const fetchPortrait = async () => {
      try {
        const qs = new URLSearchParams({
          name: displayName,
          size: 'large',
        });
        if (primaryTmdbId) qs.set('tmdbId', primaryTmdbId);
        if (primaryMediaType) qs.set('type', primaryMediaType);
        if (primaryTitle) qs.set('title', primaryTitle);
        if (primaryYear) qs.set('year', primaryYear);

        let localKey = '';
        try {
          localKey = (window.localStorage.getItem('tmdbApiKey') || '').trim();
        } catch {}

        const res = await fetch(`/api/actor-photo?${qs.toString()}`, {
          headers: localKey ? { 'x-tmdb-api-key': localKey } : undefined,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (mounted && typeof data?.imageUrl === 'string' && data.imageUrl) {
          setActorImage(data.imageUrl);
        }
      } catch (_) {}
    };

    fetchPortrait();
    return () => {
      mounted = false;
    };
  }, [displayName, primaryTmdbId, primaryMediaType, primaryTitle, primaryYear]);

  const movieCount = useMemo(
    () => actorItems.filter((m) => m.type === 'MOVIE').length,
    [actorItems]
  );
  const tvCount = useMemo(
    () => actorItems.filter((m) => m.type === 'TV').length,
    [actorItems]
  );

  const visibleItems = useMemo(() => {
    let list = actorItems.filter((m) => typeFilter === 'ALL' || m.type === typeFilter);
    if (sortBy === 'rating') {
      list = [...list].sort(
        (a, b) => parseFloat(String(b.rating || '0')) - parseFloat(String(a.rating || '0'))
      );
    } else if (sortBy === 'title') {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title));
    } else {
      list = [...list].sort(compareMediaByReleaseDateDesc);
    }
    return list;
  }, [actorItems, typeFilter, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [typeFilter, sortBy, decodedName]);

  const totalPages = Math.ceil(visibleItems.length / itemsPerPage);

  const displayedItems = useMemo(
    () => visibleItems.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage),
    [visibleItems, currentPage]
  );

  const paginate = (pageNumber: number) => {
    setCurrentPage(pageNumber);
    const anchor = document.getElementById('actor-catalog-top');
    if (anchor) {
      anchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const fallbackAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&size=256&background=222222&color=ffffff&format=png`;

  return (
    <div className="p-6 md:p-10 max-w-[1600px] mx-auto w-full flex-grow animate-in fade-in duration-300">
      <SEO
        title={`${displayName} - Movies & TV Shows | MovieZen`}
        description={`Watch all ${actorItems.length} movies and TV shows featuring ${displayName} available on MovieZen in HD.`}
      />

      {/* Back Button */}
      <button
        onClick={() => router.back()}
        className="inline-flex items-center gap-2 text-sm font-semibold text-gray-400 hover:text-white transition-colors mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </button>

      {/* Actor Header Card */}
      <div className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-2xl p-6 md:p-8 mb-8 flex flex-col sm:flex-row items-center sm:items-start gap-6">
        <div className="relative w-28 h-28 md:w-32 md:h-32 rounded-full overflow-hidden bg-[#111111] border-2 border-[#2a2a2a] shrink-0 shadow-xl flex items-center justify-center">
          <ResilientImage
            src={actorImage || fallbackAvatar}
            fallbackSrc={fallbackAvatar}
            alt={displayName}
            fill
            priority
            sizes="(max-width: 768px) 112px, 128px"
            referrerPolicy="no-referrer"
            className="object-cover"
            fallbackNode={<User className="w-12 h-12 text-gray-500" />}
          />
        </div>

        <div className="flex flex-col items-center sm:items-start text-center sm:text-left gap-3 flex-grow">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-red-500">
            <User className="w-3.5 h-3.5" />
            Cast Filmography
          </div>
          <h1 className="text-3xl md:text-4xl font-black text-white tracking-tight">
            {displayName}
          </h1>
          <p className="text-sm text-gray-400">
            All movies and TV shows featuring <span className="text-white font-semibold">{displayName}</span> available on this website.
          </p>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 mt-1">
            <span className="px-3 py-1.5 bg-[#111111] border border-[#2a2a2a] rounded-lg text-xs font-bold text-gray-200 flex items-center gap-1.5">
              <Clapperboard className="w-3.5 h-3.5 text-red-500" />
              {actorItems.length} {actorItems.length === 1 ? 'Title' : 'Titles'}
            </span>
            <span className="px-3 py-1.5 bg-[#111111] border border-[#2a2a2a] rounded-lg text-xs font-bold text-gray-200 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-blue-400" />
              {movieCount} {movieCount === 1 ? 'Movie' : 'Movies'}
            </span>
            <span className="px-3 py-1.5 bg-[#111111] border border-[#2a2a2a] rounded-lg text-xs font-bold text-gray-200 flex items-center gap-1.5">
              <Tv className="w-3.5 h-3.5 text-purple-400" />
              {tvCount} {tvCount === 1 ? 'TV Show' : 'TV Shows'}
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Sort Controls */}
      <div id="actor-catalog-top" className="scroll-mt-24 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div className="flex bg-[#1a1a1a] p-1 rounded-lg border border-[#2a2a2a]">
          <button
            onClick={() => setTypeFilter('ALL')}
            className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors cursor-pointer ${
              typeFilter === 'ALL' ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            All ({actorItems.length})
          </button>
          <button
            onClick={() => setTypeFilter('MOVIE')}
            className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors cursor-pointer ${
              typeFilter === 'MOVIE' ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            Movies ({movieCount})
          </button>
          <button
            onClick={() => setTypeFilter('TV')}
            className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-colors cursor-pointer ${
              typeFilter === 'TV' ? 'bg-red-600 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            TV Shows ({tvCount})
          </button>
        </div>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as any)}
          className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg px-4 py-2 text-sm text-gray-300 font-medium focus:outline-none cursor-pointer"
        >
          <option value="default">Sort: Release Date</option>
          <option value="newest">Sort: Newest Release</option>
          <option value="rating">Sort: Highest Rating</option>
          <option value="title">Sort: Title (A-Z)</option>
        </select>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-10 h-10 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : visibleItems.length > 0 ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3 sm:gap-4">
            {displayedItems.map((item) => (
              <MovieCard
                key={item.id}
                item={item}
                onClick={() => onSelectMedia(item)}
              />
            ))}
          </div>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={visibleItems.length}
            itemsPerPage={itemsPerPage}
            onPageChange={paginate}
          />
        </>
      ) : (
        <div className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-2xl p-12 text-center">
          <Film className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-white mb-2">
            No {typeFilter === 'MOVIE' ? 'Movies' : typeFilter === 'TV' ? 'TV Shows' : 'Titles'} Found
          </h2>
          <p className="text-sm text-gray-400 mb-6 max-w-md mx-auto">
            No {typeFilter === 'ALL' ? 'movies or TV shows' : typeFilter === 'MOVIE' ? 'movies' : 'TV shows'} featuring {displayName} were found on this website.
          </p>
          <Link
            href="/discover"
            className="inline-block px-6 py-2.5 bg-red-600 hover:bg-red-500 text-white text-sm font-bold rounded-lg transition-colors"
          >
            Browse All Titles
          </Link>
        </div>
      )}
    </div>
  );
}

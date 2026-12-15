'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import ResilientImage from './ResilientImage';

interface CastMemberProps {
  name: string;
  tmdbId?: string;
  mediaType?: 'MOVIE' | 'TV';
  title?: string;
  year?: string;
}

const castImageCache = new Map<string, string | null>();
const inFlightRequests = new Map<string, Promise<string | null>>();

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getLocalTmdbKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem('tmdbApiKey') || '').trim();
  } catch {
    return '';
  }
}

function buildCacheKey(
  cleanName: string,
  cleanTmdb: string,
  mediaType?: 'MOVIE' | 'TV',
  cleanTitle?: string,
  cleanYear?: string
): string {
  const context = cleanTmdb
    ? `${mediaType || 'MOVIE'}:${cleanTmdb}:`
    : cleanTitle
      ? `${mediaType || 'MOVIE'}:t:${cleanTitle.toLowerCase()}:${cleanYear || ''}:`
      : '';
  return `${context}${cleanName.toLowerCase()}`;
}

async function fetchActorPhoto(
  cleanName: string,
  tmdbId?: string,
  mediaType?: 'MOVIE' | 'TV',
  title?: string,
  year?: string
): Promise<string | null> {
  const cleanTmdb = String(tmdbId || '').trim();
  const cleanTitle = String(title || '').trim();
  const cleanYear = String(year || '').trim();
  const localKey = getLocalTmdbKey();
  const key = `${localKey ? 'lk:' : ''}${buildCacheKey(
    cleanName,
    cleanTmdb,
    mediaType,
    cleanTitle,
    cleanYear
  )}`;

  if (castImageCache.has(key)) {
    return castImageCache.get(key) ?? null;
  }

  const existing = inFlightRequests.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const params = new URLSearchParams({ name: cleanName });
      if (cleanTmdb) {
        params.set('tmdbId', cleanTmdb);
      }
      if (mediaType) {
        params.set('type', mediaType);
      }
      if (cleanTitle) {
        params.set('title', cleanTitle);
      }
      if (cleanYear) {
        params.set('year', cleanYear);
      }

      const headers: HeadersInit = localKey ? { 'x-tmdb-api-key': localKey } : {};
      const res = await fetch(`/api/actor-photo?${params.toString()}`, { headers });
      if (res.ok) {
        const data = await res.json();
        const url = typeof data?.imageUrl === 'string' && data.imageUrl ? data.imageUrl : null;
        if (url || data?.tmdbConfigured) {
          castImageCache.set(key, url);
        }
        return url;
      }
    } catch {
      // Ignore transient network errors without caching null permanently
    }
    return null;
  })().finally(() => {
    inFlightRequests.delete(key);
  });

  inFlightRequests.set(key, promise);
  return promise;
}

export default function CastMember({
  name,
  tmdbId,
  mediaType,
  title,
  year,
}: CastMemberProps) {
  const cleanName = String(name || '').trim();
  const cleanTmdb = String(tmdbId || '').trim();
  const cleanTitle = String(title || '').trim();
  const cleanYear = String(year || '').trim();
  const cacheKey = buildCacheKey(cleanName, cleanTmdb, mediaType, cleanTitle, cleanYear);

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [resolved, setResolved] = useState<boolean>(false);
  const [isVisible, setIsVisible] = useState(false);
  const containerRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    const localPrefix = getLocalTmdbKey() ? 'lk:' : '';
    const fullKey = `${localPrefix}${cacheKey}`;
    if (castImageCache.has(fullKey)) {
      setImageUrl(castImageCache.get(fullKey) ?? null);
      setResolved(true);
    } else {
      setImageUrl(null);
      setResolved(false);
    }
  }, [cacheKey]);

  useEffect(() => {
    if (resolved) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [resolved]);

  useEffect(() => {
    if (!isVisible || resolved || !cleanName) return;
    let mounted = true;

    fetchActorPhoto(cleanName, cleanTmdb, mediaType, cleanTitle, cleanYear).then((url) => {
      if (mounted) {
        setImageUrl(url);
        setResolved(true);
      }
    });

    return () => {
      mounted = false;
    };
  }, [cleanName, cleanTmdb, mediaType, cleanTitle, cleanYear, isVisible, resolved]);

  const fallbackUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=1f1f1f&color=ffffff&size=128&format=png`;
  const actorHref = `/actor/${encodeURIComponent(cleanName)}`;

  return (
    <Link
      ref={containerRef}
      href={actorHref}
      className="flex flex-col items-center gap-3 shrink-0 group cursor-pointer focus:outline-none"
      title={`View all movies & TV shows with ${cleanName}`}
    >
      <div className="relative w-20 h-20 rounded-full bg-[#222222] overflow-hidden shadow-lg border border-[#2a2a2a] group-hover:border-red-500 transition-all duration-300 group-hover:shadow-[0_0_15px_rgba(220,38,38,0.35)] flex items-center justify-center">
        {!resolved ? (
          <span className="text-sm font-bold text-gray-400 select-none animate-pulse">
            {getInitials(cleanName)}
          </span>
        ) : (
          <ResilientImage
            src={imageUrl}
            fallbackSrc={fallbackUrl}
            alt={cleanName}
            width={80}
            height={80}
            sizes="80px"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            fallbackNode={
              <span className="text-sm font-bold text-gray-300 select-none">
                {getInitials(cleanName)}
              </span>
            }
          />
        )}
      </div>
      <span className="text-xs font-bold text-white group-hover:text-red-500 transition-colors text-center max-w-[80px] line-clamp-2">
        {cleanName}
      </span>
    </Link>
  );
}

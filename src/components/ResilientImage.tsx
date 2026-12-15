'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import { isOptimizableImageSrc, type ImageVariant } from '../utils/image';

export interface TmdbPosterFallbackContext {
  tmdbId?: string;
  title?: string;
  year?: string;
  mediaType?: 'MOVIE' | 'TV';
  kind?: 'poster' | 'backdrop';
  variant?: ImageVariant;
}

interface ResilientImageProps {
  src?: string | null;
  fallbackSrc?: string | null;
  alt: string;
  fill?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
  loading?: 'eager' | 'lazy';
  decoding?: 'async' | 'sync' | 'auto';
  className?: string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  tmdbFallback?: TmdbPosterFallbackContext;
  fallbackNode?: React.ReactNode;
}

const tmdbPosterCache = new Map<string, string | null>();
const inFlightPosterLookups = new Map<string, Promise<string | null>>();

function buildTmdbCacheKey(ctx: TmdbPosterFallbackContext): string {
  return `${ctx.kind || 'poster'}:${ctx.variant || 'poster'}:${ctx.mediaType || 'MOVIE'}:${
    (ctx.tmdbId || '').trim() || (ctx.title || '').trim().toLowerCase()
  }:${(ctx.year || '').trim()}`;
}

async function fetchTmdbPosterFallback(
  ctx: TmdbPosterFallbackContext
): Promise<string | null> {
  const cleanTitle = String(ctx.title || '').trim();
  const cleanTmdb = String(ctx.tmdbId || '').trim();
  if (!cleanTitle && !cleanTmdb) return null;

  const key = buildTmdbCacheKey(ctx);
  if (tmdbPosterCache.has(key)) {
    return tmdbPosterCache.get(key) ?? null;
  }

  const existing = inFlightPosterLookups.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const qs = new URLSearchParams({
        type: ctx.mediaType || 'MOVIE',
        kind: ctx.kind || 'poster',
        variant: ctx.variant || 'poster',
      });
      if (cleanTmdb) qs.set('tmdbId', cleanTmdb);
      if (cleanTitle) qs.set('title', cleanTitle);
      if (ctx.year) qs.set('year', String(ctx.year).trim());

      let localKey = '';
      try {
        localKey = (window.localStorage.getItem('tmdbApiKey') || '').trim();
      } catch {}

      const res = await fetch(`/api/tmdb-poster?${qs.toString()}`, {
        headers: localKey ? { 'x-tmdb-api-key': localKey } : undefined,
      });
      if (res.ok) {
        const data = await res.json();
        const url =
          typeof data?.imageUrl === 'string' && data.imageUrl ? data.imageUrl : null;
        if (url || data?.tmdbConfigured) {
          tmdbPosterCache.set(key, url);
        }
        return url;
      }
    } catch {
      // Ignore network errors silently
    }
    return null;
  })().finally(() => {
    inFlightPosterLookups.delete(key);
  });

  inFlightPosterLookups.set(key, promise);
  return promise;
}

export default function ResilientImage({
  src,
  fallbackSrc,
  alt,
  fill = false,
  width,
  height,
  sizes,
  priority = false,
  loading,
  decoding = 'async',
  className = '',
  referrerPolicy = 'no-referrer',
  tmdbFallback,
  fallbackNode,
}: ResilientImageProps) {
  const initialSrc = String(src || '').trim();
  const cleanFallback = String(fallbackSrc || '').trim();

  const [activeUrl, setActiveUrl] = useState<string>(initialSrc);
  const [stage, setStage] = useState<'next' | 'direct' | 'placeholder'>(() =>
    initialSrc && isOptimizableImageSrc(initialSrc) ? 'next' : 'placeholder'
  );
  const triedSecondaryRef = useRef(false);
  const triedTmdbRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    triedSecondaryRef.current = false;
    triedTmdbRef.current = false;
    if (initialSrc && isOptimizableImageSrc(initialSrc)) {
      setActiveUrl(initialSrc);
      setStage('next');
    } else if (cleanFallback && isOptimizableImageSrc(cleanFallback)) {
      triedSecondaryRef.current = true;
      setActiveUrl(cleanFallback);
      setStage('next');
    } else {
      setActiveUrl('');
      setStage('placeholder');
    }
  }, [initialSrc, cleanFallback]);

  useEffect(() => {
    if (initialSrc || cleanFallback || !tmdbFallback || triedTmdbRef.current) return;
    triedTmdbRef.current = true;
    fetchTmdbPosterFallback(tmdbFallback).then((recovered) => {
      if (!mountedRef.current || !recovered) return;
      if (isOptimizableImageSrc(recovered)) {
        setActiveUrl(recovered);
        setStage('direct');
      }
    });
  }, [initialSrc, cleanFallback, tmdbFallback]);

  const handleNextError = () => {
    // Next.js /_next/image optimization failed (e.g. Cloudflare IMAGES limit/error or upstream block):
    // immediately fall back to loading the exact URL directly from the origin CDN.
    if (activeUrl) {
      setStage('direct');
    } else {
      handleDirectError();
    }
  };

  const handleDirectError = () => {
    if (!triedSecondaryRef.current && cleanFallback && cleanFallback !== activeUrl && isOptimizableImageSrc(cleanFallback)) {
      triedSecondaryRef.current = true;
      setActiveUrl(cleanFallback);
      setStage('direct');
      return;
    }

    if (!triedTmdbRef.current && tmdbFallback) {
      triedTmdbRef.current = true;
      fetchTmdbPosterFallback(tmdbFallback).then((recovered) => {
        if (!mountedRef.current) return;
        if (recovered && recovered !== activeUrl && isOptimizableImageSrc(recovered)) {
          setActiveUrl(recovered);
          setStage('direct');
        } else {
          setStage('placeholder');
        }
      });
      return;
    }

    setStage('placeholder');
  };

  if (stage === 'placeholder' || !activeUrl || !isOptimizableImageSrc(activeUrl)) {
    return <>{fallbackNode ?? <div className="w-full h-full bg-[#1a1a1a]" />}</>;
  }

  const hasValidNextDimensions = fill || (typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0);

  if (stage === 'direct' || !hasValidNextDimensions) {
    return (
      <img
        src={activeUrl}
        alt={alt}
        width={!fill ? width : undefined}
        height={!fill ? height : undefined}
        referrerPolicy={referrerPolicy}
        loading={priority ? 'eager' : loading}
        decoding={decoding}
        style={
          fill
            ? { position: 'absolute', inset: 0, width: '100%', height: '100%' }
            : undefined
        }
        className={className}
        onError={handleDirectError}
      />
    );
  }

  return (
    <Image
      src={activeUrl}
      alt={alt}
      fill={fill}
      width={!fill ? width : undefined}
      height={!fill ? height : undefined}
      sizes={sizes}
      priority={priority}
      loading={priority ? 'eager' : loading}
      decoding={decoding}
      referrerPolicy={referrerPolicy}
      className={className}
      onError={handleNextError}
    />
  );
}

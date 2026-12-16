'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { MediaItem } from '../types';
import {
  useMediaData,
  useAuth,
  useSiteSettings,
  fetchFavoriteIds,
  toggleFavorite,
} from '../supabase';
import { useWatchlist } from '../services/watchlist';

interface MediaContextValue {
  customMedia: MediaItem[];
  hasMore: boolean;
  loadMore: () => void;
  loadingMore: boolean;
  isAuthoritativeCatalog: boolean;
  refreshMedia: () => void;
  ensureCatalogLoaded: () => void;
  selectedMedia: MediaItem | null;
  setSelectedMedia: (item: MediaItem | null) => void;
  handleSelectMedia: (item: MediaItem) => void;
  isLoginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;
  user: any;
  isAdmin: boolean;
  authLoading: boolean;
  adDirectLink: string;
  watchlistCount: number;
  isInWatchlist: (mediaItemId: string) => boolean;
  toggleWatchlistItem: (item: MediaItem) => Promise<boolean>;
  isFavorite: (mediaItemId: string) => boolean;
  toggleFavoriteItem: (mediaItemId: string) => Promise<boolean>;
}

const MediaContext = createContext<MediaContextValue | null>(null);

export function MediaProvider({ children }: { children: React.ReactNode }) {
  const [selectedMedia, setSelectedMedia] = useState<MediaItem | null>(null);
  const [isLoginModalOpen, setLoginModalOpen] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => new Set());
  const pathname = usePathname() || '/';
  const router = useRouter();

  const isPreloadedCatalogRoute =
    pathname === '/' ||
    pathname === '/discover' ||
    pathname === '/movies' ||
    pathname === '/tv-series';
  const isWatchDetailRoute =
    pathname.startsWith('/movie/') ||
    pathname.startsWith('/tv/') ||
    pathname.startsWith('/watch/');
  const isCollectionsRoute = pathname.startsWith('/collections');
  const requiresEagerAuth =
    pathname.startsWith('/admin') ||
    pathname.startsWith('/watchlist') ||
    pathname.startsWith('/my-list');

  const {
    data: customMedia,
    hasMore,
    loadMore,
    loadingMore,
    isAuthoritative: isAuthoritativeCatalog,
    refresh,
    ensureLoaded,
  } = useMediaData(48, {
    defer: isPreloadedCatalogRoute,
    onDemand: isWatchDetailRoute,
    autoLoadAll: isCollectionsRoute,
  });
  const { isAdmin, user, loading: authLoading } = useAuth({ eager: requiresEagerAuth });
  const { settings } = useSiteSettings();
  const {
    count: watchlistCount,
    isInWatchlist,
    toggleWatchlist: toggleWatchlistItem,
  } = useWatchlist(user);

  const userId = user?.uid || user?.id || null;

  useEffect(() => {
    let active = true;
    if (!userId) {
      setFavoriteIds(new Set());
      return;
    }
    fetchFavoriteIds(userId).then((ids) => {
      if (active) setFavoriteIds(ids);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const handleSelectMedia = useCallback(
    (item: MediaItem) => {
      setSelectedMedia(item);
      router.push(`/${item.type.toLowerCase() === 'movie' ? 'movie' : 'tv'}/${item.slug || item.id}`);
    },
    [router]
  );

  const isFavorite = useCallback(
    (mediaItemId: string) => favoriteIds.has(mediaItemId),
    [favoriteIds]
  );

  const toggleFavoriteItem = useCallback(
    async (mediaItemId: string) => {
      const current = favoriteIds.has(mediaItemId);
      const nextStatus = await toggleFavorite(mediaItemId, current);
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (nextStatus) next.add(mediaItemId);
        else next.delete(mediaItemId);
        return next;
      });
      return nextStatus;
    },
    [favoriteIds]
  );

  const adDirectLink = settings?.adDirectLink || '';

  const value = useMemo<MediaContextValue>(
    () => ({
      customMedia,
      hasMore,
      loadMore,
      loadingMore,
      isAuthoritativeCatalog,
      refreshMedia: refresh,
      ensureCatalogLoaded: ensureLoaded,
      selectedMedia,
      setSelectedMedia,
      handleSelectMedia,
      isLoginModalOpen,
      setLoginModalOpen,
      user,
      isAdmin,
      authLoading,
      adDirectLink,
      watchlistCount,
      isInWatchlist,
      toggleWatchlistItem,
      isFavorite,
      toggleFavoriteItem,
    }),
    [
      customMedia,
      hasMore,
      loadMore,
      loadingMore,
      isAuthoritativeCatalog,
      refresh,
      ensureLoaded,
      selectedMedia,
      handleSelectMedia,
      isLoginModalOpen,
      user,
      isAdmin,
      authLoading,
      adDirectLink,
      watchlistCount,
      isInWatchlist,
      toggleWatchlistItem,
      isFavorite,
      toggleFavoriteItem,
    ]
  );

  return <MediaContext.Provider value={value}>{children}</MediaContext.Provider>;
}

export function useOptionalAppContext() {
  return useContext(MediaContext);
}

export function useAppContext() {
  const ctx = useContext(MediaContext);
  if (!ctx) {
    throw new Error('useAppContext must be used within MediaProvider');
  }
  return ctx;
}

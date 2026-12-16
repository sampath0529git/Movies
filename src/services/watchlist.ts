'use client';

import { useState, useEffect, useCallback } from "react";
import { MediaItem } from "../types";
import {
  getCurrentAuthUser,
  supabase,
  isUsingCustomSupabaseEnv,
  mapSupabaseMedia,
  LIGHTWEIGHT_MEDIA_COLUMNS,
} from "../supabase";

const STORAGE_KEY_PREFIX = "moviezen_watchlist_";
const WATCHLIST_EVENT = "moviezen_watchlist_updated";

export interface WatchlistRecord {
  userId: string;
  mediaItemId: string;
  item: MediaItem;
  addedAt: number;
}

function getStorageKey(userId?: string | null): string {
  return `${STORAGE_KEY_PREFIX}${userId ? userId : "guest"}`;
}

export function getLocalWatchlist(userId?: string | null): MediaItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const key = getStorageKey(userId);
    const data = localStorage.getItem(key);
    if (!data) return [];
    const parsed = JSON.parse(data);
    if (Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    console.warn("Failed to read local watchlist:", err);
  }
  return [];
}

export function setLocalWatchlist(items: MediaItem[], userId?: string | null) {
  try {
    const key = getStorageKey(userId);
    localStorage.setItem(key, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(WATCHLIST_EVENT, { detail: { count: items.length } }));
  } catch (err) {
    console.warn("Failed to save local watchlist:", err);
  }
}

/**
 * Fetch remote watchlist from Supabase for authenticated user
 */
export async function fetchRemoteWatchlist(userId: string): Promise<string[]> {
  if (!isUsingCustomSupabaseEnv || !userId) return [];
  try {
    const { data, error } = await supabase
      .from("watchlist")
      .select("media_item_id")
      .eq("user_id", userId)
      .limit(100);
    if (error || !data) return [];
    return data.map((row: any) => String(row.media_item_id)).filter(Boolean);
  } catch (err) {
    console.warn("Supabase watchlist query note:", err);
    return [];
  }
}

/**
 * Add item to watchlist
 */
export async function addToWatchlist(item: MediaItem, user?: { id?: string; uid?: string } | null): Promise<boolean> {
  const userId = user?.uid || user?.id || getCurrentAuthUser()?.uid;

  if (!userId) {
    throw new Error("Please sign in to save titles to your personal Watchlist");
  }

  // 1. Optimistic local update
  const currentItems = getLocalWatchlist(userId);
  const exists = currentItems.some((i) => i.id === item.id);
  if (!exists) {
    const updated = [item, ...currentItems];
    setLocalWatchlist(updated, userId);
  }

  // 2. Persist to Supabase
  if (isUsingCustomSupabaseEnv) {
    const docId = `wl_${userId}_${item.id}`.replace(/[^a-zA-Z0-9_\-]/g, "_");
    try {
      await supabase.from("watchlist").upsert({
        id: docId,
        user_id: userId,
        media_item_id: item.id,
      });
    } catch (error) {
      console.warn("Supabase watchlist upsert warning (kept in local):", error);
    }
  }

  return true;
}

/**
 * Remove item from watchlist
 */
export async function removeFromWatchlist(mediaItemId: string, user?: { id?: string; uid?: string } | null): Promise<boolean> {
  const userId = user?.uid || user?.id || getCurrentAuthUser()?.uid;

  // 1. Optimistic local update
  const currentItems = getLocalWatchlist(userId);
  const updated = currentItems.filter((i) => i.id !== mediaItemId);
  setLocalWatchlist(updated, userId);

  if (userId && isUsingCustomSupabaseEnv) {
    const docId = `wl_${userId}_${mediaItemId}`.replace(/[^a-zA-Z0-9_\-]/g, "_");
    try {
      await supabase.from("watchlist").delete().eq("id", docId);
    } catch (error) {
      console.warn("Supabase watchlist delete warning:", error);
    }
  }

  return true;
}

/**
 * Toggle item in watchlist
 */
export async function toggleWatchlist(item: MediaItem, user?: { id?: string; uid?: string } | null): Promise<boolean> {
  const userId = user?.uid || user?.id || getCurrentAuthUser()?.uid;

  if (!userId) {
    throw new Error("Please sign in to save titles to your personal Watchlist");
  }

  const currentItems = getLocalWatchlist(userId);
  const isPresent = currentItems.some((i) => i.id === item.id);

  if (isPresent) {
    await removeFromWatchlist(item.id, user);
    return false; // Removed
  } else {
    await addToWatchlist(item, user);
    return true; // Added
  }
}

/**
 * Check if item is in watchlist
 */
export function isItemInWatchlist(mediaItemId: string, userId?: string | null): boolean {
  const items = getLocalWatchlist(userId);
  return items.some((i) => i.id === mediaItemId);
}

/**
 * Clear all items from watchlist
 */
export async function clearAllWatchlist(userId?: string | null): Promise<void> {
  setLocalWatchlist([], userId);

  if (userId && isUsingCustomSupabaseEnv) {
    try {
      await supabase.from("watchlist").delete().eq("user_id", userId);
    } catch (_) {}
  }
}

/**
 * React Hook for consuming and mutating user watchlist
 */
export function useWatchlist(user?: { id?: string; uid?: string } | null) {
  const activeUserId = user?.uid || user?.id;
  const [watchlist, setWatchlist] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Sync state on user change or storage event
  const refresh = useCallback(() => {
    setWatchlist(getLocalWatchlist(activeUserId));
  }, [activeUserId]);

  useEffect(() => {
    refresh();

    // Listen to custom updates dispatched across components
    const handleUpdate = () => {
      refresh();
    };

    window.addEventListener(WATCHLIST_EVENT, handleUpdate);
    window.addEventListener("storage", handleUpdate);

    return () => {
      window.removeEventListener(WATCHLIST_EVENT, handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, [refresh]);

  // Initial remote synchronization if user is authenticated
  useEffect(() => {
    if (!activeUserId) return;

    let isMounted = true;
    const syncWithRemote = async () => {
      setLoading(true);
      try {
        const remoteIds = await fetchRemoteWatchlist(activeUserId);
        if (remoteIds.length > 0 && isMounted && isUsingCustomSupabaseEnv) {
          const localItems = getLocalWatchlist(activeUserId);
          const localIds = new Set(localItems.map((i) => i.id));

          // Check if any remote IDs are missing locally
          const missingIds = remoteIds.filter((id) => !localIds.has(id)).slice(0, 50);
          if (missingIds.length > 0) {
            const { data } = await supabase
              .from("media")
              .select(LIGHTWEIGHT_MEDIA_COLUMNS)
              .in("id", missingIds);
            const fetchedItems = (data || []).map(mapSupabaseMedia);
            if (fetchedItems.length > 0 && isMounted) {
              const merged = [...localItems, ...fetchedItems];
              setLocalWatchlist(merged, activeUserId);
              setWatchlist(merged);
            }
          }
        }
      } catch (err) {
        console.warn("Watchlist remote sync notice:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    syncWithRemote();
    return () => {
      isMounted = false;
    };
  }, [activeUserId]);

  const isInWatchlist = useCallback(
    (mediaItemId: string) => {
      return watchlist.some((i) => i.id === mediaItemId);
    },
    [watchlist]
  );

  const toggle = useCallback(
    async (item: MediaItem) => {
      return await toggleWatchlist(item, user);
    },
    [user]
  );

  const add = useCallback(
    async (item: MediaItem) => {
      return await addToWatchlist(item, user);
    },
    [user]
  );

  const remove = useCallback(
    async (mediaItemId: string) => {
      return await removeFromWatchlist(mediaItemId, user);
    },
    [user]
  );

  const clear = useCallback(async () => {
    return await clearAllWatchlist(activeUserId);
  }, [activeUserId]);

  return {
    watchlist,
    count: watchlist.length,
    loading,
    isInWatchlist,
    toggleWatchlist: toggle,
    addToWatchlist: add,
    removeFromWatchlist: remove,
    clearWatchlist: clear,
    refresh,
  };
}

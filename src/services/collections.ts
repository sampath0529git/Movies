'use client';

import { useState, useEffect, useCallback } from 'react';
import { MediaCollection } from '../types';
import { supabase, isUsingCustomSupabaseEnv, getActiveAuthBearerToken } from '../supabase';

export const DEFAULT_COLLECTIONS: MediaCollection[] = [
  {
    id: 'col-mcu-saga',
    title: 'Marvel Cinematic Universe Essentials',
    slug: 'mcu-essentials',
    description:
      'Relive the most legendary superhero battles, universe crossovers, and universe-shattering stakes from the Marvel Cinematic Universe.',
    backdropUrl:
      'https://images.unsplash.com/photo-1635805737707-575885ab0820?auto=format&fit=crop&w=1920&q=80',
    posterUrl:
      'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=600&q=80',
    category: 'Franchise',
    featured: true,
    itemIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'col-nolan-mindbenders',
    title: 'Christopher Nolan: Architectural Cinema',
    slug: 'nolan-mindbenders',
    description:
      'Time dilation, dreams within dreams, black holes, and fractured memories from the master of modern cinematic intellect.',
    backdropUrl:
      'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1920&q=80',
    posterUrl:
      'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=600&q=80',
    category: 'Director Spotlight',
    featured: true,
    itemIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'col-high-octane-action',
    title: 'Adrenaline Rush: Pure Action & Heists',
    slug: 'adrenaline-action',
    description:
      'High-speed chases, heart-pounding combat, and relentless momentum that will keep you on the edge of your seat from opening to credits.',
    backdropUrl:
      'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=1920&q=80',
    posterUrl:
      'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?auto=format&fit=crop&w=600&q=80',
    category: 'Genre Essentials',
    featured: false,
    itemIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'col-binge-crime-tv',
    title: 'Golden Age of Crime & Mystery Series',
    slug: 'crime-mystery-series',
    description:
      'Complex antiheroes, dark syndicates, gripping detective mysteries, and morally ambiguous tales you can’t stop watching.',
    backdropUrl:
      'https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?auto=format&fit=crop&w=1920&q=80',
    posterUrl:
      'https://images.unsplash.com/photo-1485846234645-a62644f84728?auto=format&fit=crop&w=600&q=80',
    category: 'Binge-Worthy',
    featured: false,
    itemIds: [],
    createdAt: new Date().toISOString(),
  },
  {
    id: 'col-sci-fi-odyssey',
    title: 'Deep Space & Cyberpunk Odysseys',
    slug: 'sci-fi-odysseys',
    description:
      'Distant galaxies, dystopian mega-cities, artificial intelligence, and existential voyages across cosmic frontiers.',
    backdropUrl:
      'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1920&q=80',
    posterUrl:
      'https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?auto=format&fit=crop&w=600&q=80',
    category: 'Sci-Fi Universe',
    featured: false,
    itemIds: [],
    createdAt: new Date().toISOString(),
  },
];

const STORAGE_KEY = 'moviezen_curated_collections';
const STORAGE_TS_KEY = 'moviezen_curated_collections_ts';
const COLLECTIONS_CACHE_TTL_MS = 5 * 60 * 1000;

function getStoredCollections(requireFresh = false): MediaCollection[] | null {
  if (typeof window === 'undefined') return DEFAULT_COLLECTIONS;
  try {
    if (requireFresh) {
      const ts = Number(localStorage.getItem(STORAGE_TS_KEY) || 0);
      if (!ts || Date.now() - ts >= COLLECTIONS_CACHE_TTL_MS) {
        return null;
      }
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to parse stored collections:', e);
  }
  return requireFresh ? null : DEFAULT_COLLECTIONS;
}

function saveStoredCollections(collections: MediaCollection[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collections));
    localStorage.setItem(STORAGE_TS_KEY, String(Date.now()));
  } catch (e) {
    console.warn('Failed to save collections to localStorage:', e);
  }
}

function mapSupabaseCollection(d: any): MediaCollection {
  return {
    id: d.id,
    title: d.title,
    slug: d.slug,
    description: d.description || '',
    backdropUrl: d.backdrop_url || d.backdropUrl || '',
    posterUrl: d.poster_url || d.posterUrl || '',
    category: d.category || 'Curated',
    featured: Boolean(d.featured),
    itemIds: Array.isArray(d.item_ids) ? d.item_ids : Array.isArray(d.itemIds) ? d.itemIds : [],
    createdAt: d.created_at || d.createdAt,
    updatedAt: d.updated_at || d.updatedAt,
  };
}

export function useCollections() {
  const [collections, setCollections] = useState<MediaCollection[]>(() => getStoredCollections() || DEFAULT_COLLECTIONS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCollections = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);

    if (!force) {
      const freshStored = getStoredCollections(true);
      if (freshStored && freshStored.length > 0) {
        setCollections(freshStored);
        setLoading(false);
        return;
      }
    }

    let remoteCollections: MediaCollection[] = [];

    // 1. Primary source: cached /api/collections (server + CDN cached)
    if (typeof window !== 'undefined') {
      try {
        const res = await fetch('/api/collections', force ? { cache: 'no-store' } : undefined);
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.collections) && json.collections.length > 0) {
            remoteCollections = json.collections;
          }
        }
      } catch {}
    }

    // 2. Fallback: direct Supabase if API route returned nothing
    if (remoteCollections.length === 0 && isUsingCustomSupabaseEnv) {
      try {
        const { data, error: sbError } = await supabase
          .from('collections')
          .select('id, title, slug, description, backdrop_url, poster_url, category, featured, item_ids, created_at, updated_at')
          .order('created_at', { ascending: false })
          .limit(200);

        if (sbError) {
          setError(sbError.message);
        } else if (data && data.length > 0) {
          remoteCollections = data.map(mapSupabaseCollection);
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to connect to Supabase collections');
      }
    }

    if (remoteCollections.length > 0) {
      setCollections(remoteCollections);
      saveStoredCollections(remoteCollections);
    } else {
      const stored = getStoredCollections() || DEFAULT_COLLECTIONS;
      setCollections(stored);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchCollections();
  }, [fetchCollections]);

  const saveCollection = async (item: Partial<MediaCollection> & { title: string }) => {
    const id = item.id || `col_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const slug = (item.slug || item.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const record: MediaCollection = {
      id,
      title: item.title,
      slug,
      description: item.description || '',
      backdropUrl: item.backdropUrl || '',
      posterUrl: item.posterUrl || '',
      category: item.category || 'Curated',
      featured: !!item.featured,
      itemIds: Array.isArray(item.itemIds) ? item.itemIds : [],
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!isUsingCustomSupabaseEnv) {
      throw new Error(
        'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to save collections.'
      );
    }

    // Persist directly to Supabase
    const { error: sbError } = await supabase.from('collections').upsert({
      id: record.id,
      title: record.title,
      slug: record.slug,
      description: record.description,
      backdrop_url: record.backdropUrl,
      poster_url: record.posterUrl,
      category: record.category,
      featured: record.featured,
      item_ids: record.itemIds,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    });

    if (sbError) {
      throw new Error(
        `Supabase collections save failed: ${sbError.message}. Run supabase_setup.sql in Supabase SQL Editor if the "collections" table does not exist yet.`
      );
    }

    // Update local state and storage after Supabase succeeds
    setCollections((prev) => {
      const exists = prev.some((c) => c.id === id);
      const updated = exists ? prev.map((c) => (c.id === id ? record : c)) : [record, ...prev];
      saveStoredCollections(updated);
      return updated;
    });

    getActiveAuthBearerToken().then((token) => {
      if (token) {
        fetch('/api/collections', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
      }
    }).catch(() => {});

    return record;
  };

  const deleteCollection = async (id: string) => {
    if (!isUsingCustomSupabaseEnv) {
      throw new Error(
        'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to delete collections.'
      );
    }

    const { error: sbError } = await supabase.from('collections').delete().eq('id', id);
    if (sbError) {
      throw new Error(`Supabase collections delete failed: ${sbError.message}`);
    }

    setCollections((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      saveStoredCollections(updated);
      return updated;
    });

    getActiveAuthBearerToken().then((token) => {
      if (token) {
        fetch('/api/collections', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
      }
    }).catch(() => {});
  };

  const refresh = useCallback(() => fetchCollections(true), [fetchCollections]);

  return {
    collections,
    loading,
    error,
    refresh,
    saveCollection,
    deleteCollection,
  };
}

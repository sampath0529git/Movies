'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import WatchView from '../views/WatchView';
import { useAppContext } from './MediaContext';
import { hydrateSiteSettingsCache, type SiteSettings } from '../supabase';
import type { MediaItem } from '../types';

export function WatchPageClient({
  initialItem = null,
  initialSettings,
}: {
  initialItem?: MediaItem | null;
  initialSettings?: SiteSettings;
}) {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const routeId = params?.id;
  const { selectedMedia } = useAppContext();

  if (initialSettings) {
    hydrateSiteSettingsCache(initialSettings);
  }

  const selectedMatchesRoute = Boolean(
    selectedMedia &&
      routeId &&
      (selectedMedia.id === routeId || selectedMedia.slug === routeId)
  );

  const resolvedItem =
    initialItem && !initialItem._isSummary
      ? initialItem
      : selectedMatchesRoute && selectedMedia && !selectedMedia._isSummary
        ? selectedMedia
        : initialItem || (selectedMatchesRoute ? selectedMedia : null);

  return (
    <WatchView
      item={resolvedItem}
      initialSettings={initialSettings}
      onBack={() => router.back()}
    />
  );
}

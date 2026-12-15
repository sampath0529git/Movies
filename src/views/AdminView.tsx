'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import toast from 'react-hot-toast';
import { useMediaData, supabaseProjectHost, hasReachableSupabaseConfig, cleanupDuplicateMediaItems } from '../supabase';
import { groupDuplicateMediaItems } from '../lib/media-dedupe';
import { useCollections } from '../services/collections';
import { useAppContext } from '../components/MediaContext';
import { SectionSpinner } from '../components/Skeletons';
import { MediaItem, MediaCollection } from '../types';
import { LayoutDashboard, Film, Tv, ShieldAlert, Settings, Layers, Database, RefreshCw, Sparkles, Radio, Clapperboard } from 'lucide-react';

const DashboardOverview = dynamic(() => import('../components/admin/DashboardOverview'), { ssr: false, loading: () => <SectionSpinner label="Loading overview..." /> });
const MediaList = dynamic(() => import('../components/admin/MediaList'), { ssr: false, loading: () => <SectionSpinner label="Loading media list..." /> });
const MediaForm = dynamic(() => import('../components/admin/MediaForm'), { ssr: false, loading: () => <SectionSpinner label="Loading media editor..." /> });
const ReportList = dynamic(() => import('../components/admin/ReportList'), { ssr: false, loading: () => <SectionSpinner label="Loading reports..." /> });
const AdminSettings = dynamic(() => import('../components/admin/AdminSettings'), { ssr: false, loading: () => <SectionSpinner label="Loading settings..." /> });
const CollectionList = dynamic(() => import('../components/admin/CollectionList'), { ssr: false, loading: () => <SectionSpinner label="Loading collections..." /> });
const CollectionForm = dynamic(() => import('../components/admin/CollectionForm'), { ssr: false, loading: () => <SectionSpinner label="Loading collection editor..." /> });
const BulkImporter = dynamic(() => import('../components/admin/BulkImporter'), { ssr: false, loading: () => <SectionSpinner label="Loading bulk importer..." /> });
const TvBulkImporter = dynamic(() => import('../components/admin/TvBulkImporter'), { ssr: false, loading: () => <SectionSpinner label="Loading TV bulk importer..." /> });
const AutoReleaseSync = dynamic(() => import('../components/admin/AutoReleaseSync'), { ssr: false, loading: () => <SectionSpinner label="Loading auto-release sync..." /> });

type AdminTab = 'dashboard' | 'movies' | 'tv' | 'bulk-import' | 'tv-bulk-import' | 'auto-releases' | 'collections' | 'reports' | 'settings';

export default function AdminView() {
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [addingType, setAddingType] = useState<'MOVIE' | 'TV'>('MOVIE');
  const [editingCollection, setEditingCollection] = useState<MediaCollection | null>(null);
  const [isAddingCollection, setIsAddingCollection] = useState(false);

  const { refreshMedia } = useAppContext();
  const {
    data: media,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    isAuthoritative,
    error: mediaError,
    refresh: refreshAdminMedia,
  } = useMediaData(500, { autoLoadAll: true, includeDrafts: true });
  const {
    collections,
    loading: collectionsLoading,
    error: collectionsError,
    refresh: refreshCollections,
    saveCollection,
    deleteCollection,
  } = useCollections();

  const handleRefreshAll = useCallback(() => {
    refreshAdminMedia();
    refreshMedia();
  }, [refreshAdminMedia, refreshMedia]);

  const autoDedupRanRef = useRef(false);
  useEffect(() => {
    if (!isAuthoritative || autoDedupRanRef.current || media.length < 2) return;
    const duplicateGroups = groupDuplicateMediaItems(media);
    if (duplicateGroups.length === 0) return;

    autoDedupRanRef.current = true;
    cleanupDuplicateMediaItems()
      .then((res) => {
        if (res.deletedCount > 0) {
          toast.success(
            `Removed ${res.deletedCount} duplicate ${res.deletedCount === 1 ? 'entry' : 'entries'} automatically.`
          );
          handleRefreshAll();
        }
      })
      .catch((err) => {
        console.warn('Automatic duplicate cleanup notice:', err);
      });
  }, [isAuthoritative, media, handleRefreshAll]);

  if (loading || collectionsLoading) {
    return (
      <div className="flex-grow flex items-center justify-center p-8 text-white font-bold text-xl">
        Loading Dashboard...
      </div>
    );
  }

  const supabaseAlert = mediaError || collectionsError;

  const renderContent = () => {
    if (editingCollection || isAddingCollection) {
      return (
        <CollectionForm
          initialData={editingCollection}
          onClose={() => {
            setEditingCollection(null);
            setIsAddingCollection(false);
          }}
          mediaItems={media}
          onSave={saveCollection}
        />
      );
    }

    if (editingItem || isAdding) {
      return (
        <MediaForm
          initialData={editingItem}
          defaultType={addingType}
          existingMedia={media}
          onEditExisting={(existing) => {
            setIsAdding(false);
            setEditingItem(existing);
          }}
          onClose={() => {
            setEditingItem(null);
            setIsAdding(false);
          }}
          onRefresh={handleRefreshAll}
        />
      );
    }

    switch (activeTab) {
      case 'dashboard':
        return <DashboardOverview media={media} />;
      case 'movies':
        return (
          <MediaList
            media={media}
            typeFilter="MOVIE"
            hasMore={hasMore}
            loadMore={loadMore}
            loadingMore={loadingMore}
            onEdit={(item) => setEditingItem(item)}
            onAddNew={() => {
              setAddingType('MOVIE');
              setIsAdding(true);
            }}
            onBulkImport={() => {
              setEditingItem(null);
              setIsAdding(false);
              setActiveTab('bulk-import');
            }}
            onRefresh={handleRefreshAll}
          />
        );
      case 'tv':
        return (
          <MediaList
            media={media}
            typeFilter="TV"
            hasMore={hasMore}
            loadMore={loadMore}
            loadingMore={loadingMore}
            onEdit={(item) => setEditingItem(item)}
            onAddNew={() => {
              setAddingType('TV');
              setIsAdding(true);
            }}
            onBulkImport={() => {
              setEditingItem(null);
              setIsAdding(false);
              setActiveTab('tv-bulk-import');
            }}
            onRefresh={handleRefreshAll}
          />
        );
      case 'bulk-import':
        return (
          <BulkImporter
            existingMedia={media}
            onRefresh={handleRefreshAll}
            onGoToMovies={() => setActiveTab('movies')}
          />
        );
      case 'tv-bulk-import':
        return (
          <TvBulkImporter
            existingMedia={media}
            onRefresh={handleRefreshAll}
            onGoToTvShows={() => setActiveTab('tv')}
          />
        );
      case 'auto-releases':
        return <AutoReleaseSync existingMedia={media} onRefresh={handleRefreshAll} />;
      case 'collections':
        return (
          <CollectionList
            collections={collections}
            onEdit={(item) => setEditingCollection(item)}
            onAddNew={() => setIsAddingCollection(true)}
            onDelete={deleteCollection}
          />
        );
      case 'reports':
        return <ReportList />;
      case 'settings':
        return <AdminSettings />;
      default:
        return <DashboardOverview media={media} />;
    }
  };

  const menuItems = [
    { id: 'dashboard' as AdminTab, label: 'Dashboard', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'movies' as AdminTab, label: 'Movies', icon: <Film className="w-5 h-5" /> },
    { id: 'tv' as AdminTab, label: 'TV Shows', icon: <Tv className="w-5 h-5" /> },
    { id: 'bulk-import' as AdminTab, label: 'Movie Bulk Import', icon: <Sparkles className="w-5 h-5" /> },
    { id: 'tv-bulk-import' as AdminTab, label: 'TV Bulk Import', icon: <Clapperboard className="w-5 h-5" /> },
    { id: 'auto-releases' as AdminTab, label: 'Auto Releases', icon: <Radio className="w-5 h-5" /> },
    { id: 'collections' as AdminTab, label: 'Collections', icon: <Layers className="w-5 h-5" /> },
    { id: 'reports' as AdminTab, label: 'Reports', icon: <ShieldAlert className="w-5 h-5" /> },
    { id: 'settings' as AdminTab, label: 'Settings', icon: <Settings className="w-5 h-5" /> },
  ];

  return (
    <div className="flex-grow flex flex-col md:flex-row w-full bg-[#111111] min-h-[calc(100vh-80px)]">
      {/* Sidebar */}
      <aside className="w-full md:w-64 shrink-0 bg-[#111111] border-r border-[#2a2a2a] p-4 flex flex-col pt-8">
        <div className="px-4 mb-6">
          <h2 className="text-red-600 font-black text-2xl tracking-tighter uppercase">Admin Panel</h2>
          <div className="mt-2 flex items-center gap-2 text-xs text-gray-400">
            <Database className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate" title={hasReachableSupabaseConfig ? supabaseProjectHost : 'Local Server Storage (.data/media-catalog.json)'}>
              {hasReachableSupabaseConfig ? `Supabase: ${supabaseProjectHost}` : 'Storage: Local Server DB'}
            </span>
          </div>
        </div>

        <nav className="flex flex-col gap-2 flex-grow">
          {menuItems.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setActiveTab(item.id);
                setEditingItem(null);
                setIsAdding(false);
                setEditingCollection(null);
                setIsAddingCollection(false);
              }}
              className={`flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${
                activeTab === item.id && !editingItem && !isAdding && !editingCollection && !isAddingCollection
                  ? 'bg-[#222222] text-red-500'
                  : 'text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Content Area */}
      <main className="flex-grow p-6 md:p-10 overflow-y-auto w-full max-w-[1600px] mx-auto">
        {supabaseAlert && (
          <div className="mb-6 bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm text-amber-200">
            <div>
              <strong className="font-bold text-amber-400 block">Supabase Connection Notice</strong>
              <span>{supabaseAlert}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  handleRefreshAll();
                  refreshCollections();
                }}
                className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 rounded-lg font-semibold text-xs flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
              <button
                onClick={() => setActiveTab('settings')}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 rounded-lg font-semibold text-xs transition-colors"
              >
                Setup SQL &amp; Status
              </button>
            </div>
          </div>
        )}
        {renderContent()}
      </main>
    </div>
  );
}

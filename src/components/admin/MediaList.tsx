'use client';

import React, { useState, useMemo } from "react";
import Image from "next/image";
import { MediaItem } from "../../types";
import { Edit2, Trash2, Search, Plus, Send, Loader2, Sparkles, CopyCheck, AlertTriangle } from "lucide-react";
import { deleteMediaItem, cleanupDuplicateMediaItems } from "../../supabase";
import { groupDuplicateMediaItems } from "../../lib/media-dedupe";
import toast from "react-hot-toast";
import { useTranslation } from "react-i18next";
import { getBcp47Locale } from "../../i18n";
import { broadcastMovieAlert } from "../../lib/social-alerts";
import { isOptimizableImageSrc, optimizeImageUrl } from "../../utils/image";

interface MediaListProps {
  media: MediaItem[];
  typeFilter?: "MOVIE" | "TV";
  hasMore?: boolean;
  loadMore?: () => void;
  loadingMore?: boolean;
  onEdit: (item: MediaItem) => void;
  onAddNew: () => void;
  onBulkImport?: () => void;
  onRefresh?: () => void;
}

export default function MediaList({
  media,
  typeFilter,
  hasMore,
  loadMore,
  loadingMore,
  onEdit,
  onAddNew,
  onBulkImport,
  onRefresh,
}: MediaListProps) {
  const { i18n } = useTranslation();
  const [search, setSearch] = useState("");
  const [localTypeFilter, setLocalTypeFilter] = useState<"ALL" | "MOVIE" | "TV">(typeFilter || "ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "Published" | "Draft">("ALL");
  const [broadcastingId, setBroadcastingId] = useState<string | null>(null);
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const [visibleCount, setVisibleCount] = useState(25);

  const { duplicateGroups, extraDuplicateIds, duplicateTitleCount } = useMemo(() => {
    const scoped = typeFilter ? media.filter((m) => m.type === typeFilter) : media;
    const groups = groupDuplicateMediaItems(scoped);
    const ids = new Set<string>();
    for (const g of groups) {
      for (const dup of g.duplicates) {
        ids.add(dup.id);
      }
    }
    return {
      duplicateGroups: groups,
      extraDuplicateIds: ids,
      duplicateTitleCount: groups.length,
    };
  }, [media, typeFilter]);

  const formatDate = (timestamp?: any) => {
    if (!timestamp) return "-";
    try {
      const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      return new Intl.DateTimeFormat(getBcp47Locale(i18n.language), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(date);
    } catch (e) {
      return "-";
    }
  };

  React.useEffect(() => {
    setLocalTypeFilter(typeFilter || "ALL");
  }, [typeFilter]);

  React.useEffect(() => {
    setVisibleCount(25);
  }, [search, localTypeFilter, statusFilter]);

  const filteredMedia = useMemo(() => {
    return media
      .filter((m) => {
        if (localTypeFilter !== "ALL" && m.type !== localTypeFilter) return false;
        const itemStatus = m.status || "Published";
        if (statusFilter !== "ALL" && itemStatus !== statusFilter) return false;
        if (search && !m.title.toLowerCase().includes(search.toLowerCase()))
          return false;
        return true;
      })
      .sort((a, b) => {
        const timeA = a.createdAt ? (typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : (a.createdAt.seconds ? a.createdAt.seconds * 1000 : new Date(a.createdAt).getTime())) : 0;
        const timeB = b.createdAt ? (typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : (b.createdAt.seconds ? b.createdAt.seconds * 1000 : new Date(b.createdAt).getTime())) : 0;
        return timeB - timeA;
      });
  }, [media, localTypeFilter, statusFilter, search]);

  const displayedMedia = useMemo(
    () => filteredMedia.slice(0, visibleCount),
    [filteredMedia, visibleCount]
  );

  const handleDelete = async (id: string, title: string) => {
    if (window.confirm(`Are you sure you want to delete "${title}"?`)) {
      try {
        await deleteMediaItem(id);
        toast.success(`"${title}" deleted successfully`);
        if (onRefresh) onRefresh();
      } catch (error: any) {
        toast.error(`Failed to delete: ${error.message || "Permission denied or item not found"}`);
      }
    }
  };

  const handleCleanupDuplicates = async () => {
    setIsCleaningDuplicates(true);
    const toastId = toast.loading("Scanning and deleting duplicate entries...");
    try {
      const res = await cleanupDuplicateMediaItems();
      if (res.deletedCount > 0) {
        toast.success(
          `Deleted ${res.deletedCount} duplicate ${res.deletedCount === 1 ? "entry" : "entries"} (kept the best copy of each title).`,
          { id: toastId }
        );
        if (onRefresh) onRefresh();
      } else {
        toast.success("No duplicates found — your catalog is clean!", { id: toastId });
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete duplicates", { id: toastId });
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const handleQuickAlert = async (item: MediaItem) => {
    setBroadcastingId(item.id);
    try {
      const res = await broadcastMovieAlert({
        id: item.id,
        slug: item.slug,
        title: item.title,
        type: item.type,
        year: item.year,
        quality: item.quality,
        rating: item.rating,
        genre: item.genre,
        genres: item.genres,
        description: item.description,
        imageUrl: item.imageUrl,
        bannerUrl: item.bannerUrl,
      });
      const labelMap: Record<string, string> = {
        telegram: "Telegram",
        discord: "Discord",
        facebook: "Facebook",
      };
      const sent = Object.entries(res.results)
        .filter(([, r]) => r.status === "sent")
        .map(([k]) => labelMap[k] || k);
      const errors = Object.entries(res.results)
        .filter(([, r]) => r.status === "error")
        .map(([k, r]) => `${labelMap[k] || k}: ${r.message}`);
      if (sent.length > 0 && errors.length === 0) {
        toast.success(`"${item.title}" alert sent to ${sent.join(", ")}!`);
      } else if (sent.length > 0) {
        toast.success(`Sent to ${sent.join(", ")}. Issues: ${errors.join(" | ")}`);
      } else if (errors.length > 0) {
        toast.error(errors.join(" | "));
      } else {
        toast("No channel credentials configured in Admin Panel → Settings.", { icon: "ℹ️" });
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to send alert");
    } finally {
      setBroadcastingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col md:flex-row items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white mb-2">
            {typeFilter === "MOVIE"
              ? "Movies"
              : typeFilter === "TV"
                ? "TV Shows"
                : "All Media"}
          </h2>
          <p className="text-gray-400 text-sm">Manage your content database.</p>
        </div>

        <div className="flex flex-wrap items-center gap-4 w-full md:w-auto">
          <select
            value={localTypeFilter}
            onChange={(e) => setLocalTypeFilter(e.target.value as "ALL" | "MOVIE" | "TV")}
            className="bg-white/5 border border-white/10 rounded-full px-4 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a2a] transition-colors"
          >
            <option value="ALL" className="bg-[#111111]">All Media</option>
            <option value="MOVIE" className="bg-[#111111]">Movies</option>
            <option value="TV" className="bg-[#111111]">TV Shows</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "ALL" | "Published" | "Draft")}
            className="bg-white/5 border border-white/10 rounded-full px-4 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a2a] transition-colors"
          >
            <option value="ALL" className="bg-[#111111]">All Status</option>
            <option value="Published" className="bg-[#111111]">Published</option>
            <option value="Draft" className="bg-[#111111]">Draft</option>
          </select>
          <div className="relative flex-grow md:flex-grow-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full md:w-64 bg-white/5 border border-white/10 rounded-full pl-10 pr-4 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a2a] transition-colors"
            />
          </div>
          {onBulkImport && (
            <button
              onClick={onBulkImport}
              className="flex items-center gap-2 bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-red-400 px-4 py-2 rounded-full font-bold text-sm transition-colors shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">Bulk Import</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCleanupDuplicates}
            disabled={isCleaningDuplicates}
            className={`flex items-center gap-2 px-4 py-2 rounded-full font-bold text-sm transition-colors shrink-0 border ${
              extraDuplicateIds.size > 0
                ? "bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-300"
                : "bg-white/5 hover:bg-white/10 border-white/10 text-gray-300"
            }`}
            title="Find and delete duplicate movies or TV shows"
          >
            {isCleaningDuplicates ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CopyCheck className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">
              {extraDuplicateIds.size > 0
                ? `Delete Duplicates (${extraDuplicateIds.size})`
                : "Remove Duplicates"}
            </span>
          </button>
          <button
            onClick={onAddNew}
            className="flex items-center gap-2 bg-[#222222] hover:bg-[#222222] text-white px-4 py-2 rounded-full font-bold text-sm transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Add New</span>
          </button>
        </div>
      </div>

      {extraDuplicateIds.size > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-300">
                {extraDuplicateIds.size} Duplicate {extraDuplicateIds.size === 1 ? "Copy" : "Copies"} Found ({duplicateTitleCount}{" "}
                {duplicateTitleCount === 1 ? "title" : "titles"})
              </p>
              <p className="text-xs text-amber-200/80 mt-0.5">
                Extra duplicate entries can be safely deleted while keeping the most complete copy with all player links.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCleanupDuplicates}
            disabled={isCleaningDuplicates}
            className="px-4 py-2 rounded-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold text-xs shrink-0 flex items-center gap-2 transition-colors"
          >
            {isCleaningDuplicates ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            Delete All Duplicates Now
          </button>
        </div>
      )}

      <div className="bg-white/5 backdrop-blur-md border border-white/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[800px]">
            <thead className="bg-white/5">
              <tr>
                <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/10">
                  Title
                </th>
                <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/10">
                  Genre
                </th>
                <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/10">
                  Year
                </th>
                <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/10">
                  Status
                </th>
                <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/10">
                  Added
                </th>
                <th className="p-4 text-xs font-bold text-gray-400 uppercase tracking-widest border-b border-white/10 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {displayedMedia.map((item) => {
                const thumbSrc = optimizeImageUrl(item.imageUrl, "thumb");
                return (
                <tr
                  key={item.id}
                  className="border-b border-white/5 hover:bg-white/5 transition-colors group"
                >
                  <td className="p-4 flex items-center gap-4">
                    <div className="relative w-12 h-16 rounded overflow-hidden bg-gray-800 shrink-0">
                      {isOptimizableImageSrc(thumbSrc) && (
                        <Image
                          src={thumbSrc}
                          alt={item.title}
                          width={48}
                          height={64}
                          sizes="48px"
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex flex-col">
                      <span className="font-bold text-white text-base">
                        {item.title}
                      </span>
                      <div className="flex gap-2 items-center mt-1">
                        <span className="px-1.5 py-0.5 bg-white/10 rounded text-[10px] font-bold text-gray-300">
                          {item.type}
                        </span>
                        {item.featured && (
                          <span className="px-1.5 py-0.5 bg-yellow-500/20 text-yellow-500 rounded text-[10px] font-bold">
                            Featured
                          </span>
                        )}
                        {extraDuplicateIds.has(item.id) && (
                          <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded text-[10px] font-bold">
                            Duplicate
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="p-4 text-sm text-gray-400 font-medium">
                    {item.genre || "—"}
                  </td>
                  <td className="p-4 text-sm text-gray-400 font-medium">
                    {item.year || "—"}
                  </td>
                  <td className="p-4">
                    <span
                      className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${item.status === "Draft" ? "bg-gray-500/20 text-gray-400" : "bg-[#222222]/20 text-red-400"}`}
                    >
                      {item.status || "Published"}
                    </span>
                  </td>
                  <td className="p-4 text-sm text-gray-400">
                    {formatDate(item.createdAt)}
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => handleQuickAlert(item)}
                        disabled={broadcastingId === item.id}
                        className="p-2 bg-red-600/20 hover:bg-red-600/40 rounded-full transition-colors text-red-400 disabled:opacity-50"
                        title="Send Alert to Telegram, Discord & Facebook"
                      >
                        {broadcastingId === item.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        onClick={() => onEdit(item)}
                        className="p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white"
                        title="Edit"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(item.id, item.title)}
                        className="p-2 bg-[#222222]/20 hover:bg-[#222222]/40 rounded-full transition-colors text-red-600"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
              })}
              {filteredMedia.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="p-12 text-center text-gray-500 font-medium"
                  >
                    No items found matching your criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {(visibleCount < filteredMedia.length || (hasMore && loadMore)) && (
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {visibleCount < filteredMedia.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 25)}
              className="px-5 py-2.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Show More Rows ({filteredMedia.length - visibleCount} loaded)
            </button>
          )}
          {hasMore && loadMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="px-5 py-2.5 rounded-full bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 text-red-300 text-xs font-bold transition-colors flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {loadingMore ? "Loading more from database..." : "Load Next Chunk from Database"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

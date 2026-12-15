'use client';

import { MediaItem } from "../types";
import {
  Play,
  Flag,
  ChevronLeft,
  Plus,
  Check,
  Share2,
  Heart,
  ListVideo,
  Search,
  SkipForward,
  X,
  Film,
} from "lucide-react";
import React, { useState, useRef, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { saveReport, useSiteSettings, getMediaById, getMediaBySlug, type SiteSettings } from "../supabase";
import { useOptionalAppContext } from "../components/MediaContext";
import VideoPlayerErrorBoundary from "../components/VideoPlayerErrorBoundary";
import SEO from "../components/SEO";
import Breadcrumbs from "../components/Breadcrumbs";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";
import SocialAlertLinks from "../components/SocialAlertLinks";
import { optimizeImageUrl } from "../utils/image";
import ResilientImage from "../components/ResilientImage";

const CustomVideoPlayer = dynamic(() => import("../components/CustomVideoPlayer"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 w-full h-full flex items-center justify-center bg-black z-10">
      <div className="w-10 h-10 border-4 border-red-600/30 border-t-red-600 rounded-full animate-spin" />
    </div>
  ),
});

const ShareModal = dynamic(() => import("../components/ShareModal"), {
  ssr: false,
});

const ReportModal = dynamic(() => import("../components/ReportModal"), {
  ssr: false,
});

const CastMember = dynamic(() => import("../components/CastMember"), {
  loading: () => <div className="w-20 h-24 rounded-xl bg-[#222222] shrink-0 animate-pulse" />,
});

const AdBannerSlot = dynamic(() => import("../components/AdBannerSlot"), {
  ssr: false,
});

const Markdown = dynamic(() => import("react-markdown"), {
  ssr: false,
});
import {
  buildVidyMovieUrl,
  buildVidyTvUrl,
  isVidyUrl,
  normalizeVidyEmbedInput,
  withVidyAutoplay,
} from "../lib/vidy";
import {
  buildVidFastMovieUrl,
  buildVidFastTvUrl,
  isVidFastUrl,
  normalizeVidFastEmbedInput,
  withVidFastAutoplay,
} from "../lib/vidfast";
import {
  buildEmbedMasterMovieUrl,
  buildEmbedMasterTvUrl,
  isEmbedMasterUrl,
  normalizeEmbedMasterInput,
  withEmbedMasterAutoplay,
} from "../lib/embedmaster";
import {
  buildVidSrcMovieUrl,
  buildVidSrcTvUrl,
  isVidSrcUrl,
  normalizeVidSrcInput,
  withVidSrcAutoplay,
} from "../lib/vidsrc";
import {
  buildVidaeasyMovieUrl,
  buildVidaeasyTvUrl,
  isVidaeasyUrl,
  normalizeVidaeasyInput,
  withVidaeasyAutoplay,
} from "../lib/vidaeasy";
import {
  buildVidNestMovieUrl,
  buildVidNestTvUrl,
  isVidNestUrl,
  normalizeVidNestInput,
  withVidNestAutoplay,
} from "../lib/vidnest";

interface WatchViewProps {
  item: MediaItem | null;
  initialSettings?: SiteSettings;
  onBack: () => void;
}

function isDirectStreamUrl(url?: string | null): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('.mp4') ||
    lower.includes('.m3u8') ||
    lower.includes('.mkv') ||
    lower.includes('.webm') ||
    lower.includes('firebasestorage.googleapis.com') ||
    lower.includes('herokuapp.com/stream') ||
    lower.includes('/stream/')
  );
}

let customPlayerPreloadStarted = false;
function preloadCustomPlayerChunk() {
  if (customPlayerPreloadStarted) return;
  customPlayerPreloadStarted = true;
  void import("../components/CustomVideoPlayer");
}

export default function WatchView({
  item: propItem,
  initialSettings,
  onBack,
}: WatchViewProps) {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const [item, setItem] = useState<MediaItem | null>(propItem);
  const [loading, setLoading] = useState(!propItem);
  const [isLiked, setIsLiked] = useState(false);
  const { settings } = useSiteSettings(initialSettings);

  useEffect(() => {
    let active = true;
    const needsFullHydration = Boolean(propItem && propItem._isSummary);

    if (propItem) {
      setItem(propItem);
      setLoading(false);
    }

    if ((!propItem || needsFullHydration) && id) {
      if (!propItem) setLoading(true);
      const fetchItem = async () => {
        try {
          if (id.startsWith('wp_') || id.length === 20) {
            const byId = await getMediaById(id);
            if (byId && active) {
              setItem({ ...byId, _isSummary: false });
              return;
            }
          }

          const slugData = await getMediaBySlug(id);
          if (slugData && active) {
            setItem({ ...slugData, _isSummary: false });
          }
        } catch (error) {
          console.error("Error fetching media:", error);
        } finally {
          if (active) setLoading(false);
        }
      };

      fetchItem();
    }

    return () => {
      active = false;
    };
  }, [propItem, id]);

  const appContext = useOptionalAppContext();
  const isAdded = item && appContext ? appContext.isInWatchlist(item.id) : false;
  const [isAdding, setIsAdding] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [isArticleExpanded, setIsArticleExpanded] = useState(false);

  const handleShare = () => {
    setIsShareModalOpen(true);
  };

  // For TV Shows, track selected episode
  const isSeries = item?.type === "TV";
  const seasonsArray = Array.isArray(item?.seasons) ? item.seasons : [];
  const defaultSeason = seasonsArray[0];
  const defaultEpisode = Array.isArray(defaultSeason?.episodes) ? defaultSeason.episodes[0] : undefined;
  const [selectedSeason, setSelectedSeason] = useState(defaultSeason);
  const [selectedEpisode, setSelectedEpisode] = useState(defaultEpisode);
  const [browsingSeasonNumber, setBrowsingSeasonNumber] = useState(defaultSeason?.seasonNumber || null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [episodeQuery, setEpisodeQuery] = useState("");
  const playerSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (item?.type === "TV" && item.seasons && item.seasons.length > 0 && !selectedSeason) {
      const firstSeason = item.seasons[0];
      setSelectedSeason(firstSeason);
      setSelectedEpisode(firstSeason.episodes?.[0]);
      setBrowsingSeasonNumber(firstSeason.seasonNumber || null);
    }
  }, [item?.type, item?.seasons, selectedSeason]);

  useEffect(() => {
    setEpisodeQuery("");
  }, [item?.id, browsingSeasonNumber]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [localSubtitle, setLocalSubtitle] = useState<{ url: string, label: string } | null>(null);

  // Video aspect ratio, subtitle styles are managed directly by CustomVideoPlayer
  const [aspectRatio, setAspectRatio] = useState<"auto" | "16:9" | "21:9" | "4:3" | "stretch">("auto");
  const [subtitleSize, setSubtitleSize] = useState<"small" | "normal" | "large">("normal");
  const [subtitleColor, setSubtitleColor] = useState<"white" | "yellow" | "cyan">("white");

  const rawVideoUrl = isSeries ? selectedEpisode?.videoUrl : item?.videoUrl;
  const videoUrls = useMemo(() => {
    if (typeof rawVideoUrl !== "string" || !rawVideoUrl) return [];
    const trimmed = rawVideoUrl.trim();
    if (!trimmed) return [];
    if (/<iframe[\s\S]*?<\/iframe>/i.test(trimmed)) {
      const matches = trimmed.match(/<iframe[\s\S]*?<\/iframe>/gi);
      return matches && matches.length > 0 ? matches.map((m: string) => m.trim()) : [trimmed];
    }
    return trimmed.split(/,|\n/).map((u: string) => u.trim()).filter(Boolean);
  }, [rawVideoUrl]);
  const [selectedVideoIndex, setSelectedVideoIndex] = useState(0);
  const [playingMode, setPlayingMode] = useState<"video" | "trailer">("video");

  // Anti-Download & Security Protection
  useEffect(() => {
    // Disable right click inside the app
    const handleContextMenu = (e: MouseEvent) => {
        e.preventDefault();
    };

    // Disable common DevTools shortcuts (F12, Ctrl+Shift+I, Ctrl+U)
    const handleKeyDown = (e: KeyboardEvent) => {
        if (
          e.key === 'F12' || 
          (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'J' || e.key === 'C')) || 
          (e.ctrlKey && e.key === 'U')
        ) {
             e.preventDefault();
             return false;
        }
    };

    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
        window.removeEventListener('contextmenu', handleContextMenu);
        window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [activeServerUrl, setActiveServerUrl] = useState<string | null>(null);
  const [isIframeLoaded, setIsIframeLoaded] = useState(false);

  useEffect(() => {
    setSelectedVideoIndex(0);
    setPlayingMode("video");
    setActiveServerUrl(null);
    setActiveServerId(null);
  }, [item?.id]);

  useEffect(() => {
    setSelectedVideoIndex(0);
    setPlayingMode("video");
    setActiveServerUrl(null);
  }, [selectedEpisode]);

  const playersData = useMemo(() => {
    const data = isSeries ? selectedEpisode?.players : item?.players;
    const list: { label: string, url: string, id: string }[] = [];
    const addedUrls = new Set<string>();
    
    // Add main video URLs first
    videoUrls.forEach((rawUrl, i) => {
      const url = isVidyUrl(rawUrl)
        ? normalizeVidyEmbedInput(rawUrl)
        : isVidFastUrl(rawUrl)
          ? normalizeVidFastEmbedInput(rawUrl)
          : isEmbedMasterUrl(rawUrl)
            ? normalizeEmbedMasterInput(rawUrl)
            : isVidSrcUrl(rawUrl)
              ? normalizeVidSrcInput(rawUrl)
              : isVidaeasyUrl(rawUrl)
                ? normalizeVidaeasyInput(rawUrl)
                : isVidNestUrl(rawUrl)
                  ? normalizeVidNestInput(rawUrl)
                  : rawUrl;
      if (url && !addedUrls.has(url)) {
        list.push({
          label: isVidyUrl(url)
            ? 'Vidy'
            : isVidFastUrl(url)
              ? 'VidFast'
              : isEmbedMasterUrl(url)
                ? 'EmbedMaster'
                : isVidSrcUrl(url)
                  ? 'VidSrc'
                  : isVidaeasyUrl(url)
                    ? 'Vidaeasy'
                    : isVidNestUrl(url)
                      ? 'VidNest'
                      : (list.length === 0 ? 'Server 1 (No Ads)' : `Server ${list.length + 1} (Ads)`),
          url,
          id: `main-${i}`,
        });
        addedUrls.add(url);
      }
    });

    const explicitVidy = data?.vidy ? normalizeVidyEmbedInput(data.vidy) : '';
    const autoVidy = !explicitVidy && item?.tmdbId
      ? (isSeries
          ? buildVidyTvUrl(item.tmdbId, selectedSeason?.seasonNumber || 1, selectedEpisode?.episodeNumber || 1)
          : buildVidyMovieUrl(item.tmdbId))
      : '';
    const vidyUrl = explicitVidy || autoVidy;

    if (vidyUrl && !addedUrls.has(vidyUrl)) {
      list.push({ label: 'Vidy', url: vidyUrl, id: 'vidy' });
      addedUrls.add(vidyUrl);
    }

    const explicitVidFast = data?.vidfast ? normalizeVidFastEmbedInput(data.vidfast) : '';
    const autoVidFast = !explicitVidFast && item?.tmdbId
      ? (isSeries
          ? buildVidFastTvUrl(item.tmdbId, selectedSeason?.seasonNumber || 1, selectedEpisode?.episodeNumber || 1)
          : buildVidFastMovieUrl(item.tmdbId))
      : '';
    const vidfastUrl = explicitVidFast || autoVidFast;

    if (vidfastUrl && !addedUrls.has(vidfastUrl)) {
      list.push({ label: 'VidFast', url: vidfastUrl, id: 'vidfast' });
      addedUrls.add(vidfastUrl);
    }

    const explicitEmbedMaster = data?.embedmaster ? normalizeEmbedMasterInput(data.embedmaster) : '';
    const autoEmbedMaster = !explicitEmbedMaster && item?.tmdbId
      ? (isSeries
          ? buildEmbedMasterTvUrl(item.tmdbId, selectedSeason?.seasonNumber || 1, selectedEpisode?.episodeNumber || 1)
          : buildEmbedMasterMovieUrl(item.tmdbId))
      : '';
    const embedmasterUrl = explicitEmbedMaster || autoEmbedMaster;

    if (embedmasterUrl && !addedUrls.has(embedmasterUrl)) {
      list.push({ label: 'EmbedMaster', url: embedmasterUrl, id: 'embedmaster' });
      addedUrls.add(embedmasterUrl);
    }

    const explicitVidSrc = data?.vidsrc ? normalizeVidSrcInput(data.vidsrc) : '';
    const autoVidSrc = !explicitVidSrc && item?.tmdbId
      ? (isSeries
          ? buildVidSrcTvUrl(item.tmdbId, selectedSeason?.seasonNumber || 1, selectedEpisode?.episodeNumber || 1)
          : buildVidSrcMovieUrl(item.tmdbId))
      : '';
    const vidsrcUrl = explicitVidSrc || autoVidSrc;

    if (vidsrcUrl && !addedUrls.has(vidsrcUrl)) {
      list.push({ label: 'VidSrc', url: vidsrcUrl, id: 'vidsrc' });
      addedUrls.add(vidsrcUrl);
    }

    const explicitVidaeasy = data?.vidaeasy ? normalizeVidaeasyInput(data.vidaeasy) : '';
    const autoVidaeasy = !explicitVidaeasy && item?.tmdbId
      ? (isSeries
          ? buildVidaeasyTvUrl(item.tmdbId, selectedSeason?.seasonNumber || 1, selectedEpisode?.episodeNumber || 1)
          : buildVidaeasyMovieUrl(item.tmdbId))
      : '';
    const vidaeasyUrl = explicitVidaeasy || autoVidaeasy;

    if (vidaeasyUrl && !addedUrls.has(vidaeasyUrl)) {
      list.push({ label: 'Vidaeasy', url: vidaeasyUrl, id: 'vidaeasy' });
      addedUrls.add(vidaeasyUrl);
    }

    const explicitVidNest = data?.vidnest ? normalizeVidNestInput(data.vidnest) : '';
    const autoVidNest = !explicitVidNest && item?.tmdbId
      ? (isSeries
          ? buildVidNestTvUrl(item.tmdbId, selectedSeason?.seasonNumber || 1, selectedEpisode?.episodeNumber || 1)
          : buildVidNestMovieUrl(item.tmdbId))
      : '';
    const vidnestUrl = explicitVidNest || autoVidNest;

    if (vidnestUrl && !addedUrls.has(vidnestUrl)) {
      list.push({ label: 'VidNest', url: vidnestUrl, id: 'vidnest' });
      addedUrls.add(vidnestUrl);
    }

    if (data) {
      if (data.player2) {
        const p2 = isVidyUrl(data.player2)
          ? normalizeVidyEmbedInput(data.player2)
          : isVidFastUrl(data.player2)
            ? normalizeVidFastEmbedInput(data.player2)
            : isEmbedMasterUrl(data.player2)
              ? normalizeEmbedMasterInput(data.player2)
              : isVidSrcUrl(data.player2)
                ? normalizeVidSrcInput(data.player2)
                : isVidaeasyUrl(data.player2)
                  ? normalizeVidaeasyInput(data.player2)
                  : isVidNestUrl(data.player2)
                    ? normalizeVidNestInput(data.player2)
                    : data.player2;
        if (!addedUrls.has(p2)) {
          list.push({
            label: isVidyUrl(p2)
              ? 'Vidy'
              : isVidFastUrl(p2)
                ? 'VidFast'
                : isEmbedMasterUrl(p2)
                  ? 'EmbedMaster'
                  : isVidSrcUrl(p2)
                    ? 'VidSrc'
                    : isVidaeasyUrl(p2)
                      ? 'Vidaeasy'
                      : isVidNestUrl(p2)
                        ? 'VidNest'
                        : (list.length === 0 ? 'Server 1 (No Ads)' : `Server ${list.length + 1} (Ads)`),
            url: p2,
            id: '2',
          });
          addedUrls.add(p2);
        }
      }
      if (data.player3) {
        const p3 = isVidyUrl(data.player3)
          ? normalizeVidyEmbedInput(data.player3)
          : isVidFastUrl(data.player3)
            ? normalizeVidFastEmbedInput(data.player3)
            : isEmbedMasterUrl(data.player3)
              ? normalizeEmbedMasterInput(data.player3)
              : isVidSrcUrl(data.player3)
                ? normalizeVidSrcInput(data.player3)
                : isVidaeasyUrl(data.player3)
                  ? normalizeVidaeasyInput(data.player3)
                  : isVidNestUrl(data.player3)
                    ? normalizeVidNestInput(data.player3)
                    : data.player3;
        if (!addedUrls.has(p3)) {
          list.push({
            label: isVidyUrl(p3)
              ? 'Vidy'
              : isVidFastUrl(p3)
                ? 'VidFast'
                : isEmbedMasterUrl(p3)
                  ? 'EmbedMaster'
                  : isVidSrcUrl(p3)
                    ? 'VidSrc'
                    : isVidaeasyUrl(p3)
                      ? 'Vidaeasy'
                      : isVidNestUrl(p3)
                        ? 'VidNest'
                        : (list.length === 0 ? 'Server 1 (No Ads)' : `Server ${list.length + 1} (Ads)`),
            url: p3,
            id: '3',
          });
          addedUrls.add(p3);
        }
      }
      if (data.player4) {
        const p4 = isVidyUrl(data.player4)
          ? normalizeVidyEmbedInput(data.player4)
          : isVidFastUrl(data.player4)
            ? normalizeVidFastEmbedInput(data.player4)
            : isEmbedMasterUrl(data.player4)
              ? normalizeEmbedMasterInput(data.player4)
              : isVidSrcUrl(data.player4)
                ? normalizeVidSrcInput(data.player4)
                : isVidaeasyUrl(data.player4)
                  ? normalizeVidaeasyInput(data.player4)
                  : isVidNestUrl(data.player4)
                    ? normalizeVidNestInput(data.player4)
                    : data.player4;
        if (!addedUrls.has(p4)) {
          list.push({
            label: isVidyUrl(p4)
              ? 'Vidy'
              : isVidFastUrl(p4)
                ? 'VidFast'
                : isEmbedMasterUrl(p4)
                  ? 'EmbedMaster'
                  : isVidSrcUrl(p4)
                    ? 'VidSrc'
                    : isVidaeasyUrl(p4)
                      ? 'Vidaeasy'
                      : isVidNestUrl(p4)
                        ? 'VidNest'
                        : (list.length === 0 ? 'Server 1 (No Ads)' : `Server ${list.length + 1} (Ads)`),
            url: p4,
            id: '4',
          });
          addedUrls.add(p4);
        }
      }
    }
    return list;
  }, [isSeries, selectedSeason, selectedEpisode, item, videoUrls]);

  const currentVideoUrl = useMemo(() => {
    const selectedServer = activeServerId
      ? playersData.find((p) => p.id === activeServerId)
      : null;
    const rawCandidate =
      playingMode === "trailer"
        ? item?.trailerUrl
        : (activeServerUrl || selectedServer?.url || videoUrls[selectedVideoIndex] || playersData[0]?.url || null);
    let url = typeof rawCandidate === "string" ? rawCandidate : null;
    if (url) {
      const iframeMatch = url.match(/<iframe[\s\S]*?\bsrc\s*=\s*["']([^"']+)["']/i);
      if (iframeMatch && iframeMatch[1]) {
        url = iframeMatch[1].trim();
      }
      
      if (url.includes("youtube.com/watch?v=")) {
        url = url.replace("watch?v=", "embed/");
        const ampersandIndex = url.indexOf("&");
        if (ampersandIndex !== -1) {
          url = url.substring(0, ampersandIndex);
        }
      } else if (url.includes("youtu.be/")) {
        url = url.replace("youtu.be/", "youtube.com/embed/");
        const questionIndex = url.indexOf("?");
        if (questionIndex !== -1) {
          url = url.substring(0, questionIndex);
        }
      } else if (isVidyUrl(url)) {
        url = isPlaying ? withVidyAutoplay(url) : normalizeVidyEmbedInput(url);
      } else if (isVidFastUrl(url)) {
        url = isPlaying ? withVidFastAutoplay(url) : normalizeVidFastEmbedInput(url);
      } else if (isEmbedMasterUrl(url)) {
        url = isPlaying ? withEmbedMasterAutoplay(url) : normalizeEmbedMasterInput(url);
      } else if (isVidSrcUrl(url)) {
        url = isPlaying ? withVidSrcAutoplay(url) : normalizeVidSrcInput(url);
      } else if (isVidaeasyUrl(url)) {
        url = isPlaying ? withVidaeasyAutoplay(url) : normalizeVidaeasyInput(url);
      } else if (isVidNestUrl(url)) {
        url = isPlaying ? withVidNestAutoplay(url) : normalizeVidNestInput(url);
      }
    }
    return url;
  }, [playingMode, item, videoUrls, selectedVideoIndex, activeServerUrl, activeServerId, playersData, isPlaying]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const candidateUrls = [
      currentVideoUrl,
      ...playersData.slice(0, 3).map((p) => p.url),
    ].filter(Boolean) as string[];
    const seenOrigins = new Set<string>();
    const addedLinks: HTMLLinkElement[] = [];

    for (const candidate of candidateUrls) {
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
        const origin = parsed.origin;
        if (seenOrigins.has(origin)) continue;
        seenOrigins.add(origin);

        if (!document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
          const preconnect = document.createElement("link");
          preconnect.rel = "preconnect";
          preconnect.href = origin;
          preconnect.crossOrigin = "anonymous";
          document.head.appendChild(preconnect);
          addedLinks.push(preconnect);
        }
      } catch {
        // Ignore non-URL embed strings
      }
    }

    return () => {
      for (const link of addedLinks) {
        link.remove();
      }
    };
  }, [currentVideoUrl, playersData]);

  useEffect(() => {
    if (!isDirectStreamUrl(currentVideoUrl)) return;
    if (typeof window === "undefined") return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (win.requestIdleCallback) {
      const idleId = win.requestIdleCallback(() => preloadCustomPlayerChunk(), { timeout: 1200 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(() => preloadCustomPlayerChunk(), 400);
    return () => window.clearTimeout(timer);
  }, [currentVideoUrl]);

  useEffect(() => {
    setIsIframeLoaded(false);
  }, [currentVideoUrl, isPlaying]);

  const handleAdClick = () => {
    if (settings?.adDirectLink) {
      const newWin = window.open(settings.adDirectLink, '_blank');
      if (newWin) {
        newWin.blur();
        window.focus();
      }
    }
  };

  const subtitleVttTextRaw = playingMode === "trailer" ? null : (isSeries
    ? selectedEpisode?.subtitle_vtt
    : item?.subtitle_vtt);

  const [dynamicSubtitleUrl, setDynamicSubtitleUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!subtitleVttTextRaw) {
      setDynamicSubtitleUrl(null);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;

    const prepareSubtitle = async () => {
      let text = subtitleVttTextRaw;
      if (!subtitleVttTextRaw.trimStart().startsWith("WEBVTT")) {
        try {
          const LZString = (await import("lz-string")).default;
          const decompressed = LZString.decompressFromUTF16(subtitleVttTextRaw);
          if (decompressed) text = decompressed;
        } catch {
          text = subtitleVttTextRaw;
        }
      }
      if (!active) return;
      const blob = new Blob([text], { type: 'text/vtt' });
      objectUrl = URL.createObjectURL(blob);
      setDynamicSubtitleUrl(objectUrl);
    };

    prepareSubtitle();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [subtitleVttTextRaw]);

  const currentSubtitleUrl = playingMode === "trailer" ? null : 
    (dynamicSubtitleUrl || (isSeries ? selectedEpisode?.subtitleUrl : item?.subtitleUrl));

  const prevItemIdRef = useRef<string | undefined>(item?.id);
  useEffect(() => {
    if (!item) return;
    const itemChanged = prevItemIdRef.current !== item.id;
    prevItemIdRef.current = item.id;

    if (itemChanged) {
      setSelectedSeason(item.seasons?.[0]);
      setSelectedEpisode(item.seasons?.[0]?.episodes?.[0]);
      setBrowsingSeasonNumber(item.seasons?.[0]?.seasonNumber || null);
      setIsPlaying(false);
    } else if (!selectedSeason && item.seasons && item.seasons.length > 0) {
      const firstSeason = item.seasons[0];
      setSelectedSeason(firstSeason);
      setSelectedEpisode(firstSeason.episodes?.[0]);
      setBrowsingSeasonNumber(firstSeason.seasonNumber || null);
    }
  }, [item, selectedSeason]);

  useEffect(() => {
    if (selectedSeason) {
      setBrowsingSeasonNumber(selectedSeason.seasonNumber);
    }
  }, [selectedSeason]);

  // Subtitles and Skip Intro transitions are now managed directly inside the custom lightweight video player.
  const handleSubtitleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    let text = await file.text();
    
    // Convert simple SRT to VTT if needed for browser native parsing support
    if (file.name.endsWith('.srt') || text.trim().match(/^\d+$/m)) {
      text = 'WEBVTT\n\n' + text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    }

    const blob = new Blob([text], { type: 'text/vtt' });
    const url = URL.createObjectURL(blob);
    
    setLocalSubtitle({ url, label: file.name });
    
    // reset input
    e.target.value = '';
  };

  const handlePlay = () => {
    handleAdClick();
    setPlayingMode("video");
    if (
      videoUrls[selectedVideoIndex] ||
      (isSeries && selectedEpisode?.videoUrl) ||
      item?.videoUrl ||
      playersData.length > 0
    ) {
      setIsPlaying(true);
    } else {
      alert("No video URL available for this item.");
    }
  };

  const handleAddToWatchlist = async () => {
    if (!item) return;
    if (!appContext) {
      toast.error("Please sign in to save titles to your personal Watchlist.");
      return;
    }
    setIsAdding(true);
    try {
      const added = await appContext.toggleWatchlistItem(item);
      if (added) {
        toast.success(`Saved "${item.title}" to My List!`, { icon: '🔖' });
      } else {
        toast.success(`Removed "${item.title}" from My List`);
      }
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Please sign in to save titles to your personal Watchlist.");
    } finally {
      setIsAdding(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportReason) {
      alert("Please select a reason");
      return;
    }
    setIsSubmittingReport(true);
    try {
      await saveReport(item.id, reportReason);
      alert("Report submitted successfully. We will review it shortly.");
      setIsReportModalOpen(false);
      setReportReason("");
    } catch (error: any) {
      console.error(error);
      alert("Failed to submit report.");
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const handleSkipIntro = () => {
    // Handled internally within CustomVideoPlayer
  };

  const handleNextEpisode = () => {
    if (!isSeries || !item?.seasons || !selectedSeason || !selectedEpisode) return;
    
    const seasonIndex = item.seasons.findIndex(s => s.seasonNumber === selectedSeason.seasonNumber);
    if (seasonIndex === -1) return;
    
    const season = item.seasons[seasonIndex];
    if (!season.episodes) return;
    const epIndex = season.episodes.findIndex(e => e.episodeNumber === selectedEpisode.episodeNumber);
    
    if (epIndex >= 0 && epIndex < season.episodes.length - 1) {
      // Next episode in current season
      const nextEp = season.episodes[epIndex + 1];
      setSelectedEpisode(nextEp);
      setIsPlaying(Boolean(
        nextEp.videoUrl ||
        nextEp.players?.vidy ||
        nextEp.players?.vidfast ||
        nextEp.players?.embedmaster ||
        nextEp.players?.vidsrc ||
        nextEp.players?.vidaeasy ||
        nextEp.players?.vidnest ||
        nextEp.players?.player2 ||
        nextEp.players?.player3 ||
        nextEp.players?.player4 ||
        item?.tmdbId
      ));
    } else if (seasonIndex < item.seasons.length - 1) {
      // First episode of next season
      const nextSeason = item.seasons[seasonIndex + 1];
      if (nextSeason.episodes && nextSeason.episodes.length > 0) {
        const nextEp = nextSeason.episodes[0];
        setSelectedSeason(nextSeason);
        setSelectedEpisode(nextEp);
        setIsPlaying(Boolean(
          nextEp.videoUrl ||
          nextEp.players?.vidy ||
          nextEp.players?.vidfast ||
          nextEp.players?.embedmaster ||
          nextEp.players?.vidsrc ||
          nextEp.players?.vidaeasy ||
          nextEp.players?.vidnest ||
          nextEp.players?.player2 ||
          nextEp.players?.player3 ||
          nextEp.players?.player4 ||
          item?.tmdbId
        ));
      } else {
        alert("Next season has no episodes available yet.");
      }
    } else {
      alert("You have reached the final episode!");
    }
  };

  if (loading) {
    return (
      <div className="flex-grow flex items-center justify-center min-h-[50vh]">
        <SEO />
        <div className="w-8 h-8 border-4 border-[#2a2a2a] border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="flex-grow flex flex-col items-center justify-center text-center p-8 gap-4 min-h-[50vh]">
        <SEO title="Media Not Found" />
        <h2 className="text-2xl font-bold text-white">Media Not Found</h2>
        <p className="text-gray-400">The requested movie or show could not be found.</p>
        <button onClick={() => router.push('/')} className="px-6 py-2 bg-red-700 text-white font-medium rounded">Return Home</button>
      </div>
    );
  }


  const playerBackdropSrc = optimizeImageUrl(item.bannerUrl || item.heroUrl || item.imageUrl, "hero");
  const detailsPosterSrc = optimizeImageUrl(item.imageUrl, "poster");

  return (
    <>
      <SEO item={item} type={item.type === 'MOVIE' ? 'video.movie' : 'video.tv_show'} />
      {isShareModalOpen && (
        <ShareModal
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
          url={`https://moviezen.me/${item.type === 'MOVIE' ? 'movie' : 'tv'}/${item.slug || item.id}`}
          title={item.title}
        />
      )}

      <div className="px-3 py-4 sm:p-6 md:p-10 max-w-[1600px] mx-auto w-full flex-grow flex flex-col items-center">
        {/* Breadcrumb Navigation */}
        <Breadcrumbs 
          items={[
            { label: item.type === 'MOVIE' ? 'Movies' : 'TV Shows', path: item.type === 'MOVIE' ? '/movies' : '/tv-series' },
            ...(isSeries && selectedSeason ? [
              { label: item.title, path: `/${item.type === 'MOVIE' ? 'movie' : 'tv'}/${item.slug || item.id}` },
              { label: `Season ${selectedSeason.seasonNumber}` }
            ] : [
              { label: item.title }
            ])
          ]}
        />

        <div className="w-full max-w-6xl flex flex-col gap-4 sm:gap-6">
        {/* Action bar above player */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          {/* Series Only */}
          {isSeries ? (
            <div className="flex gap-2.5 sm:gap-4">
              <button
                onClick={onBack}
                aria-label="Go Back"
                className="bg-red-700/80 hover:bg-red-600 min-w-[44px] min-h-[44px] sm:w-10 sm:h-10 rounded flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="text-white w-5 h-5" />
              </button>
              <button
                onClick={onBack}
                className="bg-red-700 hover:bg-red-600 text-white px-5 py-2 min-h-[44px] sm:min-h-0 rounded font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                Series Home
              </button>
            </div>
          ) : <div />}
        </div>

        {/* Top Banner Ad Slot */}
        <AdBannerSlot slot="watchTop" settings={settings} />

        {/* Video Player Area (full-bleed width on mobile phones, rounded card on sm+) */}
        <div
          ref={playerSectionRef}
          className="-mx-3 w-[calc(100%+1.5rem)] sm:mx-0 sm:w-full bg-black border-y sm:border border-[#2a2a2a] rounded-none sm:rounded-xl relative overflow-hidden flex items-center justify-center group touch-manipulation scroll-mt-24"
          style={{
            aspectRatio: aspectRatio === "auto" || aspectRatio === "stretch" ? "16/9" : aspectRatio.replace(":", "/"),
          }}
        >
          <VideoPlayerErrorBoundary fallbackUrl={currentVideoUrl || undefined}>
            {/* Hidden File Input for Subtitles */}
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleSubtitleUpload} 
              accept=".srt,.vtt" 
              className="hidden" 
            />
            {isPlaying && currentVideoUrl ? (
              <>
                {isDirectStreamUrl(currentVideoUrl) ? (
                  <CustomVideoPlayer
                    videoUrl={currentVideoUrl}
                    videoUrls={videoUrls}
                    selectedVideoIndex={selectedVideoIndex}
                    setSelectedVideoIndex={setSelectedVideoIndex}
                    subtitleUrl={currentSubtitleUrl}
                    localSubtitle={localSubtitle}
                    onSubtitleUpload={handleSubtitleUpload}
                    isSeries={isSeries}
                    onNextEpisode={isSeries ? handleNextEpisode : undefined}
                    onSkipIntro={handleSkipIntro}
                    title={item.title + (isSeries && selectedEpisode ? ` - S${selectedSeason?.seasonNumber || 1} E${selectedEpisode?.episodeNumber || 1}` : "")}
                    onBack={onBack}
                    aspectRatio={aspectRatio}
                    setAspectRatio={setAspectRatio}
                    subtitleSize={subtitleSize}
                    setSubtitleSize={setSubtitleSize}
                    subtitleColor={subtitleColor}
                    setSubtitleColor={setSubtitleColor}
                  />
                ) : (
                  <>
                    {!isIframeLoaded && (
                      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 pointer-events-none gap-3">
                        <div className="w-10 h-10 border-4 border-red-600/30 border-t-red-600 rounded-full animate-spin" />
                        <span className="text-xs font-medium text-gray-300 tracking-wide">Connecting to stream...</span>
                      </div>
                    )}
                    <iframe
                      key={currentVideoUrl}
                      src={currentVideoUrl}
                      loading="eager"
                      onLoad={() => setIsIframeLoaded(true)}
                      className="absolute inset-0 w-full h-full border-0 z-10 bg-black"
                      allowFullScreen
                      allow="encrypted-media *; autoplay *; fullscreen *; accelerometer; clipboard-write; gyroscope; picture-in-picture *"
                      referrerPolicy="origin"
                      title={
                        isVidyUrl(currentVideoUrl)
                          ? `${item.title} - Vidy Embed Player`
                          : isVidFastUrl(currentVideoUrl)
                            ? `${item.title} - VidFast Embed Player`
                            : isEmbedMasterUrl(currentVideoUrl)
                              ? `${item.title} - EmbedMaster Embed Player`
                              : isVidSrcUrl(currentVideoUrl)
                                ? `${item.title} - VidSrc Embed Player`
                                : isVidaeasyUrl(currentVideoUrl)
                                  ? `${item.title} - Vidaeasy Embed Player`
                                  : isVidNestUrl(currentVideoUrl)
                                    ? `${item.title} - VidNest Embed Player`
                                    : "Video Player"
                      }
                    />
                  </>
                )}
              </>
            ) : (
              <>
                <ResilientImage
                  src={playerBackdropSrc}
                  fallbackSrc={detailsPosterSrc}
                  alt={`${item.title} Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Series'} Backdrop`}
                  fill
                  priority
                  loading="eager"
                  sizes="(max-width: 768px) 100vw, 1152px"
                  referrerPolicy="no-referrer"
                  className="object-cover opacity-45"
                  tmdbFallback={{
                    tmdbId: item.tmdbId,
                    title: item.title,
                    year: item.year,
                    mediaType: item.type,
                    kind: "backdrop",
                    variant: "hero",
                  }}
                  fallbackNode={<div className="w-full h-full bg-[#111111]" />}
                />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/45"></div>

              <div className="relative z-10 flex flex-col items-center gap-3 sm:gap-6 px-4">
                {item.isUpcoming && !currentVideoUrl ? (
                  <div className="flex flex-col items-center gap-2 sm:gap-4 bg-black/70 px-5 py-4 sm:px-8 sm:py-6 rounded-2xl border border-yellow-500/30 backdrop-blur-md shadow-[0_0_50px_rgba(234,179,8,0.15)] max-w-sm text-center">
                    <span className="text-yellow-500 font-bold uppercase tracking-widest text-xs sm:text-sm">UPCOMING</span>
                    <p className="text-white font-black text-lg sm:text-2xl">This {item.type === "MOVIE" ? "Movie" : "Series"} is Upcoming</p>
                    <p className="text-gray-400 text-xs sm:text-sm">
                      Check back later when it's officially released!
                    </p>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={handlePlay}
                      onMouseEnter={() => {
                        if (isDirectStreamUrl(currentVideoUrl)) preloadCustomPlayerChunk();
                      }}
                      onTouchStart={() => {
                        if (isDirectStreamUrl(currentVideoUrl)) preloadCustomPlayerChunk();
                      }}
                      aria-label="Play Video"
                      className="w-16 h-16 sm:w-20 sm:h-20 bg-white hover:bg-gray-200 rounded-full flex items-center justify-center transition-transform hover:scale-110 active:scale-95 shadow-[0_0_30px_rgba(255,255,255,0.3)] cursor-pointer"
                    >
                      <Play className="fill-black w-7 h-7 sm:w-8 sm:h-8 ml-1" />
                    </button>
                    
                    {videoUrls.length > 1 && (
                      <div className="flex items-center gap-2 sm:gap-3 bg-black/70 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg border border-white/10 backdrop-blur-sm flex-wrap justify-center max-w-full">
                        <span className="text-gray-300 font-medium text-xs sm:text-sm">Quality:</span>
                        <div className="flex flex-wrap justify-center gap-1.5 sm:gap-2">
                          {videoUrls.map((url: string, idx: number) => {
                            let label = `Source ${idx + 1}`;
                            if (url.toLowerCase().includes('1080')) label = '1080p';
                            else if (url.toLowerCase().includes('720')) label = '720p';
                            else if (url.toLowerCase().includes('480')) label = '480p';
                            else if (url.toLowerCase().includes('4k')) label = '4K';
                            
                            return (
                              <button 
                                key={idx} 
                                onClick={() => setSelectedVideoIndex(idx)}
                                className={`px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded font-bold text-xs sm:text-sm transition-colors border cursor-pointer ${selectedVideoIndex === idx ? 'bg-red-600 text-white border-red-600' : 'bg-[#1a1a1a] text-gray-300 border-[#2a2a2a] hover:border-gray-500 hover:text-white'}`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
          </VideoPlayerErrorBoundary>
        </div>

        {/* Player Selection */}
        <div className="w-full flex flex-col md:flex-row items-start md:items-center justify-between gap-2.5 sm:gap-4 p-3 sm:py-4 sm:px-3 bg-black/40 border border-[#2a2a2a] rounded-lg mt-1 sm:mt-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 w-full">
            <span className="text-gray-400 text-xs sm:text-sm font-medium shrink-0">Having trouble? Try another server.</span>
            <div className="flex items-center gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible pb-1 sm:pb-0 hide-scrollbar w-full sm:w-auto">
              {playersData.map((player, index) => {
                const isActive =
                  activeServerUrl === player.url ||
                  (!activeServerUrl && activeServerId === player.id) ||
                  (!activeServerUrl && !activeServerId && index === 0);
                const isEmbedServer =
                  player.id === 'vidy' ||
                  player.id === 'vidfast' ||
                  player.id === 'embedmaster' ||
                  player.id === 'vidsrc' ||
                  player.id === 'vidaeasy' ||
                  player.id === 'vidnest' ||
                  isVidyUrl(player.url) ||
                  isVidFastUrl(player.url) ||
                  isEmbedMasterUrl(player.url) ||
                  isVidSrcUrl(player.url) ||
                  isVidaeasyUrl(player.url) ||
                  isVidNestUrl(player.url);
                return (
                  <button
                    key={player.id}
                    onMouseEnter={() => {
                      if (isDirectStreamUrl(player.url)) preloadCustomPlayerChunk();
                    }}
                    onTouchStart={() => {
                      if (isDirectStreamUrl(player.url)) preloadCustomPlayerChunk();
                    }}
                    onClick={() => {
                      if (player.label.includes('(Ads)')) {
                        handleAdClick();
                      }
                      setPlayingMode("video");
                      setActiveServerId(player.id);
                      setActiveServerUrl(player.url);
                      setIsPlaying(true);
                    }}
                    className={`px-3.5 sm:px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg font-bold text-xs sm:text-sm transition-all border flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-95 ${
                      isActive
                        ? isEmbedServer
                          ? 'bg-red-600 text-white border-red-500 shadow-[0_0_15px_rgba(220,38,38,0.35)]'
                          : 'bg-green-600 text-white border-green-500 shadow-[0_0_15px_rgba(34,197,94,0.3)]'
                        : 'bg-[#1a1a1a] text-gray-300 border-[#2a2a2a] hover:border-gray-500 hover:text-white'
                    }`}
                  >
                    {isEmbedServer && <Play className="w-3.5 h-3.5 fill-current" />}
                    {player.label}
                  </button>
                );
              })}
              {playersData.length === 0 && (
                <span className="text-gray-500 text-sm">Main Player Only</span>
              )}
            </div>
          </div>
        </div>

        {/* Social Media Movie Alert Channels */}
        <SocialAlertLinks settings={settings} />

        {/* Below Player Banner Ad Slot */}
        <AdBannerSlot slot="watchBottom" settings={settings} className="my-2" />

        {/* Below Player Actions */}
        <div className="flex justify-between items-center py-1 sm:py-2 mb-2 sm:mb-4 gap-2">
          <button 
            onClick={() => setIsReportModalOpen(true)}
            className="bg-red-900/60 hover:bg-red-900/80 hover:shadow-[0_0_15px_rgba(220,38,38,0.3)] text-white font-medium px-4 py-2 min-h-[44px] sm:min-h-0 rounded flex items-center gap-2 transition-all duration-300 text-sm hover:scale-[1.05] cursor-pointer whitespace-nowrap"
          >
            <Flag className="w-4 h-4" /> Report
          </button>

          <div className="flex gap-2">
            <button 
              onClick={handleShare}
              className="bg-[#1a1a1a] hover:bg-[#2a2a2a] border border-[#2a2a2a] hover:border-blue-500/50 hover:shadow-[0_0_15px_rgba(59,130,246,0.2)] text-white px-4 py-2 min-h-[44px] sm:min-h-0 rounded flex items-center gap-2 text-sm font-medium transition-all duration-300 hover:scale-[1.05] cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" /> Share
            </button>
          </div>
        </div>

        {/* Unified Details Hero Card */}
        <div className="bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl p-4 sm:p-6 md:p-8 flex flex-col md:flex-row gap-6 sm:gap-8 mb-8">
          <div className="w-36 sm:w-56 aspect-[2/3] shrink-0 relative rounded-lg overflow-hidden shadow-lg shadow-black/50 mx-auto md:mx-0 bg-[#141414]">
            <ResilientImage
              src={detailsPosterSrc}
              fallbackSrc={playerBackdropSrc}
              alt={`${item.title} Full ${item.type === 'MOVIE' ? 'Movie' : 'TV Series'} Poster`}
              fill
              sizes="(max-width: 640px) 144px, 224px"
              referrerPolicy="no-referrer"
              loading="lazy"
              className="object-cover rounded-lg"
              tmdbFallback={{
                tmdbId: item.tmdbId,
                title: item.title,
                year: item.year,
                mediaType: item.type,
                kind: "poster",
                variant: "poster",
              }}
              fallbackNode={
                <div className="w-full h-full bg-[#141414] flex flex-col items-center justify-center p-4 text-center gap-2">
                  <Film className="w-8 h-8 text-gray-600" aria-hidden="true" />
                  <span className="text-xs font-semibold text-gray-400 line-clamp-2">{item.title}</span>
                </div>
              }
            />
          </div>
          <div className="flex flex-col max-w-3xl w-full">
            <div className="flex items-center gap-3 sm:gap-4 mb-2 flex-wrap">
              <h1 className="text-2xl sm:text-3xl md:text-4xl text-white font-bold">
                {item.title}{" "}
                <span className="text-gray-400 text-xl sm:text-2xl md:text-3xl">({item.year})</span>
              </h1>
              {isPlaying && (
                <span className="flex items-center gap-2 bg-[#222222] text-white text-[10px] sm:text-xs font-bold px-3 py-1.5 rounded outline outline-1 outline-red-500/50 shadow-[0_0_15px_rgba(220,38,38,0.4)] uppercase tracking-wider">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
                  </span>
                  Playing
                </span>
              )}
            </div>
            {item.network && (
              <p className="text-red-600 font-semibold text-sm mb-4">
                {item.network}
              </p>
            )}

            <div className="flex items-center gap-4 text-xs font-semibold text-gray-300 mb-6 flex-wrap">
              <div className="flex gap-2">
                <span className="bg-yellow-500 text-black px-1.5 rounded-sm">
                  IMDb
                </span>
                <span>{item.rating || "N/A"}</span>
              </div>
              {(() => {
                const genreList = Array.isArray(item.genres) && item.genres.length > 0
                  ? item.genres.map((g) => String(g || "").trim()).filter(Boolean)
                  : typeof item.genre === "string"
                    ? item.genre.split(",").map((g) => g.trim()).filter(Boolean)
                    : [];
                if (genreList.length === 0) return null;
                return (
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="text-gray-400">Genre:</span>{" "}
                    {genreList.map((g, i) => (
                      <React.Fragment key={`${g}-${i}`}>
                        <Link href={`/discover?q=${encodeURIComponent(g)}`} className="text-white hover:text-red-500 transition-colors underline decoration-transparent hover:decoration-red-500">
                          {g}
                        </Link>
                        {i < genreList.length - 1 ? <span className="text-gray-400">,</span> : null}
                      </React.Fragment>
                    ))}
                  </span>
                );
              })()}
              {item.duration && (
                <span>
                  <span className="text-gray-400">Duration:</span>{" "}
                  {item.duration}
                </span>
              )}
              {(() => {
                const countryList = typeof item.country === "string"
                  ? item.country.split(",").map((c) => c.trim()).filter(Boolean)
                  : Array.isArray(item.country)
                    ? (item.country as unknown[]).map((c) => String(c || "").trim()).filter(Boolean)
                    : [];
                if (countryList.length === 0) return null;
                return (
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="text-gray-400">Country:</span>{" "}
                    {countryList.map((c, i) => (
                      <React.Fragment key={`${c}-${i}`}>
                        <Link href={`/discover?q=${encodeURIComponent(c)}`} className="text-white hover:text-red-500 transition-colors underline decoration-transparent hover:decoration-red-500">
                          {c}
                        </Link>
                        {i < countryList.length - 1 ? <span className="text-gray-400">,</span> : null}
                      </React.Fragment>
                    ))}
                  </span>
                );
              })()}
              {item.releaseDate && (
                <span>
                  <span className="text-gray-400">Released:</span>{" "}
                  {item.releaseDate}
                </span>
              )}
              <span>
                <span className="text-gray-400">Type:</span>{" "}
                {item.type === "MOVIE" ? "Movie" : "TV Series"}
              </span>
            </div>

            <div className="flex flex-wrap gap-2.5 sm:gap-4 mb-6 sm:mb-8">
              <button 
                onClick={() => {
                  handleAdClick();
                  if (item.trailerUrl) {
                    setPlayingMode("trailer");
                    setIsPlaying(true);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    alert("No trailer available for this item.");
                  }
                }}
                className="bg-[#1a1a1a] hover:bg-black border border-[#2a2a2a] hover:border-gray-500 hover:shadow-[0_0_15px_rgba(255,255,255,0.1)] text-white px-4 sm:px-6 py-2 min-h-[44px] sm:min-h-0 rounded flex items-center gap-2 text-sm font-medium transition-all duration-300 hover:scale-[1.05] cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4" /> Trailer
              </button>
              <button
                onClick={() => {
                  setIsLiked((prev) => {
                    const next = !prev;
                    if (next) toast.success("Liked!");
                    return next;
                  });
                }}
                className={`border text-white px-4 sm:px-6 py-2 min-h-[44px] sm:min-h-0 rounded flex items-center gap-2 text-sm font-medium transition-all duration-300 hover:scale-[1.05] cursor-pointer whitespace-nowrap ${
                  isLiked
                    ? "bg-pink-600/20 border-pink-500/60 text-pink-300"
                    : "bg-[#1a1a1a] hover:bg-black border-[#2a2a2a] hover:border-pink-500/50 hover:shadow-[0_0_15px_rgba(236,72,153,0.2)]"
                }`}
              >
                <Heart className={`w-4 h-4 transition-colors ${isLiked ? "fill-pink-500 text-pink-500" : ""}`} />
                {isLiked ? "Liked" : "Like"}
              </button>
              <button
                onClick={handleAddToWatchlist}
                disabled={isAdding}
                className={`border text-white px-4 sm:px-6 py-2 min-h-[44px] sm:min-h-0 rounded flex items-center gap-2 text-sm font-medium transition-all duration-300 hover:scale-[1.05] cursor-pointer whitespace-nowrap ${
                  isAdded
                    ? "bg-red-700 hover:bg-red-600 border-red-600 shadow-[0_0_15px_rgba(220,38,38,0.4)]"
                    : "bg-[#1a1a1a] hover:bg-black border-[#2a2a2a] hover:border-red-500/50 hover:shadow-[0_0_15px_rgba(220,38,38,0.2)]"
                }`}
                title={isAdded ? "Remove from My List" : "Add to My List"}
              >
                {isAdded ? (
                  <Check className="w-4 h-4 text-white stroke-[2.5]" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                {isAdded ? "In Watchlist" : "Watchlist"}
              </button>
              <button
                onClick={handleShare}
                className="bg-[#1a1a1a] hover:bg-black border border-[#2a2a2a] hover:border-blue-500/50 hover:shadow-[0_0_15px_rgba(59,130,246,0.2)] text-white px-4 sm:px-6 py-2 min-h-[44px] sm:min-h-0 rounded flex items-center gap-2 text-sm font-medium transition-all duration-300 hover:scale-[1.05] cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" /> Share
              </button>
            </div>

            <div>
              <div 
                id="movie-description-container" 
                className={`text-sm leading-relaxed text-gray-300 relative ${!isArticleExpanded && item.articleBody ? 'max-h-[150px] overflow-hidden' : ''}`}
              >
                {item.description && (
                  <p className={item.articleBody ? "mb-6 text-gray-200" : ""}>{item.description}</p>
                )}
                {item.articleBody ? (
                  <div className="markdown-body">
                    <Markdown>{item.articleBody}</Markdown>
                  </div>
                ) : (
                  !item.description && "No description available."
                )}
                {!isArticleExpanded && item.articleBody && (
                  <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-[#1a1a1a] to-transparent pointer-events-none"></div>
                )}
              </div>
              {item.articleBody && (
                <button 
                  onClick={() => setIsArticleExpanded(!isArticleExpanded)}
                  className="mt-2 text-red-600 hover:text-red-400 text-sm font-semibold focus:outline-none transition-colors"
                >
                  {isArticleExpanded ? "Show Less" : "Read More..."}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Cast section - common for both */}
        {(() => {
          const castList = Array.isArray(item.cast)
            ? item.cast.map((c) => String(c || "").trim()).filter(Boolean)
            : typeof item.cast === "string"
              ? (item.cast as string).split(",").map((c) => c.trim()).filter(Boolean)
              : [];
          if (castList.length === 0) return null;
          return (
            <div className="w-full mb-8 bg-[#1a1a1a] border border-[#2a2a2a] rounded-xl p-6 md:p-8">
              <h2 className="text-white font-bold text-xl mb-6">Cast</h2>
              <div className="flex gap-6 overflow-x-auto pb-4 scrollbar-hide">
                {castList.map((actor, i) => (
                  <CastMember
                    key={`${item.id}-${actor}-${i}`}
                    name={actor}
                    tmdbId={item.tmdbId}
                    mediaType={item.type}
                    title={item.title}
                    year={item.year}
                  />
                ))}
              </div>
            </div>
          );
        })()}

        {/* Series Episodes block */}
        {isSeries && (() => {
          const seasonsList = Array.isArray(item.seasons) ? item.seasons : [];
          const activeBrowsingSeason =
            seasonsList.find((s) => s.seasonNumber === browsingSeasonNumber) || seasonsList[0];
          const activeEpisodes = Array.isArray(activeBrowsingSeason?.episodes)
            ? activeBrowsingSeason.episodes
            : [];
          const trimmedQuery = episodeQuery.trim().toLowerCase();
          const filteredEpisodes = trimmedQuery
            ? activeEpisodes.filter((ep) => {
                const epLabel = `episode ${ep.episodeNumber} e${String(ep.episodeNumber).padStart(2, "0")}`;
                return (
                  (ep.title || "").toLowerCase().includes(trimmedQuery) ||
                  (ep.overview || "").toLowerCase().includes(trimmedQuery) ||
                  epLabel.includes(trimmedQuery) ||
                  String(ep.episodeNumber) === trimmedQuery
                );
              })
            : activeEpisodes;

          const currentSeasonIdx = seasonsList.findIndex(
            (s) => s.seasonNumber === selectedSeason?.seasonNumber
          );
          const currentEpIdx =
            currentSeasonIdx >= 0
              ? (seasonsList[currentSeasonIdx].episodes || []).findIndex(
                  (e) => e.episodeNumber === selectedEpisode?.episodeNumber
                )
              : -1;
          const hasNextEpisode =
            currentSeasonIdx >= 0 &&
            currentEpIdx >= 0 &&
            (currentEpIdx < (seasonsList[currentSeasonIdx].episodes?.length || 0) - 1 ||
              seasonsList.slice(currentSeasonIdx + 1).some((s) => (s.episodes?.length || 0) > 0));

          const fallbackArt = item.bannerUrl || item.imageUrl || "";

          return (
            <section aria-label="TV Series Episodes" className="flex flex-col gap-5 w-full mb-10">
              {/* Header Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <div className="flex items-center gap-2.5">
                    <ListVideo className="w-5 h-5 text-red-500 shrink-0" aria-hidden="true" />
                    <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                      Episodes
                    </h2>
                  </div>
                  {activeBrowsingSeason && (
                    <span className="text-xs sm:text-sm text-gray-400 font-medium tabular-nums">
                      Season {activeBrowsingSeason.seasonNumber} · {activeEpisodes.length}{" "}
                      {activeEpisodes.length === 1 ? "Episode" : "Episodes"}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {activeEpisodes.length > 8 && (
                    <div className="relative flex-1 sm:flex-initial min-w-[200px]">
                      <Search
                        className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={episodeQuery}
                        onChange={(e) => setEpisodeQuery(e.target.value)}
                        placeholder="Filter episodes..."
                        aria-label="Filter episodes in selected season"
                        className="w-full bg-[#16161b] border border-white/10 focus:border-red-500/70 rounded-lg pl-9 pr-8 py-2 text-sm text-white placeholder-gray-500 outline-none transition-colors"
                      />
                      {episodeQuery && (
                        <button
                          type="button"
                          onClick={() => setEpisodeQuery("")}
                          aria-label="Clear episode filter"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {hasNextEpisode && (
                    <button
                      type="button"
                      onClick={() => {
                        handleAdClick();
                        handleNextEpisode();
                        playerSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                      className="inline-flex items-center gap-2 bg-red-600/15 hover:bg-red-600 text-red-400 hover:text-white border border-red-600/40 hover:border-red-500 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      <span>Next Episode</span>
                      <SkipForward className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}

                  {seasonsList.length > 12 && (
                    <select
                      aria-label="Jump to season"
                      className="bg-[#16161b] border border-white/10 text-white px-3 py-2 rounded-lg text-sm cursor-pointer hover:border-white/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                      value={browsingSeasonNumber || undefined}
                      onChange={(e) => setBrowsingSeasonNumber(Number(e.target.value))}
                    >
                      {seasonsList.map((s) => (
                        <option key={s.seasonNumber} value={s.seasonNumber}>
                          Season {s.seasonNumber} ({s.episodes?.length || 0})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {/* Season Tabs */}
              {seasonsList.length > 0 && (
                <div
                  role="tablist"
                  aria-label="Seasons"
                  className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-hide"
                >
                  {seasonsList.map((s) => {
                    const isBrowsing = s.seasonNumber === activeBrowsingSeason?.seasonNumber;
                    const isCurrentlyPlayingSeason =
                      s.seasonNumber === selectedSeason?.seasonNumber;
                    return (
                      <button
                        key={s.seasonNumber}
                        type="button"
                        role="tab"
                        aria-selected={isBrowsing}
                        onClick={() => setBrowsingSeasonNumber(s.seasonNumber)}
                        className={`shrink-0 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                          isBrowsing
                            ? "bg-red-600 border-red-500 text-white shadow-[0_4px_16px_rgba(220,38,38,0.25)]"
                            : isCurrentlyPlayingSeason
                              ? "bg-[#1a1517] border-red-500/40 text-gray-100 hover:border-red-500/70"
                              : "bg-[#141418] border-white/10 text-gray-300 hover:border-white/25 hover:text-white"
                        }`}
                      >
                        Season {s.seasonNumber} · {s.episodes?.length || 0}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Episodes Grid */}
              {seasonsList.length > 0 && activeBrowsingSeason ? (
                filteredEpisodes.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pb-2">
                    {filteredEpisodes.map((ep) => {
                      const isActiveEpisode =
                        selectedEpisode?.episodeNumber === ep.episodeNumber &&
                        selectedSeason?.seasonNumber === activeBrowsingSeason.seasonNumber;
                      const seasonLabel = `S${String(activeBrowsingSeason.seasonNumber).padStart(2, "0")}`;
                      const epCodeLabel = `E${String(ep.episodeNumber).padStart(2, "0")}`;
                      const rawThumb = ep.stillUrl || fallbackArt;
                      const thumbUrl = rawThumb ? optimizeImageUrl(rawThumb, "poster") : "";
                      const hasPlayableSource = Boolean(
                        ep.videoUrl ||
                          ep.players?.vidy ||
                          ep.players?.vidfast ||
                          ep.players?.embedmaster ||
                          ep.players?.vidsrc ||
                          ep.players?.vidaeasy ||
                          ep.players?.vidnest ||
                          ep.players?.player2 ||
                          ep.players?.player3 ||
                          ep.players?.player4 ||
                          item?.tmdbId
                      );

                      return (
                        <button
                          key={ep.episodeNumber}
                          type="button"
                          onClick={() => {
                            handleAdClick();
                            setSelectedSeason(activeBrowsingSeason);
                            setSelectedEpisode(ep);
                            setIsPlaying(hasPlayableSource);
                            playerSectionRef.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "center",
                            });
                          }}
                          className={`group text-left rounded-xl overflow-hidden border transition-all duration-200 flex flex-col bg-[#141418] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                            isActiveEpisode
                              ? "border-red-500/80 ring-1 ring-red-500/40 bg-[#191417] shadow-[0_8px_28px_rgba(220,38,38,0.18)]"
                              : "border-white/10 hover:border-white/25 hover:bg-[#19191f] hover:-translate-y-0.5"
                          }`}
                        >
                          {/* 16:9 Thumbnail Preview */}
                          <div className="aspect-video w-full relative overflow-hidden bg-[#101014] shrink-0">
                            <ResilientImage
                              src={thumbUrl}
                              fallbackSrc={playerBackdropSrc || detailsPosterSrc}
                              alt={`${item.title} ${seasonLabel}${epCodeLabel} - ${ep.title || `Episode ${ep.episodeNumber}`}`}
                              fill
                              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="object-cover transition-transform duration-300 group-hover:scale-105"
                              fallbackNode={
                                <div className="w-full h-full bg-gradient-to-br from-[#202028] via-[#15151b] to-[#0d0d10]" />
                              }
                            />

                            {/* Contrast Scrim */}
                            <div className="absolute inset-0 bg-gradient-to-t from-[#141418] via-black/35 to-black/25 pointer-events-none" />

                            {/* Top Metadata Strip (Zero-Pill) */}
                            <div className="absolute top-2.5 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
                              <span className="tabular-nums text-[11px] font-semibold tracking-wider text-white/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                                {seasonLabel} · {epCodeLabel}
                              </span>

                              {isActiveEpisode && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-400 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                                  <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                                  <span>{isPlaying ? "Playing" : "Selected"}</span>
                                </span>
                              )}
                            </div>

                            {/* Center Play Affordance */}
                            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                              <span
                                className={`w-11 h-11 rounded-full flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${
                                  isActiveEpisode
                                    ? "bg-red-600 text-white shadow-lg shadow-red-950/60"
                                    : "bg-black/55 text-white border border-white/25 group-hover:bg-red-600 group-hover:border-red-500"
                                }`}
                              >
                                <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                              </span>
                            </div>

                            {/* Bottom-Right Duration */}
                            {ep.duration && (
                              <span className="absolute bottom-2 right-3 z-10 tabular-nums text-[11px] font-medium text-gray-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] pointer-events-none">
                                {ep.duration}
                              </span>
                            )}
                          </div>

                          {/* Card Body */}
                          <div className="p-3.5 sm:p-4 flex flex-col gap-1.5 flex-1 w-full">
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-gray-400 tabular-nums">
                              <span>Episode {String(ep.episodeNumber).padStart(2, "0")}</span>
                              {ep.releaseDate && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{ep.releaseDate}</span>
                                </>
                              )}
                            </div>

                            <h3
                              className={`text-sm sm:text-[15px] font-semibold leading-snug line-clamp-2 transition-colors ${
                                isActiveEpisode
                                  ? "text-red-400"
                                  : "text-white group-hover:text-red-400"
                              }`}
                            >
                              {ep.title || `Episode ${ep.episodeNumber}`}
                            </h3>

                            {ep.overview && (
                              <p className="text-xs text-gray-400 line-clamp-2 leading-relaxed mt-0.5">
                                {ep.overview}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/10 bg-[#141418] p-6 text-center text-sm text-gray-400">
                    {trimmedQuery
                      ? `No episodes matching "${episodeQuery}" in Season ${activeBrowsingSeason.seasonNumber}.`
                      : "No episodes available in this season."}
                  </div>
                )
              ) : (
                <div className="rounded-xl border border-white/10 bg-[#141418] p-6 text-center text-sm text-gray-400">
                  No seasons and episodes available.
                </div>
              )}
            </section>
          );
        })()}

        {/* In-Feed Banner Ad Slot */}
        <AdBannerSlot slot="inFeed" settings={settings} className="mt-6 mb-2" />
      </div>

      {/* Report Modal */}
      {isReportModalOpen && (
        <ReportModal
          isOpen={isReportModalOpen}
          reportReason={reportReason}
          setReportReason={setReportReason}
          isSubmitting={isSubmittingReport}
          onSubmit={handleReportSubmit}
          onClose={() => {
            setIsReportModalOpen(false);
            setReportReason("");
          }}
        />
      )}
    </div>
    </>
  );
}

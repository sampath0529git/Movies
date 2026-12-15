'use client';

import React, { useState, useEffect, useMemo } from "react";
import { MediaItem } from "../../types";
import {
  saveMediaItem,
  updateMediaItem,
  uploadSubtitleFile,
  uploadImageFile,
  checkDuplicateMedia,
  getMediaById,
} from "../../supabase";
import { findMatchingDuplicate } from "../../lib/media-dedupe";
import {
  POPULAR_LANGUAGE_NAMES,
  OTHER_TMDB_LANGUAGE_NAMES,
  resolveTmdbLanguageName,
} from "../../lib/tmdb-languages";
import {
  ArrowLeft,
  Save,
  Trash2,
  Plus,
  ChevronDown,
  Loader2,
  Sparkles,
  Database,
  Send,
  BellRing,
  Play,
  Wand2,
  AlertTriangle,
  RefreshCw,
  ChevronUp,
} from "lucide-react";
import toast from "react-hot-toast";
import LZString from "lz-string";
import { TelegramIcon, DiscordIcon, FacebookIcon } from "../SocialAlertLinks";
import {
  broadcastMovieAlert,
  getStoredAlertConfig,
  getConfiguredChannelFlags,
  BroadcastResponse,
} from "../../lib/social-alerts";
import {
  buildVidyMovieUrl,
  buildVidyTvUrl,
  normalizeVidyEmbedInput,
} from "../../lib/vidy";
import {
  buildVidFastMovieUrl,
  buildVidFastTvUrl,
  normalizeVidFastEmbedInput,
} from "../../lib/vidfast";
import {
  buildEmbedMasterMovieUrl,
  buildEmbedMasterTvUrl,
  normalizeEmbedMasterInput,
} from "../../lib/embedmaster";
import {
  buildVidSrcMovieUrl,
  buildVidSrcTvUrl,
  normalizeVidSrcInput,
} from "../../lib/vidsrc";
import {
  buildVidaeasyMovieUrl,
  buildVidaeasyTvUrl,
  normalizeVidaeasyInput,
} from "../../lib/vidaeasy";
import {
  buildVidNestMovieUrl,
  buildVidNestTvUrl,
  normalizeVidNestInput,
} from "../../lib/vidnest";

function translateSchemaForOpenRouter(schema: any): any {
  if (!schema) return schema;
  const newSchema = { ...schema };
  
  if (typeof newSchema.type === "string") {
    newSchema.type = newSchema.type.toLowerCase();
  }
  
  if (newSchema.properties) {
    for (const key in newSchema.properties) {
      newSchema.properties[key] = translateSchemaForOpenRouter(newSchema.properties[key]);
    }
  }
  
  if (newSchema.items) {
    newSchema.items = translateSchemaForOpenRouter(newSchema.items);
  }
  
  return newSchema;
}

export async function callGeminiApi(prompt: string, schema: any) {
  let keysStr = localStorage.getItem("AI_API_KEYS");
  if (!keysStr) {
    // Fallback migration check
    const oldOpenRouter = localStorage.getItem("OPENROUTER_API_KEY");
    const oldGemini = localStorage.getItem("GEMINI_API_KEY");
    if (oldGemini) keysStr = oldGemini;
    else if (oldOpenRouter) keysStr = oldOpenRouter;
    
    if (!keysStr) {
      throw new Error("AI API Key is missing. Please add it in the Settings panel.");
    }
  }

  const keys = keysStr.split(',').map(k => k.trim()).filter(k => k);
  if (keys.length === 0) {
    throw new Error("AI API Key is missing. Please add it in the Settings panel.");
  }

  let targetModel = localStorage.getItem("AI_MODEL") || "gemini-2.5-flash";
  let lastKeyIndexStr = localStorage.getItem("AI_KEY_INDEX") || "0";
  let lastKeyIndex = parseInt(lastKeyIndexStr, 10);
  if (isNaN(lastKeyIndex)) lastKeyIndex = 0;

  let currentAttempt = 0;
  let lastError = null;

  while (currentAttempt < keys.length) {
    const currentKeyIndex = (lastKeyIndex + currentAttempt) % keys.length;
    const currentKey = keys[currentKeyIndex];
    
    try {
      if (currentKey.startsWith("sk-or-")) {
        const openRouterSchema = translateSchemaForOpenRouter(schema);
        const fullPrompt = `${prompt}\n\nYou MUST return ONLY valid JSON matching this schema structure. Do not wrap in markdown tags like \`\`\`json. Return a pure JSON object:\n${JSON.stringify(openRouterSchema, null, 2)}`;
        const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${currentKey}`,
            "HTTP-Referer": window.location.origin,
            "X-Title": "MovieZen"
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [{ role: "user", content: fullPrompt }],
            response_format: { type: "json_object" }
          })
        });

        if (!response.ok) {
          const text = await response.text();
          let errorMessage = text;
          try {
            const parsed = JSON.parse(text);
            if (parsed.error && parsed.error.metadata && parsed.error.metadata.raw) {
              errorMessage = typeof parsed.error.metadata.raw === 'string' ? parsed.error.metadata.raw : JSON.stringify(parsed.error.metadata.raw);
            } else if (parsed.error && parsed.error.message) {
              errorMessage = parsed.error.message;
            }
          } catch(e) {}
          throw new Error(`OpenRouter API Error: ${errorMessage}`);
        }

        const data = await response.json();
        if (data.choices && data.choices.length > 0) {
          let content = data.choices[0].message.content;
          content = content.replace(/^```json\s*/i, '').replace(/\s*```$/i, '');
          return content;
        }
        throw new Error("No response returned from OpenRouter");
      } else {
        let nativeModelName = targetModel;
        if (nativeModelName.startsWith("google/")) {
          nativeModelName = nativeModelName.replace("google/", "");
        }
        
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${nativeModelName}:generateContent?key=${currentKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: schema
            }
          })
        });

        if (!response.ok) {
          const text = await response.text();
          let errorMessage = text;
          try {
            const parsed = JSON.parse(text);
            if (parsed.error && parsed.error.message) {
              errorMessage = parsed.error.message;
            }
          } catch(e) {}
          throw new Error(`Gemini API Error: ${errorMessage}`);
        }

        const data = await response.json();
        if (data.candidates && data.candidates.length > 0) {
          let content = data.candidates[0].content.parts[0].text;
          content = content.replace(/^```json\s*/i, '').replace(/\s*```$/i, '');
          return content;
        }
        throw new Error("No response returned from Gemini");
      }
    } catch (error: any) {
      lastError = error;
      const errorStr = error.message || String(error);
      const isQuotaError = errorStr.includes("429") || errorStr.includes("quota") || errorStr.toLowerCase().includes("exhausted") || errorStr.includes("credit");
      
      currentAttempt++;
      if (isQuotaError && currentAttempt < keys.length) {
        console.warn(`Key at index ${currentKeyIndex} failed due to quota/limits. Trying next key...`);
        localStorage.setItem("AI_KEY_INDEX", ((lastKeyIndex + currentAttempt) % keys.length).toString());
        continue;
      }
      
      // If it's not a quota error or we ran out of keys, throw immediately
      throw error;
    }
  }
  
  throw lastError;
}

interface MediaFormProps {
  initialData?: MediaItem | null;
  onClose: () => void;
  defaultType?: "MOVIE" | "TV";
  onRefresh?: () => void;
  existingMedia?: MediaItem[];
  onEditExisting?: (item: MediaItem) => void;
}

export default function MediaForm({
  initialData,
  onClose,
  defaultType = "MOVIE",
  onRefresh,
  existingMedia = [],
  onEditExisting,
}: MediaFormProps) {
  const [formData, setFormData] = useState({
    title: "",
    tmdbId: "",
    type: defaultType,
    imageUrl: "",
    bannerUrl: "",
    videoUrl: "",
    trailerUrl: "",
    language: "",
    subtitleUrl: "",
    subtitle_vtt: "",
    rating: "",
    year: new Date().getFullYear().toString(),
    releaseDate: "",
    quality: "HD",
    genres: ["", "", ""],
    country: "",
    network: "",
    description: "",
    duration: "",
    castString: "",
    featured: false,
    trending: false,
    isUpcoming: false,
    status: "Published",
    seoTitle: "",
    metaDescription: "",
    keywordsString: "",
    articleBody: "",
    schemaMarkup: "",
    players: {
      player1: "",
      player2: "",
      player3: "",
      player4: "",
      vidy: "",
      vidfast: "",
      embedmaster: "",
      vidsrc: "",
      vidaeasy: "",
      vidnest: "",
    },
    downloads: {
      telegram: "",
      direct: "",
      torrent: "",
    },
  });

  const [seasons, setSeasons] = useState<
    {
      seasonNumber: number;
      episodes: {
        title: string;
        episodeNumber: number;
        releaseDate: string;
        overview?: string;
        stillUrl?: string;
        duration?: string;
        videoUrl: string;
        subtitleUrl?: string;
        subtitle_vtt?: string;
        players?: {
          player1?: string;
          player2?: string;
          player3?: string;
          player4?: string;
          vidy?: string;
          vidfast?: string;
          embedmaster?: string;
          vidsrc?: string;
          vidaeasy?: string;
          vidnest?: string;
        };
        downloads?: {
          telegram?: string;
          direct?: string;
          torrent?: string;
        };
      }[];
    }[]
  >([]);
  const [expandedSeasons, setExpandedSeasons] = useState<Record<number, boolean>>({ 1: true });
  const [expandedEpisodeUrls, setExpandedEpisodeUrls] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isHydratingInitial, setIsHydratingInitial] = useState(false);
  const [sendAlertOnSave, setSendAlertOnSave] = useState(false);
  const [alertCustomMessage, setAlertCustomMessage] = useState("");
  const [isSendingAlert, setIsSendingAlert] = useState(false);
  const [channelFlags, setChannelFlags] = useState({
    telegram: false,
    discord: false,
    facebook: false,
  });

  useEffect(() => {
    setChannelFlags(getConfiguredChannelFlags(getStoredAlertConfig()));
  }, []);

  const liveDuplicateMatch = useMemo(() => {
    if (!existingMedia || existingMedia.length === 0) return null;
    if (!formData.title.trim() && !formData.tmdbId.trim()) return null;
    const candidateSlug = `${formData.title} ${formData.year || ""} ${formData.quality || ""}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    return findMatchingDuplicate(
      {
        type: formData.type,
        title: formData.title,
        year: formData.year,
        releaseDate: formData.releaseDate,
        tmdbId: formData.tmdbId,
        slug: candidateSlug,
      },
      existingMedia,
      initialData?.id
    );
  }, [
    existingMedia,
    formData.type,
    formData.title,
    formData.year,
    formData.releaseDate,
    formData.tmdbId,
    formData.quality,
    initialData?.id,
  ]);

  useEffect(() => {
    if (!initialData) return;

    const applyMediaToForm = (source: MediaItem) => {
      setFormData({
        title: source.title || "",
        tmdbId: source.tmdbId || "",
        type: source.type || "MOVIE",
        imageUrl: source.imageUrl || "",
        bannerUrl: source.bannerUrl || "",
        videoUrl: source.videoUrl || "",
        trailerUrl: source.trailerUrl || "",
        language: source.language || "",
        subtitleUrl: source.subtitleUrl || "",
        subtitle_vtt: source.subtitle_vtt || "",
        rating: source.rating || "",
        year: source.year || new Date().getFullYear().toString(),
        releaseDate: source.releaseDate || "",
        quality: source.quality || "HD",
        genres: source.genres && source.genres.length > 0
          ? [source.genres[0] || "", source.genres[1] || "", source.genres[2] || ""]
          : [source.genre || "", "", ""],
        country: source.country || "",
        network: source.network || "",
        description: source.description || "",
        duration: source.duration || "",
        castString: source.cast ? source.cast.join(", ") : "",
        featured: source.featured || false,
        trending: source.trending || false,
        isUpcoming: source.isUpcoming || false,
        status: source.status || "Published",
        seoTitle: source.seoTitle || "",
        metaDescription: source.metaDescription || "",
        keywordsString: source.keywords ? source.keywords.join(", ") : "",
        articleBody: source.articleBody || "",
        schemaMarkup: source.schemaMarkup || "",
        players: {
          player1: source.players?.player1 || "",
          player2: source.players?.player2 || "",
          player3: source.players?.player3 || "",
          player4: source.players?.player4 || "",
          vidy: source.players?.vidy || "",
          vidfast: source.players?.vidfast || "",
          embedmaster: source.players?.embedmaster || "",
          vidsrc: source.players?.vidsrc || "",
          vidaeasy: source.players?.vidaeasy || "",
          vidnest: source.players?.vidnest || "",
        },
        downloads: {
          telegram: source.downloads?.telegram || "",
          direct: source.downloads?.direct || "",
          torrent: source.downloads?.torrent || "",
        },
      });
      if (source.type === "TV" && source.seasons) {
        setSeasons(
          source.seasons.map((s) => ({
            ...s,
            episodes: s.episodes.map((ep) => ({
              title: ep.title || "",
              episodeNumber: ep.episodeNumber || 1,
              releaseDate: ep.releaseDate || "",
              overview: ep.overview || "",
              stillUrl: ep.stillUrl || "",
              duration: ep.duration || "",
              videoUrl: ep.videoUrl || "",
              subtitleUrl: ep.subtitleUrl || "",
              subtitle_vtt: ep.subtitle_vtt || "",
              players: {
                player1: ep.players?.player1 || "",
                player2: ep.players?.player2 || "",
                player3: ep.players?.player3 || "",
                player4: ep.players?.player4 || "",
                vidy: ep.players?.vidy || "",
                vidfast: ep.players?.vidfast || "",
                embedmaster: ep.players?.embedmaster || "",
                vidsrc: ep.players?.vidsrc || "",
                vidaeasy: ep.players?.vidaeasy || "",
                vidnest: ep.players?.vidnest || "",
              },
              downloads: {
                telegram: ep.downloads?.telegram || "",
                direct: ep.downloads?.direct || "",
                torrent: ep.downloads?.torrent || "",
              },
            })),
          })),
        );
        if (source.seasons.length > 0) {
          setExpandedSeasons({ [source.seasons[0].seasonNumber]: true });
        }
      }
    };

    applyMediaToForm(initialData);

    const needsFullRecord =
      Boolean(initialData.id) &&
      (initialData._isSummary ||
        (!initialData.players &&
          !initialData.downloads &&
          (!initialData.seasons || initialData.seasons.length === 0)));

    if (!needsFullRecord) return;

    let active = true;
    setIsHydratingInitial(true);
    getMediaById(initialData.id)
      .then((fullItem) => {
        if (active && fullItem) {
          applyMediaToForm(fullItem);
        }
      })
      .catch((err) => {
        console.warn("Failed to load full media item for editing:", err);
      })
      .finally(() => {
        if (active) setIsHydratingInitial(false);
      });

    return () => {
      active = false;
    };
  }, [initialData]);

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    const { name, value, type } = e.target;
    if (type === "checkbox") {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData((prev) => ({ ...prev, [name]: checked }));
    } else if (name === "releaseDate") {
      const derivedYear = value && /^\d{4}/.test(value) ? value.slice(0, 4) : undefined;
      setFormData((prev) => ({
        ...prev,
        releaseDate: value,
        ...(derivedYear ? { year: derivedYear } : {}),
      }));
    } else if (name === "year") {
      setFormData((prev) => ({
        ...prev,
        year: value,
        releaseDate:
          prev.releaseDate && value && !prev.releaseDate.startsWith(value)
            ? ""
            : prev.releaseDate,
      }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const handleGenreChange = (index: number, value: string) => {
    setFormData((prev) => {
      const newGenres = [...prev.genres];
      newGenres[index] = value;
      return { ...prev, genres: newGenres };
    });
  };

  const handlePlayerChange = (playerKey: string, value: string) => {
    setFormData((prev) => ({
      ...prev,
      players: {
        ...prev.players,
        [playerKey]: value,
      },
    }));
  };

  const handleAddSeason = () => {
    setSeasons((prev) => {
      const nextNum = prev.length > 0 ? Math.max(...prev.map((s) => s.seasonNumber)) + 1 : 1;
      setExpandedSeasons((exp) => ({ ...exp, [nextNum]: true }));
      return [...prev, { seasonNumber: nextNum, episodes: [] }];
    });
  };

  const handleAddEpisode = (seasonIndex: number) => {
    setSeasons((prev) => {
      const newSeasons = prev.map((s, idx) => {
        if (idx !== seasonIndex) return s;
        const nextEpNumber = s.episodes.length + 1;
        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
        const autoVidyUrl = cleanId
          ? buildVidyTvUrl(cleanId, s.seasonNumber, nextEpNumber)
          : "";
        const autoVidFastUrl = cleanId
          ? buildVidFastTvUrl(cleanId, s.seasonNumber, nextEpNumber)
          : "";
        const autoEmbedMasterUrl = cleanId
          ? buildEmbedMasterTvUrl(cleanId, s.seasonNumber, nextEpNumber)
          : "";
        const autoVidSrcUrl = cleanId
          ? buildVidSrcTvUrl(cleanId, s.seasonNumber, nextEpNumber)
          : "";
        const autoVidaeasyUrl = cleanId
          ? buildVidaeasyTvUrl(cleanId, s.seasonNumber, nextEpNumber)
          : "";
        const autoVidNestUrl = cleanId
          ? buildVidNestTvUrl(cleanId, s.seasonNumber, nextEpNumber)
          : "";
        setExpandedSeasons((exp) => ({ ...exp, [s.seasonNumber]: true }));
        return {
          ...s,
          episodes: [
            ...s.episodes,
            {
              title: `Episode ${nextEpNumber}`,
              episodeNumber: nextEpNumber,
              releaseDate: "",
              overview: "",
              stillUrl: "",
              duration: "",
              videoUrl: "",
              subtitleUrl: "",
              subtitle_vtt: "",
              players: {
                player1: "",
                player2: "",
                player3: "",
                player4: "",
                vidy: autoVidyUrl,
                vidfast: autoVidFastUrl,
                embedmaster: autoEmbedMasterUrl,
                vidsrc: autoVidSrcUrl,
                vidaeasy: autoVidaeasyUrl,
                vidnest: autoVidNestUrl,
              },
              downloads: {
                telegram: "",
                direct: "",
                torrent: "",
              },
            }
          ]
        };
      });
      return newSeasons;
    });
  };

  const handleRemoveSeason = (seasonIndex: number) => {
    setSeasons((prev) => prev.filter((_, i) => i !== seasonIndex));
  };

  const handleRemoveEpisode = (seasonIndex: number, episodeIndex: number) => {
    setSeasons((prev) => {
      return prev.map((s, sIdx) => {
        if (sIdx !== seasonIndex) return s;
        const newEpisodes = s.episodes
          .filter((_, i) => i !== episodeIndex)
          .map((ep, idx) => ({ ...ep, episodeNumber: idx + 1 }));
        return { ...s, episodes: newEpisodes };
      });
    });
  };

  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isTMDBFetching, setIsTMDBFetching] = useState(false);
  const [isFetchingSeasons, setIsFetchingSeasons] = useState(false);

  const buildAllTvSeasonsFromTmdb = async (
    fetchedTmdbId: string,
    rawSeasonsMeta: any[],
    tmdbHeaders: HeadersInit | undefined,
    keyParam: string,
    toastId?: string,
    fallbackAirDate: string = ""
  ) => {
    const cleanTmdbId = fetchedTmdbId.trim().replace(/[^0-9]/g, "");
    if (!cleanTmdbId) return [];

    const regularSeasons = (Array.isArray(rawSeasonsMeta) ? rawSeasonsMeta : [])
      .filter((s: any) => Number(s?.season_number) >= 1 && Number(s?.episode_count) > 0)
      .sort((a: any, b: any) => Number(a.season_number) - Number(b.season_number))
      .slice(0, 50);

    const summaries =
      regularSeasons.length > 0
        ? regularSeasons.map((s: any) => ({
            seasonNumber: Number(s.season_number),
            episodeCount: Number(s.episode_count),
            airDate: String(s.air_date || fallbackAirDate || ""),
          }))
        : [{ seasonNumber: 1, episodeCount: 1, airDate: fallbackAirDate }];

    const seasonEpisodesMap = new Map<number, any[]>();
    const totalToFetch = summaries.length;
    let fetchedCount = 0;

    for (let i = 0; i < summaries.length; i += 5) {
      const batch = summaries.slice(i, i + 5);
      await Promise.all(
        batch.map(async (sum) => {
          try {
            const res = await fetch(
              `https://api.themoviedb.org/3/tv/${cleanTmdbId}/season/${sum.seasonNumber}?language=en-US${keyParam}`,
              { headers: tmdbHeaders }
            );
            if (res.ok) {
              const json = await res.json();
              if (Array.isArray(json.episodes)) {
                seasonEpisodesMap.set(sum.seasonNumber, json.episodes);
              }
            }
          } catch {
            // Fall back to Episode 1..N numbering if a season call fails
          } finally {
            fetchedCount += 1;
            if (toastId && totalToFetch > 1) {
              toast.loading(
                `Fetching seasons & episodes (${fetchedCount}/${totalToFetch})...`,
                { id: toastId }
              );
            }
          }
        })
      );
    }

    const MAX_EPISODES_PER_DOC = 800;
    let remainingBudget = MAX_EPISODES_PER_DOC;
    const builtSeasons: typeof seasons = [];

    for (const sum of summaries) {
      if (remainingBudget <= 0) break;
      const tmdbEps = seasonEpisodesMap.get(sum.seasonNumber);
      const targetCount = Math.min(sum.episodeCount, remainingBudget);
      const episodes: (typeof seasons)[number]["episodes"] = [];

      const formatRuntime = (mins: any) => {
        const n = Number(mins);
        if (!n || Number.isNaN(n) || n <= 0) return "";
        const h = Math.floor(n / 60);
        const m = n % 60;
        return h > 0 ? `${h}h ${m}m` : `${m}m`;
      };

      const makePlayers = (epNum: number) => ({
        player1: "",
        player2: "",
        player3: "",
        player4: "",
        vidy: buildVidyTvUrl(cleanTmdbId, sum.seasonNumber, epNum),
        vidfast: buildVidFastTvUrl(cleanTmdbId, sum.seasonNumber, epNum),
        embedmaster: buildEmbedMasterTvUrl(cleanTmdbId, sum.seasonNumber, epNum),
        vidsrc: buildVidSrcTvUrl(cleanTmdbId, sum.seasonNumber, epNum),
        vidaeasy: buildVidaeasyTvUrl(cleanTmdbId, sum.seasonNumber, epNum),
        vidnest: buildVidNestTvUrl(cleanTmdbId, sum.seasonNumber, epNum),
      });

      if (tmdbEps && tmdbEps.length > 0) {
        const sortedEps = [...tmdbEps].sort(
          (a, b) => Number(a?.episode_number || 0) - Number(b?.episode_number || 0)
        );
        for (const ep of sortedEps.slice(0, targetCount)) {
          const epNum = Math.max(1, Number(ep?.episode_number) || episodes.length + 1);
          episodes.push({
            title: String(ep?.name || `Episode ${epNum}`).slice(0, 180),
            episodeNumber: epNum,
            releaseDate: String(ep?.air_date || sum.airDate || ""),
            overview: ep?.overview ? String(ep.overview).slice(0, 500) : "",
            stillUrl: ep?.still_path
              ? `https://image.tmdb.org/t/p/w500${ep.still_path}`
              : "",
            duration: formatRuntime(ep?.runtime),
            videoUrl: "",
            subtitleUrl: "",
            subtitle_vtt: "",
            players: makePlayers(epNum),
            downloads: { telegram: "", direct: "", torrent: "" },
          });
        }
      } else {
        for (let epNum = 1; epNum <= targetCount; epNum++) {
          episodes.push({
            title: `Episode ${epNum}`,
            episodeNumber: epNum,
            releaseDate: sum.airDate || "",
            overview: "",
            stillUrl: "",
            duration: "",
            videoUrl: "",
            subtitleUrl: "",
            subtitle_vtt: "",
            players: makePlayers(epNum),
            downloads: { telegram: "", direct: "", torrent: "" },
          });
        }
      }

      if (episodes.length > 0) {
        builtSeasons.push({
          seasonNumber: sum.seasonNumber,
          episodes,
        });
        remainingBudget -= episodes.length;
      }
    }

    return builtSeasons;
  };

  const mergeFetchedSeasonsWithExisting = (
    prevSeasons: typeof seasons,
    fetchedSeasons: typeof seasons
  ) => {
    if (!prevSeasons || prevSeasons.length === 0) return fetchedSeasons;
    const prevMap = new Map<string, (typeof seasons)[number]["episodes"][number]>();
    for (const s of prevSeasons) {
      for (const ep of s.episodes) {
        prevMap.set(`${s.seasonNumber}:${ep.episodeNumber}`, ep);
      }
    }
    return fetchedSeasons.map((s) => ({
      ...s,
      episodes: s.episodes.map((ep) => {
        const existing = prevMap.get(`${s.seasonNumber}:${ep.episodeNumber}`);
        if (!existing) return ep;
        return {
          ...ep,
          videoUrl: existing.videoUrl || ep.videoUrl || "",
          subtitleUrl: existing.subtitleUrl || ep.subtitleUrl || "",
          subtitle_vtt: existing.subtitle_vtt || ep.subtitle_vtt || "",
          players: {
            player1: existing.players?.player1 || ep.players?.player1 || "",
            player2: existing.players?.player2 || ep.players?.player2 || "",
            player3: existing.players?.player3 || ep.players?.player3 || "",
            player4: existing.players?.player4 || ep.players?.player4 || "",
            vidy: ep.players?.vidy || existing.players?.vidy || "",
            vidfast: ep.players?.vidfast || existing.players?.vidfast || "",
            embedmaster: ep.players?.embedmaster || existing.players?.embedmaster || "",
            vidsrc: ep.players?.vidsrc || existing.players?.vidsrc || "",
            vidaeasy: ep.players?.vidaeasy || existing.players?.vidaeasy || "",
            vidnest: ep.players?.vidnest || existing.players?.vidnest || "",
          },
          downloads: {
            telegram: existing.downloads?.telegram || ep.downloads?.telegram || "",
            direct: existing.downloads?.direct || ep.downloads?.direct || "",
            torrent: existing.downloads?.torrent || ep.downloads?.torrent || "",
          },
        };
      }),
    }));
  };

  const handleFetchAllTvSeasons = async () => {
    const tmdbApiKey = localStorage.getItem("tmdbApiKey");
    if (!tmdbApiKey) {
      toast.error("TMDB API Key is missing. Please add it in the Settings panel.");
      return;
    }

    const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
    if (!cleanId && !formData.title.trim()) {
      toast.error("Enter a TV Show Title or TMDB ID first.");
      return;
    }

    setIsFetchingSeasons(true);
    const toastId = toast.loading("Fetching all seasons & episodes from TMDB...");

    try {
      const isBearer = tmdbApiKey.trim().startsWith("eyJ");
      const tmdbHeaders: HeadersInit | undefined = isBearer
        ? { Authorization: `Bearer ${tmdbApiKey.trim()}` }
        : undefined;
      const keyParam = isBearer ? "" : `&api_key=${encodeURIComponent(tmdbApiKey.trim())}`;

      let targetTmdbId = cleanId;
      if (!targetTmdbId) {
        const searchRes = await fetch(
          `https://api.themoviedb.org/3/search/tv?query=${encodeURIComponent(formData.title)}${keyParam}`,
          { headers: tmdbHeaders }
        );
        const searchData = await searchRes.json();
        if (searchData.status_message) throw new Error(searchData.status_message);
        if (!searchData.results || searchData.results.length === 0) {
          throw new Error("No TV show found on TMDB for this title.");
        }
        targetTmdbId = String(searchData.results[0].id);
      }

      const detailsRes = await fetch(
        `https://api.themoviedb.org/3/tv/${targetTmdbId}?language=en-US${keyParam}`,
        { headers: tmdbHeaders }
      );
      const detailsData = await detailsRes.json();
      if (detailsData.status_message) throw new Error(detailsData.status_message);

      const builtSeasons = await buildAllTvSeasonsFromTmdb(
        targetTmdbId,
        detailsData.seasons || [],
        tmdbHeaders,
        keyParam,
        toastId,
        detailsData.first_air_date || formData.releaseDate || ""
      );

      setFormData((prev) => ({
        ...prev,
        tmdbId: prev.tmdbId || targetTmdbId,
      }));
      setSeasons((prev) =>
        formData.tmdbId.trim() === targetTmdbId
          ? mergeFetchedSeasonsWithExisting(prev, builtSeasons)
          : builtSeasons
      );
      if (builtSeasons.length > 0) {
        setExpandedSeasons({ [builtSeasons[0].seasonNumber]: true });
      }

      const totalEps = builtSeasons.reduce((acc, s) => acc + s.episodes.length, 0);
      toast.success(
        `Fetched ${builtSeasons.length} season${builtSeasons.length === 1 ? "" : "s"} and ${totalEps} episodes with all 6 embed URLs!`,
        { id: toastId }
      );
    } catch (err: any) {
      console.error(err);
      toast.error("Failed to fetch seasons: " + (err?.message || "Unknown error"), {
        id: toastId,
      });
    } finally {
      setIsFetchingSeasons(false);
    }
  };

  const handleTMDBFetch = async () => {
    const cleanTmdbInput = formData.tmdbId.trim().replace(/[^0-9]/g, "");
    if (!formData.title.trim() && !cleanTmdbInput) {
      toast.error('Please enter a title or TMDB ID first to fetch from TMDB');
      return;
    }

    let tmdbApiKey = localStorage.getItem("tmdbApiKey");
    if (!tmdbApiKey) {
      toast.error("TMDB API Key is missing. Please add it in the Settings panel.");
      return;
    }

    setIsTMDBFetching(true);
    const toastId = toast.loading('Fetching details from TMDB...');

    try {
      const type = formData.type === "MOVIE" ? "movie" : "tv";
      const isBearer = tmdbApiKey.trim().startsWith("eyJ");
      const tmdbHeaders: HeadersInit | undefined = isBearer
        ? { Authorization: `Bearer ${tmdbApiKey.trim()}` }
        : undefined;
      const keyParam = isBearer ? "" : `&api_key=${encodeURIComponent(tmdbApiKey.trim())}`;

      let targetId = "";
      if (!formData.title.trim() && cleanTmdbInput) {
        targetId = cleanTmdbInput;
      } else {
        const searchRes = await fetch(
          `https://api.themoviedb.org/3/search/${type}?query=${encodeURIComponent(formData.title)}${keyParam}`,
          { headers: tmdbHeaders }
        );
        const searchData = await searchRes.json();

        if (searchData.status_message) {
          throw new Error(searchData.status_message);
        }

        if (!searchData.results || searchData.results.length === 0) {
          if (cleanTmdbInput) {
            targetId = cleanTmdbInput;
          } else {
            throw new Error("No results found for this title");
          }
        } else {
          targetId = String(searchData.results[0].id);
        }
      }

      const detailsRes = await fetch(
        `https://api.themoviedb.org/3/${type}/${targetId}?append_to_response=credits,videos,external_ids,watch/providers${keyParam}`,
        { headers: tmdbHeaders }
      );
      const detailsData = await detailsRes.json();
      if (detailsData.status_message) {
        throw new Error(detailsData.status_message);
      }

      const videos: any[] = detailsData.videos?.results || [];
      const ytVideos = videos.filter((v) => v?.site === "YouTube" && v?.key);
      const bestTrailer =
        ytVideos.find((v) => v.type === "Trailer" && v.official) ||
        ytVideos.find((v) => v.type === "Trailer") ||
        ytVideos.find((v) => v.type === "Teaser" && v.official) ||
        ytVideos.find((v) => v.type === "Teaser") ||
        ytVideos[0];

      const countryMap: Record<string, string> = {
        US: "USA",
        GB: "UK",
        CA: "Canada",
        AU: "Australia",
        JP: "Japan",
        KR: "South Korea",
        IN: "India",
        FR: "France",
        DE: "Germany",
        ES: "Spain",
        IT: "Italy",
        CN: "China",
        HK: "China",
        TW: "China",
        BR: "Brazil",
        MX: "Mexico",
      };
      const rawCountryCode =
        detailsData.production_countries?.[0]?.iso_3166_1 ||
        detailsData.origin_country?.[0] ||
        "";
      const mappedCountry = rawCountryCode
        ? countryMap[String(rawCountryCode).toUpperCase()] || "Other"
        : "";

      const mappedLanguage = resolveTmdbLanguageName(detailsData.original_language);

      const normalizeNetwork = (name: string): string | null => {
        const n = name.toLowerCase();
        if (n.includes("netflix")) return "Netflix";
        if (/\bhbo\b|\bmax\b/.test(n)) return "HBO";
        if (n.includes("amazon") || n.includes("prime video")) return "Amazon Prime";
        if (n.includes("hulu")) return "Hulu";
        if (n.includes("disney")) return "Disney+";
        if (n.includes("apple")) return "Apple TV+";
        if (/\bamc\b/.test(n)) return "AMC";
        if (/\bbbc\b/.test(n)) return "BBC";
        if (n.includes("paramount")) return "Paramount+";
        if (n.includes("peacock")) return "Peacock";
        if (n.includes("showtime")) return "Showtime";
        if (n.includes("starz")) return "Starz";
        if (/\bcw\b/.test(n)) return "The CW";
        return null;
      };

      const networkCandidates: string[] = [
        ...(Array.isArray(detailsData.networks) ? detailsData.networks.map((n: any) => n?.name).filter(Boolean) : []),
        ...(Array.isArray(detailsData["watch/providers"]?.results?.US?.flatrate)
          ? detailsData["watch/providers"].results.US.flatrate.map((p: any) => p?.provider_name).filter(Boolean)
          : []),
        ...(Array.isArray(detailsData.production_companies)
          ? detailsData.production_companies.map((c: any) => c?.name).filter(Boolean)
          : []),
      ];

      let mappedNetwork = "";
      for (const candidate of networkCandidates) {
        const matched = normalizeNetwork(candidate);
        if (matched) {
          mappedNetwork = matched;
          break;
        }
      }
      if (!mappedNetwork && Array.isArray(detailsData.networks) && detailsData.networks.length > 0) {
        mappedNetwork = "Other";
      }

      const fetchedTmdbId = detailsData?.id ? String(detailsData.id) : targetId;

      setFormData(prev => {
        const newData = { ...prev };
        newData.tmdbId = fetchedTmdbId;
        if (detailsData.title || detailsData.name) newData.title = detailsData.title || detailsData.name;
        const tmdbReleaseDate = detailsData.release_date || detailsData.first_air_date || "";
        if (tmdbReleaseDate) {
          newData.releaseDate = tmdbReleaseDate;
          newData.year = tmdbReleaseDate.substring(0, 4);
        }
        if (detailsData.vote_average) newData.rating = detailsData.vote_average.toFixed(1);
        if (detailsData.genres && detailsData.genres.length > 0) {
          const fetchedGenres = detailsData.genres.map((g: any) =>
            g.name === "Science Fiction" ? "Sci-Fi" : g.name
          );
          newData.genres = [
            fetchedGenres[0] || "",
            fetchedGenres[1] || "",
            fetchedGenres[2] || ""
          ];
        }
        if (mappedCountry) {
          newData.country = mappedCountry;
        }
        if (mappedLanguage) {
          newData.language = mappedLanguage;
        }
        if (mappedNetwork) {
          newData.network = mappedNetwork;
        }
        if (detailsData.runtime || (detailsData.episode_run_time && detailsData.episode_run_time.length > 0)) {
          const runTimeMins = detailsData.runtime || detailsData.episode_run_time[0];
          const hours = Math.floor(runTimeMins / 60);
          const mins = runTimeMins % 60;
          newData.duration = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
        }
        if (detailsData.overview) newData.description = detailsData.overview;
        if (detailsData.poster_path) newData.imageUrl = `https://image.tmdb.org/t/p/w500${detailsData.poster_path}`;
        if (detailsData.backdrop_path) newData.bannerUrl = `https://image.tmdb.org/t/p/w1280${detailsData.backdrop_path}`;
        if (bestTrailer?.key) {
          newData.trailerUrl = `https://www.youtube.com/watch?v=${bestTrailer.key}`;
        }
        if (detailsData.credits && detailsData.credits.cast && detailsData.credits.cast.length > 0) {
          newData.castString = detailsData.credits.cast.slice(0, 7).map((c: any) => c.name).join(", ");
        }
        if (prev.type === "MOVIE" && fetchedTmdbId) {
          const isNewTmdbMatch = prev.tmdbId.trim() !== fetchedTmdbId;
          newData.players = {
            ...prev.players,
            vidy: (!isNewTmdbMatch && prev.players?.vidy) || buildVidyMovieUrl(fetchedTmdbId),
            vidfast: (!isNewTmdbMatch && prev.players?.vidfast) || buildVidFastMovieUrl(fetchedTmdbId),
            embedmaster: (!isNewTmdbMatch && prev.players?.embedmaster) || buildEmbedMasterMovieUrl(fetchedTmdbId),
            vidsrc: (!isNewTmdbMatch && prev.players?.vidsrc) || buildVidSrcMovieUrl(fetchedTmdbId),
            vidaeasy: (!isNewTmdbMatch && prev.players?.vidaeasy) || buildVidaeasyMovieUrl(fetchedTmdbId),
            vidnest: (!isNewTmdbMatch && prev.players?.vidnest) || buildVidNestMovieUrl(fetchedTmdbId),
          };
        }
        return newData;
      });

      if (formData.type === "TV" && fetchedTmdbId) {
        const builtSeasons = await buildAllTvSeasonsFromTmdb(
          fetchedTmdbId,
          detailsData.seasons || [],
          tmdbHeaders,
          keyParam,
          toastId,
          detailsData.first_air_date || ""
        );
        const isSameShow = formData.tmdbId.trim() === fetchedTmdbId;
        setSeasons((prevSeasons) =>
          isSameShow
            ? mergeFetchedSeasonsWithExisting(prevSeasons, builtSeasons)
            : builtSeasons
        );
        if (builtSeasons.length > 0) {
          setExpandedSeasons({ [builtSeasons[0].seasonNumber]: true });
        }
        const totalEpisodes = builtSeasons.reduce((acc, s) => acc + s.episodes.length, 0);
        toast.success(
          `Fetched TV Show + ${builtSeasons.length} season${builtSeasons.length === 1 ? "" : "s"} (${totalEpisodes} episodes) with all 6 embed URLs!`,
          { id: toastId }
        );
      } else {
        toast.success(
          bestTrailer?.key
            ? 'TMDB details, images, Vidy/VidFast/EmbedMaster/VidSrc/Vidaeasy/VidNest IDs, and YouTube trailer fetched!'
            : 'TMDB details, images, and Vidy/VidFast/EmbedMaster/VidSrc/Vidaeasy/VidNest IDs fetched!',
          { id: toastId }
        );
      }
    } catch (err: any) {
      console.error(err);
      toast.error('Failed to fetch from TMDB: ' + err.message, { id: toastId });
    } finally {
      setIsTMDBFetching(false);
    }
  };

  const handleAIEnhance = async () => {
    if (!formData.title) {
      toast.error('Please enter a title first to use AI Auto-complete');
      return;
    }
    
    setIsEnhancing(true);
    const toastId = toast.loading('Generating details with AI...');
    
    try {
      const prompt = `Provide the details for the ${formData.type === "MOVIE" ? "movie" : "TV show"} titled "${formData.title}". Return only a JSON object matching the requested schema. Do not return markdown formatted code block. Just return pure JSON string`;
      
      const textResult = await callGeminiApi(prompt, {
        type: "OBJECT",
        properties: {
          year: { type: "STRING", description: "Release year as a string" },
          releaseDate: { type: "STRING", description: "Release date in YYYY-MM-DD format if known (e.g. '2024-07-26')" },
          rating: { type: "STRING", description: "IMDb rating as a string. (e.g. '8.5')" },
          genres: { type: "ARRAY", items: { type: "STRING" }, description: "Up to 3 genres as array of strings." },
          country: { type: "STRING", description: "Country of origin. (e.g. 'USA', 'UK')" },
          network: { type: "STRING", description: "Original Network (e.g. 'Netflix', 'HBO', 'AMC'). Optional." },
          duration: { type: "STRING", description: "Duration (e.g. '2h 15m' or '45m/ep')" },
          castString: { type: "STRING", description: "Comma-separated list of 5 main cast members" },
          description: { type: "STRING", description: "A compelling summary of the plot (up to 300 characters)" }
        }
      });
      
      let aiDataStr = textResult || "{}";
      const aiData = JSON.parse(aiDataStr);
      
      setFormData(prev => {
        const newData = { ...prev };
        if (aiData.releaseDate && /^\d{4}-\d{2}-\d{2}$/.test(aiData.releaseDate)) {
          newData.releaseDate = aiData.releaseDate;
          newData.year = aiData.releaseDate.substring(0, 4);
        } else if (aiData.year && aiData.year !== "") {
          newData.year = aiData.year;
        }
        if (aiData.rating && aiData.rating !== "") newData.rating = aiData.rating;
        if (aiData.genres && Array.isArray(aiData.genres)) {
          newData.genres = [
            aiData.genres[0] || "",
            aiData.genres[1] || "",
            aiData.genres[2] || ""
          ];
        }
        if (aiData.country && aiData.country !== "") newData.country = aiData.country;
        if (aiData.network && aiData.network !== "") newData.network = aiData.network;
        if (aiData.duration && aiData.duration !== "") newData.duration = aiData.duration;
        if (aiData.castString && aiData.castString !== "") newData.castString = aiData.castString;
        if (aiData.description && aiData.description !== "") newData.description = aiData.description;
        return newData;
      });
      
      toast.success('Fields populated with AI!', { id: toastId });
    } catch (err: any) {
      console.error(err);
      toast.error('Failed to generate AI data: ' + err.message, { id: toastId });
    } finally {
      setIsEnhancing(false);
    }
  };

  const [uploadingImage, setUploadingImage] = useState<"imageUrl" | "bannerUrl" | null>(null);

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: "imageUrl" | "bannerUrl"
  ) => {
    const file = e.target.files?.[0];
    if (file) {
      setUploadingImage(field);
      const toastId = toast.loading("Compressing and converting to WebP...");
      try {
        const url = await uploadImageFile(file);
        setFormData((prev) => ({ ...prev, [field]: url }));
        toast.success("Image auto-compressed and uploaded in WebP format!", { id: toastId });
      } catch (err: any) {
        toast.error(err?.message || "Failed to upload image.", { id: toastId });
      } finally {
        setUploadingImage(null);
        e.target.value = "";
      }
    }
  };

  const [uploadingSubtitleFor, setUploadingSubtitleFor] = useState<string | null>(null);

  const handleSubtitleUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    callback: (compressedText: string) => void,
    id: string = 'movie'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith(".srt") && !file.name.endsWith(".vtt")) {
      toast.error("Only .srt and .vtt files are supported for subtitles");
      return;
    }

    setUploadingSubtitleFor(id);
    const toastId = toast.loading("Processing and compressing subtitle file...");

    try {
      let vttText = "";
      if (file.name.endsWith(".srt")) {
        const text = await file.text();
        vttText = "WEBVTT\n\n" + text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
      } else {
        const text = await file.text();
        if (!text.trim().startsWith("WEBVTT")) {
          vttText = "WEBVTT\n\n" + text;
        } else {
          vttText = text;
        }
      }

      // Compress using LZString to heavily reduce document size overhead
      const compressedText = LZString.compressToUTF16(vttText);
      callback(compressedText);
      
      toast.success("Subtitle compressed and loaded successfully!", { id: toastId });
    } catch (error) {
      console.error(error);
      toast.error("Failed to process subtitle.", { id: toastId });
    } finally {
      setUploadingSubtitleFor(null);
      e.target.value = "";
    }
  };

  const handleEpisodeChange = (
    seasonIndex: number,
    episodeIndex: number,
    field: string,
    value: string,
  ) => {
    setSeasons((prev) => {
      return prev.map((s, sIdx) => {
        if (sIdx !== seasonIndex) return s;
        return {
          ...s,
          episodes: s.episodes.map((ep, eIdx) => {
            if (eIdx !== episodeIndex) return ep;
            return { ...ep, [field]: value };
          })
        };
      });
    });
  };

  const handleEpisodeNestedChange = (
    seasonIndex: number,
    episodeIndex: number,
    parentField: 'players' | 'downloads',
    childField: string,
    value: string
  ) => {
    setSeasons((prev) => {
      return prev.map((s, sIdx) => {
        if (sIdx !== seasonIndex) return s;
        return {
          ...s,
          episodes: s.episodes.map((ep, eIdx) => {
            if (eIdx !== episodeIndex) return ep;
            return {
              ...ep,
              [parentField]: {
                ...(ep[parentField] || {}),
                [childField]: value,
              },
            };
          })
        };
      });
    });
  };

  const summarizeAlertResult = (res: BroadcastResponse) => {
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
      toast.success(`Movie alert sent to ${sent.join(", ")}!`);
    } else if (sent.length > 0) {
      toast.success(`Alert sent to ${sent.join(", ")}. Issues: ${errors.join(" | ")}`);
    } else if (errors.length > 0) {
      toast.error(errors.join(" | "));
    } else {
      toast("No channel credentials configured. Add bot/webhook keys in Admin Panel → Settings.", {
        icon: "ℹ️",
      });
    }
  };

  const handleSendAlertOnly = async () => {
    if (!formData.title.trim()) {
      toast.error("Please enter a title before sending a movie alert.");
      return;
    }

    const slug = `${formData.title} ${formData.year || ""} ${formData.quality || ""}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    setIsSendingAlert(true);
    try {
      const res = await broadcastMovieAlert({
        id: initialData?.id,
        slug: initialData?.slug || slug,
        title: formData.title,
        type: formData.type as "MOVIE" | "TV",
        year: formData.year,
        quality: formData.quality,
        rating: formData.rating,
        genres: formData.genres.map((g) => g.trim()).filter(Boolean),
        description: formData.description,
        imageUrl: formData.imageUrl,
        bannerUrl: formData.bannerUrl,
        customMessage: alertCustomMessage,
      });
      summarizeAlertResult(res);
    } catch (err: any) {
      toast.error(err?.message || "Failed to send social media alert.");
    } finally {
      setIsSendingAlert(false);
    }
  };

  const handleSubmit = async (
    e: React.FormEvent,
    options?: { sendAlert?: boolean },
  ) => {
    e.preventDefault();
    if (!formData.title || !formData.imageUrl) {
      toast.error("Title and Image URL are required.");
      return;
    }

    const shouldSendAlert = Boolean(options?.sendAlert || sendAlertOnSave);
    setIsSubmitting(true);

    try {
      const slug = `${formData.title} ${formData.year || ''} ${formData.quality || ''}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

      if (liveDuplicateMatch) {
        toast.error(
          `Cannot save: "${liveDuplicateMatch.title}" (${liveDuplicateMatch.year || liveDuplicateMatch.type}) already exists in your database.`
        );
        setIsSubmitting(false);
        return;
      }

      const isDuplicate = await checkDuplicateMedia(
        formData.type!,
        formData.title!,
        formData.year!,
        formData.tmdbId,
        slug,
        initialData?.id
      );
      if (isDuplicate) {
        toast.error(
          `A ${formData.type === "MOVIE" ? "Movie" : "TV Show"} with this title or TMDB ID already exists.`
        );
        setIsSubmitting(false);
        return;
      }

      const itemToSave = Object.fromEntries(
        Object.entries(formData).filter(
          ([key, value]) => key !== "castString" && key !== "keywordsString" && key !== "genres",
        ),
      ) as any;
      
      // Explicitly map these to prevent undefined values or loss during extraction
      itemToSave.videoUrl = formData.videoUrl || "";
      itemToSave.subtitleUrl = formData.subtitleUrl || "";
      itemToSave.subtitle_vtt = formData.subtitle_vtt || "";
      itemToSave.trailerUrl = formData.trailerUrl || "";
      itemToSave.language = formData.language || "";
      itemToSave.releaseDate = formData.releaseDate || "";
      if (!itemToSave.year && formData.releaseDate && /^\d{4}/.test(formData.releaseDate)) {
        itemToSave.year = formData.releaseDate.slice(0, 4);
      }
      itemToSave.slug = slug;
      
      const filteredGenres = formData.genres.map(g => g.trim()).filter(Boolean);
      itemToSave.genre = filteredGenres[0] || ""; // For backward combatibility queries
      itemToSave.genres = filteredGenres;

      if (formData.castString.trim()) {
        itemToSave.cast = formData.castString
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s !== "");
      }

      if (formData.keywordsString.trim()) {
        itemToSave.keywords = formData.keywordsString
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s !== "");
      }

      itemToSave.tmdbId = formData.tmdbId ? String(formData.tmdbId).trim() : "";
      itemToSave.players = {
        ...formData.players,
        vidy: normalizeVidyEmbedInput(formData.players?.vidy),
        vidfast: normalizeVidFastEmbedInput(formData.players?.vidfast),
        embedmaster: normalizeEmbedMasterInput(formData.players?.embedmaster),
        vidsrc: normalizeVidSrcInput(formData.players?.vidsrc),
        vidaeasy: normalizeVidaeasyInput(formData.players?.vidaeasy),
        vidnest: normalizeVidNestInput(formData.players?.vidnest),
      };

      if (formData.type === "TV") {
        const normalizedSeasons = seasons.map((s) => ({
          ...s,
          episodes: s.episodes.map((ep) => ({
            ...ep,
            players: {
              ...(ep.players || {}),
              vidy: normalizeVidyEmbedInput(ep.players?.vidy),
              vidfast: normalizeVidFastEmbedInput(ep.players?.vidfast),
              embedmaster: normalizeEmbedMasterInput(ep.players?.embedmaster),
              vidsrc: normalizeVidSrcInput(ep.players?.vidsrc),
              vidaeasy: normalizeVidaeasyInput(ep.players?.vidaeasy),
              vidnest: normalizeVidNestInput(ep.players?.vidnest),
            },
          })),
        }));
        itemToSave.seasons = normalizedSeasons;
        if (
          normalizedSeasons.some((s) =>
            s.episodes.some(
              (e) =>
                e.videoUrl?.trim() ||
                e.players?.vidy?.trim() ||
                e.players?.vidfast?.trim() ||
                e.players?.embedmaster?.trim() ||
                e.players?.vidsrc?.trim() ||
                e.players?.vidaeasy?.trim() ||
                e.players?.vidnest?.trim() ||
                e.players?.player2?.trim() ||
                e.players?.player3?.trim() ||
                e.players?.player4?.trim()
            )
          ) ||
          Boolean(itemToSave.tmdbId)
        ) {
          itemToSave.isUpcoming = false;
        }
      } else {
        if (
          formData.videoUrl?.trim() ||
          itemToSave.players?.vidy?.trim() ||
          itemToSave.players?.vidfast?.trim() ||
          itemToSave.players?.embedmaster?.trim() ||
          itemToSave.players?.vidsrc?.trim() ||
          itemToSave.players?.vidaeasy?.trim() ||
          itemToSave.players?.vidnest?.trim() ||
          formData.players?.player2?.trim() ||
          formData.players?.player3?.trim() ||
          formData.players?.player4?.trim() ||
          Boolean(itemToSave.tmdbId)
        ) {
          itemToSave.isUpcoming = false;
        }
      }

      let savedId = initialData?.id;
      if (initialData?.id) {
        await updateMediaItem(initialData.id, itemToSave);
        toast.success("Media item updated successfully!");
      } else {
        const created = await saveMediaItem(itemToSave);
        savedId = created?.id;
        toast.success("Media item added successfully!");
      }

      if (shouldSendAlert) {
        try {
          const alertRes = await broadcastMovieAlert({
            id: savedId,
            slug: itemToSave.slug,
            title: itemToSave.title,
            type: itemToSave.type,
            year: itemToSave.year,
            quality: itemToSave.quality,
            rating: itemToSave.rating,
            genres: itemToSave.genres,
            description: itemToSave.description,
            imageUrl: itemToSave.imageUrl,
            bannerUrl: itemToSave.bannerUrl,
            customMessage: alertCustomMessage,
          });
          summarizeAlertResult(alertRes);
        } catch (alertErr: any) {
          toast.error(`Saved, but alert failed: ${alertErr?.message || "Unknown error"}`);
        }
      }

      if (onRefresh) onRefresh();
      onClose();
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Failed to save media item.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass =
    "w-full bg-white/5 border border-white/10 rounded-lg text-white px-4 py-3 text-sm focus:outline-none focus:border-[#2a2a2a] focus:bg-white/10 transition-colors";
  const labelClass =
    "text-xs font-bold text-gray-500 uppercase tracking-widest mb-2 block";

  return (
    <div className="flex flex-col w-full max-w-4xl mx-auto pb-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="p-2 hover:bg-white/10 rounded-full transition-colors text-white"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <h2 className="text-2xl font-bold text-white flex items-center gap-3">
            {initialData ? "Edit Media Item" : "Add New Media"}
            {isHydratingInitial && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Loading details...
              </span>
            )}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={(e) => handleSubmit(e, { sendAlert: true })}
            disabled={isSubmitting || isSendingAlert || isHydratingInitial || Boolean(liveDuplicateMatch)}
            className="flex items-center gap-2 bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-5 py-2.5 rounded-full font-bold text-sm transition-colors shadow-lg shadow-red-900/30"
          >
            <Send className="w-4 h-4" />
            {isSubmitting ? "Saving & Sending..." : "Save & Send Alert (3 Channels)"}
          </button>
          <button
            type="button"
            onClick={(e) => handleSubmit(e)}
            disabled={isSubmitting || isSendingAlert || isHydratingInitial || Boolean(liveDuplicateMatch)}
            className="flex items-center gap-2 bg-[#222222] hover:bg-[#2a2a2a] disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-2.5 rounded-full font-bold text-sm transition-colors border border-white/10"
          >
            <Save className="w-4 h-4" />
            {isSubmitting ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>

      {liveDuplicateMatch && (
        <div className="mb-6 bg-amber-500/15 border border-amber-500/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-amber-300">
                Already Added — Duplicate Blocked
              </h3>
              <p className="text-xs text-amber-200/80 mt-0.5">
                &ldquo;{liveDuplicateMatch.title}&rdquo;{liveDuplicateMatch.year ? ` (${liveDuplicateMatch.year})` : ""} is already saved in your {liveDuplicateMatch.type === "TV" ? "TV Shows" : "Movies"} catalog. The same title cannot be added twice.
              </p>
            </div>
          </div>
          {onEditExisting && (
            <button
              type="button"
              onClick={() => onEditExisting(liveDuplicateMatch)}
              className="px-4 py-2 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold shrink-0 transition-colors"
            >
              Edit Existing Entry
            </button>
          )}
        </div>
      )}

      <div className="bg-white/5 backdrop-blur-md border border-white/10 p-6 md:p-8 rounded-2xl shadow-xl">
        <form className="flex flex-col gap-8">
          {/* Quick Toggles */}
          <div className="flex flex-wrap gap-6 p-4 bg-white/5 rounded-xl border border-white/5">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                name="featured"
                checked={formData.featured}
                onChange={handleChange}
                className="w-5 h-5 accent-red-600 rounded bg-white/10 border-white/20"
              />
              <span className="text-sm font-bold text-white">Featured</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                name="trending"
                checked={formData.trending}
                onChange={handleChange}
                className="w-5 h-5 accent-red-600 rounded bg-white/10 border-white/20"
              />
              <span className="text-sm font-bold text-white">Trending</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                name="isUpcoming"
                checked={formData.isUpcoming}
                onChange={handleChange}
                className="w-5 h-5 accent-yellow-500 rounded bg-white/10 border-white/20"
              />
              <span className="text-sm font-bold text-white">Upcoming</span>
            </label>
            <div className="h-6 w-px bg-white/10"></div>
            <label className="flex items-center gap-3">
              <span className="text-sm font-bold text-white">Status:</span>
              <div className="relative">
                <select
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                  className="appearance-none bg-white/10 border border-white/20 rounded pl-3 pr-8 py-1 font-bold text-sm outline-none text-white focus:border-[#2a2a2a]"
                >
                  <option value="Published">Published</option>
                  <option value="Draft">Draft</option>
                </select>
                <ChevronDown className="w-4 h-4 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </label>
          </div>

          {/* One-Click Social Media Movie Alert Broadcast */}
          <div className="p-5 rounded-xl bg-[#141414] border border-red-500/25 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-red-600/15 border border-red-600/30 flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4 text-red-500" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    1-Click Movie Alert Broadcast (Telegram • Discord • Facebook)
                  </h3>
                  <p className="text-xs text-gray-400">
                    Post this {formData.type === "TV" ? "TV series" : "movie"} alert to all 3 channels while saving or immediately.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    channelFlags.telegram
                      ? "bg-[#26A5E4]/15 border-[#26A5E4]/50 text-[#38bdf8]"
                      : "bg-white/5 border-white/10 text-gray-400"
                  }`}
                >
                  <TelegramIcon className="w-3.5 h-3.5 text-[#26A5E4]" />
                  Telegram {channelFlags.telegram ? "Ready" : "Not Set"}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    channelFlags.discord
                      ? "bg-[#5865F2]/15 border-[#5865F2]/50 text-[#818cf8]"
                      : "bg-white/5 border-white/10 text-gray-400"
                  }`}
                >
                  <DiscordIcon className="w-3.5 h-3.5 text-[#5865F2]" />
                  Discord {channelFlags.discord ? "Ready" : "Not Set"}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                    channelFlags.facebook
                      ? "bg-[#1877F2]/15 border-[#1877F2]/50 text-[#60a5fa]"
                      : "bg-white/5 border-white/10 text-gray-400"
                  }`}
                >
                  <FacebookIcon className="w-3.5 h-3.5 text-[#1877F2]" />
                  Facebook {channelFlags.facebook ? "Ready" : "Not Set"}
                </span>
              </div>
            </div>

            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
              <input
                type="text"
                value={alertCustomMessage}
                onChange={(e) => setAlertCustomMessage(e.target.value)}
                className="flex-grow bg-[#1a1a1a] border border-[#2a2a2a] rounded-lg text-white px-3.5 py-2.5 text-sm focus:outline-none focus:border-red-500"
                placeholder="Optional alert tagline (e.g. 🔥 Now Streaming in 1080p HD!)"
              />
              <button
                type="button"
                onClick={handleSendAlertOnly}
                disabled={isSendingAlert || isSubmitting || !formData.title.trim()}
                className="px-4 py-2.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 disabled:opacity-50 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
              >
                {isSendingAlert ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 text-red-400" />
                )}
                {isSendingAlert ? "Sending..." : "Send Alert to All 3 Now"}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2.5 cursor-pointer text-gray-200 font-medium">
                <input
                  type="checkbox"
                  checked={sendAlertOnSave}
                  onChange={(e) => setSendAlertOnSave(e.target.checked)}
                  className="w-4 h-4 accent-red-600 rounded"
                />
                Auto-send alert to Telegram, Discord &amp; Facebook when clicking &quot;Save Changes&quot;
              </label>
              {(!channelFlags.telegram || !channelFlags.discord || !channelFlags.facebook) && (
                <span className="text-gray-400">
                  Configure missing bot/webhook keys in <strong className="text-gray-200">Settings</strong>.
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="flex flex-col md:col-span-2">
              <label className={labelClass}>Title *</label>
              <div className="flex gap-3">
                <input
                  type="text"
                  name="title"
                  value={formData.title}
                  onChange={handleChange}
                  className={`${inputClass} flex-grow`}
                  placeholder="e.g. Inception"
                  required
                />
                <button
                  type="button"
                  onClick={handleAIEnhance}
                  disabled={isEnhancing || !formData.title}
                  className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white px-5 rounded-lg font-bold text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 border border-purple-500/50"
                  title="Generate details automatically with AI based on the Title"
                >
                  {isEnhancing ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Sparkles className="w-5 h-5" />
                  )}
                  {isEnhancing ? "Loading..." : "AI Auto-fill"}
                </button>
                <button
                  type="button"
                  onClick={handleTMDBFetch}
                  disabled={isTMDBFetching || (!formData.title.trim() && !formData.tmdbId.trim())}
                  className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-5 rounded-lg font-bold text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 border border-blue-500/50"
                  title={
                    formData.type === "TV"
                      ? "Fetch TV details, all seasons, episodes & embed URLs from TMDB"
                      : "Fetch details and high-quality images from TMDB"
                  }
                >
                  {isTMDBFetching ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Database className="w-5 h-5" />
                  )}
                  {isTMDBFetching
                    ? "Loading..."
                    : formData.type === "TV"
                      ? "TMDB Auto-fetch (+Seasons)"
                      : "TMDB Auto-fetch"}
                </button>
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Type *</label>
              <div className="relative">
                <select
                  name="type"
                  value={formData.type}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                  required
                  disabled={!!initialData}
                >
                  <option value="MOVIE">Movie</option>
                  <option value="TV">TV Series</option>
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>TMDB ID (Auto-fills Vidy, VidFast, EmbedMaster, VidSrc, Vidaeasy &amp; VidNest)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  name="tmdbId"
                  value={formData.tmdbId}
                  onChange={handleChange}
                  className={`${inputClass} flex-grow`}
                  placeholder="e.g. 27205"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                    if (!cleanId) {
                      toast.error("Enter a numeric TMDB ID first (or use TMDB Auto-fetch).");
                      return;
                    }
                    if (formData.type === "MOVIE") {
                      handlePlayerChange("vidy", buildVidyMovieUrl(cleanId));
                      handlePlayerChange("vidfast", buildVidFastMovieUrl(cleanId));
                      handlePlayerChange("embedmaster", buildEmbedMasterMovieUrl(cleanId));
                      handlePlayerChange("vidsrc", buildVidSrcMovieUrl(cleanId));
                      handlePlayerChange("vidaeasy", buildVidaeasyMovieUrl(cleanId));
                      handlePlayerChange("vidnest", buildVidNestMovieUrl(cleanId));
                      toast.success("Vidy, VidFast, EmbedMaster, VidSrc, Vidaeasy & VidNest Embed URLs generated!");
                    } else {
                      setSeasons((prev) =>
                        prev.map((s) => ({
                          ...s,
                          episodes: s.episodes.map((ep) => ({
                            ...ep,
                            players: {
                              ...(ep.players || {}),
                              vidy: buildVidyTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                              vidfast: buildVidFastTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                              embedmaster: buildEmbedMasterTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                              vidsrc: buildVidSrcTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                              vidaeasy: buildVidaeasyTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                              vidnest: buildVidNestTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                            },
                          })),
                        }))
                      );
                      toast.success("Vidy, VidFast, EmbedMaster, VidSrc, Vidaeasy & VidNest Embed URLs generated for all episodes!");
                    }
                  }}
                  className="bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors flex items-center gap-1.5"
                  title="Generate Vidy, VidFast, EmbedMaster, VidSrc, Vidaeasy & VidNest embed URLs from TMDB ID"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Fill Embeds
                </button>
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>
                Thumbnail Image URL * (Portrait)
              </label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  name="imageUrl"
                  value={formData.imageUrl}
                  onChange={handleChange}
                  className={inputClass}
                  placeholder="https://..."
                  required
                />
                <label className={`absolute right-2 bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded cursor-pointer text-xs font-bold transition-colors ${uploadingImage === "imageUrl" ? "opacity-50 pointer-events-none" : ""}`}>
                  {uploadingImage === "imageUrl" ? <Loader2 className="w-4 h-4 animate-spin inline mr-1" /> : null}
                  Upload
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, "imageUrl")}
                    disabled={!!uploadingImage}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Banner Image URL (Landscape)</label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  name="bannerUrl"
                  value={formData.bannerUrl}
                  onChange={handleChange}
                  className={inputClass}
                  placeholder="https://..."
                />
                <label className={`absolute right-2 bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded cursor-pointer text-xs font-bold transition-colors ${uploadingImage === "bannerUrl" ? "opacity-50 pointer-events-none" : ""}`}>
                  {uploadingImage === "bannerUrl" ? <Loader2 className="w-4 h-4 animate-spin inline mr-1" /> : null}
                  Upload
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, "bannerUrl")}
                    disabled={!!uploadingImage}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-col md:col-span-2">
              <label className={labelClass}>Trailer Video URL (YouTube)</label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  name="trailerUrl"
                  value={formData.trailerUrl}
                  onChange={handleChange}
                  className={inputClass}
                  placeholder="https://youtube.com/watch?v=..."
                />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Release Date (For Sorting Latest)</label>
              <input
                type="date"
                name="releaseDate"
                value={formData.releaseDate}
                onChange={handleChange}
                className={inputClass}
              />
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Year</label>
              <div className="relative">
                <select
                  name="year"
                  value={formData.year}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                >
                  <option value="">Select Year...</option>
                  {Array.from(
                    { length: 55 },
                    (_, i) => new Date().getFullYear() + 2 - i,
                  ).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Rating (IMDb)</label>
              <div className="relative">
                <select
                  name="rating"
                  value={formData.rating}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                >
                  <option value="">Select Rating...</option>
                  {Array.from({ length: 91 }, (_, i) =>
                    (10 - i * 0.1).toFixed(1),
                  ).map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Quality</label>
              <div className="relative">
                <select
                  name="quality"
                  value={formData.quality}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                >
                  <option value="HD">HD</option>
                  <option value="CAM">CAM</option>
                  <option value="4K">4K</option>
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col md:col-span-2">
              <label className={labelClass}>Genres (Up to 3)</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="relative">
                    <select
                      value={formData.genres[idx] || ""}
                      onChange={(e) => handleGenreChange(idx, e.target.value)}
                      className={`${inputClass} appearance-none pr-10`}
                    >
                      <option value="">{idx === 0 ? "Select Primary Genre..." : "Select Genre..."}</option>
                      {[
                        "Action",
                        "Adventure",
                        "Animation",
                        "Comedy",
                        "Crime",
                        "Documentary",
                        "Drama",
                        "Family",
                        "Fantasy",
                        "History",
                        "Horror",
                        "Music",
                        "Mystery",
                        "Romance",
                        "Sci-Fi",
                        "Thriller",
                        "War",
                        "Western",
                      ].map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Country</label>
              <div className="relative">
                <select
                  name="country"
                  value={formData.country}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                >
                  <option value="">Select Country...</option>
                  {[
                    "USA",
                    "UK",
                    "Canada",
                    "Australia",
                    "Japan",
                    "South Korea",
                    "India",
                    "France",
                    "Germany",
                    "Spain",
                    "Italy",
                    "China",
                    "Brazil",
                    "Mexico",
                    "Other",
                  ].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Network</label>
              <div className="relative">
                <select
                  name="network"
                  value={formData.network}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                >
                  <option value="">Select Network...</option>
                  {[
                    "Netflix",
                    "HBO",
                    "Amazon Prime",
                    "Hulu",
                    "Disney+",
                    "Apple TV+",
                    "AMC",
                    "BBC",
                    "Paramount+",
                    "Peacock",
                    "Showtime",
                    "Starz",
                    "The CW",
                    "Other",
                  ].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>Language</label>
              <div className="relative">
                <select
                  name="language"
                  value={formData.language}
                  onChange={handleChange}
                  className={`${inputClass} appearance-none pr-10`}
                >
                  <option value="">Select Language...</option>
                  <optgroup label="Popular Languages">
                    {POPULAR_LANGUAGE_NAMES.map((l) => (
                      <option key={`pop-${l}`} value={l}>
                        {l}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="All TMDB Languages (A–Z)">
                    {OTHER_TMDB_LANGUAGE_NAMES.map((l) => (
                      <option key={`other-${l}`} value={l}>
                        {l}
                      </option>
                    ))}
                  </optgroup>
                  <option value="Other">Other</option>
                </select>
                <ChevronDown className="w-5 h-5 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="flex flex-col">
              <label className={labelClass}>
                Duration (e.g. 2h 30m / 120 min)
              </label>
              <input
                type="text"
                name="duration"
                value={formData.duration}
                onChange={handleChange}
                className={inputClass}
                placeholder="e.g. 1h 45m"
              />
            </div>

            <div className="flex flex-col md:col-span-2">
              <label className={labelClass}>Cast (Comma Separated)</label>
              <input
                type="text"
                name="castString"
                value={formData.castString}
                onChange={handleChange}
                className={inputClass}
                placeholder="e.g. Leonardo DiCaprio, Joseph Gordon-Levitt"
              />
            </div>

            <div className="flex flex-col md:col-span-2">
              <label className={labelClass}>Description</label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                className={`${inputClass} min-h-[120px] resize-y`}
                placeholder="Movie or TV Show description..."
              />
            </div>

            {formData.type === "MOVIE" && (
              <div className="flex flex-col md:col-span-2 p-6 bg-white/5 border border-white/10 rounded-xl space-y-4">
                
                <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={`${labelClass} mb-0 flex items-center gap-2 text-red-400`}>
                      <Play className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                      Vidy — Embed Player URL
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) {
                          toast.error("Set TMDB ID or run TMDB Auto-fetch first.");
                          return;
                        }
                        handlePlayerChange("vidy", buildVidyMovieUrl(cleanId));
                        toast.success("Generated Vidy embed URL from TMDB ID");
                      }}
                      className="text-[11px] font-bold text-red-400 hover:text-red-300 underline cursor-pointer"
                    >
                      Generate from TMDB ID
                    </button>
                  </div>
                  <input
                    type="text"
                    value={formData.players.vidy}
                    onChange={(e) => handlePlayerChange('vidy', e.target.value)}
                    onBlur={(e) => {
                      const normalized = normalizeVidyEmbedInput(e.target.value);
                      if (normalized !== e.target.value) {
                        handlePlayerChange('vidy', normalized);
                      }
                    }}
                    className={inputClass}
                    placeholder="https://vidy.st/movie/{tmdbId}?color=DC2626 or paste <iframe> code"
                  />
                  <p className="text-[11px] text-gray-400">
                    Supports <code className="text-gray-300">https://vidy.st/movie/&#123;tmdbId&#125;</code>, full <code className="text-gray-300">&lt;iframe&gt;</code> embed code, or auto-resolves automatically whenever TMDB ID is set.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={`${labelClass} mb-0 flex items-center gap-2 text-red-400`}>
                      <Play className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                      VidFast — Embed Player URL
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) {
                          toast.error("Set TMDB ID or run TMDB Auto-fetch first.");
                          return;
                        }
                        handlePlayerChange("vidfast", buildVidFastMovieUrl(cleanId));
                        toast.success("Generated VidFast embed URL from TMDB ID");
                      }}
                      className="text-[11px] font-bold text-red-400 hover:text-red-300 underline cursor-pointer"
                    >
                      Generate from TMDB ID
                    </button>
                  </div>
                  <input
                    type="text"
                    value={formData.players.vidfast}
                    onChange={(e) => handlePlayerChange('vidfast', e.target.value)}
                    onBlur={(e) => {
                      const normalized = normalizeVidFastEmbedInput(e.target.value);
                      if (normalized !== e.target.value) {
                        handlePlayerChange('vidfast', normalized);
                      }
                    }}
                    className={inputClass}
                    placeholder="https://vidfast.pro/movie/{tmdbId}?theme=DC2626 or paste <iframe> code"
                  />
                  <p className="text-[11px] text-gray-400">
                    Supports <code className="text-gray-300">https://vidfast.pro/movie/&#123;tmdbId&#125;</code>, full <code className="text-gray-300">&lt;iframe&gt;</code> embed code, or auto-resolves automatically whenever TMDB ID is set.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={`${labelClass} mb-0 flex items-center gap-2 text-red-400`}>
                      <Play className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                      EmbedMaster — Embed Player URL / Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) {
                          toast.error("Set TMDB ID or run TMDB Auto-fetch first.");
                          return;
                        }
                        handlePlayerChange("embedmaster", buildEmbedMasterMovieUrl(cleanId));
                        toast.success("Generated EmbedMaster embed URL from TMDB ID");
                      }}
                      className="text-[11px] font-bold text-red-400 hover:text-red-300 underline cursor-pointer"
                    >
                      Generate from TMDB ID
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={formData.players.embedmaster}
                    onChange={(e) => handlePlayerChange('embedmaster', e.target.value)}
                    onBlur={(e) => {
                      const normalized = normalizeEmbedMasterInput(e.target.value);
                      if (normalized !== e.target.value) {
                        handlePlayerChange('embedmaster', normalized);
                      }
                    }}
                    className={`${inputClass} min-h-[72px] resize-y font-mono text-xs`}
                    placeholder='https://embedmaster.link/movie/{tmdbId}?skin=onyx&welcome_page=off&autoplay=off or paste full <iframe ...></iframe> code'
                  />
                  <p className="text-[11px] text-gray-400">
                    Supports <code className="text-gray-300">https://embedmaster.link/movie/&#123;tmdbId&#125;</code>, full <code className="text-gray-300">&lt;iframe&gt;</code> embed code, or auto-resolves from TMDB ID.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={`${labelClass} mb-0 flex items-center gap-2 text-red-400`}>
                      <Play className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                      VidSrc — Embed Player URL / Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) {
                          toast.error("Set TMDB ID or run TMDB Auto-fetch first.");
                          return;
                        }
                        handlePlayerChange("vidsrc", buildVidSrcMovieUrl(cleanId));
                        toast.success("Generated VidSrc embed URL from TMDB ID");
                      }}
                      className="text-[11px] font-bold text-red-400 hover:text-red-300 underline cursor-pointer"
                    >
                      Generate from TMDB ID
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={formData.players.vidsrc}
                    onChange={(e) => handlePlayerChange('vidsrc', e.target.value)}
                    onBlur={(e) => {
                      const normalized = normalizeVidSrcInput(e.target.value);
                      if (normalized !== e.target.value) {
                        handlePlayerChange('vidsrc', normalized);
                      }
                    }}
                    className={`${inputClass} min-h-[72px] resize-y font-mono text-xs`}
                    placeholder='https://vidsrc.sh/embed/movie/{tmdbOrImdbId} or paste full <iframe src="https://vidsrc.sh/embed/movie/tt1300854" ...></iframe> code'
                  />
                  <p className="text-[11px] text-gray-400">
                    Supports <code className="text-gray-300">https://vidsrc.sh/embed/movie/&#123;id&#125;</code> (TMDB or IMDb ID), full <code className="text-gray-300">&lt;iframe&gt;</code> embed code, or auto-resolves from TMDB ID.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={`${labelClass} mb-0 flex items-center gap-2 text-red-400`}>
                      <Play className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                      Vidaeasy — Embed Player URL / Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) {
                          toast.error("Set TMDB ID or run TMDB Auto-fetch first.");
                          return;
                        }
                        handlePlayerChange("vidaeasy", buildVidaeasyMovieUrl(cleanId));
                        toast.success("Generated Vidaeasy embed URL from TMDB ID");
                      }}
                      className="text-[11px] font-bold text-red-400 hover:text-red-300 underline cursor-pointer"
                    >
                      Generate from TMDB ID
                    </button>
                  </div>
                  <input
                    type="text"
                    value={formData.players.vidaeasy}
                    onChange={(e) => handlePlayerChange('vidaeasy', e.target.value)}
                    onBlur={(e) => {
                      const normalized = normalizeVidaeasyInput(e.target.value);
                      if (normalized !== e.target.value) {
                        handlePlayerChange('vidaeasy', normalized);
                      }
                    }}
                    className={inputClass}
                    placeholder="https://videasy.xyz/embed/movie/{tmdb_id} or paste <iframe> code"
                  />
                  <p className="text-[11px] text-gray-400">
                    Supports <code className="text-gray-300">https://videasy.xyz/embed/movie/&#123;tmdb_id&#125;</code>, full <code className="text-gray-300">&lt;iframe&gt;</code> embed code, or auto-resolves from TMDB ID.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-red-600/5 border border-red-500/25 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className={`${labelClass} mb-0 flex items-center gap-2 text-red-400`}>
                      <Play className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                      VidNest — Embed Player URL / Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) {
                          toast.error("Set TMDB ID or run TMDB Auto-fetch first.");
                          return;
                        }
                        handlePlayerChange("vidnest", buildVidNestMovieUrl(cleanId));
                        toast.success("Generated VidNest embed URL from TMDB ID");
                      }}
                      className="text-[11px] font-bold text-red-400 hover:text-red-300 underline cursor-pointer"
                    >
                      Generate from TMDB ID
                    </button>
                  </div>
                  <input
                    type="text"
                    value={formData.players.vidnest}
                    onChange={(e) => handlePlayerChange('vidnest', e.target.value)}
                    onBlur={(e) => {
                      const normalized = normalizeVidNestInput(e.target.value);
                      if (normalized !== e.target.value) {
                        handlePlayerChange('vidnest', normalized);
                      }
                    }}
                    className={inputClass}
                    placeholder="https://vidnest.fun/movie/{tmdb_id} or paste <iframe> code"
                  />
                  <p className="text-[11px] text-gray-400">
                    Supports <code className="text-gray-300">https://vidnest.fun/movie/&#123;tmdb_id&#125;</code>, full <code className="text-gray-300">&lt;iframe&gt;</code> embed code, or auto-resolves from TMDB ID.
                  </p>
                </div>

                <div>
                  <label className={labelClass}>
                    Subtitle URL (.vtt / .srt)
                  </label>
                  <div className="relative flex items-center">
                    <textarea
                      name="subtitleUrl"
                      value={formData.subtitleUrl}
                      onChange={handleChange}
                      className={`${inputClass} min-h-[80px] pr-24`}
                      placeholder="https://..."
                    />
                    <label
                      className={`absolute right-2 top-2 bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded cursor-pointer text-xs font-bold transition-colors ${uploadingSubtitleFor === 'movie' ? "opacity-50 pointer-events-none" : ""}`}
                    >
                      {uploadingSubtitleFor === 'movie' ? (
                        <Loader2 className="w-4 h-4 animate-spin inline mr-1" />
                      ) : null}
                      Upload
                      <input
                        type="file"
                        accept=".srt,.vtt"
                        className="hidden"
                        onChange={(e) =>
                          handleSubtitleUpload(e, (compressedText) =>
                            setFormData((prev) => ({
                              ...prev,
                              subtitle_vtt: compressedText,
                              subtitleUrl: "",
                            })),
                            'movie'
                          )
                        }
                        disabled={uploadingSubtitleFor === 'movie'}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {formData.type === "TV" && (
            <div className="mt-8 border-t border-white/10 pt-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h4 className="text-xl font-bold text-white mb-1 flex items-center gap-2.5">
                    Seasons &amp; Episodes
                    {seasons.length > 0 && (
                      <span className="text-xs font-semibold text-gray-400 tabular-nums">
                        ({seasons.length} Season{seasons.length === 1 ? "" : "s"} ·{" "}
                        {seasons.reduce((acc, s) => acc + s.episodes.length, 0)} Episodes)
                      </span>
                    )}
                  </h4>
                  <p className="text-sm text-gray-400">
                    Auto-fetch all seasons &amp; episodes with embed URLs from TMDB, or manage manually.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFetchAllTvSeasons}
                    disabled={isFetchingSeasons || isTMDBFetching || (!formData.tmdbId.trim() && !formData.title.trim())}
                    className="flex items-center gap-1.5 text-xs font-bold bg-blue-600/20 hover:bg-blue-600/30 disabled:opacity-50 border border-blue-500/40 text-blue-300 px-3.5 py-2 rounded-full transition cursor-pointer"
                    title="Fetch all seasons, episodes, thumbnails, and 6 embed URLs from TMDB"
                  >
                    {isFetchingSeasons ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {isFetchingSeasons ? "FETCHING SEASONS..." : "FETCH ALL SEASONS & EPISODES"}
                  </button>
                  {formData.tmdbId && seasons.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const cleanId = formData.tmdbId.trim().replace(/[^0-9]/g, "");
                        if (!cleanId) return;
                        setSeasons((prev) =>
                          prev.map((s) => ({
                            ...s,
                            episodes: s.episodes.map((ep) => ({
                              ...ep,
                              players: {
                                ...(ep.players || {}),
                                vidy: buildVidyTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                                vidfast: buildVidFastTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                                embedmaster: buildEmbedMasterTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                                vidsrc: buildVidSrcTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                                vidaeasy: buildVidaeasyTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                                vidnest: buildVidNestTvUrl(cleanId, s.seasonNumber, ep.episodeNumber),
                              },
                            })),
                          }))
                        );
                        toast.success("Filled Vidy, VidFast, EmbedMaster, VidSrc, Vidaeasy & VidNest Embed URLs for all episodes!");
                      }}
                      className="flex items-center gap-1.5 text-xs font-bold bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-300 px-3.5 py-2 rounded-full transition cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      FILL EMBEDS
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddSeason}
                    className="flex items-center gap-2 text-xs font-bold bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-full transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    ADD SEASON
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-4">
                {seasons.map((season, sIdx) => {
                  const isSeasonExpanded = expandedSeasons[season.seasonNumber] ?? (seasons.length === 1);
                  const epWithEmbedsCount = season.episodes.filter(
                    (ep) =>
                      ep.videoUrl ||
                      ep.players?.vidy ||
                      ep.players?.vidfast ||
                      ep.players?.embedmaster ||
                      ep.players?.vidsrc ||
                      ep.players?.vidaeasy ||
                      ep.players?.vidnest
                  ).length;
                  return (
                  <div
                    key={season.seasonNumber}
                    className="bg-gray-900/50 border border-white/10 rounded-xl overflow-hidden shadow-lg"
                  >
                    <div
                      onClick={() =>
                        setExpandedSeasons((prev) => ({
                          ...prev,
                          [season.seasonNumber]: !isSeasonExpanded,
                        }))
                      }
                      className="flex items-center justify-between px-5 py-4 cursor-pointer hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <ChevronDown
                          className={`w-4 h-4 text-gray-400 transition-transform shrink-0 ${
                            isSeasonExpanded ? "rotate-180" : ""
                          }`}
                        />
                        <h5 className="text-base sm:text-lg font-bold text-white">
                          Season {season.seasonNumber}
                        </h5>
                        <span className="text-xs text-gray-400 tabular-nums">
                          {season.episodes.length} ep{season.episodes.length === 1 ? "" : "s"}
                          {" · "}
                          <span className={epWithEmbedsCount === season.episodes.length && season.episodes.length > 0 ? "text-emerald-400" : "text-gray-400"}>
                            {epWithEmbedsCount}/{season.episodes.length} URLs ready
                          </span>
                        </span>
                      </div>
                      <div
                        className="flex items-center gap-2.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleAddEpisode(sIdx)}
                          className="flex items-center gap-1.5 text-xs font-bold bg-white/10 text-red-400 hover:bg-white/15 px-3 py-1.5 rounded-full transition cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          ADD EPISODE
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSeason(sIdx)}
                          className="p-1.5 text-gray-500 hover:text-red-500 hover:bg-white/5 rounded-full transition-colors cursor-pointer"
                          title="Remove Season"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isSeasonExpanded && (
                      <div className="px-5 pb-5 pt-2 border-t border-white/5">
                        {season.episodes.length > 0 ? (
                          <div className="flex flex-col gap-3">
                            {season.episodes.map((ep, eIdx) => {
                              const epKey = `${season.seasonNumber}-${ep.episodeNumber}-${eIdx}`;
                              const isUrlsOpen = Boolean(expandedEpisodeUrls[epKey]);
                              const activeUrlCount = [
                                ep.players?.vidy,
                                ep.players?.vidfast,
                                ep.players?.embedmaster,
                                ep.players?.vidsrc,
                                ep.players?.vidaeasy,
                                ep.players?.vidnest,
                              ].filter((u) => Boolean(u && u.trim())).length;

                              return (
                              <div
                                key={epKey}
                                className="flex flex-col gap-3 bg-white/[0.04] p-4 rounded-xl border border-white/5"
                              >
                                <div className="flex flex-col md:flex-row gap-3 items-start md:items-center">
                                  <div className="w-12 shrink-0 text-sm font-bold text-gray-400 tabular-nums">
                                    E{String(ep.episodeNumber).padStart(2, "0")}
                                  </div>
                                  <div className="flex-grow grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 w-full">
                                    <input
                                      type="text"
                                      value={ep.title}
                                      onChange={(e) =>
                                        handleEpisodeChange(
                                          sIdx,
                                          eIdx,
                                          "title",
                                          e.target.value,
                                        )
                                      }
                                      className={inputClass}
                                      placeholder="Episode Title"
                                    />
                                    <input
                                      type="text"
                                      value={ep.releaseDate || ""}
                                      onChange={(e) =>
                                        handleEpisodeChange(
                                          sIdx,
                                          eIdx,
                                          "releaseDate",
                                          e.target.value,
                                        )
                                      }
                                      className={inputClass}
                                      placeholder="Release Date"
                                    />
                                    <input
                                      type="text"
                                      value={ep.videoUrl || ""}
                                      onChange={(e) =>
                                        handleEpisodeChange(
                                          sIdx,
                                          eIdx,
                                          "videoUrl",
                                          e.target.value,
                                        )
                                      }
                                      className={inputClass}
                                      placeholder="Direct Video URL (optional)"
                                    />
                                    <div className="relative flex items-center justify-between gap-2">
                                      <div className="relative flex-grow flex items-center">
                                        <input
                                          type="text"
                                          value={ep.subtitleUrl || ""}
                                          onChange={(e) =>
                                            handleEpisodeChange(
                                              sIdx,
                                              eIdx,
                                              "subtitleUrl",
                                              e.target.value,
                                            )
                                          }
                                          className={`${inputClass} pr-20`}
                                          placeholder="Subtitle URL"
                                        />
                                        <label
                                          className={`absolute right-2 bg-white/10 hover:bg-white/20 text-white px-2 py-1 rounded cursor-pointer text-[10px] uppercase font-bold transition-colors ${uploadingSubtitleFor === `${sIdx}-${eIdx}` ? "opacity-50 pointer-events-none" : ""}`}
                                        >
                                          {uploadingSubtitleFor === `${sIdx}-${eIdx}` ? (
                                            <Loader2 className="w-3 h-3 animate-spin inline mr-1" />
                                          ) : null}
                                          Upload
                                          <input
                                            type="file"
                                            accept=".srt,.vtt"
                                            className="hidden"
                                            onChange={(e) =>
                                              handleSubtitleUpload(e, (compressedText) => {
                                                handleEpisodeChange(
                                                  sIdx,
                                                  eIdx,
                                                  "subtitleUrl",
                                                  "",
                                                );
                                                handleEpisodeChange(
                                                  sIdx,
                                                  eIdx,
                                                  "subtitle_vtt",
                                                  compressedText,
                                                );
                                              }, `${sIdx}-${eIdx}`)
                                            }
                                            disabled={uploadingSubtitleFor === `${sIdx}-${eIdx}`}
                                          />
                                        </label>
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedEpisodeUrls((prev) => ({
                                          ...prev,
                                          [epKey]: !isUrlsOpen,
                                        }))
                                      }
                                      className="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                    >
                                      <span className={activeUrlCount > 0 ? "text-emerald-400" : "text-gray-400"}>
                                        {activeUrlCount}/6 URLs
                                      </span>
                                      {isUrlsOpen ? (
                                        <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveEpisode(sIdx, eIdx)}
                                      className="p-2 text-gray-500 hover:text-red-500 hover:bg-white/5 rounded-md transition-colors cursor-pointer"
                                      title="Remove Episode"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                {isUrlsOpen && (
                                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 pt-3 border-t border-white/5">
                                    <input
                                      type="text"
                                      value={ep.stillUrl || ""}
                                      onChange={(e) => handleEpisodeChange(sIdx, eIdx, "stillUrl", e.target.value)}
                                      className={`${inputClass} text-xs py-2 md:col-span-2`}
                                      placeholder="Episode Thumbnail URL (stillUrl)"
                                    />
                                    <input
                                      type="text"
                                      value={ep.duration || ""}
                                      onChange={(e) => handleEpisodeChange(sIdx, eIdx, "duration", e.target.value)}
                                      className={`${inputClass} text-xs py-2 md:col-span-2`}
                                      placeholder="Episode Duration (e.g. 45m)"
                                    />
                                    <input
                                      type="text"
                                      value={ep.players?.vidy || ""}
                                      onChange={(e) => handleEpisodeNestedChange(sIdx, eIdx, "players", "vidy", e.target.value)}
                                      onBlur={(e) => {
                                        const normalized = normalizeVidyEmbedInput(e.target.value);
                                        if (normalized !== e.target.value) {
                                          handleEpisodeNestedChange(sIdx, eIdx, "players", "vidy", normalized);
                                        }
                                      }}
                                      className={`${inputClass} text-xs py-2 border-red-500/30 md:col-span-2`}
                                      placeholder="Vidy Embed URL (e.g. https://vidy.st/tv/{tmdbId}/1/1)"
                                    />
                                    <input
                                      type="text"
                                      value={ep.players?.vidfast || ""}
                                      onChange={(e) => handleEpisodeNestedChange(sIdx, eIdx, "players", "vidfast", e.target.value)}
                                      onBlur={(e) => {
                                        const normalized = normalizeVidFastEmbedInput(e.target.value);
                                        if (normalized !== e.target.value) {
                                          handleEpisodeNestedChange(sIdx, eIdx, "players", "vidfast", normalized);
                                        }
                                      }}
                                      className={`${inputClass} text-xs py-2 border-red-500/30 md:col-span-2`}
                                      placeholder="VidFast Embed URL (e.g. https://vidfast.pro/tv/{tmdbId}/1/1)"
                                    />
                                    <textarea
                                      rows={2}
                                      value={ep.players?.embedmaster || ""}
                                      onChange={(e) => handleEpisodeNestedChange(sIdx, eIdx, "players", "embedmaster", e.target.value)}
                                      onBlur={(e) => {
                                        const normalized = normalizeEmbedMasterInput(e.target.value);
                                        if (normalized !== e.target.value) {
                                          handleEpisodeNestedChange(sIdx, eIdx, "players", "embedmaster", normalized);
                                        }
                                      }}
                                      className={`${inputClass} text-xs py-2 border-red-500/30 md:col-span-4 font-mono resize-y`}
                                      placeholder="EmbedMaster URL or full <iframe> code (e.g. https://embedmaster.link/tv/{tmdbId}/1/1?skin=onyx&welcome_page=off&autoplay=off)"
                                    />
                                    <textarea
                                      rows={2}
                                      value={ep.players?.vidsrc || ""}
                                      onChange={(e) => handleEpisodeNestedChange(sIdx, eIdx, "players", "vidsrc", e.target.value)}
                                      onBlur={(e) => {
                                        const normalized = normalizeVidSrcInput(e.target.value);
                                        if (normalized !== e.target.value) {
                                          handleEpisodeNestedChange(sIdx, eIdx, "players", "vidsrc", normalized);
                                        }
                                      }}
                                      className={`${inputClass} text-xs py-2 border-red-500/30 md:col-span-4 font-mono resize-y`}
                                      placeholder="VidSrc URL or full <iframe> code (e.g. https://vidsrc.sh/embed/tv/1399/1/1)"
                                    />
                                    <input
                                      type="text"
                                      value={ep.players?.vidaeasy || ""}
                                      onChange={(e) => handleEpisodeNestedChange(sIdx, eIdx, "players", "vidaeasy", e.target.value)}
                                      onBlur={(e) => {
                                        const normalized = normalizeVidaeasyInput(e.target.value);
                                        if (normalized !== e.target.value) {
                                          handleEpisodeNestedChange(sIdx, eIdx, "players", "vidaeasy", normalized);
                                        }
                                      }}
                                      className={`${inputClass} text-xs py-2 border-red-500/30 md:col-span-2`}
                                      placeholder="Vidaeasy Embed URL (e.g. https://videasy.xyz/embed/tv/{tmdb_id}/1/1)"
                                    />
                                    <input
                                      type="text"
                                      value={ep.players?.vidnest || ""}
                                      onChange={(e) => handleEpisodeNestedChange(sIdx, eIdx, "players", "vidnest", e.target.value)}
                                      onBlur={(e) => {
                                        const normalized = normalizeVidNestInput(e.target.value);
                                        if (normalized !== e.target.value) {
                                          handleEpisodeNestedChange(sIdx, eIdx, "players", "vidnest", normalized);
                                        }
                                      }}
                                      className={`${inputClass} text-xs py-2 border-red-500/30 md:col-span-2`}
                                      placeholder="VidNest Embed URL (e.g. https://vidnest.fun/tv/{tmdb_id}/1/1)"
                                    />
                                  </div>
                                )}
                              </div>
                            );})}
                          </div>
                        ) : (
                          <div className="text-sm text-gray-500 italic p-4 text-center border border-dashed border-white/10 rounded-lg">
                            No episodes added to this season yet.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );})}
                {seasons.length === 0 && (
                  <div className="text-center p-8 text-gray-500 font-medium border border-dashed border-white/10 rounded-xl">
                    No seasons created yet. Click &quot;TMDB Auto-fetch (+Seasons)&quot;, &quot;Fetch All Seasons &amp; Episodes&quot;, or &quot;Add Season&quot; to start.
                  </div>
                )}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

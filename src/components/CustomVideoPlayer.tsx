'use client';

import React, { useRef, useState, useEffect, useMemo, useCallback } from "react";
import {
  Play,
  Pause,
  Volume2,
  Volume1,
  VolumeX,
  Maximize,
  Minimize,
  Settings,
  SkipForward,
  ChevronLeft,
  Languages,
  Upload,
  RotateCcw,
  RotateCw,
  AlertCircle,
  Smartphone,
  SlidersHorizontal,
} from "lucide-react";
import Hls from "hls.js";
import { useSiteSettings } from "../supabase";

interface CustomVideoPlayerProps {
  videoUrl: string | null;
  videoUrls: string[];
  selectedVideoIndex: number;
  setSelectedVideoIndex: (idx: number) => void;
  subtitleUrl: string | null;
  localSubtitle: { url: string; label: string } | null;
  onSubtitleUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  isSeries: boolean;
  onNextEpisode?: () => void;
  onSkipIntro?: () => void;
  title?: string;
  onBack?: () => void;
  aspectRatio: "auto" | "16:9" | "21:9" | "4:3" | "stretch";
  setAspectRatio: (ar: "auto" | "16:9" | "21:9" | "4:3" | "stretch") => void;
  subtitleSize: "small" | "normal" | "large";
  setSubtitleSize: (sz: "small" | "normal" | "large") => void;
  subtitleColor: "white" | "yellow" | "cyan";
  setSubtitleColor: (col: "white" | "yellow" | "cyan") => void;
}

interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

interface HlsQualityLevel {
  index: number;
  label: string;
}

function formatTime(timeInSeconds: number): string {
  if (!Number.isFinite(timeInSeconds) || timeInSeconds < 0) return "0:00";
  const hrs = Math.floor(timeInSeconds / 3600);
  const mins = Math.floor((timeInSeconds % 3600) / 60);
  const secs = Math.floor(timeInSeconds % 60);
  const formattedSecs = secs < 10 ? `0${secs}` : `${secs}`;
  if (hrs > 0) {
    const formattedMins = mins < 10 ? `0${mins}` : `${mins}`;
    return `${hrs}:${formattedMins}:${formattedSecs}`;
  }
  return `${mins}:${formattedSecs}`;
}

function findActiveCueBinary(cues: SubtitleCue[], time: number): string {
  if (cues.length === 0) return "";
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (time < cue.start) {
      hi = mid - 1;
    } else if (time > cue.end) {
      lo = mid + 1;
    } else {
      return cue.text;
    }
  }
  return "";
}

function readStoredNumber(key: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export default function CustomVideoPlayer({
  videoUrl,
  videoUrls,
  selectedVideoIndex,
  setSelectedVideoIndex,
  subtitleUrl,
  localSubtitle,
  onSubtitleUpload,
  isSeries,
  onNextEpisode,
  title,
  onBack,
  aspectRatio,
  setAspectRatio,
  subtitleSize,
  setSubtitleSize,
  subtitleColor,
  setSubtitleColor,
}: CustomVideoPlayerProps) {
  const { settings } = useSiteSettings();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null);
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);

  // Direct DOM refs for 60fps scrubber/time/buffer updates with zero React re-renders
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const bufferedBarRef = useRef<HTMLDivElement | null>(null);
  const scrubberRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const durationTextRef = useRef<HTMLSpanElement | null>(null);
  const durationRef = useRef<number>(0);

  // States (only low-frequency UI state lives in React state)
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState(() => Math.min(1, Math.max(0, readStoredNumber("mz_player_vol", 1))));
  const [isMuted, setIsMuted] = useState(() => readStoredNumber("mz_player_muted", 0) === 1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [speed, setSpeed] = useState(() => readStoredNumber("mz_player_speed", 1));
  const [showSettings, setShowSettings] = useState(false);
  const [activeMenu, setActiveMenu] = useState<"main" | "quality" | "speed" | "subtitle" | "aspect">("main");

  const [hlsLevels, setHlsLevels] = useState<HlsQualityLevel[]>([]);
  const [selectedHlsLevel, setSelectedHlsLevel] = useState<number>(-1);

  const parsedCuesRef = useRef<SubtitleCue[]>([]);
  const lastSubtitleRef = useRef<string>("");
  const [activeSubtitle, setActiveSubtitle] = useState<string>("");

  const [skipVisual, setSkipVisual] = useState<{ type: "forward" | "backward"; visible: boolean }>({
    type: "forward",
    visible: false,
  });

  const hlsRef = useRef<Hls | null>(null);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; x: number }>({ time: 0, x: 0 });
  const touchHandledAtRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);

  const isPlayingRef = useRef(isPlaying);
  const showSettingsRef = useRef(showSettings);
  const isFullscreenRef = useRef(isFullscreen);
  const controlsVisibleRef = useRef(controlsVisible);
  const adDirectLinkRef = useRef(settings?.adDirectLink || "");

  isPlayingRef.current = isPlaying;
  showSettingsRef.current = showSettings;
  isFullscreenRef.current = isFullscreen;
  controlsVisibleRef.current = controlsVisible;
  adDirectLinkRef.current = settings?.adDirectLink || "";

  const trackingSubtitleTrack = useMemo(() => {
    return localSubtitle ? localSubtitle.url : subtitleUrl;
  }, [subtitleUrl, localSubtitle]);

  const updateProgressDom = useCallback((currentTimeVal: number, totalDuration: number) => {
    const safeDuration = totalDuration > 0 && Number.isFinite(totalDuration) ? totalDuration : 0;
    const ratio = safeDuration > 0 ? Math.min(1, Math.max(0, currentTimeVal / safeDuration)) : 0;

    if (progressBarRef.current) {
      progressBarRef.current.style.transform = `scaleX(${ratio})`;
    }
    if (scrubberRef.current) {
      if (safeDuration > 0) {
        scrubberRef.current.max = String(safeDuration);
      }
      scrubberRef.current.value = String(currentTimeVal);
    }
    if (timeTextRef.current) {
      timeTextRef.current.textContent = formatTime(currentTimeVal);
    }
  }, []);

  // Load and configure video source (VOD-tuned HLS.js + error recovery)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;

    setIsBuffering(true);
    setHasError(false);
    setIsPlaying(false);
    setHlsLevels([]);
    setSelectedHlsLevel(-1);
    durationRef.current = 0;
    updateProgressDom(0, 0);
    if (bufferedBarRef.current) {
      bufferedBarRef.current.style.transform = "scaleX(0)";
    }
    if (durationTextRef.current) {
      durationTextRef.current.textContent = "0:00";
    }

    video.removeAttribute("crossorigin");

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    let networkRetries = 0;
    let mediaRetries = 0;

    if (videoUrl.includes(".m3u8")) {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startLevel: -1,
          abrEwmaDefaultEstimate: 1_500_000,
          capLevelToPlayerSize: true,
          maxBufferLength: 15,
          maxMaxBufferLength: 30,
          backBufferLength: 20,
          fragLoadingMaxRetry: 4,
          manifestLoadingMaxRetry: 3,
        });
        hlsRef.current = hls;
        hls.loadSource(videoUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          if (Array.isArray(data?.levels) && data.levels.length > 1) {
            const levels: HlsQualityLevel[] = data.levels
              .map((lvl, idx) => ({
                index: idx,
                label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`,
              }))
              .sort((a, b) => parseInt(b.label, 10) - parseInt(a.label, 10));
            setHlsLevels(levels);
          }
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < 3) {
            networkRetries += 1;
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 3) {
            mediaRetries += 1;
            hls.recoverMediaError();
            return;
          }
          console.error("Fatal HLS error:", data);
          setHasError(true);
          setIsBuffering(false);
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = videoUrl;
        video.play().catch(() => {});
      } else {
        setHasError(true);
        setIsBuffering(false);
      }
    } else {
      video.load();
      video.play().catch(() => {});
    }

    video.volume = volume;
    video.muted = isMuted;
    video.playbackRate = speed;

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoUrl]);

  // Abortable subtitle parser (sorted cues for O(log n) lookup)
  useEffect(() => {
    parsedCuesRef.current = [];
    lastSubtitleRef.current = "";
    setActiveSubtitle("");

    if (!trackingSubtitleTrack) return;

    const controller = new AbortController();

    fetch(trackingSubtitleTrack, { signal: controller.signal })
      .then((res) => res.text())
      .then((text) => {
        if (controller.signal.aborted) return;
        const cues: SubtitleCue[] = [];
        const cleanText = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        const blocks = cleanText.split(/\n{2,}/);
        const timeRegex = /(?:(\d{2,}):)?(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(?:(\d{2,}):)?(\d{2}):(\d{2})[,.](\d{3})/;

        for (const block of blocks) {
          if (block.startsWith("WEBVTT")) continue;
          const lines = block.split("\n");
          let timeLineIndex = 0;
          while (lines[timeLineIndex] && !lines[timeLineIndex].includes("-->")) {
            timeLineIndex++;
          }
          const timeLine = lines[timeLineIndex];
          if (!timeLine) continue;

          const match = timeLine.match(timeRegex);
          if (match) {
            const getSecs = (h: string, m: string, s: string, ms: string) =>
              parseInt(h || "0", 10) * 3600 +
              parseInt(m, 10) * 60 +
              parseInt(s, 10) +
              parseInt(ms, 10) / 1000;
            const start = getSecs(match[1], match[2], match[3], match[4]);
            const end = getSecs(match[5], match[6], match[7], match[8]);
            const textContent = lines
              .slice(timeLineIndex + 1)
              .join("\n")
              .replace(/<[^>]+>/g, "")
              .trim();
            if (textContent) {
              cues.push({ start, end, text: textContent });
            }
          }
        }

        cues.sort((a, b) => a.start - b.start);
        parsedCuesRef.current = cues;
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("Failed to load or parse subtitles:", err);
        }
      });

    return () => controller.abort();
  }, [trackingSubtitleTrack, videoUrl]);

  // Volume synchronization + persistence
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = isMuted;
    }
    try {
      localStorage.setItem("mz_player_vol", String(volume));
      localStorage.setItem("mz_player_muted", isMuted ? "1" : "0");
    } catch {}
  }, [volume, isMuted]);

  // Speed synchronization + persistence
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    try {
      localStorage.setItem("mz_player_speed", String(speed));
    } catch {}
  }, [speed]);

  // Hide native text tracks so they don't double up with custom overlay
  useEffect(() => {
    if (videoRef.current?.textTracks) {
      for (let i = 0; i < videoRef.current.textTracks.length; i++) {
        videoRef.current.textTracks[i].mode = "hidden";
      }
    }
  }, [trackingSubtitleTrack]);

  // Schedule auto-hide controls without re-attaching listeners on every render
  const scheduleControlsHide = useCallback(() => {
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    setControlsVisible(true);
    if (isPlayingRef.current && !showSettingsRef.current && !isScrubbingRef.current) {
      hideControlsTimerRef.current = setTimeout(() => {
        if (isPlayingRef.current && !showSettingsRef.current && !isScrubbingRef.current) {
          setControlsVisible(false);
        }
      }, 3000);
    }
  }, []);

  useEffect(() => {
    if (!isPlaying || showSettings) {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
      setControlsVisible(true);
      return;
    }
    scheduleControlsHide();
    return () => {
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
      }
    };
  }, [isPlaying, showSettings, scheduleControlsHide]);

  // Close settings popover on outside pointer/touch click
  useEffect(() => {
    if (!showSettings) return;
    const handleOutsidePointer = (e: PointerEvent) => {
      const target = e.target as Node;
      const inButton = settingsButtonRef.current?.contains(target);
      const inMenu = settingsMenuRef.current?.contains(target);
      if (!inButton && !inMenu) {
        setShowSettings(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [showSettings]);

  // Document + iOS Safari video fullscreen listeners
  useEffect(() => {
    const handleFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    const handleWebkitBegin = () => setIsFullscreen(true);
    const handleWebkitEnd = () => setIsFullscreen(false);

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    const videoEl = videoRef.current;
    videoEl?.addEventListener("webkitbeginfullscreen", handleWebkitBegin);
    videoEl?.addEventListener("webkitendfullscreen", handleWebkitEnd);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      videoEl?.removeEventListener("webkitbeginfullscreen", handleWebkitBegin);
      videoEl?.removeEventListener("webkitendfullscreen", handleWebkitEnd);
    };
  }, [videoUrl]);

  const togglePlay = useCallback(() => {
    if (!isPlayingRef.current && adDirectLinkRef.current) {
      const newWin = window.open(adDirectLinkRef.current, "_blank");
      if (newWin) {
        newWin.blur();
        window.focus();
      }
    }

    const video = videoRef.current;
    if (!video) return;

    if (isPlayingRef.current) {
      video.pause();
      setIsPlaying(false);
    } else {
      video
        .play()
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setIsPlaying(false);
        });
    }
  }, []);

  const skip = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      if (!video) return;
      const nextTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + seconds));
      video.currentTime = nextTime;
      updateProgressDom(nextTime, durationRef.current || video.duration || 0);
    },
    [updateProgressDom]
  );

  const triggerSkipVisual = useCallback(
    (seconds: number) => {
      skip(seconds);
      setSkipVisual({ type: seconds >= 0 ? "forward" : "backward", visible: true });
      if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
      skipTimerRef.current = setTimeout(() => {
        setSkipVisual((prev) => ({ ...prev, visible: false }));
      }, 550);
    },
    [skip]
  );

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    const video = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
    }) | null;
    const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };
    if (!container) return;

    if (!isFullscreenRef.current) {
      try {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
        } else if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
        } else if (video?.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
      } catch {
        video?.webkitEnterFullscreen?.();
      }
    } else {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (video?.webkitExitFullscreen) {
          video.webkitExitFullscreen();
        }
      } catch {
        // Ignore exit fullscreen error
      }
    }
  }, []);

  // Stable single-registration keyboard shortcuts listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
        if (activeTag === "INPUT" && (document.activeElement as HTMLInputElement).type === "range") {
          // Allow space/f/m even when scrubber is focused
        } else {
          return;
        }
      }

      if (!videoRef.current) return;

      switch (e.key.toLowerCase()) {
        case " ":
        case "k":
          e.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
        case "j":
          e.preventDefault();
          skip(-10);
          scheduleControlsHide();
          break;
        case "arrowright":
        case "l":
          e.preventDefault();
          skip(10);
          scheduleControlsHide();
          break;
        case "arrowup":
          e.preventDefault();
          setVolume((v) => Math.min(1, Number((v + 0.1).toFixed(2))));
          setIsMuted(false);
          scheduleControlsHide();
          break;
        case "arrowdown":
          e.preventDefault();
          setVolume((v) => Math.max(0, Number((v - 0.1).toFixed(2))));
          scheduleControlsHide();
          break;
        case "f":
          e.preventDefault();
          toggleFullscreen();
          break;
        case "m":
          e.preventDefault();
          setIsMuted((m) => !m);
          break;
        case "escape":
          if (showSettingsRef.current) {
            setShowSettings(false);
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [togglePlay, skip, toggleFullscreen, scheduleControlsHide]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (skipTimerRef.current) clearTimeout(skipTimerRef.current);
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const handleVideoAreaTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (!target.closest(".play-controls-zone") || target.closest("[data-player-ui]")) {
      return;
    }

    const touch = e.changedTouches?.[0];
    if (!touch) return;
    touchHandledAtRef.current = Date.now();

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const now = Date.now();
    const tapXPercent = (touch.clientX - rect.left) / rect.width;
    const isDoubleTap = now - lastTapRef.current.time < 280;

    if (isDoubleTap) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { time: 0, x: 0 };

      if (tapXPercent > 0.55) {
        triggerSkipVisual(10);
      } else if (tapXPercent < 0.45) {
        triggerSkipVisual(-10);
      } else {
        togglePlay();
        scheduleControlsHide();
      }
      return;
    }

    lastTapRef.current = { time: now, x: touch.clientX };
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      if (showSettingsRef.current) {
        setShowSettings(false);
        return;
      }
      if (controlsVisibleRef.current && isPlayingRef.current) {
        if (hideControlsTimerRef.current) {
          clearTimeout(hideControlsTimerRef.current);
          hideControlsTimerRef.current = null;
        }
        setControlsVisible(false);
      } else {
        scheduleControlsHide();
      }
    }, 240);
  };

  const handleVideoAreaClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Skip synthetic click fired right after touch gesture
    if (Date.now() - touchHandledAtRef.current < 550) return;
    const target = e.target as HTMLElement;
    if (target.closest(".play-controls-zone")) {
      if (showSettingsRef.current) {
        setShowSettings(false);
        return;
      }
      togglePlay();
      scheduleControlsHide();
    }
  };

  const handleVideoAreaDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - touchHandledAtRef.current < 550) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const clickXPercent = (e.clientX - rect.left) / rect.width;
    triggerSkipVisual(clickXPercent > 0.5 ? 10 : -10);
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    if (!video) return;
    const newTime = parseFloat(e.target.value);
    video.currentTime = newTime;
    updateProgressDom(newTime, durationRef.current || video.duration || 0);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVolume = parseFloat(e.target.value);
    setVolume(newVolume);
    if (newVolume > 0) {
      setIsMuted(false);
    }
  };

  const toggleMute = () => {
    setIsMuted((prev) => !prev);
  };

  const toggleOrientation = async () => {
    try {
      const container = containerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
      const isPortrait =
        typeof window !== "undefined"
          ? screen.orientation?.type?.startsWith("portrait") ?? window.innerHeight > window.innerWidth
          : true;

      if (isPortrait) {
        if (!isFullscreenRef.current && container) {
          if (container.requestFullscreen) {
            await container.requestFullscreen().catch(() => {});
          } else if (container.webkitRequestFullscreen) {
            await container.webkitRequestFullscreen().catch(() => {});
          }
        }
        if (typeof screen !== "undefined" && screen.orientation && (screen.orientation as any).lock) {
          await (screen.orientation as any).lock("landscape");
        }
      } else {
        if (typeof screen !== "undefined" && screen.orientation && (screen.orientation as any).unlock) {
          (screen.orientation as any).unlock();
        }
        if (isFullscreenRef.current && document.exitFullscreen) {
          await document.exitFullscreen().catch(() => {});
        }
      }
    } catch {
      // Orientation lock unsupported on some browsers (e.g. iOS Safari)
    }
  };

  const handleReload = () => {
    setHasError(false);
    setIsBuffering(true);
    const video = videoRef.current;
    if (hlsRef.current && videoUrl?.includes(".m3u8")) {
      hlsRef.current.loadSource(videoUrl);
      hlsRef.current.startLoad();
      video?.play().catch(() => {});
      return;
    }
    if (video) {
      video.load();
      video.play().catch(() => {});
    }
  };

  const handleVideoEnded = () => {
    setIsPlaying(false);
    if (onNextEpisode) {
      onNextEpisode();
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const time = video.currentTime;
    const total = durationRef.current || video.duration || 0;
    updateProgressDom(time, total);

    const cues = parsedCuesRef.current;
    if (cues.length > 0) {
      const nextSub = findActiveCueBinary(cues, time);
      if (nextSub !== lastSubtitleRef.current) {
        lastSubtitleRef.current = nextSub;
        setActiveSubtitle(nextSub);
      }
    } else if (lastSubtitleRef.current !== "") {
      lastSubtitleRef.current = "";
      setActiveSubtitle("");
    }
  };

  const handleDurationChange = () => {
    const video = videoRef.current;
    if (!video) return;
    const dur = video.duration;
    if (Number.isFinite(dur) && dur > 0) {
      durationRef.current = dur;
      if (durationTextRef.current) {
        durationTextRef.current.textContent = formatTime(dur);
      }
      if (scrubberRef.current) {
        scrubberRef.current.max = String(dur);
      }
    }
  };

  const handleProgress = () => {
    const video = videoRef.current;
    if (!video || video.buffered.length === 0) return;
    const dur = durationRef.current || video.duration || 1;
    const bufferedVal = video.buffered.end(video.buffered.length - 1);
    const ratio = Math.min(1, Math.max(0, bufferedVal / dur));
    if (bufferedBarRef.current) {
      bufferedBarRef.current.style.transform = `scaleX(${ratio})`;
    }
  };

  const handleSelectHlsLevel = (levelIdx: number) => {
    setSelectedHlsLevel(levelIdx);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIdx;
    }
    setActiveMenu("main");
  };

  const activeQualityLabel =
    selectedHlsLevel === -1
      ? "Auto"
      : hlsLevels.find((l) => l.index === selectedHlsLevel)?.label || "Auto";

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onMouseMove={scheduleControlsHide}
      className="relative flex items-center justify-center bg-black overflow-hidden w-full h-full select-none text-white font-sans group transform-gpu"
      style={{
        aspectRatio: aspectRatio === "auto" || aspectRatio === "stretch" ? "16/9" : aspectRatio.replace(":", "/"),
      }}
    >
      <style>{`
        video::cue {
          font-size: ${subtitleSize === "small" ? "14px" : subtitleSize === "large" ? "28px" : "18px"} !important;
          color: ${subtitleColor === "yellow" ? "#ffff00" : subtitleColor === "cyan" ? "#00ffff" : "#ffffff"} !important;
          background: transparent !important;
          background-color: transparent !important;
          text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.9), 0px 0px 8px rgba(0, 0, 0, 0.8) !important;
        }
        .timeline-slider::-webkit-slider-runnable-track {
          background: transparent;
        }
        .timeline-slider::-moz-range-track {
          background: transparent;
        }
        .timeline-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #dc2626;
          cursor: pointer;
          transition: transform 0.1s ease;
          border: 2px solid white;
        }
        .timeline-slider::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #dc2626;
          cursor: pointer;
          transition: transform 0.1s ease;
          border: 2px solid white;
        }
        @media (pointer: coarse) {
          .timeline-slider::-webkit-slider-thumb {
            width: 18px;
            height: 18px;
          }
          .timeline-slider::-moz-range-thumb {
            width: 18px;
            height: 18px;
          }
        }
        .group:hover .timeline-slider::-webkit-slider-thumb {
          transform: scale(1.2);
        }
        .group:hover .timeline-slider::-moz-range-thumb {
          transform: scale(1.2);
        }
      `}</style>

      <video
        ref={videoRef}
        key={videoUrl || "empty"}
        className="w-full h-full pointer-events-none transform-gpu"
        onContextMenu={(e) => e.preventDefault()}
        controlsList="nodownload noremoteplayback"
        disablePictureInPicture
        preload="auto"
        style={{
          objectFit: aspectRatio === "stretch" ? "fill" : "contain",
        }}
        onTimeUpdate={handleTimeUpdate}
        onDurationChange={handleDurationChange}
        onProgress={handleProgress}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onSeeking={() => setIsBuffering(true)}
        onSeeked={() => setIsBuffering(false)}
        onPause={() => setIsPlaying(false)}
        onCanPlay={() => setIsBuffering(false)}
        onLoadStart={() => {
          setIsBuffering(true);
          setHasError(false);
        }}
        onError={() => {
          setHasError(true);
          setIsBuffering(false);
        }}
        onEnded={handleVideoEnded}
        playsInline
      >
        {videoUrl && !videoUrl.includes(".m3u8") && <source src={videoUrl} type="video/mp4" />}
        {trackingSubtitleTrack && (
          <track
            label="English"
            kind="subtitles"
            srcLang="en"
            src={trackingSubtitleTrack}
            default
          />
        )}
      </video>

      <div
        className="absolute inset-0 z-10 play-controls-zone cursor-pointer"
        onClick={handleVideoAreaClick}
        onDoubleClick={handleVideoAreaDoubleClick}
        onTouchEnd={handleVideoAreaTouchEnd}
      />

      {/* Mobile Touch Center Controls (-10s / Play-Pause / +10s) */}
      {!hasError && !isBuffering && !showSettings && (
        <div
          className={`md:hidden absolute inset-0 z-20 flex items-center justify-center gap-7 sm:gap-10 pointer-events-none transition-opacity duration-200 ${
            controlsVisible || !isPlaying ? "opacity-100" : "opacity-0"
          }`}
        >
          <button
            type="button"
            data-player-ui="true"
            onClick={(e) => {
              e.stopPropagation();
              triggerSkipVisual(-10);
              scheduleControlsHide();
            }}
            aria-label="Rewind 10 seconds"
            className={`w-12 h-12 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex flex-col items-center justify-center text-white active:scale-90 transition-transform cursor-pointer ${
              controlsVisible || !isPlaying ? "pointer-events-auto" : "pointer-events-none"
            }`}
          >
            <RotateCcw className="w-5 h-5" />
            <span className="text-[9px] font-bold leading-none mt-0.5">-10s</span>
          </button>

          <button
            type="button"
            data-player-ui="true"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
              scheduleControlsHide();
            }}
            aria-label={isPlaying ? "Pause" : "Play"}
            className={`w-14 h-14 rounded-full bg-red-600/90 hover:bg-red-600 shadow-[0_0_24px_rgba(220,38,38,0.45)] flex items-center justify-center text-white active:scale-90 transition-transform cursor-pointer ${
              controlsVisible || !isPlaying ? "pointer-events-auto" : "pointer-events-none"
            }`}
          >
            {isPlaying ? <Pause className="w-7 h-7 fill-white" /> : <Play className="w-7 h-7 fill-white ml-0.5" />}
          </button>

          <button
            type="button"
            data-player-ui="true"
            onClick={(e) => {
              e.stopPropagation();
              triggerSkipVisual(10);
              scheduleControlsHide();
            }}
            aria-label="Forward 10 seconds"
            className={`w-12 h-12 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex flex-col items-center justify-center text-white active:scale-90 transition-transform cursor-pointer ${
              controlsVisible || !isPlaying ? "pointer-events-auto" : "pointer-events-none"
            }`}
          >
            <RotateCw className="w-5 h-5" />
            <span className="text-[9px] font-bold leading-none mt-0.5">+10s</span>
          </button>
        </div>
      )}

      {isBuffering && !hasError && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 z-20 pointer-events-none">
          <div className="flex flex-col items-center text-center p-4">
            <div className="w-10 h-10 sm:w-16 sm:h-16 border-[4px] sm:border-[5px] border-zinc-800 border-r-red-600 border-b-red-600 border-l-red-900 rounded-full animate-spin mb-2 sm:mb-5" />
            <h3 className="text-[11px] sm:text-base font-bold tracking-[0.14em] text-zinc-200 uppercase">
              Loading Stream...
            </h3>
          </div>
        </div>
      )}

      {activeSubtitle && (
        <div
          className={`absolute inset-x-0 w-full flex justify-center px-3 sm:px-8 z-20 pointer-events-none transition-all duration-200 ${
            controlsVisible
              ? isFullscreen
                ? "bottom-24 sm:bottom-28"
                : "bottom-16 sm:bottom-24"
              : isFullscreen
                ? "bottom-10 sm:bottom-14"
                : "bottom-3 sm:bottom-10"
          }`}
        >
          <div
            className={`text-center font-bold px-2 sm:px-4 leading-snug ${
              subtitleSize === "small"
                ? "text-xs sm:text-sm"
                : subtitleSize === "large"
                  ? "text-base sm:text-2xl md:text-3xl"
                  : "text-sm sm:text-lg md:text-xl"
            } ${
              subtitleColor === "yellow"
                ? "text-yellow-300"
                : subtitleColor === "cyan"
                  ? "text-cyan-300"
                  : "text-white"
            }`}
            style={{
              textShadow: "2px 2px 4px rgba(0,0,0,0.95), 0px 0px 8px rgba(0,0,0,0.9)",
            }}
          >
            {activeSubtitle.split("\n").map((line, i) => (
              <p key={i} className="m-0 leading-tight">
                {line}
              </p>
            ))}
          </div>
        </div>
      )}

      {skipVisual.visible && (
        <div
          className={`absolute inset-y-0 w-1/3 flex items-center justify-center z-20 pointer-events-none transition-opacity duration-200 bg-white/10 ${
            skipVisual.type === "forward" ? "right-0 rounded-l-full" : "left-0 rounded-r-full"
          }`}
        >
          <div className="flex flex-col items-center gap-1.5 sm:gap-2 text-white">
            <span className="p-2.5 sm:p-3 bg-black/65 rounded-full">
              {skipVisual.type === "forward" ? (
                <RotateCw className="w-6 h-6 sm:w-8 sm:h-8 text-red-500" />
              ) : (
                <RotateCcw className="w-6 h-6 sm:w-8 sm:h-8 text-red-500" />
              )}
            </span>
            <span className="font-extrabold text-xs sm:text-sm drop-shadow-lg tracking-wider">
              {skipVisual.type === "forward" ? "+10s" : "-10s"}
            </span>
          </div>
        </div>
      )}

      {hasError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 p-4 sm:p-6 text-center z-30">
          <div className="p-3 sm:p-4 bg-red-600/10 border border-red-600/30 rounded-full text-red-600 mb-3 sm:mb-4">
            <AlertCircle className="w-8 h-8 sm:w-12 sm:h-12" />
          </div>
          <h3 className="text-white text-base sm:text-xl font-black mb-1.5 sm:mb-2 tracking-wide">
            Stream Unavailable
          </h3>
          <p className="text-zinc-400 max-w-md text-xs sm:text-sm mb-4 sm:mb-6 leading-relaxed">
            The video source could not be loaded right now. Try reloading or switching to another server below.
          </p>
          <button
            onClick={handleReload}
            className="flex items-center gap-2 px-5 py-2.5 min-h-[42px] bg-red-600 hover:bg-red-700 font-bold rounded-lg text-white text-xs sm:text-sm transition-all shadow-[0_0_20px_rgba(220,38,38,0.3)] active:scale-95 cursor-pointer"
          >
            <RotateCw className="w-4 h-4" /> Try Reloading Video
          </button>
        </div>
      )}

      {/* Top Title Overlay */}
      <div
        className={`absolute top-0 inset-x-0 bg-gradient-to-b from-black/90 via-black/45 to-transparent px-2.5 py-2 sm:p-5 pb-6 sm:pb-12 z-20 transition-all duration-200 flex items-center justify-between gap-2 pointer-events-none ${
          controlsVisible ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-4"
        }`}
      >
        <div className="flex items-center gap-2 sm:gap-4 pointer-events-auto min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-black/65 hover:bg-black/95 flex items-center justify-center border border-zinc-800 transition-colors cursor-pointer shrink-0"
              aria-label="Back"
            >
              <ChevronLeft className="w-5 h-5 text-zinc-200" />
            </button>
          )}
          {title && (
            <div className="flex flex-col overflow-hidden min-w-0">
              <span className="text-[9px] sm:text-xs uppercase font-extrabold tracking-widest text-red-500 drop-shadow-md leading-tight">
                Now Streaming
              </span>
              <h2 className="text-xs sm:text-lg font-bold text-white drop-shadow-lg truncate pr-2">
                {title}
              </h2>
            </div>
          )}
        </div>

        {isSeries && onNextEpisode && (
          <button
            type="button"
            onClick={onNextEpisode}
            className="sm:hidden pointer-events-auto shrink-0 inline-flex items-center gap-1 bg-white/95 hover:bg-white text-black px-2.5 py-1.5 min-h-[34px] rounded-md font-extrabold text-[11px] transition-all active:scale-95 cursor-pointer shadow"
          >
            Next <SkipForward className="w-3 h-3 fill-black inline" />
          </button>
        )}
      </div>

      {/* Scrollable Settings Popover anchored to Player Container (prevents clipping on short mobile 16:9 frames) */}
      {showSettings && (
        <div
          ref={settingsMenuRef}
          data-player-ui="true"
          className="absolute right-2 sm:right-4 bottom-14 sm:bottom-20 w-[min(256px,calc(100%-1rem))] max-h-[calc(100%-68px)] sm:max-h-[300px] overflow-y-auto overscroll-contain touch-pan-y bg-zinc-950/95 backdrop-blur-md border border-zinc-800/90 rounded-xl p-2.5 shadow-2xl z-40 flex flex-col gap-1"
        >
          {activeMenu === "main" && (
            <>
              <div className="text-zinc-500 text-[10px] tracking-widest font-black uppercase px-2 mb-1">
                Playback Tuning
              </div>
              {hlsLevels.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActiveMenu("quality")}
                  className="flex items-center justify-between w-full text-left text-xs font-bold text-zinc-200 hover:bg-white/10 rounded-lg px-2.5 py-2.5 min-h-[40px] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-zinc-400" /> Quality
                  </span>
                  <span className="text-[10px] bg-red-600/20 text-red-400 px-1.5 py-0.5 rounded">
                    {activeQualityLabel}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveMenu("subtitle")}
                className="flex items-center justify-between w-full text-left text-xs font-bold text-zinc-200 hover:bg-white/10 rounded-lg px-2.5 py-2.5 min-h-[40px] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Languages className="w-4 h-4 text-zinc-400" /> Subtitle Settings
                </span>
                <span className="text-[10px] text-zinc-500 uppercase">
                  {subtitleSize} / {subtitleColor}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveMenu("speed")}
                className="flex items-center justify-between w-full text-left text-xs font-bold text-zinc-200 hover:bg-white/10 rounded-lg px-2.5 py-2.5 min-h-[40px] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-zinc-400" /> Speed Rate
                </span>
                <span className="text-[10px] bg-red-600/20 text-red-400 px-1.5 py-0.5 rounded">
                  {speed}x
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveMenu("aspect")}
                className="flex items-center justify-between w-full text-left text-xs font-bold text-zinc-200 hover:bg-white/10 rounded-lg px-2.5 py-2.5 min-h-[40px] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Maximize className="w-4 h-4 text-zinc-400" /> Aspect Ratio
                </span>
                <span className="text-[10px] text-zinc-500 uppercase">{aspectRatio}</span>
              </button>
              <div className="border-t border-zinc-900/60 my-1" />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 w-full text-left text-xs font-bold text-[#dc2626] hover:bg-[#dc2626]/10 rounded-lg px-2.5 py-2.5 min-h-[40px] transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#dc2626]" /> Upload Subtitle (.vtt)
              </button>
            </>
          )}

          {activeMenu === "quality" && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-zinc-500 text-[10px] tracking-widest font-black uppercase">
                  Stream Quality
                </span>
                <button
                  type="button"
                  onClick={() => setActiveMenu("main")}
                  className="text-xs text-red-500 font-bold hover:underline cursor-pointer px-2 py-1"
                >
                  Back
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleSelectHlsLevel(-1)}
                className={`text-xs font-bold py-2 px-2.5 rounded-lg text-left transition-colors cursor-pointer min-h-[38px] ${
                  selectedHlsLevel === -1
                    ? "bg-red-600 text-white"
                    : "bg-zinc-900 text-zinc-300 hover:text-white"
                }`}
              >
                Auto (Adaptive)
              </button>
              {hlsLevels.map((lvl) => (
                <button
                  type="button"
                  key={lvl.index}
                  onClick={() => handleSelectHlsLevel(lvl.index)}
                  className={`text-xs font-bold py-2 px-2.5 rounded-lg text-left transition-colors cursor-pointer min-h-[38px] ${
                    selectedHlsLevel === lvl.index
                      ? "bg-red-600 text-white"
                      : "bg-zinc-900 text-zinc-300 hover:text-white"
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          )}

          {activeMenu === "subtitle" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1 mb-0.5">
                <span className="text-zinc-500 text-[10px] tracking-widest font-black uppercase">
                  Subtitles Style
                </span>
                <button
                  type="button"
                  onClick={() => setActiveMenu("main")}
                  className="text-xs text-red-500 font-bold hover:underline cursor-pointer px-2 py-1"
                >
                  Back
                </button>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-zinc-500 font-bold px-1 uppercase">Font Size</span>
                <div className="grid grid-cols-3 gap-1 bg-zinc-900 p-1 rounded-lg">
                  {(["small", "normal", "large"] as const).map((sz) => (
                    <button
                      type="button"
                      key={sz}
                      onClick={() => setSubtitleSize(sz)}
                      className={`text-[10px] font-black capitalize py-1.5 rounded transition-colors cursor-pointer min-h-[32px] ${
                        subtitleSize === sz
                          ? "bg-red-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-zinc-500 font-bold px-1 uppercase">Font Color</span>
                <div className="grid grid-cols-3 gap-1 bg-zinc-900 p-1 rounded-lg">
                  {(["white", "yellow", "cyan"] as const).map((col) => (
                    <button
                      type="button"
                      key={col}
                      onClick={() => setSubtitleColor(col)}
                      className={`text-[10px] font-black capitalize py-1.5 rounded transition-colors cursor-pointer min-h-[32px] ${
                        subtitleColor === col
                          ? "bg-red-600 text-white"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {col}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeMenu === "speed" && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-zinc-500 text-[10px] tracking-widest font-black uppercase">
                  Playback Speed
                </span>
                <button
                  type="button"
                  onClick={() => setActiveMenu("main")}
                  className="text-xs text-red-500 font-bold hover:underline cursor-pointer px-2 py-1"
                >
                  Back
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1 p-1">
                {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => (
                  <button
                    type="button"
                    key={s}
                    onClick={() => {
                      setSpeed(s);
                      setActiveMenu("main");
                    }}
                    className={`text-xs font-black py-2 rounded-lg transition-colors cursor-pointer min-h-[36px] ${
                      speed === s
                        ? "bg-red-600 text-white"
                        : "bg-zinc-900 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeMenu === "aspect" && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-zinc-500 text-[10px] tracking-widest font-black uppercase">
                  Aspect Ratio
                </span>
                <button
                  type="button"
                  onClick={() => setActiveMenu("main")}
                  className="text-xs text-red-500 font-bold hover:underline cursor-pointer px-2 py-1"
                >
                  Back
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 p-1">
                {(["auto", "16:9", "21:9", "4:3", "stretch"] as const).map((ar) => (
                  <button
                    type="button"
                    key={ar}
                    onClick={() => {
                      setAspectRatio(ar);
                      setActiveMenu("main");
                    }}
                    className={`text-xs font-bold py-2 rounded-lg transition-colors uppercase cursor-pointer min-h-[36px] ${
                      aspectRatio === ar
                        ? "bg-red-600 text-white"
                        : "bg-zinc-900 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {ar}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lower Controls Bar */}
      <div
        data-player-ui="true"
        className={`absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/95 via-black/85 to-transparent px-2.5 sm:px-4 pt-3 pb-1.5 sm:py-4 sm:pb-5 z-20 transition-all duration-200 flex flex-col gap-1 sm:gap-2.5 pointer-events-auto ${
          controlsVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"
        }`}
      >
        {/* GPU-composited Progress Timeline with generous mobile touch hit-area */}
        <div className="flex flex-col justify-center w-full relative py-2 -my-1.5 touch-none">
          <div className="relative w-full h-1.5 sm:h-2 rounded bg-white/25 select-none overflow-hidden cursor-pointer group/timeline">
            <div
              ref={bufferedBarRef}
              className="absolute inset-0 bg-white/20 origin-left will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
            <div
              ref={progressBarRef}
              className="absolute inset-0 bg-red-600 origin-left will-change-transform"
              style={{ transform: "scaleX(0)" }}
            />
          </div>
          <input
            ref={scrubberRef}
            type="range"
            min="0"
            max="100"
            step="0.25"
            defaultValue="0"
            onChange={handleSeekChange}
            onPointerDown={() => {
              isScrubbingRef.current = true;
              if (hideControlsTimerRef.current) {
                clearTimeout(hideControlsTimerRef.current);
                hideControlsTimerRef.current = null;
              }
            }}
            onPointerUp={() => {
              isScrubbingRef.current = false;
              scheduleControlsHide();
            }}
            onTouchStart={() => {
              isScrubbingRef.current = true;
              if (hideControlsTimerRef.current) {
                clearTimeout(hideControlsTimerRef.current);
                hideControlsTimerRef.current = null;
              }
            }}
            onTouchEnd={() => {
              isScrubbingRef.current = false;
              scheduleControlsHide();
            }}
            onTouchCancel={() => {
              isScrubbingRef.current = false;
              scheduleControlsHide();
            }}
            aria-label="Seek video"
            className="timeline-slider absolute inset-y-0 left-0 w-full h-full opacity-1 appearance-none cursor-pointer bg-transparent focus:outline-none touch-none"
            style={{ zIndex: 12 }}
          />
        </div>

        {/* Action Controls */}
        <div className="flex items-center justify-between gap-1 sm:gap-3" style={{ zIndex: 15 }}>
          <div className="flex items-center gap-1 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={togglePlay}
              className="min-w-[38px] min-h-[38px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center text-white hover:text-red-500 transition-colors focus:outline-none cursor-pointer"
              title={isPlaying ? "Pause (Space)" : "Play (Space)"}
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? <Pause className="fill-white w-5 h-5 sm:w-6 sm:h-6" /> : <Play className="fill-white w-5 h-5 sm:w-6 sm:h-6" />}
            </button>

            <button
              type="button"
              onClick={() => skip(-10)}
              className="min-w-[36px] min-h-[36px] items-center justify-center text-zinc-300 hover:text-white transition-colors focus:outline-none cursor-pointer hidden sm:flex"
              title="Rewind 10s (J / Left)"
              aria-label="Rewind 10 seconds"
            >
              <RotateCcw className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => skip(10)}
              className="min-w-[36px] min-h-[36px] items-center justify-center text-zinc-300 hover:text-white transition-colors focus:outline-none cursor-pointer hidden sm:flex"
              title="Fast Forward 10s (L / Right)"
              aria-label="Fast forward 10 seconds"
            >
              <RotateCw className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-1.5 group/volume">
              <button
                type="button"
                onClick={toggleMute}
                className="min-w-[38px] min-h-[38px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors focus:outline-none cursor-pointer"
                title="Mute/Unmute (M)"
                aria-label={isMuted ? "Unmute" : "Mute"}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-5 h-5" />
                ) : volume < 0.5 ? (
                  <Volume1 className="w-5 h-5" />
                ) : (
                  <Volume2 className="w-5 h-5" />
                )}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={isMuted ? 0 : volume}
                onChange={handleVolumeChange}
                aria-label="Volume"
                className="hidden sm:block w-0 overflow-hidden opacity-0 group-hover/volume:w-20 group-hover/volume:opacity-100 transition-all duration-200 h-1 accent-red-600 bg-zinc-600 rounded cursor-pointer"
              />
            </div>

            <div className="text-[11px] sm:text-xs font-semibold text-zinc-400 font-mono tabular-nums tracking-tight sm:tracking-wider whitespace-nowrap">
              <span ref={timeTextRef} className="text-zinc-200">
                0:00
              </span>
              {" / "}
              <span ref={durationTextRef}>0:00</span>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            {isSeries && onNextEpisode && (
              <button
                type="button"
                onClick={onNextEpisode}
                className="hidden sm:inline-flex items-center gap-1 bg-white hover:bg-zinc-200 text-black px-3 py-1.5 rounded font-extrabold text-xs transition-all active:scale-95 cursor-pointer"
              >
                Next <SkipForward className="w-3 h-3 fill-black inline" />
              </button>
            )}

            {videoUrls.length > 1 && (
              <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 min-h-[34px]">
                <span className="text-[10px] uppercase font-bold text-zinc-400 hidden sm:inline">Source:</span>
                <select
                  aria-label="Select video source"
                  value={selectedVideoIndex}
                  onChange={(e) => setSelectedVideoIndex(parseInt(e.target.value, 10))}
                  className="bg-zinc-900 text-white font-extrabold text-xs focus:outline-none appearance-none px-0.5 select-none cursor-pointer"
                >
                  {videoUrls.map((_, idx) => (
                    <option key={idx} value={idx}>
                      #{idx + 1}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              ref={settingsButtonRef}
              type="button"
              onClick={() => {
                setShowSettings((prev) => !prev);
                setActiveMenu("main");
              }}
              className={`min-w-[38px] min-h-[38px] sm:min-w-[36px] sm:min-h-[36px] rounded-full transition-all duration-200 focus:outline-none cursor-pointer flex items-center justify-center ${
                showSettings
                  ? "bg-red-600/20 text-red-500 rotate-90 shadow-[0_0_15px_rgba(220,38,38,0.4)]"
                  : "text-zinc-300 hover:bg-white/15 hover:text-white"
              }`}
              title="Player Settings"
              aria-label="Player Settings"
            >
              <Settings className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={toggleOrientation}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors focus:outline-none cursor-pointer md:hidden"
              title="Rotate Screen"
              aria-label="Rotate Screen"
            >
              <Smartphone className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="min-w-[38px] min-h-[38px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center text-zinc-300 hover:text-white transition-colors focus:outline-none cursor-pointer"
              title="Toggle Fullscreen (F)"
              aria-label="Toggle Fullscreen"
            >
              {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      <input
        type="file"
        ref={fileInputRef}
        onChange={onSubtitleUpload}
        accept=".srt,.vtt"
        className="hidden"
      />
    </div>
  );
}

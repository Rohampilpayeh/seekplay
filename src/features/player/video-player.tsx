import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Captions,
  Check,
  Download,
  Gauge,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  MessageSquare,
  MoreHorizontal,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  SlidersHorizontal,
  Volume1,
  Volume2,
  VolumeX,
  Camera,
  Film,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { toast } from "sonner";
import { Slider } from "@/components/ui/slider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Badge, Spinner } from "@/components/ui/primitives";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform, onDownloadProgress } from "@/services/bridge";
import {
  activeCue,
  autoChapters,
  bitmapSubtitleFormat,
  parseChapters,
  parseSubtitles,
  type Chapter,
  type SubtitleCue,
} from "@/features/player/subtitles";
import { useBitmapSubtitles } from "@/features/player/bitmap-subtitles";
import { baseName, clamp, cn, fileExtension, formatDuration } from "@/lib/utils";
import type { DownloadEvent, PlaybackState, StreamSource } from "@/types";

export interface VideoPlayerProps {
  src: string | null;
  title: string;
  subtitlePaths: string[];
  /** Local source used for embedded subtitles and a canvas-independent screenshot fallback. */
  mediaPath?: string | null;
  syncMode: "solo" | "host" | "guest";
  playback?: PlaybackState | null;
  canControl: boolean;
  fallbackDurationSec?: number | null;
  startAtMs?: number;
  chatOpen?: boolean;
  unreadCount?: number;
  /** Alternative renditions of the same title. */
  sources?: StreamSource[];
  onToggleChat?: () => void;
  onCommand?: (
    action: "play" | "pause" | "seek" | "rate",
    positionMs: number,
    rate: number,
  ) => void;
  onProgress?: (positionMs: number, durationMs: number) => void;
  onEnded?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const ASPECTS = [
  { value: "auto", label: "Auto" },
  { value: "16:9", label: "16:9" },
  { value: "4:3", label: "4:3" },
  { value: "21:9", label: "21:9" },
  { value: "fit", label: "Fit" },
  { value: "fill", label: "Fill" },
  { value: "stretch", label: "Stretch" },
];
const SUBTITLE_COLORS = ["#F4F5F7", "#FFD866", "#7DE2D1", "#FF9EB5", "#C7B9FF"];
const SUBTITLE_POSITIONS = [
  { value: "bottom", label: "Bottom" },
  { value: "top", label: "Top" },
] as const;

export function VideoPlayer({
  src,
  title,
  subtitlePaths,
  mediaPath,
  syncMode,
  playback,
  canControl,
  fallbackDurationSec,
  startAtMs,
  chatOpen,
  unreadCount = 0,
  sources,
  onToggleChat,
  onCommand,
  onProgress,
  onEnded,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bitmapCanvasRef = useRef<HTMLCanvasElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const keepControlsVisible = useRef(false);
  const menuOpen = useRef(false);
  const pendingTarget = useRef<number | null>(null);
  const playbackRef = useRef(playback);
  const rateRef = useRef(1);
  const lastProgressReport = useRef(0);

  const settings = useAppStore((state) => state.snapshot.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);

  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(settings.player.defaultVolume);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(settings.player.defaultRate);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubValue, setScrubValue] = useState(0);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [subtitlePath, setSubtitlePath] = useState<string>("");
  const [manualSubtitle, setManualSubtitle] = useState(
    () => localStorage.getItem(`seekplay.subtitle.${title}`) ?? "",
  );
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [activeSubtitle, setActiveSubtitle] = useState<SubtitleCue | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [downloadMap, setDownloadMap] = useState<Record<string, DownloadEvent>>({});
  const jobUrlRef = useRef<Record<string, string>>({});
  const pendingSwitch = useRef<number | null>(null);
  const startedRef = useRef(false);

  // Keep one rendition list per title; every entry is a complete source.
  // The last (highest) quality is selected by default.
  const effectiveSources = useMemo<StreamSource[]>(() => {
    if (sources && sources.length > 0) return sources;
    return src ? [{ url: src, label: "Original", kind: "local" as const }] : [];
  }, [sources, src]);

  const [activeSource, setActiveSource] = useState(0);
  useEffect(() => {
    // Restore the last quality the user picked for this title, defaulting to
    // the highest rendition available.
    if (effectiveSources.length <= 1) {
      setActiveSource(0);
      return;
    }
    const stored = localStorage.getItem(`seekplay.quality.${title}`);
    const index = stored ? effectiveSources.findIndex((entry) => entry.label === stored) : -1;
    setActiveSource(index >= 0 ? index : effectiveSources.length - 1);
  }, [effectiveSources, title]);

  const currentSource = effectiveSources[Math.min(activeSource, effectiveSources.length - 1)];
  const currentUrl = currentSource?.url ?? null;
  const qualitySrc = effectiveSources.length > 1 ? currentUrl : null;

  const subtitleEnabled = settings.player.subtitleEnabled && Boolean(subtitlePath);
  const subtitleDelay = settings.player.subtitleDelayMs / 1000;
  const aspect = settings.player.aspect;
  const controlVisible = (key: string) => settings.player.showControls.includes(key);
  const allSubtitlePaths = useMemo(
    () =>
      manualSubtitle && !subtitlePaths.includes(manualSubtitle)
        ? [...subtitlePaths, manualSubtitle]
        : subtitlePaths,
    [manualSubtitle, subtitlePaths],
  );
  const subtitleKey = useMemo(() => allSubtitlePaths.join("|"), [allSubtitlePaths]);
  const subtitlePathsRef = useRef(allSubtitlePaths);
  subtitlePathsRef.current = allSubtitlePaths;
  const bitmapSubtitles = useBitmapSubtitles({
    path: subtitlePath,
    videoRef,
    canvasRef: bitmapCanvasRef,
    enabled: subtitleEnabled,
    size: settings.player.subtitleSize,
    position: settings.player.subtitlePosition,
    delaySeconds: subtitleDelay,
    controlsVisible,
  });
  const bitmapFormat = bitmapSubtitles.format;

  useEffect(() => {
    setManualSubtitle(localStorage.getItem(`seekplay.subtitle.${title}`) ?? "");
  }, [title]);

  playbackRef.current = playback;

  useEffect(() => {
    const paths = subtitlePathsRef.current;
    const storageKey = `seekplay.subtitle.${title}`;
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      if (paths.includes(stored)) {
        setSubtitlePath(stored);
        return;
      }
      // Discovery can be asynchronous while embedded tracks are inspected. Only discard a saved
      // choice after a completed non-empty track list proves that it is no longer available.
      if (paths.length > 0) localStorage.removeItem(storageKey);
    }
    if (paths.length === 0) {
      setSubtitlePath("");
      return;
    }
    const language = settings.player.preferredSubtitleLanguage?.trim().toLowerCase();
    const preferred = language
      ? paths.find((path) => baseName(path).toLowerCase().includes(language))
      : undefined;
    setSubtitlePath(preferred ?? paths[0] ?? "");
  }, [settings.player.preferredSubtitleLanguage, subtitleKey, title]);

  useEffect(() => {
    if (!subtitlePath || bitmapFormat) {
      setCues([]);
      return;
    }
    let cancelled = false;
    api
      .getSubtitles(subtitlePath)
      .then((content) => {
        if (cancelled) return;
        const parsed = parseSubtitles(content, fileExtension(subtitlePath));
        setCues(parsed);
        if (parsed.length === 0) toast.info("Subtitle file has no readable cues");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCues([]);
        toast.error("Subtitle could not be loaded", {
          description: error instanceof Error ? error.message : undefined,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [bitmapFormat, subtitlePath]);

  useEffect(() => {
    if (!cues.length) {
      setActiveSubtitle(null);
      return;
    }
    const cue = activeCue(cues, time - subtitleDelay);
    setActiveSubtitle(cue);
  }, [cues, subtitleDelay, time]);

  const addSubtitleFile = async () => {
    if (!isDesktop) {
      toast.info("Subtitle files can be chosen in the desktop app");
      return;
    }
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: "Subtitles",
          extensions: ["srt", "vtt", "ass", "ssa", "sup", "mks", "dvb", "idx", "sub"],
        },
      ],
    });
    if (typeof selected !== "string") return;
    setManualSubtitle(selected);
    setSubtitlePath(selected);
    updateSettings((draft) => {
      draft.player.subtitleEnabled = true;
    });
    localStorage.setItem(`seekplay.subtitle.${title}`, selected);
    toast.success("Subtitle added", { description: baseName(selected) });
  };

  // Chapters: a sibling file with "chapter" in its name wins; otherwise the
  // film is split into ~10 minute parts once the duration is known.
  const chapterFiles = useMemo(
    () =>
      allSubtitlePaths.filter(
        (path) => /chapter/i.test(baseName(path)) && !bitmapSubtitleFormat(path),
      ),
    [allSubtitlePaths],
  );
  useEffect(() => {
    let cancelled = false;
    if (chapterFiles.length === 0) {
      setChapters(autoChapters(duration));
      return;
    }
    void api
      .getSubtitles(chapterFiles[0] ?? "")
      .then((content) => {
        if (cancelled) return;
        const parsed = parseChapters(content);
        setChapters(parsed.length > 1 ? parsed : autoChapters(duration));
      })
      .catch(() => {
        if (!cancelled) setChapters(autoChapters(duration));
      });
    return () => {
      cancelled = true;
    };
  }, [chapterFiles, duration]);

  const activeChapter = useMemo(() => {
    let current: Chapter | null = null;
    for (const chapter of chapters) {
      if (chapter.start <= time) current = chapter;
      else break;
    }
    return current;
  }, [chapters, time]);

  const seekTo = useCallback(
    (target: number, broadcast: boolean) => {
      const video = videoRef.current;
      const value = clamp(target, 0, duration || fallbackDurationSec || value0(video));
      if (video) video.currentTime = value;
      setTime(value);
      if (broadcast && canControl && onCommand) onCommand("seek", value * 1000, rate);
    },
    [canControl, duration, fallbackDurationSec, onCommand, rate],
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    if (!canControl) {
      toast.info("The host controls playback in this room");
      return;
    }
    if (video.paused) {
      void video.play().catch(() => toast.error("Playback could not start"));
    } else {
      video.pause();
    }
  }, [canControl, src]);

  const emitPlaybackState = useCallback(
    (action: "play" | "pause") => {
      const video = videoRef.current;
      if (!video || syncMode === "solo" || !canControl || !onCommand) return;
      onCommand(action, video.currentTime * 1000, video.playbackRate);
    },
    [canControl, onCommand, syncMode],
  );

  const changeRate = useCallback(
    (value: number) => {
      const video = videoRef.current;
      if (video) video.playbackRate = value;
      setRate(value);
      updateSettings((draft) => {
        draft.player.defaultRate = value;
      });
      if (canControl && onCommand) onCommand("rate", (video?.currentTime ?? 0) * 1000, value);
    },
    [canControl, onCommand, updateSettings],
  );

  // Pause, remember the position, swap the source, then restore
  // the position on loadeddata so switching quality never loses your place.
  const switchSource = useCallback(
    (index: number) => {
      const video = videoRef.current;
      const next = effectiveSources[index];
      if (!video || !next || next.url === currentUrl) return;
      setActiveSource(index);
      localStorage.setItem(`seekplay.quality.${title}`, next.label);
      const resumeAt = video.currentTime;
      pendingSwitch.current = Math.round(resumeAt * 1000);
      const wasPlaying = !video.paused;
      video.pause();
      video.src = next.url;
      video.load();
      const restore = () => {
        video.removeEventListener("loadeddata", restore);
        if (pendingSwitch.current == null) return;
        video.currentTime = clamp(
          pendingSwitch.current / 1000,
          0,
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.2 : 1e9,
        );
        pendingSwitch.current = null;
        if (wasPlaying) void video.play().catch(() => undefined);
      };
      video.addEventListener("loadeddata", restore);
      toast.success(`Quality set to ${next.label}`);
    },
    [currentUrl, effectiveSources, title],
  );

  const startDownload = useCallback(
    (source: StreamSource) => {
      if (!isDesktop) {
        toast.info("Downloads need the desktop app");
        return;
      }
      if (isMobilePlatform) {
        toast.info("Film downloads are available in the desktop app");
        return;
      }
      const safeTitle = title.replace(/[^\w\s.-]/g, "").trim() || "video";
      const pathPart = source.url.split("?")[0] ?? "";
      const extMatch = pathPart.match(/\.(\w{2,5})$/);
      const ext = extMatch?.[1] ?? "mp4";
      const fileName = `${safeTitle} [${source.label}].${ext}`;
      void api
        .downloadStream(source.url, fileName)
        .then((id) => {
          jobUrlRef.current[id] = source.url;
          toast.info(`Downloading ${source.label}`, { description: fileName });
        })
        .catch((error: unknown) =>
          toast.error(error instanceof Error ? error.message : "The download could not start"),
        );
    },
    [title],
  );

  useEffect(() => {
    if (!sources || sources.length === 0) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void onDownloadProgress((event) => {
      if (disposed) return;
      const key = jobUrlRef.current[event.id] ?? event.id;
      setDownloadMap((map) => ({ ...map, [key]: event }));
      if (event.state === "completed") {
        toast.success(`${event.fileName} downloaded`, {
          description: event.destination ?? undefined,
          action: event.destination
            ? { label: "Reveal", onClick: () => void api.revealPath(event.destination!) }
            : undefined,
        });
      } else if (event.state === "failed") {
        toast.error(`${event.fileName} failed`, {
          description: event.error ?? undefined,
        });
      } else if (event.state === "cancelled") {
        toast.info(`${event.fileName} cancelled`);
      }
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [sources]);

  const applyRemote = useCallback((state: PlaybackState) => {
    const video = videoRef.current;
    if (!video) return;
    const sentAt = Date.parse(state.updatedAt);
    const elapsed = Number.isFinite(sentAt) ? clamp(Date.now() - sentAt, 0, 5000) : 0;
    const targetMs = state.positionMs + (state.playing ? elapsed * state.rate : 0);
    rateRef.current = state.rate;
    video.playbackRate = state.rate;
    setRate(state.rate);
    if (!Number.isFinite(video.duration) || video.readyState < 1) {
      pendingTarget.current = targetMs;
      return;
    }
    const drift = Math.abs(video.currentTime * 1000 - targetMs);
    if (drift > 700) {
      video.currentTime = clamp(targetMs / 1000, 0, video.duration || targetMs / 1000);
    }
    if (state.playing && video.paused) void video.play().catch(() => undefined);
    if (!state.playing && !video.paused) video.pause();
  }, []);

  useEffect(() => {
    if (syncMode !== "guest" || !playback) return;
    applyRemote(playback);
  }, [applyRemote, playback?.seq, currentUrl, syncMode]);

  useEffect(() => {
    if (syncMode !== "guest" || !src) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const state = playbackRef.current;
      if (!video || !state || video.readyState < 2) return;
      const elapsed = state.playing
        ? clamp(Date.now() - Date.parse(state.updatedAt), 0, 10_000)
        : 0;
      const targetMs = state.positionMs + elapsed * state.rate;
      const drift = video.currentTime * 1000 - targetMs;
      if (state.playing) {
        if (Math.abs(drift) > 1600) {
          video.currentTime = clamp(targetMs / 1000, 0, video.duration || 0);
          video.playbackRate = state.rate;
        } else if (Math.abs(drift) > 300) {
          video.playbackRate = state.rate * (drift > 0 ? 0.97 : 1.03);
        } else {
          video.playbackRate = state.rate;
        }
      }
      if (Date.now() - lastProgressReport.current > 2500) {
        lastProgressReport.current = Date.now();
        onProgress?.(video.currentTime * 1000, (video.duration || 0) * 1000);
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [onProgress, src, syncMode]);

  useEffect(() => {
    if (syncMode !== "solo" && syncMode !== "host") return;
    if (!src) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      onProgress?.(video.currentTime * 1000, (video.duration || 0) * 1000);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [onProgress, src, syncMode]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [muted, volume]);

  useEffect(() => {
    if (!src) {
      setTime(0);
      setDuration(0);
      setPlaying(false);
      setFailed(null);
    }
  }, [src]);

  useEffect(() => {
    if (isDesktop && !isMobilePlatform) {
      const appWindow = getCurrentWindow();
      let active = true;
      const unlisten = appWindow.onResized(() => {
        void appWindow
          .isFullscreen()
          .then((value) => {
            if (active) setFullscreen(value);
          })
          .catch(() => undefined);
      });
      return () => {
        active = false;
        void unlisten.then((dispose) => dispose());
      };
    }
    const onFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => document.removeEventListener("fullscreenchange", onFullscreen);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(hideTimer.current);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      if (isDesktop && !isMobilePlatform) {
        const appWindow = getCurrentWindow();
        void appWindow
          .isFullscreen()
          .then((value) => (value ? appWindow.setFullscreen(false) : undefined))
          .catch(() => undefined);
      }
    },
    [],
  );

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (
        !keepControlsVisible.current &&
        !menuOpen.current &&
        videoRef.current &&
        !videoRef.current.paused
      ) {
        setControlsVisible(false);
      }
    }, 2600);
  }, []);

  const menuOpenChanged = useCallback(
    (open: boolean) => {
      menuOpen.current = open;
      if (open) {
        window.clearTimeout(hideTimer.current);
        setControlsVisible(true);
      } else {
        revealControls();
      }
    },
    [revealControls],
  );

  const toggleFullscreen = useCallback(async () => {
    try {
      if (isMobilePlatform) {
        // The mobile shell has no separate desktop window; the player fills the WebView instead.
        setFullscreen((value) => !value);
      } else if (isDesktop) {
        const appWindow = getCurrentWindow();
        const next = !(await appWindow.isFullscreen());
        await appWindow.setFullscreen(next);
        setFullscreen(next);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        // Keep menus and notifications inside the browser fullscreen subtree.
        await document.documentElement.requestFullscreen();
      }
    } catch (error) {
      toast.error("Fullscreen is not available", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) {
      toast.info("Picture-in-picture is not supported by this system");
      return;
    }
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      toast.error("Picture-in-picture could not be started");
    }
  }, []);

  const screenshot = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      toast.info("Wait for the video frame to load before taking a screenshot");
      return;
    }
    const fileName = `${title.replace(/[^\w\s-]/g, "").trim() || "frame"}.png`;
    const saved = (path: string) =>
      toast.success("Screenshot saved", {
        description: path,
        action: { label: "Show", onClick: () => void api.revealPath(path) },
      });
    try {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/png");
        if (isDesktop) {
          saved(await api.saveScreenshot(dataUrl.split(",")[1] ?? "", fileName));
        } else {
          const anchor = document.createElement("a");
          anchor.href = dataUrl;
          anchor.download = fileName;
          anchor.click();
          toast.success("Screenshot downloaded");
        }
        return;
      } catch (canvasError) {
        if (!isDesktop || !mediaPath) throw canvasError;
        // Cross-origin frames cannot always be read by a canvas. FFmpeg reads the same local file
        // directly, which also preserves the original frame size.
        saved(await api.saveVideoScreenshot(mediaPath, video.currentTime, fileName));
      }
    } catch (error) {
      toast.error("Screenshot could not be captured", {
        description: error instanceof Error ? error.message : "The frame is not available yet",
      });
    }
  }, [mediaPath, title]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      )
        return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape" && fullscreen) {
        event.preventDefault();
        void toggleFullscreen();
        return;
      }
      if (!src) return;
      const key = event.key.toLowerCase();
      if (event.key === " " || key === "k") {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) - settings.player.seekStepSec, true);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) + settings.player.seekStepSec, true);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setVolume((value) => clamp(value + 0.05, 0, 1));
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setVolume((value) => clamp(value - 0.05, 0, 1));
      } else if (key === "m") {
        setMuted((value) => !value);
      } else if (key === "f") {
        void toggleFullscreen();
      } else if (key === "c") {
        onToggleChat?.();
      } else if (key === "s") {
        void screenshot();
      }
      revealControls();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    fullscreen,
    onToggleChat,
    revealControls,
    screenshot,
    seekTo,
    settings.player.seekStepSec,
    src,
    toggleFullscreen,
    togglePlay,
  ]);

  const scrubTo = (clientX: number) => {
    const bar = timelineRef.current;
    if (!bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    setScrubValue(ratio * duration);
    return ratio * duration;
  };

  const commitScrub = () => {
    if (scrubbing) {
      seekTo(scrubValue, true);
      setScrubbing(false);
    }
  };

  const displayTime = scrubbing ? scrubValue : time;
  const progressPercent = duration > 0 ? (displayTime / duration) * 100 : 0;
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0;
  const effectiveDuration = duration || fallbackDurationSec || 0;

  const aspectStyle = useMemo(() => {
    if (!src) return undefined;
    if (aspect === "auto" || aspect === "fit") return { objectFit: "contain" as const };
    if (aspect === "fill") return { objectFit: "cover" as const };
    if (aspect === "stretch") return { objectFit: "fill" as const };
    return { objectFit: "contain" as const, aspectRatio: aspect.replace(":", "/") };
  }, [aspect, src]);

  return (
    <div
      ref={containerRef}
      className={cn(
        "group/player relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-black",
        fullscreen
          ? "fixed inset-0 z-50 !h-dvh !w-screen rounded-none"
          : "rounded-xl border border-border/80",
      )}
      onMouseMove={revealControls}
      onMouseLeave={() => {
        if (playing && !keepControlsVisible.current && !menuOpen.current) setControlsVisible(false);
      }}
    >
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        {src ? (
          <>
            <video
              ref={videoRef}
              src={qualitySrc ?? src ?? undefined}
              crossOrigin="anonymous"
              className={cn("size-full bg-black transition-opacity", aspect ? "" : "")}
              style={aspectStyle}
              playsInline
              preload="metadata"
              onClick={togglePlay}
              onDoubleClick={() => void toggleFullscreen()}
              onPlay={() => {
                setPlaying(true);
                revealControls();
                emitPlaybackState("play");
              }}
              onPause={() => {
                setPlaying(false);
                setControlsVisible(true);
                emitPlaybackState("pause");
              }}
              onWaiting={() => setLoading(true)}
              onCanPlay={() => {
                setLoading(false);
                setFailed(null);
                const video = videoRef.current;
                if (video && pendingTarget.current != null) {
                  video.currentTime = clamp(
                    pendingTarget.current / 1000,
                    0,
                    video.duration || pendingTarget.current / 1000,
                  );
                  pendingTarget.current = null;
                  if (syncMode === "guest" && playbackRef.current?.playing)
                    void video.play().catch(() => undefined);
                }
                if (syncMode === "guest" && playbackRef.current) applyRemote(playbackRef.current);
              }}
              onLoadedMetadata={() => {
                const video = videoRef.current;
                if (video) {
                  setDuration(video.duration || fallbackDurationSec || 0);
                  video.playbackRate = rateRef.current;
                  // A quality switch restores its own position; don't fight it.
                  if (syncMode !== "guest" && pendingSwitch.current == null) {
                    const resume =
                      startAtMs && startAtMs > 0 && !startedRef.current
                        ? startAtMs / 1000
                        : playback?.positionMs
                          ? playback.positionMs / 1000
                          : 0;
                    if (resume > 0)
                      video.currentTime = clamp(resume, 0, (video.duration || resume) - 0.2);
                    startedRef.current = true;
                  }
                  if (syncMode !== "guest" && settings.player.autoPlay) {
                    void video.play().catch(() => undefined);
                  }
                }
              }}
              onTimeUpdate={() => {
                const video = videoRef.current;
                if (!video || scrubbing) return;
                setTime(video.currentTime);
                if (video.buffered.length > 0) {
                  setBuffered(video.buffered.end(video.buffered.length - 1));
                }
              }}
              onDurationChange={() => {
                const video = videoRef.current;
                if (video?.duration) setDuration(video.duration);
              }}
              onVolumeChange={() => {
                const video = videoRef.current;
                if (video) {
                  setMuted(video.muted);
                  setVolume(video.volume);
                }
              }}
              onError={() => {
                setFailed(
                  "This file could not be played. The container or codec may not be supported by the built-in player.",
                );
                setLoading(false);
              }}
              onEnded={() => {
                setPlaying(false);
                setControlsVisible(true);
                onEnded?.();
              }}
            />
            <canvas
              ref={bitmapCanvasRef}
              className="pointer-events-none absolute z-[6]"
              style={{ visibility: "hidden" }}
              aria-hidden="true"
            />
            {loading ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                <Spinner className="size-6" />
              </div>
            ) : null}
            {failed ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/85 px-8 text-center">
                <Film className="size-6 text-muted-foreground" />
                <p className="text-sm font-medium text-white">Playback failed</p>
                <p className="max-w-md text-xs leading-relaxed text-white/60">{failed}</p>
                <p className="mt-1 text-2xs text-white/45">
                  {isMobilePlatform
                    ? "This device's video decoder could not play this file. Try a different video or re-encode it as H.264/AAC MP4."
                    : "If this keeps happening, switch to mpv in player settings."}
                </p>
              </div>
            ) : null}

            <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent px-4 pb-10 pt-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white/90">{title}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-2xs text-white/50">
                    {syncMode === "guest"
                      ? "Playback controlled by the host"
                      : syncMode === "host"
                        ? "You are controlling playback"
                        : "Playing locally"}
                    {syncMode === "guest" ? (
                      <Badge
                        variant="accent"
                        className="h-4 border-white/10 bg-white/10 text-white/80"
                      >
                        Synced
                      </Badge>
                    ) : null}
                  </p>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 overflow-y-auto px-10 py-3 text-center scrollbar-slim mobile:gap-2 mobile:px-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-white/55 mobile:size-9">
              <Film className="size-5 mobile:size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white/85 mobile:text-xs">
                {emptyTitle ?? "Nothing loaded"}
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-white/45 mobile:mt-0.5 mobile:text-[11px]">
                {emptyDescription ?? "Choose a film from your library to start watching."}
              </p>
            </div>
            {emptyAction}
          </div>
        )}

        {subtitleEnabled && !bitmapFormat && activeSubtitle && !failed ? (
          <div
            className="pointer-events-none absolute inset-x-0 z-[5] flex justify-center px-10"
            style={subtitlePositionStyle(settings.player.subtitlePosition, controlsVisible)}
          >
            <span
              dir="auto"
              className="max-w-[82%] whitespace-pre-line text-center font-medium leading-snug [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_8px_rgba(0,0,0,0.65)]"
              style={{
                color: settings.player.subtitleColor,
                fontSize: `${Math.round(16 * (settings.player.subtitleSize / 100) * 1.0)}px`,
              }}
            >
              {activeSubtitle.text}
            </span>
          </div>
        ) : null}

        {src ? (
          <div
            className={cn(
              "absolute inset-x-0 bottom-0 z-10 px-3 pb-2 pt-12 transition-opacity duration-200",
              settings.player.controlBarStyle === "solid"
                ? "bg-black"
                : "bg-gradient-to-t from-black/90 via-black/65 to-transparent",
              controlsVisible ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            onPointerEnter={() => {
              keepControlsVisible.current = true;
              window.clearTimeout(hideTimer.current);
              setControlsVisible(true);
            }}
            onPointerLeave={() => {
              keepControlsVisible.current = false;
              if (!menuOpen.current) revealControls();
            }}
            onFocusCapture={() => {
              keepControlsVisible.current = true;
              window.clearTimeout(hideTimer.current);
              setControlsVisible(true);
            }}
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                keepControlsVisible.current = false;
                if (!menuOpen.current) revealControls();
              }
            }}
          >
            <div
              ref={timelineRef}
              className="group/timeline relative mx-1 mb-1.5 h-5 cursor-pointer touch-none mobile:mb-0.5 mobile:h-8"
              onPointerDown={(event) => {
                if (!duration) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setScrubbing(true);
                scrubTo(event.clientX);
              }}
              onPointerMove={(event) => {
                if (!duration) return;
                const bar = timelineRef.current;
                if (bar) {
                  const rect = bar.getBoundingClientRect();
                  setHoverTime(clamp((event.clientX - rect.left) / rect.width, 0, 1) * duration);
                }
                if (scrubbing) scrubTo(event.clientX);
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId);
                commitScrub();
              }}
              onPointerCancel={() => setScrubbing(false)}
              role="slider"
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={effectiveDuration}
              aria-valuenow={displayTime}
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft")
                  seekTo(displayTime - settings.player.seekStepSec, true);
                if (event.key === "ArrowRight")
                  seekTo(displayTime + settings.player.seekStepSec, true);
              }}
            >
              <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 overflow-hidden rounded-full bg-white/20">
                <div
                  className="absolute inset-y-0 left-0 bg-white/25"
                  style={{ width: `${bufferedPercent}%` }}
                />
                <div
                  className="absolute inset-y-0 left-0 bg-accent"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span
                className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover/timeline:opacity-100 mobile:size-3.5 mobile:opacity-100"
                style={{ left: `${progressPercent}%` }}
              />
              {chapters.map((chapter) => (
                <span
                  key={chapter.start}
                  className="absolute top-1/2 h-[9px] w-[2px] -translate-y-1/2 rounded-full bg-white/45"
                  style={{ left: `${duration > 0 ? (chapter.start / duration) * 100 : 0}%` }}
                  title={chapter.title}
                />
              ))}
              {hoverTime != null ? (
                <span
                  className="pointer-events-none absolute bottom-5 -translate-x-1/2 rounded border border-white/10 bg-black/90 px-1.5 py-0.5 font-mono text-2xs text-white shadow"
                  style={{ left: `${(hoverTime / (duration || 1)) * 100}%` }}
                >
                  {formatDuration(hoverTime)}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1 mobile:gap-0.5">
              <Tooltip content={playing ? "Pause" : "Play"} shortcut="Space">
                <button
                  onClick={togglePlay}
                  disabled={!canControl}
                  className="flex size-8 items-center justify-center rounded-md text-white transition-colors hover:bg-white/10 disabled:opacity-40 mobile:size-10"
                  aria-label={playing ? "Pause" : "Play"}
                >
                  {playing ? (
                    <Pause className="size-4 fill-current" />
                  ) : (
                    <Play className="ml-0.5 size-4 fill-current" />
                  )}
                </button>
              </Tooltip>
              <Tooltip content="Back 10 seconds" shortcut="←">
                <button
                  onClick={() => seekTo(time - settings.player.seekStepSec, true)}
                  disabled={!canControl}
                  className="flex size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 mobile:size-10"
                  aria-label="Back 10 seconds"
                >
                  <RotateCcw className="size-4 mobile:size-[18px]" />
                </button>
              </Tooltip>
              <Tooltip content="Forward 10 seconds" shortcut="→">
                <button
                  onClick={() => seekTo(time + settings.player.seekStepSec, true)}
                  disabled={!canControl}
                  className="flex size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 mobile:size-10"
                  aria-label="Forward 10 seconds"
                >
                  <RotateCw className="size-4 mobile:size-[18px]" />
                </button>
              </Tooltip>

              <div className="ml-1 flex min-w-0 items-center gap-1">
                {controlVisible("volume") ? (
                  <Popover onOpenChange={menuOpenChanged}>
                    <PopoverTrigger asChild>
                      <button
                        className="hidden size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                        aria-label="Volume"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="size-4" />
                        ) : volume < 0.5 ? (
                          <Volume1 className="size-4" />
                        ) : (
                          <Volume2 className="size-4" />
                        )}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      side="top"
                      className="w-52 border-white/10 bg-black/90 p-3 text-white"
                    >
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setMuted((value) => !value)}
                          className="text-white/70 hover:text-white"
                          aria-label="Mute"
                        >
                          {muted || volume === 0 ? (
                            <VolumeX className="size-4" />
                          ) : (
                            <Volume2 className="size-4" />
                          )}
                        </button>
                        <Slider
                          value={[muted ? 0 : volume]}
                          max={1}
                          step={0.01}
                          onValueChange={([value]) => {
                            setVolume(value ?? 0);
                            setMuted((value ?? 0) === 0);
                          }}
                          className="flex-1"
                        />
                        <span className="w-8 text-right text-2xs tabular-nums text-white/60">
                          {Math.round((muted ? 0 : volume) * 100)}
                        </span>
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : null}
                <span className="whitespace-nowrap px-1 font-mono text-2xs tabular-nums text-white/70 mobile:px-0.5 mobile:text-[11px]">
                  {formatDuration(displayTime)}{" "}
                  <span className="text-white/35">/ {formatDuration(effectiveDuration)}</span>
                </span>
              </div>

              <div className="ml-auto flex items-center gap-0.5">
                {controlVisible("subtitle") ? (
                  <Tooltip
                    content={subtitleEnabled ? "Turn subtitles off" : "Turn subtitles on"}
                    side="top"
                  >
                    <button
                      onClick={() =>
                        updateSettings((draft) => {
                          draft.player.subtitleEnabled = !draft.player.subtitleEnabled;
                        })
                      }
                      disabled={!subtitlePath}
                      className={cn(
                        "relative hidden size-8 items-center justify-center rounded-md transition-colors hover:bg-white/10 hover:text-white disabled:opacity-35 sm:flex",
                        subtitleEnabled ? "bg-white/15 text-white" : "text-white/65",
                      )}
                      aria-label={subtitleEnabled ? "Turn subtitles off" : "Turn subtitles on"}
                      aria-pressed={subtitleEnabled}
                    >
                      <Captions className="size-4" />
                      {subtitleEnabled ? (
                        <span className="absolute bottom-1 size-1 rounded-full bg-accent" />
                      ) : null}
                    </button>
                  </Tooltip>
                ) : null}
                {controlVisible("rate") ? (
                  <Popover onOpenChange={menuOpenChanged}>
                    <PopoverTrigger asChild>
                      <button
                        className="hidden h-8 items-center gap-1 rounded-md px-2 text-2xs font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                        aria-label="Playback speed"
                      >
                        <Gauge className="size-3.5" />
                        {rate}×
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      side="top"
                      className="w-56 border-white/10 bg-black/90 text-white"
                    >
                      <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-white/45">
                        Playback speed
                      </p>
                      <div className="grid grid-cols-4 gap-1">
                        {SPEEDS.map((value) => (
                          <button
                            key={value}
                            onClick={() => changeRate(value)}
                            className={cn(
                              "rounded-md py-1.5 text-2xs font-medium transition-colors",
                              rate === value
                                ? "bg-accent text-accent-foreground"
                                : "text-white/70 hover:bg-white/10 hover:text-white",
                            )}
                          >
                            {value}×
                          </button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : null}

                {chapters.length > 1 ? (
                  <Popover
                    open={chaptersOpen}
                    onOpenChange={(open) => {
                      setChaptersOpen(open);
                      menuOpenChanged(open);
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        className="hidden h-8 items-center gap-1.5 rounded-md px-2 text-2xs font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                        aria-label="Chapters"
                      >
                        <ListVideo className="size-3.5" />
                        <span className="hidden sm:inline">
                          {activeChapter?.title ?? "Chapters"}
                        </span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      side="top"
                      align="end"
                      className="w-[300px] border-white/10 bg-black/95 p-0 text-white"
                    >
                      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
                        <span className="text-xs font-semibold">Chapters</span>
                        <Badge variant="outline" className="border-white/15 text-white/60">
                          {chapters.length}
                        </Badge>
                      </div>
                      <div className="max-h-[300px] overflow-y-auto p-1.5 scrollbar-slim">
                        {chapters.map((chapter, index) => {
                          const next = chapters[index + 1];
                          const active = activeChapter?.start === chapter.start;
                          return (
                            <button
                              key={`${chapter.start}-${chapter.title}`}
                              onClick={() => {
                                seekTo(chapter.start, true);
                                setChaptersOpen(false);
                              }}
                              className={cn(
                                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                                active ? "bg-white/10" : "hover:bg-white/5",
                              )}
                            >
                              <span
                                className={cn(
                                  "w-12 shrink-0 font-mono text-2xs tabular-nums",
                                  active ? "text-accent" : "text-white/45",
                                )}
                              >
                                {formatDuration(chapter.start)}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-xs">
                                {chapter.title}
                              </span>
                              {active ? (
                                <span className="size-1.5 shrink-0 rounded-full bg-accent" />
                              ) : next ? (
                                <span className="w-10 shrink-0 text-right font-mono text-2xs tabular-nums text-white/25">
                                  {formatDuration(next.start - chapter.start)}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : null}

                {effectiveSources.length > 1 ? (
                  <Popover
                    open={qualityOpen}
                    onOpenChange={(open) => {
                      setQualityOpen(open);
                      menuOpenChanged(open);
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        className="hidden h-8 items-center gap-1.5 rounded-md px-2 text-2xs font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                        aria-label="Quality and downloads"
                      >
                        <Settings2 className="size-3.5" />
                        {currentSource?.label ?? "Quality"}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      side="top"
                      align="end"
                      className="w-[300px] border-white/10 bg-black/95 p-0 text-white"
                    >
                      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
                        <span className="text-xs font-semibold">Quality</span>
                        <Badge variant="outline" className="border-white/15 text-white/60">
                          Free
                        </Badge>
                      </div>
                      <div className="max-h-[300px] overflow-y-auto p-1.5 scrollbar-slim">
                        {effectiveSources.map((source, index) => {
                          const job = downloadMap[source.url];
                          const active = index === activeSource;
                          const busy = job?.state === "active";
                          const progress =
                            job && job.totalBytes > 0
                              ? Math.round((job.receivedBytes / job.totalBytes) * 100)
                              : null;
                          return (
                            <div
                              key={`${source.url}-${index}`}
                              className={cn(
                                "flex items-center gap-2 rounded-md px-2 py-2 transition-colors",
                                active ? "bg-white/10" : "hover:bg-white/5",
                              )}
                            >
                              <button
                                onClick={() => {
                                  switchSource(index);
                                  setQualityOpen(false);
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                {active ? (
                                  <Check className="size-3.5 shrink-0 text-accent" />
                                ) : (
                                  <span className="size-3.5 shrink-0" />
                                )}
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-medium">
                                    {source.label}
                                    {source.sizeLabel ? (
                                      <span className="ml-1.5 text-2xs font-normal text-white/45">
                                        {source.sizeLabel}
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="block text-2xs text-white/35">
                                    {source.kind === "remote" ? "Remote" : "This device"}
                                  </span>
                                </span>
                              </button>
                              {!isMobilePlatform ? (
                              <button
                                onClick={() => startDownload(source)}
                                disabled={busy}
                                className={cn(
                                  "flex size-7 shrink-0 items-center justify-center rounded-md transition-colors",
                                  busy
                                    ? "text-white/40"
                                    : "text-white/60 hover:bg-white/10 hover:text-white",
                                )}
                                aria-label={`Download ${source.label}`}
                              >
                                {busy ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Download className="size-3.5" />
                                )}
                              </button>
                              ) : null}
                              {busy && progress != null ? (
                                <span className="w-9 text-right font-mono text-2xs tabular-nums text-white/55">
                                  {Math.min(progress, 99)}%
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                      <p className="border-t border-white/10 px-3 py-2 text-2xs leading-relaxed text-white/35">
                        Switching keeps your position. Downloads save to
                        Downloads&nbsp;·&nbsp;SeekPlay.
                      </p>
                    </PopoverContent>
                  </Popover>
                ) : null}

                <Popover
                  open={settingsOpen}
                  onOpenChange={(open) => {
                    setSettingsOpen(open);
                    menuOpenChanged(open);
                  }}
                >
                  <PopoverTrigger asChild>
                    <button
                      className="flex size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white mobile:size-10"
                      aria-label="Playback settings"
                    >
                      <SlidersHorizontal className="size-4" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    side="top"
                    align="end"
                    className="w-[min(320px,calc(100vw-24px))] border-white/10 bg-black/95 p-0 text-white"
                  >
                    <div className="flex items-center justify-between border-b border-white/10 px-3 py-2.5">
                      <span className="text-xs font-semibold">Playback settings</span>
                      <Badge variant="outline" className="border-white/15 text-white/60">
                        {syncMode === "guest" ? "Guest" : "Local"}
                      </Badge>
                    </div>
                    <div className="max-h-[min(340px,60dvh)] space-y-3 overflow-y-auto p-3 scrollbar-slim">
                      <div className="sm:hidden">
                        <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-white/40">
                          Playback speed
                        </p>
                        <div className="grid grid-cols-4 gap-1.5">
                          {SPEEDS.map((value) => (
                            <button
                              key={value}
                              onClick={() => changeRate(value)}
                              className={cn(
                                "min-h-10 rounded-md text-xs font-medium transition-colors",
                                rate === value
                                  ? "bg-accent text-accent-foreground"
                                  : "bg-white/5 text-white/70 active:bg-white/10",
                              )}
                            >
                              {value}×
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className={cn("sm:border-0 sm:pt-0", "border-t border-white/10 pt-3")}>
                        <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-white/40">
                          Subtitles
                        </p>
                        <Select
                          value={subtitlePath || "off"}
                          onValueChange={(value) => {
                            const next = value === "off" ? "" : value;
                            setSubtitlePath(next);
                            updateSettings((draft) => {
                              draft.player.subtitleEnabled = Boolean(next);
                            });
                            localStorage.setItem(`seekplay.subtitle.${title}`, next);
                          }}
                        >
                          <SelectTrigger className="h-8 border-white/10 bg-white/5 text-xs text-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent side="top" collisionPadding={12}>
                            <SelectItem value="off">Off</SelectItem>
                            {allSubtitlePaths.map((path) => (
                              <SelectItem key={path} value={path}>
                                {baseName(path)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {allSubtitlePaths.length === 0 ? (
                          <p className="mt-1.5 text-2xs leading-relaxed text-white/45">
                            No supported subtitles found. Embedded and sidecar text, PGS, VobSub and
                            DVB tracks load automatically. You can also add a subtitle file.
                          </p>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="xs"
                          className="mt-1.5 text-white/70 hover:bg-white/10 hover:text-white"
                          onClick={() => void addSubtitleFile()}
                        >
                          <Captions />
                          Add subtitle file
                        </Button>
                        {subtitlePath ? (
                          <div className="mt-2 space-y-2 rounded-md border border-white/10 p-2">
                            <div className="flex items-center justify-between text-2xs text-white/60">
                              <span>Size</span>
                              <span>{settings.player.subtitleSize}%</span>
                            </div>
                            <Slider
                              value={[settings.player.subtitleSize]}
                              min={70}
                              max={170}
                              step={5}
                              onValueChange={([value]) =>
                                updateSettings((draft) => {
                                  draft.player.subtitleSize = value ?? 100;
                                })
                              }
                            />
                            {bitmapFormat ? (
                              <p className="text-2xs leading-relaxed text-white/45">
                                This image track uses its embedded colors. Size, position and delay
                                still apply.
                              </p>
                            ) : (
                              <div className="flex items-center justify-between">
                                <span className="text-2xs text-white/60">Color</span>
                                <div className="flex gap-1.5">
                                  {SUBTITLE_COLORS.map((color) => (
                                    <button
                                      key={color}
                                      onClick={() =>
                                        updateSettings((draft) => {
                                          draft.player.subtitleColor = color;
                                        })
                                      }
                                      className={cn(
                                        "size-4 rounded-full ring-1 ring-white/20 mobile:size-8",
                                        settings.player.subtitleColor === color &&
                                          "ring-2 ring-white",
                                      )}
                                      style={{ backgroundColor: color }}
                                      aria-label={`Subtitle color ${color}`}
                                    />
                                  ))}
                                </div>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-2xs text-white/60">Position</span>
                              <Select
                                value={
                                  settings.player.subtitlePosition === "top" ? "top" : "bottom"
                                }
                                onValueChange={(value) =>
                                  updateSettings((draft) => {
                                    draft.player.subtitlePosition =
                                      value as typeof draft.player.subtitlePosition;
                                  })
                                }
                              >
                                <SelectTrigger className="h-7 w-28 border-white/10 bg-white/5 text-2xs text-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent side="top" collisionPadding={12}>
                                  {SUBTITLE_POSITIONS.map((position) => (
                                    <SelectItem key={position.value} value={position.value}>
                                      {position.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <div className="flex items-center justify-between text-2xs text-white/60">
                                <span>Delay</span>
                                <span>
                                  {settings.player.subtitleDelayMs > 0 ? "+" : ""}
                                  {(settings.player.subtitleDelayMs / 1000).toFixed(1)}s
                                </span>
                              </div>
                              <Slider
                                value={[settings.player.subtitleDelayMs]}
                                min={-5000}
                                max={5000}
                                step={100}
                                onValueChange={([value]) =>
                                  updateSettings((draft) => {
                                    draft.player.subtitleDelayMs = value ?? 0;
                                  })
                                }
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>

                      <div className="border-t border-white/10 pt-3">
                        <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-white/40">
                          Aspect ratio
                        </p>
                        <Select
                          value={aspect}
                          onValueChange={(value) =>
                            updateSettings((draft) => {
                              draft.player.aspect = value;
                            })
                          }
                        >
                          <SelectTrigger className="h-8 border-white/10 bg-white/5 text-xs text-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent side="top" collisionPadding={12}>
                            {ASPECTS.map((item) => (
                              <SelectItem key={item.value} value={item.value}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="border-t border-white/10 pt-3">
                        <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-white/40">
                          Audio
                        </p>
                        <div className="flex items-center justify-between rounded-md border border-white/10 px-2 py-1.5 text-2xs text-white/60">
                          <span>Audio track</span>
                          <span className="text-white/80">Default</span>
                        </div>
                        <p className="mt-1.5 text-2xs leading-relaxed text-white/35">
                          {isMobilePlatform
                            ? "The built-in player uses the device's default audio track."
                            : "Embedded audio tracks and audio delay require the mpv engine. The built-in player uses the default track."}
                        </p>
                      </div>

                      <div className="border-t border-white/10 pt-3">
                        <div className="flex items-center justify-between text-2xs">
                          <span className="text-white/60">Autoplay next film</span>
                          <button
                            onClick={() =>
                              updateSettings((draft) => {
                                draft.player.autoPlay = !draft.player.autoPlay;
                              })
                            }
                            className="flex items-center gap-1 text-white/80"
                          >
                            {settings.player.autoPlay ? (
                              <Check className="size-3.5 text-accent" />
                            ) : null}
                            {settings.player.autoPlay ? "On" : "Off"}
                          </button>
                        </div>
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>

                {onToggleChat && controlVisible("chat") ? (
                  <Tooltip content={chatOpen ? "Hide chat" : "Show chat"} shortcut="C">
                    <button
                      onClick={onToggleChat}
                      className="relative hidden size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                      aria-label="Toggle chat"
                    >
                      <MessageSquare className="size-4" />
                      {!chatOpen && unreadCount > 0 ? (
                        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-semibold text-accent-foreground">
                          {unreadCount > 9 ? "9+" : unreadCount}
                        </span>
                      ) : null}
                    </button>
                  </Tooltip>
                ) : null}

                {controlVisible("pip") ? (
                  <Tooltip content="Picture in picture">
                    <button
                      onClick={() => void togglePip()}
                      className="hidden size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                      aria-label="Picture in picture"
                    >
                      <PictureInPicture2 className="size-4" />
                    </button>
                  </Tooltip>
                ) : null}
                {controlVisible("screenshot") ? (
                  <Tooltip content="Screenshot" shortcut="S">
                    <button
                      onClick={() => void screenshot()}
                      className="hidden size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                      aria-label="Screenshot"
                    >
                      <Camera className="size-4" />
                    </button>
                  </Tooltip>
                ) : null}
                <Tooltip content={fullscreen ? "Exit fullscreen" : "Fullscreen"} shortcut="F">
                  <button
                    onClick={() => void toggleFullscreen()}
                    className="flex size-8 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white mobile:size-10"
                    aria-label="Fullscreen"
                  >
                    {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
                  </button>
                </Tooltip>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {src && settings.player.controlBarStyle !== "minimal" ? (
        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-black px-3 py-1.5 text-2xs text-white/45 mobile:hidden",
            fullscreen && "hidden",
          )}
        >
          <div className="flex items-center gap-2">
            <Captions className="size-3" />
            <span>{subtitlePath ? baseName(subtitlePath) : "Subtitles off"}</span>
            {subtitlePath ? (
              <button
                className="text-white/60 hover:text-white"
                onClick={() =>
                  updateSettings((draft) => {
                    draft.player.subtitleEnabled = !draft.player.subtitleEnabled;
                  })
                }
              >
                {settings.player.subtitleEnabled ? "On" : "Off"}
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline">
              {aspect === "auto" ? "Original aspect" : aspect}
            </span>
            <span className="flex items-center gap-1">
              <MoreHorizontal className="size-3" />
              {syncMode === "guest" ? "Drift corrected automatically" : "Preferences saved"}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function value0(video: HTMLVideoElement | null): number {
  return video && Number.isFinite(video.duration) ? video.duration : 0;
}

function subtitlePositionStyle(
  position: "bottom" | "top",
  controlsVisible: boolean,
): React.CSSProperties {
  if (position === "top") return { top: "7%" };
  // Keep every line above the seek bar and buttons, including large or two-line subtitles.
  return { bottom: controlsVisible ? "104px" : "5%", transition: "bottom 200ms ease" };
}

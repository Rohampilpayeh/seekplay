import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Clapperboard,
  ExternalLink,
  Film,
  Heart,
  Info,
  Loader2,
  Pause,
  Play,
  Square,
  Subtitles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { VideoPlayer } from "@/features/player/video-player";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { useLocalUrl } from "@/hooks/use-local-url";
import { useSubtitleTracks } from "@/hooks/use-subtitle-tracks";
import { baseName, formatBytes, formatDuration } from "@/lib/utils";
import type { StreamSource } from "@/types";

/** Normalizes release titles so quality variants group together. */
function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[._\-[\]()]+/g, " ")
    .replace(/\b(720p|1080p|2160p|480p|4k|hdr|x264|x265|hevc|bluray|webrip|web-dl|hdrip)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function qualityLabel(height: number | null, format: string): string {
  if (height === 2160) return "2160p 4K";
  if (height) return `${height}p`;
  return format ? format.toUpperCase() : "Original";
}
import type { ExternalStatus } from "@/types";

const ENGINE_LABEL: Record<string, string> = {
  builtin: "Built-in player",
  mpv: "mpv",
  vlc: "VLC",
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function PlayerPage() {
  const { mediaId } = useParams();
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const item = snapshot.library.find((entry) => entry.id === mediaId) ?? null;
  const src = useLocalUrl(item?.path ?? null);
  const subtitleTracks = useSubtitleTracks(item?.path, item?.subtitles);
  const lastSave = useRef(0);

  // Every library copy of the same title becomes
  // a selectable quality, highest first. Variant URLs resolve in the effect
  // below because local files stream through the media server.
  const variants = useMemo(() => {
    if (!item) return [];
    const key = titleKey(item.title);
    return snapshot.library
      .filter((entry) => !entry.missing && entry.id !== item.id && titleKey(entry.title) === key)
      .map((entry) => ({
        id: entry.id,
        path: entry.path,
        label: qualityLabel(entry.height, entry.format),
        sizeLabel: formatBytes(entry.sizeBytes),
        height: entry.height,
      }));
  }, [item, snapshot.library]);

  const [variantUrls, setVariantUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    for (const variant of variants) {
      if (variantUrls[variant.id]) continue;
      void api
        .localUrl(variant.path)
        .then((url) => {
          if (!cancelled && url) {
            setVariantUrls((map) => ({ ...map, [variant.id]: url }));
          }
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [variants, variantUrls]);

  const sources = useMemo<StreamSource[]>(() => {
    if (!item) return [];
    const entries: { source: StreamSource; height: number | null }[] = [
      {
        source: {
          url: src ?? "",
          label: qualityLabel(item.height, item.format),
          sizeLabel: formatBytes(item.sizeBytes),
          kind: "local",
          mediaId: item.id,
        },
        height: item.height,
      },
      ...variants.flatMap((variant) => {
        const url = variantUrls[variant.id];
        if (!url) return [];
        return [
          {
            source: {
              url,
              label: variant.label,
              sizeLabel: variant.sizeLabel,
              kind: "local" as const,
              mediaId: variant.id,
            },
            height: variant.height,
          },
        ];
      }),
    ];
    return entries.sort((a, b) => (b.height ?? 0) - (a.height ?? 0)).map((entry) => entry.source);
  }, [item, src, variantUrls, variants]);
  const playerPrefs = snapshot.settings.player;
  const engine = playerPrefs.engine;
  const externalEngine =
    !isMobilePlatform && (engine === "mpv" || engine === "vlc") ? engine : null;

  const [external, setExternal] = useState<ExternalStatus | null>(null);
  const [launching, setLaunching] = useState(false);

  const startAt = useMemo(() => {
    if (!item || item.finished || !playerPrefs.resumePlayback) return 0;
    return item.progressSec * 1000;
  }, [item, playerPrefs.resumePlayback]);

  const saveProgress = useCallback(
    (positionMs: number, durationMs: number, finished = false) => {
      if (!item) return;
      if (Date.now() - lastSave.current < 6000 && !finished) return;
      lastSave.current = Date.now();
      void api
        .updateMediaProgress(
          item.id,
          Math.round(positionMs / 1000),
          finished || (durationMs > 0 && positionMs >= durationMs - 5000),
        )
        .catch(() => undefined);
    },
    [item],
  );

  const launchExternal = useCallback(async () => {
    if (!item || !externalEngine) return;
    setLaunching(true);
    try {
      const status = await api.startExternalPlayer(externalEngine, item.path, startAt / 1000);
      setExternal(status);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : `${ENGINE_LABEL[externalEngine]} could not start`,
      );
    } finally {
      setLaunching(false);
    }
  }, [externalEngine, item, startAt]);

  useEffect(() => {
    setExternal(null);
  }, [item?.id, externalEngine]);

  useEffect(() => {
    if (!external?.active) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const status = await api.externalPlayerStatus();
        if (cancelled) return;
        setExternal(status);
        if (status.positionSec != null) {
          saveProgress(status.positionSec * 1000, (status.durationSec ?? 0) * 1000);
        }
      } catch {
        // A momentary failure while the player window is closing is not worth a toast.
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [external?.active, saveProgress]);

  const sendExternal = async (command: Parameters<typeof api.externalPlayerCommand>[1]) => {
    if (!external?.active) return;
    try {
      setExternal(
        await api.externalPlayerCommand(external.engine || externalEngine || "mpv", command),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The player command failed");
    }
  };

  const stopExternal = async () => {
    if (external?.positionSec != null) {
      saveProgress(external.positionSec * 1000, (external.durationSec ?? 0) * 1000);
    }
    try {
      await api.stopExternalPlayer();
    } finally {
      setExternal(null);
    }
  };

  if (!item) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <Film className="size-7 text-muted-foreground" />
        <h1 className="text-md font-semibold">Title not found</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          It may have been removed from your library.
        </p>
        <Button variant="secondary" size="sm" onClick={() => navigate("/library")}>
          <ArrowLeft />
          Back to library
        </Button>
      </div>
    );
  }

  const positionSec = external?.positionSec ?? startAt / 1000;
  const durationSec = external?.durationSec ?? item.durationSec ?? 0;
  const progress = durationSec > 0 ? clamp((positionSec / durationSec) * 100, 0, 100) : 0;
  const engineLabel = ENGINE_LABEL[engine] ?? engine;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border/70 px-3 mobile:h-14 mobile:gap-1.5 mobile:px-2">
        <button
          onClick={() => navigate("/library")}
          className="flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
          aria-label="Back to library"
        >
          <ArrowLeft className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{item.title}</h1>
          <p className="truncate text-2xs text-muted-foreground">{baseName(item.path)}</p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Toggle favorite"
            onClick={async () => {
              try {
                apply(await api.toggleFavoriteMedia(item.id));
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Favorite was not updated");
              }
            }}
          >
            <Heart className={item.favorite ? "size-4 fill-danger text-danger" : "size-4"} />
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Watch in a room"
            onClick={() =>
              navigate(
                snapshot.activeRoomId
                  ? `/rooms/${snapshot.activeRoomId}?media=${item.id}`
                  : `/rooms?action=create&media=${item.id}`,
              )
            }
          >
            <Clapperboard />
            <span className="hidden sm:inline">Watch in a room</span>
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 p-2 mobile:p-1.5">
        {externalEngine && !external?.active ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 rounded-xl border border-white/10 bg-[#0d1117] p-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
              <ExternalLink className="size-6 text-white/70" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Play in {engineLabel}</h2>
              <p className="mx-auto mt-1.5 max-w-sm text-sm text-white/55">
                {engineLabel} opens in its own window. SeekPlay stays connected for progress,
                playback position and room sync.
              </p>
            </div>
            {isDesktop ? (
              <Button onClick={() => void launchExternal()} disabled={launching}>
                {launching ? <Loader2 className="animate-spin" /> : <Play />}
                {launching ? `Starting ${engineLabel}…` : `Play in ${engineLabel}`}
              </Button>
            ) : (
              <p className="text-xs text-white/45">
                External players are available in the desktop app.
              </p>
            )}
            <button
              onClick={() => navigate("/settings/player")}
              className="text-xs text-white/45 underline-offset-4 hover:text-white/70 hover:underline"
            >
              Player settings
            </button>
          </div>
        ) : externalEngine && external?.active ? (
          <div className="flex h-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0d1117]">
            <div className="flex flex-1 flex-col items-center justify-center gap-5 p-8">
              <div className="flex size-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
                <Film className="size-7 text-white/70" />
              </div>
              <div className="text-center">
                <p className="text-2xs uppercase tracking-[0.16em] text-white/40">
                  Playing in {ENGINE_LABEL[external.engine] ?? external.engine}
                </p>
                <h2 className="mt-1.5 text-xl font-semibold text-white">{item.title}</h2>
                <p className="mt-1 text-xs text-white/45">
                  {external.paused ? "Paused" : "Playing"} ·{" "}
                  {external.path ? baseName(external.path) : baseName(item.path)}
                </p>
              </div>
              <div className="w-full max-w-md">
                <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-[#5B91A3] transition-[width]"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-2xs text-white/40">
                  <span>{formatDuration(positionSec)}</span>
                  <span>{durationSec > 0 ? formatDuration(durationSec) : "—"}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={external.paused ? "Play" : "Pause"}
                  onClick={() => void sendExternal({ action: external.paused ? "play" : "pause" })}
                >
                  {external.paused ? <Play /> : <Pause />}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void sendExternal({
                      action: "seek",
                      positionSec: Math.max(0, positionSec - playerPrefs.seekStepSec),
                    })
                  }
                >
                  −{playerPrefs.seekStepSec}s
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void sendExternal({
                      action: "seek",
                      positionSec: Math.min(
                        durationSec > 0 ? durationSec - 1 : positionSec + playerPrefs.seekStepSec,
                        positionSec + playerPrefs.seekStepSec,
                      ),
                    })
                  }
                >
                  +{playerPrefs.seekStepSec}s
                </Button>
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Stop the external player"
                  onClick={() => void stopExternal()}
                >
                  <Square />
                </Button>
              </div>
            </div>
            <div className="border-t border-white/10 px-4 py-2.5 text-center text-2xs text-white/40">
              Picture and sound are handled by {ENGINE_LABEL[external.engine] ?? external.engine}.
              Keep this window open to control playback.
            </div>
          </div>
        ) : (
          <VideoPlayer
            src={src}
            title={item.title}
            subtitlePaths={subtitleTracks}
            mediaPath={item.path}
            syncMode="solo"
            canControl
            startAtMs={startAt}
            sources={sources}
            fallbackDurationSec={item.durationSec}
            onProgress={saveProgress}
            onEnded={() =>
              saveProgress(
                item.durationSec ? item.durationSec * 1000 : 0,
                item.durationSec ? item.durationSec * 1000 : 0,
                true,
              )
            }
          />
        )}
      </div>

      <div className="hidden shrink-0 flex-wrap items-center gap-4 border-t border-border/70 px-4 py-2 text-2xs text-muted-foreground sm:flex">
        <span className="flex items-center gap-1.5">
          <Info className="size-3" />
          {item.format} ·{" "}
          {item.width && item.height ? `${item.width}×${item.height}` : "Resolution unknown"} ·{" "}
          {formatBytes(item.sizeBytes)}
        </span>
        <span className="flex items-center gap-1.5">
          <Subtitles className="size-3" />
          {subtitleTracks.length} subtitle {subtitleTracks.length === 1 ? "track" : "tracks"}
        </span>
        <span className="truncate">{item.folder}</span>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline">{formatDuration(item.durationSec ?? 0)}</Badge>
          <Badge variant="accent">{engineLabel}</Badge>
        </div>
      </div>
    </div>
  );
}

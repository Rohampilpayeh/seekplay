import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Copy,
  Film,
  Link2,
  LogOut,
  MessageSquare,
  Plus,
  Radio,
  Search,
  Settings2,
  Share2,
  Shield,
  UserPlus,
  Users,
  Wifi,
  X,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  Square,
  ArrowDownToLine,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState, QualityIndicator, StatusDot } from "@/components/ui/primitives";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { SettingRow } from "@/components/shared/layout-bits";
import { VideoPlayer } from "@/features/player/video-player";
import { ChatPanel } from "@/features/chat/chat-panel";
import { MediaPicker } from "@/features/rooms/media-picker";
import { useAppStore, useRoomMessages } from "@/store/app";
import { api, isDesktop, isMobilePlatform, onDownloadProgress } from "@/services/bridge";
import { useLocalUrl } from "@/hooks/use-local-url";
import { useSubtitleTracks } from "@/hooks/use-subtitle-tracks";
import { baseName, cn, formatBytes, formatDuration, formatRelativeTime } from "@/lib/utils";
import type { DownloadEvent, ExternalStatus, Room, RoomConfig } from "@/types";

type Tab = "chat" | "people" | "queue" | "connection";

/** Phones held sideways have plenty of width: keep the chat beside the video instead of below. */
function useLandscapePhone() {
  const query = "(orientation: landscape) and (max-height: 540px)";
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return matches;
}

export function RoomPage() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const settings = snapshot.settings;
  const landscapePhone = useLandscapePhone();
  const stackedMobile = isMobilePlatform && !landscapePhone;
  const room = snapshot.rooms.find((entry) => entry.id === roomId) ?? null;
  const me = snapshot.identity.peerId;
  const meParticipant = room?.participants.find((participant) => participant.peerId === me);
  const isHost = meParticipant?.role === "host";
  const canControl = Boolean(isHost || room?.permissions.guestsControlPlayback);
  const [tab, setTab] = useState<Tab>("chat");
  const [mediaPicker, setMediaPicker] = useState(false);
  const [queuePicker, setQueuePicker] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [resizing, setResizing] = useState(false);
  const [panelWidth, setPanelWidth] = useState(settings.appearance.chatWidth);
  const panelWidthRef = useRef(panelWidth);
  panelWidthRef.current = panelWidth;
  const [external, setExternal] = useState<ExternalStatus | null>(null);
  const [launchingExternal, setLaunchingExternal] = useState(false);
  const [filmJob, setFilmJob] = useState<{ id: string | null; fileName: string } | null>(null);
  const [filmDownload, setFilmDownload] = useState<DownloadEvent | null>(null);
  const registeringDownload = useRef(false);
  const messages = useRoomMessages(room?.id ?? null);
  const previousCount = useRef(messages.length);
  const hadRoom = useRef(Boolean(room));
  const leaving = useRef(false);
  const chatOpen = settings.appearance.chatOpen;

  const matchedMedia = useMemo(() => {
    if (!room?.media) return null;
    const fileName = room.media.fileName?.trim().toLowerCase() ?? "";
    const size = room.media.sizeBytes;
    const available = snapshot.library.filter((item) => !item.missing);
    return (
      available.find((item) => item.id === room.media?.mediaId) ??
      (fileName
        ? available.find((item) => baseName(item.path).toLowerCase() === fileName)
        : undefined) ??
      (size > 0 ? available.find((item) => item.sizeBytes === size) : undefined) ??
      null
    );
  }, [room?.media, snapshot.library]);
  const subtitleTracks = useSubtitleTracks(
    matchedMedia?.path ?? room?.media?.localPath ?? null,
    matchedMedia?.subtitles,
  );

  useEffect(() => {
    if (room) {
      hadRoom.current = true;
      return;
    }
    if (leaving.current || !hadRoom.current) return;
    hadRoom.current = false;
    toast.info("This watch party has ended", {
      description: "You are back on the watch parties screen.",
    });
    navigate("/rooms", { replace: true });
  }, [navigate, room]);

  useEffect(() => {
    if (!filmJob || !room?.id) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    setFilmDownload(null);
    void onDownloadProgress((event) => {
      if (
        disposed ||
        (filmJob.id ? event.id !== filmJob.id : event.fileName !== filmJob.fileName)
      ) {
        return;
      }
      setFilmDownload(event);
      if (event.state === "completed" && event.destination && !registeringDownload.current) {
        registeringDownload.current = true;
        void api
          .registerRoomDownload(event.destination, room.id)
          .then((next) => {
            if (disposed) return;
            apply(next);
            setFilmJob(null);
            toast.success("Downloaded copy ready", {
              description:
                "SeekPlay switched to the local file and restored synchronized playback.",
            });
          })
          .catch((error: unknown) => {
            if (!disposed) {
              toast.error("The film downloaded but could not be added to your library", {
                description: error instanceof Error ? error.message : undefined,
              });
              setFilmJob(null);
            }
          })
          .finally(() => {
            registeringDownload.current = false;
          });
      } else if (event.state === "failed") {
        toast.error("The film download failed", { description: event.error ?? undefined });
        setFilmJob(null);
      } else if (event.state === "cancelled") {
        toast.info("Film download cancelled");
        setFilmJob(null);
      }
    }).then((dispose) => {
      if (disposed) dispose();
      else unlisten = dispose;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [apply, filmJob, room?.id]);

  const mediaPath = matchedMedia?.path ?? room?.media?.localPath ?? null;
  const localSrc = useLocalUrl(mediaPath);
  const [remoteSrc, setRemoteSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRemoteSrc(null);
    if (!room?.id || !room.media || isHost || localSrc) return;
    void api
      .roomStreamUrl(room.id)
      .then((url) => {
        if (!cancelled) setRemoteSrc(url);
      })
      .catch(() => {
        // Older hosts cannot serve media over the encrypted channel; the LAN URL is the fallback.
      });
    return () => {
      cancelled = true;
    };
  }, [room?.id, room?.media?.fileName, isHost, localSrc]);

  const src = localSrc ?? remoteSrc ?? room?.media?.streamUrl ?? null;
  const downloadSrc = remoteSrc ?? room?.media?.streamUrl ?? null;
  const filmDownloadPercent = filmDownload?.totalBytes
    ? Math.min(100, Math.floor((filmDownload.receivedBytes / filmDownload.totalBytes) * 100))
    : null;
  const externalEngine =
    !isMobilePlatform && (settings.player.engine === "mpv" || settings.player.engine === "vlc")
      ? settings.player.engine
      : null;

  const joinRequests = snapshot.joinRequests.filter((request) => request.roomId === room?.id);

  useEffect(() => {
    setPanelWidth(settings.appearance.chatWidth);
  }, [settings.appearance.chatWidth]);

  useEffect(() => {
    if (chatOpen) {
      setUnread(0);
      previousCount.current = messages.length;
    } else {
      const added = messages.length - previousCount.current;
      if (added > 0) setUnread((value) => value + added);
      previousCount.current = messages.length;
    }
  }, [chatOpen, messages.length]);

  useEffect(() => {
    if (!resizing) return;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    let finished = false;
    const onMove = (event: MouseEvent) => {
      const width = Math.min(520, Math.max(300, window.innerWidth - event.clientX));
      setPanelWidth(width);
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      setResizing(false);
      updateSettings((draft) => {
        draft.appearance.chatWidth = panelWidthRef.current;
      });
    };
    const onVisibility = () => {
      if (document.hidden) finish();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", finish);
    window.addEventListener("pointerup", finish);
    window.addEventListener("blur", finish);
    document.addEventListener("visibilitychange", onVisibility);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", finish);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("blur", finish);
      document.removeEventListener("visibilitychange", onVisibility);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [resizing, updateSettings]);

  const toggleChat = useCallback(() => {
    updateSettings((draft) => {
      draft.appearance.chatOpen = !draft.appearance.chatOpen;
    });
    if (!chatOpen) setTab("chat");
  }, [chatOpen, updateSettings]);

  const command = useCallback(
    async (action: "play" | "pause" | "seek" | "rate", positionMs: number, rate: number) => {
      if (!room) return;
      try {
        apply(
          await api.sendPlayback({
            roomId: room.id,
            action,
            positionMs: Math.max(0, Math.round(positionMs)),
            rate,
          }),
        );
      } catch (error) {
        toast.error("Playback command was not sent", {
          description: error instanceof Error ? error.message : undefined,
        });
      }
    },
    [apply, room],
  );

  const reportProgress = useCallback(
    (positionMs: number) => {
      if (!room) return;
      void api
        .reportPlaybackPosition(room.id, Math.max(0, Math.round(positionMs)))
        .catch(() => undefined);
    },
    [room],
  );

  const launchExternal = useCallback(async () => {
    if (!room || !mediaPath || !externalEngine) return;
    setLaunchingExternal(true);
    try {
      const status = await api.startExternalPlayer(
        externalEngine,
        mediaPath,
        Math.max(0, room.playback.positionMs) / 1000,
      );
      setExternal(status);
      if (canControl) {
        await command("play", Math.max(0, room.playback.positionMs), room.playback.rate);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The external player did not start", {
        description: "Check the player path in Settings → Player.",
      });
    } finally {
      setLaunchingExternal(false);
    }
  }, [externalEngine, mediaPath, room]);

  useEffect(() => {
    if (!external?.active) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const status = await api.externalPlayerStatus();
        if (cancelled) return;
        setExternal(status);
        if (status.positionSec != null) reportProgress(status.positionSec * 1000);
      } catch {
        // The player window may be closing; the next tick will report inactive.
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [external?.active, reportProgress]);

  useEffect(() => {
    setExternal(null);
  }, [room?.id, room?.media?.localPath, externalEngine]);

  const sendExternal = async (action: "play" | "pause" | "seek", positionMs?: number) => {
    if (!external?.active) return;
    try {
      const status = await api.externalPlayerCommand(external.engine || externalEngine || "mpv", {
        action,
        positionSec: positionMs != null ? positionMs / 1000 : undefined,
      });
      setExternal(status);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The player command failed");
    }
  };

  const stopExternal = async () => {
    try {
      await api.stopExternalPlayer();
    } finally {
      setExternal(null);
    }
  };

  const downloadFilm = async () => {
    const media = room?.media;
    if (!downloadSrc || !media || filmJob) return;
    if (!isDesktop) {
      toast.info("Film downloads are available in the desktop app");
      return;
    }
    setFilmDownload(null);
    setFilmJob({ id: null, fileName: media.fileName });
    try {
      const id = await api.downloadStream(`${downloadSrc}/download`, media.fileName);
      setFilmJob({ id, fileName: media.fileName });
      toast.info("Downloading the host's film", {
        description: "You can keep watching live. Playback switches to the file when it is ready.",
      });
    } catch (error) {
      setFilmJob(null);
      toast.error(error instanceof Error ? error.message : "Could not start the film download");
    }
  };

  const leave = async () => {
    if (!room) return;
    leaving.current = true;
    try {
      if (isHost) apply(await api.closeRoom(room.id));
      else apply(await api.leaveRoom(room.id));
      toast.success(isHost ? "Room ended" : "You left the room");
    } catch (error) {
      // The room may already have been closed by the host, or removed locally. Never trap the
      // person on a dead room screen because the backend no longer knows it.
      const message = error instanceof Error ? error.message : "The room was already closed";
      if (!message.toLowerCase().includes("no longer open")) {
        toast.error("Could not leave the room", { description: message });
      }
    } finally {
      navigate("/rooms", { replace: true });
    }
  };

  const copy = async (value: string, label: string) => {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  };

  const setMedia = async (path: string) => {
    if (!room) return;
    try {
      apply(await api.setRoomMedia(room.id, path));
    } catch (error) {
      toast.error("Film could not be set", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  if (!room) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <Clapperboard className="size-7 text-muted-foreground" />
        <h1 className="text-md font-semibold">Room not found</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          The host may have closed it, or the invitation expired.
        </p>
        <Button variant="secondary" size="sm" onClick={() => navigate("/rooms")}>
          <ArrowLeft />
          Back to rooms
        </Button>
      </div>
    );
  }

  if (!room.connected) {
    const clearEnded = async () => {
      leaving.current = true;
      try {
        apply(await api.leaveRoom(room.id));
      } catch {
        // Removing a room that no longer exists locally is still the right outcome.
      } finally {
        navigate("/rooms", { replace: true });
      }
    };
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <span className="flex size-11 items-center justify-center rounded-xl bg-accent-soft/70 text-accent-strong">
          <Clapperboard className="size-5" />
        </span>
        <h1 className="text-md font-semibold">{room.name} has ended</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          The host is no longer connected. You can start a new party or join another room with a
          code.
        </p>
        <div className="mt-1 flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void clearEnded()}>
            <ArrowLeft />
            Back to rooms
          </Button>
          <Button size="sm" onClick={() => navigate("/rooms?action=create")}>
            <Plus />
            New watch party
          </Button>
        </div>
      </div>
    );
  }

  const readiness = room.participants.filter((participant) => participant.ready).length;
  const onlineCount = room.participants.filter((participant) => participant.online).length;
  const selfParticipant = meParticipant;
  const externalActive = Boolean(external?.active);
  const externalPositionMs =
    external?.positionSec != null ? external.positionSec * 1000 : room.playback.positionMs;
  const externalDurationSec = external?.durationSec ?? room.media?.durationSec ?? 0;
  const externalProgress =
    externalDurationSec > 0
      ? Math.min(100, Math.max(0, (externalPositionMs / 1000 / externalDurationSec) * 100))
      : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border/70 px-3 mobile:h-14 mobile:gap-1.5 mobile:px-2">
        <button
          onClick={() => navigate("/rooms")}
          className="flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
          aria-label="Back to rooms"
        >
          <ArrowLeft className="size-4" />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Clapperboard className="hidden size-4 shrink-0 text-accent sm:block" />
          <StatusDot
            className="sm:hidden"
            status={room.connected ? "online" : "connecting"}
            pulse={room.connected}
          />
          <h1 className="min-w-0 truncate text-sm font-semibold">{room.name}</h1>
          <span className="sm:hidden">
            <span className="sr-only">{room.connected ? "Connected" : "Reconnecting"}</span>
          </span>
          <button
            onClick={() => void copy(room.code, "Room code")}
            className="hidden items-center gap-1 rounded border border-border px-1.5 py-0.5 font-mono text-2xs text-muted-foreground transition-colors hover:border-input hover:text-foreground sm:flex mobile:h-10 mobile:px-2.5 mobile:text-xs"
            title="Copy room code"
          >
            {room.code}
            <Copy className="size-2.5" />
          </button>
          <Badge variant={room.connected ? "success" : "warning"} className="hidden sm:inline-flex">
            <StatusDot status={room.connected ? "online" : "connecting"} />
            {room.connected ? "Connected" : "Reconnecting"}
          </Badge>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          <div className="mr-1 hidden items-center -space-x-1.5 md:flex">
            {room.participants.slice(0, 3).map((participant) => (
              <Avatar
                key={participant.peerId}
                name={participant.username}
                color={participant.avatarColor}
                src={participant.avatarData}
                size="xs"
                showPresence
                online={participant.online}
                className="ring-2 ring-background"
              />
            ))}
            {room.participants.length > 3 ? (
              <span className="flex size-5 items-center justify-center rounded-full bg-elevated text-[9px] text-muted-foreground ring-2 ring-background">
                +{room.participants.length - 3}
              </span>
            ) : null}
          </div>
          <span className="hidden text-2xs text-muted-foreground lg:inline">
            {onlineCount} online · {readiness} ready
          </span>
          {selfParticipant && selfParticipant.role === "guest" ? (
            <Button
              variant={selfParticipant.ready ? "secondary" : "primary"}
              size="xs"
              onClick={async () => {
                try {
                  apply(await api.setReady(room.id, !selfParticipant.ready));
                } catch (error) {
                  toast.error("Ready state was not updated", {
                    description: error instanceof Error ? error.message : undefined,
                  });
                }
              }}
            >
              {selfParticipant.ready ? <Check /> : null}
              {selfParticipant.ready ? "Ready" : "I'm ready"}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size={isMobilePlatform ? "icon-sm" : "xs"}
            aria-label="Invite people"
            onClick={() => setInviteOpen(true)}
          >
            <UserPlus />
            <span className="hidden sm:inline">Invite</span>
          </Button>
          {isHost ? (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => setSettingsOpen(true)}
              aria-label="Room settings"
            >
              <Settings2 className="size-4" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setLeaveOpen(true)}
            aria-label={isHost ? "End room" : "Leave room"}
          >
            <LogOut className="size-4" />
          </Button>
        </div>
      </header>

      {joinRequests.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-accent/20 bg-accent/[0.05] px-3 py-2 sm:gap-3 sm:px-4">
          <UserPlus className="size-3.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium">Waiting to join</p>
            <p className="truncate text-2xs text-muted-foreground">
              {joinRequests.map((request) => request.username).join(", ")} sent a request from this
              network.
            </p>
          </div>
          <div className="flex w-full items-center gap-1.5 sm:w-auto">
            {joinRequests.map((request) => (
              <div key={request.id} className="flex flex-1 items-center gap-1.5 sm:flex-none">
                <Button
                  size="xs"
                  variant="secondary"
                  className="flex-1 sm:flex-none"
                  onClick={async () => {
                    try {
                      apply(await api.respondJoinRequest(request.id, true));
                      toast.success(`${request.username} joined`);
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "Could not approve");
                    }
                  }}
                >
                  Admit
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="flex-1 sm:flex-none"
                  onClick={async () => {
                    try {
                      apply(await api.respondJoinRequest(request.id, false));
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "Could not decline");
                    }
                  }}
                >
                  Decline
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className={cn("flex min-h-0 flex-1", stackedMobile ? "flex-col" : "flex-row")}>
        <div
          className={cn(
            "flex min-w-0 flex-col gap-2 p-2.5",
            stackedMobile && chatOpen ? "shrink-0" : "min-h-0 flex-1",
          )}
        >
          <div
            className={cn(
              "min-h-0",
              stackedMobile && chatOpen
                ? src
                  ? "aspect-video shrink-0"
                  : "min-h-[190px] flex-1 basis-0"
                : "flex-1",
            )}
          >
            {externalActive ? (
              <div className="flex h-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0d1117]">
                <div className="flex flex-1 flex-col items-center justify-center gap-5 p-8 text-center">
                  <div className="flex size-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
                    <Film className="size-7 text-white/70" />
                  </div>
                  <div>
                    <p className="text-2xs uppercase tracking-[0.16em] text-white/40">
                      Playing in {external?.engine === "vlc" ? "VLC" : "mpv"}
                    </p>
                    <h2 className="mt-1.5 text-xl font-semibold text-white">
                      {room.media?.title ?? "No film selected"}
                    </h2>
                    <p className="mt-1 text-xs text-white/45">
                      {external?.paused ? "Paused" : "Playing"} · room sync stays active
                    </p>
                  </div>
                  <div className="w-full max-w-md">
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#5B91A3] transition-[width]"
                        style={{ width: `${externalProgress}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between font-mono text-2xs text-white/40">
                      <span>{formatDuration(externalPositionMs / 1000)}</span>
                      <span>
                        {externalDurationSec > 0 ? formatDuration(externalDurationSec) : "—"}
                      </span>
                    </div>
                  </div>
                  {canControl ? (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="icon"
                        aria-label={external?.paused ? "Play" : "Pause"}
                        onClick={() => {
                          const action = external?.paused ? "play" : "pause";
                          void command(action, externalPositionMs, room.playback.rate);
                          void sendExternal(action);
                        }}
                      >
                        {external?.paused ? <Play /> : <Pause />}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          const target = Math.max(
                            0,
                            externalPositionMs - settings.player.seekStepSec * 1000,
                          );
                          void command("seek", target, room.playback.rate);
                          void sendExternal("seek", target);
                        }}
                      >
                        −{settings.player.seekStepSec}s
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          const step = settings.player.seekStepSec * 1000;
                          const target =
                            externalDurationSec > 0
                              ? Math.min(
                                  externalDurationSec * 1000 - 1000,
                                  externalPositionMs + step,
                                )
                              : externalPositionMs + step;
                          void command("seek", target, room.playback.rate);
                          void sendExternal("seek", target);
                        }}
                      >
                        +{settings.player.seekStepSec}s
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
                  ) : null}
                </div>
                <div className="border-t border-white/10 px-4 py-2.5 text-center text-2xs text-white/40">
                  The external window handles picture and sound. Playback commands here are sent to
                  the room.
                </div>
              </div>
            ) : (
              <VideoPlayer
                src={src}
                title={room.media?.title ?? "No film selected"}
                subtitlePaths={subtitleTracks}
                mediaPath={mediaPath}
                syncMode={isHost ? "host" : "guest"}
                playback={room.playback}
                canControl={canControl}
                fallbackDurationSec={room.media?.durationSec ?? null}
                chatOpen={chatOpen}
                unreadCount={unread}
                onToggleChat={toggleChat}
                onCommand={(action, positionMs, rate) => void command(action, positionMs, rate)}
                onProgress={(positionMs) => reportProgress(positionMs)}
                onEnded={() => {
                  if (isHost && room.queue[0]) {
                    void api
                      .playQueueItem(room.id, room.queue[0].id)
                      .then(apply)
                      .catch(() => undefined);
                  }
                }}
                emptyTitle={
                  room.media
                    ? "This film is not on this device"
                    : isHost
                      ? "Choose a film for the room"
                      : "Waiting for the host to choose a film"
                }
                emptyDescription={
                  room.media
                    ? isMobilePlatform
                      ? `No local copy or host stream was found for “${room.media.fileName}”. Add it from your library on this device, or ask the host to send it through a transfer.`
                      : `No local copy or host stream was found for “${room.media.fileName}”. Add the folder containing it to your library, or ask the host to send it through a transfer.`
                    : isHost
                      ? "Everyone will play their own copy. Set a film to get started."
                      : "You can chat and share photos while you wait."
                }
                emptyAction={
                  isHost && !room.media ? (
                    <Button size="sm" onClick={() => setMediaPicker(true)}>
                      <Film />
                      Choose from library
                    </Button>
                  ) : isHost && room.media ? (
                    <Button size="sm" variant="secondary" onClick={() => setMediaPicker(true)}>
                      <Film />
                      Choose another film
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => navigate("/library")}>
                      Open library
                    </Button>
                  )
                }
              />
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-1.5 px-1 sm:flex-row sm:items-center sm:gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
              <Film className="size-3 shrink-0" />
              <span className="min-w-0 max-w-full truncate font-medium text-foreground">
                {room.media?.title ?? "No film selected"}
              </span>
              {room.media ? (
                <>
                  <span className="whitespace-nowrap">{formatBytes(room.media.sizeBytes)}</span>
                  <span className="whitespace-nowrap">
                    {room.playback.playing ? "Playing" : "Paused"}
                  </span>
                </>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1 sm:ml-auto sm:flex-nowrap">
              {externalEngine && mediaPath && canControl && !externalActive ? (
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={!isDesktop || launchingExternal}
                  onClick={() => void launchExternal()}
                >
                  {launchingExternal ? <Loader2 className="animate-spin" /> : <ExternalLink />}
                  Play in {externalEngine === "vlc" ? "VLC" : "mpv"}
                </Button>
              ) : null}
              {externalActive ? (
                <Button variant="ghost" size="xs" onClick={() => void stopExternal()}>
                  <Square />
                  Stop external
                </Button>
              ) : null}
              {downloadSrc && !isHost && !localSrc ? (
                <Badge variant="accent">
                  <Radio className="size-2.5" />
                  Live from host
                </Badge>
              ) : null}
              {matchedMedia && !isHost ? (
                <Badge variant="outline">
                  <Check className="size-2.5" />
                  Local copy · synced
                </Badge>
              ) : null}
              {downloadSrc && !matchedMedia && !isMobilePlatform ? (
                filmJob ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={!filmJob.id}
                    onClick={() => {
                      if (filmJob.id) void api.cancelDownload(filmJob.id);
                    }}
                    title="Cancel film download"
                  >
                    <Loader2 className="animate-spin" />
                    {filmDownloadPercent == null
                      ? "Downloading…"
                      : `${filmDownloadPercent}% · ${formatBytes(filmDownload?.receivedBytes ?? 0)}`}
                    <X />
                  </Button>
                ) : (
                  <Button variant="ghost" size="xs" onClick={() => void downloadFilm()}>
                    <ArrowDownToLine />
                    Download film
                  </Button>
                )
              ) : null}
              {isHost ? (
                <Button variant="ghost" size="xs" onClick={() => setMediaPicker(true)}>
                  <Film />
                  Change film
                </Button>
              ) : null}
              {room.queue.length > 0 ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setTab("queue");
                    if (!chatOpen) toggleChat();
                  }}
                >
                  Up next: {room.queue[0]?.title}
                </Button>
              ) : null}
              {!stackedMobile || !chatOpen ? (
                <Button variant="ghost" size="xs" onClick={toggleChat}>
                  <MessageSquare />
                  {chatOpen ? "Hide chat" : "Show chat"}
                  {unread > 0 ? <Badge variant="accent">{unread}</Badge> : null}
                </Button>
              ) : null}
              {!isMobilePlatform ? (
                <Tooltip content="Connection details">
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => {
                      setTab("connection");
                      if (!chatOpen) toggleChat();
                    }}
                    aria-label="Connection details"
                  >
                    <Wifi className="size-4" />
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          </div>
        </div>

        {chatOpen ? (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize chat panel"
              onMouseDown={(event) => {
                event.preventDefault();
                setResizing(true);
              }}
              className={cn(
                "w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-accent/30",
                resizing && "bg-accent/40",
                stackedMobile && "hidden",
              )}
            />
            <aside
              className={cn(
                "flex min-h-0 flex-col border-border/70",
                stackedMobile ? "flex-1 basis-0 border-t" : "shrink-0 border-l",
              )}
              style={
                stackedMobile
                  ? undefined
                  : { width: landscapePhone ? Math.min(panelWidth, 368) : panelWidth }
              }
            >
              <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border/70 px-1.5 mobile:h-12 mobile:gap-0.5 mobile:px-1.5">
                {(
                  [
                    { id: "chat", label: "Chat", icon: MessageSquare },
                    { id: "people", label: `People`, icon: Users, badge: room.participants.length },
                    {
                      id: "queue",
                      label: "Queue",
                      icon: Film,
                      badge: room.queue.length || undefined,
                    },
                    { id: "connection", label: "Status", icon: Radio },
                  ] as {
                    id: Tab;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                    badge?: number;
                  }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded px-0.5 text-2xs font-medium transition-colors mobile:h-10 mobile:gap-0.5 mobile:text-[11px]",
                      tab === item.id
                        ? "bg-elevated text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <item.icon className="size-3.5 shrink-0 mobile:size-4" />
                    <span className="truncate">{item.label}</span>
                    {item.badge ? (
                      <span className="text-[9px] text-muted-foreground">{item.badge}</span>
                    ) : null}
                    {!chatOpen && item.id === "chat" && unread > 0 ? (
                      <span className="size-1.5 rounded-full bg-accent" />
                    ) : null}
                  </button>
                ))}
                {isMobilePlatform && tab === "chat" ? (
                  <button
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent("seekplay:toggle-chat-search"))
                    }
                    className="flex size-10 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                    aria-label="Search messages"
                  >
                    <Search className="size-4" />
                  </button>
                ) : null}
                <button
                  onClick={toggleChat}
                  className="ml-0.5 flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
                  aria-label="Hide panel"
                >
                  <X className="size-3.5 mobile:size-4" />
                </button>
              </div>

              {tab === "chat" ? <ChatPanel room={room} onClose={toggleChat} /> : null}
              {tab === "people" ? (
                <PeoplePanel room={room} onInvite={() => setInviteOpen(true)} />
              ) : null}
              {tab === "queue" ? (
                <QueuePanel
                  room={room}
                  isHost={isHost}
                  onAdd={() => setQueuePicker(true)}
                  onPlay={async (itemId) => {
                    try {
                      apply(await api.playQueueItem(room.id, itemId));
                    } catch (error) {
                      toast.error("Could not start the queued film", {
                        description: error instanceof Error ? error.message : undefined,
                      });
                    }
                  }}
                  onRemove={async (itemId) => {
                    try {
                      apply(await api.removeFromQueue(room.id, itemId));
                    } catch (error) {
                      toast.error("Could not remove from queue", {
                        description: error instanceof Error ? error.message : undefined,
                      });
                    }
                  }}
                />
              ) : null}
              {tab === "connection" ? <ConnectionPanel room={room} /> : null}
            </aside>
          </>
        ) : null}
      </div>

      <MediaPicker
        open={mediaPicker}
        onOpenChange={setMediaPicker}
        library={snapshot.library}
        onSelect={(item) => void setMedia(item.path)}
      />
      <MediaPicker
        open={queuePicker}
        onOpenChange={setQueuePicker}
        library={snapshot.library}
        title="Add to queue"
        description="Queued titles play after the current film ends."
        actionLabel="Add to queue"
        onSelect={async (item) => {
          try {
            apply(await api.addToQueue(room.id, item.path));
            toast.success("Added to queue", { description: item.title });
          } catch (error) {
            toast.error("Could not add to queue", {
              description: error instanceof Error ? error.message : undefined,
            });
          }
        }}
      />

      <InviteDialog open={inviteOpen} onOpenChange={setInviteOpen} room={room} onCopy={copy} />
      {isHost ? (
        <RoomSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} room={room} />
      ) : null}

      <Dialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{isHost ? "End this room?" : "Leave this room?"}</DialogTitle>
            <DialogDescription>
              {isHost
                ? "Everyone will be disconnected and the invitation will stop working. Local playback on each device is not affected."
                : "You can rejoin later with the same invitation if the room is still open."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setLeaveOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void leave()}>
              <LogOut />
              {isHost ? "End room" : "Leave room"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PeoplePanel({ room, onInvite }: { room: Room; onInvite: () => void }) {
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const me = snapshot.identity.peerId;
  const sorted = [...room.participants].sort((a, b) =>
    a.role === "host" ? -1 : b.role === "host" ? 1 : a.username.localeCompare(b.username),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
        <p className="text-2xs text-muted-foreground">
          {room.participants.length} of {room.maxParticipants} seats
        </p>
        <Button variant="ghost" size="xs" onClick={onInvite}>
          <UserPlus />
          Invite
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-slim">
        {sorted.map((participant) => (
          <div
            key={participant.peerId}
            className="flex items-start gap-2.5 border-b border-border/50 px-3 py-2.5 last:border-0"
          >
            <Avatar
              name={participant.username}
              color={participant.avatarColor}
              src={participant.avatarData}
              size="md"
              showPresence
              online={participant.online}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-xs font-medium">{participant.username}</p>
                {participant.peerId === me ? (
                  <span className="text-[10px] text-muted-foreground">(you)</span>
                ) : null}
                {participant.role === "host" ? <Badge variant="accent">Host</Badge> : null}
                {participant.ready ? (
                  <Badge variant="success">Ready</Badge>
                ) : (
                  <Badge variant="outline">Not ready</Badge>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1">
                  <StatusDot status={participant.online ? "online" : "offline"} />
                  {participant.online ? "Online" : "Offline"}
                </span>
                <span className="tabular-nums">
                  {participant.rttMs != null ? `${participant.rttMs} ms` : "—"}
                </span>
                <QualityIndicator
                  quality={participant.quality}
                  transport={participant.transport}
                  showTransport={false}
                />
                {participant.driftMs != null ? (
                  <span
                    className={cn(
                      "tabular-nums",
                      Math.abs(participant.driftMs) > 400 ? "text-warning" : "text-success",
                    )}
                  >
                    drift {participant.driftMs > 0 ? "+" : ""}
                    {participant.driftMs} ms
                  </span>
                ) : null}
              </div>
              {participant.role === "host" ? (
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Controls playback for the room
                </p>
              ) : room.permissions.guestsControlPlayback ? (
                <p className="mt-1 text-[10px] text-accent/80">Can control playback</p>
              ) : null}
            </div>
            {participant.peerId === me && participant.role === "guest" ? (
              <button
                onClick={async () => {
                  try {
                    apply(await api.setReady(room.id, !participant.ready));
                  } catch (error) {
                    toast.error(
                      error instanceof Error ? error.message : "Could not update ready state",
                    );
                  }
                }}
                className={cn(
                  "shrink-0 rounded border px-1.5 py-0.5 text-[10px] transition-colors mobile:min-h-9 mobile:px-3 mobile:text-xs",
                  participant.ready
                    ? "border-success/30 text-success"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {participant.ready ? "Stand down" : "Ready up"}
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <div className="border-t border-border/60 p-3 text-2xs leading-relaxed text-muted-foreground">
        <p className="mb-1 font-medium text-foreground">Room permissions</p>
        <p>
          {room.permissions.guestsControlPlayback
            ? "Guests can control playback."
            : "Only the host controls playback."}
        </p>
        <p>
          {room.permissions.guestsCanChat ? "Guests can chat." : "Guest chat is off."}{" "}
          {room.permissions.guestsCanShareImages ? "Photos allowed." : "Photos off."}
        </p>
        <p>Attachments up to {room.permissions.maxFileMb} MB.</p>
      </div>
    </div>
  );
}

function QueuePanel({
  room,
  isHost,
  onAdd,
  onPlay,
  onRemove,
}: {
  room: Room;
  isHost: boolean;
  onAdd: () => void;
  onPlay: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
        <div>
          <p className="text-2xs font-medium">Up next</p>
          <p className="text-[10px] text-muted-foreground">
            {room.queue.length} {room.queue.length === 1 ? "film" : "films"} queued
          </p>
        </div>
        {isHost ? (
          <Button variant="ghost" size="xs" onClick={onAdd}>
            <Plus />
            Add
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-slim">
        {room.queue.length === 0 ? (
          <EmptyState
            icon={Film}
            title="Queue is empty"
            description={
              isHost
                ? "Add films to keep the night going after this one ends."
                : "The host can queue films here."
            }
            action={
              isHost ? (
                <Button variant="secondary" size="sm" onClick={onAdd}>
                  <Plus />
                  Add a film
                </Button>
              ) : undefined
            }
            compact
            className="m-3 border-0"
          />
        ) : (
          room.queue.map((item, index) => (
            <div
              key={item.id}
              className="group flex items-center gap-2 border-b border-border/50 px-3 py-2 last:border-0"
            >
              <span className="w-4 text-center font-mono text-2xs text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs">{item.title}</p>
                <p className="truncate text-[10px] text-muted-foreground">
                  {formatBytes(item.sizeBytes)} · added by {item.addedBy}
                </p>
              </div>
              {isHost ? (
                <>
                  <button
                    onClick={() => onPlay(item.id)}
                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-accent hover:bg-accent/10 mobile:min-h-9 mobile:px-3 mobile:text-xs"
                  >
                    Play now
                  </button>
                  <button
                    onClick={() => onRemove(item.id)}
                    className="flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-opacity hover:text-danger sm:opacity-0 sm:group-hover:opacity-100"
                    aria-label="Remove from queue"
                  >
                    <X className="size-3.5 mobile:size-4" />
                  </button>
                </>
              ) : null}
            </div>
          ))
        )}
      </div>
      <div className="border-t border-border/60 p-3 text-[10px] leading-relaxed text-muted-foreground">
        Everyone needs a local copy of each queued film for synchronized playback.
      </div>
    </div>
  );
}

function ConnectionPanel({ room }: { room: Room }) {
  const snapshot = useAppStore((state) => state.snapshot);
  const me = room.participants.find(
    (participant) => participant.peerId === snapshot.identity.peerId,
  );
  const host = room.participants.find((participant) => participant.role === "host");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-slim">
      <div className="space-y-3 p-3">
        <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-2xs font-medium">Room connection</span>
            <Badge variant={room.connected ? "success" : "warning"}>
              <StatusDot status={room.connected ? "online" : "connecting"} />
              {room.connected ? "Connected" : "Recovering"}
            </Badge>
          </div>
          <dl className="space-y-1.5 text-2xs">
            <Row
              label="Transport"
              value={
                me?.transport === "relay"
                  ? "Relay · ChaCha20-Poly1305"
                  : me?.transport === "none"
                    ? "Local"
                    : "TCP · ChaCha20-Poly1305"
              }
            />
            <Row label="Ping" value={me?.rttMs != null ? `${me.rttMs} ms` : "Unavailable"} />
            <Row label="Host" value={host?.username ?? room.hostName} />
            <Row label="Relay" value={me?.transport === "relay" ? "In use" : "Standby"} />
            <Row label="Last sync" value={formatRelativeTime(room.playback.updatedAt)} />
            <Row label="Sequence" value={String(room.playback.seq)} />
          </dl>
        </div>
        {me?.role === "guest" ? (
          <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3 text-2xs leading-relaxed text-muted-foreground">
            <p className="mb-1 font-medium text-foreground">Playback sync</p>
            <p>
              Small drift is corrected silently. Seek only happens when drift exceeds about 1.6
              seconds.
            </p>
            {me.driftMs != null ? (
              <p className="mt-1">
                Current drift: <span className="tabular-nums text-foreground">{me.driftMs} ms</span>
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
          <p className="mb-2 text-2xs font-medium">Participants</p>
          <div className="space-y-1.5">
            {room.participants.map((participant) => (
              <div key={participant.peerId} className="flex items-center gap-2 text-2xs">
                <Avatar
                  name={participant.username}
                  color={participant.avatarColor}
                  src={participant.avatarData}
                  size="xs"
                />
                <span className="min-w-0 flex-1 truncate">{participant.username}</span>
                <span className="tabular-nums text-muted-foreground">
                  {participant.rttMs != null ? `${participant.rttMs} ms` : "—"}
                </span>
                <QualityIndicator
                  quality={participant.quality}
                  transport={participant.transport}
                  showTransport={false}
                />
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-border/70 p-3 text-[10px] leading-relaxed text-muted-foreground">
          <Shield className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Messages and playback events are authenticated and sent directly. If the connection
            drops, local playback continues and the room reconnects automatically.
          </span>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="truncate text-right text-foreground">{value}</dd>
    </div>
  );
}

function InviteDialog({
  open,
  onOpenChange,
  room,
  onCopy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: Room;
  onCopy: (value: string, label: string) => void;
}) {
  const snapshot = useAppStore((state) => state.snapshot);
  const invite = room.invite;
  const inviteText = invite
    ? `${snapshot.settings.username || "Someone"} invited you to “${room.name}” on SeekPlay.\nCode: ${room.code}\n${invite.link}`
    : `${snapshot.settings.username || "Someone"} invited you to “${room.name}” on SeekPlay.\nCode: ${room.code}`;
  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Join “${room.name}” on SeekPlay`,
          text: inviteText,
          url: invite?.link,
        });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    await navigator.clipboard.writeText(inviteText);
    toast.success("Invitation copied");
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Invite people</DialogTitle>
          <DialogDescription>
            Share the code or link with people on this network. New guests always need your approval
            unless they present the invitation token.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex-1 rounded-md border border-border bg-[hsl(var(--background))] px-3 py-2 font-mono text-md font-semibold tracking-[0.12em]">
              {room.code}
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void onCopy(room.code, "Room code")}
            >
              <Copy />
              Copy
            </Button>
          </div>
          {invite ? (
            <div>
              <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Invitation link
              </p>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={invite.link}
                  className="font-mono text-2xs"
                  onFocus={(event) => event.target.select()}
                />
                <Button
                  variant="secondary"
                  size="icon-sm"
                  onClick={() => void onCopy(invite.link, "Invitation link")}
                  aria-label="Copy invitation link"
                >
                  <Link2 />
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-2xs text-muted-foreground">
              Only the host can share a full invitation link. Use the room code to invite people
              nearby.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
            <div className="space-y-2">
              <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Online nearby
              </p>
              {snapshot.peers.filter((peer) => peer.online && peer.id !== snapshot.identity.peerId)
                .length === 0 ? (
                <p className="text-2xs text-muted-foreground">
                  No other devices found. Ask them to open Discover.
                </p>
              ) : (
                snapshot.peers
                  .filter((peer) => peer.online && peer.id !== snapshot.identity.peerId)
                  .slice(0, 4)
                  .map((peer) => (
                    <div
                      key={peer.id}
                      className="flex items-center gap-2 rounded-md border border-border/70 px-2 py-1.5"
                    >
                      <Avatar
                        name={peer.username}
                        color={peer.avatarColor}
                        src={peer.avatarData}
                        size="xs"
                        showPresence
                        online
                      />
                      <span className="min-w-0 flex-1 truncate text-2xs">{peer.username}</span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Invite ${peer.username}`}
                        onClick={async () => {
                          try {
                            await api.inviteFriendToRoom(room.id, peer.id);
                            toast.success(`Invitation sent to ${peer.username}`);
                          } catch (error) {
                            toast.error(
                              error instanceof Error
                                ? error.message
                                : "Invitation could not be sent",
                            );
                          }
                        }}
                      >
                        <Link2 />
                      </Button>
                    </div>
                  ))
              )}
            </div>
            {invite ? (
              <div className="flex flex-col items-center justify-center rounded-lg bg-white p-2">
                <QRCodeSVG
                  value={invite.link}
                  size={104}
                  bgColor="#ffffff"
                  fgColor="#0B0D12"
                  level="M"
                />
                <p className="mt-1 text-[9px] uppercase tracking-wider text-neutral-500">
                  Scan to join
                </p>
              </div>
            ) : null}
          </div>
        </DialogBody>
        <DialogFooter className="flex-wrap">
          <Button variant="secondary" size="sm" className="flex-1 sm:flex-none" onClick={() => void share()}>
            <Share2 />
            Share invite
          </Button>
          <Button size="sm" className="flex-1 sm:flex-none" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RoomSettingsDialog({
  open,
  onOpenChange,
  room,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: Room;
}) {
  const apply = useAppStore((state) => state.apply);
  const [name, setName] = useState(room.name);
  const [description, setDescription] = useState(room.description);
  const [permissions, setPermissions] = useState(room.permissions);
  const [discoverable, setDiscoverable] = useState(room.discoverable);
  const [max, setMax] = useState(room.maxParticipants);
  const [saving, setSaving] = useState(false);
  const initializedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedFor.current = null;
      return;
    }
    if (initializedFor.current === room.id) return;
    initializedFor.current = room.id;
    setName(room.name);
    setDescription(room.description);
    setPermissions(room.permissions);
    setDiscoverable(room.discoverable);
    setMax(room.maxParticipants);
  }, [open, room]);

  const save = async () => {
    setSaving(true);
    try {
      const config: RoomConfig = {
        name,
        description,
        maxParticipants: max,
        password: "",
        keepExistingPassword: true,
        discoverable,
        playbackMode: room.playbackMode,
        permissions,
      };
      apply(await api.updateRoom(room.id, config));
      toast.success("Room settings saved");
      onOpenChange(false);
    } catch (error) {
      toast.error("Settings were not saved", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Room settings</DialogTitle>
          <DialogDescription>Changes apply to everyone in the room immediately.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium" htmlFor="room-settings-name">
              Room name
            </label>
            <Input
              id="room-settings-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={48}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium" htmlFor="room-settings-description">
              Description
            </label>
            <Textarea
              id="room-settings-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={160}
              className="min-h-[60px]"
            />
          </div>
          <div className="divide-y divide-border/60 rounded-lg border border-border/70 px-3">
            <SettingRow
              title="Guests can control playback"
              description="Allow guests to play, pause and seek."
            >
              <Switch
                checked={permissions.guestsControlPlayback}
                onCheckedChange={(value) =>
                  setPermissions((current) => ({ ...current, guestsControlPlayback: value }))
                }
              />
            </SettingRow>
            <SettingRow title="Guest chat" description="Guests can send messages.">
              <Switch
                checked={permissions.guestsCanChat}
                onCheckedChange={(value) =>
                  setPermissions((current) => ({ ...current, guestsCanChat: value }))
                }
              />
            </SettingRow>
            <SettingRow title="Guest photos" description="Guests can send images.">
              <Switch
                checked={permissions.guestsCanShareImages}
                onCheckedChange={(value) =>
                  setPermissions((current) => ({ ...current, guestsCanShareImages: value }))
                }
              />
            </SettingRow>
            <SettingRow title="Guest files" description="Guests can offer file transfers.">
              <Switch
                checked={permissions.guestsCanShareFiles}
                onCheckedChange={(value) =>
                  setPermissions((current) => ({ ...current, guestsCanShareFiles: value }))
                }
              />
            </SettingRow>
            <SettingRow title="Discoverable" description="Show this room in nearby discovery.">
              <Switch checked={discoverable} onCheckedChange={setDiscoverable} />
            </SettingRow>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border/70 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium">Maximum participants</p>
              <p className="text-2xs text-muted-foreground">
                Current guests are not removed if you lower this.
              </p>
            </div>
            <Input
              type="number"
              min={2}
              max={16}
              value={max}
              onChange={(event) =>
                setMax(Math.max(2, Math.min(16, Number(event.target.value) || 2)))
              }
              className="h-8 w-16 text-center text-xs"
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="flex-1 sm:flex-none" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" className="flex-1 sm:flex-none" onClick={() => void save()} loading={saving}>
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

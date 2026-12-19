import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import {
  Clapperboard,
  Film,
  FolderOpen,
  FolderPlus,
  Grid2X2,
  Heart,
  List,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader, SegmentedControl } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge, EmptyState, Progress } from "@/components/ui/primitives";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MediaArtwork } from "@/features/library/media-artwork";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { cn, formatBytes, formatDuration, formatRelativeTime } from "@/lib/utils";
import { VIDEO_EXTENSIONS } from "@/lib/media-extensions";
import type { MediaItem } from "@/types";

type Filter = "all" | "continue" | "favorites" | "history";

export function LibraryPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<"added" | "title" | "lastPlayed" | "duration">("added");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [scanning, setScanning] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [selected, setSelected] = useState<MediaItem | null>(null);

  const selectedId = params.get("media");
  useEffect(() => {
    if (selectedId) {
      const item = snapshot.library.find((entry) => entry.id === selectedId);
      if (item) setSelected(item);
    }
  }, [selectedId, snapshot.library]);

  const items = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = snapshot.library.filter((item) => {
      if (term && !`${item.title} ${item.folder} ${item.format}`.toLowerCase().includes(term))
        return false;
      if (filter === "continue") return item.progressSec > 0 && !item.finished;
      if (filter === "favorites") return item.favorite;
      if (filter === "history") return Boolean(item.lastPlayedAt);
      return true;
    });
    return filtered.sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title);
      if (sort === "duration") return (b.durationSec ?? 0) - (a.durationSec ?? 0);
      if (sort === "lastPlayed") return (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? "");
      return b.addedAt.localeCompare(a.addedAt);
    });
  }, [filter, search, snapshot.library, sort]);

  const addFolder = async () => {
    if (!isDesktop) {
      toast.info("Folder access is available in the desktop app");
      return;
    }
    if (isMobilePlatform) {
      let picked: string | string[] | null = null;
      try {
        picked = await open({
          multiple: true,
          pickerMode: "video",
          filters: [{ name: "Videos", extensions: VIDEO_EXTENSIONS }],
        });
      } catch (error) {
        toast.error("Videos could not be picked", {
          description: error instanceof Error ? error.message : undefined,
        });
        return;
      }
      const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
      const first = paths[0];
      if (!first) return;
      const folder = first.replace(/[\\/][^\\/]+$/, "");
      setScanning(true);
      try {
        await api.addMediaFolder(folder);
        const latest = await api.scanLibrary();
        apply(latest);
        toast.success("Videos added", {
          description: `${latest.library.length} titles in your library.`,
        });
        setFolderOpen(false);
      } catch (error) {
        toast.error("Videos could not be added", {
          description: error instanceof Error ? error.message : undefined,
        });
      } finally {
        setScanning(false);
      }
      return;
    }
    const picked = await open({ directory: true, multiple: true });
    const folders = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (folders.length === 0) return;
    setScanning(true);
    try {
      let latest = snapshot;
      for (const folder of folders) latest = await api.addMediaFolder(folder);
      apply(latest);
      toast.success("Folder added", {
        description: `${latest.library.length} titles in your library.`,
      });
      setFolderOpen(false);
    } catch (error) {
      toast.error("Folder could not be added", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setScanning(false);
    }
  };

  const rescan = async () => {
    setScanning(true);
    try {
      apply(await api.scanLibrary());
      toast.success("Library refreshed");
    } catch (error) {
      toast.error("Scan failed", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setScanning(false);
    }
  };

  const toggleFavorite = async (item: MediaItem) => {
    try {
      apply(await api.toggleFavoriteMedia(item.id));
    } catch (error) {
      toast.error("Favorite was not updated", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const chooseArtwork = async (item: MediaItem) => {
    if (!isDesktop) {
      toast.info("Custom artwork is available in the desktop app");
      return;
    }
    const picked = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (typeof picked !== "string") return;
    try {
      const next = await api.setMediaArtwork(item.id, picked);
      apply(next);
      const refreshed = next.library.find((entry) => entry.id === item.id);
      if (refreshed) setSelected(refreshed);
      toast.success("Artwork updated");
    } catch (error) {
      toast.error("Artwork not updated", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const forget = async (item: MediaItem) => {
    const next = await api.forgetMedia(item.id);
    apply(next);
    setSelected(null);
    closeDialog();
    toast.success("Removed from library", { description: "The file was not deleted." });
  };

  const closeDialog = () => {
    const next = new URLSearchParams(params);
    next.delete("media");
    setParams(next, { replace: true });
    setSelected(null);
  };

  return (
    <PageContainer wide>
      <PageHeader
        title="Movie library"
        description={`${snapshot.library.length} ${snapshot.library.length === 1 ? "title" : "titles"} across ${snapshot.settings.mediaFolders.length} ${snapshot.settings.mediaFolders.length === 1 ? "folder" : "folders"}.`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={rescan} loading={scanning}>
              <RefreshCw />
              Rescan
            </Button>
            <Button size="sm" onClick={() => setFolderOpen(true)}>
              <FolderPlus />
              {isMobilePlatform ? "Add videos" : "Add folder"}
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-auto">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search titles or folders"
            className="h-8 pl-8 text-xs mobile:h-11 mobile:pl-9 mobile:text-base"
            aria-label="Search library"
          />
        </div>
        <SegmentedControl
          size="sm"
          options={[
            { value: "all", label: "All" },
            { value: "continue", label: "Continue" },
            { value: "favorites", label: "Favorites" },
            { value: "history", label: "History" },
          ]}
          value={filter}
          onChange={setFilter}
        />
        <div className="ml-auto flex items-center gap-2 mobile:ml-0 mobile:w-full mobile:justify-between">
          <Select value={sort} onValueChange={(value) => setSort(value as typeof sort)}>
            <SelectTrigger className="h-8 w-[148px] text-xs mobile:h-10 mobile:w-[180px] mobile:text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="added">Recently added</SelectItem>
              <SelectItem value="title">Title A–Z</SelectItem>
              <SelectItem value="lastPlayed">Recently played</SelectItem>
              <SelectItem value="duration">Longest</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex items-center gap-0.5 rounded-md border border-border bg-[hsl(var(--muted))] p-0.5">
            <button
              onClick={() => setView("grid")}
              className={cn(
                "flex size-7 items-center justify-center rounded mobile:size-10",
                view === "grid"
                  ? "bg-elevated text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              aria-label="Grid view"
            >
              <Grid2X2 className="size-3.5 mobile:size-4" />
            </button>
            <button
              onClick={() => setView("list")}
              className={cn(
                "flex size-7 items-center justify-center rounded mobile:size-10",
                view === "list"
                  ? "bg-elevated text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
              aria-label="List view"
            >
              <List className="size-3.5 mobile:size-4" />
            </button>
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={snapshot.library.length === 0 ? FolderOpen : Film}
          title={snapshot.library.length === 0 ? "Your library is empty" : "Nothing matches"}
          description={
            snapshot.library.length === 0
              ? isMobilePlatform
                ? "Add videos from this device. SeekPlay copies them into its private folder so they play offline."
                : "Add a folder with films or series. SeekPlay indexes the files where they are — nothing is copied."
              : "Try a different search or filter."
          }
          action={
            snapshot.library.length === 0 ? (
              <Button size="sm" onClick={() => setFolderOpen(true)}>
                <FolderPlus />
                {isMobilePlatform ? "Add videos" : "Add media folder"}
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : view === "grid" ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
          {items.map((item) => {
            const progress = item.durationSec
              ? Math.min(100, (item.progressSec / item.durationSec) * 100)
              : 0;
            return (
              <div key={item.id} className="group min-w-0">
                <button
                  onClick={() => setSelected(item)}
                  className="block w-full text-left"
                  aria-label={`Open ${item.title}`}
                >
                  <div className="relative">
                    <MediaArtwork
                      item={item}
                      className="transition-all duration-200 group-hover:border-input group-hover:shadow-[0_12px_30px_-12px_hsl(0_0%_0%/0.8)]"
                      overlay={
                        <>
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
                            <span className="flex size-10 items-center justify-center rounded-full bg-white/10 backdrop-blur-sm">
                              <Play className="ml-0.5 size-4 fill-white text-white" />
                            </span>
                          </span>
                          {item.favorite ? (
                            <span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-black/45 text-danger">
                              <Heart className="size-3 fill-danger" />
                            </span>
                          ) : null}
                          {progress > 0 && !item.finished ? (
                            <span className="absolute inset-x-2 bottom-2 h-[3px] overflow-hidden rounded-full bg-black/50">
                              <span
                                className="block h-full rounded-full bg-accent"
                                style={{ width: `${progress}%` }}
                              />
                            </span>
                          ) : null}
                        </>
                      }
                    />
                  </div>
                </button>
                <div className="mt-2 flex items-start gap-1">
                  <button onClick={() => setSelected(item)} className="min-w-0 flex-1 text-left">
                    <p className="line-clamp-2 text-xs font-medium text-foreground mobile:text-sm">{item.title}</p>
                    <p className="mt-0.5 text-2xs text-muted-foreground mobile:text-xs">
                      {item.width && item.height ? `${item.height}p` : item.format} ·{" "}
                      {formatDuration(item.durationSec ?? 0)}
                    </p>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-elevated hover:text-foreground lg:opacity-0 lg:group-hover:opacity-100 mobile:size-10"
                        aria-label="Media actions"
                      >
                        <MoreHorizontal className="size-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <MediaMenu
                      item={item}
                      onPlay={() => navigate(`/watch/${item.id}`)}
                      onFavorite={() => void toggleFavorite(item)}
                      onArtwork={() => void chooseArtwork(item)}
                      onDetails={() => setSelected(item)}
                    />
                  </DropdownMenu>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
          <div className="hidden grid-cols-[1.8fr_1fr_90px_90px_110px_40px] gap-3 border-b border-border/70 px-4 py-2 text-2xs font-medium uppercase tracking-wider text-muted-foreground md:grid">
            <span>Title</span>
            <span>Folder</span>
            <span>Quality</span>
            <span>Size</span>
            <span>Last played</span>
            <span />
          </div>
          {items.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border/50 px-4 py-2.5 transition-colors last:border-0 hover:bg-elevated/25 md:grid-cols-[1.8fr_1fr_90px_90px_110px_40px]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="w-10 shrink-0">
                  <MediaArtwork item={item} variant="wide" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-medium">{item.title}</p>
                    {item.progressSec > 0 && !item.finished ? (
                      <Badge variant="accent">
                        {Math.round(
                          (item.durationSec ? item.progressSec / item.durationSec : 0) * 100,
                        )}
                        %
                      </Badge>
                    ) : null}
                  </div>
                  <p className="truncate text-2xs text-muted-foreground">
                    {item.format} · {formatDuration(item.durationSec ?? 0)} · {formatBytes(item.sizeBytes)}
                  </p>
                </div>
              </div>
              <p className="hidden truncate text-2xs text-muted-foreground md:block">{item.folder}</p>
              <p className="hidden text-2xs text-muted-foreground md:block">
                {item.width && item.height ? `${item.width}×${item.height}` : "—"}
              </p>
              <p className="hidden text-2xs text-muted-foreground md:block">{formatBytes(item.sizeBytes)}</p>
              <p className="hidden text-2xs text-muted-foreground md:block">
                {item.lastPlayedAt ? formatRelativeTime(item.lastPlayedAt) : "Never"}
              </p>
              <div className="flex justify-end">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-elevated hover:text-foreground mobile:size-10"
                      aria-label="Media actions"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <MediaMenu
                    item={item}
                    onPlay={() => navigate(`/watch/${item.id}`)}
                    onFavorite={() => void toggleFavorite(item)}
                    onArtwork={() => void chooseArtwork(item)}
                    onDetails={() => setSelected(item)}
                  />
                </DropdownMenu>
              </div>
            </div>
          ))}
        </div>
      )}

      {snapshot.settings.mediaFolders.length > 0 ? (
        <div className="mt-6 rounded-xl border border-border/70 bg-card/50 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
              Indexed folders
            </p>
            <Button variant="ghost" size="xs" onClick={() => setFolderOpen(true)}>
              <FolderPlus />
              Add
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {snapshot.settings.mediaFolders.map((folder) => (
              <div
                key={folder}
                className="flex items-center gap-1.5 rounded-md border border-border/70 px-2 py-1"
              >
                <FolderOpen className="size-3 text-muted-foreground" />
                <span className="max-w-[260px] truncate text-2xs text-muted-foreground">
                  {folder}
                </span>
                <button
                  className="text-muted-foreground/60 hover:text-danger"
                  aria-label={`Remove ${folder}`}
                  onClick={async () => {
                    try {
                      apply(await api.removeMediaFolder(folder));
                      toast.success("Folder removed", {
                        description: "Files on disk were not changed.",
                      });
                    } catch (error) {
                      toast.error(
                        error instanceof Error ? error.message : "Folder could not be removed",
                      );
                    }
                  }}
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <Dialog open={folderOpen} onOpenChange={setFolderOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{isMobilePlatform ? "Add videos" : "Add media folder"}</DialogTitle>
            <DialogDescription>
              {isMobilePlatform
                ? "Pick videos from your device. SeekPlay copies them into its private library folder so they stay available offline. They are never uploaded."
                : "SeekPlay reads video and subtitle files in this folder and its subfolders. Files are never moved or uploaded."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="flex items-start gap-2 rounded-lg border border-border bg-[hsl(var(--background))] p-3 text-2xs leading-relaxed text-muted-foreground">
              <FolderOpen className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Supported containers: MKV, MP4, WebM, AVI, MOV, M4V. Text subtitles (.srt, .vtt,
                .ass, .ssa) and image subtitles (.sup, .idx/.sub, .mks, .dvb) load automatically.
              </span>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setFolderOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void addFolder()} loading={scanning}>
              {isMobilePlatform ? <Upload /> : <FolderOpen />}
              {isMobilePlatform ? "Choose videos" : "Choose folder"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selected)} onOpenChange={(value) => !value && closeDialog()}>
        <DialogContent size="lg" className="overflow-hidden p-0">
          {selected ? (
            <div className="grid md:grid-cols-[220px_1fr]">
              <div className="border-b border-border/70 p-4 md:border-b-0 md:border-r">
                <MediaArtwork item={selected} />
                <div className="mt-3 space-y-1.5 text-2xs text-muted-foreground">
                  <MetaRow label="Format" value={selected.format || "Unknown"} />
                  <MetaRow label="Size" value={formatBytes(selected.sizeBytes)} />
                  <MetaRow
                    label="Duration"
                    value={selected.durationSec ? formatDuration(selected.durationSec) : "Unknown"}
                  />
                  <MetaRow
                    label="Resolution"
                    value={
                      selected.width && selected.height
                        ? `${selected.width}×${selected.height}`
                        : "Unknown"
                    }
                  />
                  <MetaRow label="Added" value={formatRelativeTime(selected.addedAt)} />
                </div>
              </div>
              <div className="flex min-w-0 flex-col">
                <div className="p-5 pb-3">
                  <div className="mb-1 flex items-start gap-2 pr-8">
                    <h2 className="text-md font-semibold tracking-[-0.01em]">{selected.title}</h2>
                    {selected.favorite ? (
                      <Heart className="mt-0.5 size-3.5 shrink-0 fill-danger text-danger" />
                    ) : null}
                  </div>
                  <p className="break-all font-mono text-2xs text-muted-foreground">
                    {selected.path}
                  </p>
                  {selected.progressSec > 0 ? (
                    <div className="mt-4">
                      <div className="mb-1.5 flex items-center justify-between text-2xs text-muted-foreground">
                        <span>{selected.finished ? "Finished" : "Resume point"}</span>
                        <span>
                          {formatDuration(selected.progressSec)} /{" "}
                          {formatDuration(selected.durationSec ?? 0)}
                        </span>
                      </div>
                      <Progress
                        value={
                          selected.durationSec
                            ? (selected.progressSec / selected.durationSec) * 100
                            : 0
                        }
                      />
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2 px-5">
                  <Button size="sm" onClick={() => navigate(`/watch/${selected.id}`)}>
                    <Play />
                    {selected.progressSec > 0 && !selected.finished ? "Resume" : "Play"}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      closeDialog();
                      navigate(
                        snapshot.activeRoomId
                          ? `/rooms/${snapshot.activeRoomId}?media=${selected.id}`
                          : `/rooms?action=create&media=${selected.id}`,
                      );
                    }}
                  >
                    <Clapperboard />
                    Watch in a room
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void toggleFavorite(selected)}>
                    <Heart className={selected.favorite ? "fill-danger text-danger" : ""} />
                    {selected.favorite ? "Unfavorite" : "Favorite"}
                  </Button>
                </div>
                <div className="mt-4 space-y-3 px-5">
                  <div>
                    <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                      Subtitles
                    </p>
                    {selected.subtitles.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No external subtitle files found next to this media.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {selected.subtitles.map((subtitle) => (
                          <div
                            key={subtitle}
                            className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-2xs"
                          >
                            <Film className="size-3 text-muted-foreground" />
                            <span className="truncate">{subtitle}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pb-1">
                    <Button variant="ghost" size="xs" onClick={() => void chooseArtwork(selected)}>
                      <Upload />
                      Set artwork
                    </Button>
                    {!isMobilePlatform ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          if (isDesktop) void api.revealPath(selected.path);
                          else toast.info("Available in the desktop app");
                        }}
                      >
                        <FolderOpen />
                        Show in folder
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between border-t border-border/70 px-5 py-3">
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-danger hover:text-danger"
                    onClick={() => void forget(selected)}
                  >
                    <Trash2 />
                    Remove from library
                  </Button>
                  <Button variant="secondary" size="sm" onClick={closeDialog}>
                    Close
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function MediaMenu({
  item,
  onPlay,
  onFavorite,
  onArtwork,
  onDetails,
}: {
  item: MediaItem;
  onPlay: () => void;
  onFavorite: () => void;
  onArtwork: () => void;
  onDetails: () => void;
}) {
  return (
    <DropdownMenuContent align="end">
      <DropdownMenuItem onSelect={onPlay}>
        <Play />
        Play
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onDetails}>
        <Pause />
        Details
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onFavorite}>
        <Heart />
        {item.favorite ? "Remove favorite" : "Add favorite"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onArtwork}>
        <Upload />
        Set artwork
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(item.path)}>
        <Film />
        Copy path
      </DropdownMenuItem>
    </DropdownMenuContent>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span>{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}

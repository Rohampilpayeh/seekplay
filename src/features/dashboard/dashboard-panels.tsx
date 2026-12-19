import { ArrowRight, ChevronRight, Clapperboard, FolderPlus, Play, Users } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { MediaArtwork, PlayOverlay } from "@/features/library/media-artwork";
import { formatDuration, formatRelativeTime } from "@/lib/utils";
import { isMobilePlatform } from "@/services/bridge";
import type { MediaItem, Room } from "@/types";

export function progressOf(item: MediaItem): number {
  if (!item.durationSec) return 0;
  return Math.min(100, (item.progressSec / item.durationSec) * 100);
}

export function FeaturedPanel({
  item,
  onPlay,
  onParty,
  onAddFolder,
}: {
  item: MediaItem | null;
  onPlay: () => void;
  onParty: () => void;
  onAddFolder: () => void;
}) {
  if (!item) {
    return (
      <section className="flex min-h-[236px] flex-col items-start justify-center rounded-2xl border border-border/80 bg-card p-6">
        <span className="mb-4 flex size-11 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
          <FolderPlus className="size-5" />
        </span>
        <h2 className="text-lg font-semibold tracking-[-0.02em]">
          {isMobilePlatform ? "Add videos from this device" : "Add your movie folder"}
        </h2>
        <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
          {isMobilePlatform
            ? "Pick videos stored on your phone. They are copied into SeekPlay's private folder and never uploaded."
            : "SeekPlay indexes videos where they are. Your files are not copied or uploaded."}
        </p>
        <Button size="sm" className="mt-5 mobile:w-full" onClick={onAddFolder}>
          <FolderPlus /> {isMobilePlatform ? "Add videos" : "Choose a folder"}
        </Button>
      </section>
    );
  }

  const progress = progressOf(item);
  return (
    <section className="grid overflow-hidden rounded-2xl border border-border/80 bg-card sm:grid-cols-[minmax(220px,0.9fr)_minmax(0,1.1fr)]">
      <MediaArtwork
        item={item}
        variant="wide"
        className="aspect-auto h-full min-h-[180px] w-full rounded-none border-0 sm:min-h-[236px]"
        showLabel={false}
        overlay={
          <div className="absolute inset-0 flex items-center justify-center">
            <button
              onClick={onPlay}
              aria-label={`${item.progressSec > 0 ? "Resume" : "Play"} ${item.title}`}
              className="flex size-12 items-center justify-center rounded-full bg-white/90 text-sidebar shadow-panel transition-transform hover:scale-105"
            >
              <Play className="ml-0.5 size-5 fill-current" />
            </button>
          </div>
        }
      />
      <div className="flex min-w-0 flex-col justify-center p-5">
        <div className="flex items-center gap-2">
          <Badge variant={item.progressSec > 0 ? "accent" : "outline"}>
            {item.progressSec > 0 ? "Continue watching" : "Recently added"}
          </Badge>
          <span className="text-2xs text-muted-foreground">{item.format || "Video"}</span>
        </div>
        <h2 className="mt-3 line-clamp-2 text-xl font-semibold leading-tight tracking-[-0.025em]">
          {item.title}
        </h2>
        <p className="mt-2 text-xs text-muted-foreground">
          {item.durationSec ? formatDuration(item.durationSec) : "Duration unavailable"}
          {item.lastPlayedAt ? ` · ${formatRelativeTime(item.lastPlayedAt)}` : ""}
        </p>
        {item.progressSec > 0 ? (
          <div className="mt-4">
            <div className="mb-1.5 flex justify-between text-2xs text-muted-foreground">
              <span>Progress</span>
              <span>{Math.round(progress)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-elevated">
              <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2 mobile:grid mobile:grid-cols-2">
          <Button size="sm" onClick={onPlay}>
            <Play className="fill-current" /> {item.progressSec > 0 ? "Resume" : "Play movie"}
          </Button>
          <Button size="sm" variant="secondary" onClick={onParty}>
            <Users /> Watch with friends
          </Button>
        </div>
      </div>
    </section>
  );
}

export function MovieGrid({ items, onOpen }: { items: MediaItem[]; onOpen: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 p-4 pt-0 md:grid-cols-4">
      {items.map((item) => {
        const progress = progressOf(item);
        return (
          <button key={item.id} onClick={() => onOpen(item.id)} className="group min-w-0 text-left">
            <MediaArtwork
              item={item}
              variant="wide"
              showLabel={false}
              className="transition-colors group-hover:border-accent/50"
              overlay={
                <>
                  <PlayOverlay visible />
                  {progress > 0 ? (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/20">
                      <span
                        className="block h-full bg-highlight"
                        style={{ width: `${progress}%` }}
                      />
                    </span>
                  ) : null}
                </>
              }
            />
            <span className="mt-2 block truncate text-xs font-medium text-foreground">
              {item.title}
            </span>
            <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
              {item.lastPlayedAt
                ? formatRelativeTime(item.lastPlayedAt)
                : item.durationSec
                  ? formatDuration(item.durationSec)
                  : item.format || "Video"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function RoomRows({ rooms, onOpen }: { rooms: Room[]; onOpen: (id: string) => void }) {
  return (
    <div className="divide-y divide-border/60 border-t border-border/70">
      {rooms.map((room) => (
        <button
          key={room.id}
          onClick={() => onOpen(room.id)}
          className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated/40"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-accent-strong">
            <Clapperboard className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-xs font-medium">{room.name}</span>
              <Badge variant={room.connected ? "success" : "outline"}>
                {room.connected ? "Live" : "Ended"}
              </Badge>
            </span>
            <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
              {room.media?.title ?? "No movie selected"} ·{" "}
              {formatRelativeTime(room.playback.updatedAt)}
            </span>
          </span>
          <span className="hidden items-center -space-x-1.5 sm:flex">
            {room.participants.slice(0, 3).map((participant) => (
              <Avatar
                key={participant.peerId}
                name={participant.username}
                color={participant.avatarColor}
                src={participant.avatarData}
                size="xs"
                className="ring-2 ring-card"
              />
            ))}
          </span>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}

export function SectionTitle({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5">
      <h2 className="text-sm font-semibold tracking-[-0.01em]">{title}</h2>
      <Button variant="ghost" size="xs" onClick={onAction}>
        {actionLabel} <ArrowRight />
      </Button>
    </div>
  );
}

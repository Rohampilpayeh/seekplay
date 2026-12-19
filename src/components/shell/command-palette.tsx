import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowRight,
  Clapperboard,
  Compass,
  Film,
  Home,
  LibraryBig,
  Plus,
  Search,
  Settings2,
  Ticket,
  Users,
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { ALL_NAV_ITEMS } from "@/lib/navigation";
import { api } from "@/services/bridge";

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
  group: string;
}

export function CommandPalette({
  open,
  onOpenChange,
  onShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShortcuts: () => void;
}) {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    if (!open) return [];
    const base: CommandItem[] = [
      {
        id: "new-room",
        label: "Create a watch room",
        hint: "N",
        icon: Plus,
        group: "Actions",
        run: () => navigate("/rooms?action=create"),
      },
      {
        id: "join-room",
        label: "Join a room with a code",
        icon: Ticket,
        group: "Actions",
        run: () => navigate("/rooms?action=join"),
      },
      {
        id: "scan-library",
        label: "Rescan media folders",
        icon: LibraryBig,
        group: "Actions",
        run: () => {
          void api
            .scanLibrary()
            .then((next) => {
              apply(next);
              toast.success(`Library refreshed · ${next.library.length} titles`);
            })
            .catch((error: unknown) =>
              toast.error(error instanceof Error ? error.message : "Library scan failed"),
            );
        },
      },
      {
        id: "shortcuts",
        label: "Keyboard shortcuts",
        hint: "?",
        icon: Settings2,
        group: "Actions",
        run: onShortcuts,
      },
      ...ALL_NAV_ITEMS.map<CommandItem>((item) => ({
        id: `nav-${item.to}`,
        label: item.label,
        hint: item.shortcut,
        icon: item.icon,
        group: "Go to",
        run: () => navigate(item.to),
      })),
      ...snapshot.rooms.map<CommandItem>((room) => ({
        id: `room-${room.id}`,
        label: room.name,
        hint: room.participants.length ? `${room.participants.length} watching` : "Room",
        icon: Clapperboard,
        group: "Rooms",
        run: () => navigate(`/rooms/${room.id}`),
      })),
      ...snapshot.library.slice(0, 8).map<CommandItem>((item) => ({
        id: `media-${item.id}`,
        label: item.title,
        hint: item.format,
        icon: Film,
        group: "Media",
        run: () => navigate(`/library?media=${item.id}`),
      })),
      ...snapshot.peers
        .filter((peer) => peer.online)
        .map<CommandItem>((peer) => ({
          id: `peer-${peer.id}`,
          label: peer.username,
          hint: peer.deviceName,
          icon: Users,
          group: "People",
          run: () => navigate(`/discover?q=${encodeURIComponent(peer.username)}`),
        })),
    ];
    const term = query.trim().toLowerCase();
    if (!term) return base.slice(0, 18);
    return base
      .filter((item) =>
        `${item.label} ${item.group} ${item.hint ?? ""}`.toLowerCase().includes(term),
      )
      .slice(0, 16);
  }, [apply, navigate, onShortcuts, open, query, snapshot]);

  const groups = useMemo(() => {
    const map = new Map<string, CommandItem[]>();
    items.forEach((item) => {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    });
    return Array.from(map.entries());
  }, [items]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  const run = (item: CommandItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(items.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(items[active]);
    }
  };

  let flatIndex = -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        size="lg"
        className="top-[22%] max-w-xl translate-y-0 overflow-hidden p-0 mobile:top-3 mobile:max-h-[92dvh]"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-border px-3.5">
          <Search className="size-4 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search rooms, media, people, or actions"
            aria-label="Search rooms, media, people, or actions"
            className="h-12 border-0 bg-transparent px-0 shadow-none focus:ring-0 mobile:text-base"
          />
          <span className="kbd hidden sm:inline-flex">Esc</span>
        </div>
        <div ref={listRef} className="max-h-[380px] overflow-y-auto p-1.5 scrollbar-slim mobile:max-h-[calc(92dvh-116px)]">
          {groups.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <Compass className="mx-auto mb-2 size-5 text-muted-foreground" />
              <p className="text-sm text-foreground">No matches</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Try a room name, a movie title, or a person.
              </p>
            </div>
          ) : (
            groups.map(([group, groupItems]) => (
              <div key={group} className="mb-1">
                <div className="px-2 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground/70">
                  {group}
                </div>
                {groupItems.map((item) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onMouseMove={() => setActive(index)}
                      onClick={() => run(item)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm transition-colors mobile:min-h-11 mobile:px-3 mobile:text-base",
                        active === index
                          ? "bg-elevated text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.hint ? (
                        <span className="hidden text-2xs text-muted-foreground sm:inline">{item.hint}</span>
                      ) : null}
                      {active === index ? (
                        <ArrowRight className="size-3.5 text-muted-foreground" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="hidden items-center gap-4 border-t border-border px-3.5 py-2 text-2xs text-muted-foreground sm:flex">
          <span className="flex items-center gap-1">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span> navigate
          </span>
          <span className="flex items-center gap-1">
            <span className="kbd">↵</span> open
          </span>
          <span className="ml-auto flex items-center gap-1">
            <Home className="size-3" /> SeekPlay
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useMemo, useState } from "react";
import { Film, Search } from "lucide-react";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { MediaArtwork } from "@/features/library/media-artwork";
import { cn, formatBytes, formatDuration } from "@/lib/utils";
import type { MediaItem } from "@/types";

export function MediaPicker({
  open,
  onOpenChange,
  library,
  title = "Choose a film",
  description = "Pick a title from this device's library.",
  onSelect,
  actionLabel = "Set film",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  library: MediaItem[];
  title?: string;
  description?: string;
  onSelect: (item: MediaItem) => void;
  actionLabel?: string;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const items = useMemo(() => {
    const term = query.trim().toLowerCase();
    return library.filter(
      (item) => !term || `${item.title} ${item.format} ${item.folder}`.toLowerCase().includes(term),
    );
  }, [library, query]);

  const chosen = library.find((item) => item.id === selected);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="overflow-hidden p-0">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="px-5 pb-3 pt-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search library"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
        <DialogBody className="max-h-[360px] overflow-y-auto pt-0 scrollbar-slim">
          {items.length === 0 ? (
            <EmptyState
              icon={Film}
              title="No films found"
              description="Add a media folder in the library first."
              compact
            />
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelected(item.id)}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border p-2 text-left transition-colors",
                    selected === item.id
                      ? "border-accent/50 bg-accent/[0.06]"
                      : "border-border hover:border-input",
                  )}
                >
                  <div className="w-10 shrink-0">
                    <MediaArtwork item={item} variant="wide" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-2xs font-medium">{item.title}</p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {item.format} · {formatDuration(item.durationSec ?? 0)}
                    </p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {formatBytes(item.sizeBytes)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!chosen}
            onClick={() => {
              if (chosen) onSelect(chosen);
              onOpenChange(false);
              setSelected(null);
              setQuery("");
            }}
          >
            {actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

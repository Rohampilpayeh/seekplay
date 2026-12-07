import { Film, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { localAssetUrl } from "@/lib/local-asset";
import type { MediaItem } from "@/types";

export function MediaArtwork({
  item,
  variant = "poster",
  className,
  overlay,
  showLabel = true,
}: {
  item: Pick<MediaItem, "title" | "artworkPath" | "format">;
  variant?: "poster" | "wide";
  className?: string;
  overlay?: React.ReactNode;
  /** Small thumbnails should stay visual; the surrounding row already names the title. */
  showLabel?: boolean;
}) {
  const image = localAssetUrl(item.artworkPath);
  return (
    <div
      className={cn(
        "relative flex flex-col justify-end overflow-hidden rounded-lg border border-border/70 bg-sidebar",
        variant === "poster" ? "aspect-[2/3]" : "aspect-video",
        className,
      )}
    >
      {showLabel ? (
        <>
          <Film className="absolute right-3 top-3 size-4 text-white/25" />
          <div className="relative p-3">
            <p className="mb-1 text-2xs font-medium uppercase tracking-wider text-white/35">
              {item.format || "VIDEO"}
            </p>
            <p
              className={cn(
                "font-semibold leading-snug tracking-[-0.01em] text-white/85",
                variant === "poster" ? "line-clamp-3 text-[15px]" : "line-clamp-2 text-sm",
              )}
            >
              {item.title}
            </p>
          </div>
        </>
      ) : (
        <Film className="absolute inset-0 m-auto size-5 text-white/45" />
      )}
      {image ? (
        <img
          src={image}
          alt=""
          className="absolute inset-0 size-full object-cover"
          loading="lazy"
          onError={(event) => {
            // A removed or unreadable poster should reveal the title card, not a broken-image icon.
            event.currentTarget.style.display = "none";
          }}
        />
      ) : null}
      {overlay}
    </div>
  );
}

export function PlayOverlay({ visible }: { visible?: boolean }) {
  if (!visible) return null;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 transition-opacity group-hover:opacity-100">
      <span className="flex size-10 items-center justify-center rounded-full bg-white/90 text-sidebar shadow-panel">
        <Play className="ml-0.5 size-4 fill-current" />
      </span>
    </div>
  );
}

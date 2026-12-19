import { useEffect, useState } from "react";
import { Search, Settings2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/primitives";
import { Tooltip } from "@/components/ui/tooltip";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { useAppStore } from "@/store/app";
import type { GifResult } from "@/types";

export function GifPicker({
  onSelect,
}: {
  onSelect: (path: string, name: string) => void | Promise<void>;
}) {
  const navigate = useNavigate();
  const apiKey = useAppStore((state) => state.snapshot.settings.chat.gifApiKey);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GifResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selecting, setSelecting] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !apiKey.trim() || !isDesktop) return;
    let active = true;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(
      () => {
        void api
          .searchGifs(query)
          .then((items) => {
            if (!active) return;
            setResults(items);
            setLoading(false);
          })
          .catch((reason: unknown) => {
            if (!active) return;
            setResults([]);
            setError(reason instanceof Error ? reason.message : "GIF search failed");
            setLoading(false);
          });
      },
      query ? 350 : 0,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [apiKey, open, query]);

  const choose = async (gif: GifResult) => {
    if (selecting) return;
    setSelecting(gif.id);
    setError(null);
    try {
      const path = await api.downloadGif(gif.downloadUrl, gif.title || "Shared GIF");
      const name = `${gif.title.trim() || "Shared GIF"}.gif`;
      await onSelect(path, name);
      setOpen(false);
      toast.success("GIF attached", { description: "Send it when you are ready." });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The GIF could not be attached");
    } finally {
      setSelecting(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content="Find a GIF">
        <PopoverTrigger asChild>
          <button
            className="flex h-7 min-w-7 items-center justify-center rounded px-1 text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:h-10 mobile:min-w-10"
            aria-label="Find a GIF"
          >
            <span className="text-[10px] font-extrabold tracking-tight">GIF</span>
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent side="top" align="start" className="w-[min(360px,calc(100vw-24px))] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold">Share a GIF</p>
            <p className="text-2xs text-muted-foreground">Sent directly to everyone in this room</p>
          </div>
          <button
            onClick={() => void api.openUrl("https://giphy.com/")}
            className="shrink-0 text-[9px] font-bold tracking-wide text-muted-foreground hover:text-foreground"
          >
            Powered by GIPHY
          </button>
        </div>
        {!isDesktop ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            GIF search is available in the desktop app.
          </p>
        ) : !apiKey.trim() ? (
          <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] px-4 py-5 text-center">
            <p className="text-xs font-medium">Connect GIPHY to search</p>
            <p className="mx-auto mt-1.5 max-w-64 text-2xs leading-relaxed text-muted-foreground">
              Add your own GIPHY API key. It stays on this {isMobilePlatform ? "device" : "PC"} and is never sent to room members.
            </p>
            <Button
              variant="secondary"
              size="xs"
              className="mt-3"
              onClick={() => {
                setOpen(false);
                navigate("/settings/chat");
              }}
            >
              <Settings2 />
              Open chat settings
            </Button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search GIFs"
                aria-label="Search GIFs"
                className="h-8 pl-8 text-xs mobile:pl-9"
                autoFocus
              />
            </div>
            {error ? (
              <div className="mt-2 rounded-md border border-danger/20 bg-danger/5 px-2.5 py-2 text-2xs leading-relaxed text-danger">
                {error}
              </div>
            ) : null}
            <div className="mt-2 h-[290px] overflow-y-auto scrollbar-slim">
              {loading ? (
                <div className="flex h-full items-center justify-center">
                  <Spinner />
                </div>
              ) : results.length === 0 && !error ? (
                <div className="flex h-full items-center justify-center text-center text-xs text-muted-foreground">
                  {query ? "No GIFs matched that search." : "No trending GIFs right now."}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {results.map((gif) => (
                    <button
                      key={gif.id}
                      onClick={() => void choose(gif)}
                      disabled={Boolean(selecting)}
                      className="group relative aspect-[4/3] overflow-hidden rounded-md border border-border/60 bg-elevated disabled:opacity-60"
                      title={gif.title || "Attach GIF"}
                    >
                      <img
                        src={gif.previewUrl}
                        alt={gif.title || "GIF"}
                        loading="lazy"
                        className="size-full object-cover transition-transform group-hover:scale-[1.03]"
                      />
                      {selecting === gif.id ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
                          <Spinner />
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

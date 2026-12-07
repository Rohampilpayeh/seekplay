import { useEffect, useRef, useState, type RefObject } from "react";
import type { DvbRenderer, PgsRenderer, SubtitleDisplaySettings, VobSubRenderer } from "libbitsub";
import { toast } from "sonner";
import { api, isDesktop } from "@/services/bridge";
import { bitmapSubtitleFormat, replaceSubtitleExtension } from "./subtitles";

export type BitmapRenderer = PgsRenderer | VobSubRenderer | DvbRenderer;
type SubtitlePosition = "bottom" | "top";

interface BitmapSubtitleOptions {
  path: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  enabled: boolean;
  size: number;
  position: SubtitlePosition;
  delaySeconds: number;
  controlsVisible: boolean;
}

interface LiveSettings {
  size: number;
  position: SubtitlePosition;
  delaySeconds: number;
  controlsVisible: boolean;
}

function displaySettings(settings: LiveSettings): Partial<SubtitleDisplaySettings> {
  const controlLift = settings.controlsVisible ? 13 : 0;
  const base = {
    scale: settings.size / 100,
    aspectMode: "contain" as const,
    horizontalAlign: "center" as const,
    horizontalOffset: 0,
    safeArea: 2,
    opacity: 1,
  };
  if (settings.position === "top") {
    return { ...base, verticalOffset: -45, bottomPadding: 38 };
  }
  return {
    ...base,
    verticalOffset: 0,
    bottomPadding: 3 + controlLift,
  };
}

function applySettings(renderer: BitmapRenderer, settings: LiveSettings) {
  // Text cues use activeCue(cues, time - delay); bitmap lookup uses the same clock.
  renderer.timeOffset = -settings.delaySeconds;
  renderer.setDisplaySettings(displaySettings(settings));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Extraction can still be finishing when playback starts, so allow a short window of retries. */
async function readSubtitleData(path: string, attempts = 8): Promise<ArrayBuffer> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await api.getSubtitleData(path);
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
    }
  }
  throw lastError;
}

/** Loads and synchronizes PGS, VobSub and DVB tracks without affecting the text cue path. */
export function useBitmapSubtitles({
  path,
  videoRef,
  canvasRef,
  enabled,
  size,
  position,
  delaySeconds,
  controlsVisible,
}: BitmapSubtitleOptions) {
  const format = bitmapSubtitleFormat(path);
  const rendererRef = useRef<BitmapRenderer | null>(null);
  const settingsRef = useRef<LiveSettings>({ size, position, delaySeconds, controlsVisible });
  const [ready, setReady] = useState(false);
  settingsRef.current = { size, position, delaySeconds, controlsVisible };

  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    let video!: HTMLVideoElement;
    let canvas!: HTMLCanvasElement;
    let reported = false;
    let renderer: BitmapRenderer | null = null;

    const begin = () => {
      if (cancelled) return;
      if (!format || !isDesktop) {
        const existing = canvasRef.current;
        if (existing) existing.style.visibility = "hidden";
        return;
      }
      const currentVideo = videoRef.current;
      const currentCanvas = canvasRef.current;
      // The video and canvas only mount once the media URL is ready, so wait for them.
      if (!currentVideo || !currentCanvas) {
        frame = window.requestAnimationFrame(begin);
        return;
      }
      video = currentVideo;
      canvas = currentCanvas;
      start();
    };

    const start = () => {
      setReady(false);
      canvas.style.visibility = "hidden";
      const report = (error: unknown) => {
        if (cancelled || reported) return;
        reported = true;
        setReady(false);
        canvas.style.visibility = "hidden";
        toast.error("Image subtitles could not be displayed", {
          description: `${path.split(/[\\/]/).pop() ?? "Subtitle"}: ${errorMessage(error)}`,
        });
      };

      const loaded = () => {
        if (cancelled || !renderer) return;
        if ((renderer.getMetadata()?.cueCount ?? 0) === 0) {
          report(new Error("The track contains no readable subtitle images"));
          return;
        }
        setReady(true);
      };

      const load = async () => {
        try {
          const library = await import("libbitsub");
          const extension = path.split(".").pop()?.toLowerCase();
          let subContent: ArrayBuffer;
          let idxContent: string | undefined;
          if (format === "vobsub" && extension !== "mks") {
            [subContent, idxContent] = await Promise.all([
              readSubtitleData(replaceSubtitleExtension(path, "sub")),
              api.getSubtitles(replaceSubtitleExtension(path, "idx")),
            ]);
          } else {
            subContent = await readSubtitleData(path);
          }
          if (cancelled) return;

          const common = {
            video,
            canvas,
            container: video.parentElement ?? undefined,
            subContent,
            // Canvas2D is reliable in WebView2 and avoids requiring blob workers under the app CSP.
            backend: "canvas2d" as const,
            offscreenRender: false,
            onError: report,
            onLoaded: loaded,
            // libbitsub reports initialization failures only through events.
            onEvent: (event: { type?: string; error?: unknown }) => {
              if (event?.type === "error") {
                report(event.error ?? new Error("Subtitle renderer failed to start"));
              }
            },
          };
          if (format === "pgs") {
            renderer = new library.PgsRenderer(common);
          } else if (format === "dvb") {
            renderer = new library.DvbRenderer(common);
          } else {
            renderer = new library.VobSubRenderer({
              ...common,
              idxContent,
              fileName: path.split(/[\\/]/).pop() ?? `track.${extension}`,
            });
          }
          rendererRef.current = renderer;
          applySettings(renderer, settingsRef.current);
        } catch (error) {
          report(error);
        }
      };
      void load();
    };

    begin();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      rendererRef.current = null;
      try {
        renderer?.dispose();
      } catch {
        // A partially initialized WASM renderer can already have released its parser.
      }
      if (canvas) {
        canvas.style.visibility = "hidden";
        canvas.width = 1;
        canvas.height = 1;
      }
    };
  }, [canvasRef, format, path, videoRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (renderer) applySettings(renderer, settingsRef.current);
    if (canvas) canvas.style.visibility = format && enabled && ready ? "visible" : "hidden";
  }, [canvasRef, controlsVisible, delaySeconds, enabled, format, position, ready, size]);

  return { format };
}

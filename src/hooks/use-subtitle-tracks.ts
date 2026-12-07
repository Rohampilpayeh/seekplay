import { useEffect, useMemo, useState } from "react";
import { api } from "@/services/bridge";

/**
 * Merges subtitle files recorded during a library scan with sidecars found on disk right now.
 * This keeps subtitles working for files added after the last scan, without a full rescan.
 */
export function useSubtitleTracks(
  mediaPath: string | null | undefined,
  known: string[] | undefined,
): string[] {
  const [discovered, setDiscovered] = useState<string[]>([]);
  const knownKey = (known ?? []).join("|");

  useEffect(() => {
    if (!mediaPath) {
      setDiscovered([]);
      return;
    }
    let cancelled = false;
    api
      .getSubtitleTracks(mediaPath)
      .then((paths) => {
        if (!cancelled) setDiscovered(paths);
      })
      .catch(() => {
        if (!cancelled) setDiscovered([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mediaPath]);

  const knownList = useMemo(() => (knownKey ? knownKey.split("|") : []), [knownKey]);
  return useMemo(() => Array.from(new Set([...knownList, ...discovered])), [knownList, discovered]);
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export type BitmapSubtitleFormat = "pgs" | "vobsub" | "dvb";

export function replaceSubtitleExtension(path: string, extension: string): string {
  return path.replace(/\.[^.\\/]+$/, `.${extension}`);
}

/** Returns the renderer family for image subtitles, or null for text subtitle paths. */
export function bitmapSubtitleFormat(path: string): BitmapSubtitleFormat | null {
  const extension = path.split(/[\\/]/).pop()?.split(".").pop()?.toLowerCase();
  if (extension === "sup") return "pgs";
  if (extension === "mks" || extension === "sub" || extension === "idx") return "vobsub";
  if (extension === "dvb") return "dvb";
  return null;
}

function toSeconds(value: string): number {
  const match = value.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/);
  if (!match) return Number.NaN;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number((match[4] ?? "0").padEnd(3, "0"));
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function cleanText(value: string): string {
  return value
    .replace(/<[^>]+>/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\\N/gi, "\n")
    .replace(/\r/g, "")
    .trim();
}

export function parseSubtitles(content: string, extension: string): SubtitleCue[] {
  if (extension === "ass" || extension === "ssa") {
    return content
      .split(/\r?\n/)
      .filter((line) => line.startsWith("Dialogue:"))
      .map((line) => {
        const payload = line.slice("Dialogue:".length).split(",");
        if (payload.length < 10) return null;
        const start = toSeconds(payload[1] ?? "");
        const end = toSeconds(payload[2] ?? "");
        const text = cleanText(payload.slice(9).join(","));
        if (!Number.isFinite(start) || !Number.isFinite(end) || !text) return null;
        return { start, end, text };
      })
      .filter((cue): cue is SubtitleCue => Boolean(cue));
  }

  const normalized = content.replace(/\r\n/g, "\n").replace(/^WEBVTT[^\n]*\n/, "");
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").filter((line) => line.trim().length > 0);
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;
    const timing = lines[timingIndex] ?? "";
    const [startRaw, endRaw] = timing.split("-->");
    if (!startRaw || !endRaw) continue;
    const start = toSeconds(startRaw.split(/\s+/)[0] ?? "");
    const end = toSeconds(endRaw.trim().split(/\s+/)[0] ?? "");
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const text = cleanText(lines.slice(timingIndex + 1).join("\n"));
    if (!text) continue;
    cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function activeCue(cues: SubtitleCue[], time: number): SubtitleCue | null {
  let low = 0;
  let high = cues.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const cue = cues[mid];
    if (!cue) break;
    if (time < cue.start) high = mid - 1;
    else if (time > cue.end) low = mid + 1;
    else return cue;
  }
  return null;
}

export interface Chapter {
  start: number;
  title: string;
}

function chapterSeconds(value: string): number {
  const trimmed = value.trim();
  // ffmetadata: 00:01:02.000 — vtt cue start: 00:01:02.000 — loose: 05:00
  const match = trimmed.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/);
  if (!match) return Number.NaN;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number((match[4] ?? "0").padEnd(3, "0"));
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

/**
 * Parses chapter files. Supported:
 *  - ffmetadata:  "CHAPTER01=00:01:02.000" + "CHAPTER01NAME=Intro"
 *  - simple list: "00:01:02 Intro" or "01:02 Intro" (one chapter per line)
 *  - WebVTT:      normal cue blocks, cue text becomes the chapter title
 */
export function parseChapters(content: string): Chapter[] {
  const chapters: Chapter[] = [];
  const ffmeta = content.match(/CHAPTER\d+\s*=\s*([0-9:.,]+)/g);
  if (ffmeta && ffmeta.length > 0) {
    const names = [...content.matchAll(/CHAPTER\d+NAME\s*=\s*(.+)/g)].map(
      (match) => match[1]?.trim() ?? "",
    );
    [...content.matchAll(/CHAPTER\d+\s*=\s*([0-9:.,]+)/g)].forEach((match, index) => {
      const start = chapterSeconds(match[1] ?? "");
      if (Number.isFinite(start)) {
        chapters.push({ start, title: names[index] ?? `Chapter ${index + 1}` });
      }
    });
    return chapters.sort((a, b) => a.start - b.start);
  }

  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    if (line.includes("-->")) continue; // WebVTT cue timing handled below
    const match = line.match(/^\s*((?:\d+:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)\s*[-–—]?\s*(.*)$/);
    if (!match) continue;
    const start = chapterSeconds(match[1] ?? "");
    const title = (match[2] ?? "").trim();
    if (Number.isFinite(start) && title) chapters.push({ start, title });
  }
  if (chapters.length > 1) return chapters.sort((a, b) => a.start - b.start);

  // WebVTT fallback: cue start + text.
  const cues = parseSubtitles(content, "vtt");
  if (cues.length > 1) {
    return cues.map((cue, index) => ({
      start: cue.start,
      title: cue.text.split("\n")[0] || `Chapter ${index + 1}`,
    }));
  }
  return [];
}

/** Evenly splits a film into ~10 minute parts when no chapter file exists. */
export function autoChapters(durationSec: number, stepSec = 600): Chapter[] {
  if (!Number.isFinite(durationSec) || durationSec < 2 * stepSec) return [];
  const chapters: Chapter[] = [];
  for (let start = 0; start < durationSec - 60; start += stepSec) {
    const part = Math.floor(start / stepSec) + 1;
    chapters.push({ start, title: `Part ${part}` });
  }
  return chapters;
}

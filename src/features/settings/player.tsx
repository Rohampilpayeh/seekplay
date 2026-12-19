import { useEffect, useState } from "react";
import { RotateCcw, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl, SettingRow } from "@/components/shared/layout-bits";
import { useAppStore } from "@/store/app";
import { DEFAULT_PLAYER } from "@/services/defaults";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import type { DetectedPlayer } from "@/types";
import { cn } from "@/lib/utils";
import { ChoiceCard, SettingsSection, SettingDivider, SettingFootnote } from "./shared";

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const ASPECTS = [
  { value: "auto", label: "Auto" },
  { value: "16:9", label: "16:9" },
  { value: "4:3", label: "4:3" },
  { value: "21:9", label: "21:9" },
  { value: "fit", label: "Fit" },
  { value: "fill", label: "Fill" },
  { value: "stretch", label: "Stretch" },
];
const SUBTITLE_COLORS = ["#F4F5F7", "#FFD866", "#7DE2D1", "#FF9EB5", "#C7B9FF"];
const SUBTITLE_POSITIONS = [
  { value: "bottom", label: "Bottom" },
  { value: "top", label: "Top" },
] as const;

const OPTIONAL_CONTROLS = [
  {
    key: "volume",
    title: "Volume control",
    description: "Speaker button, mute and volume slider.",
  },
  { key: "rate", title: "Playback speed", description: "Speed menu with 0.25×–2× options." },
  { key: "chat", title: "Chat button", description: "Toggle the room chat panel from the player." },
  { key: "pip", title: "Picture-in-picture", description: "Float the video above other windows." },
  { key: "screenshot", title: "Screenshot", description: "Capture the current frame to disk." },
];

export function PlayerSettings() {
  const settings = useAppStore((state) => state.snapshot.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const player = settings.player;
  const [detected, setDetected] = useState<DetectedPlayer[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const scan = async () => {
    if (!isDesktop || isMobilePlatform) return;
    setScanning(true);
    setScanError(null);
    try {
      setDetected(await api.detectPlayers());
    } catch (error) {
      setScanError(error instanceof Error ? error.message : "Player detection failed");
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (isMobilePlatform) {
      if (player.engine !== "builtin") {
        updateSettings((draft) => {
          draft.player.engine = "builtin";
        });
      }
      return;
    }
    void scan();
  }, [player.engine, updateSettings]);

  const toggleControl = (key: string) => {
    updateSettings((draft) => {
      const set = new Set(draft.player.showControls);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      draft.player.showControls = Array.from(set);
    });
  };

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Playback engine"
        description={
          isMobilePlatform
            ? "SeekPlay plays inside the app on this device, keeping sync and chat together."
            : "Play inside SeekPlay, or hand the picture to mpv or VLC and keep SeekPlay for sync and chat."
        }
      >
        <div className="space-y-2 py-4">
          <ChoiceCard
            selected={player.engine === "builtin"}
            onClick={() =>
              updateSettings((draft) => {
                draft.player.engine = "builtin";
              })
            }
            title="Built-in player"
            description={
              isMobilePlatform
                ? "Embedded video with subtitles, speed, aspect and synchronized room controls. Uses the device media pipeline."
                : "Embedded video with subtitles, speed, aspect, screenshots and PiP. Uses the WebView media pipeline."
            }
            badge="Default"
          />
          {!isMobilePlatform ? (
            <>
          <ChoiceCard
            selected={player.engine === "mpv"}
            onClick={() =>
              updateSettings((draft) => {
                draft.player.engine = "mpv";
              })
            }
            title="mpv"
            description="External window controlled from SeekPlay. Wider codec support and embedded subtitle tracks."
            badge={detected.some((item) => item.id === "mpv") ? "Detected" : undefined}
          />
          {player.engine === "mpv" ? (
            <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
              <label htmlFor="mpv-path" className="mb-1.5 block text-xs font-medium">
                mpv executable
              </label>
              <Input
                id="mpv-path"
                value={player.mpvPath}
                placeholder="C:\\Program Files\\mpv\\mpv.exe"
                onChange={(event) =>
                  updateSettings((draft) => {
                    draft.player.mpvPath = event.target.value;
                  })
                }
                className="font-mono text-xs"
              />
              <p className="mt-1.5 text-2xs leading-relaxed text-muted-foreground">
                Leave empty to use the detected mpv install or PATH.
              </p>
            </div>
          ) : null}
          <ChoiceCard
            selected={player.engine === "vlc"}
            onClick={() =>
              updateSettings((draft) => {
                draft.player.engine = "vlc";
              })
            }
            title="VLC"
            description="External VLC window driven over its HTTP interface. Good for formats the WebView cannot decode."
            badge={detected.some((item) => item.id === "vlc") ? "Detected" : undefined}
          />
          {player.engine === "vlc" ? (
            <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
              <label htmlFor="vlc-path" className="mb-1.5 block text-xs font-medium">
                VLC executable
              </label>
              <Input
                id="vlc-path"
                value={player.vlcPath}
                placeholder="C:\\Program Files\\VideoLAN\\VLC\\vlc.exe"
                onChange={(event) =>
                  updateSettings((draft) => {
                    draft.player.vlcPath = event.target.value;
                  })
                }
                className="font-mono text-xs"
              />
              <p className="mt-1.5 text-2xs leading-relaxed text-muted-foreground">
                Leave empty to use the detected VLC install or PATH.
              </p>
            </div>
          ) : null}

          <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium">Installed players</p>
                <p className="mt-0.5 text-2xs text-muted-foreground">
                  {!isDesktop
                    ? "Detection runs in the desktop app."
                    : scanning
                      ? "Scanning common install locations…"
                      : detected.length > 0
                        ? `${detected.length} found`
                        : "No mpv or VLC install found"}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={!isDesktop || scanning}
                onClick={() => void scan()}
              >
                <RefreshCw className={cn(scanning && "animate-spin")} />
                Scan
              </Button>
            </div>
            {scanError ? <p className="mt-2 text-2xs text-danger">{scanError}</p> : null}
            {detected.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {detected.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-card px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium">{item.name}</p>
                      <p className="truncate font-mono text-2xs text-muted-foreground">
                        {item.path}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateSettings((draft) => {
                          draft.player.engine = item.id;
                          if (item.id === "mpv") draft.player.mpvPath = item.path;
                          else draft.player.vlcPath = item.path;
                        })
                      }
                    >
                      Use
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
            </>
          ) : null}
        </div>
      </SettingsSection>

      <SettingsSection
        title="Defaults"
        description="Applied when a new film starts. You can still change them during playback."
      >
        <SettingRow
          title="Default volume"
          description={`${Math.round(player.defaultVolume * 100)}%`}
        >
          <Slider
            className="w-40"
            min={0}
            max={1}
            step={0.01}
            value={[player.defaultVolume]}
            onValueChange={([value]) =>
              updateSettings((draft) => {
                if (value != null) draft.player.defaultVolume = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Default speed"
          description="Speed changes are sent to guests in synchronized rooms."
        >
          <Select
            value={String(player.defaultRate)}
            onValueChange={(value) =>
              updateSettings((draft) => {
                draft.player.defaultRate = Number(value);
              })
            }
          >
            <SelectTrigger className="h-8 w-24 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPEEDS.map((speed) => (
                <SelectItem key={speed} value={String(speed)}>
                  {speed}×
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingDivider />
        <SettingRow title="Seek step" description="Used by the arrow keys and the skip buttons.">
          <Select
            value={String(player.seekStepSec)}
            onValueChange={(value) =>
              updateSettings((draft) => {
                draft.player.seekStepSec = Number(value);
              })
            }
          >
            <SelectTrigger className="h-8 w-24 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[5, 10, 15, 30, 60].map((step) => (
                <SelectItem key={step} value={String(step)}>
                  {step} s
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingDivider />
        <SettingRow title="Autoplay" description="Start playing as soon as a file is loaded.">
          <Switch
            checked={player.autoPlay}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.player.autoPlay = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Resume playback"
          description="Continue from the last saved position in your library."
        >
          <Switch
            checked={player.resumePlayback}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.player.resumePlayback = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow title="Video aspect" description="How the picture fits inside the player.">
          <Select
            value={player.aspect}
            onValueChange={(value) =>
              updateSettings((draft) => {
                draft.player.aspect = value;
              })
            }
          >
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASPECTS.map((aspect) => (
                <SelectItem key={aspect.value} value={aspect.value}>
                  {aspect.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        title="Subtitles"
        description="External text and image subtitle files next to your media are detected automatically."
      >
        <SettingRow
          title="Show subtitles by default"
          description="Can be turned off per film in the player."
        >
          <Switch
            checked={player.subtitleEnabled}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.player.subtitleEnabled = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow title="Text size" description={`${player.subtitleSize}%`}>
          <Slider
            className="w-40"
            min={70}
            max={170}
            step={5}
            value={[player.subtitleSize]}
            onValueChange={([value]) =>
              updateSettings((draft) => {
                if (value != null) draft.player.subtitleSize = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow title="Text color" description="Applied with a subtle shadow for readability.">
          <div className="flex gap-1.5">
            {SUBTITLE_COLORS.map((color) => (
              <button
                key={color}
                onClick={() =>
                  updateSettings((draft) => {
                    draft.player.subtitleColor = color;
                  })
                }
                className={cn(
                  "size-5 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-105",
                  player.subtitleColor === color
                    ? "ring-2 ring-foreground/70"
                    : "ring-1 ring-border",
                )}
                style={{ backgroundColor: color }}
                aria-label={`Subtitle color ${color}`}
              />
            ))}
          </div>
        </SettingRow>
        <SettingDivider />
        <SettingRow title="Position" description="Vertical placement on the video.">
          <Select
            value={player.subtitlePosition === "top" ? "top" : "bottom"}
            onValueChange={(value) =>
              updateSettings((draft) => {
                draft.player.subtitlePosition = value as typeof draft.player.subtitlePosition;
              })
            }
          >
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUBTITLE_POSITIONS.map((position) => (
                <SelectItem key={position.value} value={position.value}>
                  {position.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Subtitle delay"
          description={`${player.subtitleDelayMs > 0 ? "+" : ""}${(player.subtitleDelayMs / 1000).toFixed(1)} s`}
        >
          <Slider
            className="w-44"
            min={-5000}
            max={5000}
            step={100}
            value={[player.subtitleDelayMs]}
            onValueChange={([value]) =>
              updateSettings((draft) => {
                if (value != null) draft.player.subtitleDelayMs = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Preferred subtitle language"
          description="Used when a film has several subtitle files."
        >
          <Input
            value={player.preferredSubtitleLanguage ?? ""}
            placeholder="e.g. en"
            maxLength={12}
            onChange={(event) =>
              updateSettings((draft) => {
                draft.player.preferredSubtitleLanguage = event.target.value || null;
              })
            }
            className="h-8 w-28 text-xs"
          />
        </SettingRow>
        <SettingFootnote>
          The built-in player reads external and embedded text, PGS, VobSub and DVB tracks. mpv
          remains available for formats the built-in engine cannot decode.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Audio"
        description="Track selection is handled by the engine. The built-in player uses the default audio track."
      >
        <SettingRow
          title="Preferred audio language"
          description="External players only. Leave empty to follow the file."
        >
          <Input
            value={player.preferredAudioLanguage ?? ""}
            placeholder="e.g. en"
            maxLength={12}
            disabled={player.engine === "builtin"}
            onChange={(event) =>
              updateSettings((draft) => {
                draft.player.preferredAudioLanguage = event.target.value || null;
              })
            }
            className="h-8 w-28 text-xs"
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Audio delay"
          description={`${player.audioDelayMs} ms · external players`}
        >
          <Slider
            className="w-44"
            min={-3000}
            max={3000}
            step={50}
            disabled={player.engine === "builtin"}
            value={[player.audioDelayMs]}
            onValueChange={([value]) =>
              updateSettings((draft) => {
                if (value != null) draft.player.audioDelayMs = value;
              })
            }
          />
        </SettingRow>
        <SettingFootnote>
          mpv and VLC apply the delay in their own process. The built-in player does not expose
          audio delay.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Control bar"
        description="Keep the essential controls, or trim the player to the basics."
      >
        <div className="py-4">
          <SegmentedControl
            size="sm"
            value={player.controlBarStyle}
            onChange={(value) =>
              updateSettings((draft) => {
                draft.player.controlBarStyle = value;
              })
            }
            options={[
              { value: "floating", label: "Floating" },
              { value: "solid", label: "Solid" },
              { value: "minimal", label: "Minimal" },
            ]}
          />
          <p className="mt-2 text-2xs text-muted-foreground">
            Floating uses a soft gradient, solid uses an opaque bar, and minimal also hides the
            subtitle and status line.
          </p>
        </div>
        <SettingDivider />
        {OPTIONAL_CONTROLS.map((control, index) => (
          <div key={control.key}>
            {index > 0 ? <SettingDivider /> : null}
            <SettingRow title={control.title} description={control.description}>
              <Switch
                checked={player.showControls.includes(control.key)}
                onCheckedChange={() => toggleControl(control.key)}
              />
            </SettingRow>
          </div>
        ))}
        <SettingFootnote>
          Play, timeline and fullscreen are always available. Keyboard shortcuts keep working even
          when a button is hidden.
        </SettingFootnote>
      </SettingsSection>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/50 p-4">
        <div>
          <p className="text-xs font-medium">Player settings</p>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            Changes are saved automatically. Per-film subtitle choices are remembered separately.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            updateSettings((draft) => {
              draft.player = { ...DEFAULT_PLAYER };
            })
          }
        >
          <RotateCcw />
          Reset player defaults
        </Button>
      </div>
    </div>
  );
}

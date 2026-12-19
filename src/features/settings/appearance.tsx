import { Monitor, Moon, Sun, PanelLeftClose } from "lucide-react";
import { SettingRow, SegmentedControl } from "@/components/shared/layout-bits";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useAppStore } from "@/store/app";
import { isMobilePlatform } from "@/services/bridge";
import { cn } from "@/lib/utils";
import { SettingsSection, SettingDivider, SettingFootnote } from "./shared";

const ACCENTS = [
  { value: "#5B91A3", name: "Teal" },
  { value: "#3E7C6A", name: "Pine" },
  { value: "#6C7BB0", name: "Indigo" },
  { value: "#8A6BA8", name: "Plum" },
  { value: "#B0725C", name: "Clay" },
  { value: "#8A7A4E", name: "Ochre" },
];

export function AppearanceSettings() {
  const settings = useAppStore((state) => state.snapshot.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const appearance = settings.appearance;

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Theme"
        description={
          isMobilePlatform
            ? "Pick a light or dark interface, or follow your device setting."
            : "A light workspace with a dark navigation rail. Light and dark both use the same layout."
        }
      >
        <div className="py-4">
          <SegmentedControl
            value={appearance.theme}
            onChange={(value) =>
              updateSettings((draft) => {
                draft.appearance.theme = value;
              })
            }
            options={[
              { value: "dark", label: "Dark", icon: Moon },
              { value: "light", label: "Light", icon: Sun },
              { value: "system", label: "System", icon: Monitor },
            ]}
          />
        </div>
        <SettingDivider />
        <div className="py-4">
          <p className="mb-2 text-xs font-medium">Accent color</p>
          <div className="flex flex-wrap gap-3">
            {ACCENTS.map((accent) => (
              <button
                key={accent.value}
                onClick={() =>
                  updateSettings((draft) => {
                    draft.appearance.accent = accent.value;
                  })
                }
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-2xs transition-colors mobile:min-h-10 mobile:px-3 mobile:text-xs",
                  appearance.accent === accent.value
                    ? "border-accent/40 bg-accent/[0.06] text-foreground"
                    : "border-border text-muted-foreground hover:border-input hover:text-foreground",
                )}
              >
                <span
                  className="size-4 rounded-full ring-1 ring-white/20 mobile:size-5"
                  style={{ backgroundColor: accent.value }}
                />
                {accent.name}
              </button>
            ))}
          </div>
          <p className="mt-2 text-2xs text-muted-foreground">
            Used for highlights, focus rings and playback controls. Links and status colors stay
            semantic.
          </p>
        </div>
      </SettingsSection>

      <SettingsSection title="Layout" description="Choose how much interface surrounds your media.">
        {!isMobilePlatform ? (
          <>
            <SettingRow
              title="Collapse sidebar by default"
              description="The icon rail can still be expanded at any time."
            >
              <Switch
                checked={appearance.sidebarCollapsed}
                onCheckedChange={(value) =>
                  updateSettings((draft) => {
                    draft.appearance.sidebarCollapsed = value;
                  })
                }
              />
            </SettingRow>
            <SettingDivider />
          </>
        ) : null}
        <SettingRow title="Density" description="Compact reduces spacing in lists and panels.">
          <SegmentedControl
            size="sm"
            value={appearance.density}
            onChange={(value) =>
              updateSettings((draft) => {
                draft.appearance.density = value;
              })
            }
            options={[
              { value: "comfortable", label: "Comfortable" },
              { value: "compact", label: "Compact" },
            ]}
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Reduce motion"
          description="Disable non-essential transitions and animated indicators."
        >
          <Switch
            checked={appearance.reduceMotion}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.appearance.reduceMotion = value;
              })
            }
          />
        </SettingRow>
        <SettingFootnote>
          Motion preferences also lower chart animations. Fullscreen video is never animated.
        </SettingFootnote>
      </SettingsSection>

      {!isMobilePlatform ? (
      <SettingsSection
        title="Room chat panel"
        description="Layout preferences for the integrated player chat."
      >
        <SettingRow
          title="Open chat when entering a room"
          description="The panel can always be toggled with C."
        >
          <Switch
            checked={appearance.chatOpen}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.appearance.chatOpen = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <div className="py-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Panel width</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Drag the divider in a room to adjust it directly.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {Math.round(appearance.chatWidth)} px
            </span>
          </div>
          <Slider
            className="mt-3"
            min={300}
            max={520}
            step={4}
            value={[appearance.chatWidth]}
            onValueChange={([value]) =>
              updateSettings((draft) => {
                if (value != null) draft.appearance.chatWidth = value;
              })
            }
          />
          <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground/60">
            <span>300 px</span>
            <button
              onClick={() =>
                updateSettings((draft) => {
                  draft.appearance.chatWidth = 372;
                })
              }
              className="text-muted-foreground hover:text-foreground"
            >
              Reset to 372 px
            </button>
            <span>520 px</span>
          </div>
        </div>
      </SettingsSection>
      ) : null}

      <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <PanelLeftClose className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Layout preferences are saved per device and restored the next time you open SeekPlay.
          Room-specific state such as the current film is stored with the room.
        </span>
      </div>
    </div>
  );
}

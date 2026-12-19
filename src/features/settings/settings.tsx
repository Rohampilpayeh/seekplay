import { useLocation, useNavigate } from "react-router-dom";
import {
  Download,
  MessageSquare,
  MonitorPlay,
  Network,
  Palette,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader } from "@/components/shared/layout-bits";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { isMobilePlatform } from "@/services/bridge";
import { GeneralSettings } from "./general";
import { AppearanceSettings } from "./appearance";
import { PlayerSettings } from "./player";
import { ChatSettings } from "./chat";
import { NetworkSettings } from "./network";
import { PrivacySettings } from "./privacy";
import { UpdatesSettings } from "./updates";

type SectionId = "general" | "appearance" | "player" | "chat" | "network" | "privacy" | "updates";

const SECTIONS: { id: SectionId; label: string; icon: LucideIcon; description: string }[] = [
  {
    id: "general",
    label: "General",
    icon: UserRound,
    description: isMobilePlatform ? "Profile, lock and language" : "Profile, startup and language",
  },
  { id: "appearance", label: "Appearance", icon: Palette, description: "Theme, accent and layout" },
  {
    id: "player",
    label: "Player",
    icon: MonitorPlay,
    description: "Engine, subtitles and controls",
  },
  { id: "chat", label: "Chat", icon: MessageSquare, description: "Messages, images and downloads" },
  {
    id: "network",
    label: "Network",
    icon: Network,
    description: "Discovery, transport and reliability",
  },
  {
    id: "privacy",
    label: "Privacy",
    icon: ShieldCheck,
    description: "Visibility, blocks and local data",
  },
  { id: "updates", label: "Updates", icon: Download, description: "Version and release channel" },
];

export function SettingsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const version = useAppStore((state) => state.snapshot.version);
  const raw = location.pathname.replace(/^\/settings\/?/, "").split("/")[0] ?? "";
  const section = (SECTIONS.find((entry) => entry.id === raw)?.id ?? "general") as SectionId;
  const active = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0];

  return (
    <PageContainer>
      <PageHeader
        title="Settings"
        description="Preferences are stored locally and applied as you change them. Nothing here is synced to an account."
      />

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[228px_minmax(0,1fr)]">
        <nav className="min-w-0 lg:sticky lg:top-0 lg:self-start" aria-label="Settings sections">
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 lg:flex lg:flex-col lg:gap-1">
            {SECTIONS.map((entry) => {
              const Icon = entry.icon;
              const isActive = entry.id === section;
              return (
                <button
                  key={entry.id}
                  onClick={() => navigate(`/settings/${entry.id}`)}
                  className={cn(
                    "flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center transition-colors sm:min-h-10 sm:flex-row sm:gap-1.5 sm:px-2 lg:h-auto lg:min-h-0 lg:w-full lg:flex-row lg:items-center lg:gap-2.5 lg:px-2.5 lg:py-2 lg:text-left",
                    isActive
                      ? "bg-elevated text-foreground"
                      : "text-muted-foreground hover:bg-elevated/50 hover:text-foreground",
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      isActive ? "text-accent" : "text-muted-foreground",
                    )}
                  />
                  <span className="min-w-0">
                    <span className="block max-w-full truncate text-xs font-medium lg:whitespace-normal">{entry.label}</span>
                    <span className="hidden truncate text-2xs text-muted-foreground lg:block">
                      {entry.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 hidden rounded-lg border border-border/70 bg-card/50 p-3 lg:block">
            <p className="text-2xs font-medium text-foreground">SeekPlay {version}</p>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
              Watch together. Stay connected.
            </p>
          </div>
        </nav>

        <div className="min-w-0">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-md font-semibold">{active?.label ?? "General"}</h2>
              <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{active?.description}</p>
            </div>
            <span className="hidden text-2xs text-muted-foreground/70 sm:block">
              Saved automatically
            </span>
          </div>
          {section === "general" ? <GeneralSettings /> : null}
          {section === "appearance" ? <AppearanceSettings /> : null}
          {section === "player" ? <PlayerSettings /> : null}
          {section === "chat" ? <ChatSettings /> : null}
          {section === "network" ? <NetworkSettings /> : null}
          {section === "privacy" ? <PrivacySettings /> : null}
          {section === "updates" ? <UpdatesSettings /> : null}
        </div>
      </div>
    </PageContainer>
  );
}

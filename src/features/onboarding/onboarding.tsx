import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FolderPlus,
  ImagePlus,
  LockKeyhole,
  MonitorPlay,
  Radio,
  ShieldCheck,
  UserRound,
  Wifi,
  X,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { VIDEO_EXTENSIONS } from "@/lib/media-extensions";
import { toast } from "sonner";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AVATAR_COLORS } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { createPinRecord, markProfileUnlocked } from "@/lib/profile";
import type { AppSettings, Avatar as AvatarType } from "@/types";

const STEPS = [
  { id: "account", label: "Account" },
  { id: "media", label: "Media" },
  { id: "player", label: "Playback" },
  { id: "network", label: "Network" },
  { id: "finish", label: "Finish" },
];

export function Onboarding() {
  const snapshot = useAppStore((state) => state.snapshot);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const settings = snapshot.settings;

  const canContinue = useMemo(() => {
    if (step === 0) {
      const name = settings.username.trim();
      return name.length >= 2 && name.length <= 32;
    }
    return true;
  }, [settings.username, step]);

  const next = () => {
    if (!canContinue) return;
    if (step === 0 && pinEnabled) {
      if (pin.length < 4) {
        setPinError("Use at least 4 characters.");
        return;
      }
      if (pin !== pinConfirm) {
        setPinError("The two PINs do not match.");
        return;
      }
    }
    setPinError(null);
    setStep((value) => Math.min(STEPS.length - 1, value + 1));
  };
  const back = () => setStep((value) => Math.max(0, value - 1));

  const pickAvatar = async () => {
    if (!isDesktop) {
      toast.info("Avatar files can be chosen in the desktop app");
      return;
    }
    const selected = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (typeof selected !== "string") return;
    try {
      const stored = await api.importAvatar(selected);
      updateSettings((draft) => {
        draft.avatar = { kind: "image", value: stored, color: draft.avatar.color };
      }, false);
    } catch (error) {
      toast.error("Avatar could not be loaded", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const pickFolder = async () => {
    if (!isDesktop) {
      toast.info("Folder access is available in the desktop app");
      return;
    }
    let folders: string[] = [];
    if (isMobilePlatform) {
      let selected: string | string[] | null = null;
      try {
        selected = await open({
          multiple: true,
          pickerMode: "video",
          filters: [{ name: "Videos", extensions: VIDEO_EXTENSIONS }],
        });
      } catch (error) {
        toast.error("Videos could not be picked", {
          description: error instanceof Error ? error.message : undefined,
        });
        return;
      }
      const paths = Array.isArray(selected) ? selected : typeof selected === "string" ? [selected] : [];
      const first = paths[0];
      folders = first ? [first.replace(/[\\/][^\\/]+$/, "")] : [];
    } else {
      const selected = await open({ directory: true, multiple: true });
      folders = Array.isArray(selected)
        ? selected
        : typeof selected === "string"
          ? [selected]
          : [];
    }
    if (folders.length === 0) return;
    updateSettings((draft) => {
      draft.mediaFolders = Array.from(new Set([...draft.mediaFolders, ...folders]));
    }, false);
  };

  const finish = async () => {
    setSaving(true);
    setPinError(null);
    try {
      let account = {
        createdAt: settings.account.createdAt ?? new Date().toISOString(),
        pinHash: null as string | null,
        pinSalt: null as string | null,
      };
      if (pinEnabled) {
        account = { ...account, ...(await createPinRecord(pin)) };
      }
      const payload: AppSettings = {
        ...settings,
        account,
        player: {
          ...settings.player,
          engine: isMobilePlatform ? "builtin" : settings.player.engine,
        },
        onboarded: true,
        avatar: {
          ...settings.avatar,
          value: settings.avatar.kind === "image" ? settings.avatar.value : "",
        },
      };
      const created = await api.completeOnboarding(payload);
      markProfileUnlocked();
      useAppStore.getState().replace(created);
      toast.success("Profile created", {
        description: isMobilePlatform
          ? "Add videos from your library whenever you are ready."
          : "Add a folder from your library whenever you are ready.",
      });
      if (payload.mediaFolders.length > 0) {
        void api
          .scanLibrary()
          .then((scanned) => useAppStore.getState().apply(scanned))
          .catch(() => undefined);
      }
    } catch (error) {
      toast.error("Profile could not be saved", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full items-center justify-center bg-[hsl(var(--background))] p-0 sm:p-4 md:p-6">
      <div className="grid h-dvh w-full max-w-5xl overflow-hidden rounded-none border-0 border-border bg-card shadow-panel sm:h-[min(700px,calc(100vh-32px))] sm:rounded-2xl sm:border md:grid-cols-[310px_1fr]">
        <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border/70 bg-sidebar p-7 md:flex">
          <div>
            <div className="flex items-center gap-2.5">
              <LogoMark className="size-9" />
              <span className="text-md font-semibold tracking-[-0.02em] text-sidebar-foreground">
                Seek<span className="text-accent-soft">Play</span>
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-sidebar-muted">
              Watch together on your own network.
            </p>
          </div>

          <div className="space-y-4">
            <h2 className="text-[22px] font-semibold leading-tight tracking-[-0.03em] text-sidebar-foreground">
              Create your profile.
              <br />
              Keep everything local.
            </h2>
            <p className="text-xs leading-relaxed text-sidebar-muted">
              No email, no cloud account, no central video server. Your name, watch history and
              library index stay on this {isMobilePlatform ? "device" : "PC"}.
            </p>
          </div>

          <ol className="space-y-2.5">
            {STEPS.map((item, index) => (
              <li key={item.id} className="flex items-center gap-2.5 text-xs">
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full border text-[10px]",
                    index < step
                      ? "border-highlight/40 bg-highlight/20 text-highlight"
                      : index === step
                        ? "border-highlight bg-highlight text-sidebar"
                        : "border-sidebar-border text-sidebar-muted/60",
                  )}
                >
                  {index < step ? <Check className="size-3" /> : index + 1}
                </span>
                <span className={index === step ? "text-sidebar-foreground" : "text-sidebar-muted"}>
                  {item.label}
                </span>
              </li>
            ))}
          </ol>

          <p className="flex items-center gap-2 text-2xs text-sidebar-muted/70">
            <ShieldCheck className="size-3.5" />
            Media never leaves your device unless you share it.
          </p>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4 py-2.5 sm:px-6 md:h-14 md:py-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 md:hidden">
                <LogoMark className="size-5 shrink-0" />
                <span className="text-sm font-semibold">SeekPlay</span>
              </div>
              <p className="mt-0.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground md:mt-0">
                Step {step + 1} of {STEPS.length} · {STEPS[step]?.label}
              </p>
            </div>
            <div className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-[hsl(var(--input))] sm:w-28 md:w-40">
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 scrollbar-slim sm:px-6 sm:py-7 md:px-9">
            {step === 0 ? (
              <StepAccount
                settings={settings}
                updateSettings={updateSettings}
                onPickAvatar={() => void pickAvatar()}
                pinEnabled={pinEnabled}
                onPinEnabledChange={(enabled) => {
                  setPinEnabled(enabled);
                  if (!enabled) {
                    setPin("");
                    setPinConfirm("");
                    setPinError(null);
                  }
                }}
                pin={pin}
                onPinChange={(value) => {
                  setPin(value);
                  setPinError(null);
                }}
                pinConfirm={pinConfirm}
                onPinConfirmChange={(value) => {
                  setPinConfirm(value);
                  setPinError(null);
                }}
                pinError={pinError}
              />
            ) : step === 1 ? (
              <StepMedia
                settings={settings}
                onPick={() => void pickFolder()}
                onRemove={(folder) =>
                  updateSettings((draft) => {
                    draft.mediaFolders = draft.mediaFolders.filter((entry) => entry !== folder);
                  }, false)
                }
              />
            ) : step === 2 ? (
              <StepPlayer settings={settings} updateSettings={updateSettings} />
            ) : step === 3 ? (
              <StepNetwork
                settings={settings}
                updateSettings={updateSettings}
                snapshot={snapshot}
              />
            ) : (
              <StepFinish settings={settings} pinEnabled={pinEnabled} />
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between border-t border-border/70 px-4 py-3 sm:px-6 sm:py-4">
            <Button variant="ghost" size="sm" onClick={back} disabled={step === 0}>
              <ArrowLeft />
              Back
            </Button>
            <div className="flex items-center gap-2">
              {step < STEPS.length - 1 ? (
                <Button size="sm" onClick={next} disabled={!canContinue}>
                  Continue
                  <ArrowRight />
                </Button>
              ) : (
                <Button size="sm" onClick={() => void finish()} loading={saving}>
                  <Check />
                  Start using SeekPlay
                </Button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function StepShell({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-lg">
      <span className="mb-3 flex size-10 items-center justify-center rounded-lg border border-accent/20 bg-accent/10 text-accent sm:mb-4">
        <Icon className="size-5" />
      </span>
      <h2 className="text-lg font-semibold tracking-[-0.02em]">{title}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-5 sm:mt-6">{children}</div>
    </div>
  );
}

function StepAccount({
  settings,
  updateSettings,
  onPickAvatar,
  pinEnabled,
  onPinEnabledChange,
  pin,
  onPinChange,
  pinConfirm,
  onPinConfirmChange,
  pinError,
}: {
  settings: AppSettings;
  updateSettings: (mutate: (draft: AppSettings) => void, persist?: boolean) => void;
  onPickAvatar: () => void;
  pinEnabled: boolean;
  onPinEnabledChange: (enabled: boolean) => void;
  pin: string;
  onPinChange: (value: string) => void;
  pinConfirm: string;
  onPinConfirmChange: (value: string) => void;
  pinError: string | null;
}) {
  const chooseColor = (color: string) => {
    const avatar: AvatarType = { kind: "initial", value: "", color };
    updateSettings((draft) => {
      draft.avatar = avatar;
    }, false);
  };

  return (
    <StepShell
      icon={UserRound}
      title="Create your local profile"
      description={
        isMobilePlatform
          ? "This name is shown to people you invite. It is stored only on this device — there is no email signup or cloud account."
          : "This name is shown to people you invite. It is stored only on this computer — there is no email signup or cloud account."
      }
    >
      <div className="flex items-center gap-4 rounded-xl border border-border/80 bg-[hsl(var(--background))] p-4">
        <Avatar
          name={settings.username || "You"}
          color={settings.avatar.color}
          src={settings.avatar.kind === "image" ? settings.avatar.value : null}
          size="xl"
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{settings.username.trim() || "Your name"}</p>
          <p className="mt-0.5 text-2xs text-muted-foreground">Seen on your local network</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {!isMobilePlatform ? (
              <Button variant="secondary" size="xs" onClick={onPickAvatar}>
                <ImagePlus />
                Choose image
              </Button>
            ) : null}
            {settings.avatar.kind === "image" ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  updateSettings((draft) => {
                    draft.avatar = {
                      kind: "initial",
                      value: "",
                      color: draft.avatar.color,
                    };
                  }, false)
                }
              >
                Use initials
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <label htmlFor="signup-name" className="mb-1.5 block text-xs font-medium">
          Display name
        </label>
        <Input
          id="signup-name"
          autoFocus
          maxLength={32}
          value={settings.username}
          placeholder="e.g. Alex"
          onChange={(event) =>
            updateSettings((draft) => {
              draft.username = event.target.value;
              draft.account.createdAt ??= new Date().toISOString();
            }, false)
          }
        />
        <p className="mt-1.5 text-2xs text-muted-foreground">2–32 characters. No email needed.</p>
      </div>

      <div className="mt-4">
        <p className="mb-2 text-xs font-medium">Profile color</p>
        <div className="flex flex-wrap gap-2">
          {AVATAR_COLORS.map((color) => (
            <button
              key={color}
              onClick={() => chooseColor(color)}
              className={cn(
                "size-8 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-105 mobile:size-11",
                settings.avatar.color === color && settings.avatar.kind === "initial"
                  ? "ring-2 ring-foreground/70"
                  : "ring-1 ring-border",
              )}
              style={{ backgroundColor: color }}
              aria-label={`Choose color ${color}`}
            />
          ))}
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-border/80 bg-[hsl(var(--background))] p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
              <LockKeyhole className="size-4" />
            </span>
            <div>
              <p className="text-xs font-medium">Protect this profile with a PIN</p>
              <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
                Optional. The PIN is salted and hashed on this{" "}
                {isMobilePlatform ? "device" : "PC"}. It locks the app, not your media files.
              </p>
            </div>
          </div>
          <Switch checked={pinEnabled} onCheckedChange={onPinEnabledChange} />
        </div>

        {pinEnabled ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="signup-pin" className="mb-1.5 block text-2xs font-medium">
                PIN or passcode
              </label>
              <Input
                id="signup-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={32}
                value={pin}
                placeholder="At least 4 characters"
                onChange={(event) => onPinChange(event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="signup-pin-confirm" className="mb-1.5 block text-2xs font-medium">
                Confirm PIN
              </label>
              <Input
                id="signup-pin-confirm"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={32}
                value={pinConfirm}
                placeholder="Repeat it"
                onChange={(event) => onPinConfirmChange(event.target.value)}
              />
            </div>
          </div>
        ) : null}
        {pinError ? <p className="mt-2 text-2xs text-danger">{pinError}</p> : null}
      </div>
    </StepShell>
  );
}

function StepMedia({
  settings,
  onPick,
  onRemove,
}: {
  settings: AppSettings;
  onPick: () => void;
  onRemove: (folder: string) => void;
}) {
  return (
    <StepShell
      icon={FolderPlus}
      title={isMobilePlatform ? "Add videos from this device" : "Add the folders you already use"}
      description={
        isMobilePlatform
          ? "Pick videos stored on your phone. SeekPlay copies them into its private folder so they play offline. They are never uploaded."
          : "SeekPlay indexes titles and metadata in place. Files are never moved, renamed or uploaded."
      }
    >
      <Button variant="secondary" size="sm" onClick={onPick}>
        <FolderPlus />
        {isMobilePlatform ? "Add videos" : "Add media folder"}
      </Button>
      <div className="mt-4 space-y-1.5">
        {settings.mediaFolders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-9 text-center">
            <FolderPlus className="mx-auto mb-2 size-5 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">
              {isMobilePlatform
                ? "No videos yet. You can add them later from the movie library."
                : "No folders yet. You can add them later from the movie library."}
            </p>
          </div>
        ) : (
          settings.mediaFolders.map((folder) => (
            <div
              key={folder}
              className="group flex items-center gap-2 rounded-lg border border-border bg-[hsl(var(--background))] px-3 py-2.5"
            >
              <FolderPlus className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-xs">{folder}</span>
              <button
                onClick={() => onRemove(folder)}
                className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger mobile:size-10"
                aria-label={`Remove ${folder}`}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
      <p className="mt-4 flex items-start gap-2 text-2xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
        Sidecar and embedded subtitles, including PGS, VobSub and DVB images, are picked up
        automatically.
      </p>
    </StepShell>
  );
}

function StepPlayer({
  settings,
  updateSettings,
}: {
  settings: AppSettings;
  updateSettings: (mutate: (draft: AppSettings) => void, persist?: boolean) => void;
}) {
  const engines = [
    {
      value: "builtin" as const,
      title: "Built-in player",
      body: isMobilePlatform
        ? "Plays inside SeekPlay with synchronized controls and subtitles."
        : "Embedded in SeekPlay, with synchronized controls and subtitles.",
    },
    ...(isMobilePlatform
      ? []
      : [
          {
            value: "mpv" as const,
            title: "mpv",
            body: "Opens in its own window. Detected automatically, or set the path in Settings.",
          },
          {
            value: "vlc" as const,
            title: "VLC",
            body: "Controls VLC over its local HTTP interface.",
          },
        ]),
  ];
  return (
    <StepShell
      icon={MonitorPlay}
      title={isMobilePlatform ? "Built-in playback" : "Choose your playback engine"}
      description={
        isMobilePlatform
          ? "SeekPlay uses its built-in player on this device. It needs no extra install."
          : "The built-in player needs no extra install. mpv or VLC add wider codec coverage in their own windows."
      }
    >
      <div className="space-y-2">
        {engines.map((option) => (
          <button
            key={option.value}
            onClick={() =>
              updateSettings((draft) => {
                draft.player.engine = option.value;
              }, false)
            }
            className={cn(
              "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors",
              settings.player.engine === option.value
                ? "border-accent/50 bg-accent/[0.06]"
                : "border-border hover:border-input",
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex size-4 items-center justify-center rounded-full border",
                settings.player.engine === option.value
                  ? "border-accent bg-accent"
                  : "border-input",
              )}
            >
              {settings.player.engine === option.value ? (
                <Check className="size-2.5 text-accent-foreground" />
              ) : null}
            </span>
            <span>
              <span className="block text-xs font-medium">{option.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                {option.body}
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className="mt-5 rounded-xl border border-border/80 bg-[hsl(var(--background))] p-3.5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium">Resume where I left off</p>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              Applies to the library and the built-in player.
            </p>
          </div>
          <Switch
            checked={settings.player.resumePlayback}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.player.resumePlayback = value;
              }, false)
            }
          />
        </div>
      </div>
    </StepShell>
  );
}

function StepNetwork({
  settings,
  updateSettings,
  snapshot,
}: {
  settings: AppSettings;
  updateSettings: (mutate: (draft: AppSettings) => void, persist?: boolean) => void;
  snapshot: ReturnType<typeof useAppStore.getState>["snapshot"];
}) {
  return (
    <StepShell
      icon={Radio}
      title="Find people on your network"
      description="SeekPlay advertises a small local service so nearby devices can see your profile. It shares your name, device name and room code — never your files."
    >
      <div className="flex items-center justify-between rounded-xl border border-border bg-[hsl(var(--background))] p-4">
        <div className="pr-4">
          <p className="text-xs font-medium">Local discovery</p>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
            Uses mDNS on your LAN. Works without internet access.
          </p>
        </div>
        <Switch
          checked={settings.network.discoveryEnabled}
          onCheckedChange={(value) =>
            updateSettings((draft) => {
              draft.network.discoveryEnabled = value;
            }, false)
          }
        />
      </div>
      <div className="mt-4 divide-y divide-border/60 rounded-xl border border-border bg-[hsl(var(--background))] text-xs">
        <Row
          label="Local listener"
          value={
            snapshot.network.lanActive
              ? `Active on port ${snapshot.network.listenPort || "—"}`
              : "Not running"
          }
          ok={snapshot.network.lanActive}
        />
        <Row
          label="Local addresses"
          value={
            snapshot.network.localAddresses.length > 0
              ? snapshot.network.localAddresses.join(", ")
              : "None detected"
          }
          ok={snapshot.network.localAddresses.length > 0}
        />
        <Row label="Devices found" value={`${snapshot.network.onlinePeers} online`} ok />
      </div>
      <div className="mt-4 space-y-2 text-xs text-muted-foreground">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
          <span>Incoming connections are authenticated with per-device keys.</span>
        </div>
        <div className="flex items-start gap-2">
          <Wifi className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span>You can also connect directly with an IP address and port.</span>
        </div>
      </div>
      <p className="mt-4 text-2xs leading-relaxed text-muted-foreground">
        {isMobilePlatform
          ? "Keep both devices on the same Wi-Fi network to find each other automatically."
          : "If Windows Firewall prompts you, allow SeekPlay on private networks."}
      </p>
    </StepShell>
  );
}

function Row({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-1.5 text-right">
        <span
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            ok ? "bg-success" : "bg-muted-foreground/40",
          )}
        />
        <span className="truncate text-foreground">{value}</span>
      </span>
    </div>
  );
}

function StepFinish({ settings, pinEnabled }: { settings: AppSettings; pinEnabled: boolean }) {
  return (
    <div className="mx-auto max-w-lg">
      <span className="mb-4 flex size-10 items-center justify-center rounded-lg border border-success/25 bg-success/10 text-success">
        <Check className="size-5" />
      </span>
      <h2 className="text-lg font-semibold tracking-[-0.02em]">
        Everything is ready, {settings.username.trim() || "friend"}.
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
        Your profile is stored on this device. You can change any of this later in Settings.
      </p>
      <div className="mt-6 divide-y divide-border/60 rounded-xl border border-border bg-[hsl(var(--background))] text-xs">
        <div className="flex justify-between gap-4 px-3.5 py-2.5">
          <span className="text-muted-foreground">Profile</span>
          <span className="truncate">{settings.username || "Not set"}</span>
        </div>
        <div className="flex justify-between gap-4 px-3.5 py-2.5">
          <span className="text-muted-foreground">Profile lock</span>
          <span>{pinEnabled || settings.account.pinHash ? "PIN enabled" : "Not set"}</span>
        </div>
        <div className="flex justify-between gap-4 px-3.5 py-2.5">
          <span className="text-muted-foreground">
            {isMobilePlatform ? "Imported videos" : "Media folders"}
          </span>
          <span>{settings.mediaFolders.length}</span>
        </div>
        <div className="flex justify-between gap-4 px-3.5 py-2.5">
          <span className="text-muted-foreground">Playback</span>
          <span>
            {settings.player.engine === "mpv"
              ? "mpv"
              : settings.player.engine === "vlc"
                ? "VLC"
                : "Built-in"}
          </span>
        </div>
        <div className="flex justify-between gap-4 px-3.5 py-2.5">
          <span className="text-muted-foreground">LAN discovery</span>
          <span>{settings.network.discoveryEnabled ? "On" : "Off"}</span>
        </div>
      </div>
      <p className="mt-4 flex items-start gap-2 text-2xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
        No email, no cloud sync, no central video server. Settings stay on this device.
      </p>
    </div>
  );
}

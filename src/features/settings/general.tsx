import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import {
  Copy,
  ImagePlus,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { Avatar, AVATAR_COLORS } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingRow } from "@/components/shared/layout-bits";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { createPinRecord } from "@/lib/profile";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { Avatar as AvatarType } from "@/types";
import { SettingsSection, SettingDivider, SettingFootnote } from "./shared";

export function GeneralSettings() {
  const snapshot = useAppStore((state) => state.snapshot);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const settings = snapshot.settings;
  const [picking, setPicking] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [savingPin, setSavingPin] = useState(false);
  const hasPin = Boolean(settings.account.pinHash);

  const pickAvatar = async () => {
    if (!isDesktop) {
      toast.info("Avatar images can be chosen in the desktop app");
      return;
    }
    setPicking(true);
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
      });
      if (typeof selected !== "string") return;
      const stored = await api.importAvatar(selected);
      updateSettings((draft) => {
        draft.avatar = { kind: "image", value: stored, color: draft.avatar.color };
      });
    } catch (error) {
      toast.error("Avatar could not be loaded", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setPicking(false);
    }
  };

  const chooseColor = (color: string) => {
    const avatar: AvatarType = { kind: "initial", value: "", color };
    updateSettings((draft) => {
      draft.avatar = avatar;
    });
  };

  const copyPeerId = async () => {
    await navigator.clipboard.writeText(snapshot.identity.peerId);
    toast.success("Device identity copied");
  };

  const openPinDialog = () => {
    setPin("");
    setPinConfirm("");
    setPinError(null);
    setPinOpen(true);
  };

  const savePin = async () => {
    if (pin.length < 4) {
      setPinError("Use at least 4 characters.");
      return;
    }
    if (pin !== pinConfirm) {
      setPinError("The two PINs do not match.");
      return;
    }
    setSavingPin(true);
    try {
      const record = await createPinRecord(pin);
      updateSettings((draft) => {
        draft.account.pinHash = record.pinHash;
        draft.account.pinSalt = record.pinSalt;
        draft.account.createdAt ??= new Date().toISOString();
      });
      setPinOpen(false);
      setPin("");
      setPinConfirm("");
      toast.success(hasPin ? "PIN updated" : "Profile lock enabled");
    } catch (error) {
      toast.error("PIN could not be saved", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSavingPin(false);
    }
  };

  const removePin = () => {
    updateSettings((draft) => {
      draft.account.pinHash = null;
      draft.account.pinSalt = null;
    });
    toast.success("Profile lock removed");
  };

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Profile"
        description="This is how you appear to people on your network. It is stored on this device."
      >
        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
          <Avatar
            name={settings.username || "You"}
            color={settings.avatar.color}
            src={settings.avatar.kind === "image" ? settings.avatar.value : null}
            size="xl"
          />
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <label htmlFor="settings-username" className="mb-1.5 block text-xs font-medium">
                Display name
              </label>
              <Input
                id="settings-username"
                value={settings.username}
                maxLength={32}
                placeholder="Your name"
                onChange={(event) =>
                  updateSettings((draft) => {
                    draft.username = event.target.value;
                  })
                }
                className="sm:max-w-xs"
              />
              <p className="mt-1.5 text-2xs text-muted-foreground">
                2–32 characters. Visible in rooms and friend requests.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isMobilePlatform ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void pickAvatar()}
                  loading={picking}
                >
                  <ImagePlus />
                  Choose image
                </Button>
              ) : null}
              {settings.avatar.kind === "image" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    updateSettings((draft) => {
                      draft.avatar = { kind: "initial", value: "", color: draft.avatar.color };
                    })
                  }
                >
                  <Trash2 />
                  Remove image
                </Button>
              ) : null}
            </div>
          </div>
        </div>
        <SettingDivider />
        <div className="py-4">
          <p className="mb-2 text-xs font-medium">Avatar color</p>
          {isMobilePlatform ? (
            <p className="mb-2.5 text-2xs text-muted-foreground">
              Your initials are shown on this device with the color you pick here.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 mobile:gap-2.5">
            {AVATAR_COLORS.map((color) => (
              <button
                key={color}
                onClick={() => chooseColor(color)}
                className={cn(
                  "size-8 rounded-full ring-offset-2 ring-offset-card transition-transform hover:scale-105 mobile:size-11",
                  settings.avatar.color === color && settings.avatar.kind === "initial"
                    ? "ring-2 ring-white/80"
                    : "ring-1 ring-white/10",
                )}
                style={{ backgroundColor: color }}
                aria-label={`Use avatar color ${color}`}
              />
            ))}
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Profile lock"
        description={isMobilePlatform ? "Optional. A PIN is checked locally when SeekPlay starts, so someone using this device cannot open your rooms and chat." : "Optional. A PIN is checked locally when SeekPlay starts, so someone using this Windows account cannot open your rooms and chat."}
      >
        <SettingRow
          className="flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6"
          title={hasPin ? "PIN protection is on" : "No PIN set"}
          description={
            hasPin
              ? "SeekPlay asks for your PIN after it starts. The PIN is salted and hashed on this device."
              : "Set a PIN if other people use this device. It does not encrypt your media files."
          }
        >
          <div className="flex flex-wrap items-center gap-2 mobile:w-full">
            <Button variant="secondary" size="sm" onClick={openPinDialog}>
              <KeyRound />
              {hasPin ? "Change PIN" : "Set a PIN"}
            </Button>
            {hasPin ? (
              <Button variant="ghost" size="sm" onClick={removePin}>
                <Trash2 />
                Remove
              </Button>
            ) : null}
          </div>
        </SettingRow>
      </SettingsSection>

      {!isMobilePlatform ? (
      <SettingsSection
        title="Startup"
        description="Control how SeekPlay behaves when Windows starts."
      >
        <SettingRow
          title="Launch at startup"
          description="Start SeekPlay when you sign in to this computer."
        >
          <Switch
            checked={settings.launchOnStartup}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.launchOnStartup = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Start minimized"
          description="Start minimized to the taskbar when SeekPlay opens."
        >
          <Switch
            checked={settings.startMinimized}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.startMinimized = value;
              })
            }
          />
        </SettingRow>
      </SettingsSection>
      ) : null}

      <SettingsSection
        title="Language and region"
        description="Dates and times follow your system unless you choose English explicitly."
      >
        <SettingRow
          title="Interface language"
          description="SeekPlay currently ships in English only. Dates and times follow your system."
        >
          <span className="rounded-md border border-border/70 px-2.5 py-1 text-xs text-muted-foreground">
            English
          </span>
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        title="This device"
        description="Share the ID below to get friend requests from any network. It is generated locally and never tied to an account."
      >
        <div className="space-y-3 py-4">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/70 bg-[hsl(var(--background))] px-3 py-2.5">
            <span className="flex size-8 items-center justify-center rounded-md bg-accent/10 text-accent">
              <UserRound className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-2xs text-muted-foreground">Peer ID (share to add friends)</p>
              <p className="truncate font-mono text-xs">
                {snapshot.identity.peerId || "Not created yet"}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => void copyPeerId()}
              aria-label="Copy peer ID"
              disabled={!snapshot.identity.peerId}
            >
              <Copy />
            </Button>
          </div>
          <p className="flex items-start gap-2 text-2xs leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
            <span>
              Created {formatRelativeTime(snapshot.identity.createdAt)} on this device. Connections
              are authenticated with this key; deleting app data creates a new identity.
            </span>
          </p>
        </div>
        <SettingFootnote>
          SeekPlay creates a local profile only. There is no email signup, cloud account or remote
          sign-in. Everything in this section is stored on {isMobilePlatform ? "this device" : "this PC"}.
        </SettingFootnote>
      </SettingsSection>

      <Dialog open={pinOpen} onOpenChange={setPinOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{hasPin ? "Change your PIN" : "Set a profile PIN"}</DialogTitle>
            <DialogDescription>
              The PIN is salted and hashed locally. It locks the profile on {isMobilePlatform ? "this device" : "this PC"} and does not
              encrypt your media files. Use at least 4 characters.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label htmlFor="settings-pin" className="mb-1.5 block text-xs font-medium">
                New PIN
              </label>
              <Input
                id="settings-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                autoFocus
                maxLength={32}
                value={pin}
                onChange={(event) => {
                  setPin(event.target.value);
                  setPinError(null);
                }}
              />
            </div>
            <div>
              <label htmlFor="settings-pin-confirm" className="mb-1.5 block text-xs font-medium">
                Confirm PIN
              </label>
              <Input
                id="settings-pin-confirm"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={32}
                value={pinConfirm}
                onChange={(event) => {
                  setPinConfirm(event.target.value);
                  setPinError(null);
                }}
              />
            </div>
            {pinError ? <p className="text-2xs text-danger">{pinError}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setPinOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void savePin()} loading={savingPin}>
              <LockKeyhole />
              {hasPin ? "Update PIN" : "Enable lock"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clapperboard,
  Copy,
  Globe2,
  Link2,
  Settings2,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Field, SettingRow } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAppStore } from "@/store/app";
import { api } from "@/services/bridge";
import type { Invite, Room, RoomConfig } from "@/types";

const emptyConfig = (): RoomConfig => ({
  name: "",
  description: "",
  maxParticipants: 6,
  password: "",
  discoverable: true,
  playbackMode: "sync_local",
  permissions: {
    guestsControlPlayback: false,
    guestsCanChat: true,
    guestsCanShareImages: true,
    guestsCanShareFiles: true,
    maxFileMb: 512,
  },
});

export function CreateRoomWizard({
  open,
  onClose,
  onCreated,
  initialMedia,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (room: Room) => void;
  initialMedia: string | null;
}) {
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [config, setConfig] = useState<RoomConfig>(emptyConfig);
  const [mediaId, setMediaId] = useState<string | null>(initialMedia);
  const [saving, setSaving] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);
  const [passwordEnabled, setPasswordEnabled] = useState(false);

  useEffect(() => {
    if (open) {
      setConfig(emptyConfig());
      setMediaId(initialMedia);
      setInvite(null);
      setCreatedRoom(null);
      setPasswordEnabled(false);
      setSaving(false);
    }
  }, [open, initialMedia]);

  const media = snapshot.library.find((item) => item.id === mediaId);
  const passwordInvalid = passwordEnabled && config.password.trim().length < 3;
  const canCreate = config.name.trim().length >= 2 && !passwordInvalid && !saving;
  const updatePermissions = (mutate: (permissions: RoomConfig["permissions"]) => void) => {
    setConfig((current) => {
      const permissions = { ...current.permissions };
      mutate(permissions);
      return { ...current, permissions };
    });
  };

  const create = async () => {
    if (!canCreate) return;
    setSaving(true);
    try {
      const result = await api.createRoom({ ...config, name: config.name.trim() });
      apply(await api.snapshot());
      if (media) apply(await api.setRoomMedia(result.room.id, media.path));
      setInvite(result.invite);
      setCreatedRoom(result.room);
      toast.success("Your watch party is ready", {
        description: "Copy the invitation and send it to your friends.",
      });
    } catch (error) {
      toast.error("Party could not be created", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent size="lg" className="flex max-h-[88dvh] flex-col overflow-hidden p-0">
        {invite && createdRoom ? (
          <InviteSuccess
            invite={invite}
            room={createdRoom}
            onEnter={() => onCreated(createdRoom)}
            onClose={onClose}
          />
        ) : (
          <>
            <DialogHeader className="shrink-0 border-b border-border/70 py-4 pr-12">
              <DialogTitle>New watch party</DialogTitle>
              <DialogDescription className="text-xs">
                Pick a film, choose your seats, and share the invite.
              </DialogDescription>
            </DialogHeader>
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto scrollbar-slim">
                <Field label="Party name" htmlFor="room-name">
                  <Input
                    id="room-name"
                    autoFocus
                    required
                    minLength={2}
                    maxLength={48}
                    value={config.name}
                    onChange={(event) =>
                      setConfig((current) => ({ ...current, name: event.target.value }))
                    }
                    placeholder="Friday Night Cinema"
                  />
                </Field>

                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_150px]">
                  <Field label="Film" htmlFor="party-film">
                    <Select
                      value={mediaId ?? "later"}
                      onValueChange={(value) => setMediaId(value === "later" ? null : value)}
                    >
                      <SelectTrigger id="party-film" aria-label="Film">
                        <SelectValue placeholder="Choose later" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="later">Choose later</SelectItem>
                        {snapshot.library.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Seats" htmlFor="max-participants" hint="Including you · 2–16">
                    <Input
                      id="max-participants"
                      type="number"
                      min={2}
                      max={16}
                      inputMode="numeric"
                      value={config.maxParticipants}
                      onChange={(event) =>
                        setConfig((current) => ({
                          ...current,
                          maxParticipants: Math.max(
                            2,
                            Math.min(16, Number(event.target.value) || 2),
                          ),
                        }))
                      }
                    />
                  </Field>
                </div>

                <div className="flex items-start gap-3 rounded-lg border border-accent/20 bg-accent/[0.05] p-3">
                  <Globe2 className="mt-0.5 size-4 shrink-0 text-accent-strong" />
                  <div className="text-xs leading-relaxed">
                    <p className="font-medium">Invite friends on any network</p>
                    <p className="mt-0.5 text-muted-foreground">
                      SeekPlay connects over your Wi-Fi or the encrypted internet relay
                      automatically. Guests can watch or download your copy of the film.
                    </p>
                  </div>
                </div>

                <details className="group rounded-lg border border-border/80 bg-[hsl(var(--background))]">
                  <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-3 py-3 text-xs font-medium marker:hidden [&::-webkit-details-marker]:hidden">
                    <Settings2 className="size-4 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      Advanced options
                      <span className="mt-0.5 block text-2xs font-normal text-muted-foreground">
                        Password, discovery, description, and guest permissions
                      </span>
                    </span>
                    <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-4 border-t border-border/70 p-4">
                    <Field
                      label="Description"
                      htmlFor="room-description"
                      hint="Optional. A short note for your guests."
                    >
                      <Textarea
                        id="room-description"
                        maxLength={160}
                        value={config.description}
                        onChange={(event) =>
                          setConfig((current) => ({ ...current, description: event.target.value }))
                        }
                        placeholder="What are you watching?"
                        className="min-h-[72px]"
                      />
                    </Field>
                    <div>
                      <SettingRow
                        title="Password protection"
                        description="Ask guests for a password before they request access."
                        className="gap-4 py-1"
                      >
                        <Switch
                          checked={passwordEnabled}
                          onCheckedChange={(enabled) => {
                            setPasswordEnabled(enabled);
                            if (!enabled) {
                              setConfig((current) => ({ ...current, password: "" }));
                            }
                          }}
                          aria-label="Password protection"
                        />
                      </SettingRow>
                      {passwordEnabled ? (
                        <Field label="Room password" htmlFor="room-password" className="mt-3">
                          <Input
                            id="room-password"
                            type="password"
                            value={config.password}
                            onChange={(event) =>
                              setConfig((current) => ({ ...current, password: event.target.value }))
                            }
                            placeholder="At least 3 characters"
                            minLength={3}
                            required
                            aria-invalid={passwordInvalid}
                            aria-describedby={passwordInvalid ? "room-password-error" : undefined}
                          />
                          {passwordInvalid ? (
                            <p id="room-password-error" role="alert" className="mt-1.5 text-xs text-danger">
                              Enter at least 3 characters to create this party.
                            </p>
                          ) : null}
                        </Field>
                      ) : null}
                    </div>
                    <SettingRow
                      title="Show to nearby devices"
                      description="People on your Wi-Fi can find the party. You still approve guests who join with only a room code."
                      className="gap-4 py-1"
                    >
                      <Switch
                        checked={config.discoverable}
                        onCheckedChange={(value) =>
                          setConfig((current) => ({ ...current, discoverable: value }))
                        }
                        aria-label="Show party to nearby devices"
                      />
                    </SettingRow>
                    <div className="divide-y divide-border/60 border-t border-border/70">
                      <PermissionRow
                        title="Guests can control playback"
                        description="Let guests play, pause, and seek for everyone."
                        checked={config.permissions.guestsControlPlayback}
                        onChange={(value) =>
                          updatePermissions((permissions) => {
                            permissions.guestsControlPlayback = value;
                          })
                        }
                      />
                      <PermissionRow
                        title="Guests can chat"
                        description="Allow guest messages in party chat."
                        checked={config.permissions.guestsCanChat}
                        onChange={(value) =>
                          updatePermissions((permissions) => {
                            permissions.guestsCanChat = value;
                          })
                        }
                      />
                      <PermissionRow
                        title="Guests can share photos"
                        description="Show shared images inline in chat."
                        checked={config.permissions.guestsCanShareImages}
                        onChange={(value) =>
                          updatePermissions((permissions) => {
                            permissions.guestsCanShareImages = value;
                          })
                        }
                      />
                      <PermissionRow
                        title="Guests can send files"
                        description="Receivers approve files before transfer."
                        checked={config.permissions.guestsCanShareFiles}
                        onChange={(value) =>
                          updatePermissions((permissions) => {
                            permissions.guestsCanShareFiles = value;
                          })
                        }
                      />
                    </div>
                    <Field
                      label="Maximum attachment size"
                      htmlFor="max-file-size"
                      hint="Larger files are rejected before transfer starts."
                    >
                      <div className="flex items-center gap-2">
                        <Input
                          id="max-file-size"
                          type="number"
                          min={1}
                          max={4096}
                          value={config.permissions.maxFileMb}
                          onChange={(event) =>
                            updatePermissions((permissions) => {
                              permissions.maxFileMb = Math.max(
                                1,
                                Math.min(4096, Number(event.target.value) || 1),
                              );
                            })
                          }
                          className="w-28"
                        />
                        <span className="text-xs text-muted-foreground">MB</span>
                      </div>
                    </Field>
                  </div>
                </details>
              </DialogBody>
              <DialogFooter className="shrink-0 flex-wrap justify-between gap-3 bg-card">
                <p className="hidden items-center gap-1.5 text-2xs text-muted-foreground sm:flex">
                  <ShieldCheck className="size-3.5" />
                  Encrypted guest connections
                </p>
                <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="flex-1 sm:flex-none"
                    onClick={onClose}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    className="flex-[2] sm:flex-none"
                    loading={saving}
                    disabled={!canCreate}
                  >
                    <Clapperboard />
                    Create & get invite
                  </Button>
                </div>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PermissionRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <SettingRow title={title} description={description} className="gap-4 py-3">
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </SettingRow>
  );
}

async function copyText(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  } catch {
    toast.error(`Could not copy ${label.toLowerCase()}`, {
      description: "Select the text and copy it manually.",
    });
  }
}

function InviteSuccess({
  invite,
  room,
  onEnter,
  onClose,
}: {
  invite: Invite;
  room: Room;
  onEnter: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <DialogHeader className="shrink-0 border-b border-border/70 py-4 pr-12">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success/12 text-success">
            <Check className="size-4" />
          </span>
          <div>
            <DialogTitle>Your party is ready</DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">
              {room.name} · {room.maxParticipants} seats
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>
      <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto scrollbar-slim">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
          <div className="min-w-0 space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-medium">Room code</p>
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-border bg-[hsl(var(--background))] px-3 py-2 font-mono text-md font-semibold tracking-[0.12em]">
                  {invite.code}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void copyText(invite.code, "Room code")}
                  aria-label="Copy room code"
                >
                  <Copy />
                </Button>
              </div>
              <p className="mt-1.5 text-2xs text-muted-foreground">
                On the same Wi-Fi, friends can join with this code and your approval.
              </p>
            </div>
            <div>
              <label htmlFor="party-invite-link" className="mb-1.5 block text-xs font-medium">
                Invitation link · works on any network
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="party-invite-link"
                  readOnly
                  value={invite.link}
                  className="min-w-0 font-mono text-2xs"
                  onFocus={(event) => event.target.select()}
                />
                <Button
                  size="sm"
                  className="shrink-0"
                  onClick={() => void copyText(invite.link, "Invitation link")}
                >
                  <Link2 />
                  Copy invite
                </Button>
              </div>
              <p className="mt-1.5 text-2xs text-muted-foreground">
                Share only with people you trust. The link includes the room token.
              </p>
            </div>
          </div>
          <div className="hidden flex-col items-center justify-center self-start rounded-lg border border-border bg-white p-2.5 sm:flex">
            <QRCodeSVG value={invite.link} size={116} bgColor="#ffffff" fgColor="#0B0D12" level="M" />
            <p className="mt-2 text-center text-[10px] font-medium text-neutral-600">Scan to join</p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3 text-xs leading-relaxed text-muted-foreground">
          <Users className="mt-0.5 size-4 shrink-0 text-accent-strong" />
          <span>
            No copy of the film? Guests can watch your copy live or download it inside the party.
          </span>
        </div>
      </DialogBody>
      <DialogFooter className="shrink-0">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
        <Button size="sm" onClick={onEnter}>
          Enter party
          <ArrowRight />
        </Button>
      </DialogFooter>
    </>
  );
}

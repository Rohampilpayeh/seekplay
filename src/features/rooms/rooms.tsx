import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clapperboard,
  Copy,
  Film,
  KeyRound,
  Link2,
  Lock,
  Plus,
  Radio,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader, Field, SettingRow } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState, IconTile } from "@/components/ui/primitives";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useAppStore } from "@/store/app";
import { api } from "@/services/bridge";
import { cn, formatRelativeTime } from "@/lib/utils";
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

export function RoomsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const snapshot = useAppStore((state) => state.snapshot);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [selectedMedia, setSelectedMedia] = useState<string | null>(null);

  useEffect(() => {
    if (params.get("action") === "create") {
      setSelectedMedia(params.get("media"));
      setCreateOpen(true);
    }
    if (params.get("action") === "join") setJoinOpen(true);
  }, [params]);

  const closeCreate = () => {
    setCreateOpen(false);
    const next = new URLSearchParams(params);
    next.delete("action");
    next.delete("media");
    setParams(next, { replace: true });
  };
  const closeJoin = () => {
    setJoinOpen(false);
    const next = new URLSearchParams(params);
    next.delete("action");
    setParams(next, { replace: true });
  };

  const rooms = useMemo(
    () =>
      [...snapshot.rooms].sort(
        (a, b) =>
          Number(b.connected) - Number(a.connected) || b.createdAt.localeCompare(a.createdAt),
      ),
    [snapshot.rooms],
  );

  return (
    <PageContainer wide>
      <PageHeader
        title="Watch parties"
        description="Rooms let everyone play their own copy of a film while playback, chat and media stay in sync."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setJoinOpen(true)}>
              <Ticket />
              Join with code
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus />
              Create room
            </Button>
          </>
        }
      />

      {rooms.length === 0 ? (
        <EmptyState
          icon={Clapperboard}
          title="No rooms yet"
          description="Create a room, pick a film from your library, and invite someone on your network."
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus />
              Create your first room
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => (
            <RoomCard key={room.id} room={room} onOpen={() => navigate(`/rooms/${room.id}`)} />
          ))}
        </div>
      )}

      <div className="mt-8 rounded-xl border border-border/80 bg-card p-4">
        <div className="flex flex-wrap items-center gap-4">
          <IconTile icon={Radio} tone="accent" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium">Room discovery</p>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              {snapshot.network.discoveryEnabled
                ? `${snapshot.peers.filter((peer) => peer.roomCode).length} discoverable ${snapshot.peers.filter((peer) => peer.roomCode).length === 1 ? "room" : "rooms"} nearby. Discoverable rooms still require a valid invitation or host approval.`
                : "Local discovery is off. You can still join with a code or direct address."}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate("/discover")}>
            View nearby devices
            <ArrowRight />
          </Button>
        </div>
      </div>

      <CreateRoomWizard
        open={createOpen}
        onClose={closeCreate}
        initialMedia={selectedMedia}
        onCreated={(room) => {
          closeCreate();
          navigate(`/rooms/${room.id}`);
        }}
      />
      <JoinRoomDialog
        open={joinOpen}
        onClose={closeJoin}
        onJoined={(room) => {
          closeJoin();
          navigate(`/rooms/${room.id}`);
        }}
      />
    </PageContainer>
  );
}

function RoomCard({ room, onOpen }: { room: Room; onOpen: () => void }) {
  const host = room.participants.find((participant) => participant.role === "host");
  return (
    <div className="group flex flex-col rounded-xl border border-border/80 bg-card p-4 transition-colors hover:border-input">
      <div className="flex items-start gap-2.5">
        <IconTile icon={Clapperboard} tone={room.connected ? "accent" : "neutral"} />
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-sm font-medium">{room.name}</p>
            {room.connected ? (
              <Badge variant="success">Live</Badge>
            ) : (
              <Badge variant="outline">Ended</Badge>
            )}
          </div>
          <p className="mt-0.5 truncate text-2xs text-muted-foreground">
            {host ? `Hosted by ${host.username}` : `Hosted by ${room.hostName}`} ·{" "}
            {formatRelativeTime(room.createdAt)}
          </p>
        </button>
        {room.locked ? (
          <Tooltip content="Password protected">
            <Lock className="size-3.5 text-muted-foreground" />
          </Tooltip>
        ) : null}
      </div>

      <div className="mt-3 flex items-center gap-2 rounded-lg border border-border/60 bg-[hsl(var(--background))] px-2.5 py-2">
        <Film className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
          {room.media ? room.media.title : "No film selected"}
        </span>
        <span className="font-mono text-2xs text-foreground">{room.code}</span>
      </div>

      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex -space-x-1.5">
            {room.participants.slice(0, 4).map((participant) => (
              <Avatar
                key={participant.peerId}
                name={participant.username}
                color={participant.avatarColor}
                src={participant.avatarData}
                size="xs"
                className="ring-2 ring-card"
              />
            ))}
          </div>
          <span className="text-2xs text-muted-foreground">
            {room.participants.length}/{room.maxParticipants}
          </span>
        </div>
        <Button variant="secondary" size="xs" onClick={onOpen}>
          {room.connected ? "Open room" : "View"}
          <ArrowRight />
        </Button>
      </div>
    </div>
  );
}

const WIZARD_STEPS = ["Details", "Film", "Access", "Permissions", "Review"];

function CreateRoomWizard({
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
  const [step, setStep] = useState(0);
  const [config, setConfig] = useState<RoomConfig>(emptyConfig);
  const [mediaId, setMediaId] = useState<string | null>(initialMedia);
  const [saving, setSaving] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);
  const [passwordEnabled, setPasswordEnabled] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(0);
      setConfig(emptyConfig());
      setMediaId(initialMedia);
      setInvite(null);
      setCreatedRoom(null);
      setPasswordEnabled(false);
    }
  }, [open, initialMedia]);

  const canContinue =
    step === 0
      ? config.name.trim().length >= 2
      : step === 2 && passwordEnabled
        ? config.password.trim().length >= 3
        : true;
  const media = snapshot.library.find((item) => item.id === mediaId);
  const updatePermissions = (mutate: (permissions: RoomConfig["permissions"]) => void) => {
    setConfig((current) => {
      const permissions = { ...current.permissions };
      mutate(permissions);
      return { ...current, permissions };
    });
  };

  const create = async () => {
    setSaving(true);
    try {
      const result = await api.createRoom(config);
      apply(await api.snapshot());
      if (media) {
        apply(await api.setRoomMedia(result.room.id, media.path));
      }
      setInvite(result.invite);
      setCreatedRoom(result.room);
      toast.success("Room created", {
        description: "Share the code or invitation with your friends.",
      });
    } catch (error) {
      toast.error("Room could not be created", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent size="lg" className="overflow-hidden p-0">
        {invite && createdRoom ? (
          <InviteSuccess
            invite={invite}
            room={createdRoom}
            onEnter={() => onCreated(createdRoom)}
            onClose={onClose}
          />
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-border/70 px-5 py-3.5">
              <div>
                <DialogTitle>Create a watch room</DialogTitle>
                <DialogDescription className="mt-0.5">
                  Set up the room, then invite people.
                </DialogDescription>
              </div>
              <div className="flex items-center gap-1.5">
                {WIZARD_STEPS.map((label, index) => (
                  <span
                    key={label}
                    className={cn(
                      "h-1 rounded-full transition-all",
                      index === step
                        ? "w-5 bg-accent"
                        : index < step
                          ? "w-2 bg-accent/40"
                          : "w-2 bg-border",
                    )}
                    title={label}
                  />
                ))}
              </div>
            </div>

            <DialogBody className="min-h-[360px]">
              <div className="mx-auto max-w-lg">
                {step === 0 ? (
                  <div className="space-y-4">
                    <Field
                      label="Room name"
                      htmlFor="room-name"
                      hint="Visible to everyone you invite."
                    >
                      <Input
                        id="room-name"
                        autoFocus
                        maxLength={48}
                        value={config.name}
                        onChange={(event) =>
                          setConfig((current) => ({ ...current, name: event.target.value }))
                        }
                        placeholder="Friday Night Cinema"
                      />
                    </Field>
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
                        placeholder="Optional description"
                        className="min-h-[76px]"
                      />
                    </Field>
                    <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3 text-2xs leading-relaxed text-muted-foreground">
                      <Radio className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        Rooms are hosted from this device. Playback continues if the internet drops;
                        peers on your LAN stay connected.
                      </span>
                    </div>
                  </div>
                ) : step === 1 ? (
                  <div className="space-y-2">
                    <p className="mb-3 text-xs text-muted-foreground">
                      Pick a film from your library. Everyone needs their own copy for synchronized
                      local playback.
                    </p>
                    {snapshot.library.length === 0 ? (
                      <EmptyState
                        icon={Film}
                        title="No media yet"
                        description="Add a folder in the library, or create the room and choose a film later."
                        compact
                      />
                    ) : (
                      <div className="max-h-[280px] space-y-1 overflow-y-auto pr-1 scrollbar-slim">
                        <button
                          onClick={() => setMediaId(null)}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors",
                            mediaId === null
                              ? "border-accent/50 bg-accent/[0.06]"
                              : "border-border hover:border-input",
                          )}
                        >
                          <Film className="size-4 text-muted-foreground" />
                          <span className="flex-1 text-xs">Choose later</span>
                          {mediaId === null ? <Check className="size-3.5 text-accent" /> : null}
                        </button>
                        {snapshot.library.map((item) => (
                          <button
                            key={item.id}
                            onClick={() => setMediaId(item.id)}
                            className={cn(
                              "flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors",
                              mediaId === item.id
                                ? "border-accent/50 bg-accent/[0.06]"
                                : "border-border hover:border-input",
                            )}
                          >
                            <Film className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs">{item.title}</span>
                              <span className="block text-2xs text-muted-foreground">
                                {item.format} · {item.folder}
                              </span>
                            </span>
                            {mediaId === item.id ? (
                              <Check className="size-3.5 shrink-0 text-accent" />
                            ) : null}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="mt-4 rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
                      <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                        Playback mode
                      </p>
                      <p className="mt-1 text-xs text-foreground">Synchronized local playback</p>
                      <p className="mt-0.5 text-2xs text-muted-foreground">
                        Each person plays their own file. The host controls play, pause and seek.
                      </p>
                    </div>
                  </div>
                ) : step === 2 ? (
                  <div className="space-y-5">
                    <Field
                      label="Maximum participants"
                      htmlFor="max-participants"
                      hint="Including you. Between 2 and 16."
                    >
                      <Input
                        id="max-participants"
                        type="number"
                        min={2}
                        max={16}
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
                    <div>
                      <SettingRow
                        title="Password protection"
                        description="Guests must enter a password before they can request access."
                      >
                        <Switch
                          checked={passwordEnabled}
                          onCheckedChange={(enabled) => {
                            setPasswordEnabled(enabled);
                            if (!enabled) {
                              setConfig((current) => ({ ...current, password: "" }));
                            }
                          }}
                        />
                      </SettingRow>
                      {passwordEnabled ? (
                        <Input
                          type="password"
                          value={config.password}
                          onChange={(event) =>
                            setConfig((current) => ({ ...current, password: event.target.value }))
                          }
                          placeholder="At least 3 characters"
                          aria-label="Room password"
                          className="mt-1"
                          autoFocus
                        />
                      ) : null}
                    </div>
                    <SettingRow
                      title="Discoverable on this network"
                      description="Shows the room name in Discover. A room code is never enough on its own — you still approve new guests."
                    >
                      <Switch
                        checked={config.discoverable}
                        onCheckedChange={(value) =>
                          setConfig((current) => ({ ...current, discoverable: value }))
                        }
                      />
                    </SettingRow>
                    <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3 text-2xs leading-relaxed text-muted-foreground">
                      <Lock className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        Invitations use a random 256-bit token. The short room code only locates the
                        room and always requires host approval unless the invitation token is
                        presented.
                      </span>
                    </div>
                  </div>
                ) : step === 3 ? (
                  <div className="divide-y divide-border/60">
                    <PermissionRow
                      title="Guests can control playback"
                      description="Let guests play, pause and seek for everyone."
                      checked={config.permissions.guestsControlPlayback}
                      onChange={(value) =>
                        updatePermissions((permissions) => {
                          permissions.guestsControlPlayback = value;
                        })
                      }
                    />
                    <PermissionRow
                      title="Guests can send chat messages"
                      description="Turn off to stop guest chat messages."
                      checked={config.permissions.guestsCanChat}
                      onChange={(value) =>
                        updatePermissions((permissions) => {
                          permissions.guestsCanChat = value;
                        })
                      }
                    />
                    <PermissionRow
                      title="Guests can share photos"
                      description="Images appear inline in chat."
                      checked={config.permissions.guestsCanShareImages}
                      onChange={(value) =>
                        updatePermissions((permissions) => {
                          permissions.guestsCanShareImages = value;
                        })
                      }
                    />
                    <PermissionRow
                      title="Guests can send files"
                      description="Files require receiver approval and are verified after transfer."
                      checked={config.permissions.guestsCanShareFiles}
                      onChange={(value) =>
                        updatePermissions((permissions) => {
                          permissions.guestsCanShareFiles = value;
                        })
                      }
                    />
                    <div className="pt-4">
                      <Field
                        label="Maximum attachment size"
                        hint="Applies to this room. Larger files are rejected before transfer starts."
                      >
                        <div className="flex items-center gap-2">
                          <Input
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
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-border bg-[hsl(var(--background))]">
                      <ReviewRow label="Room" value={config.name || "Untitled room"} />
                      <ReviewRow label="Film" value={media?.title ?? "Choose later"} />
                      <ReviewRow label="Max participants" value={String(config.maxParticipants)} />
                      <ReviewRow
                        label="Access"
                        value={config.password ? "Password + host approval" : "Host approval"}
                      />
                      <ReviewRow
                        label="Discovery"
                        value={config.discoverable ? "Visible on this network" : "Invitation only"}
                      />
                      <ReviewRow label="Playback" value="Synchronized local" />
                      <ReviewRow
                        label="Guest controls"
                        value={config.permissions.guestsControlPlayback ? "Yes" : "Host only"}
                      />
                      <ReviewRow
                        label="Attachments"
                        value={`${config.permissions.maxFileMb} MB per file`}
                      />
                    </div>
                    {config.description ? (
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {config.description}
                      </p>
                    ) : null}
                    <div className="flex items-start gap-2 text-2xs text-muted-foreground">
                      <KeyRound className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        A unique room code and secure invitation token will be generated when you
                        create the room.
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </DialogBody>

            <DialogFooter className="justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => (step === 0 ? onClose() : setStep((value) => value - 1))}
              >
                <ArrowLeft />
                {step === 0 ? "Cancel" : "Back"}
              </Button>
              {step < WIZARD_STEPS.length - 1 ? (
                <Button
                  size="sm"
                  onClick={() => setStep((value) => value + 1)}
                  disabled={!canContinue}
                >
                  Continue
                  <ArrowRight />
                </Button>
              ) : (
                <Button size="sm" onClick={() => void create()} loading={saving}>
                  <Clapperboard />
                  Create room
                </Button>
              )}
            </DialogFooter>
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
    <SettingRow title={title} description={description} className="py-3.5">
      <Switch checked={checked} onCheckedChange={onChange} />
    </SettingRow>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/60 px-3 py-2.5 text-xs last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate text-right font-medium text-foreground">{value}</span>
    </div>
  );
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
  const copy = async (value: string, label: string) => {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied`);
  };
  return (
    <>
      <div className="flex items-center gap-2 border-b border-border/70 px-5 py-3.5">
        <span className="flex size-7 items-center justify-center rounded-full bg-success/12 text-success">
          <Check className="size-4" />
        </span>
        <div>
          <DialogTitle>Room is live</DialogTitle>
          <DialogDescription className="mt-0.5">
            {room.name} · {room.maxParticipants} seats
          </DialogDescription>
        </div>
      </div>
      <DialogBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_152px]">
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Room code
              </p>
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-border bg-[hsl(var(--background))] px-3 py-2 font-mono text-md font-semibold tracking-[0.12em]">
                  {invite.code}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void copy(invite.code, "Room code")}
                  aria-label="Copy room code"
                >
                  <Copy />
                </Button>
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Invitation link
              </p>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={invite.link}
                  className="font-mono text-2xs"
                  onFocus={(event) => event.target.select()}
                />
                <Button
                  variant="secondary"
                  size="icon-sm"
                  onClick={() => void copy(invite.link, "Invitation link")}
                  aria-label="Copy invitation link"
                >
                  <Link2 />
                </Button>
              </div>
              <p className="mt-1.5 text-2xs text-muted-foreground">
                Share it with people you trust. The link contains the room token.
              </p>
            </div>
            <div className="rounded-md border border-border/70 bg-[hsl(var(--background))] px-3 py-2 text-2xs text-muted-foreground">
              Host address{" "}
              <span className="font-mono text-foreground">
                {invite.hostAddress}:{invite.hostPort}
              </span>
            </div>
          </div>
          <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-white p-3">
            <QRCodeSVG
              value={invite.link}
              size={120}
              bgColor="#ffffff"
              fgColor="#0B0D12"
              level="M"
            />
            <p className="mt-2 text-center text-[9px] font-medium uppercase tracking-wider text-neutral-500">
              Scan to join
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2 rounded-md border border-warning/20 bg-warning/[0.06] p-2.5 text-2xs leading-relaxed text-warning/90">
          <Users className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Guests need the same film file locally for synchronized playback. You can send it
            through a room transfer if needed.
          </span>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
        <Button size="sm" onClick={onEnter}>
          Enter room
          <ArrowRight />
        </Button>
      </DialogFooter>
    </>
  );
}

function JoinRoomDialog({
  open,
  onClose,
  onJoined,
}: {
  open: boolean;
  onClose: () => void;
  onJoined: (room: Room) => void;
}) {
  const snapshot = useAppStore((state) => state.snapshot);
  const [input, setInput] = useState("");
  const [password, setPassword] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingCode = useRef<string | null>(null);

  useEffect(() => {
    if (open) {
      setInput("");
      setPassword("");
      setWaiting(false);
      setJoining(false);
      setError(null);
      pendingCode.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!waiting) return;
    const code = pendingCode.current;
    if (!code) return;
    // Only adopt the room that matches the code we asked to join. Looking at activeRoomId alone
    // can jump into a room the person was already in before opening this dialog.
    const room = snapshot.rooms.find(
      (entry) => entry.code.replace(/^#/, "").toUpperCase() === code,
    );
    if (room) onJoined(room);
  }, [onJoined, snapshot.rooms, waiting]);

  const submit = async () => {
    if (!input.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const result = await api.joinRoom({ code: input.trim(), password: password || undefined });
      if (result.needsApproval) {
        pendingCode.current = result.room.code.replace(/^#/, "").toUpperCase();
        setWaiting(true);
      } else {
        onJoined(result.room);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join the room");
    } finally {
      setJoining(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Join a room</DialogTitle>
          <DialogDescription>
            Paste an invitation link, or enter the room code from your host.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <Field label="Room code or invitation link" htmlFor="join-input">
            <Input
              id="join-input"
              autoFocus
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setError(null);
              }}
              placeholder="K4M2-QP or seekplay://join/…"
              className="font-mono text-xs"
              disabled={waiting}
              onKeyDown={(event) => event.key === "Enter" && void submit()}
            />
          </Field>
          <Field
            label="Password"
            htmlFor="join-password"
            hint="Only needed for password-protected rooms."
          >
            <Input
              id="join-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Optional"
              disabled={waiting}
              onKeyDown={(event) => event.key === "Enter" && void submit()}
            />
          </Field>
          {snapshot.peers.filter((peer) => peer.online && peer.roomCode).length > 0 ? (
            <div>
              <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Rooms found nearby
              </p>
              <div className="space-y-1">
                {snapshot.peers
                  .filter((peer) => peer.online && peer.roomCode)
                  .map((peer) => (
                    <button
                      key={peer.id}
                      onClick={() => setInput(peer.roomCode ?? "")}
                      className="flex w-full items-center gap-2 rounded-md border border-border px-2.5 py-2 text-left transition-colors hover:border-input"
                    >
                      <Avatar
                        name={peer.username}
                        color={peer.avatarColor}
                        src={peer.avatarData}
                        size="xs"
                      />
                      <span className="min-w-0 flex-1 truncate text-xs">
                        {peer.username}'s room
                      </span>
                      <span className="font-mono text-2xs text-muted-foreground">
                        {peer.roomCode}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          ) : null}
          {error ? (
            <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] p-2.5 text-2xs text-danger">
              <X className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
          {waiting ? (
            <div className="flex items-start gap-2 rounded-md border border-accent/25 bg-accent/[0.06] p-2.5 text-2xs text-accent">
              <Radio className="mt-0.5 size-3.5 shrink-0 animate-pulse" />
              <span>Connection request sent. Waiting for the host to let you in…</span>
            </div>
          ) : null}
          <div className="text-2xs leading-relaxed text-muted-foreground">
            A room code alone cannot log you in. The host approves new guests unless your invitation
            token is valid.
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={joining}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => void submit()}
            loading={joining}
            disabled={!input.trim() || waiting}
          >
            <Ticket />
            Join room
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

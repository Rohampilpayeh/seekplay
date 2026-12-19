import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Clapperboard,
  Film,
  Lock,
  Plus,
  Radio,
  Ticket,
  X,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader, Field } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Tooltip } from "@/components/ui/tooltip";
import { useAppStore } from "@/store/app";
import { api } from "@/services/bridge";
import { formatRelativeTime } from "@/lib/utils";
import type { Room } from "@/types";
import { CreateRoomWizard } from "./create-room-dialog";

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
        description="Watch together on your Wi-Fi or across the internet, with synchronized playback and chat."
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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
            <IconTile icon={Radio} tone="accent" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium sm:text-xs">Room discovery</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-2xs">
                {snapshot.network.discoveryEnabled
                  ? `${snapshot.peers.filter((peer) => peer.roomCode).length} discoverable ${snapshot.peers.filter((peer) => peer.roomCode).length === 1 ? "room" : "rooms"} nearby. Discoverable rooms still require a valid invitation or host approval.`
                  : "Local discovery is off. You can still join with a code or direct address."}
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="w-full sm:w-auto sm:border-transparent sm:bg-transparent"
            onClick={() => navigate("/discover")}
          >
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

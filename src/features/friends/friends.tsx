import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Check,
  Clapperboard,
  Clock,
  Copy,
  MoreHorizontal,
  Search,
  ShieldBan,
  Star,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState, StatusDot } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppStore } from "@/store/app";
import { api } from "@/services/bridge";
import { formatRelativeTime } from "@/lib/utils";
import type { Friend } from "@/types";
import { AddFriendByIdButton } from "./add-by-id";

export function FriendsPage() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [search, setSearch] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<Friend | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const friends = useMemo(() => {
    const term = search.trim().toLowerCase();
    return snapshot.friends
      .filter(
        (friend) => !term || `${friend.username} ${friend.deviceName}`.toLowerCase().includes(term),
      )
      .sort(
        (a, b) => Number(b.favorite) - Number(a.favorite) || a.username.localeCompare(b.username),
      );
  }, [search, snapshot.friends]);

  const peerById = useMemo(
    () => new Map(snapshot.peers.map((peer) => [peer.id, peer])),
    [snapshot.peers],
  );
  const onlineFriends = snapshot.friends.filter(
    (friend) => !friend.blocked && peerById.get(friend.peerId)?.online,
  );
  const blocked = snapshot.friends.filter((friend) => friend.blocked);
  const active = friends.filter((friend) => !friend.blocked);
  const outgoing = snapshot.outgoingFriendRequests.filter(
    (request) => !snapshot.friends.some((friend) => friend.peerId === request.peerId),
  );
  const nearby = snapshot.peers
    .filter(
      (peer) =>
        !peer.friend &&
        !peer.blocked &&
        peer.id !== snapshot.identity.peerId &&
        Boolean(peer.address && peer.port),
    )
    .sort((a, b) => Number(b.online) - Number(a.online));

  const run = async (action: () => Promise<typeof snapshot>, success: string) => {
    try {
      apply(await action());
      toast.success(success);
    } catch (error) {
      toast.error("Action failed", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const addFriend = async (peerId: string, username: string) => {
    setBusy(peerId);
    try {
      apply(await api.addFriend(peerId));
      toast.success(`Friend request sent to ${username}`);
    } catch (error) {
      toast.error("Friend request not sent", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const copyId = async () => {
    if (!snapshot.identity.peerId) return;
    try {
      await navigator.clipboard.writeText(snapshot.identity.peerId);
      toast.success("Friend ID copied", {
        description: "Send it to anyone so they can add you from their network.",
      });
    } catch {
      toast.error("Could not copy the ID");
    }
  };

  const copyLink = async () => {
    if (!snapshot.friendLink) return;
    try {
      await navigator.clipboard.writeText(snapshot.friendLink);
      toast.success("Friend link copied", {
        description: "Send it in any chat. They can open it or paste it into Add friend.",
      });
    } catch {
      toast.error("Could not copy your friend link");
    }
  };

  const cancelRequest = async (peerId: string) => {
    setBusy(peerId);
    try {
      apply(await api.cancelFriendRequest(peerId));
      toast.success("Friend request cancelled");
    } catch (error) {
      toast.error("Request could not be cancelled", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const respondRequest = async (requestId: string, accept: boolean) => {
    setBusy(requestId);
    try {
      apply(await api.respondFriendRequest(requestId, accept));
      toast.success(accept ? "Friend request accepted" : "Request declined");
    } catch (error) {
      toast.error("Request could not be answered", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const invite = async (friend: Friend) => {
    if (!snapshot.activeRoomId) {
      navigate("/rooms?action=create");
      return;
    }
    try {
      await api.inviteFriendToRoom(snapshot.activeRoomId, friend.peerId);
      toast.success(`Invitation sent to ${friend.username}`);
    } catch (error) {
      toast.error("Invitation not sent", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Friends"
        description="Share a friend link to connect from any network, or add someone nearby."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => navigate("/discover")}>
              <Users />
              Find nearby
            </Button>
            <AddFriendByIdButton size="sm" />
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border/70 bg-card px-3 py-2.5">
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-xs font-medium">Your friend link</p>
          <code className="block truncate font-mono text-2xs text-muted-foreground" title={snapshot.friendLink}>
            {snapshot.friendLink || "Initializing…"}
          </code>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void copyLink()}
          disabled={!snapshot.friendLink}
        >
          <Copy />
          Copy friend link
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void copyId()}
          disabled={!snapshot.identity.peerId}
        >
          Copy ID
        </Button>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">{snapshot.friends.length - blocked.length} friends</Badge>
        <Badge variant="success">{onlineFriends.length} online</Badge>
        {snapshot.pendingInvites.length > 0 ? (
          <Badge variant="accent">{snapshot.pendingInvites.length} requests</Badge>
        ) : null}
      </div>

      {nearby.length > 0 ? (
        <section className="mb-5 overflow-hidden rounded-xl border border-border/80 bg-card">
          <div className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
            <Users className="size-3.5 text-muted-foreground" />
            <p className="text-xs font-medium">On this network</p>
            <Badge variant="outline">{nearby.length}</Badge>
          </div>
          {nearby.map((peer) => (
            <div
              key={peer.id}
              className="flex items-center gap-3 border-b border-border/50 px-4 py-2.5 last:border-b-0"
            >
              <Avatar
                name={peer.username}
                color={peer.avatarColor}
                src={peer.avatarData}
                size="md"
                showPresence
                online
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{peer.username}</p>
                <p className="truncate text-2xs text-muted-foreground">
                  {peer.deviceName} · {peer.address}
                </p>
              </div>
              <Button
                variant={peer.requestPending ? "ghost" : "secondary"}
                size="xs"
                onClick={() => void addFriend(peer.id, peer.username)}
                loading={busy === peer.id}
                disabled={peer.requestPending || busy === peer.id}
              >
                {peer.requestPending ? <Check /> : <UserPlus />}
                {peer.requestPending ? "Pending" : "Add friend"}
              </Button>
            </div>
          ))}
        </section>
      ) : null}

      {snapshot.pendingInvites.length > 0 ? (
        <section className="mb-5 overflow-hidden rounded-xl border border-accent/25 bg-accent/[0.04]">
          <div className="flex items-center gap-2 border-b border-accent/15 px-4 py-2.5">
            <UserPlus className="size-3.5 text-accent" />
            <p className="text-xs font-medium">Friend requests</p>
            <Badge variant="accent">{snapshot.pendingInvites.length}</Badge>
          </div>
          {snapshot.pendingInvites.map((request) => (
            <div key={request.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Avatar
                name={request.username}
                color={request.avatarColor}
                src={request.avatarData}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium">{request.username}</p>
                <p className="text-2xs text-muted-foreground">
                  {request.deviceName} · sent {formatRelativeTime(request.at)}
                </p>
              </div>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <Button
                  variant="secondary"
                  size="xs"
                  className="flex-1 sm:flex-none"
                  onClick={() => void respondRequest(request.id, true)}
                  loading={busy === request.id}
                  disabled={busy === request.id}
                >
                  <Check />
                  Accept
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="flex-1 sm:flex-none"
                  onClick={() => void respondRequest(request.id, false)}
                  disabled={busy === request.id}
                >
                  <X />
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {outgoing.length > 0 ? (
        <section className="mb-5 overflow-hidden rounded-xl border border-border/80 bg-card">
          <div className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
            <Clock className="size-3.5 text-muted-foreground" />
            <p className="text-xs font-medium">Sent requests</p>
            <Badge variant="outline">{outgoing.length}</Badge>
          </div>
          {outgoing.map((request) => {
            const peer = peerById.get(request.peerId);
            const name = peer?.username || request.username || "A friend";
            return (
              <div key={request.peerId} className="flex items-center gap-3 px-4 py-3">
                <Avatar
                  name={name}
                  color={peer?.avatarColor ?? "#5B91A3"}
                  src={peer?.avatarData}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{name}</p>
                  <p className="text-2xs text-muted-foreground">
                    Waiting for them to accept · sent {formatRelativeTime(request.at)}
                  </p>
                  <p className="text-2xs text-muted-foreground">
                    If they were offline, SeekPlay keeps trying when they come online.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => void cancelRequest(request.peerId)}
                  loading={busy === request.peerId}
                  disabled={busy === request.peerId}
                >
                  Cancel
                </Button>
              </div>
            );
          })}
        </section>
      ) : null}

      <div className="mb-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <h2 className="text-sm font-semibold">Your friends</h2>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search friends"
            aria-label="Search friends"
            className="h-8 pl-8 text-xs mobile:h-11 mobile:pl-9 mobile:text-base"
          />
        </div>
      </div>

      {active.length === 0 ? (
        <EmptyState
          icon={Users}
          title={snapshot.friends.length === 0 ? "No friends yet" : "No matches"}
          description={
            snapshot.friends.length === 0
              ? "Paste a friend link or ID to connect from any network, or find someone on your Wi-Fi."
              : "Try a different name."
          }
          action={snapshot.friends.length === 0 ? <AddFriendByIdButton size="sm" /> : undefined}
        />
      ) : (
        <div className="grid gap-2 lg:grid-cols-2">
          {active.map((friend) => {
            const peer = peerById.get(friend.peerId);
            const online = Boolean(peer?.online);
            return (
              <div
                key={friend.peerId}
                className="flex items-center gap-3 rounded-xl border border-border/80 bg-card p-3 transition-colors hover:border-input"
              >
                <Avatar
                  name={friend.username}
                  color={friend.avatarColor}
                  src={peer?.avatarData ?? friend.avatarData}
                  size="lg"
                  showPresence
                  online={online}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-medium">{friend.username}</p>
                    {friend.favorite ? <Star className="size-3 fill-warning text-warning" /> : null}
                    {peer?.roomCode ? <Badge variant="accent">In a room</Badge> : null}
                  </div>
                  <p className="truncate text-2xs text-muted-foreground">{friend.deviceName}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
                    <StatusDot status={online ? "online" : "offline"} />
                    {online
                      ? `Online · ${peer?.rttMs != null ? `${peer.rttMs} ms` : "connected"}`
                      : `Last seen ${formatRelativeTime(peer?.lastSeen ?? friend.lastSeen)}`}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => void invite(friend)}
                  disabled={!online}
                >
                  <Clapperboard />
                  Invite
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
                      aria-label="Friend actions"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={() =>
                        void run(
                          () => api.toggleFavoriteFriend(friend.peerId),
                          friend.favorite ? "Removed from favorites" : "Added to favorites",
                        )
                      }
                    >
                      <Star />
                      {friend.favorite ? "Remove favorite" : "Favorite"}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() =>
                        navigate(`/discover?q=${encodeURIComponent(friend.username)}`)
                      }
                    >
                      <Users />
                      View on network
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() =>
                        void run(
                          () => api.blockPeer(friend.peerId, true),
                          `${friend.username} blocked`,
                        )
                      }
                    >
                      <ShieldBan />
                      Block
                    </DropdownMenuItem>
                    <DropdownMenuItem destructive onSelect={() => setConfirmRemove(friend)}>
                      <UserMinus />
                      Remove friend
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      )}

      {blocked.length > 0 ? (
        <div className="mt-7">
          <h2 className="mb-2 text-xs font-medium text-muted-foreground">Blocked</h2>
          <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card">
            {blocked.map((friend) => (
              <div key={friend.peerId} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar
                  name={friend.username}
                  color={friend.avatarColor}
                  src={friend.avatarData}
                  size="sm"
                />
                <span className="min-w-0 flex-1 truncate text-xs">{friend.username}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() =>
                    void run(
                      () => api.blockPeer(friend.peerId, false),
                      `${friend.username} unblocked`,
                    )
                  }
                >
                  Unblock
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <ConfirmRemove friend={confirmRemove} onClose={() => setConfirmRemove(null)} />
    </PageContainer>
  );
}

function ConfirmRemove({ friend, onClose }: { friend: Friend | null; onClose: () => void }) {
  const apply = useAppStore((state) => state.apply);
  const [removing, setRemoving] = useState(false);
  return (
    <Dialog open={Boolean(friend)} onOpenChange={(value) => !value && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Remove {friend?.username ?? "friend"}?</DialogTitle>
          <DialogDescription>
            They will be removed from your friends list on this device. You can add them again from
            Discover. Their peer identity is not blocked.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={removing}
            onClick={async () => {
              if (!friend) return;
              setRemoving(true);
              try {
                apply(await api.removeFriend(friend.peerId));
                toast.success("Friend removed");
                onClose();
              } catch (error) {
                toast.error("Friend could not be removed", {
                  description: error instanceof Error ? error.message : undefined,
                });
              } finally {
                setRemoving(false);
              }
            }}
          >
            <UserMinus />
            Remove friend
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

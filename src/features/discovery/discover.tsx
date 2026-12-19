import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Check,
  Copy,
  Laptop,
  Link2,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Send,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer } from "@/components/shared/page";
import { PageHeader, SegmentedControl } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState, QualityIndicator, StatusDot } from "@/components/ui/primitives";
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
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { formatRelativeTime } from "@/lib/utils";
import type { Peer } from "@/types";
import { AddFriendByIdButton } from "@/features/friends/add-by-id";

export function DiscoverPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [filter, setFilter] = useState(params.get("q") ?? "");
  const [view, setView] = useState<"all" | "friends" | "available">("all");
  const [manualOpen, setManualOpen] = useState(params.get("manual") === "1");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [requestBusy, setRequestBusy] = useState<string | null>(null);

  useEffect(() => {
    if (params.get("manual") === "1") setManualOpen(true);
    setFilter(params.get("q") ?? "");
  }, [params]);

  const peers = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return snapshot.peers
      .filter((peer) => !peer.blocked)
      .filter((peer) =>
        view === "friends"
          ? peer.friend
          : view === "available"
            ? peer.online && !peer.friend
            : true,
      )
      .filter(
        (peer) =>
          !term ||
          `${peer.username} ${peer.deviceName} ${peer.address}`.toLowerCase().includes(term),
      )
      .sort((a, b) => Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
  }, [filter, snapshot.peers, view]);

  const addFriend = async (peer: Peer) => {
    setBusy(peer.id);
    try {
      const next = await api.addFriend(peer.id);
      apply(next);
      toast.success(`Friend request sent to ${peer.username}`);
    } catch (error) {
      toast.error("Friend request failed", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const invite = async (peer: Peer) => {
    const roomId = snapshot.activeRoomId;
    if (!roomId) {
      navigate("/rooms?action=create");
      return;
    }
    try {
      await api.inviteFriendToRoom(roomId, peer.id);
      toast.success(`Invitation sent to ${peer.username}`);
    } catch (error) {
      toast.error("Invitation not sent", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const connect = async (peer: Peer) => {
    setBusy(peer.id);
    try {
      const next = await api.connectPeer(peer.id);
      apply(next);
      toast.success(`Connected to ${peer.username}`);
    } catch (error) {
      toast.error("Could not connect", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async (peer: Peer) => {
    setBusy(peer.id);
    try {
      apply(await api.disconnectPeer(peer.id));
      toast.success(`Disconnected from ${peer.username}`);
    } catch (error) {
      toast.error("Could not disconnect", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const copyAddress = async () => {
    const host = snapshot.network.localAddresses[0];
    const port = snapshot.network.listenPort;
    if (!host || !port) {
      toast.error("The local listener is not ready");
      return;
    }
    const address = `${host.includes(":") ? `[${host}]` : host}:${port}`;
    try {
      await navigator.clipboard.writeText(address);
      toast.success("Device address copied", { description: address });
    } catch {
      toast.error("Could not copy the address");
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      const next = await api.refreshPeers();
      apply(next);
      toast.success("Device list refreshed");
    } catch (error) {
      toast.error("Refresh failed", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setRefreshing(false);
    }
  };

  const submitManual = async () => {
    if (!address.trim()) return;
    setBusy("manual");
    try {
      const next = await api.addManualPeer(address.trim());
      apply(next);
      toast.success("Peer added", {
        description: "SeekPlay will try an encrypted TCP connection.",
      });
      setManualOpen(false);
      setAddress("");
    } catch (error) {
      toast.error("Address not reachable", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const respondRequest = async (requestId: string, accept: boolean) => {
    setRequestBusy(requestId);
    try {
      const next = await api.respondFriendRequest(requestId, accept);
      apply(next);
      toast.success(accept ? "Friend request accepted" : "Request declined");
    } catch (error) {
      toast.error("Request could not be answered", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setRequestBusy(null);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Nearby devices"
        description="Find people running SeekPlay on this network, connect directly by address, or add a friend by ID from anywhere."
        actions={
          <>
            <AddFriendByIdButton />
            <Button variant="secondary" size="sm" onClick={refresh} loading={refreshing}>
              <RefreshCw />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setManualOpen(true)}>
              <Link2 />
              Connect by address
            </Button>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-[1.6fr_1fr]">
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-card px-4 py-3">
          <div className="flex items-center gap-3">
            <span
              className={
                snapshot.network.discoveryEnabled ? "text-success" : "text-muted-foreground"
              }
            >
              <Radar className="size-4" />
            </span>
            <div>
              <p className="text-xs font-medium">
                {snapshot.network.discoveryEnabled
                  ? "Finding devices on this network"
                  : "Local discovery is off"}
              </p>
              <p className="text-2xs text-muted-foreground">
                {snapshot.network.discoveryEnabled
                  ? "Keep SeekPlay open on both devices."
                  : "Turn discovery on, or connect by address."}
              </p>
            </div>
          </div>
          <Switch
            checked={snapshot.settings.network.discoveryEnabled}
            onCheckedChange={async (enabled) => {
              try {
                apply(await api.setNetworkEnabled(enabled));
              } catch (error) {
                toast.error("Discovery could not be changed", {
                  description: error instanceof Error ? error.message : undefined,
                });
              }
            }}
          />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-medium">This device</p>
            <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
              {snapshot.network.localAddresses[0] && snapshot.network.listenPort
                ? `${snapshot.network.localAddresses[0]}:${snapshot.network.listenPort}`
                : "Listener starting"}
            </p>
          </div>
          <Button variant="secondary" size="xs" onClick={() => void copyAddress()}>
            <Copy /> Copy address
          </Button>
        </div>
      </div>

      {snapshot.pendingInvites.length > 0 ? (
        <section className="mb-6 overflow-hidden rounded-xl border border-accent/25 bg-accent/[0.04]">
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
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium">{request.username}</p>
                <p className="text-2xs text-muted-foreground">
                  {request.deviceName} · {formatRelativeTime(request.at)}
                </p>
              </div>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <Button
                  variant="secondary"
                  size="xs"
                  className="flex-1 sm:flex-none"
                  onClick={() => void respondRequest(request.id, true)}
                  loading={requestBusy === request.id}
                  disabled={requestBusy === request.id}
                >
                  <Check />
                  Accept
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="flex-1 sm:flex-none"
                  onClick={() => void respondRequest(request.id, false)}
                  disabled={requestBusy === request.id}
                >
                  <X />
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          options={[
            { value: "all", label: "All devices" },
            { value: "available", label: "Available" },
            { value: "friends", label: "Friends" },
          ]}
          value={view}
          onChange={setView}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter devices"
            aria-label="Filter devices"
            className="h-8 pl-8 text-xs mobile:pl-9"
          />
        </div>
      </div>

      {peers.length === 0 ? (
        <EmptyState
          icon={Radar}
          title={filter ? "No devices match that filter" : "No devices nearby"}
          description={
            filter
              ? "Clear the filter to see every discovered device."
              : "Make sure the other device has SeekPlay open and discovery enabled, or connect directly with an address."
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => setManualOpen(true)}>
              Connect by address
            </Button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
          <div className="hidden grid-cols-[1.4fr_0.9fr_100px_92px_236px] gap-3 border-b border-border/70 px-4 py-2 text-2xs font-medium uppercase tracking-wider text-muted-foreground md:grid">
            <span>Person</span>
            <span>Device</span>
            <span>Connection</span>
            <span>Last seen</span>
            <span className="text-right">Actions</span>
          </div>
          {peers.map((peer) => {
            const isMe = peer.id === snapshot.identity.peerId;
            const viaRelay = peer.transport === "relay" || peer.address === "relay";
            return (
              <div
                key={peer.id}
                className="grid gap-3 border-b border-border/50 px-4 py-3 transition-colors last:border-0 hover:bg-elevated/25 md:grid-cols-[1.4fr_0.9fr_100px_92px_236px] md:items-center"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    name={peer.username}
                    color={peer.avatarColor}
                    src={peer.avatarData}
                    size="md"
                    showPresence
                    online={peer.online}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-medium">{peer.username}</p>
                      {peer.friend ? <Badge variant="outline">Friend</Badge> : null}
                      {peer.roomCode ? <Badge variant="accent">In a room</Badge> : null}
                    </div>
                    <p className="truncate font-mono text-2xs text-muted-foreground">
                      {viaRelay ? "Internet relay" : `${peer.address}:${peer.port}`}
                    </p>
                  </div>
                </div>
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <Laptop className="size-3.5 shrink-0" />
                  <span className="truncate">{peer.deviceName}</span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusDot
                    status={
                      peer.online
                        ? "online"
                        : peer.address && !viaRelay
                          ? "connecting"
                          : "offline"
                    }
                  />
                  <div>
                    <p className="text-2xs text-foreground">
                      {peer.online && peer.rttMs != null
                        ? `${Math.round(peer.rttMs)} ms`
                        : peer.online
                          ? "Connected"
                          : peer.address && !viaRelay
                            ? "Found"
                            : "Offline"}
                    </p>
                    {peer.online ? (
                      <QualityIndicator
                        quality={peer.quality}
                        transport={peer.transport}
                        showTransport={false}
                      />
                    ) : null}
                  </div>
                </div>
                <div className="text-2xs text-muted-foreground">
                  {formatRelativeTime(peer.lastSeen)}
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  {isMe ? (
                    <Badge variant="outline">This device</Badge>
                  ) : (
                    <>
                      {!peer.friend ? (
                        <Button
                          variant={peer.requestPending ? "ghost" : "secondary"}
                          size="xs"
                          onClick={() => void addFriend(peer)}
                          loading={busy === peer.id}
                          disabled={peer.requestPending || busy === peer.id}
                        >
                          {peer.requestPending ? <Check /> : <UserPlus />}
                          {peer.requestPending ? "Pending" : "Add friend"}
                        </Button>
                      ) : null}
                      {peer.online ? (
                        <>
                          <Button variant="secondary" size="xs" onClick={() => void invite(peer)}>
                            <Send /> Invite
                          </Button>
                          <Tooltip content={`Disconnect from ${peer.username}`}>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => void disconnect(peer)}
                              disabled={busy === peer.id}
                              aria-label={`Disconnect from ${peer.username}`}
                            >
                              <WifiOff />
                            </Button>
                          </Tooltip>
                        </>
                      ) : peer.friend ? (
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => void connect(peer)}
                          loading={busy === peer.id}
                        >
                          <Wifi /> Connect
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={manualOpen} onOpenChange={setManualOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Connect by address</DialogTitle>
            <DialogDescription>
              Use this on the same network, for example when mDNS discovery is unavailable across
              subnets or a VPN. For friends on another network, add them by ID instead.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div>
              <label htmlFor="peer-address" className="mb-1.5 block text-xs font-medium">
                Address and port
              </label>
              <Input
                id="peer-address"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="192.168.1.24:47830"
                autoFocus
                onKeyDown={(event) => event.key === "Enter" && void submitManual()}
              />
              <p className="mt-1.5 text-2xs text-muted-foreground">
                Find the port under Settings → Network on the other device. This address is a
                private LAN address; over the internet use Add by ID.{" "}
                {isDesktop ? "" : "Desktop app required."}
              </p>
            </div>
            {snapshot.settings.network.manualPeers.length > 0 ? (
              <div>
                <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  Recent addresses
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {snapshot.settings.network.manualPeers.slice(-4).map((entry) => (
                    <button
                      key={entry}
                      onClick={() => setAddress(entry)}
                      className="rounded border border-border px-2 py-1 font-mono text-2xs text-muted-foreground hover:border-input hover:text-foreground"
                    >
                      {entry}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="flex items-start gap-2 rounded-md border border-border/70 bg-[hsl(var(--background))] p-2.5 text-2xs text-muted-foreground">
              <Copy className="mt-0.5 size-3 shrink-0" />
              <span>
                {isMobilePlatform
                  ? "Both devices need to be reachable on the same Wi-Fi network. If discovery stays empty, add the host's address manually."
                  : "Both devices need the same port open. Windows Firewall must allow SeekPlay on private networks."}
              </span>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setManualOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void submitManual()}
              loading={busy === "manual"}
              disabled={!address.trim()}
            >
              <Plus />
              Add peer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle,
  ExternalLink,
  Network,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SettingRow } from "@/components/shared/layout-bits";
import { Badge, StatusDot } from "@/components/ui/primitives";
import { useAppStore } from "@/store/app";
import { api, isMobilePlatform } from "@/services/bridge";
import { SettingsSection, SettingDivider, SettingFootnote } from "./shared";

export function NetworkSettings() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const apply = useAppStore((state) => state.apply);
  const network = snapshot.settings.network;
  const status = snapshot.network;
  const [address, setAddress] = useState("");
  const [relay, setRelay] = useState(network.relayAddress);
  const [busy, setBusy] = useState<string | null>(null);

  const saveRelay = () => {
    updateSettings((settings) => {
      settings.network.relayAddress = relay.trim();
    });
    toast.success(relay.trim() ? "Relay server saved" : "Using the default relay");
  };

  const resetRelay = () => {
    setRelay("");
    updateSettings((settings) => {
      settings.network.relayAddress = "";
    });
    toast.success("Using the default relay");
  };

  const run = async (label: string, action: () => Promise<typeof snapshot>) => {
    setBusy(label);
    try {
      apply(await action());
      toast.success(label);
    } catch (error) {
      toast.error(`${label} failed`, {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const addPeer = async () => {
    const value = address.trim();
    if (!value) return;
    setBusy("Peer added");
    try {
      apply(await api.addManualPeer(value));
      setAddress("");
      toast.success("Peer added", { description: value });
    } catch (error) {
      toast.error("Peer could not be added", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Local network"
        description="SeekPlay advertises a small mDNS service on your LAN. No internet connection is required for discovery, rooms, chat or transfers."
      >
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex items-center gap-2">
            <StatusDot
              status={
                status.lanActive ? (status.onlinePeers > 0 ? "online" : "connecting") : "offline"
              }
              pulse={status.onlinePeers > 0}
            />
            <div>
              <p className="text-xs font-medium">
                {status.lanActive
                  ? `Listener active on port ${status.listenPort || "—"}`
                  : "Listener stopped"}
              </p>
              <p className="text-2xs text-muted-foreground">
                {status.localAddresses.length > 0
                  ? status.localAddresses.join(" · ")
                  : "No local addresses detected"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void run("Network restarted", () => api.restartNetwork())}
              loading={busy === "Network restarted"}
            >
              <RotateCcw />
              Restart
            </Button>
            <Button variant="ghost" size="xs" onClick={() => navigate("/diagnostics")}>
              <ExternalLink />
              Diagnostics
            </Button>
          </div>
        </div>
        <SettingDivider />
        <SettingRow
          title="Local discovery"
          description="Announce this device and find nearby SeekPlay peers. Off means you can only connect by address."
        >
          <Switch
            checked={status.discoveryEnabled}
            onCheckedChange={(value) =>
              void run(value ? "Discovery enabled" : "Discovery disabled", () =>
                api.setNetworkEnabled(value),
              )
            }
          />
        </SettingRow>
        <SettingFootnote>
          Discovery devices on the same network (or a VPN that forwards multicast) can see your
          display name, device name and room code. Files and messages are only visible after you
          connect.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Transport"
        description="Every peer connection in this build uses authenticated, encrypted TCP. QUIC is not implemented."
      >
        <SettingRow
          title="Active transport"
          description="Ed25519 identity, X25519 key exchange and ChaCha20-Poly1305 framing over TCP."
        >
          <Badge variant="accent">TCP (encrypted)</Badge>
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Heartbeat interval"
          description="How often RTT and liveness are measured."
        >
          <Select
            value={String(network.heartbeatMs)}
            onValueChange={(value) =>
              updateSettings((draft) => {
                draft.network.heartbeatMs = Number(value);
              })
            }
          >
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[1000, 2000, 3000, 5000, 10000].map((interval) => (
                <SelectItem key={interval} value={String(interval)}>
                  {interval / 1000} s
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Connection timeout"
          description="Give up and retry after this long without a response."
        >
          <Select
            value={String(network.connectTimeoutMs)}
            onValueChange={(value) =>
              updateSettings((draft) => {
                draft.network.connectTimeoutMs = Number(value);
              })
            }
          >
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[4000, 6000, 8000, 12000, 20000].map((timeout) => (
                <SelectItem key={timeout} value={String(timeout)}>
                  {timeout / 1000} s
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingFootnote>
          Heartbeat and timeout changes apply the next time the listener restarts. Playback
          continues while the connection recovers.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Internet relay"
        description="Lets people join from different networks and lets friends reach you by ID, with no port forwarding or VPN. The relay only forwards encrypted traffic — it cannot read chats, files or media."
      >
        <SettingRow
          className="flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:gap-6"
          title="Relay server"
          description="Leave blank to use the public SeekPlay relay, or point this at your own Cloudflare deployment."
        >
          <div className="flex w-full max-w-md flex-wrap items-center gap-2">
            <Input
              value={relay}
              onChange={(event) => setRelay(event.target.value)}
              placeholder="https://seekplay-relay.nxxgfwcycvvioyn07.workers.dev"
              className="min-w-0 flex-1 font-mono text-xs"
            />
            <Button size="sm" onClick={saveRelay} disabled={relay.trim() === network.relayAddress}>
              Save
            </Button>
            {network.relayAddress ? (
              <Button size="sm" variant="ghost" onClick={resetRelay}>
                Use default
              </Button>
            ) : null}
          </div>
        </SettingRow>
        <SettingRow
          title="Relay status"
          description="The relay is contacted when you host a room, when a room code is not found on your local network, and while SeekPlay is open so friends can reach you by ID."
        >
          <Badge variant={status.relayActive ? "success" : "outline"}>
            {status.relayActive
              ? "Connected"
              : status.relayConfigured
                ? "Ready"
                : "Not configured"}
          </Badge>
        </SettingRow>
        <SettingFootnote>
          Relay changes apply to new rooms. Existing connections keep running over the relay they
          started with. The relay never receives your media, keys or messages in readable form.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Manual peers"
        description="Add a specific address when discovery is blocked or when connecting across a VPN."
      >
        <div className="flex flex-wrap items-center gap-2 py-4">
          <Input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && void addPeer()}
            placeholder="192.168.1.24:47830 or [fe80::1]:47830"
            className="max-w-sm font-mono text-xs"
          />
          <Button
            size="sm"
            onClick={() => void addPeer()}
            disabled={!address.trim()}
            loading={busy === "Peer added"}
          >
            <Plus />
            Add peer
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void run("Peer scan", () => api.refreshPeers())}
            loading={busy === "Peer scan"}
          >
            <RefreshCw />
            Scan now
          </Button>
        </div>
        {network.manualPeers.length > 0 ? (
          <div className="border-t border-border/60">
            {network.manualPeers.map((peer) => (
              <div
                key={peer}
                className="flex items-center gap-2 border-b border-border/40 py-2 last:border-0"
              >
                <Wifi className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{peer}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${peer}`}
                  onClick={async () => {
                    try {
                      apply(await api.removeManualPeer(peer));
                      toast.success("Peer removed");
                    } catch (error) {
                      toast.error("Peer could not be removed", {
                        description: error instanceof Error ? error.message : undefined,
                      });
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="border-t border-border/60 py-3 text-2xs text-muted-foreground">
            No manual addresses saved. The port is shown in Diagnostics when the listener is active.
          </p>
        )}
      </SettingsSection>

      <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <span>
          {isMobilePlatform
            ? "Both devices need to be reachable on the same network. If discovery stays empty, add the host's address manually."
            : "Windows Firewall may ask for permission the first time SeekPlay listens. Allow it on private networks. If discovery stays empty, add the host's address manually."}
        </span>
      </div>
      <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <Network className="mt-0.5 size-3.5 shrink-0" />
        <span>
          SeekPlay does not claim that peer-to-peer works through every NAT. Symmetric NATs and
          restrictive firewalls may block direct connections entirely in this build; use a VPN or a
          network where both devices can reach each other.
        </span>
      </div>
    </div>
  );
}

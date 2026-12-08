import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Clipboard,
  Clock,
  Copy,
  Gauge,
  Info,
  Network,
  Radio,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Timer,
  Wifi,
  WifiOff,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader, SegmentedControl } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Badge,
  EmptyState,
  IconTile,
  QualityIndicator,
  StatusDot,
} from "@/components/ui/primitives";
import { useAppStore } from "@/store/app";
import { api } from "@/services/bridge";
import { cn, formatBytes, formatRelativeTime } from "@/lib/utils";

interface Sample {
  at: number;
  rtt: number | null;
  jitter: number | null;
  loss: number | null;
}

type LogLevel = "all" | "debug" | "info" | "warn" | "error";

export function DiagnosticsPage() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [level, setLevel] = useState<LogLevel>("all");
  const [logSearch, setLogSearch] = useState("");

  const { diagnostics, network, peers } = snapshot;
  const active = network.lanActive;

  useEffect(() => {
    const take = () => {
      const current = useAppStore.getState().snapshot.diagnostics;
      setSamples((list) => {
        const next = [
          ...list,
          { at: Date.now(), rtt: current.rtt, jitter: current.jitter, loss: current.lossPercent },
        ];
        return next.slice(-90);
      });
    };
    take();
    const timer = window.setInterval(take, 2000);
    return () => window.clearInterval(timer);
  }, []);

  const logs = useMemo(() => {
    const term = logSearch.trim().toLowerCase();
    return [...diagnostics.logs]
      .filter((entry) => level === "all" || entry.level.toLowerCase() === level)
      .filter((entry) => !term || entry.message.toLowerCase().includes(term))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 250);
  }, [diagnostics.logs, level, logSearch]);

  const run = async (label: string, action: () => Promise<typeof snapshot>) => {
    setBusy(label);
    try {
      apply(await action());
      toast.success(`${label} completed`);
    } catch (error) {
      toast.error(`${label} failed`, {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const copyReport = async () => {
    setBusy("report");
    try {
      const report = await api.diagnosticsReport();
      if (!report.trim()) throw new Error("This build did not return a report");
      await navigator.clipboard.writeText(report);
      toast.success("Diagnostics report copied", {
        description: "Review it before sharing — it includes local addresses.",
      });
    } catch (error) {
      toast.error("Report could not be copied", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(null);
    }
  };

  const sessionStats = useMemo(() => {
    const rtts = samples
      .map((sample) => sample.rtt)
      .filter((value): value is number => value != null);
    if (rtts.length === 0) return null;
    return {
      min: Math.round(Math.min(...rtts)),
      max: Math.round(Math.max(...rtts)),
      avg: Math.round(rtts.reduce((sum, value) => sum + value, 0) / rtts.length),
      count: rtts.length,
    };
  }, [samples]);

  return (
    <PageContainer>
      <PageHeader
        title="Network diagnostics"
        description="Live measurements from this device and the peers it is connected to. Unavailable values stay blank."
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => navigate("/settings/network")}>
              Network settings
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void copyReport()}
              loading={busy === "report"}
            >
              <Copy />
              Copy report
            </Button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-card px-4 py-3">
        <StatusDot
          status={active ? (network.onlinePeers > 0 ? "online" : "connecting") : "offline"}
          pulse={network.onlinePeers > 0}
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">
            {active
              ? network.onlinePeers > 0
                ? `${network.onlinePeers} ${network.onlinePeers === 1 ? "peer" : "peers"} connected`
                : "Listener active · no peers connected"
              : "Local networking is off"}
          </p>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            {active
              ? `Listening on port ${network.listenPort || "—"} · heartbeat every ${network.heartbeatMs} ms`
              : "Enable discovery in Network settings to accept local connections."}
          </p>
        </div>
        <Badge variant={active ? (network.onlinePeers > 0 ? "success" : "warning") : "default"}>
          {active ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
          {active ? (network.lanActive ? "LAN active" : "Limited") : "Offline"}
        </Badge>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void run("Peer refresh", () => api.refreshPeers())}
          loading={busy === "Peer refresh"}
        >
          <RefreshCw />
          Refresh
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={Timer}
          label="Live ping"
          value={diagnostics.rtt != null ? `${Math.round(diagnostics.rtt)} ms` : null}
          hint={
            diagnostics.rttMin != null || diagnostics.rttMax != null
              ? `${diagnostics.rttMin != null ? Math.round(diagnostics.rttMin) : "—"}–${diagnostics.rttMax != null ? Math.round(diagnostics.rttMax) : "—"} ms observed`
              : "No round trip measured yet"
          }
        />
        <Metric
          icon={Activity}
          label="Jitter"
          value={diagnostics.jitter != null ? `${Math.round(diagnostics.jitter)} ms` : null}
          hint="Variation between recent round trips"
        />
        <Metric
          icon={AlertTriangle}
          label="Packet loss"
          value={diagnostics.lossPercent != null ? `${diagnostics.lossPercent.toFixed(1)}%` : null}
          hint="Application-level heartbeat loss"
          tone={
            diagnostics.lossPercent != null && diagnostics.lossPercent > 2 ? "warning" : undefined
          }
        />
        <Metric
          icon={Clock}
          label="Uptime"
          value={formatUptime(diagnostics.uptimeSec)}
          hint={
            network.startedAt
              ? `Service started ${formatRelativeTime(network.startedAt)}`
              : "Service not started"
          }
        />
        <Metric
          icon={ArrowUp}
          label="Upload"
          value={diagnostics.upBps != null ? `${formatBytes(diagnostics.upBps)}/s` : null}
          hint="Current transfer throughput"
        />
        <Metric
          icon={ArrowDown}
          label="Download"
          value={diagnostics.downBps != null ? `${formatBytes(diagnostics.downBps)}/s` : null}
          hint="Current transfer throughput"
        />
        <Metric
          icon={Network}
          label="Transport"
          value={diagnostics.transport === "none" ? null : diagnostics.transport.toUpperCase()}
          hint={diagnostics.connectionType}
        />
        <Metric
          icon={RotateCcw}
          label="Reconnects"
          value={String(diagnostics.reconnects)}
          hint={`${network.reconnects} since this service started`}
        />
      </div>

      <section className="mt-5 rounded-xl border border-border/80 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Round-trip time</h2>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              Samples collected on this device while this page is open. Nothing is uploaded.
            </p>
          </div>
          <div className="flex items-center gap-3 text-2xs">
            <Legend color="bg-accent" label="RTT" />
            <Legend color="bg-warning" label="Jitter" />
          </div>
        </div>
        <div className="px-4 py-3">
          <LatencyChart samples={samples} />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
            <span>
              {sessionStats
                ? `${sessionStats.count} samples · avg ${sessionStats.avg} ms · min ${sessionStats.min} ms · max ${sessionStats.max} ms`
                : "Waiting for the first heartbeat sample…"}
            </span>
            <span>
              {samples.length > 0 ? `Window: last ${formatWindow(samples)}` : "No samples"}
            </span>
          </div>
        </div>
      </section>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.25fr_1fr]">
        <section className="overflow-hidden rounded-xl border border-border/80 bg-card">
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Peers</h2>
              <p className="mt-0.5 text-2xs text-muted-foreground">
                Measured per connection, updated by heartbeats.
              </p>
            </div>
            <Badge variant="outline">{peers.length}</Badge>
          </div>
          {peers.length === 0 ? (
            <EmptyState
              icon={Network}
              title="No peers discovered"
              description="Open Discover to scan this network or connect by address."
              compact
              className="m-4 border-0"
              action={
                <Button variant="secondary" size="sm" onClick={() => navigate("/discover")}>
                  Open Discover
                  <ChevronRight />
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left">
                <thead>
                  <tr className="border-b border-border/60 text-2xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Peer</th>
                    <th className="px-2 py-2 font-medium">Transport</th>
                    <th className="px-2 py-2 text-right font-medium">RTT</th>
                    <th className="px-2 py-2 text-right font-medium">Jitter</th>
                    <th className="px-2 py-2 text-right font-medium">Loss</th>
                    <th className="px-4 py-2 font-medium">Quality</th>
                  </tr>
                </thead>
                <tbody>
                  {peers.map((peer) => (
                    <tr key={peer.id} className="border-b border-border/40 text-xs last:border-0">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <StatusDot status={peer.online ? "online" : "offline"} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{peer.username}</span>
                            <span className="block truncate text-2xs text-muted-foreground">
                              {peer.deviceName}
                            </span>
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-2xs uppercase text-muted-foreground">
                        {peer.transport === "none" ? "—" : peer.transport}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {peer.rttMs != null ? `${Math.round(peer.rttMs)} ms` : "—"}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {peer.jitterMs != null ? `${Math.round(peer.jitterMs)} ms` : "—"}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums">
                        {peer.lossPercent != null ? `${peer.lossPercent.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <QualityIndicator quality={peer.quality} transport={peer.transport} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border/80 bg-card">
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Connection</h2>
              <p className="mt-0.5 text-2xs text-muted-foreground">
                Local listener and transport details.
              </p>
            </div>
            <IconTile icon={active ? Radio : WifiOff} tone={active ? "accent" : "neutral"} />
          </div>
          <dl className="divide-y divide-border/50 px-4 text-xs">
            <Row
              label="Local addresses"
              value={
                network.localAddresses.length > 0
                  ? network.localAddresses.join(", ")
                  : "None detected"
              }
              mono
            />
            <Row
              label="Listen port"
              value={network.listenPort ? String(network.listenPort) : "Not listening"}
            />
            <Row label="Transport policy" value="TCP only" />
            <Row
              label="Active transport"
              value={
                network.transport === "none"
                  ? "No active connection"
                  : network.transport.toUpperCase()
              }
            />
            <Row
              label="Relay"
              value={
                network.relayActive
                  ? "Connected"
                  : network.relayConfigured
                    ? "Configured"
                    : "Not configured"
              }
            />
            <Row label="Heartbeat" value={`${network.heartbeatMs} ms`} />
            <Row label="Uptime" value={formatUptime(diagnostics.uptimeSec)} />
            <Row
              label="Last error"
              value={network.lastError ?? "None reported"}
              danger={Boolean(network.lastError)}
            />
          </dl>
          <div className="flex flex-wrap gap-2 border-t border-border/70 px-4 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void run("Network restart", () => api.restartNetwork())}
              loading={busy === "Network restart"}
            >
              <RotateCcw />
              Restart listener
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void run("Discovery toggle", () => api.setNetworkEnabled(!network.discoveryEnabled))
              }
              loading={busy === "Discovery toggle"}
            >
              {network.discoveryEnabled ? <WifiOff /> : <Wifi />}
              {network.discoveryEnabled ? "Disable discovery" : "Enable discovery"}
            </Button>
          </div>
        </section>
      </div>

      <section className="mt-5 overflow-hidden rounded-xl border border-border/80 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <ScrollText className="size-4 text-muted-foreground" />
            <div>
              <h2 className="text-sm font-semibold">Diagnostic log</h2>
              <p className="mt-0.5 text-2xs text-muted-foreground">
                In-memory events from this session · showing {logs.length} of{" "}
                {diagnostics.logs.length}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              size="sm"
              value={level}
              onChange={setLevel}
              options={[
                { value: "all", label: "All" },
                { value: "debug", label: "Debug" },
                { value: "info", label: "Info" },
                { value: "warn", label: "Warnings" },
                { value: "error", label: "Errors" },
              ]}
            />
            <div className="relative w-40">
              <Input
                value={logSearch}
                onChange={(event) => setLogSearch(event.target.value)}
                placeholder="Filter log"
                className="h-7 text-2xs"
              />
            </div>
          </div>
        </div>
        {logs.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-muted-foreground">
            {diagnostics.logs.length === 0
              ? "No log entries recorded in this session."
              : "No entries match this filter."}
          </div>
        ) : (
          <div className="max-h-[320px] overflow-y-auto font-mono text-[11px] scrollbar-slim">
            {logs.map((entry, index) => (
              <div
                key={`${entry.at}-${index}`}
                className="flex gap-3 border-b border-border/40 px-4 py-1.5 last:border-0 hover:bg-elevated/30"
              >
                <span className="shrink-0 text-muted-foreground/60">
                  {new Date(entry.at).toLocaleTimeString()}
                </span>
                <span
                  className={cn(
                    "w-12 shrink-0 uppercase",
                    entry.level.toLowerCase() === "error"
                      ? "text-danger"
                      : entry.level.toLowerCase() === "warn"
                        ? "text-warning"
                        : entry.level.toLowerCase() === "debug"
                          ? "text-muted-foreground/60"
                          : "text-accent",
                  )}
                >
                  {entry.level}
                </span>
                <span className="min-w-0 break-words text-foreground/80">{entry.message}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between border-t border-border/70 px-4 py-2.5">
          <p className="text-2xs text-muted-foreground">
            The log is cleared when SeekPlay restarts.
          </p>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              void navigator.clipboard.writeText(
                logs.map((entry) => `${entry.at} [${entry.level}] ${entry.message}`).join("\n"),
              );
              toast.success("Log copied");
            }}
            disabled={logs.length === 0}
          >
            <Clipboard />
            Copy entries
          </Button>
        </div>
      </section>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
          <span>
            Heartbeats are application-level messages sent directly to peers. RTT and jitter
            describe the connection to SeekPlay peers, not your general internet speed.
          </span>
        </div>
        <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Loss is derived from missing heartbeat replies. Some networks drop idle UDP flows; a
            short burst is normal and SeekPlay reconnects automatically.
          </span>
        </div>
      </div>
    </PageContainer>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: typeof Gauge;
  label: string;
  value: string | null;
  hint: string;
  tone?: "warning";
}) {
  return (
    <div className="rounded-xl border border-border/80 bg-card p-4">
      <div className="flex items-center justify-between">
        <p className="text-2xs text-muted-foreground">{label}</p>
        <Icon className="size-3.5 text-muted-foreground/60" />
      </div>
      {value != null ? (
        <p
          className={cn(
            "mt-1 text-lg font-semibold tabular-nums",
            tone === "warning" && "text-warning",
          )}
        >
          {value}
        </p>
      ) : (
        <p className="mt-1 text-sm font-medium text-muted-foreground">Unavailable</p>
      )}
      <p className="mt-0.5 truncate text-2xs text-muted-foreground/70">{hint}</p>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
  danger,
}: {
  label: string;
  value: string;
  mono?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "min-w-0 break-words text-right text-foreground",
          mono && "font-mono text-2xs",
          danger && "text-danger",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <span className={cn("h-0.5 w-3 rounded-full", color)} />
      {label}
    </span>
  );
}

function LatencyChart({ samples }: { samples: Sample[] }) {
  const width = 640;
  const height = 150;
  const padding = { top: 12, right: 12, bottom: 18, left: 34 };

  const values = samples
    .flatMap((sample) => [sample.rtt, sample.jitter])
    .filter((value): value is number => value != null);
  const maxValue = values.length > 0 ? Math.max(10, Math.ceil(Math.max(...values) / 10) * 10) : 100;
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const point = (index: number, value: number | null) => {
    if (value == null) return null;
    const x =
      padding.left + (samples.length <= 1 ? chartW : (index / (samples.length - 1)) * chartW);
    const y = padding.top + chartH - (Math.min(value, maxValue) / maxValue) * chartH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };

  const pathFor = (key: "rtt" | "jitter") => {
    const points = samples
      .map((sample, index) => point(index, sample[key]))
      .filter((value): value is string => value != null);
    return points.length > 0 ? `M${points.join(" L")}` : "";
  };

  const rttPath = pathFor("rtt");
  const jitterPath = pathFor("jitter");

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[150px] w-full"
        role="img"
        aria-label="Round-trip time chart"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + chartH * ratio;
          const label = Math.round(maxValue * (1 - ratio));
          return (
            <g key={ratio}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={y}
                y2={y}
                stroke="hsl(var(--border))"
                strokeDasharray="2 4"
                strokeWidth="1"
              />
              <text
                x={padding.left - 8}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="hsl(var(--muted-foreground))"
              >
                {label}
              </text>
            </g>
          );
        })}
        {samples.length === 0 ? (
          <g>
            <text
              x={width / 2}
              y={height / 2 - 4}
              textAnchor="middle"
              fontSize="11"
              fill="hsl(var(--muted-foreground))"
            >
              Collecting live samples
            </text>
            <text
              x={width / 2}
              y={height / 2 + 12}
              textAnchor="middle"
              fontSize="9"
              fill="hsl(var(--muted-foreground) / 0.7)"
            >
              The chart fills as heartbeats complete
            </text>
          </g>
        ) : (
          <>
            {jitterPath ? (
              <path
                d={jitterPath}
                fill="none"
                stroke="hsl(var(--warning))"
                strokeWidth="1.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity="0.9"
              />
            ) : null}
            {rttPath ? (
              <path
                d={rttPath}
                fill="none"
                stroke="hsl(var(--accent))"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ) : null}
          </>
        )}
      </svg>
      <div className="flex justify-between pl-8 pr-2 text-[10px] text-muted-foreground/60">
        <span>
          {samples.length > 0 ? new Date(samples[0]?.at ?? Date.now()).toLocaleTimeString() : "—"}
        </span>
        <span>
          {samples.length > 1
            ? new Date(samples[samples.length - 1]?.at ?? Date.now()).toLocaleTimeString()
            : ""}
        </span>
      </div>
    </div>
  );
}

function formatWindow(samples: Sample[]): string {
  const first = samples[0]?.at;
  const last = samples[samples.length - 1]?.at;
  if (first == null || last == null) return "—";
  const seconds = Math.max(0, Math.round((last - first) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.round(seconds / 60)} min`;
}

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

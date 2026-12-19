import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  CircleSlash,
  Download,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer } from "@/components/shared/page";
import { PageHeader, SegmentedControl } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState, IconTile, Progress } from "@/components/ui/primitives";
import { useAppStore } from "@/store/app";
import { api, isMobilePlatform } from "@/services/bridge";
import { cn, formatBytes, formatRelativeTime } from "@/lib/utils";
import type { Transfer } from "@/types";

type View = "active" | "incoming" | "outgoing" | "completed" | "failed";

export function TransfersPage() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [view, setView] = useState<View>("active");

  const transfers = snapshot.transfers;
  const active = transfers.filter((transfer) =>
    ["active", "paused", "offered", "awaiting_approval"].includes(transfer.state),
  );
  const incoming = transfers.filter((transfer) => transfer.direction === "incoming");
  const outgoing = transfers.filter((transfer) => transfer.direction === "outgoing");
  const completed = transfers.filter((transfer) => transfer.state === "completed");
  const failed = transfers.filter((transfer) => transfer.state === "failed");

  const visible = useMemo(() => {
    if (view === "active") return active;
    if (view === "incoming") return incoming;
    if (view === "outgoing") return outgoing;
    if (view === "completed") return completed;
    return failed;
  }, [active, completed, failed, incoming, outgoing, view]);

  const awaiting = transfers.filter((transfer) => transfer.state === "awaiting_approval");
  const totalSpeed = active.reduce((sum, transfer) => sum + transfer.speedBps, 0);

  const run = async (action: () => Promise<typeof snapshot>, success?: string) => {
    try {
      apply(await action());
      if (success) toast.success(success);
    } catch (error) {
      toast.error("Transfer action failed", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Transfers"
        description="Files move directly between peers, in chunks, with integrity checks. Nothing passes through a server."
        actions={
          !isMobilePlatform ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const destination = snapshot.settings.chat.downloadDir;
                if (destination) void api.openPath(destination);
                else navigate("/settings/chat");
              }}
            >
              <FolderOpen />
              Downloads folder
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 grid grid-cols-3 gap-2 sm:gap-3">
        <div className="rounded-xl border border-border/80 bg-card p-4 mobile:p-3">
          <p className="text-2xs leading-tight text-muted-foreground">Active transfers</p>
          <p className="mt-1 text-xl font-semibold tabular-nums mobile:text-lg">{active.length}</p>
          <p className="mt-1 text-2xs text-muted-foreground hidden sm:block">
            {totalSpeed > 0 ? `${formatBytes(totalSpeed)}/s total` : "Idle"}
          </p>
        </div>
        <div className="rounded-xl border border-border/80 bg-card p-4 mobile:p-3">
          <p className="text-2xs leading-tight text-muted-foreground">Waiting for approval</p>
          <p
            className={cn(
              "mt-1 text-xl font-semibold tabular-nums mobile:text-lg",
              awaiting.length > 0 && "text-warning",
            )}
          >
            {awaiting.length}
          </p>
          <p className="mt-1 text-2xs text-muted-foreground hidden sm:block">
            Incoming files are never saved automatically.
          </p>
        </div>
        <div className="rounded-xl border border-border/80 bg-card p-4 mobile:p-3">
          <p className="text-2xs leading-tight text-muted-foreground">Verified this session</p>
          <p className="mt-1 text-xl font-semibold tabular-nums mobile:text-lg">
            {completed.filter((transfer) => transfer.verified).length}
          </p>
          <p className="mt-1 text-2xs text-muted-foreground hidden sm:block">
            SHA-256 hash matched after transfer.
          </p>
        </div>
      </div>

      {awaiting.length > 0 ? (
        <section className="mb-5 overflow-hidden rounded-xl border border-warning/25 bg-warning/[0.04]">
          <div className="flex items-center gap-2 border-b border-warning/15 px-4 py-2.5">
            <ArrowDownToLine className="size-3.5 text-warning" />
            <p className="text-xs font-medium">Incoming files need your approval</p>
            <Badge variant="warning">{awaiting.length}</Badge>
          </div>
          {awaiting.map((transfer) => (
            <div
              key={transfer.id}
              className="flex flex-wrap items-center gap-3 border-b border-warning/10 px-4 py-3 last:border-0"
            >
              <Avatar name={transfer.peerName} color="#E8B75A" size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{transfer.fileName}</p>
                <p className="text-2xs text-muted-foreground">
                  From {transfer.peerName} · {formatBytes(transfer.sizeBytes)} ·{" "}
                  {formatRelativeTime(transfer.createdAt)}
                </p>
              </div>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <Button
                  variant="secondary"
                  size="xs"
                  className="flex-1 sm:flex-none"
                  onClick={() =>
                    void run(() => api.respondTransfer(transfer.id, true), "Transfer accepted")
                  }
                >
                  <Check />
                  Accept
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="flex-1 sm:flex-none"
                  onClick={() =>
                    void run(() => api.respondTransfer(transfer.id, false), "Transfer declined")
                  }
                >
                  <X />
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          className="max-w-full"
          options={[
            { value: "active", label: `Active (${active.length})` },
            { value: "incoming", label: "Incoming" },
            { value: "outgoing", label: "Outgoing" },
            { value: "completed", label: `Completed (${completed.length})` },
            { value: "failed", label: `Failed (${failed.length})` },
          ]}
          value={view}
          onChange={setView}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh transfers"
          onClick={() => {
            void run(() => api.scanLibrary(), "Transfers refreshed");
          }}
        >
          <RefreshCw />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={view === "failed" ? CircleSlash : Download}
          title={emptyTitle(view)}
          description={emptyDescription(view)}
          action={
            <Button variant="secondary" size="sm" onClick={() => navigate("/rooms")}>
              Go to watch rooms
            </Button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
          {visible.map((transfer) => (
            <TransferRow key={transfer.id} transfer={transfer} onRun={run} />
          ))}
        </div>
      )}

      <div className="mt-6 flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
        <span>
          {isMobilePlatform
            ? "Received files are saved inside SeekPlay's private storage and verified with a SHA-256 hash. Transfers resume from the last confirmed chunk after a reconnect."
            : "Received files are saved to your downloads folder and verified with a SHA-256 hash. SeekPlay never executes received files. Transfers resume from the last confirmed chunk after a reconnect."}
        </span>
      </div>
    </PageContainer>
  );
}

function TransferRow({
  transfer,
  onRun,
}: {
  transfer: Transfer;
  onRun: (
    action: () => Promise<ReturnType<typeof useAppStore.getState>["snapshot"]>,
    success?: string,
  ) => Promise<void>;
}) {
  const progress =
    transfer.sizeBytes > 0 ? (transfer.transferredBytes / transfer.sizeBytes) * 100 : 0;
  const remaining =
    transfer.speedBps > 0
      ? (transfer.sizeBytes - transfer.transferredBytes) / transfer.speedBps
      : null;
  const isActive = ["active", "paused", "offered", "awaiting_approval"].includes(transfer.state);

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border/50 px-4 py-3 last:border-0">
      <IconTile
        icon={transfer.direction === "incoming" ? ArrowDownToLine : ArrowUpFromLine}
        tone={
          transfer.state === "failed"
            ? "danger"
            : transfer.state === "completed"
              ? "success"
              : "accent"
        }
      />
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-xs font-medium">{transfer.fileName}</p>
          {transfer.verified ? (
            <span title="Hash verified">
              <ShieldCheck className="size-3 shrink-0 text-success" />
            </span>
          ) : null}
          <Badge
            variant={
              transfer.state === "failed"
                ? "danger"
                : transfer.state === "completed"
                  ? "success"
                  : transfer.state === "awaiting_approval"
                    ? "warning"
                    : "outline"
            }
          >
            {stateLabel(transfer.state)}
          </Badge>
        </div>
        <p className="mt-0.5 text-2xs text-muted-foreground">
          {transfer.direction === "incoming" ? "From" : "To"} {transfer.peerName} ·{" "}
          {formatBytes(transfer.transferredBytes)} of {formatBytes(transfer.sizeBytes)}
          {transfer.speedBps > 0 ? ` · ${formatBytes(transfer.speedBps)}/s` : ""}
          {remaining != null ? ` · ${formatEta(remaining)} left` : ""}
        </p>
        {isActive && transfer.state !== "awaiting_approval" ? (
          <Progress
            className="mt-2 h-1"
            value={progress}
            tone={transfer.state === "paused" ? "warning" : "accent"}
          />
        ) : null}
        {transfer.error ? <p className="mt-1 text-2xs text-danger">{transfer.error}</p> : null}
      </div>
      <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
        {transfer.state === "awaiting_approval" ? (
          <>
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                void onRun(() => api.respondTransfer(transfer.id, true), "Transfer accepted")
              }
            >
              <Check />
              Accept
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                void onRun(() => api.respondTransfer(transfer.id, false), "Transfer declined")
              }
            >
              <X />
              Decline
            </Button>
          </>
        ) : null}
        {transfer.state === "active" ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Pause transfer"
            onClick={() => void onRun(() => api.pauseTransfer(transfer.id), "Transfer paused")}
          >
            <Pause className="size-3.5" />
          </Button>
        ) : null}
        {transfer.state === "paused" ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Resume transfer"
            onClick={() => void onRun(() => api.resumeTransfer(transfer.id), "Transfer resumed")}
          >
            <Play className="size-3.5" />
          </Button>
        ) : null}
        {["active", "paused", "awaiting_approval", "offered"].includes(transfer.state) ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Cancel transfer"
            onClick={() => void onRun(() => api.cancelTransfer(transfer.id), "Transfer cancelled")}
          >
            <X className="size-3.5" />
          </Button>
        ) : null}
        {transfer.state === "failed" || transfer.state === "cancelled" ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Retry transfer"
            onClick={() => void onRun(() => api.retryTransfer(transfer.id), "Transfer restarted")}
          >
            <RefreshCw className="size-3.5" />
          </Button>
        ) : null}
        {!isMobilePlatform && transfer.state === "completed" && transfer.destination ? (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Open file"
              onClick={() => void api.openPath(transfer.destination ?? "")}
            >
              <FolderOpen className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Reveal file"
              onClick={() => void api.revealPath(transfer.destination ?? "")}
            >
              <ArrowUp className="size-3.5" />
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}

function stateLabel(state: Transfer["state"]): string {
  switch (state) {
    case "awaiting_approval":
      return "Awaiting approval";
    case "active":
      return "Transferring";
    case "paused":
      return "Paused";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "offered":
      return "Connecting";
    default:
      return state;
  }
}

function formatEta(seconds: number): string {
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h ${Math.ceil((seconds % 3600) / 60)}m`;
}

function emptyTitle(view: View): string {
  if (view === "active") return "No active transfers";
  if (view === "incoming") return "No incoming files";
  if (view === "outgoing") return "No outgoing files";
  if (view === "completed") return "Nothing completed yet";
  return "No failed transfers";
}

function emptyDescription(view: View): string {
  if (view === "active") return "Files shared in a room appear here with live progress.";
  if (view === "failed") return "Transfers that fail can be retried without starting over.";
  return "Share a file from room chat to start a direct transfer.";
}

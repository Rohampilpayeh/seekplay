import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Activity as ActivityIcon,
  AlertTriangle,
  ArrowDownUp,
  Check,
  Clapperboard,
  Copy,
  MessageSquare,
  PlayCircle,
  Search,
  UserPlus,
  Wifi,
  X,
} from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader } from "@/components/shared/layout-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, EmptyState, IconTile } from "@/components/ui/primitives";
import { useAppStore } from "@/store/app";
import { cn, formatRelativeTime } from "@/lib/utils";
import type { ActivityEntry } from "@/types";

const KINDS: { value: ActivityEntry["kind"] | "all"; label: string }[] = [
  { value: "all", label: "All events" },
  { value: "room", label: "Rooms" },
  { value: "chat", label: "Chat" },
  { value: "transfer", label: "Transfers" },
  { value: "network", label: "Network" },
  { value: "friend", label: "Friends" },
  { value: "player", label: "Playback" },
  { value: "error", label: "Errors" },
];

const META: Record<
  ActivityEntry["kind"],
  { icon: typeof ActivityIcon; tone: "accent" | "success" | "warning" | "danger" | "neutral" }
> = {
  room: { icon: Clapperboard, tone: "accent" },
  chat: { icon: MessageSquare, tone: "accent" },
  transfer: { icon: ArrowDownUp, tone: "success" },
  network: { icon: Wifi, tone: "neutral" },
  friend: { icon: UserPlus, tone: "accent" },
  player: { icon: PlayCircle, tone: "success" },
  error: { icon: AlertTriangle, tone: "danger" },
};

export function ActivityPage() {
  const snapshot = useAppStore((state) => state.snapshot);
  const [kind, setKind] = useState<ActivityEntry["kind"] | "all">("all");
  const [search, setSearch] = useState("");

  const entries = useMemo(() => {
    const term = search.trim().toLowerCase();
    return [...snapshot.activity]
      .filter((entry) => kind === "all" || entry.kind === kind)
      .filter(
        (entry) =>
          !term ||
          `${entry.text} ${entry.detail ?? ""} ${entry.peerName ?? ""}`
            .toLowerCase()
            .includes(term),
      )
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [kind, search, snapshot.activity]);

  const groups = useMemo(() => {
    const map = new Map<string, ActivityEntry[]>();
    for (const entry of entries) {
      const date = new Date(entry.at);
      const key = Number.isFinite(date.getTime()) ? date.toDateString() : "Unknown date";
      const list = map.get(key) ?? [];
      list.push(entry);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [entries]);

  const today = snapshot.activity.filter((entry) => {
    const at = new Date(entry.at);
    return Number.isFinite(at.getTime()) && at.toDateString() === new Date().toDateString();
  }).length;
  const errors = snapshot.activity.filter((entry) => entry.kind === "error").length;
  const last = snapshot.activity.length
    ? [...snapshot.activity].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
    : null;

  const copyLog = async () => {
    if (entries.length === 0) {
      toast.info("There is nothing to copy");
      return;
    }
    const text = entries
      .slice()
      .reverse()
      .map(
        (entry) =>
          `${new Date(entry.at).toISOString()}  ${entry.kind.toUpperCase()}  ${entry.text}${entry.detail ? ` — ${entry.detail}` : ""}`,
      )
      .join("\n");
    await navigator.clipboard.writeText(text);
    toast.success("Activity copied", { description: `${entries.length} entries` });
  };

  return (
    <PageContainer>
      <PageHeader
        title="Recent activity"
        description="A local record of room, chat, transfer and network events. Nothing here is uploaded."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void copyLog()}>
            <Copy />
            Copy log
          </Button>
        }
      />

      <div className="mb-4 grid grid-cols-3 gap-2 sm:gap-3">
        <Summary label="Events today" value={String(today)} hint="Since midnight, local time" />
        <Summary
          label="Errors recorded"
          value={String(errors)}
          hint="Connection or transfer failures"
          tone={errors > 0 ? "danger" : undefined}
        />
        <Summary
          label="Last event"
          value={last ? formatRelativeTime(last.at) : "No events"}
          hint={last ? last.text : "Activity appears as you use SeekPlay"}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {KINDS.map((item) => {
            const count =
              item.value === "all"
                ? snapshot.activity.length
                : snapshot.activity.filter((entry) => entry.kind === item.value).length;
            return (
              <button
                key={item.value}
                onClick={() => setKind(item.value)}
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-md border px-2 text-2xs font-medium transition-colors mobile:h-9 mobile:px-3 mobile:text-xs",
                  kind === item.value
                    ? "border-accent/40 bg-accent/10 text-accent"
                    : "border-border text-muted-foreground hover:border-input hover:text-foreground",
                )}
              >
                {item.label}
                <span
                  className={cn(
                    "tabular-nums",
                    kind === item.value ? "text-accent/70" : "text-muted-foreground/60",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search activity"
            className="h-8 pl-8 pr-8 text-xs mobile:h-11 mobile:text-base"
          />
          {search ? (
            <button
              onClick={() => setSearch("")}
              className="absolute right-0.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground mobile:size-10"
              aria-label="Clear search"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {entries.length === 0 ? (
        <EmptyState
          icon={ActivityIcon}
          title={snapshot.activity.length === 0 ? "No activity yet" : "No matching events"}
          description={
            snapshot.activity.length === 0
              ? "Create a room, connect to a friend or share a file. Events are recorded on this device only."
              : "Try a different event type or search term."
          }
          action={
            snapshot.activity.length === 0 ? (
              <Button variant="secondary" size="sm" onClick={() => setKind("all")}>
                <Clapperboard />
                Open watch rooms
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setKind("all");
                  setSearch("");
                }}
              >
                <X />
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-5">
          {groups.map(([date, list]) => (
            <section key={date}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="text-xs font-medium text-muted-foreground">{dateLabel(date)}</h2>
                <span className="h-px flex-1 bg-border/60" />
                <span className="text-2xs text-muted-foreground/60">{list.length}</span>
              </div>
              <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
                {list.map((entry) => {
                  const meta = META[entry.kind];
                  return (
                    <div
                      key={entry.id}
                      className="flex items-start gap-3 border-b border-border/50 px-4 py-3 last:border-0"
                    >
                      <IconTile icon={meta.icon} tone={meta.tone} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-medium text-foreground">{entry.text}</p>
                          <Badge
                            variant={entry.kind === "error" ? "danger" : "outline"}
                            className="capitalize"
                          >
                            {entry.kind}
                          </Badge>
                        </div>
                        {entry.detail ? (
                          <p className="mt-0.5 break-words text-2xs leading-relaxed text-muted-foreground">
                            {entry.detail}
                          </p>
                        ) : null}
                        <div className="mt-1 flex items-center gap-2 text-2xs text-muted-foreground/70">
                          <span>{formatTime(entry.at)}</span>
                          {entry.peerName ? (
                            <>
                              <span className="text-border">·</span>
                              <span>{entry.peerName}</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      <span className="shrink-0 pt-0.5 text-2xs text-muted-foreground/60">
                        {formatRelativeTime(entry.at)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <p className="mt-6 flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
        <span>
          Activity is kept on this device and is never included in transfers or invitations.
          Diagnostics reports only contain what you explicitly copy.
        </span>
      </p>
    </PageContainer>
  );
}

function Summary({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "danger";
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border/80 bg-card px-4 py-3 mobile:px-3">
      <p className="text-2xs leading-tight text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-0.5 truncate text-lg font-semibold tabular-nums mobile:text-base",
          tone === "danger" && "text-danger",
        )}
      >
        {value}
      </p>
      <p className="mt-0.5 hidden truncate text-2xs text-muted-foreground/70 sm:block">{hint}</p>
    </div>
  );
}

function dateLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

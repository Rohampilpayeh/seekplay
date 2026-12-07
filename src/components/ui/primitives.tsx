import { cn } from "@/lib/utils";
import type { Quality, TransportKind } from "@/types";
import { AlertCircle, Check, CircleDashed, Wifi, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export function Badge({
  children,
  className,
  variant = "default",
}: {
  children: React.ReactNode;
  className?: string;
  variant?: "default" | "accent" | "success" | "warning" | "danger" | "outline";
}) {
  const styles = {
    default: "bg-[hsl(var(--muted))] text-muted-foreground border-transparent",
    accent: "bg-accent-soft text-accent-strong border-accent/25",
    success: "bg-success/12 text-success border-success/20",
    warning: "bg-warning/12 text-warning border-warning/20",
    danger: "bg-danger/12 text-danger border-danger/20",
    outline: "bg-transparent text-muted-foreground border-border",
  }[variant];
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded border px-1.5 text-2xs font-medium",
        styles,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Progress({
  value,
  className,
  indeterminate,
  tone = "accent",
}: {
  value: number;
  className?: string;
  indeterminate?: boolean;
  tone?: "accent" | "success" | "warning" | "danger";
}) {
  const toneClass = {
    accent: "bg-accent",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
  }[tone];
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[hsl(var(--input))]", className)}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-300",
          toneClass,
          indeterminate && "animate-pulse-soft",
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function StatusDot({
  status,
  className,
  pulse,
}: {
  status: "online" | "offline" | "connecting" | "warning" | "error";
  className?: string;
  pulse?: boolean;
}) {
  const color = {
    online: "bg-success",
    offline: "bg-muted-foreground/50",
    connecting: "bg-warning",
    warning: "bg-warning",
    error: "bg-danger",
  }[status];
  return (
    <span
      className={cn(
        "relative inline-flex size-2 shrink-0 rounded-full",
        color,
        pulse &&
          status === "online" &&
          "after:absolute after:inset-0 after:animate-ping after:rounded-full after:bg-success/60",
        className,
      )}
    />
  );
}

export function QualityIndicator({
  quality,
  transport,
  className,
  showTransport = true,
}: {
  quality: Quality;
  transport: TransportKind;
  className?: string;
  showTransport?: boolean;
}) {
  const bars =
    quality === "excellent"
      ? 4
      : quality === "good"
        ? 3
        : quality === "fair"
          ? 2
          : quality === "poor"
            ? 1
            : 0;
  const color = quality === "poor" ? "bg-danger" : quality === "fair" ? "bg-warning" : "bg-success";
  return (
    <span
      className={cn("inline-flex items-center gap-1.5", className)}
      title={`${quality} quality`}
    >
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[3, 5, 7, 9].map((height, index) => (
          <span
            key={height}
            className={cn("w-[3px] rounded-[1px]", index < bars ? color : "bg-muted-foreground/25")}
            style={{ height }}
          />
        ))}
      </span>
      {showTransport && quality !== "unknown" ? (
        <span className="text-2xs uppercase text-muted-foreground">
          {transport === "none" ? "idle" : transport}
        </span>
      ) : null}
    </span>
  );
}

export function IconTile({
  icon: Icon,
  tone = "accent",
  className,
}: {
  icon: LucideIcon;
  tone?: "accent" | "success" | "warning" | "danger" | "neutral";
  className?: string;
}) {
  const tones = {
    accent: "bg-accent-soft text-accent-strong",
    success: "bg-success/12 text-success",
    warning: "bg-warning/12 text-warning",
    danger: "bg-danger/12 text-danger",
    neutral: "bg-[hsl(var(--muted))] text-muted-foreground",
  };
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md",
        tones[tone],
        className,
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 text-center",
        compact ? "gap-2 px-5 py-8" : "gap-3 px-8 py-14",
        className,
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        {description ? (
          <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-block size-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground",
        className,
      )}
    />
  );
}

export function NetworkStateBadge({
  online,
  lanActive,
  quality,
}: {
  online: boolean;
  lanActive: boolean;
  quality: Quality;
}) {
  const Icon: LucideIcon = online ? (lanActive ? Wifi : AlertCircle) : WifiOff;
  return (
    <Badge variant={online ? (lanActive ? "success" : "warning") : "default"}>
      {online ? <Check className="size-3" /> : <Icon className="size-3" />}
      {online ? (lanActive ? "LAN active" : "Limited network") : "Offline"}
      {quality === "poor" ? <CircleDashed className="size-3" /> : null}
    </Badge>
  );
}

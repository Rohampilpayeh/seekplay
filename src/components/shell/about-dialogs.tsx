import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppStore } from "@/store/app";
import { toast } from "sonner";

export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const snapshot = useAppStore((state) => state.snapshot);
  const [copied, setCopied] = useState(false);

  const copyId = async () => {
    if (!snapshot.identity.peerId) return;
    await navigator.clipboard.writeText(snapshot.identity.peerId);
    setCopied(true);
    toast.success("Peer ID copied");
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <div className="mb-3 flex items-center gap-2.5">
            <span className="text-accent">
              <LogoMark className="size-9" />
            </span>
            <div>
              <div className="text-md font-semibold tracking-[-0.02em]">
                Seek<span className="text-accent">Play</span>
              </div>
              <div className="text-2xs text-muted-foreground">Version {snapshot.version}</div>
            </div>
          </div>
          <DialogTitle className="sr-only">About SeekPlay</DialogTitle>
          <DialogDescription>Watch together. Stay connected.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3 text-xs text-muted-foreground">
          <p className="leading-relaxed">
            A local-first watch party app for people on the same network or connected directly. No
            account, no central video server, and no cloud dependency.
          </p>
          <div className="rounded-lg border border-border bg-[hsl(var(--background))] p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Your peer ID
              </span>
              <button
                onClick={copyId}
                className="flex items-center gap-1 text-2xs text-accent hover:underline"
              >
                {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <code className="block truncate font-mono text-2xs text-foreground">
              {snapshot.identity.peerId || "Initializing…"}
            </code>
          </div>
          <p className="text-2xs leading-relaxed text-muted-foreground/80">
            Playback is synchronized locally. SeekPlay does not host or distribute films. Only share
            media you have the right to use.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: "Application",
    items: [
      ["Search or jump to", "Ctrl K"],
      ["Create room", "N"],
      ["Toggle sidebar", "Ctrl B"],
      ["Keyboard shortcuts", "?"],
      ["Settings", "Ctrl ,"],
    ],
  },
  {
    group: "Navigation",
    items: [
      ["Home", "Ctrl 1"],
      ["Movie library", "Ctrl 2"],
      ["Watch parties", "Ctrl 3"],
      ["Recent activity", "Ctrl 4"],
      ["Chat", "Ctrl 5"],
      ["Settings", "Ctrl 6"],
      ["Nearby devices", "Ctrl 7"],
      ["Transfers", "Ctrl 8"],
      ["Friends", "Ctrl 0"],
    ],
  },
  {
    group: "Player",
    items: [
      ["Play or pause", "Space"],
      ["Seek backward / forward", "← →"],
      ["Volume up / down", "↑ ↓"],
      ["Mute", "M"],
      ["Fullscreen", "F"],
      ["Toggle chat panel", "C"],
      ["Screenshot", "S"],
    ],
  },
  {
    group: "Chat",
    items: [
      ["Send message", "Enter"],
      ["New line", "Shift Enter"],
      ["Focus composer", "Ctrl L"],
      ["Close panel", "Esc"],
    ],
  },
];

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Everything important is reachable without leaving the keyboard.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-6 pt-2 sm:grid-cols-2">
          {SHORTCUTS.map((group) => (
            <div key={group.group}>
              <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.group}
              </p>
              <div className="space-y-1.5">
                {group.items.map(([label, keys]) => (
                  <div key={label} className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="kbd shrink-0">{keys}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

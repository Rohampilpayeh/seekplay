import { useState } from "react";
import { KeyRound, Loader2, LockKeyhole, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { LogoMark } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { hashPin, markProfileUnlocked } from "@/lib/profile";
import { useAppStore } from "@/store/app";
import { isMobilePlatform } from "@/services/bridge";

export function ProfileLock({ onUnlock }: { onUnlock: () => void }) {
  const snapshot = useAppStore((state) => state.snapshot);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const settings = snapshot.settings;
  const pinHash = settings.account.pinHash;
  const pinSalt = settings.account.pinSalt;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pinHash || !pinSalt) {
      onUnlock();
      return;
    }
    if (!pin) {
      setError("Enter your PIN to unlock SeekPlay.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const candidate = await hashPin(pin, pinSalt);
      if (candidate !== pinHash) {
        setError("That PIN did not match. Try again.");
        return;
      }
      markProfileUnlocked();
      toast.success(`Welcome back, ${settings.username || "friend"}`);
      onUnlock();
    } catch (reason) {
      toast.error("Profile could not be unlocked", {
        description: reason instanceof Error ? reason.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const removeLock = () => {
    updateSettings((draft) => {
      draft.account.pinHash = null;
      draft.account.pinSalt = null;
    });
    markProfileUnlocked();
    setResetOpen(false);
    toast.success("Profile lock removed", {
      description: "You can set a new PIN later in Settings.",
    });
    onUnlock();
  };

  return (
    <div className="flex h-full items-center justify-center bg-[hsl(var(--background))] p-5">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-panel sm:p-7">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-9" />
          <div>
            <p className="text-sm font-semibold tracking-[-0.02em]">
              Seek<span className="text-accent">Play</span>
            </p>
            <p className="text-2xs text-muted-foreground">Local profile</p>
          </div>
        </div>

        <div className="mt-7 flex flex-col items-center text-center">
          <Avatar
            name={settings.username || "You"}
            color={settings.avatar.color}
            src={settings.avatar.kind === "image" ? settings.avatar.value : null}
            size="xl"
          />
          <h1 className="mt-3 text-lg font-semibold tracking-[-0.02em]">
            {settings.username || "Your profile"}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Enter your PIN to unlock this device.
          </p>
        </div>

        <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-3">
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={pin}
              onChange={(event) => {
                setPin(event.target.value);
                setError(null);
              }}
              placeholder="PIN or passcode"
              aria-label="Profile PIN"
              className="h-10 pl-9 mobile:h-12 mobile:text-base"
            />
          </div>
          {error ? <p className="text-2xs text-danger">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={busy || !pin}>
            {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
            {busy ? "Unlocking…" : "Unlock SeekPlay"}
          </Button>
        </form>

        <button
          onClick={() => setResetOpen(true)}
          className="mt-2 w-full py-2 text-center text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:mt-4 sm:text-2xs"
        >
          Forgot your PIN?
        </button>

        <p className="mt-6 flex items-start gap-2 border-t border-border/70 pt-4 text-2xs leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
          The PIN is checked on {isMobilePlatform ? "this device" : "this PC"}. It does not encrypt your media files.
        </p>
      </div>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Remove the profile lock?</DialogTitle>
            <DialogDescription>
              Your local profile, library and friends stay on this device. Only the PIN is removed,
              so anyone using {isMobilePlatform ? "this device" : "this Windows account"} can open SeekPlay.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={removeLock}>
              Remove lock
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

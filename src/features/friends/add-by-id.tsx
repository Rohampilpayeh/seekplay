import { useState } from "react";
import { Copy, Globe2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { api, isMobilePlatform } from "@/services/bridge";

/**
 * Add a friend anywhere by peer ID. The backend dials over the encrypted relay,
 * so this works without a shared network, port forwarding or a room code.
 */
export function AddFriendByIdButton({ children, ...props }: ButtonProps) {
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    const input = value.trim();
    if (!input || busy) return;
    setBusy(true);
    setError(null);
    try {
      apply(await api.addFriendById(input));
      toast.success("Friend request saved", {
        description: "They can accept it from their Friends page. If they are offline, SeekPlay delivers it when they come online.",
      });
      setValue("");
      setOpen(false);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Check the ID and your connection, then try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const copyId = async () => {
    if (!snapshot.identity.peerId) return;
    try {
      await navigator.clipboard.writeText(snapshot.identity.peerId);
      toast.success("Your friend ID is copied", {
        description: "Send it to your friend so they can add you.",
      });
    } catch {
      toast.error("Could not copy your ID", {
        description: "Select the ID and copy it manually.",
      });
    }
  };

  const copyLink = async () => {
    if (!snapshot.friendLink) return;
    try {
      await navigator.clipboard.writeText(snapshot.friendLink);
      toast.success("Your friend link is copied", {
        description: "Send it in any chat. They can open it or paste it into Add friend.",
      });
    } catch {
      toast.error("Could not copy your friend link", {
        description: "Select the link and copy it manually.",
      });
    }
  };

  return (
    <>
      <Button
        {...props}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        {children ?? (
          <>
            <UserPlus />
            Add friend
          </>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm" className="flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0 pr-8">
            <DialogTitle>Add a friend</DialogTitle>
            <DialogDescription className="text-xs">
              Send your friend link, then paste theirs. Offline requests are delivered when they
              come online.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <DialogBody className="min-h-0 flex-1 space-y-4 overflow-y-auto scrollbar-slim">
              <div>
                <label htmlFor="friend-id" className="mb-1.5 block text-xs font-medium">
                  1. Paste their friend ID or link
                </label>
                <Input
                  id="friend-id"
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                    setError(null);
                  }}
                  placeholder="peer_1a2b3c4d5e6f7a8b or a friend link"
                  autoFocus
                  required
                  spellCheck={false}
                  autoComplete="off"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "friend-id-error" : "friend-id-hint"}
                />
                {error ? (
                  <p id="friend-id-error" role="alert" className="mt-1.5 text-xs text-danger">
                    {error}
                  </p>
                ) : (
                  <p id="friend-id-hint" className="mt-1.5 text-2xs leading-relaxed text-muted-foreground">
                    The whole message or friend link is fine. A device name also works if this{" "}
                    {isMobilePlatform ? "device has" : "PC has"} already found it nearby.
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3">
                <label htmlFor="your-friend-link" className="block text-xs font-medium">
                  2. Share your friend link
                </label>
                <div className="mt-2 flex items-center gap-2">
                  <Input
                    id="your-friend-link"
                    readOnly
                    value={snapshot.friendLink || "Initializing…"}
                    className="min-w-0 font-mono text-2xs"
                    onFocus={(event) => event.target.select()}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    onClick={() => void copyLink()}
                    disabled={!snapshot.friendLink}
                  >
                    <Copy />
                    Copy link
                  </Button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="flex min-w-0 items-start gap-1.5 text-2xs leading-relaxed text-muted-foreground">
                    <Globe2 className="mt-0.5 size-3.5 shrink-0 text-accent-strong" />
                    Works on the same Wi-Fi or different networks. No account or port forwarding
                    needed.
                  </p>
                  <button
                    type="button"
                    className="shrink-0 text-2xs font-medium text-accent-strong underline-offset-2 hover:underline disabled:opacity-50"
                    onClick={() => void copyId()}
                    disabled={!snapshot.identity.peerId}
                  >
                    Copy just the ID
                  </button>
                </div>
              </div>
            </DialogBody>
            <DialogFooter className="shrink-0">
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={busy} disabled={!value.trim() || busy}>
                <UserPlus />
                Send friend request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

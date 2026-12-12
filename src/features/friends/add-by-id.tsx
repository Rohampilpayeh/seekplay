import { useState } from "react";
import { UserPlus } from "lucide-react";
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
import { api } from "@/services/bridge";

/**
 * Add a friend anywhere by peer ID. The backend dials over the encrypted relay,
 * so this works without a shared network, port forwarding or a room code.
 */
export function AddFriendByIdButton({ children, ...props }: ButtonProps) {
  const apply = useAppStore((state) => state.apply);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const input = value.trim();
    if (!input) return;
    setBusy(true);
    try {
      apply(await api.addFriendById(input));
      toast.success("Friend request sent", {
        description: "They can accept it from their Friends page.",
      });
      setValue("");
      setOpen(false);
    } catch (error) {
      toast.error("Friend request not sent", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button {...props} onClick={() => setOpen(true)}>
        {children ?? (
          <>
            <UserPlus />
            Add by ID
          </>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Add a friend by ID</DialogTitle>
            <DialogDescription>
              Works across the internet. On the other device, open Settings → This device and send
              the ID that starts with{" "}
              <span className="font-mono text-foreground">peer_</span>.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div>
              <label htmlFor="friend-id" className="mb-1.5 block text-xs font-medium">
                Friend ID or device name
              </label>
              <Input
                id="friend-id"
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="peer_1a2b3c4d5e6f7a8b"
                autoFocus
                spellCheck={false}
                autoComplete="off"
                onKeyDown={(event) => event.key === "Enter" && void add()}
              />
              <p className="mt-1.5 text-2xs text-muted-foreground">
                A name only works for a device this PC has already found. The full ID always
                works, even on a different network.
              </p>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={busy} disabled={!value.trim()} onClick={() => void add()}>
              Send request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

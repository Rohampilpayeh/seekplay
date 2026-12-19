import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Eye,
  Radio,
  RotateCcw,
  ShieldBan,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SettingRow } from "@/components/shared/layout-bits";
import { Avatar } from "@/components/ui/avatar";
import { useAppStore } from "@/store/app";
import { api, isMobilePlatform } from "@/services/bridge";
import { lockProfile } from "@/lib/profile";
import { SettingsSection, SettingDivider, SettingFootnote } from "./shared";

export function PrivacySettings() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const apply = useAppStore((state) => state.apply);
  const replace = useAppStore((state) => state.replace);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const network = snapshot.settings.network;
  const blocked = snapshot.friends.filter((friend) => friend.blocked);
  const invitations = snapshot.rooms.filter((room) => room.connected && room.invite);

  const clear = async () => {
    setClearing(true);
    try {
      apply(await api.clearHistory());
      setClearOpen(false);
      toast.success("Local history cleared", {
        description: "Your files and friends were left untouched.",
      });
    } catch (error) {
      toast.error("History could not be cleared", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setClearing(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    try {
      replace(await api.resetLocalData());
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith("seekplay.")) localStorage.removeItem(key);
      }
      lockProfile();
      setResetOpen(false);
      toast.success("Local data deleted", {
        description: "Your media files were not touched. You can create a new profile now.",
      });
      navigate("/");
    } catch (error) {
      toast.error("Local data could not be deleted", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Visibility"
        description="Control what other devices can see before you connect."
      >
        <SettingRow
          title="Accept incoming file offers"
          description="When off, peers receive an automatic decline. They can still send chat messages."
        >
          <Switch
            checked={network.allowIncomingTransfers}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.network.allowIncomingTransfers = value;
              })
            }
          />
        </SettingRow>
        <SettingFootnote>
          Your media library is never advertised. Peers only learn which film is playing after they
          join a room, and only see files you explicitly share.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Blocked peers"
        description="Blocked peers cannot send friend requests, join your rooms, or open transfers."
      >
        {blocked.length === 0 ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 text-success" />
            No blocked peers.
          </div>
        ) : (
          <div>
            {blocked.map((friend) => (
              <div
                key={friend.peerId}
                className="flex items-center gap-3 border-b border-border/40 py-2.5 last:border-0"
              >
                <Avatar
                  name={friend.username}
                  color={friend.avatarColor}
                  src={friend.avatarData}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{friend.username}</p>
                  <p className="truncate text-2xs text-muted-foreground">{friend.deviceName}</p>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={async () => {
                    try {
                      apply(await api.blockPeer(friend.peerId, false));
                      toast.success(`${friend.username} unblocked`);
                    } catch (error) {
                      toast.error("Peer could not be unblocked", {
                        description: error instanceof Error ? error.message : undefined,
                      });
                    }
                  }}
                >
                  <ShieldBan />
                  Unblock
                </Button>
              </div>
            ))}
          </div>
        )}
        <SettingFootnote>
          Blocking is stored locally. The peer is not notified and can still see your device on the
          network unless you turn discovery off.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Active invitations"
        description="Invitation tokens grant admission without host approval. Share them only with people you trust."
      >
        {invitations.length === 0 ? (
          <p className="py-4 text-xs text-muted-foreground">
            No active invitations. Create a room to generate one.
          </p>
        ) : (
          <div>
            {invitations.map((room) => (
              <div
                key={room.id}
                className="flex flex-wrap items-center gap-2 border-b border-border/40 py-2.5 last:border-0"
              >
                <Radio className="size-3.5 shrink-0 text-accent" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{room.name}</p>
                  <p className="truncate font-mono text-2xs text-muted-foreground">
                    {room.code} · {room.invite?.link}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={async () => {
                    if (!room.invite) return;
                    await navigator.clipboard.writeText(room.invite.link);
                    toast.success("Invitation link copied");
                  }}
                >
                  <Copy />
                  Copy link
                </Button>
                <Button variant="ghost" size="xs" onClick={() => navigate(`/rooms/${room.id}`)}>
                  Open room
                </Button>
              </div>
            ))}
          </div>
        )}
        <SettingFootnote>
          Ending a room invalidates its invitation. Room codes alone never authenticate a guest.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Local data"
        description="Everything SeekPlay stores lives on this device."
      >
        <div className="space-y-1 py-3 text-2xs leading-relaxed text-muted-foreground">
          {[
            "No cloud account, email address or phone number is collected.",
            "No analytics, telemetry or crash reporting is sent anywhere.",
            "Messages and activity are stored in SeekPlay's local data folder.",
            "Removing the app never deletes your media files.",
          ].map((line) => (
            <p key={line} className="flex items-start gap-2">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
              {line}
            </p>
          ))}
        </div>
        <SettingDivider />
        <SettingRow
          className="flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6"
          title="Clear local history"
          description="Remove playback progress, recently watched entries, ended rooms and the activity log."
        >
          <Button variant="danger" size="sm" onClick={() => setClearOpen(true)}>
            <Trash2 />
            Clear history
          </Button>
        </SettingRow>
        <SettingFootnote>
          Media files, friends, settings and active room state are not removed. This action cannot
          be undone.
        </SettingFootnote>
        <SettingDivider />
        <SettingRow
          className="flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6"
          title="Delete local profile and data"
          description="Remove your profile, PIN, library index, friends, rooms, messages and activity. Your actual video files are never deleted."
        >
          <Button variant="danger" size="sm" onClick={() => setResetOpen(true)}>
            <RotateCcw />
            Delete local data
          </Button>
        </SettingRow>
        <SettingFootnote>
          SeekPlay returns to the signup screen. Media folders stay where they are on disk and can
          be added again.
        </SettingFootnote>
      </SettingsSection>

      <div className="grid gap-3 sm:grid-cols-3">
        <PrivacyCard
          icon={UserRound}
          title="Local profile"
          body="No email or cloud account. Your identity is a local key pair."
        />
        <PrivacyCard icon={Eye} title="No tracking" body="Nothing is reported to a server." />
        <PrivacyCard
          icon={ShieldCheck}
          title="Direct by default"
          body="Media and messages stay between peers."
        />
      </div>

      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Clear local history?</DialogTitle>
            <DialogDescription>
              Playback progress, recently played entries, ended rooms and the activity log will be
              removed from this device. Your files, friends and settings stay as they are.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setClearOpen(false)}
              disabled={clearing}
            >
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void clear()} loading={clearing}>
              <Trash2 />
              Clear history
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Delete local profile and data?</DialogTitle>
            <DialogDescription>
              This removes your profile, PIN, library index, friends, rooms, messages and activity
              from {isMobilePlatform ? "this device" : "this PC"}, then returns to the signup
              screen. Your video files stay on disk.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setResetOpen(false)}
              disabled={resetting}
            >
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void reset()} loading={resetting}>
              <RotateCcw />
              Delete everything
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PrivacyCard({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof UserRound;
  title: string;
  body: string;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card/50 p-4">
      <Icon className="size-4 text-muted-foreground" />
      <p className="mt-2 text-xs font-medium">{title}</p>
      <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}

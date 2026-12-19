import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl, SettingRow } from "@/components/shared/layout-bits";
import { Badge, Progress } from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform, isPreview, onUpdateProgress } from "@/services/bridge";
import { formatRelativeTime } from "@/lib/utils";
import type { UpdateInfo } from "@/types";
import { SettingsSection, SettingDivider, SettingFootnote } from "./shared";

const EMPTY_UPDATE: UpdateInfo = {
  available: false,
  version: null,
  notes: null,
  date: null,
  downloading: false,
  progress: 0,
  ready: false,
  error: null,
};

/**
 * A missing signed manifest, an offline machine and a placeholder release host all look like
 * update failures. None of them require the person to fix anything, so the UI stays calm.
 */
function isReleaseLookupProblem(message: string): boolean {
  return /valid release json|404|not found|failed to fetch|could not fetch|sending request|network|offline|timed out|connect/i.test(
    message,
  );
}

export function UpdatesSettings() {
  const snapshot = useAppStore((state) => state.snapshot);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const updates = snapshot.settings.updates;
  const [info, setInfo] = useState<UpdateInfo>(EMPTY_UPDATE);
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void onUpdateProgress((payload) => {
      setInfo((current) => ({
        ...current,
        downloading: payload.downloading ?? current.downloading,
        progress: payload.progress ?? current.progress,
        ready: payload.ready ?? current.ready,
      }));
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (isMobilePlatform) {
    return (
      <div className="space-y-5">
        <SettingsSection
          title="Version"
          description="SeekPlay on phones updates by installing the newest release build."
        >
          <div className="py-4">
            <p className="text-sm font-medium">SeekPlay {snapshot.version}</p>
            <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
              Install the latest Android APK from the GitHub releases page to update. Your profile,
              settings and imported videos stay on this device.
            </p>
          </div>
          <SettingDivider />
          <SettingRow
            className="flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-6"
            title="Latest release"
            description="Opens the release page in your browser to download the new APK."
          >
            <Button
              variant="secondary"
              size="sm"
              className="mobile:w-full"
              onClick={() =>
                void api.openUrl("https://github.com/Rohampilpayeh/seekplay/releases/latest")
              }
            >
              <Download />
              Open releases
            </Button>
          </SettingRow>
        </SettingsSection>
      </div>
    );
  }

  const check = async () => {
    setChecking(true);
    try {
      const result = await api.checkUpdate(updates.channel);
      setInfo(result);
      updateSettings((draft) => {
        draft.updates.lastChecked = new Date().toISOString();
      });
      if (result.error) {
        if (isReleaseLookupProblem(result.error)) {
          toast.info("No published update found", {
            description: "SeekPlay will check again once a signed release is available.",
          });
        } else {
          toast.error("Update check failed", { description: result.error });
        }
      } else if (result.available) toast.success(`SeekPlay ${result.version} is available`);
      else toast.success("SeekPlay is up to date");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Update check failed";
      setInfo({ ...EMPTY_UPDATE, error: message });
      if (isReleaseLookupProblem(message)) {
        toast.info("No published update found", {
          description: "SeekPlay will check again once a signed release is available.",
        });
      } else {
        toast.error("Update check failed", { description: message });
      }
    } finally {
      setChecking(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    try {
      const result = await api.downloadUpdate();
      setInfo(result);
      if (result.error) toast.error("Update download failed", { description: result.error });
      else toast.success("Update downloaded", { description: "Restart SeekPlay to install it." });
    } catch (error) {
      setInfo((current) => ({
        ...current,
        error: error instanceof Error ? error.message : "Download failed",
      }));
      toast.error("Update download failed", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setDownloading(false);
    }
  };

  const install = async () => {
    setInstalling(true);
    try {
      await api.installUpdate();
      setConfirmOpen(false);
      toast.success("Installing update", {
        description: "SeekPlay will restart when the installer is ready.",
      });
    } catch (error) {
      toast.error("Update could not be installed", {
        description: error instanceof Error ? error.message : undefined,
      });
      setInstalling(false);
    }
  };

  const showNoUpdate = !info.available && !info.error && updates.lastChecked;
  // Until a release manifest is published, the updater host answers with a 404/HTML page. That is
  // not a failure the person can act on, so present it as "no published build" instead of red.
  const unpublished = Boolean(info.error) && isReleaseLookupProblem(info.error ?? "");

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Version"
        description="SeekPlay checks signed release packages. Your settings and media are preserved across upgrades."
      >
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div>
            <p className="text-sm font-medium">SeekPlay {snapshot.version}</p>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              {updates.channel === "beta" ? "Beta channel" : "Stable channel"} ·{" "}
              {isPreview ? "Preview build" : "Windows desktop build"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {showNoUpdate ? (
              <Badge variant="success">
                <CheckCircle2 className="size-3" />
                Up to date
              </Badge>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => void check()} loading={checking}>
              <RefreshCw />
              Check for updates
            </Button>
          </div>
        </div>
        <SettingDivider />
        <SettingRow
          title="Automatic checks"
          description="Look for updates in the background after startup."
        >
          <Switch
            checked={updates.autoCheck}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.updates.autoCheck = value;
              })
            }
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Update channel"
          description="Beta builds include changes before they reach stable."
        >
          <SegmentedControl
            size="sm"
            value={updates.channel}
            onChange={(value) =>
              updateSettings((draft) => {
                draft.updates.channel = value;
              })
            }
            options={[
              { value: "stable", label: "Stable" },
              { value: "beta", label: "Beta" },
            ]}
          />
        </SettingRow>
        <SettingDivider />
        <SettingRow
          title="Custom update server"
          description="Optional. Leave blank for GitHub Releases, or use your own site."
        >
          <Input
            type="url"
            value={updates.customEndpoint}
            onChange={(event) =>
              updateSettings((draft) => {
                draft.updates.customEndpoint = event.target.value.trim();
              })
            }
            placeholder="https://updates.example.com/seekplay"
            aria-label="Custom update server"
            autoComplete="off"
            spellCheck={false}
            className="h-8 w-64 text-xs"
          />
        </SettingRow>
        <SettingFootnote>
          {updates.lastChecked
            ? `Last checked ${formatRelativeTime(updates.lastChecked)}.`
            : "SeekPlay has not checked for updates yet."}{" "}
          {updates.customEndpoint
            ? "Your custom server is used instead of GitHub. Enter a base URL or a full latest.json URL; the same signed manifest format is required."
            : "Updates use GitHub Releases. To use your own site, enter its base URL or full latest.json URL above."}{" "}
          No personal information is included in update checks.
        </SettingFootnote>
      </SettingsSection>

      {info.error ? (
        <div
          className={
            unpublished
              ? "flex items-start gap-2 rounded-xl border border-border/70 bg-card/60 p-4 text-xs leading-relaxed text-muted-foreground"
              : "flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/[0.05] p-4 text-xs leading-relaxed text-danger"
          }
        >
          {unpublished ? (
            <RefreshCw className="mt-0.5 size-4 shrink-0" />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0" />
          )}
          <div>
            <p className="font-medium">
              {unpublished ? "No update is available right now" : "Update check failed"}
            </p>
            <p className="mt-0.5 opacity-80">
              {unpublished
                ? "The release host did not return a signed manifest. This can happen while a release is being published or when the device is offline. SeekPlay will try again later."
                : info.error}
            </p>
          </div>
        </div>
      ) : null}

      {info.available ? (
        <SettingsSection
          title={`SeekPlay ${info.version ?? ""} is available`}
          description={
            info.date ? `Released ${formatRelativeTime(info.date)}` : "A newer version is ready."
          }
        >
          <div className="space-y-3 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent">
                <Sparkles className="size-3" />
                New version
              </Badge>
              <span className="text-2xs text-muted-foreground">Installed: {snapshot.version}</span>
              {info.ready ? <Badge variant="success">Downloaded</Badge> : null}
            </div>
            {info.notes ? (
              <div className="max-h-48 overflow-y-auto whitespace-pre-line rounded-lg border border-border/70 bg-[hsl(var(--background))] p-3 text-xs leading-relaxed text-muted-foreground scrollbar-slim">
                {info.notes}
              </div>
            ) : (
              <p className="text-2xs text-muted-foreground">This release did not include notes.</p>
            )}
            {info.downloading || (downloading && info.progress > 0) ? (
              <div>
                <Progress value={info.progress} />
                <p className="mt-1 text-2xs text-muted-foreground">
                  Downloading · {Math.round(info.progress)}%
                </p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {!info.ready ? (
                <Button size="sm" onClick={() => void download()} loading={downloading}>
                  <Download />
                  Download update
                </Button>
              ) : (
                <Button size="sm" onClick={() => setConfirmOpen(true)}>
                  <RotateCw />
                  Restart and install
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => void check()} loading={checking}>
                Check again
              </Button>
            </div>
          </div>
        </SettingsSection>
      ) : null}

      <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" />
        <span>
          Update packages are verified against a public key embedded in SeekPlay. The private
          signing key is held only in the release workflow and never ships with the application. If
          verification fails, the update is rejected.
        </span>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-card/50 p-4 text-2xs leading-relaxed text-muted-foreground">
        <Download className="mt-0.5 size-3.5 shrink-0" />
        <span>
          {isDesktop
            ? "Installing an update closes SeekPlay briefly and restarts it. Active rooms are disconnected; local playback resumes from the saved position."
            : "Update installation is handled by the Windows desktop build. The browser preview only demonstrates the update flow."}
        </span>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Restart and install?</DialogTitle>
            <DialogDescription>
              SeekPlay will close, install {info.version ?? "the update"}, and reopen. Anyone
              connected to your room will be disconnected and can rejoin afterward.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmOpen(false)}
              disabled={installing}
            >
              Not now
            </Button>
            <Button size="sm" onClick={() => void install()} loading={installing}>
              <RotateCw />
              Restart and install
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

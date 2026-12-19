import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { FolderOpen, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SettingRow } from "@/components/shared/layout-bits";
import { useAppStore } from "@/store/app";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { SettingsSection, SettingDivider, SettingFootnote } from "./shared";

export function ChatSettings() {
  const settings = useAppStore((state) => state.snapshot.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const chat = settings.chat;

  const chooseFolder = async () => {
    if (!isDesktop) {
      toast.info("Download folders can be chosen in the desktop app");
      return;
    }
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected !== "string") return;
    updateSettings((draft) => {
      draft.chat.downloadDir = selected;
    });
  };

  return (
    <div className="space-y-5">
      <SettingsSection
        title="Messages"
        description="Composer and notification behaviour inside watch rooms."
      >
        <SettingRow
          title="Enter sends the message"
          description={
            isMobilePlatform
              ? "Turn off to send only with the send button."
              : "Turn off to require Ctrl+Enter; Shift+Enter always adds a line."
          }
        >
          <Switch
            checked={chat.enterToSend}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.chat.enterToSend = value;
              })
            }
          />
        </SettingRow>
        {!isMobilePlatform ? (
          <>
            <SettingDivider />
            <SettingRow
              title="Notify me about new messages"
              description="Show a desktop notification when SeekPlay is not focused."
            >
              <Switch
                checked={chat.notifyMessages}
                onCheckedChange={(value) =>
                  updateSettings((draft) => {
                    draft.chat.notifyMessages = value;
                  })
                }
              />
            </SettingRow>
          </>
        ) : null}
        <SettingDivider />
        <SettingRow
          title="Compact messages"
          description="Tighter spacing in the chat list. Useful on smaller screens."
        >
          <Switch
            checked={chat.compact}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.chat.compact = value;
              })
            }
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        title="Images"
        description="Photos sent in chat stay in the conversation and can be opened full size."
      >
        <SettingRow
          title="Show image previews"
          description="Load thumbnails inline. Turn off to show filenames only."
        >
          <Switch
            checked={chat.showImagePreviews}
            onCheckedChange={(value) =>
              updateSettings((draft) => {
                draft.chat.showImagePreviews = value;
              })
            }
          />
        </SettingRow>
        <SettingFootnote>
          Images are transferred directly between peers. Animated GIFs play only when the format is
          supported by the system image decoder; no script or executable content is rendered.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="GIF search"
        description="Find and share animated GIFs from GIPHY in any room that allows images."
      >
        <SettingRow
          className="flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:gap-6"
          title="GIPHY API key"
          description={
            isMobilePlatform
              ? "Required by GIPHY. Stored only in SeekPlay's settings on this device."
              : "Required by GIPHY. Stored only in SeekPlay's settings on this PC."
          }
        >
          <Input
            type="password"
            value={chat.gifApiKey}
            onChange={(event) =>
              updateSettings((draft) => {
                draft.chat.gifApiKey = event.target.value.trim();
              })
            }
            placeholder="Paste your API key"
            aria-label="GIPHY API key"
            autoComplete="off"
            spellCheck={false}
            className="h-8 w-56 text-xs mobile:w-full"
          />
        </SettingRow>
        <div className="pt-1">
          <Button
            variant="outline"
            size="xs"
            className="mobile:min-h-10"
            onClick={() => void api.openUrl("https://developers.giphy.com/dashboard/")}
          >
            Get a key from GIPHY
          </Button>
        </div>
        <SettingFootnote>
          Your key is used only for searches. A selected GIF is downloaded and transferred directly
          to room members, who do not need GIPHY accounts or API keys.
        </SettingFootnote>
      </SettingsSection>

      <SettingsSection
        title="Files"
        description="Documents and archives are offered to each recipient, never saved silently."
      >
        <SettingRow
          title="Maximum attachment size"
          description="Default limit for new rooms. Hosts can lower or raise it per room."
        >
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={1}
              max={4096}
              value={chat.maxFileMb}
              onChange={(event) =>
                updateSettings((draft) => {
                  draft.chat.maxFileMb = Math.max(
                    1,
                    Math.min(4096, Number(event.target.value) || 1),
                  );
                })
              }
              className="h-8 w-20 text-center text-xs mobile:w-24"
            />
            <span className="text-xs text-muted-foreground">MB</span>
          </div>
        </SettingRow>
        {!isMobilePlatform ? (
          <>
        <SettingDivider />
        <div className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">Download folder</p>
              <p className="mt-0.5 break-all text-xs text-muted-foreground">
                {chat.downloadDir ?? "System Downloads folder"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {chat.downloadDir ? (
                <>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => void api.openPath(chat.downloadDir ?? "")}
                  >
                    <FolderOpen />
                    Open
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Use system downloads folder"
                    onClick={() =>
                      updateSettings((draft) => {
                        draft.chat.downloadDir = null;
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                </>
              ) : !isMobilePlatform ? (
                <Button variant="secondary" size="xs" onClick={() => void chooseFolder()}>
                  <FolderOpen />
                  Choose folder
                </Button>
              ) : null}
            </div>
          </div>
          <p className="mt-2 text-2xs text-muted-foreground">
            Received files are written here with their original name. If a file with the same name
            exists, SeekPlay appends a number instead of overwriting it.
          </p>
        </div>
          </>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title="Emoji"
        description="The composer uses a standard Unicode emoji picker with search and categories."
      >
        <SettingFootnote>
          Recently used emojis are kept on this device by the picker. Emojis are sent as plain
          Unicode text, so they remain readable outside SeekPlay and never depend on an image
          service.
        </SettingFootnote>
      </SettingsSection>
    </div>
  );
}

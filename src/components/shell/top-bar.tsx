import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Check,
  Keyboard,
  LogOut,
  Menu,
  MoreVertical,
  Plus,
  Search,
  Settings2,
  Ticket,
  Info,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn, formatRelativeTime } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { isDesktop, isMobilePlatform } from "@/services/bridge";

export function TopBar({
  onSearch,
  onShortcuts,
  onAbout,
  onMenu,
}: {
  onSearch: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  onMenu?: () => void;
}) {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const [notificationsRead, setNotificationsRead] = useState(false);

  const online = snapshot.network.onlinePeers;
  const lan = snapshot.network.lanActive;
  const activities = useMemo(() => snapshot.activity.slice(0, 6), [snapshot.activity]);
  const unread = !notificationsRead && activities.length > 0;

  return (
    <header className="relative z-10 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background px-4 mobile:h-14 mobile:gap-1 mobile:px-2">
      {isMobilePlatform && onMenu ? (
        <Button variant="ghost" size="icon-sm" onClick={onMenu} aria-label="Open navigation">
          <Menu />
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2 mobile:gap-0.5">
        <Tooltip content="Search or jump to" shortcut="Ctrl K">
          <Button variant="ghost" size="icon-sm" onClick={onSearch} aria-label="Search">
            <Search />
          </Button>
        </Tooltip>

        <Tooltip content={lan ? "Network diagnostics" : "Networking is offline"} shortcut="D">
          <button
            onClick={() => navigate("/diagnostics")}
            aria-label={lan ? `Network: ${online} devices online` : "Network is offline"}
            className={cn(
              "hidden h-8 items-center gap-2 rounded-md border border-border px-2.5 text-xs transition-colors hover:border-input hover:bg-elevated sm:flex mobile:h-10",
              lan ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <StatusDot
              status={lan && online > 0 ? "online" : lan ? "connecting" : "offline"}
              pulse={online > 0}
            />
            <span className="hidden md:inline">
              {lan
                ? online > 0
                  ? `${online} ${online === 1 ? "peer" : "peers"}`
                  : "LAN active"
                : "Offline"}
            </span>
            {lan ? (
              <Wifi className="size-3 text-muted-foreground" />
            ) : (
              <WifiOff className="size-3 text-muted-foreground" />
            )}
          </button>
        </Tooltip>

        <DropdownMenu
          onOpenChange={(open) => open && activities.length > 0 && setNotificationsRead(true)}
        >
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="relative" aria-label="Notifications">
              <Bell />
              {unread ? (
                <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-accent-strong ring-2 ring-card" />
              ) : null}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[min(320px,calc(100vw-16px))] p-0">
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
              <span className="text-xs font-semibold text-foreground">Notifications</span>
              <span className="text-2xs text-muted-foreground">{activities.length} recent</span>
            </div>
            <div className="max-h-[320px] overflow-y-auto scrollbar-slim">
              {activities.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                  Nothing yet. Room and network events appear here.
                </p>
              ) : (
                activities.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      if (item.kind === "room") navigate("/rooms");
                      else if (item.kind === "transfer") navigate("/transfers");
                      else if (item.kind === "friend") navigate("/friends");
                      else navigate("/activity");
                    }}
                    className="flex w-full items-start gap-2.5 border-b border-border/50 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-elevated/60"
                  >
                    <span
                      className={cn(
                        "mt-1.5 size-1.5 shrink-0 rounded-full",
                        item.kind === "error"
                          ? "bg-danger"
                          : item.kind === "transfer"
                            ? "bg-success"
                            : "bg-accent",
                      )}
                    />
                    <span className="min-w-0">
                      <span className="block text-xs text-foreground">{item.text}</span>
                      <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                        {item.detail ?? "SeekPlay"} · {formatRelativeTime(item.at)}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
            <div className="border-t border-border p-1">
              <DropdownMenuItem
                onSelect={() => navigate("/activity")}
                className="justify-center text-xs"
              >
                <Check className="size-3.5" />
                View all activity
              </DropdownMenuItem>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Application menu">
              {isMobilePlatform ? <MoreVertical /> : <Menu />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => navigate("/rooms?action=create")}>
              <Plus />
              New room
              <span className="ml-auto text-2xs text-muted-foreground">N</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/rooms?action=join")}>
              <Ticket />
              Join with code
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {!isMobilePlatform ? (
              <DropdownMenuItem onSelect={onShortcuts}>
                <Keyboard />
                Keyboard shortcuts
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => navigate("/settings")}>
              <Settings2 />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onAbout}>
              <Info />
              About SeekPlay
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {isDesktop && !isMobilePlatform ? (
              <DropdownMenuItem
                destructive
                onSelect={() => {
                  void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
                    getCurrentWindow().close(),
                  );
                }}
              >
                <LogOut />
                Quit
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

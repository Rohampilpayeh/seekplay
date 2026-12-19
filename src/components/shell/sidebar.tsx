import { useEffect } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ChevronsLeft,
  ChevronsRight,
  Info,
  Keyboard,
  LockKeyhole,
  LogOut,
  MoreHorizontal,
  Settings2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Avatar } from "@/components/ui/avatar";
import { Tooltip } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { NAV_ITEMS, TOOL_ITEMS, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/app";
import { isDesktop, isMobilePlatform } from "@/services/bridge";
import { lockProfile } from "@/lib/profile";

function closeWindow() {
  if (isDesktop) {
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow().close(),
    );
  }
}

function NavEntry({
  item,
  collapsed,
  badge,
}: {
  item: NavItem;
  collapsed: boolean;
  badge?: boolean;
}) {
  const Icon = item.icon;
  const { pathname } = useLocation();
  const isActive =
    item.to === "/" ? pathname === "/" : pathname === item.to || pathname.startsWith(`${item.to}/`);

  return (
    <Tooltip content={item.label} shortcut={collapsed ? item.shortcut : undefined} side="right">
      <NavLink
        to={item.to}
        end={item.to === "/"}
        className={cn(
          "group relative flex items-center rounded-xl transition-colors",
          collapsed
            ? "mx-auto h-[50px] w-[76px] flex-col justify-center gap-1.5 px-1 text-[10px] leading-none short:h-8 short:gap-0"
            : "h-10 gap-3 px-3 text-xs short:h-8 mobile:h-11 mobile:text-sm",
          isActive
            ? "bg-sidebar-active font-medium text-sidebar-foreground"
            : "text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground",
        )}
        aria-label={item.label}
      >
        {isActive ? (
          <span className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-r bg-highlight" />
        ) : null}
        <Icon
          className={cn(
            "size-[18px] shrink-0",
            isActive ? "text-highlight" : "text-sidebar-muted group-hover:text-sidebar-foreground",
          )}
        />
        <span className={cn("max-w-full", collapsed ? "text-center leading-[1.1] short:hidden" : "truncate")}>
          {collapsed ? (item.shortLabel ?? item.label) : item.label}
        </span>
        {badge ? (
          <span
            className={cn(
              "absolute size-1.5 rounded-full bg-highlight",
              collapsed ? "right-3 top-2.5" : "right-3 top-1/2 -translate-y-1/2",
            )}
          />
        ) : null}
      </NavLink>
    </Tooltip>
  );
}

export function Sidebar({
  collapsed,
  onToggle,
  onShortcuts,
  onAbout,
  mobile = false,
  mobileOpen = false,
  onMobileClose,
}: {
  collapsed: boolean;
  onToggle: () => void;
  onShortcuts: () => void;
  onAbout: () => void;
  mobile?: boolean;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const compact = collapsed && !mobile;
  const snapshot = useAppStore((state) => state.snapshot);
  const settings = snapshot.settings;

  // Close the mobile drawer whenever the route changes (e.g. after tapping a nav item).
  useEffect(() => {
    if (mobile && mobileOpen) onMobileClose?.();
  }, [location.pathname]);
  const online = snapshot.network.onlinePeers;
  const lan = snapshot.network.lanActive;
  const transferring = snapshot.transfers.some((transfer) =>
    ["active", "awaiting_approval"].includes(transfer.state),
  );

  return (
    <aside
      className={cn(
        "relative z-20 flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 ease-out",
        mobile
          ? cn(
              "fixed inset-y-0 left-0 z-50 w-[264px] max-w-[85vw] shadow-2xl",
              mobileOpen ? "translate-x-0" : "-translate-x-full pointer-events-none",
            )
          : collapsed
            ? "w-[88px]"
            : "w-[228px]",
      )}
      aria-hidden={mobile && !mobileOpen ? true : undefined}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-sidebar-border/80 short:h-14",
          compact ? "justify-center px-2" : "px-4",
          mobile && "justify-between",
        )}
      >
        <NavLink to="/" className="no-drag rounded-md" aria-label="SeekPlay home">
          <Logo collapsed={compact} />
        </NavLink>
        {mobile ? (
          <button
            type="button"
            onClick={onMobileClose}
            className="flex size-10 items-center justify-center rounded-lg text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground"
            aria-label="Close navigation"
          >
            <X className="size-5" />
          </button>
        ) : null}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-1.5 py-3 no-scrollbar short:py-2" aria-label="Primary">
        <div className="space-y-1 short:space-y-0.5">
          {NAV_ITEMS.map((item) => (
            <NavEntry key={item.to} item={item} collapsed={compact} />
          ))}
        </div>
        <div
          className={cn("my-3 border-t border-sidebar-border/70 short:my-2", compact ? "mx-4" : "mx-2")}
        />
        <div className="space-y-1 short:space-y-0.5" aria-label="Tools">
          {TOOL_ITEMS.map((item) => (
            <NavEntry
              key={item.to}
              item={item}
              collapsed={compact}
              badge={
                (item.to === "/transfers" && transferring) ||
                (item.to === "/friends" && snapshot.pendingInvites.length > 0)
              }
            />
          ))}
        </div>
      </nav>

      <div className="shrink-0 space-y-1 border-t border-sidebar-border p-2 short:flex short:items-center short:justify-center short:gap-1 short:space-y-0 short:p-1.5">
        <Tooltip
          content={lan ? `${online} devices connected` : "Network listener is off"}
          side="right"
        >
          <NavLink
            to="/diagnostics"
            aria-label={lan ? `${online} devices connected` : "Network listener is off"}
            className={cn(
              "flex h-9 items-center gap-2 rounded-lg px-2 text-xs text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground",
              compact && "justify-center px-0",
            )}
          >
            {lan && online > 0 ? (
              <Wifi className="size-4 text-success" />
            ) : (
              <WifiOff className="size-4 text-sidebar-muted" />
            )}
            {!compact ? (
              <span className="truncate">
                {lan ? (online > 0 ? `${online} online` : "No devices nearby") : "Network off"}
              </span>
            ) : null}
          </NavLink>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="Open profile menu"
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-sidebar-hover",
                compact && "justify-center",
              )}
            >
              <Avatar
                name={settings.username || "You"}
                color={settings.avatar.color}
                src={settings.avatar.kind === "image" ? settings.avatar.value : null}
                size="sm"
                showPresence
                online
              />
              {!compact ? (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-sidebar-foreground">
                      {settings.username || "Set up profile"}
                    </span>
                    <span className="block truncate text-2xs text-sidebar-muted">This device</span>
                  </span>
                  <MoreHorizontal className="size-4 text-sidebar-muted" />
                </>
              ) : null}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="w-56">
            <DropdownMenuLabel>{settings.username || "Profile"}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => navigate("/settings/profile")}>
              <Settings2 /> Profile settings
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/settings/appearance")}>
              <Settings2 /> Appearance
            </DropdownMenuItem>
            {settings.account.pinHash ? (
              <DropdownMenuItem
                onSelect={() => {
                  lockProfile();
                  window.location.reload();
                }}
              >
                <LockKeyhole /> Lock profile
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={onShortcuts}>
              <Keyboard /> Keyboard shortcuts
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onAbout}>
              <Info /> About SeekPlay
            </DropdownMenuItem>
            {isDesktop && !isMobilePlatform ? (
              <DropdownMenuItem destructive onSelect={closeWindow}>
                <LogOut /> Quit SeekPlay
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>

        {mobile ? (
          <button
            onClick={onMobileClose}
            className="mx-auto flex h-9 w-full items-center justify-center gap-2 rounded-lg text-2xs text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground"
            aria-label="Close navigation"
          >
            Close
          </button>
        ) : (
          <button
            onClick={onToggle}
            className="mx-auto flex h-7 w-full items-center justify-center gap-2 rounded-lg text-2xs text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-3.5" />}
            {!collapsed ? "Collapse" : null}
          </button>
        )}
      </div>
    </aside>
  );
}

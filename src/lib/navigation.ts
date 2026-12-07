import {
  Activity,
  ArrowDownUp,
  Clapperboard,
  Compass,
  Home,
  LibraryBig,
  MessageSquare,
  Settings2,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  /** Keeps the collapsed rail readable without wrapping. */
  shortLabel?: string;
  icon: LucideIcon;
  shortcut: string;
  title: string;
}

/** The six destinations that make up the primary navigation rail. */
export const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Home", icon: Home, shortcut: "Ctrl+1", title: "Home" },
  {
    to: "/library",
    label: "Movie library",
    shortLabel: "Library",
    icon: LibraryBig,
    shortcut: "Ctrl+2",
    title: "Movie library",
  },
  {
    to: "/rooms",
    label: "Watch parties",
    shortLabel: "Parties",
    icon: Clapperboard,
    shortcut: "Ctrl+3",
    title: "Watch parties",
  },
  {
    to: "/activity",
    label: "Recent activity",
    shortLabel: "Activity",
    icon: Activity,
    shortcut: "Ctrl+4",
    title: "Recent activity",
  },
  { to: "/chat", label: "Chat", icon: MessageSquare, shortcut: "Ctrl+5", title: "Chat" },
  {
    to: "/settings",
    label: "Settings",
    icon: Settings2,
    shortcut: "Ctrl+6",
    title: "Settings",
  },
];

/** Secondary tooling, shown below a divider so the main rail stays quiet. */
export const TOOL_ITEMS: NavItem[] = [
  {
    to: "/discover",
    label: "Nearby devices",
    shortLabel: "Nearby",
    icon: Compass,
    shortcut: "Ctrl+7",
    title: "Nearby devices",
  },
  {
    to: "/transfers",
    label: "Transfers",
    icon: ArrowDownUp,
    shortcut: "Ctrl+8",
    title: "Transfers",
  },
  { to: "/friends", label: "Friends", icon: Users, shortcut: "Ctrl+0", title: "Friends" },
];

export const ALL_NAV_ITEMS: NavItem[] = [...NAV_ITEMS, ...TOOL_ITEMS];

export const PAGE_TITLES: Record<string, string> = {
  "/": "Home",
  "/discover": "Nearby devices",
  "/library": "Movie library",
  "/rooms": "Watch parties",
  "/chat": "Chat",
  "/transfers": "Transfers",
  "/friends": "Friends",
  "/activity": "Recent activity",
  "/diagnostics": "Network diagnostics",
  "/settings": "Settings",
};

export function titleForPath(pathname: string): string {
  if (pathname.startsWith("/rooms/")) return "Watch party";
  if (pathname.startsWith("/watch/")) return "Player";
  if (pathname.startsWith("/settings/")) return "Settings";
  return PAGE_TITLES[pathname] ?? "SeekPlay";
}

import { NavLink, useLocation } from "react-router-dom";
import { Clapperboard, Home, LibraryBig, Settings2, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/", label: "Home", icon: Home },
  { to: "/library", label: "Library", icon: LibraryBig },
  { to: "/rooms", label: "Parties", icon: Clapperboard },
  { to: "/friends", label: "Friends", icon: Users },
  { to: "/settings", label: "Settings", icon: Settings2 },
];

/** Thumb-reachable primary navigation for phones. */
export function MobileTabBar() {
  const { pathname } = useLocation();

  return (
    <nav
      aria-label="Primary"
      className="flex h-[56px] shrink-0 items-stretch border-t border-border/80 bg-background/95"
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active =
          tab.to === "/" ? pathname === "/" : pathname === tab.to || pathname.startsWith(`${tab.to}/`);
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.to === "/"}
            className={cn(
              "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors",
              active ? "text-accent-strong" : "text-muted-foreground",
            )}
            aria-current={active ? "page" : undefined}
          >
            {active ? (
              <span className="absolute inset-x-4 top-0 h-0.5 rounded-b bg-accent-strong" />
            ) : null}
            <Icon className={cn("size-5", active ? "text-accent-strong" : "text-muted-foreground")} />
            <span className="truncate px-1">{tab.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

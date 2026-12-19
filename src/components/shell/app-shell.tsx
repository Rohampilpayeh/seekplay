import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Toaster, toast } from "sonner";
import { Sidebar } from "@/components/shell/sidebar";
import { TopBar } from "@/components/shell/top-bar";
import { MobileTabBar } from "@/components/shell/mobile-tab-bar";
import { CommandPalette } from "@/components/shell/command-palette";
import { AboutDialog, ShortcutsDialog } from "@/components/shell/about-dialogs";
import { LogoMark } from "@/components/brand/logo";
import { ProfileLock } from "@/components/auth/profile-lock";
import { ErrorBoundary } from "@/components/shared/error-boundary";
import { Onboarding } from "@/features/onboarding/onboarding";
import { useAppearance } from "@/hooks/use-appearance";
import { useAppStore } from "@/store/app";
import { ALL_NAV_ITEMS } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { isProfileUnlocked } from "@/lib/profile";
import { api, isMobilePlatform } from "@/services/bridge";

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const ready = useAppStore((state) => state.ready);
  const error = useAppStore((state) => state.error);
  const settings = useAppStore((state) => state.snapshot.settings);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const flushSettings = useAppStore((state) => state.flushSettings);
  const initialize = useAppStore((state) => state.initialize);
  const preview = useAppStore((state) => state.preview);
  const { resolved: theme } = useAppearance();
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [profileUnlocked, setProfileUnlocked] = useState(() => isProfileUnlocked());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const autoChecked = useRef(false);

  const collapsed = settings.appearance.sidebarCollapsed;
  // A room and the player get the whole phone screen; their own headers cover leaving and chat.
  const immersiveMobile =
    isMobilePlatform &&
    (/^\/rooms\/[^/]+\/?$/.test(location.pathname) || /^\/watch\/[^/]+\/?$/.test(location.pathname));

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  // The thumb bar is hidden while a field has focus so the keyboard never fights it for space.
  useEffect(() => {
    if (!isMobilePlatform) return;
    const isField = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.matches("input, textarea, select") || target.isContentEditable);
    const onFocus = (event: FocusEvent) => setTyping(isField(event.target));
    const onBlur = () => setTyping(false);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
    };
  }, []);

  useEffect(() => {
    if (!settings.onboarded) return;
    setProfileUnlocked(isProfileUnlocked());
  }, [settings.account.pinHash, settings.onboarded]);

  // The automatic-check switch is only useful if it actually checks. Errors stay silent here:
  // the updater host may not have a signed release yet and that is not a problem to interrupt for.
  useEffect(() => {
    if (autoChecked.current) return;
    if (!settings.onboarded || !settings.updates.autoCheck) return;
    if (settings.account.pinHash && !profileUnlocked) return;
    const last = settings.updates.lastChecked ? Date.parse(settings.updates.lastChecked) : 0;
    autoChecked.current = true;
    if (Number.isFinite(last) && Date.now() - last < 6 * 60 * 60 * 1000) return;
    void api
      .checkUpdate(settings.updates.channel)
      .then((info) => {
        updateSettings((draft) => {
          draft.updates.lastChecked = new Date().toISOString();
        });
        if (info.available) {
          toast.success(`SeekPlay ${info.version} is available`, {
            description: "Open Settings → Updates when you are ready to install it.",
          });
        }
      })
      .catch(() => undefined);
  }, [
    profileUnlocked,
    settings.account.pinHash,
    settings.onboarded,
    settings.updates.autoCheck,
    settings.updates.channel,
    settings.updates.lastChecked,
    updateSettings,
  ]);

  useEffect(() => {
    const flush = () => flushSettings();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flushSettings]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
        return;
      }
      if (modifier && event.key.toLowerCase() === "b") {
        event.preventDefault();
        updateSettings((draft) => {
          draft.appearance.sidebarCollapsed = !draft.appearance.sidebarCollapsed;
        });
        return;
      }
      if (modifier && event.key === ",") {
        event.preventDefault();
        navigate("/settings");
        return;
      }
      if (!typing && event.key === "?" && !modifier) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (!typing && !modifier && event.key.toLowerCase() === "n") {
        event.preventDefault();
        navigate("/rooms?action=create");
        return;
      }
      if (modifier && /^[0-9]$/.test(event.key)) {
        event.preventDefault();
        const item = ALL_NAV_ITEMS.find((entry) => entry.shortcut === `Ctrl+${event.key}`);
        if (item) navigate(item.to);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, updateSettings]);

  if (!ready) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-background">
        <span className="text-accent">
          <LogoMark className="size-10" />
        </span>
        <p className="text-sm text-muted-foreground">Starting SeekPlay…</p>
      </div>
    );
  }

  if (!settings.onboarded) {
    return <Onboarding />;
  }

  if (settings.account.pinHash && !profileUnlocked) {
    return <ProfileLock onUnlock={() => setProfileUnlocked(true)} />;
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <LogoMark className="size-10 text-muted-foreground" />
        <h1 className="text-md font-semibold">SeekPlay could not start its local service</h1>
        <p className="max-w-md text-sm text-muted-foreground">{error}</p>
        <div className="mt-2 flex gap-2">
          <Button onClick={() => void initialize()}>Retry</Button>
          <Button variant="ghost" onClick={() => navigate("/settings")}>
            Open settings
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh min-h-0 w-full overflow-hidden bg-background">
      {isMobilePlatform && mobileNavOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-40 bg-overlay/50 backdrop-blur-[1px]"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}
      <Sidebar
        collapsed={collapsed}
        mobile={isMobilePlatform}
        mobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
        onToggle={() =>
          updateSettings((draft) => {
            draft.appearance.sidebarCollapsed = !draft.appearance.sidebarCollapsed;
          })
        }
        onShortcuts={() => setShortcutsOpen(true)}
        onAbout={() => setAboutOpen(true)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {!immersiveMobile ? (
          <TopBar
            onSearch={() => setSearchOpen(true)}
            onShortcuts={() => setShortcutsOpen(true)}
            onAbout={() => setAboutOpen(true)}
            onMenu={() => setMobileNavOpen(true)}
          />
        ) : null}
        {preview ? (
          <div className="flex h-7 shrink-0 items-center justify-center gap-2 border-b border-warning/20 bg-warning/10 text-2xs text-warning">
            Preview mode — native services are not connected. Networking and files are simulated in
            the browser.
          </div>
        ) : null}
        <main id="main-content" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-hidden outline-none">
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
        {isMobilePlatform && !typing && !immersiveMobile ? <MobileTabBar /> : null}
      </div>
      <CommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onShortcuts={() => setShortcutsOpen(true)}
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <Toaster
        theme={theme}
        position={isMobilePlatform ? "bottom-center" : "bottom-right"}
        offset={16}
        mobileOffset={{ bottom: immersiveMobile ? 16 : 72, left: 12, right: 12 }}
        toastOptions={{
          classNames: {
            toast: "!bg-elevated !border-border !text-foreground !shadow-pop !rounded-lg",
            description: "!text-muted-foreground",
            actionButton: "!bg-accent-strong !text-accent-foreground",
          },
        }}
      />
    </div>
  );
}

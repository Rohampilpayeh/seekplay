import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Clapperboard,
  LibraryBig,
  Plus,
  Radar,
  Search,
  Ticket,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PageContainer } from "@/components/shared/page";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { api, isMobilePlatform } from "@/services/bridge";
import { useAppStore } from "@/store/app";
import { FeaturedPanel, MovieGrid, RoomRows, SectionTitle } from "./dashboard-panels";

export function DashboardPage() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const apply = useAppStore((state) => state.apply);
  const [term, setTerm] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [requested, setRequested] = useState<string[]>([]);

  const rooms = useMemo(
    () =>
      [...snapshot.rooms].sort(
        (a, b) =>
          Number(b.connected) - Number(a.connected) ||
          b.playback.updatedAt.localeCompare(a.playback.updatedAt),
      ),
    [snapshot.rooms],
  );
  const activeRooms = rooms.filter((room) => room.connected).slice(0, 4);
  const recentRooms = rooms.slice(0, 3);
  const recentMovies = useMemo(() => {
    const watched = snapshot.library
      .filter((item) => item.lastPlayedAt && !item.finished)
      .sort((a, b) => (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? ""));
    const source =
      watched.length > 0
        ? watched
        : [...snapshot.library].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    return source.slice(0, 4);
  }, [snapshot.library]);
  const featured = recentMovies[0] ?? null;
  const nearby = snapshot.peers
    .filter(
      (peer) =>
        !peer.friend &&
        !peer.blocked &&
        peer.id !== snapshot.identity.peerId &&
        Boolean(peer.address && peer.port),
    )
    .sort((a, b) => Number(b.online) - Number(a.online))
    .slice(0, 4);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const value = term.trim();
    navigate(value ? `/library?q=${encodeURIComponent(value)}` : "/library");
  };

  const addFriend = async (peerId: string, username: string) => {
    setAdding(peerId);
    try {
      apply(await api.addFriend(peerId));
      setRequested((current) => (current.includes(peerId) ? current : [...current, peerId]));
      toast.success(`Friend request sent to ${username}`);
    } catch (error) {
      toast.error("Friend request not sent", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setAdding(null);
    }
  };

  return (
    <PageContainer className="pb-8">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground">Home</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Your movies, watch parties and friends.
          </p>
        </div>
        <Button onClick={() => navigate("/rooms?action=create")}>
          <Plus /> New watch party
        </Button>
      </header>

      <form onSubmit={submitSearch} className="relative mb-5 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search your movie library"
            aria-label="Search your movie library"
            className="h-11 w-full rounded-xl border border-border/80 bg-card pl-10 pr-3 text-sm text-foreground placeholder:text-muted-foreground/75 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15"
          />
        </div>
        <Button type="submit" variant="secondary" className="h-11 px-5">
          Search
        </Button>
      </form>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          <FeaturedPanel
            item={featured}
            onPlay={() => featured && navigate(`/watch/${featured.id}`)}
            onParty={() =>
              navigate(
                featured
                  ? `/rooms?action=create&media=${encodeURIComponent(featured.id)}`
                  : "/rooms?action=create",
              )
            }
            onAddFolder={() => navigate("/library")}
          />

          <div className="grid gap-3 sm:grid-cols-3">
            <QuickLink
              icon={<LibraryBig />}
              label="Movie library"
              detail={`${snapshot.library.length} ${snapshot.library.length === 1 ? "movie" : "movies"}`}
              onClick={() => navigate("/library")}
            />
            <QuickLink
              icon={<Ticket />}
              label="Join with code"
              detail="Enter a party invite"
              onClick={() => navigate("/rooms?action=join")}
            />
            <QuickLink
              icon={<Radar />}
              label="Nearby devices"
              detail={`${snapshot.network.onlinePeers} online`}
              onClick={() => navigate("/discover")}
            />
          </div>

          <section className="overflow-hidden rounded-2xl border border-border/80 bg-card">
            <SectionTitle
              title={
                snapshot.library.some((item) => item.lastPlayedAt && !item.finished)
                  ? "Recently watched"
                  : "Recently added"
              }
              actionLabel="View library"
              onAction={() => navigate("/library")}
            />
            {recentMovies.length > 0 ? (
              <MovieGrid items={recentMovies} onOpen={(id) => navigate(`/watch/${id}`)} />
            ) : (
              <div className="flex items-center justify-between gap-3 border-t border-border/70 px-4 py-4">
                <p className="text-xs text-muted-foreground">No movies in your library yet.</p>
                <Button variant="secondary" size="xs" onClick={() => navigate("/library")}>
                  {isMobilePlatform ? "Add videos" : "Add a folder"}
                </Button>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-border/80 bg-card">
            <SectionTitle
              title="Recently joined rooms"
              actionLabel="All parties"
              onAction={() => navigate("/rooms")}
            />
            {recentRooms.length > 0 ? (
              <RoomRows rooms={recentRooms} onOpen={(id) => navigate(`/rooms/${id}`)} />
            ) : (
              <p className="border-t border-border/70 px-4 py-4 text-xs text-muted-foreground">
                Parties you create or join will appear here.
              </p>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-5">
          <section className="overflow-hidden rounded-2xl border border-border/80 bg-card">
            <SectionTitle
              title="Active watch parties"
              actionLabel="View all"
              onAction={() => navigate("/rooms")}
            />
            {activeRooms.length > 0 ? (
              <RoomRows rooms={activeRooms} onOpen={(id) => navigate(`/rooms/${id}`)} />
            ) : (
              <div className="border-t border-border/70 p-4">
                <p className="text-xs text-muted-foreground">No parties are running right now.</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() => navigate("/rooms?action=create")}
                >
                  <Clapperboard /> Start a party
                </Button>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-border/80 bg-card">
            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-accent-strong" />
                <h2 className="text-sm font-semibold tracking-[-0.01em]">Friends nearby</h2>
              </div>
              <Button variant="ghost" size="xs" onClick={() => navigate("/friends")}>
                View all <ArrowRight />
              </Button>
            </div>
            <div className="border-t border-border/70">
              {nearby.length > 0 ? (
                <div className="divide-y divide-border/60">
                  {nearby.map((peer) => {
                    const pending = Boolean(peer.requestPending) || requested.includes(peer.id);
                    return (
                      <div key={peer.id} className="flex items-center gap-2.5 px-4 py-3">
                        <Avatar
                          name={peer.username}
                          color={peer.avatarColor}
                          src={peer.avatarData}
                          size="sm"
                          showPresence
                          online
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{peer.username}</p>
                          <p className="truncate text-2xs text-muted-foreground">
                            {peer.deviceName}
                          </p>
                        </div>
                        <Button
                          variant={pending ? "ghost" : "secondary"}
                          size="xs"
                          disabled={pending}
                          loading={adding === peer.id}
                          onClick={() => void addFriend(peer.id, peer.username)}
                          aria-label={
                            pending
                              ? `Request pending for ${peer.username}`
                              : `Add ${peer.username} as a friend`
                          }
                        >
                          {pending ? <Check /> : <UserPlus />}
                          {pending ? "Pending" : "Add"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4">
                  <p className="text-xs text-muted-foreground">
                    {snapshot.network.lanActive
                      ? "No new devices are connected on this network."
                      : "Turn on local discovery to find friends."}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-3"
                    onClick={() => navigate("/discover")}
                  >
                    <Radar /> Find devices
                  </Button>
                </div>
              )}
              {snapshot.pendingInvites.length > 0 ? (
                <button
                  onClick={() => navigate("/friends")}
                  className="flex w-full items-center justify-between border-t border-border/70 bg-accent-soft/45 px-4 py-2.5 text-xs text-accent-strong hover:bg-accent-soft/65"
                >
                  {snapshot.pendingInvites.length} friend{" "}
                  {snapshot.pendingInvites.length === 1 ? "request" : "requests"}
                  <Badge variant="accent">Review</Badge>
                </button>
              ) : null}
            </div>
          </section>
        </aside>
      </div>
    </PageContainer>
  );
}

function QuickLink({
  icon,
  label,
  detail,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-3 text-left transition-colors hover:border-accent/35 hover:bg-elevated/35"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-accent-strong [&_svg]:size-4">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-medium">{label}</span>
        <span className="mt-0.5 block truncate text-2xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

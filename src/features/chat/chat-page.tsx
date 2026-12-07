import { useNavigate } from "react-router-dom";
import { ArrowRight, Clapperboard, MessageSquare, Plus, Ticket } from "lucide-react";
import { PageContainer } from "@/components/shared/page";
import { PageHeader } from "@/components/shared/layout-bits";
import { Avatar } from "@/components/ui/avatar";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/app";
import { formatRelativeTime } from "@/lib/utils";

export function ChatPage() {
  const navigate = useNavigate();
  const snapshot = useAppStore((state) => state.snapshot);
  const rooms = [...snapshot.rooms].sort((a, b) =>
    a.playback.updatedAt < b.playback.updatedAt ? 1 : -1,
  );

  return (
    <PageContainer>
      <PageHeader
        title="Chat"
        description="Every watch party has its own conversation. Messages stay on your devices and are stored per room."
        actions={
          <Button size="sm" onClick={() => navigate("/rooms?action=create")}>
            <Plus />
            New watch party
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-panel">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="size-4 text-accent-strong" />
              <h2 className="text-sm font-semibold text-foreground">Conversations</h2>
            </div>
            <Badge variant="outline">{rooms.length} rooms</Badge>
          </div>

          {rooms.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={MessageSquare}
                title="No conversations yet"
                description="Chat opens inside a watch party. Create one or join with a code to start talking."
                action={
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => navigate("/rooms?action=create")}>
                      <Plus />
                      Create a party
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate("/rooms?action=join")}
                    >
                      <Ticket />
                      Join with code
                    </Button>
                  </div>
                }
                compact
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {rooms.map((room) => (
                <button
                  key={room.id}
                  onClick={() => navigate(`/rooms/${room.id}`)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated/50"
                >
                  <span className="relative flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                    <Clapperboard className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-foreground">
                        {room.name}
                      </span>
                      {room.connected ? (
                        <Badge variant="success">Live</Badge>
                      ) : (
                        <Badge variant="outline">Ended</Badge>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-2xs text-muted-foreground">
                      {room.media ? room.media.title : "No film selected"} ·{" "}
                      {formatRelativeTime(room.playback.updatedAt)}
                    </span>
                  </span>
                  <span className="hidden -space-x-1.5 sm:flex">
                    {room.participants.slice(0, 3).map((participant) => (
                      <Avatar
                        key={participant.peerId}
                        name={participant.username}
                        color={participant.avatarColor}
                        src={participant.avatarData}
                        size="xs"
                        className="ring-2 ring-card"
                      />
                    ))}
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="rounded-xl border border-border bg-card p-4 shadow-panel">
          <h2 className="text-sm font-semibold text-foreground">How chat works</h2>
          <ul className="mt-3 space-y-3 text-xs leading-relaxed text-muted-foreground">
            <li className="flex gap-2.5">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              Messages are scoped to the watch party you are in.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              The host keeps the message order; reconnecting guests catch up automatically.
            </li>
            <li className="flex gap-2.5">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              Images and files travel directly between devices, never through a central server.
            </li>
          </ul>
          <Button
            variant="secondary"
            size="sm"
            className="mt-4 w-full"
            onClick={() => navigate("/rooms")}
          >
            Browse watch parties
            <ArrowRight />
          </Button>
        </aside>
      </div>
    </PageContainer>
  );
}

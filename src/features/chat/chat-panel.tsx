import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import EmojiPicker, { Theme, type EmojiClickData } from "emoji-picker-react";
import { toast } from "sonner";
import {
  ArrowDown,
  Check,
  Copy,
  Download,
  ExternalLink,
  File as FileIcon,
  Image as ImageIcon,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Badge, Progress, Spinner } from "@/components/ui/primitives";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { useAppStore, useRoomMessages } from "@/store/app";
import { api, isDesktop, isMobilePlatform } from "@/services/bridge";
import { baseName, cn, formatBytes } from "@/lib/utils";
import type { Attachment, ChatMessage, Room, Transfer } from "@/types";
import { GifPicker } from "./gif-picker";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎬"];

interface PendingAttachment {
  path: string;
  name: string;
  mime: string;
  size: number | null;
  preview: string | null;
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif"];
const FILE_EXTENSIONS = [
  "zip",
  "rar",
  "7z",
  "pdf",
  "txt",
  "md",
  "srt",
  "vtt",
  "ass",
  "json",
  "csv",
  "doc",
  "docx",
  "xlsx",
];

function mimeFor(name: string): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (IMAGE_EXTENSIONS.includes(extension))
    return `image/${extension === "jpg" ? "jpeg" : extension}`;
  if (extension === "mp4") return "video/mp4";
  if (extension === "mkv") return "video/x-matroska";
  if (extension === "mp3") return "audio/mpeg";
  if (extension === "pdf") return "application/pdf";
  if (extension === "zip") return "application/zip";
  return "application/octet-stream";
}

export function ChatPanel({ room, onClose }: { room: Room; onClose: () => void }) {
  const snapshot = useAppStore((state) => state.snapshot);
  const messages = useRoomMessages(room.id);
  const sendMessage = useAppStore((state) => state.sendMessage);
  const me = snapshot.identity.peerId;
  const meParticipant = room.participants.find((participant) => participant.peerId === me);
  const isHost = meParticipant?.role === "host";
  const canSendText = isHost || room.permissions.guestsCanChat;
  const canSendImages = isHost || room.permissions.guestsCanShareImages;
  const canSendFiles = isHost || room.permissions.guestsCanShareFiles;

  const [text, setText] = useState("");
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shouldStick = useRef(true);
  const dragCounter = useRef(0);

  const filtered = useMemo(() => {
    if (!search.trim()) return messages;
    const term = search.trim().toLowerCase();
    return messages.filter((message) =>
      `${message.text} ${message.senderName} ${message.attachments.map((attachment) => attachment.name).join(" ")}`
        .toLowerCase()
        .includes(term),
    );
  }, [messages, search]);

  useEffect(() => {
    if (shouldStick.current) {
      requestAnimationFrame(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
      });
    } else if (messages.length > 0) {
      setShowJump(true);
    }
  }, [messages]);

  useEffect(() => {
    const handleFocus = () => composerRef.current?.focus();
    window.addEventListener("seekplay:focus-composer", handleFocus);
    return () => window.removeEventListener("seekplay:focus-composer", handleFocus);
  }, []);

  useEffect(() => {
    const handleToggleSearch = () =>
      setSearchOpen((value) => {
        if (value) setSearch("");
        return !value;
      });
    window.addEventListener("seekplay:toggle-chat-search", handleToggleSearch);
    return () => window.removeEventListener("seekplay:toggle-chat-search", handleToggleSearch);
  }, []);

  const onScroll = () => {
    const list = listRef.current;
    if (!list) return;
    const distance = list.scrollHeight - list.scrollTop - list.clientHeight;
    shouldStick.current = distance < 80;
    if (shouldStick.current) setShowJump(false);
  };

  const addPaths = useCallback(async (paths: string[], fromClipboard = false) => {
    const additions: PendingAttachment[] = [];
    for (const path of paths) {
      const name = fromClipboard
        ? (path.split(/[\\/]/).pop() ?? "pasted-image.png")
        : baseName(path);
      const mime = mimeFor(name);
      let preview: string | null = null;
      if (mime.startsWith("image/")) {
        try {
          preview = await api.localUrl(path);
        } catch {
          preview = null;
        }
      }
      additions.push({ path, name, mime, size: null, preview });
    }
    setPending((current) => [...current, ...additions]);
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => {
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (event.payload.type === "enter") setDragging(true);
          if (event.payload.type === "leave") setDragging(false);
          if (event.payload.type === "drop") {
            setDragging(false);
            const paths = event.payload.paths.filter(
              (path) => !path.toLowerCase().endsWith(".exe"),
            );
            if (paths.length > 0) void addPaths(paths);
          }
        })
        .then((dispose) => {
          unlisten = dispose;
        });
    });
    return () => unlisten?.();
  }, [addPaths]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      )
        return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "l") {
        event.preventDefault();
        composerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handlePaste = async (event: React.ClipboardEvent) => {
    const items = Array.from(event.clipboardData.items).filter((item) =>
      item.type.startsWith("image/"),
    );
    if (items.length === 0) return;
    event.preventDefault();
    if (!canSendImages) {
      toast.error("Image sharing is disabled in this room");
      return;
    }
    try {
      for (const item of items) {
        const file = item.getAsFile();
        if (!file) continue;
        const buffer = await file.arrayBuffer();
        const base64 = arrayBufferToBase64(buffer);
        const path = await api.savePastedImage(file.name || "screenshot.png", base64);
        if (path) await addPaths([path], true);
      }
    } catch (error) {
      toast.error("Image could not be pasted", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const pickImages = async () => {
    if (!isDesktop) {
      toast.info("Attachments are available in the desktop app");
      return;
    }
    const result = await open({
      multiple: true,
      filters: [{ name: "Images", extensions: IMAGE_EXTENSIONS }],
    });
    if (!result) return;
    await addPaths(Array.isArray(result) ? result : [result]);
  };

  const pickFiles = async () => {
    if (!isDesktop) {
      toast.info("Attachments are available in the desktop app");
      return;
    }
    const result = await open({
      multiple: true,
      filters: [{ name: "Files", extensions: FILE_EXTENSIONS }],
    });
    if (!result) return;
    await addPaths(Array.isArray(result) ? result : [result]);
  };

  const submit = async () => {
    if (sending) return;
    const trimmed = text.trim();
    if (!trimmed && pending.length === 0) return;
    if (editing) {
      try {
        await api.editMessage(room.id, editing.id, trimmed);
        setEditing(null);
        setText("");
      } catch (error) {
        toast.error("Message was not edited", {
          description: error instanceof Error ? error.message : undefined,
        });
      }
      return;
    }
    setSending(true);
    try {
      await sendMessage(room.id, {
        text: trimmed,
        replyToId: replyTo?.id ?? null,
        attachments: pending.map((item) => ({ name: item.name, mime: item.mime, path: item.path })),
      });
      setText("");
      setPending([]);
      setReplyTo(null);
      shouldStick.current = true;
      setShowJump(false);
    } catch {
      /* store surfaces the failure */
    } finally {
      setSending(false);
    }
  };

  const startEdit = (message: ChatMessage) => {
    setEditing(message);
    setText(message.text);
    setPending([]);
    setReplyTo(null);
    composerRef.current?.focus();
  };

  const scrollToMessage = (id: string) => {
    const element = document.getElementById(`message-${id}`);
    if (!element) return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(id);
    window.setTimeout(() => setHighlightId(null), 1800);
  };

  const deleteMessage = async (message: ChatMessage) => {
    try {
      await api.deleteMessage(room.id, message.id);
    } catch (error) {
      toast.error("Message was not deleted", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-col bg-card">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/70 px-3 mobile:hidden">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <MessageSquare className="size-3.5 text-muted-foreground" />
          <span className="truncate text-xs font-medium">Room chat</span>
          <Badge variant="outline">{room.participants.length}</Badge>
        </div>
        <Tooltip content="Search messages">
          <button
            onClick={() => {
              setSearchOpen((value) => !value);
              if (searchOpen) setSearch("");
            }}
            className={cn(
              "flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground",
              searchOpen && "bg-elevated text-foreground",
            )}
            aria-label="Search messages"
          >
            <Search className="size-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="Hide chat" shortcut="C">
          <button
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
            aria-label="Hide chat"
          >
            <X className="size-3.5" />
          </button>
        </Tooltip>
      </div>

      {searchOpen ? (
        <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2 mobile:py-1.5">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <Input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search this conversation"
            className="h-7 border-0 bg-transparent px-0 text-xs shadow-none focus:ring-0 mobile:h-11 mobile:text-base"
            onKeyDown={(event) => event.key === "Escape" && (setSearchOpen(false), setSearch(""))}
          />
          {search ? (
            <span className="shrink-0 text-2xs text-muted-foreground">{filtered.length} found</span>
          ) : null}
          <button
            onClick={() => {
              setSearchOpen(false);
              setSearch("");
            }}
            className="flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
            aria-label="Close search"
          >
            <X className="size-3.5 mobile:size-4" />
          </button>
        </div>
      ) : null}

      <div
        ref={listRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-2 py-2 scrollbar-slim"
      >
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <MessageSquare className="size-5 text-muted-foreground/60" />
            <p className="text-xs font-medium">
              {search ? "No matching messages" : "No messages yet"}
            </p>
            <p className="max-w-[220px] text-2xs leading-relaxed text-muted-foreground">
              {search
                ? "Try a different word."
                : "Say hello. Messages are delivered directly to everyone in the room."}
            </p>
          </div>
        ) : (
          filtered.map((message, index) => {
            const previous = filtered[index - 1];
            const sameSender =
              previous && previous.senderId === message.senderId && previous.kind === message.kind;
            const closeInTime =
              previous &&
              Date.parse(message.createdAt) - Date.parse(previous.createdAt) < 5 * 60 * 1000;
            const grouped = sameSender && closeInTime;
            const showDate =
              !previous ||
              new Date(previous.createdAt).toDateString() !==
                new Date(message.createdAt).toDateString();
            return (
              <div key={message.id}>
                {showDate ? (
                  <div className="my-2 flex items-center gap-2 px-2">
                    <span className="h-px flex-1 bg-border/60" />
                    <span className="text-[10px] font-medium text-muted-foreground/70">
                      {new Date(message.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                    <span className="h-px flex-1 bg-border/60" />
                  </div>
                ) : null}
                {message.kind === "system" ? (
                  <div className="my-1.5 px-3 text-center">
                    <p className="text-[11px] leading-relaxed text-muted-foreground/80">
                      <span className="font-medium text-muted-foreground">
                        {message.senderName}
                      </span>{" "}
                      {message.text}
                    </p>
                  </div>
                ) : (
                  <MessageRow
                    message={message}
                    own={message.senderId === me}
                    avatarSrc={
                      message.senderId === me && snapshot.settings.avatar.kind === "image"
                        ? snapshot.settings.avatar.value
                        : (room.participants.find(
                            (participant) => participant.peerId === message.senderId,
                          )?.avatarData ??
                          snapshot.peers.find((peer) => peer.id === message.senderId)?.avatarData ??
                          snapshot.friends.find((friend) => friend.peerId === message.senderId)
                            ?.avatarData)
                    }
                    grouped={Boolean(grouped)}
                    highlighted={highlightId === message.id}
                    canEdit={message.senderId === me && !message.deleted}
                    canDelete={message.senderId === me}
                    replyTarget={
                      message.replyToId
                        ? (messages.find((entry) => entry.id === message.replyToId) ?? null)
                        : null
                    }
                    onReply={() => {
                      setReplyTo(message);
                      composerRef.current?.focus();
                    }}
                    onEdit={() => startEdit(message)}
                    onDelete={() => void deleteMessage(message)}
                    onScrollToMessage={scrollToMessage}
                    onReact={async (emoji) => {
                      try {
                        await api.toggleReaction(room.id, message.id, emoji);
                      } catch (error) {
                        toast.error("Reaction was not saved", {
                          description: error instanceof Error ? error.message : undefined,
                        });
                      }
                    }}
                    onViewImage={setViewing}
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {showJump ? (
        <button
          onClick={() => {
            const list = listRef.current;
            if (list) list.scrollTop = list.scrollHeight;
            shouldStick.current = true;
            setShowJump(false);
          }}
          className="absolute bottom-[104px] left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-elevated px-2.5 py-1 text-2xs text-foreground shadow-pop"
        >
          <ArrowDown className="size-3" />
          Latest messages
        </button>
      ) : null}

      <div
        className="shrink-0 border-t border-border/70 p-2"
        onDragEnter={(event) => {
          event.preventDefault();
          dragCounter.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => {
          dragCounter.current -= 1;
          if (dragCounter.current <= 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragCounter.current = 0;
          setDragging(false);
          const files = Array.from(event.dataTransfer.files);
          if (files.length > 0) toast.info("Drop files from your file manager in the desktop app");
        }}
      >
        {editing ? (
          <div className="mb-2 flex items-center justify-between rounded-md border border-accent/25 bg-accent/[0.06] px-2 py-1.5 text-2xs">
            <span className="flex items-center gap-1.5 text-accent">
              <Pencil className="size-3" /> Editing message
            </span>
            <button
              onClick={() => {
                setEditing(null);
                setText("");
              }}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Cancel edit"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : replyTo ? (
          <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-border bg-[hsl(var(--background))] px-2 py-1.5">
            <div className="min-w-0">
              <p className="text-2xs font-medium text-accent">Replying to {replyTo.senderName}</p>
              <p className="truncate text-2xs text-muted-foreground">
                {replyTo.text || replyTo.attachments[0]?.name || "Attachment"}
              </p>
            </div>
            <button
              onClick={() => setReplyTo(null)}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Cancel reply"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}

        {pending.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-2">
            {pending.map((item, index) => (
              <div
                key={`${item.path}-${index}`}
                className="group relative flex items-center gap-2 rounded-md border border-border bg-[hsl(var(--background))] p-1.5 pr-2"
              >
                {item.preview ? (
                  <img src={item.preview} alt="" className="size-9 rounded object-cover" />
                ) : (
                  <span className="flex size-9 items-center justify-center rounded bg-elevated text-muted-foreground">
                    <FileIcon className="size-4" />
                  </span>
                )}
                <span className="max-w-[130px]">
                  <span className="block truncate text-2xs font-medium">{item.name}</span>
                  <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">
                    {item.mime.split("/")[1] ?? "file"}
                  </span>
                </span>
                <button
                  onClick={() =>
                    setPending((current) => current.filter((_, index_) => index_ !== index))
                  }
                  className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-elevated text-muted-foreground ring-1 ring-border hover:text-foreground"
                  aria-label={`Remove ${item.name}`}
                >
                  <X className="size-2.5" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {!canSendText ? (
          <div className="rounded-md border border-border/70 bg-[hsl(var(--background))] px-3 py-2 text-center text-2xs text-muted-foreground">
            The host has turned off guest messages in this room.
          </div>
        ) : (
          <div
            className={cn(
              "rounded-lg border border-border bg-[hsl(var(--background))] transition-colors",
              composerFocused && "border-accent/45 ring-2 ring-accent/10",
            )}
          >
            <Textarea
              ref={composerRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onFocus={() => setComposerFocused(true)}
              onBlur={() => setComposerFocused(false)}
              onPaste={(event) => void handlePaste(event)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  snapshot.settings.chat.enterToSend
                ) {
                  event.preventDefault();
                  void submit();
                }
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void submit();
                }
              }}
              placeholder={editing ? "Edit message…" : "Message the room…"}
              className="max-h-[120px] min-h-[40px] resize-none border-0 bg-transparent px-2.5 py-2 text-xs shadow-none focus:ring-0 scrollbar-slim mobile:min-h-[44px] mobile:px-3 mobile:text-base"
              rows={1}
              disabled={sending}
            />
            <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    className="flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
                    aria-label="Emoji"
                  >
                    <Smile className="size-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="start" className="w-auto border-border p-0">
                  <EmojiPicker
                    theme={Theme.AUTO}
                    width={320}
                    height={360}
                    lazyLoadEmojis
                    searchPlaceHolder="Search emoji"
                    previewConfig={{ showPreview: false }}
                    onEmojiClick={(data: EmojiClickData) => {
                      setText((current) => current + data.emoji);
                      composerRef.current?.focus();
                    }}
                  />
                </PopoverContent>
              </Popover>
              {canSendImages ? (
                <Tooltip content="Send images">
                  <button
                    onClick={() => void pickImages()}
                    className="flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
                    aria-label="Send images"
                  >
                    <ImageIcon className="size-4" />
                  </button>
                </Tooltip>
              ) : null}
              {canSendImages ? (
                <GifPicker
                  onSelect={async (path, name) => {
                    let preview: string | null = null;
                    try {
                      preview = await api.localUrl(path);
                    } catch {
                      /* The attachment can still be sent without a composer preview. */
                    }
                    setPending((current) => [
                      ...current,
                      { path, name, mime: "image/gif", size: null, preview },
                    ]);
                  }}
                />
              ) : null}
              {canSendFiles ? (
                <Tooltip content="Send a file">
                  <button
                    onClick={() => void pickFiles()}
                    className="flex size-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground mobile:size-10"
                    aria-label="Send a file"
                  >
                    <Paperclip className="size-4" />
                  </button>
                </Tooltip>
              ) : null}
              <input ref={fileInputRef} type="file" multiple className="hidden" />
              <span className="ml-auto hidden pr-1 text-[10px] text-muted-foreground/60 sm:inline">
                {snapshot.settings.chat.enterToSend ? "Enter to send" : "Ctrl+Enter to send"}
              </span>
              <Button
                size="icon-sm"
                onClick={() => void submit()}
                disabled={(!text.trim() && pending.length === 0) || sending}
                loading={sending}
                aria-label="Send message"
                className="ml-auto size-7 sm:ml-0"
              >
                <Send className="size-3.5 mobile:size-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-r-xl border-2 border-dashed border-accent/60 bg-[hsl(var(--background))]/90 text-accent">
          <Plus className="size-6" />
          <p className="text-sm font-medium">Drop to attach</p>
          <p className="text-2xs text-muted-foreground">Images, subtitles or documents</p>
        </div>
      ) : null}

      <ImageViewer attachment={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function MessageRow({
  message,
  own,
  avatarSrc,
  grouped,
  highlighted,
  canEdit,
  canDelete,
  replyTarget,
  onReply,
  onEdit,
  onDelete,
  onScrollToMessage,
  onReact,
  onViewImage,
}: {
  message: ChatMessage;
  own: boolean;
  avatarSrc?: string | null;
  grouped: boolean;
  highlighted: boolean;
  canEdit: boolean;
  canDelete: boolean;
  replyTarget: ChatMessage | null;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onScrollToMessage: (id: string) => void;
  onReact: (emoji: string) => void;
  onViewImage: (attachment: Attachment) => void;
}) {
  const transfers = useAppStore((state) => state.snapshot.transfers);
  const compact = useAppStore((state) => state.snapshot.settings.chat.compact);
  const apply = useAppStore((state) => state.apply);
  const [menuOpen, setMenuOpen] = useState(false);

  const respond = async (transfer: Transfer, accept: boolean) => {
    try {
      apply(await api.respondTransfer(transfer.id, accept));
      toast[accept ? "success" : "info"](accept ? "Transfer accepted" : "Transfer declined");
    } catch (error) {
      toast.error("Transfer could not be updated", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div
      id={`message-${message.id}`}
      className={cn(
        "group relative flex gap-2 rounded-md px-2 pr-11 transition-colors sm:pr-2",
        compact ? "py-0.5" : "py-1",
        highlighted && "bg-accent/[0.08] ring-1 ring-accent/25",
        !own && "hover:bg-elevated/35",
      )}
    >
      <div className="w-7 shrink-0 pt-0.5">
        {!grouped ? (
          <Avatar name={message.senderName} color={message.senderColor} src={avatarSrc} size="sm" />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        {!grouped ? (
          <div className="mb-0.5 flex items-center gap-1.5">
            <span className={cn("text-xs font-semibold", own ? "text-accent" : "text-foreground")}>
              {own ? "You" : message.senderName}
            </span>
            <span className="text-[10px] text-muted-foreground/70">
              {formatTime(message.createdAt)}
            </span>
            {message.editedAt ? (
              <span className="text-[10px] text-muted-foreground/50">edited</span>
            ) : null}
          </div>
        ) : null}

        {message.deleted ? (
          <p className="text-2xs italic text-muted-foreground/70">Message deleted</p>
        ) : (
          <div
            className={cn(
              "space-y-1.5",
              own && "rounded-lg border border-accent/15 bg-accent/[0.06] px-2.5 py-1.5",
            )}
          >
            {replyTarget ? (
              <button
                onClick={() => onScrollToMessage(replyTarget.id)}
                className="flex w-full items-start gap-1.5 rounded border-l-2 border-accent/40 bg-elevated/70 px-2 py-1 text-left"
              >
                <Reply className="mt-0.5 size-3 shrink-0 text-accent/70" />
                <span className="min-w-0">
                  <span className="block text-[10px] font-medium text-accent/80">
                    {replyTarget.senderName}
                  </span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {replyTarget.deleted
                      ? "Deleted message"
                      : replyTarget.text || replyTarget.attachments[0]?.name || "Attachment"}
                  </span>
                </span>
              </button>
            ) : null}
            {message.text ? (
              <p className="whitespace-pre-wrap break-words text-xs leading-[1.55] text-foreground/90 mobile:text-sm mobile:leading-relaxed">
                {message.text}
              </p>
            ) : null}
            {message.attachments.length > 0 ? (
              <div
                className={cn(
                  "space-y-1.5",
                  message.attachments.length > 1 && "grid grid-cols-2 gap-1.5 space-y-0",
                )}
              >
                {message.attachments.map((attachment) => {
                  const transfer = attachment.transferId
                    ? transfers.find((entry) => entry.id === attachment.transferId)
                    : null;
                  return attachment.kind === "image" ? (
                    <ImageAttachment
                      key={attachment.id}
                      attachment={attachment}
                      transfer={transfer}
                      onOpen={() => onViewImage(attachment)}
                      onRespond={respond}
                    />
                  ) : (
                    <FileAttachment
                      key={attachment.id}
                      attachment={attachment}
                      transfer={transfer}
                      onRespond={respond}
                    />
                  );
                })}
              </div>
            ) : null}
            {message.pending ? (
              <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <Spinner className="size-2.5" /> Sending…
              </p>
            ) : null}
          </div>
        )}

        {message.reactions.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                onClick={() => onReact(reaction.emoji)}
                className={cn(
                  "flex h-5 items-center gap-1 rounded-full border px-1.5 text-[10px] transition-colors mobile:h-10 mobile:px-3 mobile:text-xs",
                  reaction.peerIds.length > 0
                    ? "border-border bg-elevated text-foreground"
                    : "border-border text-muted-foreground",
                )}
                title={`${reaction.peerIds.length} reaction${reaction.peerIds.length === 1 ? "" : "s"}`}
              >
                <span>{reaction.emoji}</span>
                <span className="tabular-nums text-muted-foreground">
                  {reaction.peerIds.length}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {!message.deleted ? (
        <div className="absolute right-1 top-1 hidden items-center gap-0.5 rounded-md border border-border bg-elevated px-0.5 py-0.5 shadow-sm group-hover:flex mobile:flex mobile:right-0.5 mobile:top-0.5 mobile:gap-0 mobile:border-0 mobile:bg-transparent mobile:p-0 mobile:shadow-none">
          <div className="hidden items-center gap-0.5 lg:flex">
            {QUICK_REACTIONS.slice(0, 3).map((emoji) => (
              <button
                key={emoji}
                onClick={() => onReact(emoji)}
                className="flex size-5 items-center justify-center rounded text-[11px] hover:bg-[hsl(var(--input))]"
                aria-label={`React with ${emoji}`}
              >
                {emoji}
              </button>
            ))}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-[hsl(var(--input))] hover:text-foreground"
                  aria-label="More reactions"
                >
                  <Smile className="size-3" />
                </button>
              </PopoverTrigger>
              <PopoverContent side="top" className="w-auto p-0">
                <EmojiPicker
                  theme={Theme.AUTO}
                  width={300}
                  height={320}
                  lazyLoadEmojis
                  previewConfig={{ showPreview: false }}
                  onEmojiClick={(data: EmojiClickData) => onReact(data.emoji)}
                />
              </PopoverContent>
            </Popover>
          </div>
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-[hsl(var(--input))] hover:text-foreground mobile:size-10 mobile:border mobile:border-border/70 mobile:bg-card/90 mobile:text-foreground mobile:shadow-sm"
                aria-label="Message actions"
              >
                <MoreHorizontal className="size-3 mobile:size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <div className="flex items-center justify-between gap-1 border-b border-border/60 px-1.5 py-1.5">
                {QUICK_REACTIONS.slice(0, 4).map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onReact(emoji);
                      setMenuOpen(false);
                    }}
                    className="flex size-9 items-center justify-center rounded text-base transition-colors hover:bg-elevated"
                    aria-label={`React with ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <DropdownMenuItem onSelect={onReply}>
                <Reply />
                Reply
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(message.text)}>
                <Copy />
                Copy text
              </DropdownMenuItem>
              {canEdit ? (
                <DropdownMenuItem onSelect={onEdit}>
                  <Pencil />
                  Edit
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={onDelete}>
                    <Trash2 />
                    Delete
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
    </div>
  );
}

function useLocalUrl(path: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!path) {
      setUrl(null);
      return;
    }
    if (/^(https?:|data:|blob:)/.test(path)) {
      setUrl(path);
      return;
    }
    api
      .localUrl(path)
      .then((value) => {
        if (!cancelled) setUrl(value || null);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return url;
}

function ImageAttachment({
  attachment,
  transfer,
  onOpen,
  onRespond,
}: {
  attachment: Attachment;
  transfer: Transfer | null | undefined;
  onOpen: () => void;
  onRespond: (transfer: Transfer, accept: boolean) => void;
}) {
  const url = useLocalUrl(attachment.dataUrl ?? attachment.localPath);
  const showPreviews = useAppStore((state) => state.snapshot.settings.chat.showImagePreviews);
  const awaiting = transfer?.state === "awaiting_approval";
  const active = transfer && ["active", "paused", "offered"].includes(transfer.state);
  const progress =
    transfer && transfer.sizeBytes > 0
      ? (transfer.transferredBytes / transfer.sizeBytes) * 100
      : attachment.progress;

  if (awaiting) {
    return (
      <div className="rounded-lg border border-warning/25 bg-warning/[0.05] p-2.5">
        <div className="flex items-center gap-2">
          <ImageIcon className="size-3.5 text-warning" />
          <span className="min-w-0 flex-1 truncate text-2xs">{attachment.name}</span>
        </div>
        <p className="mt-1 text-[10px] text-muted-foreground">
          Incoming image · {formatBytes(attachment.sizeBytes)}
        </p>
        <div className="mt-2 flex gap-1.5">
          <Button
            size="xs"
            variant="secondary"
            onClick={() => transfer && onRespond(transfer, true)}
          >
            Accept
          </Button>
          <Button size="xs" variant="ghost" onClick={() => transfer && onRespond(transfer, false)}>
            Decline
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative max-w-[280px] overflow-hidden rounded-lg border border-border/70">
      {url && showPreviews ? (
        <button onClick={onOpen} className="group/image block w-full">
          <img
            src={url}
            alt={attachment.name}
            loading="lazy"
            className="max-h-52 w-full object-cover transition-opacity group-hover/image:opacity-90"
          />
          <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition-opacity group-hover/image:opacity-100">
            <Maximize2 className="size-4 text-white" />
          </span>
        </button>
      ) : (
        <div className="flex h-28 items-center justify-center bg-[hsl(var(--background))]">
          <ImageIcon className="size-5 text-muted-foreground/60" />
        </div>
      )}
      {active ? (
        <div className="absolute inset-x-0 bottom-0 bg-black/70 p-2">
          <Progress value={progress} tone="accent" className="h-1" />
          <p className="mt-1 text-[10px] text-white/80">
            {transfer?.state === "paused"
              ? "Paused"
              : `Receiving ${formatBytes(transfer?.transferredBytes ?? 0)}`}
          </p>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2 bg-[hsl(var(--background))] px-2 py-1">
        <span className="truncate text-[10px] text-muted-foreground">{attachment.name}</span>
        <span className="shrink-0 text-[10px] text-muted-foreground">
          {formatBytes(attachment.sizeBytes)}
        </span>
      </div>
    </div>
  );
}

function FileAttachment({
  attachment,
  transfer,
  onRespond,
}: {
  attachment: Attachment;
  transfer: Transfer | null | undefined;
  onRespond: (transfer: Transfer, accept: boolean) => void;
}) {
  const awaiting = transfer?.state === "awaiting_approval";
  const progress =
    transfer && transfer.sizeBytes > 0 ? (transfer.transferredBytes / transfer.sizeBytes) * 100 : 0;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-[hsl(var(--background))] p-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-elevated text-muted-foreground">
        <FileIcon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-2xs font-medium">{attachment.name}</p>
        <p className="text-[10px] text-muted-foreground">
          {formatBytes(attachment.sizeBytes)} · verified with SHA-256
        </p>
        {transfer && ["active", "paused"].includes(transfer.state) ? (
          <div className="mt-1.5">
            <Progress value={progress} className="h-1" />
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              {formatBytes(transfer.transferredBytes)} of {formatBytes(transfer.sizeBytes)}
            </p>
          </div>
        ) : null}
        {awaiting ? (
          <div className="mt-1.5 flex gap-1.5">
            <Button
              size="xs"
              variant="secondary"
              onClick={() => transfer && onRespond(transfer, true)}
            >
              <Check className="size-3" />
              Accept
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => transfer && onRespond(transfer, false)}
            >
              Decline
            </Button>
          </div>
        ) : null}
        {transfer?.state === "completed" ? (
          <p className="mt-1 flex items-center gap-1 text-[10px] text-success">
            <Check className="size-3" /> Transfer verified
          </p>
        ) : null}
      </div>
      {!isMobilePlatform && transfer?.state === "completed" && transfer.destination ? (
        <button
          onClick={() => void api.openPath(transfer.destination ?? "")}
          className="text-muted-foreground hover:text-foreground"
          aria-label="Open file"
        >
          <ExternalLink className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function ImageViewer({
  attachment,
  onClose,
}: {
  attachment: Attachment | null;
  onClose: () => void;
}) {
  const url = useLocalUrl(attachment?.dataUrl ?? attachment?.localPath);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);

  useEffect(() => {
    setZoom(1);
    setFit(true);
  }, [attachment]);

  const download = async () => {
    if (!attachment?.localPath) return;
    await navigator.clipboard.writeText(attachment.localPath).catch(() => undefined);
    toast.success("Image path copied", {
      description: "Paste it into the file manager address bar.",
    });
  };

  return (
    <Dialog open={Boolean(attachment)} onOpenChange={(value) => !value && onClose()}>
      <DialogContent
        hideClose
        size="xl"
        className="max-w-4xl overflow-hidden border-border bg-[hsl(var(--overlay))] p-0"
      >
        <DialogTitle className="sr-only">Image viewer</DialogTitle>
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-white/90">{attachment?.name}</p>
            <p className="text-[10px] text-white/40">
              {attachment ? formatBytes(attachment.sizeBytes) : ""}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                setZoom((value) => Math.max(0.25, value - 0.25));
                setFit(false);
              }}
              className="flex size-7 items-center justify-center rounded text-white/70 hover:bg-white/10 hover:text-white"
              aria-label="Zoom out"
            >
              <ZoomOut className="size-4" />
            </button>
            <span className="w-10 text-center text-2xs tabular-nums text-white/60">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() => {
                setZoom((value) => Math.min(4, value + 0.25));
                setFit(false);
              }}
              className="flex size-7 items-center justify-center rounded text-white/70 hover:bg-white/10 hover:text-white"
              aria-label="Zoom in"
            >
              <ZoomIn className="size-4" />
            </button>
            <button
              onClick={() => {
                setZoom(1);
                setFit(true);
              }}
              className="rounded px-2 py-1 text-2xs text-white/70 hover:bg-white/10 hover:text-white"
            >
              Fit
            </button>
            {!isMobilePlatform ? (
              <button
                onClick={() => attachment?.localPath && void api.openPath(attachment.localPath)}
                className="flex size-7 items-center justify-center rounded text-white/70 hover:bg-white/10 hover:text-white"
                aria-label="Open externally"
              >
                <ExternalLink className="size-4" />
              </button>
            ) : null}
            <button
              onClick={() => void download()}
              className="flex size-7 items-center justify-center rounded text-white/70 hover:bg-white/10 hover:text-white"
              aria-label="Download image"
            >
              <Download className="size-4" />
            </button>
            <button
              onClick={onClose}
              className="flex size-7 items-center justify-center rounded text-white/70 hover:bg-white/10 hover:text-white"
              aria-label="Close viewer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        <div
          className="flex h-[65vh] items-center justify-center overflow-auto bg-black/60 p-4 scrollbar-slim"
          onWheel={(event) => {
            event.preventDefault();
            setZoom((value) => clampZoom(value - event.deltaY * 0.001));
            setFit(false);
          }}
        >
          {url ? (
            <img
              src={url}
              alt={attachment?.name ?? ""}
              className="max-h-full max-w-full object-contain transition-transform"
              style={fit ? undefined : { transform: `scale(${zoom})` }}
              draggable={false}
            />
          ) : (
            <p className="text-xs text-white/50">Image is still transferring…</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function clampZoom(value: number) {
  return Math.min(4, Math.max(0.25, value));
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

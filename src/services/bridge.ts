import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { createPreviewApi } from "./preview";
import type {
  AppSettings,
  AppSnapshot,
  ChatDraft,
  DetectedPlayer,
  ExternalStatus,
  Invite,
  PlaybackCommand,
  PlayerCommand,
  Room,
  RoomConfig,
  UpdateInfo,
} from "@/types";

export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
/** Tauri on a phone or tablet: the same native bridge, but a touch-sized layout. */
export const isPreview = !isDesktop && import.meta.env.DEV;
export const isMobilePlatform =
  (isDesktop &&
    typeof navigator !== "undefined" &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) ||
  // The browser preview can emulate a phone so the touch layout stays testable off-device.
  (isPreview &&
    typeof window !== "undefined" &&
    (new URLSearchParams(window.location.search).has("mobile") || window.innerWidth < 640));

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new Error(
      typeof error === "string" ? error : error instanceof Error ? error.message : "Request failed",
    );
  }
}

const previewApi = createPreviewApi();

export function onSnapshot(handler: (snapshot: AppSnapshot) => void): Promise<UnlistenFn> {
  if (isPreview) {
    const unsubscribe = previewApi.subscribe(handler);
    return Promise.resolve(unsubscribe);
  }
  return listen<AppSnapshot>("seekplay://state", (event) => handler(event.payload));
}

export function onMessages(
  handler: (event: { roomId: string; messages: import("@/types").ChatMessage[] }) => void,
): Promise<UnlistenFn> {
  if (isPreview) {
    return Promise.resolve(previewApi.subscribeMessages(handler));
  }
  return listen<{ roomId: string; messages: import("@/types").ChatMessage[] }>(
    "seekplay://messages",
    (event) => handler(event.payload),
  );
}

export function onToast(
  handler: (payload: { title: string; body: string; tone: string }) => void,
): Promise<UnlistenFn> {
  if (isPreview) return Promise.resolve(() => undefined);
  return listen<{ title: string; body: string; tone: string }>("seekplay://toast", (event) =>
    handler(event.payload),
  );
}

export function onUpdateProgress(
  handler: (payload: { downloading?: boolean; progress?: number; ready?: boolean }) => void,
): Promise<UnlistenFn> {
  if (isPreview) return Promise.resolve(() => undefined);
  return listen<{ downloading?: boolean; progress?: number; ready?: boolean }>(
    "seekplay://update",
    (event) => handler(event.payload),
  );
}

export function onDownloadProgress(
  handler: (payload: import("@/types").DownloadEvent) => void,
): Promise<UnlistenFn> {
  if (isPreview) return Promise.resolve(() => undefined);
  return listen<import("@/types").DownloadEvent>(EVENT_DOWNLOAD, (event) => handler(event.payload));
}

const EVENT_DOWNLOAD = "seekplay://download";

const desktopApi = {
  snapshot: () => call<AppSnapshot>("get_snapshot"),
  saveSettings: (settings: AppSettings) => call<AppSnapshot>("save_settings", { settings }),
  completeOnboarding: (settings: AppSettings) =>
    call<AppSnapshot>("complete_onboarding", { settings }),

  setNetworkEnabled: (enabled: boolean) => call<AppSnapshot>("set_network_enabled", { enabled }),
  restartNetwork: () => call<AppSnapshot>("restart_network"),
  refreshPeers: () => call<AppSnapshot>("refresh_peers"),
  addManualPeer: (address: string) => call<AppSnapshot>("add_manual_peer", { address }),
  removeManualPeer: (address: string) => call<AppSnapshot>("remove_manual_peer", { address }),
  connectPeer: (peerId: string) => call<AppSnapshot>("connect_peer", { peerId }),
  disconnectPeer: (peerId: string) => call<AppSnapshot>("disconnect_peer", { peerId }),

  addFriend: (peerId: string) => call<AppSnapshot>("add_friend", { peerId }),
  addFriendById: (input: string) => call<AppSnapshot>("add_friend_by_id", { input }),
  cancelFriendRequest: (peerId: string) =>
    call<AppSnapshot>("cancel_friend_request", { peerId }),
  removeFriend: (peerId: string) => call<AppSnapshot>("remove_friend", { peerId }),
  toggleFavoriteFriend: (peerId: string) => call<AppSnapshot>("toggle_favorite_friend", { peerId }),
  blockPeer: (peerId: string, blocked: boolean) =>
    call<AppSnapshot>("block_peer", { peerId, blocked }),
  respondFriendRequest: (requestId: string, accept: boolean) =>
    call<AppSnapshot>("respond_friend_request", { requestId, accept }),
  inviteFriendToRoom: (roomId: string, peerId: string) =>
    call<void>("invite_friend_to_room", { roomId, peerId }),

  createRoom: (config: RoomConfig) =>
    call<{ room: Room; invite: Invite }>("create_room", { config }),
  joinRoom: (input: { code?: string; link?: string; address?: string; password?: string }) =>
    call<{ room: Room; needsApproval: boolean }>("join_room", { input }),
  leaveRoom: (roomId: string) => call<AppSnapshot>("leave_room", { roomId }),
  closeRoom: (roomId: string) => call<AppSnapshot>("close_room", { roomId }),
  respondJoinRequest: (requestId: string, accept: boolean) =>
    call<AppSnapshot>("respond_join_request", { requestId, accept }),
  setReady: (roomId: string, ready: boolean) => call<AppSnapshot>("set_ready", { roomId, ready }),
  setRoomMedia: (roomId: string, path: string) =>
    call<AppSnapshot>("set_room_media", { roomId, path }),
  addToQueue: (roomId: string, path: string) => call<AppSnapshot>("add_to_queue", { roomId, path }),
  removeFromQueue: (roomId: string, itemId: string) =>
    call<AppSnapshot>("remove_from_queue", { roomId, itemId }),
  playQueueItem: (roomId: string, itemId: string) =>
    call<AppSnapshot>("play_queue_item", { roomId, itemId }),
  updateRoom: (roomId: string, config: RoomConfig) =>
    call<AppSnapshot>("update_room", { roomId, config }),
  sendPlayback: (command: PlaybackCommand) => call<AppSnapshot>("playback_command", { command }),
  reportPlaybackPosition: (roomId: string, positionMs: number) =>
    call<void>("report_playback_position", { roomId, positionMs }),
  getSubtitles: (path: string) => call<string>("get_subtitles", { path }),
  getSubtitleData: (path: string) => call<ArrayBuffer>("get_subtitle_data", { path }),
  getSubtitleTracks: (path: string) => call<string[]>("get_subtitle_tracks", { path }),
  saveScreenshot: (base64: string, fileName: string) =>
    call<string>("save_screenshot", { base64, fileName }),
  saveVideoScreenshot: (path: string, positionSec: number, fileName: string) =>
    call<string>("save_video_screenshot", { path, positionSec, fileName }),

  sendChat: (roomId: string, draft: ChatDraft) => call<AppSnapshot>("send_chat", { roomId, draft }),
  getMessages: (roomId: string, before?: string, limit = 100) =>
    call<import("@/types").ChatMessage[]>("get_room_messages", { roomId, before, limit }),
  setTyping: (roomId: string, typing: boolean) => call<void>("set_typing", { roomId, typing }),
  editMessage: (roomId: string, messageId: string, text: string) =>
    call<AppSnapshot>("edit_message", { roomId, messageId, text }),
  deleteMessage: (roomId: string, messageId: string) =>
    call<AppSnapshot>("delete_message", { roomId, messageId }),
  toggleReaction: (roomId: string, messageId: string, emoji: string) =>
    call<AppSnapshot>("toggle_reaction", { roomId, messageId, emoji }),
  searchGifs: (query: string) => call<import("@/types").GifResult[]>("search_gifs", { query }),
  downloadGif: (url: string, title: string) => call<string>("download_gif", { url, title }),

  addMediaFolder: (path: string) => call<AppSnapshot>("add_media_folder", { path }),
  removeMediaFolder: (path: string) => call<AppSnapshot>("remove_media_folder", { path }),
  scanLibrary: () => call<AppSnapshot>("scan_library"),
  registerRoomDownload: (path: string, roomId: string) =>
    call<AppSnapshot>("register_room_download", { path, roomId }),
  toggleFavoriteMedia: (mediaId: string) => call<AppSnapshot>("toggle_favorite_media", { mediaId }),
  setMediaArtwork: (mediaId: string, path: string) =>
    call<AppSnapshot>("set_media_artwork", { mediaId, path }),
  updateMediaProgress: (mediaId: string, progressSec: number, finished: boolean) =>
    call<AppSnapshot>("update_media_progress", { mediaId, progressSec, finished }),
  forgetMedia: (mediaId: string) => call<AppSnapshot>("forget_media", { mediaId }),
  localUrl: (path: string) => call<string>("local_url", { path }),
  roomStreamUrl: (roomId: string) => call<string>("room_stream_url", { roomId }),
  importAvatar: (path: string) => call<string>("import_avatar", { path }),

  respondTransfer: (transferId: string, accept: boolean, destination?: string) =>
    call<AppSnapshot>("respond_transfer", { transferId, accept, destination }),
  downloadStream: (url: string, fileName: string) =>
    call<string>("download_stream", { url, fileName }),
  cancelDownload: (id: string) => call<void>("cancel_download", { id }),
  pauseTransfer: (transferId: string) => call<AppSnapshot>("pause_transfer", { transferId }),
  resumeTransfer: (transferId: string) => call<AppSnapshot>("resume_transfer", { transferId }),
  cancelTransfer: (transferId: string) => call<AppSnapshot>("cancel_transfer", { transferId }),
  retryTransfer: (transferId: string) => call<AppSnapshot>("retry_transfer", { transferId }),
  openPath: (path: string) => call<void>("open_path", { path }),
  openUrl: (url: string) => call<void>("open_url", { url }),
  revealPath: (path: string) => call<void>("reveal_path", { path }),

  player: (command: PlayerCommand) =>
    call<{ active: boolean; engine: string; positionSec: number | null }>("player_command", {
      command,
    }),
  detectPlayers: () => call<DetectedPlayer[]>("detect_players"),
  startExternalPlayer: (engine: string, path: string, positionSec?: number) =>
    call<ExternalStatus>("start_external_player", { engine, path, positionSec }),
  externalPlayerCommand: (engine: string, command: PlayerCommand) =>
    call<ExternalStatus>("external_player_command", { engine, command }),
  externalPlayerStatus: () => call<ExternalStatus>("external_player_status"),
  stopExternalPlayer: () => call<void>("stop_external_player"),
  savePastedImage: (name: string, base64: string) =>
    call<string>("save_pasted_image", { name, base64 }),

  checkUpdate: (channel?: string) => call<UpdateInfo>("check_update", { channel }),
  downloadUpdate: () => call<UpdateInfo>("download_update"),
  installUpdate: () => call<void>("install_update"),
  diagnosticsReport: () => call<string>("diagnostics_report"),
  clearHistory: () => call<AppSnapshot>("clear_history"),
  resetLocalData: () => call<AppSnapshot>("reset_local_data"),
};

export const api: typeof desktopApi = isPreview
  ? (previewApi as unknown as typeof desktopApi)
  : desktopApi;

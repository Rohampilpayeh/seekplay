export type TransportKind = "quic" | "tcp" | "relay" | "none";
export type Quality = "excellent" | "good" | "fair" | "poor" | "unknown";
export type PeerSource = "lan" | "manual" | "friend";
export type PlaybackMode = "sync_local" | "host_stream" | "shared_download";
export type AvatarKind = "initial" | "image";

export interface Avatar {
  kind: AvatarKind;
  value: string;
  color: string;
}

export interface Peer {
  id: string;
  username: string;
  deviceName: string;
  address: string;
  port: number;
  online: boolean;
  source: PeerSource;
  transport: TransportKind;
  rttMs: number | null;
  jitterMs: number | null;
  lossPercent: number | null;
  quality: Quality;
  lastSeen: string;
  roomCode: string | null;
  avatarColor: string;
  avatarData?: string | null;
  friend: boolean;
  blocked: boolean;
  requestPending?: boolean;
}

export interface Friend {
  peerId: string;
  username: string;
  deviceName: string;
  avatarColor: string;
  avatarData?: string | null;
  addedAt: string;
  lastSeen: string;
  favorite: boolean;
  blocked: boolean;
}

export interface RoomPermissions {
  guestsControlPlayback: boolean;
  guestsCanChat: boolean;
  guestsCanShareImages: boolean;
  guestsCanShareFiles: boolean;
  maxFileMb: number;
}

export interface RoomConfig {
  name: string;
  description: string;
  maxParticipants: number;
  password: string;
  keepExistingPassword?: boolean;
  discoverable: boolean;
  playbackMode: PlaybackMode;
  permissions: RoomPermissions;
}

export interface Invite {
  roomId: string;
  code: string;
  token: string;
  link: string;
  hostAddress: string;
  hostPort: number;
  createdAt: string;
}

export interface Participant {
  peerId: string;
  username: string;
  avatarColor: string;
  avatarData?: string | null;
  role: "host" | "guest";
  online: boolean;
  ready: boolean;
  transport: TransportKind;
  rttMs: number | null;
  quality: Quality;
  positionMs: number;
  buffering: boolean;
  joinedAt: string;
  driftMs: number | null;
}

export interface MediaTrack {
  index: number;
  title: string;
  language: string | null;
  codec: string | null;
}

export interface RoomMedia {
  mediaId: string | null;
  title: string;
  fileName: string;
  sizeBytes: number;
  durationSec: number | null;
  posterUrl: string | null;
  localPath: string | null;
  /** Host-served URL so guests can watch without owning the file. */
  streamUrl?: string | null;
}

export interface QueueItem {
  id: string;
  mediaId: string | null;
  title: string;
  fileName: string;
  addedBy: string;
  addedAt: string;
  sizeBytes: number;
}

export interface PlaybackState {
  playing: boolean;
  positionMs: number;
  rate: number;
  seq: number;
  updatedAt: string;
  controlPeerId: string;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  description: string;
  hostId: string;
  hostName: string;
  createdAt: string;
  maxParticipants: number;
  locked: boolean;
  discoverable: boolean;
  playbackMode: PlaybackMode;
  permissions: RoomPermissions;
  participants: Participant[];
  media: RoomMedia | null;
  playback: PlaybackState;
  queue: QueueItem[];
  invite: Invite | null;
  connected: boolean;
  relayed: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  kind: "image" | "file" | "audio" | "video";
  width: number | null;
  height: number | null;
  transferId: string | null;
  localPath: string | null;
  dataUrl: string | null;
  hash: string | null;
  state: "pending" | "uploading" | "ready" | "failed" | "cancelled";
  progress: number;
}

export interface Reaction {
  emoji: string;
  peerIds: string[];
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  seq: number;
  kind: "text" | "system";
  text: string;
  attachments: Attachment[];
  reactions: Reaction[];
  replyToId: string | null;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  pending: boolean;
}

export interface Transfer {
  id: string;
  direction: "incoming" | "outgoing";
  peerId: string;
  peerName: string;
  fileName: string;
  sizeBytes: number;
  transferredBytes: number;
  speedBps: number;
  state:
    "offered" | "active" | "paused" | "completed" | "failed" | "cancelled" | "awaiting_approval";
  hash: string | null;
  verified: boolean;
  destination: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  kind: "file" | "image" | "media";
}

export interface MediaItem {
  id: string;
  path: string;
  title: string;
  folder: string;
  sizeBytes: number;
  addedAt: string;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  format: string;
  favorite: boolean;
  artworkPath: string | null;
  lastPlayedAt: string | null;
  progressSec: number;
  finished: boolean;
  subtitles: string[];
  missing: boolean;
}

export interface ActivityEntry {
  id: string;
  kind: "room" | "chat" | "transfer" | "network" | "friend" | "player" | "error";
  text: string;
  detail: string | null;
  peerName: string | null;
  at: string;
}

export interface NetworkStatus {
  discoveryEnabled: boolean;
  lanActive: boolean;
  onlinePeers: number;
  preferredTransport: TransportKind;
  transport: TransportKind;
  quality: Quality;
  localAddresses: string[];
  listenPort: number;
  heartbeatMs: number;
  reconnects: number;
  relayConfigured: boolean;
  relayActive: boolean;
  lastError: string | null;
  startedAt: string | null;
}

export interface PlayerPrefs {
  defaultRate: number;
  defaultVolume: number;
  subtitleEnabled: boolean;
  subtitleSize: number;
  subtitleColor: string;
  subtitlePosition: "bottom" | "top";
  preferredAudioLanguage: string | null;
  preferredSubtitleLanguage: string | null;
  aspect: string;
  autoPlay: boolean;
  seekStepSec: number;
  showControls: string[];
  controlBarStyle: "floating" | "solid" | "minimal";
  resumePlayback: boolean;
  mpvPath: string;
  vlcPath: string;
  engine: "builtin" | "mpv" | "vlc";
  audioDelayMs: number;
  subtitleDelayMs: number;
}

export interface ChatPrefs {
  enterToSend: boolean;
  showImagePreviews: boolean;
  downloadDir: string | null;
  maxFileMb: number;
  notifyMessages: boolean;
  compact: boolean;
  gifApiKey: string;
}

export interface NetworkPrefs {
  discoveryEnabled: boolean;
  heartbeatMs: number;
  connectTimeoutMs: number;
  preferredTransport: "auto" | "quic" | "tcp";
  relayAddress: string;
  manualPeers: string[];
  publicVisibility: boolean;
  allowIncomingTransfers: boolean;
}

export interface AppearancePrefs {
  theme: "dark" | "light" | "system";
  accent: string;
  sidebarCollapsed: boolean;
  chatWidth: number;
  chatOpen: boolean;
  reduceMotion: boolean;
  density: "comfortable" | "compact";
}

export interface UpdatePrefs {
  autoCheck: boolean;
  channel: "stable" | "beta";
  lastChecked: string | null;
  customEndpoint: string;
}

export interface DetectedPlayer {
  id: "mpv" | "vlc";
  name: string;
  path: string;
  version: string;
}

export interface ExternalStatus {
  active: boolean;
  engine: string;
  positionSec: number | null;
  durationSec: number | null;
  paused: boolean | null;
  path: string | null;
}

export interface AccountPrefs {
  createdAt: string | null;
  pinHash: string | null;
  pinSalt: string | null;
}

export interface AppSettings {
  username: string;
  avatar: Avatar;
  account: AccountPrefs;
  onboarded: boolean;
  appearance: AppearancePrefs;
  player: PlayerPrefs;
  chat: ChatPrefs;
  network: NetworkPrefs;
  updates: UpdatePrefs;
  mediaFolders: string[];
  startMinimized: boolean;
  launchOnStartup: boolean;
  language: string;
}

export interface Identity {
  peerId: string;
  publicKey: string;
  createdAt: string;
}

export interface Diagnostics {
  uptimeSec: number;
  rtt: number | null;
  rttMin: number | null;
  rttMax: number | null;
  jitter: number | null;
  lossPercent: number | null;
  upBps: number | null;
  downBps: number | null;
  transport: TransportKind;
  connectionType: string;
  reconnects: number;
  logs: { at: string; level: string; message: string }[];
}

export interface AppSnapshot {
  version: string;
  identity: Identity;
  friendLink: string;
  settings: AppSettings;
  network: NetworkStatus;
  peers: Peer[];
  friends: Friend[];
  rooms: Room[];
  library: MediaItem[];
  transfers: Transfer[];
  activity: ActivityEntry[];
  diagnostics: Diagnostics;
  activeRoomId: string | null;
  pendingInvites: FriendRequest[];
  outgoingFriendRequests: PendingFriendRequest[];
  joinRequests: JoinRequest[];
}

export interface PendingFriendRequest {
  peerId: string;
  requestId: string;
  username: string;
  deviceName: string;
  at: string;
}

export interface JoinRequest {
  id: string;
  roomId: string;
  peerId: string;
  username: string;
  deviceName: string;
  avatarColor?: string;
  avatarData?: string | null;
  at: string;
}

export interface FriendRequest {
  id: string;
  peerId: string;
  username: string;
  deviceName: string;
  avatarColor: string;
  avatarData?: string | null;
  at: string;
}

export interface CreateRoomResult {
  room: Room;
  invite: Invite;
}

export interface JoinResult {
  room: Room;
  needsApproval: boolean;
}

export interface ChatDraft {
  text: string;
  replyToId: string | null;
  attachments: { name: string; mime: string; path: string }[];
}

export interface GifResult {
  id: string;
  title: string;
  previewUrl: string;
  downloadUrl: string;
  width: number;
  height: number;
}

export interface PlaybackCommand {
  roomId: string;
  action: "play" | "pause" | "seek" | "rate" | "stop";
  positionMs?: number;
  rate?: number;
}

export interface PlayerCommand {
  action:
    "load" | "play" | "pause" | "seek" | "volume" | "mute" | "rate" | "subtitle" | "audio" | "stop";
  path?: string;
  positionSec?: number;
  volume?: number;
  rate?: number;
  trackIndex?: number;
}

export interface UpdateInfo {
  available: boolean;
  version: string | null;
  notes: string | null;
  date: string | null;
  downloading: boolean;
  progress: number;
  ready: boolean;
  error: string | null;
}

// Every rendition carries its own direct file URL, so switching quality and
// downloading share the same data.
export interface StreamSource {
  url: string;
  label: string;
  sizeLabel?: string | null;
  kind: "local" | "remote";
  mediaId?: string | null;
}

export interface DownloadEvent {
  id: string;
  fileName: string;
  state: "active" | "completed" | "failed" | "cancelled";
  receivedBytes: number;
  totalBytes: number;
  speedBps: number;
  destination: string | null;
  error: string | null;
}

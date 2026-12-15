use serde::{Deserialize, Serialize};

/// Always matches Cargo.toml and tauri.conf.json, so Settings and the updater
/// can never disagree about which build is installed.
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TransportKind {
    Quic,
    Tcp,
    Relay,
    #[default]
    None,
}

impl TransportKind {
    pub fn as_str(self) -> &'static str {
        match self {
            TransportKind::Quic => "quic",
            TransportKind::Tcp => "tcp",
            TransportKind::Relay => "relay",
            TransportKind::None => "none",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    Excellent,
    Good,
    Fair,
    Poor,
    #[default]
    Unknown,
}

pub fn quality_for(rtt_ms: Option<f64>, loss: Option<f64>) -> Quality {
    let Some(rtt) = rtt_ms else {
        return Quality::Unknown;
    };
    let loss = loss.unwrap_or(0.0);
    if loss > 8.0 || rtt > 250.0 {
        Quality::Poor
    } else if loss > 3.0 || rtt > 140.0 {
        Quality::Fair
    } else if rtt > 60.0 {
        Quality::Good
    } else {
        Quality::Excellent
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum PeerSource {
    #[default]
    Lan,
    Manual,
    Friend,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackMode {
    #[default]
    SyncLocal,
    HostStream,
    SharedDownload,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AvatarKind {
    #[default]
    Initial,
    Image,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Avatar {
    pub kind: AvatarKind,
    pub value: String,
    pub color: String,
}

impl Default for Avatar {
    fn default() -> Self {
        Self {
            kind: AvatarKind::Initial,
            value: String::new(),
            color: "#5B91A3".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Peer {
    pub id: String,
    pub username: String,
    pub device_name: String,
    pub address: String,
    pub port: u16,
    pub online: bool,
    pub source: PeerSource,
    pub transport: TransportKind,
    #[serde(default)]
    pub rtt_ms: Option<f64>,
    #[serde(default)]
    pub jitter_ms: Option<f64>,
    #[serde(default)]
    pub loss_percent: Option<f64>,
    pub quality: Quality,
    pub last_seen: String,
    #[serde(default)]
    pub room_code: Option<String>,
    pub avatar_color: String,
    #[serde(default)]
    pub avatar_data: Option<String>,
    pub friend: bool,
    pub blocked: bool,
    #[serde(default)]
    pub request_pending: bool,
}

impl Peer {
    pub fn placeholder(id: &str, address: &str, port: u16, source: PeerSource) -> Self {
        Self {
            id: id.to_string(),
            username: "Unknown peer".into(),
            device_name: address.to_string(),
            address: address.to_string(),
            port,
            online: false,
            source,
            transport: TransportKind::None,
            rtt_ms: None,
            jitter_ms: None,
            loss_percent: None,
            quality: Quality::Unknown,
            last_seen: chrono::Utc::now().to_rfc3339(),
            room_code: None,
            avatar_color: "#9685FF".into(),
            avatar_data: None,
            friend: false,
            blocked: false,
            request_pending: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Friend {
    pub peer_id: String,
    pub username: String,
    pub device_name: String,
    pub avatar_color: String,
    #[serde(default)]
    pub avatar_data: Option<String>,
    pub added_at: String,
    pub last_seen: String,
    pub favorite: bool,
    pub blocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPermissions {
    pub guests_control_playback: bool,
    pub guests_can_chat: bool,
    pub guests_can_share_images: bool,
    pub guests_can_share_files: bool,
    pub max_file_mb: u32,
}

impl Default for RoomPermissions {
    fn default() -> Self {
        Self {
            guests_control_playback: false,
            guests_can_chat: true,
            guests_can_share_images: true,
            guests_can_share_files: true,
            max_file_mb: 512,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomConfig {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub max_participants: u32,
    #[serde(default)]
    pub password: String,
    /// Update an existing room without changing its stored password.
    #[serde(default)]
    pub keep_existing_password: bool,
    #[serde(default)]
    pub discoverable: bool,
    #[serde(default)]
    pub playback_mode: PlaybackMode,
    #[serde(default)]
    pub permissions: RoomPermissions,
}

impl Default for RoomConfig {
    fn default() -> Self {
        Self {
            name: "Watch room".into(),
            description: String::new(),
            max_participants: 8,
            password: String::new(),
            keep_existing_password: false,
            discoverable: true,
            playback_mode: PlaybackMode::SyncLocal,
            permissions: RoomPermissions::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Invite {
    pub room_id: String,
    pub code: String,
    pub token: String,
    pub link: String,
    pub host_address: String,
    pub host_port: u16,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Participant {
    pub peer_id: String,
    pub username: String,
    pub avatar_color: String,
    #[serde(default)]
    pub avatar_data: Option<String>,
    pub role: String,
    pub online: bool,
    pub ready: bool,
    pub transport: TransportKind,
    #[serde(default)]
    pub rtt_ms: Option<f64>,
    pub quality: Quality,
    pub position_ms: i64,
    pub buffering: bool,
    pub joined_at: String,
    #[serde(default)]
    pub drift_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RoomMedia {
    pub media_id: Option<String>,
    pub title: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub duration_sec: Option<f64>,
    pub poster_url: Option<String>,
    pub local_path: Option<String>,
    /// Host-served URL that guests can play without owning the file.
    pub stream_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueItem {
    pub id: String,
    #[serde(default)]
    pub media_id: Option<String>,
    pub title: String,
    pub file_name: String,
    pub added_by: String,
    pub added_at: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackState {
    pub playing: bool,
    pub position_ms: i64,
    pub rate: f64,
    pub seq: u64,
    pub updated_at: String,
    pub control_peer_id: String,
}

impl Default for PlaybackState {
    fn default() -> Self {
        Self {
            playing: false,
            position_ms: 0,
            rate: 1.0,
            seq: 1,
            updated_at: chrono::Utc::now().to_rfc3339(),
            control_peer_id: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Room {
    pub id: String,
    pub code: String,
    pub name: String,
    pub description: String,
    pub host_id: String,
    pub host_name: String,
    pub created_at: String,
    pub max_participants: u32,
    pub locked: bool,
    pub discoverable: bool,
    pub playback_mode: PlaybackMode,
    pub permissions: RoomPermissions,
    pub participants: Vec<Participant>,
    #[serde(default)]
    pub media: Option<RoomMedia>,
    pub playback: PlaybackState,
    pub queue: Vec<QueueItem>,
    #[serde(default)]
    pub invite: Option<Invite>,
    pub connected: bool,
    pub relayed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AttachmentKind {
    Image,
    #[default]
    File,
    Audio,
    Video,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AttachmentState {
    #[default]
    Pending,
    Uploading,
    Ready,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size_bytes: u64,
    pub kind: AttachmentKind,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub transfer_id: Option<String>,
    #[serde(default)]
    pub local_path: Option<String>,
    #[serde(default)]
    pub data_url: Option<String>,
    #[serde(default)]
    pub hash: Option<String>,
    pub state: AttachmentState,
    pub progress: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reaction {
    pub emoji: String,
    pub peer_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub room_id: String,
    pub sender_id: String,
    pub sender_name: String,
    pub sender_color: String,
    pub seq: u64,
    pub kind: String,
    pub text: String,
    pub attachments: Vec<Attachment>,
    pub reactions: Vec<Reaction>,
    #[serde(default)]
    pub reply_to_id: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub edited_at: Option<String>,
    pub deleted: bool,
    pub pending: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TransferDirection {
    #[default]
    Incoming,
    Outgoing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TransferState {
    Offered,
    Active,
    Paused,
    Completed,
    Failed,
    Cancelled,
    #[default]
    AwaitingApproval,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TransferKind {
    #[default]
    File,
    Image,
    Media,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transfer {
    pub id: String,
    pub direction: TransferDirection,
    pub peer_id: String,
    pub peer_name: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub transferred_bytes: u64,
    pub speed_bps: f64,
    pub state: TransferState,
    #[serde(default)]
    pub hash: Option<String>,
    pub verified: bool,
    #[serde(default)]
    pub destination: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub kind: TransferKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MediaItem {
    pub id: String,
    pub path: String,
    pub title: String,
    pub folder: String,
    pub size_bytes: u64,
    pub added_at: String,
    pub duration_sec: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub format: String,
    pub favorite: bool,
    pub artwork_path: Option<String>,
    pub last_played_at: Option<String>,
    pub progress_sec: f64,
    pub finished: bool,
    pub subtitles: Vec<String>,
    pub missing: bool,
}

impl Default for MediaItem {
    fn default() -> Self {
        Self {
            id: String::new(),
            path: String::new(),
            title: String::new(),
            folder: String::new(),
            size_bytes: 0,
            added_at: crate::state::now(),
            duration_sec: None,
            width: None,
            height: None,
            format: String::new(),
            favorite: false,
            artwork_path: None,
            last_played_at: None,
            progress_sec: 0.0,
            finished: false,
            subtitles: Vec::new(),
            missing: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityEntry {
    pub id: String,
    pub kind: String,
    pub text: String,
    #[serde(default)]
    pub detail: Option<String>,
    #[serde(default)]
    pub peer_name: Option<String>,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkStatus {
    pub discovery_enabled: bool,
    pub lan_active: bool,
    pub online_peers: usize,
    pub preferred_transport: TransportKind,
    pub transport: TransportKind,
    pub quality: Quality,
    pub local_addresses: Vec<String>,
    pub listen_port: u16,
    pub heartbeat_ms: u64,
    pub reconnects: u64,
    pub relay_configured: bool,
    pub relay_active: bool,
    #[serde(default)]
    pub last_error: Option<String>,
    #[serde(default)]
    pub started_at: Option<String>,
}

impl Default for NetworkStatus {
    fn default() -> Self {
        Self {
            discovery_enabled: true,
            lan_active: false,
            online_peers: 0,
            preferred_transport: TransportKind::None,
            transport: TransportKind::None,
            quality: Quality::Unknown,
            local_addresses: Vec::new(),
            listen_port: 0,
            heartbeat_ms: 2000,
            reconnects: 0,
            relay_configured: false,
            relay_active: false,
            last_error: None,
            started_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PlayerPrefs {
    pub default_rate: f64,
    pub default_volume: f64,
    pub subtitle_enabled: bool,
    pub subtitle_size: u32,
    pub subtitle_color: String,
    pub subtitle_position: String,
    pub preferred_audio_language: Option<String>,
    pub preferred_subtitle_language: Option<String>,
    pub aspect: String,
    pub auto_play: bool,
    pub seek_step_sec: u32,
    pub show_controls: Vec<String>,
    pub control_bar_style: String,
    pub resume_playback: bool,
    pub mpv_path: String,
    pub vlc_path: String,
    pub engine: String,
    pub audio_delay_ms: i32,
    pub subtitle_delay_ms: i32,
}

impl Default for PlayerPrefs {
    fn default() -> Self {
        Self {
            default_rate: 1.0,
            default_volume: 0.85,
            subtitle_enabled: true,
            subtitle_size: 100,
            subtitle_color: "#F4F5F7".into(),
            subtitle_position: "bottom".into(),
            preferred_audio_language: None,
            preferred_subtitle_language: None,
            aspect: "auto".into(),
            auto_play: true,
            seek_step_sec: 10,
            show_controls: [
                "play",
                "seek",
                "timeline",
                "time",
                "volume",
                "rate",
                "subtitle",
                "audio",
                "aspect",
                "settings",
                "chat",
                "pip",
                "screenshot",
                "fullscreen",
            ]
            .iter()
            .map(|s| s.to_string())
            .collect(),
            control_bar_style: "floating".into(),
            resume_playback: true,
            mpv_path: String::new(),
            vlc_path: String::new(),
            engine: "builtin".into(),
            audio_delay_ms: 0,
            subtitle_delay_ms: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChatPrefs {
    pub enter_to_send: bool,
    pub show_image_previews: bool,
    pub download_dir: Option<String>,
    pub max_file_mb: u32,
    pub notify_messages: bool,
    pub compact: bool,
    pub gif_api_key: String,
}

impl Default for ChatPrefs {
    fn default() -> Self {
        Self {
            enter_to_send: true,
            show_image_previews: true,
            download_dir: None,
            max_file_mb: 512,
            notify_messages: true,
            compact: false,
            gif_api_key: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NetworkPrefs {
    pub discovery_enabled: bool,
    pub heartbeat_ms: u64,
    pub connect_timeout_ms: u64,
    pub preferred_transport: String,
    pub relay_address: String,
    pub manual_peers: Vec<String>,
    pub public_visibility: bool,
    pub allow_incoming_transfers: bool,
}

impl Default for NetworkPrefs {
    fn default() -> Self {
        Self {
            discovery_enabled: true,
            heartbeat_ms: 2000,
            connect_timeout_ms: 8000,
            preferred_transport: "auto".into(),
            relay_address: String::new(),
            manual_peers: Vec::new(),
            public_visibility: false,
            allow_incoming_transfers: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearancePrefs {
    pub theme: String,
    pub accent: String,
    pub sidebar_collapsed: bool,
    pub chat_width: f64,
    pub chat_open: bool,
    pub reduce_motion: bool,
    pub density: String,
}

impl Default for AppearancePrefs {
    fn default() -> Self {
        Self {
            theme: "light".into(),
            accent: "#5B91A3".into(),
            sidebar_collapsed: true,
            chat_width: 372.0,
            chat_open: true,
            reduce_motion: false,
            density: "comfortable".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UpdatePrefs {
    pub auto_check: bool,
    pub channel: String,
    pub last_checked: Option<String>,
    /// Optional manifest host for people running their own update site. Empty uses GitHub Releases.
    pub custom_endpoint: String,
}

impl Default for UpdatePrefs {
    fn default() -> Self {
        Self {
            auto_check: true,
            channel: "stable".into(),
            last_checked: None,
            custom_endpoint: String::new(),
        }
    }
}

/// A local profile. SeekPlay never creates a cloud account; the optional PIN only locks the
/// local profile on this computer.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AccountPrefs {
    pub created_at: Option<String>,
    pub pin_hash: Option<String>,
    pub pin_salt: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub username: String,
    pub avatar: Avatar,
    pub account: AccountPrefs,
    pub onboarded: bool,
    pub appearance: AppearancePrefs,
    pub player: PlayerPrefs,
    pub chat: ChatPrefs,
    pub network: NetworkPrefs,
    pub updates: UpdatePrefs,
    pub media_folders: Vec<String>,
    pub start_minimized: bool,
    pub launch_on_startup: bool,
    pub language: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            username: String::new(),
            avatar: Avatar::default(),
            account: AccountPrefs::default(),
            onboarded: false,
            appearance: AppearancePrefs::default(),
            player: PlayerPrefs::default(),
            chat: ChatPrefs::default(),
            network: NetworkPrefs::default(),
            updates: UpdatePrefs::default(),
            media_folders: Vec::new(),
            start_minimized: false,
            launch_on_startup: false,
            language: "en".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub peer_id: String,
    pub public_key: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub at: String,
    pub level: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    pub uptime_sec: u64,
    #[serde(default)]
    pub rtt: Option<f64>,
    #[serde(default)]
    pub rtt_min: Option<f64>,
    #[serde(default)]
    pub rtt_max: Option<f64>,
    #[serde(default)]
    pub jitter: Option<f64>,
    #[serde(default)]
    pub loss_percent: Option<f64>,
    #[serde(default)]
    pub up_bps: Option<f64>,
    #[serde(default)]
    pub down_bps: Option<f64>,
    pub transport: TransportKind,
    pub connection_type: String,
    pub reconnects: u64,
    pub logs: Vec<LogEntry>,
}

impl Default for Diagnostics {
    fn default() -> Self {
        Self {
            uptime_sec: 0,
            rtt: None,
            rtt_min: None,
            rtt_max: None,
            jitter: None,
            loss_percent: None,
            up_bps: None,
            down_bps: None,
            transport: TransportKind::None,
            connection_type: "Not connected".into(),
            reconnects: 0,
            logs: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRequest {
    pub id: String,
    pub room_id: String,
    pub peer_id: String,
    pub username: String,
    pub device_name: String,
    #[serde(default)]
    pub avatar_color: String,
    #[serde(default)]
    pub avatar_data: Option<String>,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FriendRequest {
    pub id: String,
    pub peer_id: String,
    pub username: String,
    pub device_name: String,
    pub avatar_color: String,
    #[serde(default)]
    pub avatar_data: Option<String>,
    pub at: String,
}

/// A friend request that SeekPlay keeps trying to deliver.
///
/// Requests are persisted before the first network attempt, so a friend who is
/// offline is not lost and the request is sent as soon as they come online.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingFriendRequest {
    pub peer_id: String,
    pub request_id: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub device_name: String,
    pub at: String,
    /// Connection that already received this request, so a reconnect-only resend
    /// happens once instead of every time both sides notice the same socket.
    #[serde(skip)]
    pub last_connection: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub version: String,
    pub identity: Identity,
    #[serde(default)]
    pub friend_link: String,
    pub settings: AppSettings,
    pub network: NetworkStatus,
    pub peers: Vec<Peer>,
    pub friends: Vec<Friend>,
    pub rooms: Vec<Room>,
    pub library: Vec<MediaItem>,
    pub transfers: Vec<Transfer>,
    pub activity: Vec<ActivityEntry>,
    pub diagnostics: Diagnostics,
    #[serde(default)]
    pub active_room_id: Option<String>,
    pub pending_invites: Vec<FriendRequest>,
    #[serde(default)]
    pub outgoing_friend_requests: Vec<PendingFriendRequest>,
    pub join_requests: Vec<JoinRequest>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatDraft {
    pub text: String,
    #[serde(default)]
    pub reply_to_id: Option<String>,
    #[serde(default)]
    pub attachments: Vec<ChatAttachmentDraft>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAttachmentDraft {
    pub name: String,
    #[serde(default)]
    pub mime: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackCommand {
    pub room_id: String,
    pub action: String,
    /// Accepts fractional milliseconds because the webview reports `currentTime * 1000`.
    #[serde(default)]
    pub position_ms: Option<f64>,
    #[serde(default)]
    pub rate: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerCommand {
    pub action: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub position_sec: Option<f64>,
    #[serde(default)]
    pub volume: Option<f64>,
    #[serde(default)]
    pub rate: Option<f64>,
    #[serde(default)]
    pub track_index: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPlayer {
    pub id: String,
    pub name: String,
    pub path: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExternalStatus {
    pub active: bool,
    pub engine: String,
    pub position_sec: Option<f64>,
    pub duration_sec: Option<f64>,
    pub paused: Option<bool>,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub available: bool,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub date: Option<String>,
    pub downloading: bool,
    pub progress: f64,
    pub ready: bool,
    #[serde(default)]
    pub error: Option<String>,
}

impl Default for UpdateInfo {
    fn default() -> Self {
        Self {
            available: false,
            version: None,
            notes: None,
            date: None,
            downloading: false,
            progress: 0.0,
            ready: false,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRoomInput {
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub link: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRoomResult {
    pub room: Room,
    pub invite: Invite,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRoomResult {
    pub room: Room,
    pub needs_approval: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerResult {
    pub active: bool,
    pub engine: String,
    #[serde(default)]
    pub position_sec: Option<f64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn room_media_roundtrips_as_camel_case() {
        let media = RoomMedia {
            media_id: Some("media_1".into()),
            title: "A Film".into(),
            file_name: "a-film.mkv".into(),
            size_bytes: 1024,
            duration_sec: Some(90.5),
            poster_url: None,
            local_path: Some(r"C:\Movies\a-film.mkv".into()),
            stream_url: None,
        };
        let json = serde_json::to_string(&media).expect("serialize");
        assert!(json.contains("\"mediaId\":\"media_1\""));
        assert!(json.contains("\"fileName\":\"a-film.mkv\""));
        assert!(json.contains("\"sizeBytes\":1024"));
        assert!(json.contains("\"durationSec\":90.5"));
        let back: RoomMedia = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(back.title, "A Film");
        assert_eq!(back.local_path.as_deref(), Some(r"C:\Movies\a-film.mkv"));
    }

    #[test]
    fn update_info_defaults_to_no_update() {
        let info = UpdateInfo::default();
        assert!(!info.available);
        assert!(!info.downloading);
        assert!(!info.ready);
        assert!(info.version.is_none());
    }

    #[test]
    fn transfer_states_match_the_frontend() {
        let json = serde_json::to_string(&TransferState::AwaitingApproval).expect("serialize");
        assert_eq!(json, "\"awaiting_approval\"");
        assert_eq!(
            serde_json::to_string(&TransferState::Completed).expect("serialize"),
            "\"completed\""
        );
    }

    #[test]
    fn join_input_accepts_optional_fields() {
        let input: JoinRoomInput = serde_json::from_str(r#"{"code":"P7QX-42"}"#).expect("parse");
        assert_eq!(input.code.as_deref(), Some("P7QX-42"));
        assert!(input.link.is_none());
        assert!(input.password.is_none());
    }
}

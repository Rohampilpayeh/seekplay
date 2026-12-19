use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Instant;

use parking_lot::{Mutex, RwLock};
use serde::Serialize;
use sha2::Sha256;
use tauri::{AppHandle, Emitter, Manager};

use crate::crypto::StoredIdentity;
use crate::model::*;
use crate::net::PeerStats;
use crate::protocol::Msg;

pub struct Connection {
    /// Unique per established socket. Reconnecting to the same peer replaces the
    /// map entry; teardown of the old socket must not remove the new one.
    pub id: String,
    pub tx: tokio::sync::mpsc::UnboundedSender<Msg>,
    pub transport: TransportKind,
    pub address: String,
    pub port: u16,
    /// Handshake version advertised by the peer, used for feature negotiation.
    pub protocol: u32,
}

pub enum TransferIo {
    Outgoing {
        path: PathBuf,
    },
    Incoming {
        file: std::fs::File,
        path: PathBuf,
        hasher: Sha256,
        expected: u64,
    },
}

pub struct NetworkRuntime {
    pub discovery_enabled: bool,
    pub lan_active: bool,
    pub listen_port: u16,
    pub started_at: Option<String>,
    pub reconnects: u64,
    pub last_error: Option<String>,
    pub preferred_transport: TransportKind,
    pub relay_configured: bool,
    pub relay_active: bool,
    pub heartbeat_ms: u64,
}

impl Default for NetworkRuntime {
    fn default() -> Self {
        Self {
            discovery_enabled: true,
            lan_active: false,
            listen_port: 0,
            started_at: None,
            reconnects: 0,
            last_error: None,
            preferred_transport: TransportKind::None,
            relay_configured: false,
            relay_active: false,
            heartbeat_ms: 2000,
        }
    }
}

#[derive(Default)]
pub struct MpvState {
    pub child: Option<std::process::Child>,
    pub pipe: Option<String>,
    pub loaded_path: Option<String>,
}

#[derive(Default)]
pub struct VlcState {
    pub child: Option<std::process::Child>,
    pub port: Option<u16>,
    pub password: Option<String>,
    pub loaded_path: Option<String>,
}

#[derive(Default)]
pub struct LibraryRuntime {
    pub live_port: u16,
}

pub struct Inner {
    pub app: AppHandle,
    pub data_dir: PathBuf,
    pub identity: RwLock<StoredIdentity>,
    pub settings: RwLock<AppSettings>,
    pub library: RwLock<Vec<MediaItem>>,
    pub friends: RwLock<Vec<Friend>>,
    pub activity: RwLock<Vec<ActivityEntry>>,
    pub messages: RwLock<HashMap<String, Vec<ChatMessage>>>,
    pub rooms: RwLock<HashMap<String, Room>>,
    /// Private join context for guest rooms, keyed by (host peer ID, room code).
    /// This stays out of Room so invitation tokens never reach guest snapshots.
    pub room_join_links: RwLock<HashMap<(String, String), String>>,
    pub active_room: RwLock<Option<String>>,
    pub transfers: RwLock<Vec<Transfer>>,
    pub transfer_io: Mutex<HashMap<String, TransferIo>>,
    pub transfer_timing: Mutex<HashMap<String, (Instant, u64)>>,
    pub peers: RwLock<HashMap<String, Peer>>,
    pub pending_invites: RwLock<Vec<FriendRequest>>,
    /// Authenticated peer ID to the outgoing request ID awaiting a response.
    pub outgoing_requests: RwLock<HashMap<String, String>>,
    /// Requests kept until the other side accepts or declines, persisted across restarts.
    pub pending_friend_requests: RwLock<Vec<PendingFriendRequest>>,
    pub join_requests: RwLock<Vec<JoinRequest>>,
    pub network: RwLock<NetworkRuntime>,
    pub logs: Mutex<VecDeque<LogEntry>>,
    pub started: Instant,
    pub media_port: RwLock<Option<u16>>,
    pub media_token: RwLock<String>,
    pub mdns: Mutex<Option<mdns_sd::ServiceDaemon>>,
    pub mdns_fullname: Mutex<Option<String>>,
    pub mdns_peers: Mutex<HashMap<String, String>>,
    pub listener_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    pub heartbeat_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    pub discovery_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    pub presence_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    pub connections: RwLock<HashMap<String, Connection>>,
    pub peer_stats: Mutex<HashMap<String, PeerStats>>,
    #[cfg(desktop)]
    pub pending_update: Mutex<Option<tauri_plugin_updater::Update>>,
    #[cfg(mobile)]
    #[allow(dead_code)]
    pub pending_update: Mutex<Option<serde_json::Value>>,
    #[cfg_attr(mobile, allow(dead_code))]
    pub downloaded_update: Mutex<Option<Vec<u8>>>,
    pub mpv: Mutex<MpvState>,
    pub vlc: Mutex<VlcState>,
    pub library_server: RwLock<LibraryRuntime>,
    pub download_jobs: Mutex<HashMap<String, tokio_util::sync::CancellationToken>>,
    pub room_passwords: Mutex<HashMap<String, String>>,
    pub join_waiters: Mutex<HashMap<String, tokio::sync::mpsc::UnboundedSender<Msg>>>,
    pub relay_tasks: Mutex<HashMap<String, tauri::async_runtime::JoinHandle<()>>>,
    /// Peers the user disconnected by hand; automatic presence must leave them alone.
    pub paused_peers: RwLock<std::collections::HashSet<String>>,
    pub shutting_down: AtomicBool,
}

pub struct AppState {
    pub inner: Arc<Inner>,
}

impl Inner {
    pub fn log(&self, level: &str, message: impl Into<String>) {
        let entry = LogEntry {
            at: chrono::Utc::now().to_rfc3339(),
            level: level.to_string(),
            message: message.into(),
        };
        let mut logs = self.logs.lock();
        logs.push_back(entry);
        while logs.len() > 400 {
            logs.pop_front();
        }
    }

    pub fn toast(&self, title: &str, body: &str, tone: &str) {
        let _ = self.app.emit(
            "seekplay://toast",
            serde_json::json!({ "title": title, "body": body, "tone": tone }),
        );
    }

    pub fn emit_state(&self) {
        let snapshot = self.snapshot();
        let _ = self.app.emit("seekplay://state", snapshot);
    }

    pub fn emit_messages(&self, room_id: &str) {
        let messages = self
            .messages
            .read()
            .get(room_id)
            .cloned()
            .unwrap_or_default();
        let _ = self.app.emit(
            "seekplay://messages",
            serde_json::json!({ "roomId": room_id, "messages": messages }),
        );
    }

    pub fn add_activity(
        &self,
        kind: &str,
        text: &str,
        detail: Option<String>,
        peer: Option<String>,
    ) {
        let entry = ActivityEntry {
            id: format!("act_{}", uuid::Uuid::new_v4().simple()),
            kind: kind.to_string(),
            text: text.to_string(),
            detail,
            peer_name: peer,
            at: chrono::Utc::now().to_rfc3339(),
        };
        let mut activity = self.activity.write();
        activity.insert(0, entry);
        activity.truncate(250);
        drop(activity);
        self.persist_activity();
    }

    pub fn snapshot(&self) -> AppSnapshot {
        let identity = self.identity.read().model.clone();
        let settings = self.settings.read().clone();
        let mut peers: Vec<Peer> = self.peers.read().values().cloned().collect();
        peers.sort_by(|a, b| {
            b.online
                .cmp(&a.online)
                .then_with(|| a.username.to_lowercase().cmp(&b.username.to_lowercase()))
        });

        let connections = self.connections.read();
        let online = connections.len();
        let transport = connections
            .values()
            .map(|connection| connection.transport)
            .find(|kind| *kind != TransportKind::None)
            .unwrap_or(TransportKind::None);
        let runtime = self.network.read();

        crate::room::refresh_all_participants(self);
        let mut rooms: Vec<Room> = self.rooms.read().values().cloned().collect();
        rooms.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        let mut transfers: Vec<Transfer> = self.transfers.read().clone();
        transfers.sort_by(|a, b| b.created_at.cmp(&a.created_at));

        let active_transfers: Vec<&Transfer> = transfers
            .iter()
            .filter(|transfer| transfer.state == TransferState::Active)
            .collect();
        let up_bps = active_transfers
            .iter()
            .filter(|transfer| transfer.direction == TransferDirection::Outgoing)
            .map(|transfer| transfer.speed_bps)
            .sum::<f64>();
        let down_bps = active_transfers
            .iter()
            .filter(|transfer| transfer.direction == TransferDirection::Incoming)
            .map(|transfer| transfer.speed_bps)
            .sum::<f64>();

        let stats = self.peer_stats.lock();
        let mut rtts: Vec<f64> = stats.values().filter_map(|entry| entry.last_rtt).collect();
        let mut jitters: Vec<f64> = stats.values().filter_map(|entry| entry.jitter).collect();
        let mut losses: Vec<f64> = stats
            .values()
            .filter_map(|entry| entry.loss_percent)
            .collect();
        drop(stats);
        rtts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        jitters.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        losses.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

        let avg = |values: &[f64]| -> Option<f64> {
            if values.is_empty() {
                None
            } else {
                Some(values.iter().sum::<f64>() / values.len() as f64)
            }
        };

        let quality = if online == 0 {
            Quality::Unknown
        } else {
            quality_for(avg(&rtts), avg(&losses))
        };

        let diagnostics = Diagnostics {
            uptime_sec: self.started.elapsed().as_secs(),
            rtt: avg(&rtts),
            rtt_min: rtts.first().copied(),
            rtt_max: rtts.last().copied(),
            jitter: avg(&jitters),
            loss_percent: avg(&losses),
            up_bps: if up_bps > 0.0 { Some(up_bps) } else { None },
            down_bps: if down_bps > 0.0 { Some(down_bps) } else { None },
            transport,
            connection_type: if online == 0 {
                "Not connected".into()
            } else if runtime.lan_active {
                "Direct on local network".into()
            } else {
                "Direct connection".into()
            },
            reconnects: runtime.reconnects,
            logs: self.logs.lock().iter().cloned().collect(),
        };

        AppSnapshot {
            version: APP_VERSION.to_string(),
            friend_link: crate::friend_link::link_for(&identity.peer_id),
            identity,
            network: NetworkStatus {
                discovery_enabled: runtime.discovery_enabled,
                lan_active: runtime.lan_active,
                online_peers: online,
                preferred_transport: if runtime.preferred_transport == TransportKind::None {
                    match settings.network.preferred_transport.as_str() {
                        "quic" => TransportKind::Quic,
                        "tcp" => TransportKind::Tcp,
                        _ => TransportKind::Tcp,
                    }
                } else {
                    runtime.preferred_transport
                },
                transport,
                quality,
                local_addresses: crate::net::local_addresses(),
                listen_port: runtime.listen_port,
                heartbeat_ms: runtime.heartbeat_ms,
                reconnects: runtime.reconnects,
                relay_configured: runtime.relay_configured,
                relay_active: runtime.relay_active,
                last_error: runtime.last_error.clone(),
                started_at: runtime.started_at.clone(),
            },
            peers,
            friends: self.friends.read().clone(),
            rooms,
            library: self.library.read().clone(),
            transfers,
            activity: self.activity.read().clone(),
            diagnostics,
            active_room_id: self.active_room.read().clone(),
            pending_invites: self.pending_invites.read().clone(),
            outgoing_friend_requests: self.pending_friend_requests.read().clone(),
            join_requests: self.join_requests.read().clone(),
            settings,
        }
    }

    pub fn persist_settings(&self) {
        let settings = self.settings.read().clone();
        write_json(&self.data_dir.join("settings.json"), &settings);
    }

    pub fn persist_library(&self) {
        let library = self.library.read().clone();
        write_json(&self.data_dir.join("library.json"), &library);
    }

    pub fn persist_friends(&self) {
        let friends = self.friends.read().clone();
        write_json(&self.data_dir.join("friends.json"), &friends);
    }

    pub fn persist_pending_friend_requests(&self) {
        let requests = self.pending_friend_requests.read().clone();
        write_json(
            &self.data_dir.join("pending_friend_requests.json"),
            &requests,
        );
    }

    pub fn persist_activity(&self) {
        let activity = self.activity.read().clone();
        write_json(&self.data_dir.join("activity.json"), &activity);
    }

    pub fn persist_messages(&self, room_id: &str) {
        let messages = self
            .messages
            .read()
            .get(room_id)
            .cloned()
            .unwrap_or_default();
        let dir = self.data_dir.join("chat");
        let _ = std::fs::create_dir_all(&dir);
        write_json(&dir.join(format!("{room_id}.json")), &messages);
    }

    pub fn find_media(&self, path: &str) -> Option<MediaItem> {
        self.library
            .read()
            .iter()
            .find(|item| item.path.eq_ignore_ascii_case(path))
            .cloned()
    }

    pub fn is_blocked(&self, peer_id: &str) -> bool {
        self.friends
            .read()
            .iter()
            .any(|friend| friend.peer_id == peer_id && friend.blocked)
    }

    pub fn download_dir(&self) -> PathBuf {
        if let Some(dir) = self.settings.read().chat.download_dir.clone() {
            return PathBuf::from(dir);
        }
        if let Ok(dir) = self.app.path().download_dir() {
            return dir;
        }
        std::env::var_os("USERPROFILE")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Downloads")
    }
}

pub fn write_json<T: Serialize>(path: &Path, value: &T) {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(value) {
        let temp = path.with_extension("tmp");
        if std::fs::write(&temp, text).is_ok() && std::fs::rename(&temp, path).is_err() {
            // Some Windows setups refuse to replace an existing file through rename (for example
            // when a sync client holds a lock). Copy over the destination, which keeps the old
            // data until the write starts, then drop the temporary file.
            if std::fs::copy(&temp, path).is_ok() {
                let _ = std::fs::remove_file(&temp);
            }
        }
    }
}

pub fn load_json<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read_to_string(path)
        .ok()
        // Editors and older builds may leave a UTF-8 BOM, which serde rejects.
        .and_then(|text| serde_json::from_str(text.trim_start_matches('\u{feff}')).ok())
        .unwrap_or_default()
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

pub fn unique_suffix(path: &Path) -> PathBuf {
    if !path.exists() {
        return path.to_path_buf();
    }
    let parent = path.parent().map(Path::to_path_buf).unwrap_or_default();
    let stem = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let ext = path
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy()))
        .unwrap_or_default();
    for index in 1..10_000 {
        let candidate = parent.join(format!("{stem} ({index}){ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    path.to_path_buf()
}

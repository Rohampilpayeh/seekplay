//! Debug-only reproduction of the desktop app's internet-room flow.
//!
//! `SEEKPLAY_RELAY_REPRO=1 cargo run` creates a real host and guest with the same
//! Inner state the app uses, joins over the public relay and watches the
//! connection for 30 seconds of heartbeats. Never compiled into release builds.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use ed25519_dalek::SigningKey;
use parking_lot::{Mutex, RwLock};
use rand::rngs::OsRng;
use sha2::{Digest, Sha256};

use crate::crypto::StoredIdentity;
use crate::model::*;
use crate::state::{Inner, LibraryRuntime, MpvState, NetworkRuntime, VlcState};
use crate::{net, remote_media, room};

fn test_identity() -> StoredIdentity {
    let signing_key = SigningKey::generate(&mut OsRng);
    let public = signing_key.verifying_key().to_bytes();
    let encoder = base64::engine::general_purpose::STANDARD;
    StoredIdentity {
        model: Identity {
            peer_id: format!("peer_{}", hex::encode(&Sha256::digest(public)[..8])),
            public_key: encoder.encode(public),
            created_at: chrono::Utc::now().to_rfc3339(),
        },
        secret_key: encoder.encode(signing_key.to_bytes()),
    }
}

fn test_inner(app: &tauri::AppHandle, username: &str) -> Arc<Inner> {
    let settings = AppSettings {
        username: username.to_string(),
        network: NetworkPrefs {
            discovery_enabled: false,
            ..Default::default()
        },
        ..Default::default()
    };
    let data_dir = std::env::temp_dir().join(format!(
        "seekplay-repro-{}-{}",
        username,
        uuid::Uuid::new_v4().simple()
    ));
    let _ = std::fs::create_dir_all(&data_dir);

    Arc::new(Inner {
        app: app.clone(),
        data_dir,
        identity: RwLock::new(test_identity()),
        settings: RwLock::new(settings),
        library: RwLock::new(Vec::new()),
        friends: RwLock::new(Vec::new()),
        activity: RwLock::new(Vec::new()),
        messages: RwLock::new(HashMap::new()),
        rooms: RwLock::new(HashMap::new()),
        active_room: RwLock::new(None),
        transfers: RwLock::new(Vec::new()),
        transfer_io: Mutex::new(HashMap::new()),
        transfer_timing: Mutex::new(HashMap::new()),
        peers: RwLock::new(HashMap::new()),
        pending_invites: RwLock::new(Vec::new()),
        outgoing_requests: RwLock::new(HashMap::new()),
        join_requests: RwLock::new(Vec::new()),
        network: RwLock::new(NetworkRuntime::default()),
        logs: Mutex::new(VecDeque::new()),
        started: Instant::now(),
        media_port: RwLock::new(None),
        media_token: RwLock::new(String::new()),
        mdns: Mutex::new(None),
        mdns_fullname: Mutex::new(None),
        mdns_peers: Mutex::new(HashMap::new()),
        listener_task: Mutex::new(None),
        heartbeat_task: Mutex::new(None),
        discovery_task: Mutex::new(None),
        presence_task: Mutex::new(None),
        connections: RwLock::new(HashMap::new()),
        peer_stats: Mutex::new(HashMap::new()),
        pending_update: Mutex::new(None),
        downloaded_update: Mutex::new(None),
        mpv: Mutex::new(MpvState::default()),
        vlc: Mutex::new(VlcState::default()),
        library_server: RwLock::new(LibraryRuntime::default()),
        download_jobs: Mutex::new(HashMap::new()),
        room_passwords: Mutex::new(HashMap::new()),
        join_waiters: Mutex::new(HashMap::new()),
        relay_tasks: Mutex::new(HashMap::new()),
        paused_peers: RwLock::new(std::collections::HashSet::new()),
        shutting_down: AtomicBool::new(false),
    })
}

fn logs(inner: &Arc<Inner>, label: &str) -> String {
    let entries = inner
        .logs
        .lock()
        .iter()
        .map(|entry| format!("{label} {} {}", entry.level, entry.message))
        .collect::<Vec<_>>()
        .join("\n");
    format!("\n{label} log:\n{entries}\n")
}

pub fn run() {
    let app = tauri::Builder::default()
        .build(tauri::generate_context!())
        .expect("repro app");
    let handle = app.handle().clone();
    let runtime = tokio::runtime::Runtime::new().expect("tokio runtime");
    runtime.block_on(scenario(handle));
}

async fn scenario(app: tauri::AppHandle) {
    let host = test_inner(&app, "Host");
    let guest = test_inner(&app, "Guest");
    let media_server = crate::media::start_media_server()
        .await
        .expect("guest media server");
    *guest.media_port.write() = Some(media_server.port);
    *guest.media_token.write() = media_server.token;
    remote_media::init(guest.clone());
    net::start(host.clone()).await.expect("host network");
    net::start(guest.clone()).await.expect("guest network");

    // Friend relay: reach the host with nothing but its peer ID. This is the
    // path used when two friends are on different networks and share no room.
    let host_peer_id = host.identity.read().model.peer_id.clone();
    {
        let timestamp = chrono::Utc::now().to_rfc3339();
        guest.friends.write().push(Friend {
            peer_id: host_peer_id.clone(),
            username: "Host".into(),
            device_name: "repro-host".into(),
            avatar_color: "#5B91A3".into(),
            avatar_data: None,
            added_at: timestamp.clone(),
            last_seen: timestamp,
            favorite: false,
            blocked: false,
        });
        let mut placeholder = Peer::placeholder(&host_peer_id, "", 0, PeerSource::Friend);
        placeholder.friend = true;
        guest
            .peers
            .write()
            .insert(host_peer_id.clone(), placeholder);
    }
    let mut linked = false;
    let mut link_error = String::new();
    for _ in 0..15 {
        tokio::time::sleep(Duration::from_secs(1)).await;
        match net::connect_peer(guest.clone(), &host_peer_id).await {
            Ok(()) => {
                linked = true;
                break;
            }
            Err(error) => link_error = error,
        }
    }
    if !linked {
        panic!(
            "friend could not be reached by peer ID: {link_error}{}{}",
            logs(&host, "HOST"),
            logs(&guest, "GUEST")
        );
    }
    if !host
        .connections
        .read()
        .contains_key(&guest.identity.read().model.peer_id)
    {
        panic!(
            "host did not accept the friend connection{}{}",
            logs(&host, "HOST"),
            logs(&guest, "GUEST")
        );
    }
    println!("friend reached by peer ID over the relay");

    let created = room::create_room(
        &host,
        RoomConfig {
            name: "Relay repro".into(),
            discoverable: false,
            ..Default::default()
        },
    )
    .expect("create room");
    println!("host room code: {}", created.invite.code);

    let link = format!(
        "seekplay://join/{}?t={}",
        created.invite.code, created.invite.token
    );

    let mut joined = None;
    let mut last_error = String::new();
    for _ in 0..6 {
        match room::join_room(
            guest.clone(),
            JoinRoomInput {
                code: Some(link.clone()),
                link: None,
                address: None,
                password: None,
            },
        )
        .await
        {
            Ok(result) => {
                joined = Some(result);
                break;
            }
            Err(error) => {
                last_error = error;
                println!("join attempt failed: {last_error}");
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
        }
    }
    let Some(joined) = joined else {
        panic!(
            "guest could not join: {last_error}{}{}",
            logs(&host, "HOST"),
            logs(&guest, "GUEST")
        );
    };
    println!(
        "joined {} with {} participants (approval needed: {})",
        joined.room.code,
        joined.room.participants.len(),
        joined.needs_approval
    );

    for tick in 1..=6 {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let host_connections = host.connections.read().len();
        let guest_connections = guest.connections.read().len();
        println!(
            "t={}s host_connections={} guest_connections={}",
            tick * 5,
            host_connections,
            guest_connections
        );
        if host_connections == 0 || guest_connections == 0 {
            panic!(
                "connection dropped after {}s (host={host_connections}, guest={guest_connections}){}{}",
                tick * 5,
                logs(&host, "HOST"),
                logs(&guest, "GUEST")
            );
        }
    }

    println!("token join stayed up for 30s");

    // Second room: join with the bare room code, then admit the guest from the
    // host's pending-request list, which is the path most people use.
    let second = room::create_room(
        &host,
        RoomConfig {
            name: "Approval repro".into(),
            discoverable: false,
            ..Default::default()
        },
    )
    .expect("second room");
    println!("host approval room code: {}", second.invite.code);
    tokio::time::sleep(Duration::from_secs(2)).await;

    let pending = room::join_room(
        guest.clone(),
        JoinRoomInput {
            code: Some(second.invite.code.clone()),
            link: None,
            address: None,
            password: None,
        },
    )
    .await
    .expect("join with bare code");
    assert!(pending.needs_approval, "bare code should need approval");
    println!("guest is waiting for approval in {}", pending.room.code);

    let request = host
        .join_requests
        .read()
        .first()
        .cloned()
        .expect("host has a pending join request");
    room::respond_join_request(&host, &request.id, true).expect("approve guest");

    let mut admitted = false;
    for _ in 0..10 {
        tokio::time::sleep(Duration::from_millis(500)).await;
        admitted = guest
            .rooms
            .read()
            .values()
            .any(|room| room.code == second.invite.code);
        if admitted {
            break;
        }
    }
    if !admitted {
        panic!(
            "guest was approved but never received the room{}{}",
            logs(&host, "HOST"),
            logs(&guest, "GUEST")
        );
    }
    println!("guest admitted after host approval");

    for tick in 1..=3 {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let host_connections = host.connections.read().len();
        let guest_connections = guest.connections.read().len();
        println!(
            "approval t={}s host_connections={} guest_connections={}",
            tick * 5,
            host_connections,
            guest_connections
        );
        if host_connections == 0 || guest_connections == 0 {
            panic!(
                "connection dropped after approval ({}s){}{}",
                tick * 5,
                logs(&host, "HOST"),
                logs(&guest, "GUEST")
            );
        }
    }

    // Remote media: the host selects a film, the guest pulls exact byte ranges
    // through the encrypted channel (this backs "watch live" and "download film").
    let mut source = vec![0u8; 2 * 1024 * 1024 + 37];
    for (index, byte) in source.iter_mut().enumerate() {
        *byte = (index % 251) as u8;
    }
    let media_path = std::env::temp_dir().join(format!(
        "seekplay-repro-media-{}.mp4",
        uuid::Uuid::new_v4().simple()
    ));
    std::fs::write(&media_path, &source).expect("write test film");
    let media_path_string = media_path.to_string_lossy().to_string();
    room::set_room_media(&host, &second.room.id, &media_path_string).expect("select film");

    let mut media_arrived = false;
    for _ in 0..20 {
        media_arrived = guest
            .rooms
            .read()
            .get(&second.room.id)
            .and_then(|room| room.media.clone())
            .is_some();
        if media_arrived {
            break;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    assert!(media_arrived, "the guest received the selected film");

    let url = remote_media::room_stream_url(&guest, &second.room.id).expect("guest stream URL");
    println!("guest remote stream URL: {url}");

    let (chunk, eof) =
        remote_media::read(&guest, &second.room.host_id, &second.room.id, 4096, 1024)
            .await
            .expect("range read");
    assert_eq!(chunk, source[4096..5120], "range bytes must match");
    assert!(!eof, "middle of the file is not eof");

    let (tail, tail_eof) = remote_media::read(
        &guest,
        &second.room.host_id,
        &second.room.id,
        source.len() as u64 - 100,
        1024,
    )
    .await
    .expect("tail read");
    assert_eq!(tail.len(), 100, "tail read is clamped to the file size");
    assert_eq!(tail, source[source.len() - 100..], "tail bytes must match");
    assert!(tail_eof, "the last chunk reports eof");

    let (past, past_eof) = remote_media::read(
        &guest,
        &second.room.host_id,
        &second.room.id,
        source.len() as u64 + 10,
        1024,
    )
    .await
    .expect("read past the end");
    assert!(
        past.is_empty() && past_eof,
        "past-the-end reads end cleanly"
    );

    // The real player path: an HTTP range request against the guest's own
    // loopback server, answered by the host over the encrypted channel.
    let response = reqwest::Client::new()
        .get(&url)
        .header(reqwest::header::RANGE, "bytes=4096-5119")
        .send()
        .await
        .expect("loopback range request");
    assert_eq!(response.status(), reqwest::StatusCode::PARTIAL_CONTENT);
    let body = response.bytes().await.expect("loopback body");
    assert_eq!(body.as_ref(), &source[4096..5120], "HTTP range bytes match");
    println!("loopback HTTP range playback matches the host file");

    println!(
        "remote media range reads match the host file.{}{}",
        logs(&host, "HOST"),
        logs(&guest, "GUEST")
    );
}

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use crate::model::*;
use crate::net;
use crate::protocol::Msg;
use crate::state::{now, Inner};

fn me(inner: &Inner) -> String {
    inner.identity.read().model.peer_id.clone()
}

fn my_name(inner: &Inner) -> String {
    let name = inner.settings.read().username.trim().to_string();
    if name.is_empty() {
        "You".into()
    } else {
        name
    }
}

pub fn normalize_code(value: &str) -> String {
    value.trim().trim_start_matches('#').to_uppercase()
}

fn join_context_key(host_id: &str, code: &str) -> (String, String) {
    (host_id.to_string(), normalize_code(code))
}

fn remember_join_link(inner: &Inner, host_id: &str, code: &str, link: String) {
    inner
        .room_join_links
        .write()
        .insert(join_context_key(host_id, code), link);
}

pub fn join_link_for(inner: &Inner, host_id: &str, code: &str) -> Option<String> {
    inner
        .room_join_links
        .read()
        .get(&join_context_key(host_id, code))
        .cloned()
}

pub(crate) fn forget_join_link(inner: &Inner, host_id: &str, code: &str) {
    inner
        .room_join_links
        .write()
        .remove(&join_context_key(host_id, code));
}

/// Drop private rejoin links for a host that has no matching guest room left.
pub fn forget_unused_join_links_for_host(inner: &Inner, host_id: &str) {
    let me = me(inner);
    let used: std::collections::HashSet<(String, String)> = inner
        .rooms
        .read()
        .values()
        .filter(|room| room.host_id == host_id && room.host_id != me)
        .map(|room| join_context_key(&room.host_id, &room.code))
        .collect();
    inner
        .room_join_links
        .write()
        .retain(|key, _| key.0 != host_id || used.contains(key));
}

/// Drop every private rejoin link for a host, used when the host is removed
/// or blocked and its guest rooms are discarded.
pub fn forget_join_links_for_host(inner: &Inner, host_id: &str) {
    inner
        .room_join_links
        .write()
        .retain(|key, _| key.0 != host_id);
}

fn forget_join_link_if_unused(inner: &Inner, host_id: &str, code: &str) {
    let me = me(inner);
    let code = normalize_code(code);
    let used = inner.rooms.read().values().any(|room| {
        room.host_id == host_id && room.host_id != me && normalize_code(&room.code) == code
    });
    if !used {
        forget_join_link(inner, host_id, &code);
    }
}

fn join_link(
    code: &str,
    token: Option<&str>,
    host: &str,
    port: u16,
    relay: Option<&str>,
) -> String {
    let mut link = format!("seekplay://join/{code}");
    let mut params = Vec::new();
    if let Some(token) = token.filter(|value| !value.is_empty()) {
        params.push(format!("t={}", urlencoding::encode(token)));
    }
    if !host.trim().is_empty() {
        params.push(format!("h={}", urlencoding::encode(host.trim())));
    }
    if port != 0 {
        params.push(format!("p={port}"));
    }
    if let Some(relay) = relay.map(str::trim).filter(|value| !value.is_empty()) {
        params.push(format!("r={}", urlencoding::encode(relay)));
    }
    if !params.is_empty() {
        link.push('?');
        link.push_str(&params.join("&"));
    }
    link
}

pub fn is_host(inner: &Inner, room_id: &str) -> bool {
    inner
        .rooms
        .read()
        .get(room_id)
        .map(|room| room.host_id == me(inner))
        .unwrap_or(false)
}

fn next_seq(inner: &Inner, room_id: &str) -> u64 {
    inner
        .messages
        .read()
        .get(room_id)
        .and_then(|messages| messages.iter().map(|message| message.seq).max())
        .unwrap_or(0)
        + 1
}

fn messages_for(inner: &Inner, room_id: &str) -> Vec<ChatMessage> {
    inner
        .messages
        .read()
        .get(room_id)
        .cloned()
        .unwrap_or_default()
}

pub(crate) fn sort_messages(messages: &mut [ChatMessage]) {
    messages.sort_by(|a, b| {
        a.seq
            .cmp(&b.seq)
            .then_with(|| a.created_at.cmp(&b.created_at))
    });
}

fn push_message(inner: &Inner, mut message: ChatMessage) -> ChatMessage {
    if message.seq == 0 {
        message.seq = next_seq(inner, &message.room_id);
    }
    {
        let mut all = inner.messages.write();
        let list = all.entry(message.room_id.clone()).or_default();
        if let Some(existing) = list.iter_mut().find(|entry| entry.id == message.id) {
            *existing = message.clone();
        } else {
            list.push(message.clone());
        }
        sort_messages(list);
    }
    inner.persist_messages(&message.room_id);
    inner.emit_messages(&message.room_id);
    message
}

pub fn system_message(inner: &Arc<Inner>, room_id: &str, text: &str) {
    let message = ChatMessage {
        id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
        room_id: room_id.to_string(),
        sender_id: "system".into(),
        sender_name: "SeekPlay".into(),
        sender_color: "#9685FF".into(),
        seq: 0,
        kind: "system".into(),
        text: text.to_string(),
        attachments: Vec::new(),
        reactions: Vec::new(),
        reply_to_id: None,
        created_at: now(),
        edited_at: None,
        deleted: false,
        pending: false,
    };
    let stored = push_message(inner, message);
    if is_host(inner, room_id) {
        net::broadcast_room(inner, room_id, Msg::Chat { message: stored });
    }
    inner.emit_state();
}

pub fn broadcast_state(inner: &Arc<Inner>, room_id: &str) {
    if !is_host(inner, room_id) {
        return;
    }
    let Some(mut room) = inner.rooms.read().get(room_id).cloned() else {
        return;
    };
    refresh_participants(inner, &mut room);
    inner
        .rooms
        .write()
        .insert(room_id.to_string(), room.clone());
    net::broadcast_room(
        inner,
        room_id,
        Msg::RoomState {
            room: guest_view(room),
            messages: Vec::new(),
        },
    );
    inner.emit_state();
}

fn guest_view(mut room: Room) -> Room {
    room.invite = None;
    if let Some(media) = room.media.as_mut() {
        // Guests play the host's stream instead of receiving a local filesystem path.
        media.local_path = None;
    }
    room
}

fn materialize_playback(room: &mut Room) {
    if !room.playback.playing {
        return;
    }
    let Ok(updated) = chrono::DateTime::parse_from_rfc3339(&room.playback.updated_at) else {
        return;
    };
    let elapsed_ms = (chrono::Utc::now().timestamp_millis() - updated.timestamp_millis()).max(0);
    let advance = (elapsed_ms as f64 * room.playback.rate).round() as i64;
    if advance > 0 {
        room.playback.position_ms = room.playback.position_ms.saturating_add(advance);
    }
    room.playback.updated_at = now();
}

pub fn handle_sync_request(inner: Arc<Inner>, room_id: &str, peer_id: &str) {
    if !is_host(&inner, room_id) {
        return;
    }
    let Some(mut room) = inner.rooms.read().get(room_id).cloned() else {
        return;
    };
    refresh_participants(&inner, &mut room);
    materialize_playback(&mut room);
    let messages = messages_for(&inner, room_id);
    net::send_to_sync(
        &inner,
        peer_id,
        Msg::RoomState {
            room: guest_view(room),
            messages,
        },
    );
}

fn refresh_participants(inner: &Inner, room: &mut Room) {
    let connections = inner.connections.read();
    let peers = inner.peers.read();
    for participant in &mut room.participants {
        if participant.role == "host" {
            participant.online = true;
            participant.transport = TransportKind::Tcp;
            participant.rtt_ms = Some(0.0);
            participant.quality = Quality::Excellent;
            continue;
        }
        let online = connections.contains_key(&participant.peer_id);
        participant.online = online;
        if let Some(peer) = peers.get(&participant.peer_id) {
            participant.username = peer.username.clone();
            participant.avatar_color = peer.avatar_color.clone();
            participant.avatar_data = peer.avatar_data.clone();
            participant.rtt_ms = peer.rtt_ms;
            participant.quality = peer.quality;
            participant.transport = if online {
                peer.transport
            } else {
                TransportKind::None
            };
        } else if !online {
            participant.transport = TransportKind::None;
            participant.quality = Quality::Unknown;
        }
    }
}

pub fn refresh_all_participants(inner: &Inner) {
    let mut rooms = inner.rooms.write();
    for room in rooms.values_mut() {
        refresh_participants(inner, room);
    }
}

pub fn create_room(inner: &Arc<Inner>, config: RoomConfig) -> Result<CreateRoomResult, String> {
    let name = config.name.trim();
    if name.is_empty() {
        return Err("Give the room a name".into());
    }
    let settings = inner.settings.read().clone();
    let host_id = me(inner);
    let host_name = my_name(inner);
    let port = inner.network.read().listen_port;
    if port == 0 {
        return Err("The local network listener is not running yet".into());
    }
    let host_address = net::primary_address();
    let code = crate::crypto::random_code();
    let token = crate::crypto::random_token(32);
    let room_id = format!("room_{}", uuid::Uuid::new_v4().simple());
    let relay_base = crate::relay::base(inner.as_ref());
    let link = join_link(&code, Some(&token), &host_address, port, Some(&relay_base));
    let created_at = now();

    let invite = Invite {
        room_id: room_id.clone(),
        code: code.clone(),
        token: token.clone(),
        link,
        host_address,
        host_port: port,
        created_at: created_at.clone(),
    };

    let room = Room {
        id: room_id.clone(),
        code: code.clone(),
        name: name.to_string(),
        description: config.description.trim().to_string(),
        host_id: host_id.clone(),
        host_name: host_name.clone(),
        created_at,
        max_participants: config.max_participants.clamp(2, 32),
        locked: !config.password.trim().is_empty(),
        discoverable: config.discoverable,
        playback_mode: config.playback_mode,
        permissions: config.permissions.clone(),
        participants: vec![Participant {
            peer_id: host_id,
            username: host_name,
            avatar_color: settings.avatar.color.clone(),
            avatar_data: crate::avatar::local_data(&settings),
            role: "host".into(),
            online: true,
            ready: true,
            transport: TransportKind::Tcp,
            rtt_ms: Some(0.0),
            quality: Quality::Excellent,
            position_ms: 0,
            buffering: false,
            joined_at: now(),
            drift_ms: None,
        }],
        media: None,
        playback: PlaybackState {
            control_peer_id: me(inner),
            ..PlaybackState::default()
        },
        queue: Vec::new(),
        invite: Some(invite.clone()),
        connected: true,
        relayed: false,
    };

    if !config.password.trim().is_empty() {
        inner
            .room_passwords
            .lock()
            .insert(room_id.clone(), config.password.trim().to_string());
    }
    inner.rooms.write().insert(room_id.clone(), room);
    *inner.active_room.write() = Some(room_id.clone());
    inner.activity.write().insert(
        0,
        activity("room", &format!("Created {name}"), Some(code.clone()), None),
    );
    inner.persist_activity();
    system_message(
        inner,
        &room_id,
        &format!(
            "{} started the room. Playback stays in sync automatically.",
            my_name(inner)
        ),
    );
    inner.emit_state();
    // Friends who are already connected do not repeat the handshake when a room
    // is created. Tell them the code so a later join can reuse this peer channel.
    net::broadcast_profile(inner);
    if !relay_base.trim().is_empty() {
        crate::relay::start_host(inner, &room_id, &invite.code, &invite.token, &relay_base);
    }
    let refresh = inner.clone();
    tauri::async_runtime::spawn(async move {
        let _ = net::refresh_discovery(refresh).await;
    });

    Ok(CreateRoomResult {
        room: inner
            .rooms
            .read()
            .get(&room_id)
            .cloned()
            .unwrap_or_else(|| Room {
                id: room_id.clone(),
                code,
                name: name.to_string(),
                description: String::new(),
                host_id: me(inner),
                host_name: my_name(inner),
                created_at: now(),
                max_participants: 8,
                locked: false,
                discoverable: false,
                playback_mode: PlaybackMode::SyncLocal,
                permissions: RoomPermissions::default(),
                participants: Vec::new(),
                media: None,
                playback: PlaybackState::default(),
                queue: Vec::new(),
                invite: None,
                connected: true,
                relayed: false,
            }),
        invite,
    })
}

fn activity(kind: &str, text: &str, detail: Option<String>, peer: Option<String>) -> ActivityEntry {
    ActivityEntry {
        id: format!("act_{}", uuid::Uuid::new_v4().simple()),
        kind: kind.to_string(),
        text: text.to_string(),
        detail,
        peer_name: peer,
        at: now(),
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn handle_join_request(
    inner: Arc<Inner>,
    peer_id: String,
    request_id: String,
    code: String,
    token: Option<String>,
    password: Option<String>,
    username: String,
    device_name: String,
    avatar_color: String,
    avatar_data: Option<String>,
) -> Result<(), String> {
    let avatar_data = crate::avatar::validated_peer_data(avatar_data);
    if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
        peer.username = username.clone();
        peer.device_name = device_name.clone();
        peer.avatar_color = avatar_color.clone();
        peer.avatar_data = avatar_data.clone();
    }
    let code = normalize_code(&code);
    let room = inner
        .rooms
        .read()
        .values()
        .find(|room| normalize_code(&room.code) == code)
        .cloned();
    let Some(room) = room else {
        net::send_to(
            &inner,
            &peer_id,
            Msg::RoomJoinResult {
                request_id,
                accepted: false,
                reason: Some("That room is no longer open".into()),
                room: None,
                messages: Vec::new(),
            },
        )
        .await;
        return Ok(());
    };
    if room.host_id != me(&inner) {
        return Ok(());
    }

    let already = room
        .participants
        .iter()
        .any(|participant| participant.peer_id == peer_id);
    let token_ok = token
        .as_deref()
        .map(|value| {
            room.invite
                .as_ref()
                .map(|invite| invite.token == value)
                .unwrap_or(false)
        })
        .unwrap_or(false);

    if !already && room.participants.len() >= room.max_participants as usize {
        net::send_to(
            &inner,
            &peer_id,
            Msg::RoomJoinResult {
                request_id,
                accepted: false,
                reason: Some("That room is full".into()),
                room: None,
                messages: Vec::new(),
            },
        )
        .await;
        return Ok(());
    }

    let stored_password = inner.room_passwords.lock().get(&room.id).cloned();
    if !already && !token_ok {
        if let Some(expected) = stored_password {
            let supplied = password.unwrap_or_default();
            if supplied != expected {
                net::send_to(
                    &inner,
                    &peer_id,
                    Msg::RoomJoinResult {
                        request_id,
                        accepted: false,
                        reason: Some("That password is not correct".into()),
                        room: None,
                        messages: Vec::new(),
                    },
                )
                .await;
                return Ok(());
            }
        }
    }

    if already {
        accept_guest(
            &inner,
            &room.id,
            &request_id,
            GuestProfile {
                peer_id: &peer_id,
                username: &username,
                device_name: &device_name,
                avatar_color: &avatar_color,
                avatar_data: avatar_data.as_deref(),
            },
        );
        return Ok(());
    }

    if token_ok {
        accept_guest(
            &inner,
            &room.id,
            &request_id,
            GuestProfile {
                peer_id: &peer_id,
                username: &username,
                device_name: &device_name,
                avatar_color: &avatar_color,
                avatar_data: avatar_data.as_deref(),
            },
        );
        return Ok(());
    }

    {
        let mut requests = inner.join_requests.write();
        if let Some(existing) = requests
            .iter_mut()
            .find(|entry| entry.room_id == room.id && entry.peer_id == peer_id)
        {
            existing.at = now();
            existing.username = username.clone();
            existing.device_name = device_name.clone();
            existing.avatar_color = avatar_color.clone();
            existing.avatar_data = avatar_data.clone();
        } else {
            requests.push(JoinRequest {
                id: format!("jr_{}", uuid::Uuid::new_v4().simple()),
                room_id: room.id.clone(),
                peer_id: peer_id.clone(),
                username: username.clone(),
                device_name: device_name.clone(),
                avatar_color: avatar_color.clone(),
                avatar_data: avatar_data.clone(),
                at: now(),
            });
        }
    }
    net::send_to(
        &inner,
        &peer_id,
        Msg::RoomJoinPending {
            request_id,
            room_name: room.name.clone(),
        },
    )
    .await;
    inner.toast(
        "Someone wants to join",
        &format!("{username} is waiting for approval in {}", room.name),
        "info",
    );
    inner.emit_state();
    Ok(())
}

struct GuestProfile<'a> {
    peer_id: &'a str,
    username: &'a str,
    device_name: &'a str,
    avatar_color: &'a str,
    avatar_data: Option<&'a str>,
}

fn accept_guest(inner: &Arc<Inner>, room_id: &str, request_id: &str, guest: GuestProfile<'_>) {
    let GuestProfile {
        peer_id,
        username,
        device_name,
        avatar_color,
        avatar_data,
    } = guest;
    let Some(mut room) = inner.rooms.read().get(room_id).cloned() else {
        return;
    };
    let display = if username.trim().is_empty() {
        "Guest".to_string()
    } else {
        username.trim().to_string()
    };
    let peer = inner.peers.read().get(peer_id).cloned();
    if let Some(participant) = room
        .participants
        .iter_mut()
        .find(|participant| participant.peer_id == peer_id)
    {
        participant.username = display.clone();
        participant.avatar_color = avatar_color.to_string();
        participant.avatar_data = avatar_data.map(str::to_string);
    } else {
        room.participants.push(Participant {
            peer_id: peer_id.to_string(),
            username: display.clone(),
            avatar_color: avatar_color.to_string(),
            avatar_data: avatar_data.map(str::to_string),
            role: "guest".into(),
            online: true,
            ready: false,
            transport: peer
                .as_ref()
                .map(|entry| entry.transport)
                .unwrap_or(TransportKind::Tcp),
            rtt_ms: peer.as_ref().and_then(|entry| entry.rtt_ms),
            quality: peer
                .as_ref()
                .map(|entry| entry.quality)
                .unwrap_or(Quality::Good),
            position_ms: 0,
            buffering: false,
            joined_at: now(),
            drift_ms: None,
        });
        room.participants
            .sort_by(|a, b| a.joined_at.cmp(&b.joined_at));
    }
    refresh_participants(inner, &mut room);
    materialize_playback(&mut room);
    inner
        .rooms
        .write()
        .insert(room_id.to_string(), room.clone());

    let messages = messages_for(inner, room_id);
    net::send_to_sync(
        inner,
        peer_id,
        Msg::RoomJoinResult {
            request_id: request_id.to_string(),
            accepted: true,
            reason: None,
            room: Some(guest_view(room.clone())),
            messages,
        },
    );
    inner
        .join_requests
        .write()
        .retain(|entry| !(entry.room_id == room_id && entry.peer_id == peer_id));
    inner.add_activity(
        "room",
        &format!("{display} joined {}", room.name),
        Some(device_name.to_string()),
        Some(display.clone()),
    );
    system_message(inner, room_id, &format!("{display} joined the room."));
    broadcast_state(inner, room_id);
}

pub fn respond_join_request(
    inner: &Arc<Inner>,
    request_id: &str,
    accept: bool,
) -> Result<(), String> {
    let request = {
        let mut requests = inner.join_requests.write();
        requests
            .iter()
            .position(|entry| entry.id == request_id)
            .map(|index| requests.remove(index))
    };
    let Some(request) = request else {
        return Err("That join request has already been handled".into());
    };
    if accept {
        let Some(room) = inner.rooms.read().get(&request.room_id).cloned() else {
            return Err("That room is no longer open".into());
        };
        if room.host_id != me(inner) {
            return Err("Only the host can admit guests".into());
        }
        accept_guest(
            inner,
            &request.room_id,
            &format!("approved_{}", request.id),
            GuestProfile {
                peer_id: &request.peer_id,
                username: &request.username,
                device_name: &request.device_name,
                avatar_color: &request.avatar_color,
                avatar_data: request.avatar_data.as_deref(),
            },
        );
    } else {
        net::send_to_sync(
            inner,
            &request.peer_id,
            Msg::RoomJoinResult {
                request_id: format!("declined_{}", request.id),
                accepted: false,
                reason: Some("The host declined the request".into()),
                room: None,
                messages: Vec::new(),
            },
        );
        inner.toast(
            "Request declined",
            &format!("{} was not admitted", request.username),
            "info",
        );
    }
    inner.emit_state();
    Ok(())
}

pub async fn join_room(inner: Arc<Inner>, input: JoinRoomInput) -> Result<JoinRoomResult, String> {
    let JoinRoomInput {
        code,
        link,
        address,
        password,
    } = input;
    let raw = code.or(link).or(address).unwrap_or_default();
    let parsed = parse_join_input(&raw)?;
    let code = normalize_code(&parsed.code);

    let relay_base = parsed
        .relay
        .clone()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| crate::relay::base(inner.as_ref()));

    let mut host_address = parsed.host.clone();
    let mut host_port = parsed.port;
    let mut host_peer = None;

    let candidate = inner
        .peers
        .read()
        .values()
        .find(|peer| {
            peer.room_code
                .as_deref()
                .map(|value| normalize_code(value) == code)
                .unwrap_or(false)
        })
        .cloned();
    if let Some(candidate) = candidate {
        if inner.connections.read().contains_key(&candidate.id) {
            // A friend reached by peer ID already has an authenticated, encrypted
            // channel. Join over it instead of opening another relay socket and
            // replacing the connection while the host is answering the request.
            host_peer = Some(candidate.id);
        } else if host_address.is_empty() {
            net::connect_peer(inner.clone(), &candidate.id).await?;
            host_address = candidate.address.clone();
            host_port = candidate.port;
            host_peer = Some(candidate.id);
        }
    }

    let peer_id = if let Some(peer_id) = host_peer
        .as_ref()
        .filter(|peer_id| inner.connections.read().contains_key(*peer_id))
    {
        peer_id.clone()
    } else if host_address.is_empty() || host_port == 0 {
        // The room code was not found on a connected peer or the local network,
        // so use the room's relay entry.
        crate::relay::join(&inner, &code, parsed.token.as_deref(), &relay_base).await?
    } else {
        if host_address == net::primary_address() && host_port == inner.network.read().listen_port {
            return Err("You are already hosting this room on this device".into());
        }
        match net::connect_addr(inner.clone(), &host_address, host_port, None).await {
            Ok(peer_id) => peer_id,
            Err(direct_error) => {
                if relay_base.trim().is_empty() {
                    return Err(direct_error);
                }
                crate::relay::join(&inner, &code, parsed.token.as_deref(), &relay_base)
                    .await
                    .map_err(|relay_error| {
                        format!("{direct_error} The relay also failed: {relay_error}")
                    })?
            }
        }
    };

    let remembered_link = join_link(
        &code,
        parsed.token.as_deref(),
        &host_address,
        host_port,
        Some(&relay_base),
    );
    remember_join_link(&inner, &peer_id, &code, remembered_link);

    let request_id = format!("join_{}", uuid::Uuid::new_v4().simple());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    inner.join_waiters.lock().insert(request_id.clone(), tx);

    let settings = inner.settings.read().clone();
    let sent = net::send_to_sync(
        &inner,
        &peer_id,
        Msg::RoomJoin {
            request_id: request_id.clone(),
            code: code.clone(),
            token: parsed.token.clone(),
            password: password.clone(),
            username: my_name(&inner),
            device_name: net::device_name(),
            avatar_color: settings.avatar.color.clone(),
            avatar_data: crate::avatar::local_data(&settings),
        },
    );
    if !sent {
        inner.join_waiters.lock().remove(&request_id);
        forget_join_link_if_unused(&inner, &peer_id, &code);
        return Err("The host connection closed before the request was sent".into());
    }

    let first = match tokio::time::timeout(Duration::from_secs(20), rx.recv()).await {
        Ok(Some(first)) => first,
        Ok(None) => {
            inner.join_waiters.lock().remove(&request_id);
            forget_join_link_if_unused(&inner, &peer_id, &code);
            return Err("The host closed the connection".into());
        }
        Err(_) => {
            inner.join_waiters.lock().remove(&request_id);
            forget_join_link_if_unused(&inner, &peer_id, &code);
            return Err("The host did not answer in time".into());
        }
    };

    match first {
        Msg::RoomJoinPending { room_name, .. } => {
            inner.join_waiters.lock().remove(&request_id);
            // Keep the private link while the host decides. Approval arrives as
            // a separate RoomJoinResult with a different request ID, and the
            // guest may also need to reconnect after being admitted.
            Ok(JoinRoomResult {
                room: placeholder_room(&code, &room_name, &peer_id),
                needs_approval: true,
            })
        }
        Msg::RoomJoinResult {
            accepted,
            reason,
            room,
            ..
        } => {
            inner.join_waiters.lock().remove(&request_id);
            if accepted {
                match room {
                    Some(room) => Ok(JoinRoomResult {
                        room,
                        needs_approval: false,
                    }),
                    None => {
                        forget_join_link_if_unused(&inner, &peer_id, &code);
                        Err("The host did not send the room state".into())
                    }
                }
            } else {
                forget_join_link_if_unused(&inner, &peer_id, &code);
                Err(reason.unwrap_or_else(|| "The host declined the request".into()))
            }
        }
        _ => {
            inner.join_waiters.lock().remove(&request_id);
            forget_join_link_if_unused(&inner, &peer_id, &code);
            Err("The host sent an unexpected response".into())
        }
    }
}

fn placeholder_room(code: &str, name: &str, host_id: &str) -> Room {
    Room {
        id: format!("pending_{}", uuid::Uuid::new_v4().simple()),
        code: code.to_string(),
        name: name.to_string(),
        description: String::new(),
        host_id: host_id.to_string(),
        host_name: "Host".into(),
        created_at: now(),
        max_participants: 8,
        locked: false,
        discoverable: false,
        playback_mode: PlaybackMode::SyncLocal,
        permissions: RoomPermissions::default(),
        participants: Vec::new(),
        media: None,
        playback: PlaybackState::default(),
        queue: Vec::new(),
        invite: None,
        connected: false,
        relayed: false,
    }
}

struct ParsedJoin {
    code: String,
    token: Option<String>,
    host: String,
    port: u16,
    relay: Option<String>,
}

fn parse_join_input(raw: &str) -> Result<ParsedJoin, String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("Enter a room code or invitation link".into());
    }
    if raw.to_lowercase().starts_with("seekplay://") {
        let rest = &raw["seekplay://".len()..];
        let rest = rest
            .strip_prefix("join/")
            .ok_or_else(|| "That invitation link is not a room link".to_string())?;
        let (code, query) = rest.split_once('?').unwrap_or((rest, ""));
        let code = normalize_code(code.trim_end_matches('/'));
        if code.is_empty() {
            return Err("The invitation link has no room code".into());
        }
        let mut token = None;
        let mut host = String::new();
        let mut port = 0u16;
        let mut relay = None;
        for pair in query.split('&').filter(|pair| !pair.is_empty()) {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            let value = urlencoding::decode(value)
                .map(|value| value.to_string())
                .unwrap_or_else(|_| value.to_string());
            match key {
                "t" => token = Some(value),
                "h" => host = value,
                "p" => port = value.parse().unwrap_or(0),
                "r" => relay = Some(value),
                _ => {}
            }
        }
        return Ok(ParsedJoin {
            code,
            token,
            host,
            port,
            relay,
        });
    }
    if raw.contains("://") {
        return Err("Only seekplay:// invitation links are supported".into());
    }
    Ok(ParsedJoin {
        code: normalize_code(raw),
        token: None,
        host: String::new(),
        port: 0,
        relay: None,
    })
}

pub fn leave_room(inner: &Arc<Inner>, room_id: &str) -> Result<(), String> {
    if is_host(inner, room_id) {
        return close_room(inner, room_id);
    }
    if let Some(room) = inner.rooms.read().get(room_id).cloned() {
        net::send_to_sync(
            inner,
            &room.host_id,
            Msg::RoomLeave {
                room_id: room_id.to_string(),
            },
        );
        forget_join_link(inner, &room.host_id, &room.code);
    }
    inner.rooms.write().remove(room_id);
    let mut active = inner.active_room.write();
    if active.as_deref() == Some(room_id) {
        *active = None;
    }
    drop(active);
    inner.emit_state();
    Ok(())
}

pub fn close_room(inner: &Arc<Inner>, room_id: &str) -> Result<(), String> {
    let room = inner
        .rooms
        .read()
        .get(room_id)
        .cloned()
        .ok_or_else(|| "That room is no longer open".to_string())?;
    if room.host_id != me(inner) {
        return leave_room(inner, room_id);
    }
    net::broadcast_room(
        inner,
        room_id,
        Msg::RoomClosed {
            room_id: room_id.to_string(),
        },
    );
    inner.rooms.write().remove(room_id);
    crate::relay::stop_host(inner, room_id);
    inner.room_passwords.lock().remove(room_id);
    inner
        .join_requests
        .write()
        .retain(|request| request.room_id != room_id);
    let mut active = inner.active_room.write();
    if active.as_deref() == Some(room_id) {
        *active = None;
    }
    drop(active);
    inner.add_activity(
        "room",
        &format!("Closed {}", room.name),
        Some(room.code),
        None,
    );
    inner.emit_state();
    net::broadcast_profile(inner);
    let refresh = inner.clone();
    tauri::async_runtime::spawn(async move {
        let _ = net::refresh_discovery(refresh).await;
    });
    Ok(())
}

pub fn handle_leave(inner: Arc<Inner>, room_id: &str, peer_id: &str) {
    let name = {
        let mut rooms = inner.rooms.write();
        let Some(room) = rooms.get_mut(room_id) else {
            return;
        };
        let name = room
            .participants
            .iter()
            .find(|participant| participant.peer_id == peer_id)
            .map(|participant| participant.username.clone())
            .unwrap_or_else(|| "A guest".into());
        room.participants
            .retain(|participant| participant.peer_id != peer_id);
        name
    };
    inner
        .join_requests
        .write()
        .retain(|request| !(request.room_id == room_id && request.peer_id == peer_id));
    system_message(&inner, room_id, &format!("{name} left the room."));
    broadcast_state(&inner, room_id);
}

pub fn handle_closed(inner: Arc<Inner>, room_id: &str) {
    let room = inner.rooms.write().remove(room_id);
    if let Some(room) = &room {
        forget_join_link(&inner, &room.host_id, &room.code);
    }
    let mut active = inner.active_room.write();
    if active.as_deref() == Some(room_id) {
        *active = None;
    }
    drop(active);
    let name = room
        .map(|room| room.name)
        .unwrap_or_else(|| "the room".into());
    inner.toast("Room closed", &format!("The host ended {name}"), "info");
    inner.emit_state();
}

pub fn handle_ready(inner: Arc<Inner>, room_id: &str, peer_id: &str, ready: bool) {
    if !is_host(&inner, room_id) {
        return;
    }
    if let Some(room) = inner.rooms.write().get_mut(room_id) {
        if let Some(participant) = room
            .participants
            .iter_mut()
            .find(|participant| participant.peer_id == peer_id)
        {
            participant.ready = ready;
        }
    }
    broadcast_state(&inner, room_id);
}

pub fn set_ready(inner: &Arc<Inner>, room_id: &str, ready: bool) -> Result<(), String> {
    let host = is_host(inner, room_id);
    let room = inner
        .rooms
        .read()
        .get(room_id)
        .cloned()
        .ok_or_else(|| "That room is no longer open".to_string())?;
    if host {
        if let Some(room) = inner.rooms.write().get_mut(room_id) {
            if let Some(participant) = room
                .participants
                .iter_mut()
                .find(|participant| participant.peer_id == me(inner))
            {
                participant.ready = ready;
            }
        }
        broadcast_state(inner, room_id);
    } else {
        net::send_to_sync(
            inner,
            &room.host_id,
            Msg::Ready {
                room_id: room_id.to_string(),
                ready,
            },
        );
    }
    inner.emit_state();
    Ok(())
}

pub fn set_room_media(inner: &Arc<Inner>, room_id: &str, path: &str) -> Result<(), String> {
    if !is_host(inner, room_id) {
        return Err("Only the host can choose the film".into());
    }
    if !Path::new(path).is_file() {
        return Err("That file is not available on this device".into());
    }
    let mut media = crate::media::room_media_for(inner, path);
    media.stream_url = crate::library_server::live_url(inner, room_id, path);
    let title = media.title.clone();
    {
        let mut rooms = inner.rooms.write();
        let room = rooms
            .get_mut(room_id)
            .ok_or_else(|| "That room is no longer open".to_string())?;
        room.media = Some(media);
        room.playback = PlaybackState {
            playing: false,
            position_ms: 0,
            rate: room.playback.rate,
            seq: room.playback.seq + 1,
            updated_at: now(),
            control_peer_id: room.host_id.clone(),
        };
        for participant in &mut room.participants {
            participant.position_ms = 0;
            participant.drift_ms = None;
        }
    }
    system_message(inner, room_id, &format!("The host selected “{title}”."));
    broadcast_state(inner, room_id);
    Ok(())
}

pub fn add_to_queue(inner: &Arc<Inner>, room_id: &str, path: &str) -> Result<(), String> {
    if !is_host(inner, room_id) {
        return Err("Only the host can change the queue".into());
    }
    let media = crate::media::room_media_for(inner, path);
    let item = QueueItem {
        id: format!("q_{}", uuid::Uuid::new_v4().simple()),
        media_id: media.media_id.clone(),
        title: media.title.clone(),
        file_name: media.file_name.clone(),
        added_by: my_name(inner),
        added_at: now(),
        size_bytes: media.size_bytes,
    };
    {
        let mut rooms = inner.rooms.write();
        let room = rooms
            .get_mut(room_id)
            .ok_or_else(|| "That room is no longer open".to_string())?;
        room.queue.push(item);
    }
    broadcast_state(inner, room_id);
    Ok(())
}

pub fn remove_from_queue(inner: &Arc<Inner>, room_id: &str, item_id: &str) -> Result<(), String> {
    if !is_host(inner, room_id) {
        return Err("Only the host can change the queue".into());
    }
    if let Some(room) = inner.rooms.write().get_mut(room_id) {
        room.queue.retain(|item| item.id != item_id);
    }
    broadcast_state(inner, room_id);
    Ok(())
}

pub fn play_queue_item(inner: &Arc<Inner>, room_id: &str, item_id: &str) -> Result<(), String> {
    if !is_host(inner, room_id) {
        return Err("Only the host can change the queue".into());
    }
    let item = inner
        .rooms
        .read()
        .get(room_id)
        .and_then(|room| room.queue.iter().find(|item| item.id == item_id).cloned())
        .ok_or_else(|| "That queued film is no longer available".to_string())?;
    let path = inner
        .library
        .read()
        .iter()
        .find(|media| media.id == item.media_id.clone().unwrap_or_default())
        .map(|media| media.path.clone())
        .or_else(|| {
            inner
                .library
                .read()
                .iter()
                .find(|media| {
                    Path::new(&media.path)
                        .file_name()
                        .map(|name| name.to_string_lossy().to_string())
                        .unwrap_or_default()
                        .eq_ignore_ascii_case(&item.file_name)
                })
                .map(|media| media.path.clone())
        });
    let Some(path) = path else {
        return Err("That film is not in your library anymore".into());
    };
    set_room_media(inner, room_id, &path)?;
    if let Some(room) = inner.rooms.write().get_mut(room_id) {
        room.queue.retain(|entry| entry.id != item_id);
    }
    broadcast_state(inner, room_id);
    Ok(())
}

pub fn update_room(inner: &Arc<Inner>, room_id: &str, config: RoomConfig) -> Result<(), String> {
    if !is_host(inner, room_id) {
        return Err("Only the host can change the room".into());
    }
    let name = config.name.trim();
    if name.is_empty() {
        return Err("Give the room a name".into());
    }
    if !config.keep_existing_password {
        if config.password.trim().is_empty() {
            inner.room_passwords.lock().remove(room_id);
        } else {
            inner
                .room_passwords
                .lock()
                .insert(room_id.to_string(), config.password.trim().to_string());
        }
    }
    if let Some(room) = inner.rooms.write().get_mut(room_id) {
        room.name = name.to_string();
        room.description = config.description.trim().to_string();
        room.max_participants = config.max_participants.clamp(2, 32);
        if !config.keep_existing_password {
            room.locked = !config.password.trim().is_empty();
        }
        room.discoverable = config.discoverable;
        room.playback_mode = config.playback_mode;
        room.permissions = config.permissions;
        if let Some(invite) = &mut room.invite {
            invite.code = room.code.clone();
        }
    }
    system_message(inner, room_id, "The host updated the room settings.");
    broadcast_state(inner, room_id);
    let refresh = inner.clone();
    tauri::async_runtime::spawn(async move {
        let _ = net::refresh_discovery(refresh).await;
    });
    Ok(())
}

pub fn playback_command(inner: &Arc<Inner>, command: PlaybackCommand) -> Result<(), String> {
    let room = inner
        .rooms
        .read()
        .get(&command.room_id)
        .cloned()
        .ok_or_else(|| "That room is no longer open".to_string())?;
    let host = room.host_id == me(inner);
    if !host && !room.permissions.guests_control_playback {
        return Err("The host has not given guests playback control".into());
    }
    let position_ms = command
        .position_ms
        .map(|value| value.max(0.0).round() as i64);
    if host {
        apply_playback(
            inner,
            &command.room_id,
            &command.action,
            position_ms,
            command.rate,
            0,
            &room.host_id,
            true,
        );
    } else {
        net::send_to_sync(
            inner,
            &room.host_id,
            Msg::Playback {
                room_id: command.room_id.clone(),
                action: command.action.clone(),
                position_ms,
                rate: command.rate,
                seq: 0,
                control_peer_id: me(inner),
                at: now(),
            },
        );
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn handle_playback(
    inner: Arc<Inner>,
    room_id: &str,
    peer_id: &str,
    action: &str,
    position_ms: Option<i64>,
    rate: Option<f64>,
    seq: u64,
    control_peer_id: &str,
    at: &str,
) {
    let host = is_host(&inner, room_id);
    if host {
        let allowed = inner
            .rooms
            .read()
            .get(room_id)
            .map(|room| room.permissions.guests_control_playback)
            .unwrap_or(false);
        if !allowed {
            return;
        }
        let _ = peer_id;
        apply_playback(
            &inner,
            room_id,
            action,
            position_ms,
            rate,
            seq,
            control_peer_id,
            true,
        );
        let _ = at;
    } else {
        apply_playback(
            &inner,
            room_id,
            action,
            position_ms,
            rate,
            seq,
            control_peer_id,
            false,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn apply_playback(
    inner: &Arc<Inner>,
    room_id: &str,
    action: &str,
    position_ms: Option<i64>,
    rate: Option<f64>,
    seq: u64,
    control_peer_id: &str,
    host: bool,
) {
    let mut room = match inner.rooms.read().get(room_id).cloned() {
        Some(room) => room,
        None => return,
    };
    let current = room.playback.clone();
    let mut playing = current.playing;
    let mut position = position_ms.unwrap_or(current.position_ms);
    match action {
        "play" => playing = true,
        "pause" => playing = false,
        "seek" => {}
        "rate" => {}
        "stop" => {
            playing = false;
            position = 0;
        }
        _ => return,
    }
    let rate = rate.unwrap_or(current.rate).clamp(0.25, 4.0);
    room.playback = PlaybackState {
        playing,
        position_ms: position.max(0),
        rate,
        seq: if host {
            current.seq.saturating_add(1).max(seq)
        } else {
            seq.max(current.seq)
        },
        updated_at: now(),
        control_peer_id: control_peer_id.to_string(),
    };
    inner
        .rooms
        .write()
        .insert(room_id.to_string(), room.clone());
    if host {
        net::broadcast_room(
            inner,
            room_id,
            Msg::Playback {
                room_id: room_id.to_string(),
                action: action.to_string(),
                position_ms: Some(room.playback.position_ms),
                rate: Some(room.playback.rate),
                seq: room.playback.seq,
                control_peer_id: control_peer_id.to_string(),
                at: room.playback.updated_at.clone(),
            },
        );
    }
    inner.emit_state();
}

pub fn handle_position(inner: Arc<Inner>, room_id: &str, peer_id: &str, position_ms: i64) {
    if !is_host(&inner, room_id) {
        return;
    }
    let now_ms = chrono::Utc::now().timestamp_millis();
    let mut changed = false;
    if let Some(room) = inner.rooms.write().get_mut(room_id) {
        let expected = {
            let updated = chrono::DateTime::parse_from_rfc3339(&room.playback.updated_at)
                .map(|value| value.timestamp_millis())
                .unwrap_or(now_ms);
            let elapsed = if room.playback.playing {
                (now_ms - updated).max(0) as f64 * room.playback.rate
            } else {
                0.0
            };
            room.playback.position_ms + elapsed as i64
        };
        if let Some(participant) = room
            .participants
            .iter_mut()
            .find(|participant| participant.peer_id == peer_id)
        {
            participant.position_ms = position_ms;
            participant.drift_ms = Some(position_ms - expected);
            participant.buffering = false;
            changed = true;
        }
    }
    if changed {
        inner.emit_state();
    }
}

pub fn report_position(inner: &Arc<Inner>, room_id: &str, position_ms: i64) {
    if is_host(inner, room_id) {
        handle_position(inner.clone(), room_id, &me(inner), position_ms);
        return;
    }
    if let Some(room) = inner.rooms.read().get(room_id) {
        net::send_to_sync(
            inner,
            &room.host_id,
            Msg::Position {
                room_id: room_id.to_string(),
                position_ms,
            },
        );
    }
}

fn attachment_kind(mime: &str) -> AttachmentKind {
    if mime.starts_with("image/") {
        AttachmentKind::Image
    } else if mime.starts_with("audio/") {
        AttachmentKind::Audio
    } else if mime.starts_with("video/") {
        AttachmentKind::Video
    } else {
        AttachmentKind::File
    }
}

pub fn send_chat(inner: &Arc<Inner>, room_id: &str, draft: ChatDraft) -> Result<(), String> {
    let room = inner
        .rooms
        .read()
        .get(room_id)
        .cloned()
        .ok_or_else(|| "That room is no longer open".to_string())?;
    let host = room.host_id == me(inner);
    if !host && !room.permissions.guests_can_chat {
        return Err("The host has disabled guest chat".into());
    }
    let text = draft.text.trim().to_string();
    if text.is_empty() && draft.attachments.is_empty() {
        return Err("Write a message first".into());
    }
    let max_bytes = room.permissions.max_file_mb as u64 * 1024 * 1024;
    let mut attachments = Vec::new();
    let mut offers = Vec::new();

    for item in draft.attachments {
        let path = Path::new(&item.path);
        if !path.is_file() {
            return Err(format!("{} is no longer available", item.name));
        }
        let size = std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
        if size > max_bytes {
            return Err(format!(
                "{} is larger than the {} MB room limit",
                item.name, room.permissions.max_file_mb
            ));
        }
        let mime = if item.mime.trim().is_empty() {
            mime_guess::from_path(path)
                .first_or_octet_stream()
                .to_string()
        } else {
            item.mime.clone()
        };
        let kind = attachment_kind(&mime);
        if kind == AttachmentKind::Image && !host && !room.permissions.guests_can_share_images {
            return Err("The host has disabled guest image sharing".into());
        }
        if kind != AttachmentKind::Image && !host && !room.permissions.guests_can_share_files {
            return Err("The host has disabled guest file sharing".into());
        }
        let attachment_id = format!("att_{}", uuid::Uuid::new_v4().simple());
        let transfer_id = format!("tr_{}", uuid::Uuid::new_v4().simple());
        let has_peers = room.participants.len() > 1;
        let transfer = if has_peers {
            Some(Transfer {
                id: transfer_id.clone(),
                direction: TransferDirection::Outgoing,
                peer_id: "room".into(),
                peer_name: "Room".into(),
                file_name: item.name.clone(),
                size_bytes: size,
                transferred_bytes: 0,
                speed_bps: 0.0,
                state: TransferState::AwaitingApproval,
                hash: None,
                verified: false,
                destination: None,
                error: None,
                created_at: now(),
                updated_at: now(),
                kind: match kind {
                    AttachmentKind::Image => TransferKind::Image,
                    AttachmentKind::Video => TransferKind::Media,
                    _ => TransferKind::File,
                },
            })
        } else {
            None
        };
        if let Some(transfer) = transfer {
            inner.transfer_io.lock().insert(
                transfer_id.clone(),
                crate::state::TransferIo::Outgoing {
                    path: Path::new(&item.path).to_path_buf(),
                },
            );
            inner.transfers.write().push(transfer);
            offers.push(Msg::TransferOffer {
                transfer_id: transfer_id.clone(),
                room_id: room_id.to_string(),
                message_id: String::new(),
                attachment_id: attachment_id.clone(),
                file_name: item.name.clone(),
                size,
                kind: format!("{kind:?}").to_lowercase(),
            });
        }
        attachments.push(Attachment {
            id: attachment_id,
            name: item.name,
            mime,
            size_bytes: size,
            kind,
            width: None,
            height: None,
            transfer_id: if has_peers { Some(transfer_id) } else { None },
            local_path: Some(item.path),
            data_url: None,
            hash: None,
            state: AttachmentState::Ready,
            progress: 100.0,
        });
    }

    let message = ChatMessage {
        id: format!("msg_{}", uuid::Uuid::new_v4().simple()),
        room_id: room_id.to_string(),
        sender_id: me(inner),
        sender_name: my_name(inner),
        sender_color: inner.settings.read().avatar.color.clone(),
        seq: 0,
        kind: "text".into(),
        text,
        attachments,
        reactions: Vec::new(),
        reply_to_id: draft.reply_to_id,
        created_at: now(),
        edited_at: None,
        deleted: false,
        pending: !host,
    };
    let stored = push_message(inner, message);
    for offer in &mut offers {
        if let Msg::TransferOffer { message_id, .. } = offer {
            *message_id = stored.id.clone();
        }
    }
    if host {
        net::broadcast_room(
            inner,
            room_id,
            Msg::Chat {
                message: stored.clone(),
            },
        );
    } else {
        net::send_to_sync(
            inner,
            &room.host_id,
            Msg::Chat {
                message: stored.clone(),
            },
        );
    }
    for offer in offers {
        net::broadcast_room(inner, room_id, offer);
    }
    inner.emit_state();
    Ok(())
}

pub fn handle_chat(inner: Arc<Inner>, mut message: ChatMessage) {
    let host = is_host(&inner, &message.room_id);
    if host {
        let existing = inner
            .messages
            .read()
            .get(&message.room_id)
            .and_then(|list| list.iter().find(|entry| entry.id == message.id).cloned());
        if let Some(existing) = existing {
            net::send_to_sync(
                &inner,
                &existing.sender_id,
                Msg::ChatAck {
                    room_id: existing.room_id.clone(),
                    seq: existing.seq,
                    message_id: existing.id.clone(),
                },
            );
            return;
        }
        message.seq = next_seq(&inner, &message.room_id);
        message.pending = false;
        let stored = push_message(&inner, message);
        net::broadcast_room(
            &inner,
            &stored.room_id,
            Msg::Chat {
                message: stored.clone(),
            },
        );
        net::send_to_sync(
            &inner,
            &stored.sender_id,
            Msg::ChatAck {
                room_id: stored.room_id.clone(),
                seq: stored.seq,
                message_id: stored.id.clone(),
            },
        );
        inner.add_activity(
            "chat",
            "New room message",
            None,
            Some(stored.sender_name.clone()),
        );
        inner.emit_state();
    } else {
        message.pending = false;
        push_message(&inner, message);
        inner.emit_state();
    }
}

pub fn edit_message(
    inner: &Arc<Inner>,
    room_id: &str,
    message_id: &str,
    text: &str,
) -> Result<(), String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("A message cannot be empty".into());
    }
    let host = is_host(inner, room_id);
    let mine = inner
        .messages
        .read()
        .get(room_id)
        .and_then(|list| list.iter().find(|message| message.id == message_id))
        .map(|message| message.sender_id == me(inner))
        .unwrap_or(false);
    if !host && !mine {
        return Err("You can only edit your own messages".into());
    }
    let edited_at = now();
    apply_edit(inner, room_id, message_id, text, &edited_at);
    if !host {
        if let Some(room) = inner.rooms.read().get(room_id) {
            net::send_to_sync(
                inner,
                &room.host_id,
                Msg::ChatEdit {
                    room_id: room_id.to_string(),
                    message_id: message_id.to_string(),
                    text: text.to_string(),
                    edited_at,
                },
            );
        }
    }
    Ok(())
}

pub fn apply_edit(
    inner: &Arc<Inner>,
    room_id: &str,
    message_id: &str,
    text: &str,
    edited_at: &str,
) {
    {
        let mut all = inner.messages.write();
        if let Some(list) = all.get_mut(room_id) {
            if let Some(message) = list.iter_mut().find(|message| message.id == message_id) {
                message.text = text.to_string();
                message.edited_at = Some(edited_at.to_string());
            }
        }
    }
    inner.persist_messages(room_id);
    inner.emit_messages(room_id);
    if is_host(inner, room_id) {
        net::broadcast_room(
            inner,
            room_id,
            Msg::ChatEdit {
                room_id: room_id.to_string(),
                message_id: message_id.to_string(),
                text: text.to_string(),
                edited_at: edited_at.to_string(),
            },
        );
    }
    inner.emit_state();
}

pub fn delete_message(inner: &Arc<Inner>, room_id: &str, message_id: &str) -> Result<(), String> {
    let host = is_host(inner, room_id);
    let mine = inner
        .messages
        .read()
        .get(room_id)
        .and_then(|list| list.iter().find(|message| message.id == message_id))
        .map(|message| message.sender_id == me(inner))
        .unwrap_or(false);
    if !host && !mine {
        return Err("You can only delete your own messages".into());
    }
    apply_delete(inner, room_id, message_id);
    if !host {
        if let Some(room) = inner.rooms.read().get(room_id) {
            net::send_to_sync(
                inner,
                &room.host_id,
                Msg::ChatDelete {
                    room_id: room_id.to_string(),
                    message_id: message_id.to_string(),
                },
            );
        }
    }
    Ok(())
}

pub fn apply_delete(inner: &Arc<Inner>, room_id: &str, message_id: &str) {
    {
        let mut all = inner.messages.write();
        if let Some(list) = all.get_mut(room_id) {
            if let Some(message) = list.iter_mut().find(|message| message.id == message_id) {
                message.deleted = true;
                message.text.clear();
                message.attachments.clear();
                message.reactions.clear();
            }
        }
    }
    inner.persist_messages(room_id);
    inner.emit_messages(room_id);
    if is_host(inner, room_id) {
        net::broadcast_room(
            inner,
            room_id,
            Msg::ChatDelete {
                room_id: room_id.to_string(),
                message_id: message_id.to_string(),
            },
        );
    }
    inner.emit_state();
}

pub fn toggle_reaction(
    inner: &Arc<Inner>,
    room_id: &str,
    message_id: &str,
    emoji: &str,
) -> Result<(), String> {
    let peer_id = me(inner);
    let active = inner
        .messages
        .read()
        .get(room_id)
        .and_then(|list| list.iter().find(|message| message.id == message_id))
        .map(|message| {
            message
                .reactions
                .iter()
                .find(|reaction| reaction.emoji == emoji)
                .map(|reaction| !reaction.peer_ids.contains(&peer_id))
                .unwrap_or(true)
        })
        .ok_or_else(|| "That message is no longer available".to_string())?;
    apply_reaction(inner, room_id, message_id, emoji, &peer_id, active);
    if !is_host(inner, room_id) {
        if let Some(room) = inner.rooms.read().get(room_id) {
            net::send_to_sync(
                inner,
                &room.host_id,
                Msg::ChatReaction {
                    room_id: room_id.to_string(),
                    message_id: message_id.to_string(),
                    emoji: emoji.to_string(),
                    peer_id,
                    active,
                },
            );
        }
    }
    Ok(())
}

pub fn apply_reaction(
    inner: &Arc<Inner>,
    room_id: &str,
    message_id: &str,
    emoji: &str,
    peer_id: &str,
    active: bool,
) {
    {
        let mut all = inner.messages.write();
        if let Some(list) = all.get_mut(room_id) {
            if let Some(message) = list.iter_mut().find(|message| message.id == message_id) {
                if let Some(reaction) = message
                    .reactions
                    .iter_mut()
                    .find(|reaction| reaction.emoji == emoji)
                {
                    if active {
                        if !reaction.peer_ids.iter().any(|value| value == peer_id) {
                            reaction.peer_ids.push(peer_id.to_string());
                        }
                    } else {
                        reaction.peer_ids.retain(|value| value != peer_id);
                    }
                } else if active {
                    message.reactions.push(Reaction {
                        emoji: emoji.to_string(),
                        peer_ids: vec![peer_id.to_string()],
                    });
                }
                message
                    .reactions
                    .retain(|reaction| !reaction.peer_ids.is_empty());
            }
        }
    }
    inner.persist_messages(room_id);
    inner.emit_messages(room_id);
    if is_host(inner, room_id) {
        net::broadcast_room(
            inner,
            room_id,
            Msg::ChatReaction {
                room_id: room_id.to_string(),
                message_id: message_id.to_string(),
                emoji: emoji.to_string(),
                peer_id: peer_id.to_string(),
                active,
            },
        );
    }
    inner.emit_state();
}

pub fn invite_friend_to_room(
    inner: &Arc<Inner>,
    room_id: &str,
    peer_id: &str,
) -> Result<(), String> {
    let room = inner
        .rooms
        .read()
        .get(room_id)
        .cloned()
        .ok_or_else(|| "That room is no longer open".to_string())?;
    if room.host_id != me(inner) {
        return Err("Only the host can invite people".into());
    }
    let invite = room
        .invite
        .clone()
        .ok_or_else(|| "This room has no invitation token".to_string())?;
    if !inner.connections.read().contains_key(peer_id) {
        return Err("That friend is offline right now".into());
    }
    let sent = net::send_to_sync(
        inner,
        peer_id,
        Msg::Invite {
            room_id: room.id.clone(),
            room_name: room.name.clone(),
            code: invite.code.clone(),
            token: invite.token.clone(),
            address: invite.host_address.clone(),
            port: invite.host_port,
            host_name: my_name(inner),
        },
    );
    if !sent {
        return Err("The invitation could not be delivered".into());
    }
    inner.log("info", format!("Invitation sent to {peer_id}"));
    Ok(())
}

pub fn room_messages(
    inner: &Inner,
    room_id: &str,
    before: Option<&str>,
    limit: usize,
) -> Vec<ChatMessage> {
    let mut list = messages_for(inner, room_id);
    if let Some(before) = before {
        if let Some(index) = list.iter().position(|message| message.id == before) {
            list.truncate(index);
        }
    }
    let limit = limit.clamp(1, 500);
    if list.len() > limit {
        list = list.split_off(list.len() - limit);
    }
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_room_codes() {
        assert_eq!(normalize_code(" p7qx-42 "), "P7QX-42");
        assert_eq!(normalize_code("#P7QX-42"), "P7QX-42");
        assert_eq!(normalize_code(""), "");
    }

    #[test]
    fn parses_invite_links_without_trusting_the_code() {
        let parsed =
            parse_join_input("seekplay://join/p7qx-42?t=abc123&h=192.168.1.5&p=47820").unwrap();
        assert_eq!(parsed.code, "P7QX-42");
        assert_eq!(parsed.token.as_deref(), Some("abc123"));
        assert_eq!(parsed.host, "192.168.1.5");
        assert_eq!(parsed.port, 47820);
    }

    #[test]
    fn parses_plain_room_codes() {
        let parsed = parse_join_input("  p7qx-42 ").unwrap();
        assert_eq!(parsed.code, "P7QX-42");
        assert!(parsed.token.is_none());
        assert!(parsed.host.is_empty());
        assert_eq!(parsed.port, 0);
    }

    #[test]
    fn rejects_empty_and_foreign_inputs() {
        assert!(parse_join_input("   ").is_err());
        assert!(parse_join_input("https://example.com/join").is_err());
        assert!(parse_join_input("seekplay://other/abc").is_err());
    }

    #[test]
    fn join_links_keep_token_host_port_and_relay_for_rejoin() {
        let link = join_link(
            "P7QX-42",
            Some("abc&123"),
            "192.168.1.5",
            47820,
            Some("https://relay.example/ws?tenant=a&b=c"),
        );
        let parsed = parse_join_input(&link).unwrap();
        assert_eq!(parsed.code, "P7QX-42");
        assert_eq!(parsed.token.as_deref(), Some("abc&123"));
        assert_eq!(parsed.host, "192.168.1.5");
        assert_eq!(parsed.port, 47820);
        assert_eq!(
            parsed.relay.as_deref(),
            Some("https://relay.example/ws?tenant=a&b=c")
        );
    }

    #[test]
    fn bare_rejoin_links_keep_only_the_room_code() {
        let link = join_link("P7QX-42", None, "", 0, None);
        assert_eq!(link, "seekplay://join/P7QX-42");
        let parsed = parse_join_input(&link).unwrap();
        assert_eq!(parsed.code, "P7QX-42");
        assert!(parsed.token.is_none());
        assert!(parsed.host.is_empty());
        assert_eq!(parsed.port, 0);
        assert!(parsed.relay.is_none());
    }
}

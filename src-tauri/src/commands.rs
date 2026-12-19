use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use tauri::State;

use crate::model::*;
use crate::net;
use crate::protocol::Msg;
use crate::room;
use crate::state::{now, AppState, Inner};
use crate::transfer;

fn inner(state: &State<'_, AppState>) -> Arc<Inner> {
    state.inner.clone()
}

pub fn ensure_friend(inner: &Arc<Inner>, peer: &Peer) {
    let timestamp = now();
    {
        let mut friends = inner.friends.write();
        if let Some(friend) = friends.iter_mut().find(|friend| friend.peer_id == peer.id) {
            friend.username = peer.username.clone();
            friend.device_name = peer.device_name.clone();
            friend.avatar_color = peer.avatar_color.clone();
            friend.avatar_data = peer.avatar_data.clone();
            friend.last_seen = timestamp.clone();
        } else {
            friends.push(Friend {
                peer_id: peer.id.clone(),
                username: peer.username.clone(),
                device_name: peer.device_name.clone(),
                avatar_color: peer.avatar_color.clone(),
                avatar_data: peer.avatar_data.clone(),
                added_at: timestamp.clone(),
                last_seen: timestamp.clone(),
                favorite: false,
                blocked: false,
            });
        }
    }
    if let Some(entry) = inner.peers.write().get_mut(&peer.id) {
        entry.friend = true;
        entry.request_pending = false;
        entry.last_seen = timestamp;
    }
    inner.persist_friends();
}

#[tauri::command]
pub fn get_snapshot(state: State<'_, AppState>) -> AppSnapshot {
    inner(&state).snapshot()
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let previous = inner.settings.read().clone();
    *inner.settings.write() = settings.clone();
    inner.persist_settings();

    if previous.launch_on_startup != settings.launch_on_startup {
        apply_autostart(&inner, settings.launch_on_startup);
    }

    let discovery_changed =
        previous.network.discovery_enabled != settings.network.discovery_enabled;
    let identity_changed = previous.username != settings.username
        || previous.avatar.value != settings.avatar.value
        || previous.avatar.color != settings.avatar.color;
    if discovery_changed || identity_changed {
        if let Err(error) = net::refresh_discovery(inner.clone()).await {
            inner.toast("Discovery could not restart", &error, "danger");
        }
    }
    if identity_changed {
        share_profile(&inner);
    }
    inner.emit_state();
    Ok(inner.snapshot())
}

fn share_profile(inner: &Arc<Inner>) {
    net::broadcast_profile(inner);
    let me = inner.identity.read().model.peer_id.clone();
    let settings = inner.settings.read().clone();
    let avatar_data = crate::avatar::local_data(&settings);
    let hosted: Vec<String> = {
        let mut rooms = inner.rooms.write();
        rooms
            .values_mut()
            .filter(|room| room.host_id == me)
            .map(|room| {
                if let Some(host) = room
                    .participants
                    .iter_mut()
                    .find(|participant| participant.peer_id == me)
                {
                    host.username = settings.username.clone();
                    host.avatar_color = settings.avatar.color.clone();
                    host.avatar_data = avatar_data.clone();
                }
                room.id.clone()
            })
            .collect()
    };
    for room_id in hosted {
        room::broadcast_state(inner, &room_id);
    }
}

#[cfg(desktop)]
fn apply_autostart(inner: &Arc<Inner>, enabled: bool) {
    use tauri_plugin_autostart::ManagerExt;
    let manager = inner.app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    match result {
        Ok(()) => inner.log(
            "info",
            if enabled {
                "Launch at startup enabled"
            } else {
                "Launch at startup disabled"
            },
        ),
        Err(error) => {
            inner.log(
                "warn",
                format!("Could not change launch at startup: {error}"),
            );
            inner.toast(
                "Startup setting not applied",
                &format!("Windows did not accept the change: {error}"),
                "danger",
            );
        }
    }
}

#[cfg(mobile)]
fn apply_autostart(_inner: &Arc<Inner>, _enabled: bool) {}

#[tauri::command]
pub async fn complete_onboarding(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let mut next = settings;
    next.onboarded = true;
    let launch_on_startup = next.launch_on_startup;
    *inner.settings.write() = next;
    inner.persist_settings();
    if launch_on_startup {
        apply_autostart(&inner, true);
    }
    if !inner.network.read().lan_active {
        let _ = net::start(inner.clone()).await;
    }
    if let Err(error) = net::refresh_discovery(inner.clone()).await {
        inner.toast("Discovery could not start", &error, "danger");
    }
    share_profile(&inner);
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn set_network_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner.settings.write().network.discovery_enabled = enabled;
    inner.persist_settings();
    net::refresh_discovery(inner.clone()).await?;
    inner.log(
        "info",
        if enabled {
            "Local discovery enabled"
        } else {
            "Local discovery disabled"
        },
    );
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn restart_network(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    net::start(inner.clone()).await?;
    inner.log("info", "Network listener restarted");
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn refresh_peers(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    net::refresh_discovery(inner.clone()).await?;
    let manual = inner.settings.read().network.manual_peers.clone();
    let mut attempts = Vec::new();
    for address in manual {
        let Ok((host, port)) = net::parse_address(&address) else {
            continue;
        };
        if net::address_is_paused(&inner, &host, port)
            || net::connected_peer_at(&inner, &host, port).is_some()
        {
            continue;
        }
        let target = inner.clone();
        let placeholder = net::manual_peer_id(&host, port);
        attempts.push(async move {
            let _ = tokio::time::timeout(
                Duration::from_secs(4),
                net::connect_addr(target, &host, port, Some(&placeholder)),
            )
            .await;
        });
    }
    futures_util::future::join_all(attempts).await;
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn add_manual_peer(
    state: State<'_, AppState>,
    address: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let (host, port) = net::parse_address(&address)?;
    // Adding an address is explicit, so it may reconnect a paused peer. If it
    // already has a live socket, keep that connection instead of replacing it.
    if let Some(peer_id) = net::connected_peer_at(&inner, &host, port) {
        inner.paused_peers.write().remove(&peer_id);
        net::remember_manual_address(&inner, &address)?;
        inner.emit_state();
        return Ok(inner.snapshot());
    }
    inner
        .paused_peers
        .write()
        .remove(&net::manual_peer_id(&host, port));
    let placeholder = net::manual_peer_id(&host, port);
    match tokio::time::timeout(
        Duration::from_secs(8),
        net::connect_addr(inner.clone(), &host, port, Some(&placeholder)),
    )
    .await
    {
        Ok(Ok(_)) => {}
        Ok(Err(error)) => return Err(error),
        Err(_) => return Err("The peer did not answer in time".into()),
    }
    net::remember_manual_address(&inner, &address)?;
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn remove_manual_peer(
    state: State<'_, AppState>,
    address: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    net::remove_manual(&inner, &address);
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn connect_peer(
    state: State<'_, AppState>,
    peer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner.paused_peers.write().remove(&peer_id);
    net::connect_peer(inner.clone(), &peer_id).await?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn disconnect_peer(state: State<'_, AppState>, peer_id: String) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner.paused_peers.write().insert(peer_id.clone());
    if inner.connections.read().contains_key(&peer_id) {
        net::send_to_sync(&inner, &peer_id, Msg::PresencePaused);
    }
    inner.connections.write().remove(&peer_id);
    inner.outgoing_requests.write().remove(&peer_id);
    if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
        peer.request_pending = false;
        net::reset_peer_presence(peer);
    }
    inner.emit_state();
    Ok(inner.snapshot())
}

/// Queue an outgoing request so it survives a restart and is retried until the
/// other side answers.
fn queue_friend_request(inner: &Arc<Inner>, peer_id: &str, request_id: &str) {
    let peer = inner.peers.read().get(peer_id).cloned();
    let mut queue = inner.pending_friend_requests.write();
    let timestamp = now();
    if let Some(entry) = queue.iter_mut().find(|entry| entry.peer_id == peer_id) {
        entry.request_id = request_id.to_string();
        entry.at = timestamp;
        entry.last_connection = None;
        if let Some(peer) = &peer {
            entry.username = peer.username.clone();
            entry.device_name = peer.device_name.clone();
        }
    } else {
        queue.push(PendingFriendRequest {
            peer_id: peer_id.to_string(),
            request_id: request_id.to_string(),
            username: peer
                .as_ref()
                .map(|peer| peer.username.clone())
                .unwrap_or_default(),
            device_name: peer
                .as_ref()
                .map(|peer| peer.device_name.clone())
                .unwrap_or_default(),
            at: timestamp,
            last_connection: None,
        });
    }
    drop(queue);
    inner
        .outgoing_requests
        .write()
        .insert(peer_id.to_string(), request_id.to_string());
    inner.persist_pending_friend_requests();
}

/// Stop retrying a request. Used after an answer, a cancel or a block.
pub(crate) fn clear_pending_friend_request(inner: &Arc<Inner>, peer_id: &str) {
    let removed = {
        let mut queue = inner.pending_friend_requests.write();
        let before = queue.len();
        queue.retain(|entry| entry.peer_id != peer_id);
        before != queue.len()
    };
    inner.outgoing_requests.write().remove(peer_id);
    if let Some(peer) = inner.peers.write().get_mut(peer_id) {
        peer.request_pending = false;
    }
    if removed {
        inner.persist_pending_friend_requests();
    }
}

fn outgoing_request(inner: &Arc<Inner>, request_id: String) -> FriendRequest {
    let settings = inner.settings.read().clone();
    FriendRequest {
        id: request_id,
        peer_id: inner.identity.read().model.peer_id.clone(),
        username: if settings.username.trim().is_empty() {
            "A nearby device".into()
        } else {
            settings.username.clone()
        },
        device_name: net::device_name(),
        avatar_color: settings.avatar.color.clone(),
        avatar_data: crate::avatar::local_data(&settings),
        at: now(),
    }
}

/// Deliver every queued request whose peer is connected right now.
///
/// Called whenever a connection is registered, so a friend who comes online
/// after a request was queued receives it without either person doing anything.
pub(crate) fn flush_pending_friend_requests(inner: &Arc<Inner>) {
    let pending = inner.pending_friend_requests.read().clone();
    if pending.is_empty() {
        return;
    }
    let connection_ids: HashMap<String, String> = inner
        .connections
        .read()
        .iter()
        .map(|(peer_id, connection)| (peer_id.clone(), connection.id.clone()))
        .collect();
    let friends: Vec<String> = inner
        .friends
        .read()
        .iter()
        .map(|friend| friend.peer_id.clone())
        .collect();
    let me = inner.identity.read().model.peer_id.clone();
    let mut delivered = 0usize;
    for entry in pending {
        if friends.iter().any(|peer| peer == &entry.peer_id) {
            clear_pending_friend_request(inner, &entry.peer_id);
            continue;
        }
        let Some(connection_id) = connection_ids.get(&entry.peer_id) else {
            continue;
        };
        if entry.last_connection.as_deref() == Some(connection_id.as_str()) {
            continue;
        }
        if entry.peer_id == me || inner.is_blocked(&entry.peer_id) {
            continue;
        }
        let request = outgoing_request(inner, entry.request_id.clone());
        if net::send_to_sync(inner, &entry.peer_id, Msg::FriendRequest { request }) {
            if let Some(saved) = inner
                .pending_friend_requests
                .write()
                .iter_mut()
                .find(|saved| saved.peer_id == entry.peer_id)
            {
                saved.last_connection = Some(connection_id.clone());
            }
            delivered += 1;
        }
    }
    if delivered > 0 {
        inner.log(
            "info",
            format!("Delivered {delivered} queued friend request(s)"),
        );
        inner.emit_state();
    }
}

/// Dial a peer (directly or over the relay) and deliver a friend request.
///
/// The request is saved before dialing. An offline friend therefore gets the
/// request later instead of the add failing, and the same request is retried
/// after reconnects until it is accepted or declined.
async fn send_friend_request(inner: &Arc<Inner>, peer_id: &str) -> Result<(), String> {
    let me = inner.identity.read().model.peer_id.clone();
    if peer_id == me {
        return Err("You cannot add this device as a friend".into());
    }
    if inner
        .friends
        .read()
        .iter()
        .any(|friend| friend.peer_id == peer_id && !friend.blocked)
    {
        return Ok(());
    }
    if inner.outgoing_requests.read().contains_key(peer_id) {
        return Ok(());
    }
    {
        let peers = inner.peers.read();
        if peers.get(peer_id).map(|peer| peer.blocked).unwrap_or(false) {
            return Err("This device is blocked".into());
        }
    }

    let request_id = format!("fr_{}", uuid::Uuid::new_v4().simple());
    queue_friend_request(inner, peer_id, &request_id);
    if let Some(entry) = inner.peers.write().get_mut(peer_id) {
        entry.request_pending = true;
    }

    // Resolved LAN devices, relay peers and stored friends all go through the
    // same path: dial if needed, then deliver the request.
    inner.paused_peers.write().remove(peer_id);
    let mut dial_error = None;
    if !inner.connections.read().contains_key(peer_id) {
        if let Err(error) = net::connect_peer(inner.clone(), peer_id).await {
            dial_error = Some(error);
        }
    }

    if inner.connections.read().contains_key(peer_id) {
        flush_pending_friend_requests(inner);
        let peer = inner.peers.read().get(peer_id).cloned();
        inner.add_activity(
            "friend",
            &format!(
                "Friend request sent to {}",
                peer.as_ref()
                    .map(|peer| peer.username.as_str())
                    .unwrap_or(peer_id)
            ),
            peer.as_ref().map(|peer| peer.device_name.clone()),
            peer.as_ref().map(|peer| peer.username.clone()),
        );
        inner.emit_state();
        return Ok(());
    }

    // Keep the request queued; the presence loop retries the dial and every
    // new connection flushes the queue.
    inner.log(
        "info",
        format!(
            "Friend request to {peer_id} queued{}",
            dial_error
                .as_deref()
                .map(|error| format!(": {error}"))
                .unwrap_or_default()
        ),
    );
    inner.add_activity(
        "friend",
        "Friend request saved and will be delivered when they are online",
        Some(peer_id.to_string()),
        None,
    );
    inner.emit_state();
    Ok(())
}

#[tauri::command]
pub async fn add_friend(
    state: State<'_, AppState>,
    peer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let peer = inner
        .peers
        .read()
        .get(&peer_id)
        .cloned()
        .ok_or_else(|| "That device is not known on this network".to_string())?;
    if peer.friend {
        return Ok(inner.snapshot());
    }
    if peer.blocked {
        return Err("This device is blocked".into());
    }
    send_friend_request(&inner, &peer_id).await?;
    Ok(inner.snapshot())
}

/// Add a friend from anywhere by their peer ID or a shared friend link.
///
/// A full ID or link always works over the relay and is queued until the other
/// device is reachable. A username is resolved only against devices already
/// known on this machine, because usernames are not unique; the error then asks
/// for the full ID instead of guessing.
pub(crate) async fn add_friend_by_id_inner(
    inner: &Arc<Inner>,
    input: &str,
) -> Result<AppSnapshot, String> {
    let value = input.trim();
    if value.is_empty() {
        return Err("Enter a friend ID or paste a friend link".into());
    }
    let me = inner.identity.read().model.peer_id.clone();
    let peer_id = match crate::friend_link::extract_peer_id(value) {
        Some(peer_id) => peer_id,
        None => {
            let mut matches: Vec<String> = Vec::new();
            for peer in inner.peers.read().values() {
                if peer.id != me
                    && (peer.username.eq_ignore_ascii_case(value)
                        || peer.device_name.eq_ignore_ascii_case(value))
                {
                    matches.push(peer.id.clone());
                }
            }
            for friend in inner.friends.read().iter() {
                if !friend.blocked
                    && friend.peer_id != me
                    && (friend.username.eq_ignore_ascii_case(value)
                        || friend.device_name.eq_ignore_ascii_case(value))
                    && !matches.contains(&friend.peer_id)
                {
                    matches.push(friend.peer_id.clone());
                }
            }
            match matches.len() {
                0 => {
                    return Err(
                        "No device with that name is known yet. Paste the full friend ID or friend link instead."
                            .into(),
                    )
                }
                1 => matches[0].clone(),
                _ => {
                    return Err(
                        "More than one device matches that name. Paste the full friend ID or friend link instead."
                            .into(),
                    )
                }
            }
        }
    };
    if peer_id == me {
        return Err("You cannot add this device as a friend".into());
    }
    if !peer_id.starts_with("peer_") || peer_id.len() < 10 {
        return Err("That friend ID does not look right. It starts with peer_".into());
    }

    let created = {
        let mut peers = inner.peers.write();
        let created = !peers.contains_key(&peer_id);
        let entry = peers
            .entry(peer_id.clone())
            .or_insert_with(|| Peer::placeholder(&peer_id, "", 0, PeerSource::Friend));
        entry.source = PeerSource::Friend;
        if entry.blocked {
            return Err("This device is blocked".into());
        }
        created
    };
    inner.emit_state();
    if let Err(error) = send_friend_request(inner, &peer_id).await {
        if created
            && !inner.connections.read().contains_key(&peer_id)
            && !inner
                .pending_friend_requests
                .read()
                .iter()
                .any(|request| request.peer_id == peer_id)
        {
            inner.peers.write().remove(&peer_id);
            inner.emit_state();
        }
        return Err(error);
    }
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn add_friend_by_id(
    state: State<'_, AppState>,
    input: String,
) -> Result<AppSnapshot, String> {
    add_friend_by_id_inner(&inner(&state), &input).await
}

#[tauri::command]
pub fn cancel_friend_request(
    state: State<'_, AppState>,
    peer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    clear_pending_friend_request(&inner, &peer_id);
    let remove_placeholder = {
        let peers = inner.peers.read();
        peers
            .get(&peer_id)
            .map(|peer| {
                !peer.friend && peer.source == PeerSource::Friend && peer.address.is_empty()
            })
            .unwrap_or(false)
    };
    if remove_placeholder {
        inner.peers.write().remove(&peer_id);
    }
    inner.persist_pending_friend_requests();
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn remove_friend(state: State<'_, AppState>, peer_id: String) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner
        .friends
        .write()
        .retain(|friend| friend.peer_id != peer_id);
    if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
        peer.friend = false;
    }
    inner.persist_friends();
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn toggle_favorite_friend(
    state: State<'_, AppState>,
    peer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    if let Some(friend) = inner
        .friends
        .write()
        .iter_mut()
        .find(|friend| friend.peer_id == peer_id)
    {
        friend.favorite = !friend.favorite;
    }
    inner.persist_friends();
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn block_peer(
    state: State<'_, AppState>,
    peer_id: String,
    blocked: bool,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let peer = inner.peers.read().get(&peer_id).cloned();
    {
        let mut friends = inner.friends.write();
        if let Some(friend) = friends.iter_mut().find(|friend| friend.peer_id == peer_id) {
            friend.blocked = blocked;
        } else if blocked {
            let source = peer
                .clone()
                .unwrap_or_else(|| Peer::placeholder(&peer_id, "", 0, PeerSource::Manual));
            friends.push(Friend {
                peer_id: peer_id.clone(),
                username: source.username,
                device_name: source.device_name,
                avatar_color: source.avatar_color,
                avatar_data: source.avatar_data,
                added_at: now(),
                last_seen: now(),
                favorite: false,
                blocked: true,
            });
        }
    }
    if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
        peer.blocked = blocked;
    }
    if blocked {
        if inner.connections.read().contains_key(&peer_id) {
            net::send_to_sync(&inner, &peer_id, Msg::PresencePaused);
        }
        inner.connections.write().remove(&peer_id);
        inner.outgoing_requests.write().remove(&peer_id);
        inner.peer_stats.lock().remove(&peer_id);
        if let Some(entry) = inner.peers.write().get_mut(&peer_id) {
            entry.request_pending = false;
            net::reset_peer_presence(entry);
        }
        inner.rooms.write().retain(|_, room| {
            !room
                .participants
                .iter()
                .any(|participant| participant.peer_id == peer_id && participant.role == "host")
        });
        room::forget_join_links_for_host(&inner, &peer_id);
    }
    inner.persist_friends();
    inner.emit_state();
    Ok(inner.snapshot())
}

pub(crate) async fn respond_friend_request_inner(
    inner: &Arc<Inner>,
    request_id: &str,
    accept: bool,
) -> Result<AppSnapshot, String> {
    let request = inner
        .pending_invites
        .read()
        .iter()
        .find(|entry| entry.id == request_id)
        .cloned()
        .ok_or_else(|| "That friend request has already been handled".to_string())?;
    if !inner.connections.read().contains_key(&request.peer_id) {
        inner.paused_peers.write().remove(&request.peer_id);
        net::connect_peer(inner.clone(), &request.peer_id)
            .await
            .map_err(|error| format!("The other device could not be reached. {error}"))?;
    }
    if !net::send_to_sync(
        inner,
        &request.peer_id,
        Msg::FriendResponse {
            request_id: request.id.clone(),
            accept,
        },
    ) {
        return Err("The response could not be delivered".into());
    }

    inner
        .pending_invites
        .write()
        .retain(|entry| entry.id != request_id);
    clear_pending_friend_request(inner, &request.peer_id);
    if accept {
        let peer = inner
            .peers
            .read()
            .get(&request.peer_id)
            .cloned()
            .unwrap_or_else(|| Peer {
                id: request.peer_id.clone(),
                username: request.username.clone(),
                device_name: request.device_name.clone(),
                address: String::new(),
                port: 0,
                online: false,
                source: PeerSource::Friend,
                transport: TransportKind::None,
                rtt_ms: None,
                jitter_ms: None,
                loss_percent: None,
                quality: Quality::Unknown,
                last_seen: now(),
                room_code: None,
                avatar_color: request.avatar_color.clone(),
                avatar_data: request.avatar_data.clone(),
                friend: true,
                blocked: false,
                request_pending: false,
            });
        ensure_friend(inner, &peer);
    }
    inner.add_activity(
        "friend",
        if accept {
            "Friend request accepted"
        } else {
            "Friend request declined"
        },
        Some(request.device_name),
        Some(request.username),
    );
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn respond_friend_request(
    state: State<'_, AppState>,
    request_id: String,
    accept: bool,
) -> Result<AppSnapshot, String> {
    respond_friend_request_inner(&inner(&state), &request_id, accept).await
}

#[tauri::command]
pub async fn invite_friend_to_room(
    state: State<'_, AppState>,
    room_id: String,
    peer_id: String,
) -> Result<(), String> {
    let inner = inner(&state);
    if !inner.connections.read().contains_key(&peer_id) {
        inner.paused_peers.write().remove(&peer_id);
        net::connect_peer(inner.clone(), &peer_id)
            .await
            .map_err(|error| format!("That friend could not be reached. {error}"))?;
    }
    room::invite_friend_to_room(&inner, &room_id, &peer_id)
}

#[tauri::command]
pub fn create_room(
    state: State<'_, AppState>,
    config: RoomConfig,
) -> Result<CreateRoomResult, String> {
    let inner = inner(&state);
    room::create_room(&inner, config)
}

#[tauri::command]
pub async fn join_room(
    state: State<'_, AppState>,
    input: JoinRoomInput,
) -> Result<JoinRoomResult, String> {
    let inner = inner(&state);
    room::join_room(inner, input).await
}

#[tauri::command]
pub fn leave_room(state: State<'_, AppState>, room_id: String) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::leave_room(&inner, &room_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn close_room(state: State<'_, AppState>, room_id: String) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::close_room(&inner, &room_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn respond_join_request(
    state: State<'_, AppState>,
    request_id: String,
    accept: bool,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::respond_join_request(&inner, &request_id, accept)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn set_ready(
    state: State<'_, AppState>,
    room_id: String,
    ready: bool,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::set_ready(&inner, &room_id, ready)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn set_room_media(
    state: State<'_, AppState>,
    room_id: String,
    path: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::set_room_media(&inner, &room_id, &path)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn add_to_queue(
    state: State<'_, AppState>,
    room_id: String,
    path: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::add_to_queue(&inner, &room_id, &path)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn remove_from_queue(
    state: State<'_, AppState>,
    room_id: String,
    item_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::remove_from_queue(&inner, &room_id, &item_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn play_queue_item(
    state: State<'_, AppState>,
    room_id: String,
    item_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::play_queue_item(&inner, &room_id, &item_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn update_room(
    state: State<'_, AppState>,
    room_id: String,
    config: RoomConfig,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::update_room(&inner, &room_id, config)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn playback_command(
    state: State<'_, AppState>,
    command: PlaybackCommand,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::playback_command(&inner, command)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn report_playback_position(
    state: State<'_, AppState>,
    room_id: String,
    position_ms: f64,
) -> Result<(), String> {
    let inner = inner(&state);
    room::report_position(&inner, &room_id, position_ms.max(0.0).round() as i64);
    Ok(())
}

#[tauri::command]
pub fn get_subtitles(path: String) -> Result<String, String> {
    let path = Path::new(&path);
    if !path.is_file() {
        return Err("That subtitle file is no longer available".into());
    }
    let meta =
        std::fs::metadata(path).map_err(|error| format!("Could not read subtitle: {error}"))?;
    if meta.len() > 8 * 1024 * 1024 {
        return Err("That subtitle file is too large".into());
    }
    let bytes = std::fs::read(path).map_err(|error| format!("Could not read subtitle: {error}"))?;
    // Subtitle files are frequently UTF-16 (especially on Windows) or carry a BOM.
    let text = if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        let little_endian = bytes[0] == 0xFF;
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| {
                if little_endian {
                    u16::from_le_bytes([pair[0], pair[1]])
                } else {
                    u16::from_be_bytes([pair[0], pair[1]])
                }
            })
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        // Some editors save UTF-16 without a byte-order mark. A subtitle made of ASCII text
        // encoded that way has a zero in every other byte, while UTF-8 almost never does.
        let pairs = bytes.len() / 2;
        let le_zeros = bytes.chunks_exact(2).filter(|pair| pair[1] == 0).count();
        let be_zeros = bytes.chunks_exact(2).filter(|pair| pair[0] == 0).count();
        if pairs > 4 && le_zeros * 4 > pairs * 3 {
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
                .collect();
            String::from_utf16_lossy(&units)
        } else if pairs > 4 && be_zeros * 4 > pairs * 3 {
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
                .collect();
            String::from_utf16_lossy(&units)
        } else {
            match std::str::from_utf8(&bytes) {
                Ok(text) => text.to_string(),
                Err(_) => encoding_rs::WINDOWS_1252.decode(&bytes).0.to_string(),
            }
        }
    };
    Ok(text.trim_start_matches('\u{feff}').to_string())
}

/// Reads a bitmap subtitle without a lossy text conversion. Tauri delivers raw IPC bytes to the
/// frontend as an ArrayBuffer, which is passed directly to the WebAssembly renderer.
#[tauri::command]
pub fn get_subtitle_data(path: String) -> Result<tauri::ipc::Response, String> {
    let path = Path::new(&path);
    if !path.is_file() {
        return Err("That subtitle file is no longer available".into());
    }
    let extension = path
        .extension()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !matches!(extension.as_str(), "sup" | "mks" | "dvb" | "sub") {
        return Err("That file is not a supported bitmap subtitle".into());
    }
    let meta =
        std::fs::metadata(path).map_err(|error| format!("Could not read subtitle: {error}"))?;
    if meta.len() > 256 * 1024 * 1024 {
        return Err("That bitmap subtitle is larger than the 256 MB safety limit".into());
    }
    let bytes = std::fs::read(path).map_err(|error| format!("Could not read subtitle: {error}"))?;
    if bytes.is_empty() {
        return Err("That bitmap subtitle file is empty".into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

/// Lists sidecar files and extracts readable embedded text and bitmap tracks. Results are cached
/// against the media file, so opening the same film again does not repeat the extraction work.
#[tauri::command]
pub async fn get_subtitle_tracks(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<String>, String> {
    let inner = inner(&state);
    Ok(crate::subtitles::discover(&inner, Path::new(&path)).await)
}

#[tauri::command]
pub fn save_screenshot(
    state: State<'_, AppState>,
    base64: String,
    file_name: String,
) -> Result<String, String> {
    let inner = inner(&state);
    crate::media::save_screenshot(&inner, &base64, &file_name)
}

#[tauri::command]
pub async fn save_video_screenshot(
    state: State<'_, AppState>,
    path: String,
    position_sec: f64,
    file_name: String,
) -> Result<String, String> {
    if !position_sec.is_finite() || position_sec < 0.0 {
        return Err("The video position is not valid".into());
    }
    let inner = inner(&state);
    crate::media::save_video_screenshot(&inner, Path::new(&path), position_sec, &file_name).await
}

#[tauri::command]
pub fn send_chat(
    state: State<'_, AppState>,
    room_id: String,
    draft: ChatDraft,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::send_chat(&inner, &room_id, draft)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn get_room_messages(
    state: State<'_, AppState>,
    room_id: String,
    before: Option<String>,
    limit: Option<usize>,
) -> Vec<ChatMessage> {
    let inner = inner(&state);
    room::room_messages(&inner, &room_id, before.as_deref(), limit.unwrap_or(100))
}

#[tauri::command]
pub fn set_typing(state: State<'_, AppState>, room_id: String, typing: bool) -> Result<(), String> {
    let inner = inner(&state);
    let room = inner
        .rooms
        .read()
        .get(&room_id)
        .cloned()
        .ok_or_else(|| "That room is no longer open".to_string())?;
    let me = inner.identity.read().model.peer_id.clone();
    if room.host_id == me {
        net::broadcast_room(
            &inner,
            &room_id,
            Msg::Typing {
                room_id: room_id.clone(),
                typing,
            },
        );
    } else {
        net::send_to_sync(
            &inner,
            &room.host_id,
            Msg::Typing {
                room_id: room_id.clone(),
                typing,
            },
        );
    }
    Ok(())
}

#[tauri::command]
pub fn edit_message(
    state: State<'_, AppState>,
    room_id: String,
    message_id: String,
    text: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::edit_message(&inner, &room_id, &message_id, &text)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn delete_message(
    state: State<'_, AppState>,
    room_id: String,
    message_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::delete_message(&inner, &room_id, &message_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn toggle_reaction(
    state: State<'_, AppState>,
    room_id: String,
    message_id: String,
    emoji: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    room::toggle_reaction(&inner, &room_id, &message_id, &emoji)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn add_media_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let path = PathBuf::from(path.trim());
    if !path.is_dir() {
        return Err("Choose a folder that exists on this device".into());
    }
    let display = path.to_string_lossy().to_string();
    {
        let mut settings = inner.settings.write();
        if !settings
            .media_folders
            .iter()
            .any(|folder| folder.eq_ignore_ascii_case(&display))
        {
            settings.media_folders.push(display.clone());
        }
    }
    inner.persist_settings();
    inner.log("info", format!("Media folder added: {display}"));
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn remove_media_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner
        .settings
        .write()
        .media_folders
        .retain(|folder| !folder.eq_ignore_ascii_case(&path));
    inner.persist_settings();
    crate::media::scan_library(&inner).await?;
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub async fn scan_library(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    crate::media::scan_library(&inner).await?;
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn register_room_download(
    state: State<'_, AppState>,
    path: String,
    room_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    crate::media::register_room_download(&inner, &path, &room_id)?;
    inner.log("info", "Downloaded film is ready for synchronized playback");
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn toggle_favorite_media(
    state: State<'_, AppState>,
    media_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    if let Some(item) = inner
        .library
        .write()
        .iter_mut()
        .find(|item| item.id == media_id)
    {
        item.favorite = !item.favorite;
    }
    inner.persist_library();
    inner.emit_state();
    Ok(inner.snapshot())
}

/// Copies a chosen profile image into the app data folder and returns its local path. The webview
/// reads it through Tauri's asset protocol, so the avatar survives restarts and port changes.
#[tauri::command]
pub fn import_avatar(state: State<'_, AppState>, path: String) -> Result<String, String> {
    crate::avatar::import(&inner(&state).data_dir, Path::new(&path))
}

#[tauri::command]
pub fn set_media_artwork(
    state: State<'_, AppState>,
    media_id: String,
    path: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    let source = Path::new(&path);
    if !source.is_file() {
        return Err("That image is no longer available".into());
    }
    let extension = source
        .extension()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_else(|| "png".into());
    let dir = inner.data_dir.join("artwork");
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Could not create the artwork folder: {error}"))?;
    let target = dir.join(format!("{media_id}.{extension}"));
    std::fs::copy(source, &target)
        .map_err(|error| format!("Could not copy the artwork: {error}"))?;
    let target = target.to_string_lossy().to_string();
    if let Some(item) = inner
        .library
        .write()
        .iter_mut()
        .find(|item| item.id == media_id)
    {
        item.artwork_path = Some(target.clone());
    }
    {
        let mut rooms = inner.rooms.write();
        for room in rooms.values_mut() {
            if let Some(media) = &mut room.media {
                if media.media_id.as_deref() == Some(media_id.as_str()) {
                    media.poster_url = Some(target.clone());
                }
            }
        }
    }
    inner.persist_library();
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn update_media_progress(
    state: State<'_, AppState>,
    media_id: String,
    progress_sec: f64,
    finished: bool,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    if let Some(item) = inner
        .library
        .write()
        .iter_mut()
        .find(|item| item.id == media_id)
    {
        item.progress_sec = progress_sec.max(0.0);
        item.finished = finished;
        if progress_sec > 0.0 {
            item.last_played_at = Some(now());
        }
    }
    inner.persist_library();
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn forget_media(state: State<'_, AppState>, media_id: String) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner.library.write().retain(|item| item.id != media_id);
    inner.persist_library();
    inner.emit_state();
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn room_stream_url(state: State<'_, AppState>, room_id: String) -> Result<String, String> {
    crate::remote_media::room_stream_url(&inner(&state), &room_id)
}

#[tauri::command]
pub fn local_url(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let inner = inner(&state);
    let port = inner
        .media_port
        .read()
        .ok_or_else(|| "The local media server is not running".to_string())?;
    let token = inner.media_token.read().clone();
    if token.is_empty() {
        return Err("The local media server is not ready".into());
    }
    let path = Path::new(&path);
    if !path.is_file() {
        return Err("That file is no longer available".into());
    }
    Ok(crate::media::media_url(
        port,
        &token,
        &path.to_string_lossy(),
    ))
}

#[tauri::command]
pub fn respond_transfer(
    state: State<'_, AppState>,
    transfer_id: String,
    accept: bool,
    destination: Option<String>,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    transfer::respond(&inner, &transfer_id, accept, destination)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn pause_transfer(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    transfer::pause(&inner, &transfer_id, true)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn resume_transfer(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    transfer::pause(&inner, &transfer_id, false)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn cancel_transfer(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    transfer::cancel(&inner, &transfer_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn retry_transfer(
    state: State<'_, AppState>,
    transfer_id: String,
) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    transfer::retry(&inner, &transfer_id)?;
    Ok(inner.snapshot())
}

#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    crate::media::open_path(&path)
}

#[tauri::command]
pub fn open_url(state: State<'_, AppState>, url: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let _ = &state;
        crate::media::open_url(&url)
    }
    #[cfg(mobile)]
    {
        use tauri_plugin_opener::OpenerExt;
        inner(&state)
            .app
            .opener()
            .open_url(url, None::<&str>)
            .map_err(|error| format!("Could not open the link: {error}"))
    }
}

#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    crate::media::reveal_path(&path)
}

#[tauri::command]
pub fn player_command(
    state: State<'_, AppState>,
    command: PlayerCommand,
) -> Result<PlayerResult, String> {
    let inner = inner(&state);
    let engine = inner.settings.read().player.engine.clone();
    if engine != "mpv" {
        return Ok(PlayerResult {
            active: false,
            engine: "builtin".into(),
            position_sec: None,
        });
    }
    crate::mpv::command(&inner, command)
}

#[tauri::command]
pub fn detect_players(state: State<'_, AppState>) -> Vec<DetectedPlayer> {
    let inner = inner(&state);
    crate::players::detect(&inner)
}

#[tauri::command]
pub fn start_external_player(
    state: State<'_, AppState>,
    engine: String,
    path: String,
    position_sec: Option<f64>,
) -> Result<ExternalStatus, String> {
    let inner = inner(&state);
    crate::players::start(&inner, &engine, &path, position_sec.unwrap_or(0.0))
}

#[tauri::command]
pub fn external_player_command(
    state: State<'_, AppState>,
    engine: String,
    command: PlayerCommand,
) -> Result<ExternalStatus, String> {
    let inner = inner(&state);
    crate::players::command(&inner, &engine, command)
}

#[tauri::command]
pub fn external_player_status(state: State<'_, AppState>) -> ExternalStatus {
    let inner = inner(&state);
    crate::players::status(&inner)
}

#[tauri::command]
pub fn stop_external_player(state: State<'_, AppState>) {
    let inner = inner(&state);
    crate::players::stop(&inner);
}

#[tauri::command]
pub fn save_pasted_image(
    state: State<'_, AppState>,
    name: String,
    base64: String,
) -> Result<String, String> {
    let inner = inner(&state);
    crate::media::save_pasted_image(&inner, &name, &base64)
}

fn update_unavailable() -> UpdateInfo {
    UpdateInfo {
        error: Some("SeekPlay updates itself on desktop. On this device, install new versions from the release page.".into()),
        ..UpdateInfo::default()
    }
}

#[tauri::command]
pub async fn check_update(
    state: State<'_, AppState>,
    channel: Option<String>,
) -> Result<UpdateInfo, String> {
    let inner = inner(&state);
    #[cfg(desktop)]
    {
        return crate::updater::check(inner, channel).await;
    }
    #[cfg(mobile)]
    {
        let _ = (inner, channel);
        Ok(update_unavailable())
    }
}

#[tauri::command]
pub async fn download_update(state: State<'_, AppState>) -> Result<UpdateInfo, String> {
    let inner = inner(&state);
    #[cfg(desktop)]
    {
        return crate::updater::download(inner).await;
    }
    #[cfg(mobile)]
    {
        let _ = inner;
        Ok(update_unavailable())
    }
}

#[tauri::command]
pub async fn install_update(state: State<'_, AppState>) -> Result<(), String> {
    let inner = inner(&state);
    #[cfg(desktop)]
    {
        return crate::updater::install(inner).await;
    }
    #[cfg(mobile)]
    {
        let _ = inner;
        Err(update_unavailable().error.unwrap_or_default())
    }
}

#[tauri::command]
pub fn diagnostics_report(state: State<'_, AppState>) -> String {
    let inner = inner(&state);
    crate::diagnostics::report(&inner)
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    {
        let mut library = inner.library.write();
        for item in library.iter_mut() {
            item.progress_sec = 0.0;
            item.finished = false;
            item.last_played_at = None;
        }
    }
    inner.activity.write().clear();
    {
        let active = inner.active_room.read().clone();
        let mut rooms = inner.rooms.write();
        let removed: Vec<(String, String)> = rooms
            .iter()
            .filter(|(id, room)| Some(*id) != active.as_ref() && !room.connected)
            .map(|(_, room)| (room.host_id.clone(), room.code.clone()))
            .collect();
        rooms.retain(|id, room| Some(id) == active.as_ref() || room.connected);
        drop(rooms);
        for (host_id, code) in removed {
            room::forget_join_link(&inner, &host_id, &code);
        }
    }
    {
        let mut transfers = inner.transfers.write();
        transfers.retain(|transfer| {
            matches!(
                transfer.state,
                TransferState::Active
                    | TransferState::Paused
                    | TransferState::AwaitingApproval
                    | TransferState::Offered
            )
        });
    }
    inner.persist_library();
    inner.persist_activity();
    inner.log("info", "Local history cleared");
    inner.emit_state();
    Ok(inner.snapshot())
}

/// Removes the local profile, library index, friends, rooms and chat history. Media files on disk
/// are never touched. The local device identity is kept so other devices still recognise this PC.
#[tauri::command]
pub fn reset_local_data(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let inner = inner(&state);
    inner.rooms.write().clear();
    inner.room_join_links.write().clear();
    *inner.active_room.write() = None;
    inner.messages.write().clear();
    inner.activity.write().clear();
    inner.friends.write().clear();
    inner.pending_invites.write().clear();
    inner.outgoing_requests.write().clear();
    inner.pending_friend_requests.write().clear();
    inner.join_requests.write().clear();
    inner.room_passwords.lock().clear();
    inner.transfers.write().clear();
    inner.library.write().clear();
    inner.peers.write().clear();
    inner.logs.lock().clear();

    let chat_dir = inner.data_dir.join("chat");
    if let Ok(entries) = std::fs::read_dir(&chat_dir) {
        for entry in entries.flatten() {
            if entry.path().is_file() {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    // Avatars and copied artwork belong to the profile and library that are being removed.
    for folder in ["profile", "artwork"] {
        let dir = inner.data_dir.join(folder);
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if entry.path().is_file() {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        let _ = std::fs::remove_dir(&dir);
    }

    *inner.settings.write() = AppSettings::default();
    inner.persist_settings();
    inner.persist_library();
    inner.persist_friends();
    inner.persist_activity();
    inner.persist_pending_friend_requests();
    inner.log("info", "Local profile and data deleted");
    // Advertise the fresh, empty profile instead of the old name and room code.
    let refresh = inner.clone();
    tauri::async_runtime::spawn(async move {
        let _ = crate::net::refresh_discovery(refresh).await;
    });
    inner.emit_state();
    Ok(inner.snapshot())
}

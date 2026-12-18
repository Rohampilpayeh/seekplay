//! Internet transport through the SeekPlay relay.
//!
//! The relay never sees plaintext. It pairs a host and a guest by room code and
//! forwards opaque WebSocket frames; the existing Ed25519/X25519 handshake and
//! ChaCha20-Poly1305 session run unchanged on top of the forwarded byte stream.
//!
//! Host flow:
//! 1. A control WebSocket registers the room with the relay.
//! 2. When a guest arrives the relay sends `{"type":"guest","slot":"..."}`.
//! 3. The host opens a data WebSocket for that slot and accepts the connection.
//!
//! Guest flow: one data WebSocket, then the normal client handshake.

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream};
use tokio_tungstenite::tungstenite::Message;

use crate::net;
use crate::state::Inner;

/// Public relay used when the user has not configured their own.
///
/// A release build can override this with `SEEKPLAY_RELAY_URL` at compile time.
pub const DEFAULT_RELAY_URL: &str = match option_env!("SEEKPLAY_RELAY_URL") {
    Some(value) => value,
    None => "https://seekplay-relay.onrender.com",
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const STREAM_BUFFER: usize = 256 * 1024;
/// Keep each WebSocket frame bounded.
///
/// Splitting the byte stream into moderate messages keeps one large protocol
/// frame (for example a film chunk) from monopolizing the socket. The relay
/// forwards opaque frames in order, so this is transparent to the protocol.
const CHUNK: usize = 64 * 1024;

/// The relay base URL for this install: the user setting, or the public relay.
pub fn base(inner: &Inner) -> String {
    let configured = inner
        .settings
        .read()
        .network
        .relay_address
        .trim()
        .to_string();
    if configured.is_empty() {
        DEFAULT_RELAY_URL.to_string()
    } else {
        configured
    }
}

pub fn is_configured(inner: &Inner) -> bool {
    !base(inner).trim().is_empty()
}

/// Where the always-on friend relay task lives in `relay_tasks`.
const PEER_TASK: &str = "@peer";

/// The relay identifier for a peer identity.
///
/// This reuses the room pairing path (`control` + `guest` + `host`) with a
/// deterministic code derived from the peer ID, so a friend can be reached
/// from any network without opening ports, and the relay needs no extra route.
/// The relay normalizes codes to A-Z/0-9, so the same normalization is applied
/// here before the ID is sent.
pub fn peer_code(peer_id: &str) -> String {
    let normalized: String = peer_id
        .chars()
        .filter(|value| value.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_uppercase();
    format!("P2P{normalized}")
}

/// A stable control key for the friend relay.
///
/// The relay remembers the first key for a code for five minutes and rejects a
/// different one. Deriving the key from the identity secret means restarts keep
/// the same key instead of locking the install out of its own entry.
fn peer_control_key(inner: &Inner) -> String {
    let identity = inner.identity.read();
    let mut hasher = Sha256::new();
    hasher.update(identity.secret_key.as_bytes());
    hasher.update(b"seekplay-relay-peer-control");
    hex::encode(hasher.finalize())
}

fn ws_endpoint(base: &str) -> String {
    let mut endpoint = base.trim().trim_end_matches('/').to_string();
    if let Some(rest) = endpoint.strip_prefix("https://") {
        endpoint = format!("wss://{rest}");
    } else if let Some(rest) = endpoint.strip_prefix("http://") {
        endpoint = format!("ws://{rest}");
    }
    if endpoint.ends_with("/ws") {
        endpoint
    } else {
        format!("{endpoint}/ws")
    }
}

fn http_endpoint(base: &str, path: &str, params: &[(&str, &str)]) -> String {
    let mut endpoint = base.trim().trim_end_matches('/').to_string();
    if let Some(rest) = endpoint.strip_prefix("wss://") {
        endpoint = format!("https://{rest}");
    } else if let Some(rest) = endpoint.strip_prefix("ws://") {
        endpoint = format!("http://{rest}");
    }
    if endpoint.ends_with("/ws") {
        endpoint.truncate(endpoint.len() - 3);
    }
    let mut url = format!("{endpoint}{path}");
    let mut separator = '?';
    for (key, value) in params {
        url.push(separator);
        separator = '&';
        url.push_str(key);
        url.push('=');
        url.push_str(&urlencoding::encode(value));
    }
    url
}

fn ws_url(base: &str, params: &[(&str, &str)]) -> String {
    let mut url = ws_endpoint(base);
    let mut separator = '?';
    for (key, value) in params {
        url.push(separator);
        separator = '&';
        url.push_str(key);
        url.push('=');
        url.push_str(&urlencoding::encode(value));
    }
    url
}

/// Ask the relay whether the room currently has a host attached.
async fn host_online(base: &str, code: &str) -> Result<bool, String> {
    let endpoint = http_endpoint(base, "/status", &[("room", code)]);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|error| error.to_string())?;
    let response = client
        .get(endpoint)
        .send()
        .await
        .map_err(|error| format!("The SeekPlay relay did not answer: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "The SeekPlay relay rejected the status check ({})",
            response.status()
        ));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("The SeekPlay relay sent an invalid status: {error}"))?;
    Ok(value
        .get("host")
        .and_then(|value| value.as_bool())
        .unwrap_or(false))
}

/// Wait briefly for a host's control socket to register.
///
/// The host socket re-registers a moment after a room is created or the app
/// starts, so a single immediate status check can report "offline" while the
/// room is about to be reachable.
async fn wait_for_host(base: &str, code: &str, attempts: u32) -> Result<bool, String> {
    if host_online(base, code).await? {
        return Ok(true);
    }
    for _ in 0..attempts {
        tokio::time::sleep(Duration::from_millis(500)).await;
        if host_online(base, code).await? {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Connect a WebSocket and expose it as an in-memory byte stream.
async fn connect_stream(
    url: &str,
    log: Option<(Arc<Inner>, String)>,
) -> Result<DuplexStream, String> {
    let config = Some(tokio_tungstenite::tungstenite::protocol::WebSocketConfig {
        max_message_size: Some(8 * 1024 * 1024),
        max_frame_size: Some(8 * 1024 * 1024),
        ..Default::default()
    });
    let (socket, _response) = tokio::time::timeout(
        CONNECT_TIMEOUT,
        tokio_tungstenite::connect_async_with_config(url, config, true),
    )
    .await
    .map_err(|_| "The SeekPlay relay connection timed out".to_string())?
    .map_err(|error| format!("Could not connect to the SeekPlay relay: {error}"))?;

    let (mut sink, mut stream) = socket.split();
    let (app_side, relay_side) = tokio::io::duplex(STREAM_BUFFER);
    let (mut relay_read, mut relay_write) = tokio::io::split(relay_side);

    // Relay -> app.
    let (read_inner, read_label) = match log {
        Some((inner, label)) => (Some(inner), label),
        None => (None, String::new()),
    };
    tokio::spawn(async move {
        loop {
            match stream.next().await {
                Some(Ok(Message::Binary(bytes))) => {
                    if relay_write.write_all(&bytes).await.is_err() {
                        break;
                    }
                    let _ = relay_write.flush().await;
                }
                Some(Ok(Message::Text(text))) => {
                    // SeekPlay's protocol is binary on data channels, so text is
                    // reserved for relay control: join errors or a peer disconnect
                    // notice. Some proxies do not pass a server-initiated close
                    // through, so these messages are what ends the stream promptly.
                    let value = serde_json::from_str::<serde_json::Value>(&text).ok();
                    let kind = value
                        .as_ref()
                        .and_then(|value| value.get("type"))
                        .and_then(|value| value.as_str())
                        .unwrap_or_default()
                        .to_string();
                    if let Some(inner) = &read_inner {
                        inner.log(
                            "debug",
                            format!("Relay {read_label} control message: {text}"),
                        );
                    }
                    if matches!(kind.as_str(), "error" | "peer_closed" | "closed") {
                        break;
                    }
                }
                Some(Ok(Message::Close(frame))) => {
                    if let Some(inner) = &read_inner {
                        inner.log(
                            "debug",
                            format!("Relay {read_label} closed by the relay: {frame:?}"),
                        );
                    }
                    break;
                }
                Some(Err(error)) => {
                    if let Some(inner) = &read_inner {
                        inner.log("debug", format!("Relay {read_label} socket error: {error}"));
                    }
                    break;
                }
                Some(Ok(_)) => {}
                None => {
                    if let Some(inner) = &read_inner {
                        inner.log(
                            "debug",
                            format!("Relay {read_label} socket ended without a close frame"),
                        );
                    }
                    break;
                }
            }
        }
    });

    // App -> relay.
    tokio::spawn(async move {
        let mut buffer = vec![0u8; CHUNK];
        loop {
            match relay_read.read(&mut buffer).await {
                Ok(0) => break,
                Ok(read) => {
                    if sink
                        .send(Message::Binary(buffer[..read].to_vec()))
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        let _ = sink.send(Message::Close(None)).await;
    });

    Ok(app_side)
}

/// Connect to a room as a guest through the relay and complete the handshake.
pub async fn join(
    inner: &Arc<Inner>,
    code: &str,
    token: Option<&str>,
    base: &str,
) -> Result<String, String> {
    if !wait_for_host(base, code, 6).await? {
        return Err(
            "The host is not connected to the SeekPlay relay right now. Ask them to keep the room open."
                .into(),
        );
    }
    let url = ws_url(
        base,
        &[
            ("room", code),
            ("role", "guest"),
            ("token", token.unwrap_or_default()),
        ],
    );
    let stream = connect_stream(&url, Some((inner.clone(), format!("room guest {code}")))).await?;
    net::connect_relay_stream(inner.clone(), stream, None).await
}

/// Register an open room with the relay and keep the control channel alive.
pub fn start_host(inner: &Arc<Inner>, room_id: &str, code: &str, token: &str, base: &str) {
    if base.trim().is_empty() {
        return;
    }
    {
        let tasks = inner.relay_tasks.lock();
        if tasks.contains_key(room_id) {
            return;
        }
    }

    let key = crate::crypto::random_token(16);
    let inner_task = inner.clone();
    let room_id = room_id.to_string();
    let task_room = room_id.clone();
    let code = code.to_string();
    let token = token.to_string();
    let base = base.to_string();
    let task = tauri::async_runtime::spawn(async move {
        loop {
            if inner_task.rooms.read().get(&task_room).is_none() {
                break;
            }
            match control_loop(
                inner_task.clone(),
                &code,
                &token,
                &base,
                &key,
                LinkKind::Room,
            )
            .await
            {
                Ok(()) => {}
                Err(error) => {
                    inner_task.log("warn", format!("Relay control: {error}"));
                }
            }
            clear_relay_active(&inner_task);
            if inner_task.rooms.read().get(&task_room).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    });
    inner.relay_tasks.lock().insert(room_id, task);
}

/// Turn the relay indicator off unless the always-on friend entry still holds a
/// control socket, in which case the relay remains usable for rooms too.
fn clear_relay_active(inner: &Inner) {
    if inner.relay_tasks.lock().contains_key(PEER_TASK) {
        return;
    }
    inner.network.write().relay_active = false;
    inner.emit_state();
}

/// Keep this device reachable by peer ID for friends on other networks.
///
/// This runs for the life of the app whenever the relay is configured, so a
/// friend with this peer ID can connect without sharing an IP address or a room
/// code. It reuses the room control/guest pairing described at the top of this
/// module.
pub fn start_peer(inner: &Arc<Inner>) {
    if !is_configured(inner) {
        return;
    }
    {
        let tasks = inner.relay_tasks.lock();
        if tasks.contains_key(PEER_TASK) {
            return;
        }
    }

    let inner_task = inner.clone();
    let task = tauri::async_runtime::spawn(async move {
        loop {
            if inner_task.shutting_down.load(Ordering::Relaxed) {
                break;
            }
            let relay_base = base(&inner_task);
            if relay_base.trim().is_empty() {
                break;
            }
            let code = peer_code(&inner_task.identity.read().model.peer_id);
            let key = peer_control_key(&inner_task);
            match control_loop(
                inner_task.clone(),
                &code,
                "",
                &relay_base,
                &key,
                LinkKind::Peer,
            )
            .await
            {
                Ok(()) => {}
                Err(error) => {
                    inner_task.log("warn", format!("Friend relay: {error}"));
                }
            }
            inner_task.network.write().relay_active = false;
            inner_task.emit_state();
            if inner_task.shutting_down.load(Ordering::Relaxed) {
                break;
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    });
    inner.relay_tasks.lock().insert(PEER_TASK.into(), task);
}

pub fn stop_host(inner: &Arc<Inner>, room_id: &str) {
    if let Some(task) = inner.relay_tasks.lock().remove(room_id) {
        task.abort();
    }
    clear_relay_active(inner);
}

pub fn stop_peer(inner: &Arc<Inner>) {
    if let Some(task) = inner.relay_tasks.lock().remove(PEER_TASK) {
        task.abort();
    }
    inner.network.write().relay_active = false;
}

pub fn stop_all(inner: &Arc<Inner>) {
    let tasks: Vec<_> = inner
        .relay_tasks
        .lock()
        .drain()
        .map(|(_, task)| task)
        .collect();
    for task in tasks {
        task.abort();
    }
    inner.network.write().relay_active = false;
}

/// Connect to a friend by peer ID through the relay and complete the normal
/// encrypted handshake. Verifies that the peer behind the code is the one we
/// asked for.
pub async fn connect_peer_link(inner: &Arc<Inner>, peer_id: &str) -> Result<String, String> {
    let relay_base = base(inner.as_ref());
    if relay_base.trim().is_empty() {
        return Err("Internet relay is turned off".into());
    }
    let code = peer_code(peer_id);
    if !wait_for_host(&relay_base, &code, 2).await? {
        return Err(
            "That friend is not online right now. Ask them to open SeekPlay and keep it running."
                .into(),
        );
    }
    let url = ws_url(
        &relay_base,
        &[("room", &code), ("role", "guest"), ("token", "")],
    );
    let stream = connect_stream(&url, Some((inner.clone(), format!("friend {code}")))).await?;
    net::connect_relay_stream(inner.clone(), stream, Some(peer_id)).await
}

#[derive(Clone, Copy)]
enum LinkKind {
    Room,
    Peer,
}

async fn control_loop(
    inner: Arc<Inner>,
    code: &str,
    token: &str,
    base: &str,
    key: &str,
    kind: LinkKind,
) -> Result<(), String> {
    let url = ws_url(
        base,
        &[
            ("room", code),
            ("role", "control"),
            ("token", token),
            ("key", key),
        ],
    );
    let (mut socket, _response) =
        tokio::time::timeout(CONNECT_TIMEOUT, tokio_tungstenite::connect_async(url))
            .await
            .map_err(|_| "control connection timed out".to_string())?
            .map_err(|error| format!("control connection failed: {error}"))?;

    inner.network.write().relay_active = true;
    match kind {
        LinkKind::Room => inner.log("info", "Internet relay is available for this room"),
        LinkKind::Peer => inner.log("info", "Your friend ID is reachable over the internet"),
    }
    inner.emit_state();

    while let Some(message) = socket.next().await {
        match message {
            Ok(Message::Text(text)) => {
                let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
                    continue;
                };
                if value.get("type").and_then(|value| value.as_str()) != Some("guest") {
                    continue;
                }
                let Some(slot) = value.get("slot").and_then(|value| value.as_str()) else {
                    continue;
                };
                let slot = slot.to_string();
                inner.log(
                    "debug",
                    format!("Relay guest event: code={code} slot={slot}"),
                );
                let inner_guest = inner.clone();
                let code = code.to_string();
                let token = token.to_string();
                let base = base.to_string();
                tauri::async_runtime::spawn(async move {
                    if let Err(error) =
                        host_guest(inner_guest.clone(), &code, &token, &base, &slot).await
                    {
                        inner_guest.log("warn", format!("Relay guest failed: {error}"));
                    }
                });
            }
            Ok(Message::Close(_)) | Err(_) => break,
            Ok(_) => {}
        }
    }
    Err("control channel closed".into())
}

async fn host_guest(
    inner: Arc<Inner>,
    code: &str,
    token: &str,
    base: &str,
    slot: &str,
) -> Result<(), String> {
    let url = ws_url(
        base,
        &[
            ("room", code),
            ("role", "host"),
            ("slot", slot),
            ("token", token),
        ],
    );
    let stream = connect_stream(&url, Some((inner.clone(), format!("room host {slot}")))).await?;
    net::accept_relay_stream(inner, stream).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_websocket_urls_from_http_and_https() {
        assert_eq!(
            ws_endpoint("https://relay.example/"),
            "wss://relay.example/ws"
        );
        assert_eq!(
            ws_endpoint("http://127.0.0.1:8787"),
            "ws://127.0.0.1:8787/ws"
        );
        assert_eq!(
            ws_endpoint("wss://relay.example/ws"),
            "wss://relay.example/ws"
        );
    }

    #[test]
    fn peer_codes_are_stable_and_relay_safe() {
        assert_eq!(
            peer_code("peer_1a2b3c4d5e6f7a8b"),
            "P2PPEER1A2B3C4D5E6F7A8B"
        );
        assert_eq!(peer_code("Peer-1a2b"), "P2PPEER1A2B");
        let code = peer_code("peer_0000000000000000");
        assert!(code.len() <= 32, "relay codes are capped at 32 characters");
        assert!(
            code.chars()
                .all(|value| value.is_ascii_uppercase() || value.is_ascii_digit()),
            "relay normalization must not change the code"
        );
    }

    #[test]
    fn urlencodes_query_values() {
        let url = ws_url(
            "https://relay.example",
            &[("room", "TZD-Y9E"), ("token", "a b&c/d")],
        );
        assert!(url.starts_with("wss://relay.example/ws?"));
        assert!(url.contains("room=TZD-Y9E"));
        assert!(url.contains("token=a%20b%26c%2Fd"));
    }

    #[test]
    fn status_endpoint_maps_back_to_https() {
        assert_eq!(
            http_endpoint("wss://relay.example/ws", "/status", &[("room", "ABC-123")]),
            "https://relay.example/status?room=ABC-123"
        );
    }

    #[tokio::test]
    async fn duplex_adapter_forwards_bytes_both_ways() {
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let address = listener.local_addr().expect("address");
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.expect("accept");
            let mut socket = tokio_tungstenite::accept_async(stream)
                .await
                .expect("websocket");
            while let Some(Ok(message)) = socket.next().await {
                match message {
                    Message::Binary(bytes) => {
                        socket.send(Message::Binary(bytes)).await.expect("echo");
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
        });

        let mut client = connect_stream(&format!("ws://{address}"), None)
            .await
            .expect("connect");
        client.write_all(b"hello relay").await.expect("write");
        client.flush().await.expect("flush");
        let mut buffer = [0u8; 11];
        client.read_exact(&mut buffer).await.expect("read");
        assert_eq!(&buffer, b"hello relay");
        drop(client);
        let _ = tokio::time::timeout(Duration::from_secs(5), server).await;
    }

    fn test_identity() -> crate::crypto::StoredIdentity {
        use base64::Engine as _;
        use ed25519_dalek::SigningKey;
        use rand::rngs::OsRng;
        use sha2::{Digest, Sha256};

        let signing_key = SigningKey::generate(&mut OsRng);
        let public = signing_key.verifying_key().to_bytes();
        let encoder = base64::engine::general_purpose::STANDARD;
        crate::crypto::StoredIdentity {
            model: crate::model::Identity {
                peer_id: format!("peer_{}", hex::encode(&Sha256::digest(public)[..8])),
                public_key: encoder.encode(public),
                created_at: chrono::Utc::now().to_rfc3339(),
            },
            secret_key: encoder.encode(signing_key.to_bytes()),
        }
    }

    /// Full host/guest path over the public relay, including the real handshake
    /// and an encrypted ping/pong. Run explicitly with `--ignored`.
    #[tokio::test]
    #[ignore = "uses the public relay"]
    async fn two_peers_complete_an_encrypted_session_through_the_relay() {
        use crate::protocol::{self, Msg};

        let base = DEFAULT_RELAY_URL;
        let code = crate::crypto::random_code();
        let key = crate::crypto::random_token(16);

        let control_url = ws_url(base, &[("room", &code), ("role", "control"), ("key", &key)]);
        let (mut control, _) = tokio_tungstenite::connect_async(control_url)
            .await
            .expect("control connection");
        let (slot_tx, slot_rx) = tokio::sync::oneshot::channel::<String>();
        let control_task = tokio::spawn(async move {
            while let Some(Ok(Message::Text(text))) = control.next().await {
                let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
                    continue;
                };
                if value.get("type").and_then(|value| value.as_str()) != Some("guest") {
                    continue;
                }
                if let Some(slot) = value.get("slot").and_then(|value| value.as_str()) {
                    let _ = slot_tx.send(slot.to_string());
                    return;
                }
            }
        });

        let guest_url = ws_url(base, &[("room", &code), ("role", "guest"), ("token", "")]);
        let guest = connect_stream(&guest_url, None)
            .await
            .expect("guest stream");

        // The app writes its handshake as soon as the socket opens, before the
        // host's data socket exists. Start that immediately to exercise the race.
        let client = tokio::spawn(async move {
            let mut stream = guest;
            let identity = test_identity();
            let (hello, secret) = crate::crypto::new_hello(
                &identity, "client", "Guest", "Guest PC", "#5B91A3", None, 0,
            )
            .expect("client hello");
            protocol::write_handshake(&mut stream, &hello)
                .await
                .expect("client handshake write");
            let server_hello = protocol::read_handshake(&mut stream)
                .await
                .expect("server handshake read");
            let (mut send_cipher, mut recv_cipher) = crate::crypto::complete_handshake(
                &server_hello,
                secret,
                &hello.nonce,
                &server_hello.nonce,
            )
            .expect("client handshake");
            protocol::write_msg(
                &mut stream,
                &mut send_cipher,
                &Msg::Ping { nonce: 42, at: 7 },
            )
            .await
            .expect("ping");
            match protocol::read_msg(&mut stream, &mut recv_cipher)
                .await
                .expect("pong")
            {
                Msg::Pong { nonce, .. } => assert_eq!(nonce, 42),
                other => panic!("unexpected message: {other:?}"),
            }
        });

        let slot = tokio::time::timeout(Duration::from_secs(15), slot_rx)
            .await
            .expect("slot notification timed out")
            .expect("slot notification");
        let host_url = ws_url(
            base,
            &[
                ("room", &code),
                ("role", "host"),
                ("slot", &slot),
                ("token", ""),
            ],
        );
        let host = connect_stream(&host_url, None).await.expect("host stream");

        let server = tokio::spawn(async move {
            let mut stream = host;
            let client = protocol::read_handshake(&mut stream).await?;
            let identity = test_identity();
            let (hello, secret) = crate::crypto::new_hello(
                &identity, "server", "Host", "Host PC", "#5B91A3", None, 47830,
            )?;
            protocol::write_handshake(&mut stream, &hello).await?;
            let (mut recv_cipher, mut send_cipher) =
                crate::crypto::complete_handshake(&client, secret, &client.nonce, &hello.nonce)?;
            match protocol::read_msg(&mut stream, &mut recv_cipher).await? {
                Msg::Ping { nonce, .. } => assert_eq!(nonce, 42),
                other => panic!("unexpected message: {other:?}"),
            }
            protocol::write_msg(
                &mut stream,
                &mut send_cipher,
                &Msg::Pong { nonce: 42, at: 7 },
            )
            .await?;
            Ok::<(), String>(())
        });

        client.await.expect("client task");
        server.await.expect("server task").expect("server result");
        control_task.abort();
    }

    /// Sends a ping every second for twenty seconds through one relay session to
    /// show whether the relay itself stalls after a few frames.
    #[tokio::test]
    #[ignore = "uses the public relay"]
    async fn relay_session_keeps_forwarding_for_twenty_seconds() {
        use crate::protocol::{self, Msg};

        let base = std::env::var("SEEKPLAY_RELAY_URL").unwrap_or_else(|_| DEFAULT_RELAY_URL.into());
        let base = base.as_str();
        let code = crate::crypto::random_code();
        let key = crate::crypto::random_token(16);

        let control_url = ws_url(base, &[("room", &code), ("role", "control"), ("key", &key)]);
        let (mut control, _) = tokio_tungstenite::connect_async(control_url)
            .await
            .expect("control connection");
        let (slot_tx, slot_rx) = tokio::sync::oneshot::channel::<String>();
        tokio::spawn(async move {
            while let Some(Ok(Message::Text(text))) = control.next().await {
                let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
                    continue;
                };
                if value.get("type").and_then(|value| value.as_str()) != Some("guest") {
                    continue;
                }
                if let Some(slot) = value.get("slot").and_then(|value| value.as_str()) {
                    let _ = slot_tx.send(slot.to_string());
                    return;
                }
            }
        });

        let guest_url = ws_url(base, &[("room", &code), ("role", "guest"), ("token", "")]);
        let guest = connect_stream(&guest_url, None)
            .await
            .expect("guest stream");

        let client = tokio::spawn(async move {
            let mut stream = guest;
            let identity = test_identity();
            let (hello, secret) = crate::crypto::new_hello(
                &identity, "client", "Guest", "Guest PC", "#5B91A3", None, 0,
            )
            .expect("client hello");
            protocol::write_handshake(&mut stream, &hello)
                .await
                .expect("client handshake write");
            let server_hello = protocol::read_handshake(&mut stream)
                .await
                .expect("server handshake read");
            let (mut send_cipher, mut recv_cipher) = crate::crypto::complete_handshake(
                &server_hello,
                secret,
                &hello.nonce,
                &server_hello.nonce,
            )
            .expect("client handshake");
            for nonce in 0..20u64 {
                protocol::write_msg(&mut stream, &mut send_cipher, &Msg::Ping { nonce, at: 7 })
                    .await
                    .expect("ping write");
                let pong = tokio::time::timeout(
                    Duration::from_secs(10),
                    protocol::read_msg(&mut stream, &mut recv_cipher),
                )
                .await
                .unwrap_or_else(|_| panic!("no pong for nonce {nonce}"));
                match pong.expect("pong read") {
                    Msg::Pong { nonce: got, .. } => assert_eq!(got, nonce),
                    other => panic!("unexpected message: {other:?}"),
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        });

        let slot = tokio::time::timeout(Duration::from_secs(15), slot_rx)
            .await
            .expect("slot notification timed out")
            .expect("slot notification");
        let host_url = ws_url(
            base,
            &[
                ("room", &code),
                ("role", "host"),
                ("slot", &slot),
                ("token", ""),
            ],
        );
        let host = connect_stream(&host_url, None).await.expect("host stream");

        let server = tokio::spawn(async move {
            let mut stream = host;
            let client = protocol::read_handshake(&mut stream).await?;
            let identity = test_identity();
            let (hello, secret) = crate::crypto::new_hello(
                &identity, "server", "Host", "Host PC", "#5B91A3", None, 47830,
            )?;
            protocol::write_handshake(&mut stream, &hello).await?;
            let (mut recv_cipher, mut send_cipher) =
                crate::crypto::complete_handshake(&client, secret, &client.nonce, &hello.nonce)?;
            loop {
                match protocol::read_msg(&mut stream, &mut recv_cipher).await? {
                    Msg::Ping { nonce, at } => {
                        protocol::write_msg(
                            &mut stream,
                            &mut send_cipher,
                            &Msg::Pong { nonce, at },
                        )
                        .await?;
                    }
                    _ => return Ok::<(), String>(()),
                }
            }
        });

        client.await.expect("client task");
        server.abort();
    }

    /// A full-size protocol frame (for example a film chunk) must survive the
    /// public relay in both directions. Run with `--ignored`.
    #[tokio::test]
    #[ignore = "uses the public relay"]
    async fn large_payload_crosses_the_public_relay() {
        let base = DEFAULT_RELAY_URL;
        let code = crate::crypto::random_code();
        let key = crate::crypto::random_token(16);

        let control_url = ws_url(base, &[("room", &code), ("role", "control"), ("key", &key)]);
        let (mut control, _) = tokio_tungstenite::connect_async(control_url)
            .await
            .expect("control connection");
        let (slot_tx, slot_rx) = tokio::sync::oneshot::channel::<String>();
        tokio::spawn(async move {
            while let Some(Ok(Message::Text(text))) = control.next().await {
                let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
                    continue;
                };
                if value.get("type").and_then(|value| value.as_str()) != Some("guest") {
                    continue;
                }
                if let Some(slot) = value.get("slot").and_then(|value| value.as_str()) {
                    let _ = slot_tx.send(slot.to_string());
                    return;
                }
            }
        });

        let guest_url = ws_url(base, &[("room", &code), ("role", "guest"), ("token", "")]);
        let mut guest = connect_stream(&guest_url, None)
            .await
            .expect("guest stream");
        let slot = tokio::time::timeout(Duration::from_secs(15), slot_rx)
            .await
            .expect("slot notification timed out")
            .expect("slot notification");
        let host_url = ws_url(
            base,
            &[
                ("room", &code),
                ("role", "host"),
                ("slot", &slot),
                ("token", ""),
            ],
        );
        let mut host = connect_stream(&host_url, None).await.expect("host stream");

        let payload: Vec<u8> = (0..512 * 1024).map(|index| (index % 251) as u8).collect();
        let expected = payload.clone();
        let sender = tokio::spawn(async move {
            guest.write_all(&payload).await.expect("guest write");
            guest.flush().await.expect("guest flush");
            let mut reply = vec![0u8; 64 * 1024];
            guest
                .read_exact(&mut reply)
                .await
                .expect("guest read reply");
            reply
        });

        let mut received = vec![0u8; expected.len()];
        tokio::time::timeout(Duration::from_secs(30), host.read_exact(&mut received))
            .await
            .expect("host read timed out")
            .expect("host read");
        assert_eq!(received, expected);

        let reply = vec![7u8; 64 * 1024];
        host.write_all(&reply).await.expect("host write");
        host.flush().await.expect("host flush");
        let got_reply = tokio::time::timeout(Duration::from_secs(30), sender)
            .await
            .expect("guest timed out")
            .expect("guest task");
        assert_eq!(got_reply, reply);
    }
}

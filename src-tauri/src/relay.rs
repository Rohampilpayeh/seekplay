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

use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream};
use tokio_tungstenite::tungstenite::Message;

use crate::net;
use crate::state::Inner;

/// Public relay used when the user has not configured their own.
///
/// A release build can override this with `SEEKPLAY_RELAY_URL` at compile time.
pub const DEFAULT_RELAY_URL: &str = match option_env!("SEEKPLAY_RELAY_URL") {
    Some(value) => value,
    None => "https://seekplay-relay.nxxgfwcycvvioyn07.workers.dev",
};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const STREAM_BUFFER: usize = 256 * 1024;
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

/// Connect a WebSocket and expose it as an in-memory byte stream.
async fn connect_stream(url: &str) -> Result<DuplexStream, String> {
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
    tokio::spawn(async move {
        while let Some(message) = stream.next().await {
            match message {
                Ok(Message::Binary(bytes)) => {
                    if relay_write.write_all(&bytes).await.is_err() {
                        break;
                    }
                    let _ = relay_write.flush().await;
                }
                Ok(Message::Close(_)) | Err(_) => break,
                // Control messages are only used on the host control socket.
                Ok(Message::Text(_)) | Ok(Message::Ping(_)) | Ok(Message::Pong(_)) => {}
                Ok(Message::Frame(_)) => {}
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
    if !host_online(base, code).await? {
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
    let stream = connect_stream(&url).await?;
    net::connect_relay_stream(inner.clone(), stream).await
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
            match host_control(inner_task.clone(), &code, &token, &base, &key).await {
                Ok(()) => {}
                Err(error) => {
                    inner_task.log("warn", format!("Relay control: {error}"));
                }
            }
            {
                let mut runtime = inner_task.network.write();
                runtime.relay_active = false;
            }
            inner_task.emit_state();
            if inner_task.rooms.read().get(&task_room).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    });
    inner.relay_tasks.lock().insert(room_id, task);
}

pub fn stop_host(inner: &Arc<Inner>, room_id: &str) {
    if let Some(task) = inner.relay_tasks.lock().remove(room_id) {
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

async fn host_control(
    inner: Arc<Inner>,
    code: &str,
    token: &str,
    base: &str,
    key: &str,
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
    inner.log("info", "Internet relay is available for this room");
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
    let stream = connect_stream(&url).await?;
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

        let mut client = connect_stream(&format!("ws://{address}"))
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
        let guest = connect_stream(&guest_url).await.expect("guest stream");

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
        let host = connect_stream(&host_url).await.expect("host stream");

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
}

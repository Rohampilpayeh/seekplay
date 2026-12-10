//! Room media over the encrypted peer channel.
//!
//! A guest who does not have the host's file can still watch it or download it.
//! The local loopback server exposes the room's film at `/r/{token}/{room_id}`,
//! and every byte range is answered by a MediaRead/MediaChunk exchange with the
//! host. The host's disk path, and the bytes themselves, never leave the
//! encrypted session; no extra port is opened on either side.

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use axum::body::Body;
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use bytes::Bytes;
use futures_util::stream::try_unfold;
use parking_lot::Mutex;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::sync::oneshot;

use crate::net;
use crate::protocol::Msg;
use crate::state::Inner;

/// One read per round trip. Large enough for real-time playback on a relay,
/// small enough that a failed request does not cost much to retry.
const CHUNK: u64 = 1024 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(30);

static INNER: OnceLock<Arc<Inner>> = OnceLock::new();
type ChunkResult = Result<(Vec<u8>, bool), String>;
type Pending = oneshot::Sender<ChunkResult>;
static PENDING: OnceLock<Mutex<HashMap<String, Pending>>> = OnceLock::new();

pub fn init(inner: Arc<Inner>) {
    let _ = INNER.set(inner);
}

fn pending() -> &'static Mutex<HashMap<String, Pending>> {
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

fn me(inner: &Inner) -> String {
    inner.identity.read().model.peer_id.clone()
}

/// Whether the peer can answer media reads. Version 1 peers predate the
/// feature, and asking them would only cost a timeout.
fn supports(inner: &Arc<Inner>, host_id: &str) -> bool {
    inner
        .connections
        .read()
        .get(host_id)
        .map(|connection| connection.protocol >= 2)
        .unwrap_or(false)
}

pub async fn handle(inner: Arc<Inner>, peer_id: String, message: Msg) -> Result<(), String> {
    match message {
        Msg::MediaRead {
            request_id,
            room_id,
            offset,
            length,
        } => {
            serve_read(inner, peer_id, request_id, room_id, offset, length).await;
        }
        Msg::MediaChunk {
            request_id,
            offset: _,
            data,
            eof,
        } => {
            if let Some(sender) = pending().lock().remove(&request_id) {
                let decoded = STANDARD
                    .decode(data.as_bytes())
                    .map_err(|_| "The host sent an invalid media chunk".to_string());
                let _ = sender.send(decoded.map(|bytes| (bytes, eof)));
            }
        }
        Msg::MediaError { request_id, reason } => {
            if let Some(sender) = pending().lock().remove(&request_id) {
                let _ = sender.send(Err(reason));
            }
        }
        _ => {}
    }
    Ok(())
}

async fn serve_read(
    inner: Arc<Inner>,
    peer_id: String,
    request_id: String,
    room_id: String,
    offset: u64,
    length: u32,
) {
    let path = {
        let rooms = inner.rooms.read();
        (|| -> Result<String, String> {
            let room = rooms
                .get(&room_id)
                .ok_or_else(|| "That room is no longer open".to_string())?;
            if room.host_id != me(&inner) {
                return Err("Only the host can serve the film".into());
            }
            if !room
                .participants
                .iter()
                .any(|participant| participant.peer_id == peer_id)
            {
                return Err("Join the room before streaming".into());
            }
            room.media
                .as_ref()
                .and_then(|media| media.local_path.clone())
                .ok_or_else(|| "The host has not chosen a film".to_string())
        })()
    };
    let path = match path {
        Ok(path) => path,
        Err(reason) => {
            send_error(&inner, &peer_id, &request_id, &reason).await;
            return;
        }
    };

    tauri::async_runtime::spawn(async move {
        let want = (length as u64).min(CHUNK);
        match read_file_chunk(&path, offset, want).await {
            Ok((bytes, eof)) => {
                net::send_to(
                    &inner,
                    &peer_id,
                    Msg::MediaChunk {
                        request_id,
                        offset,
                        data: STANDARD.encode(bytes),
                        eof,
                    },
                )
                .await;
            }
            Err(error) => {
                send_error(&inner, &peer_id, &request_id, &error).await;
            }
        }
    });
}

async fn send_error(inner: &Arc<Inner>, peer_id: &str, request_id: &str, reason: &str) {
    net::send_to(
        inner,
        peer_id,
        Msg::MediaError {
            request_id: request_id.to_string(),
            reason: reason.to_string(),
        },
    )
    .await;
}

async fn read_file_chunk(path: &str, offset: u64, length: u64) -> Result<(Vec<u8>, bool), String> {
    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|error| format!("The host could not open the film: {error}"))?;
    let size = file
        .metadata()
        .await
        .map_err(|error| format!("The host could not inspect the film: {error}"))?
        .len();
    if offset >= size {
        return Ok((Vec::new(), true));
    }
    file.seek(std::io::SeekFrom::Start(offset))
        .await
        .map_err(|error| format!("The host could not seek in the film: {error}"))?;
    let want = length.min(size - offset) as usize;
    let mut buffer = vec![0u8; want];
    file.read_exact(&mut buffer)
        .await
        .map_err(|error| format!("The host could not read the film: {error}"))?;
    Ok((buffer, offset + want as u64 >= size))
}

/// Read a byte range from the host's copy of the room's film.
pub async fn read(
    inner: &Arc<Inner>,
    host_id: &str,
    room_id: &str,
    offset: u64,
    length: u32,
) -> Result<(Vec<u8>, bool), String> {
    if !supports(inner, host_id) {
        return Err("The host needs the latest SeekPlay to stream this film".into());
    }
    let request_id = format!("mr_{}", uuid::Uuid::new_v4().simple());
    let (sender, receiver) = oneshot::channel();
    pending().lock().insert(request_id.clone(), sender);

    let sent = net::send_to(
        inner,
        host_id,
        Msg::MediaRead {
            request_id: request_id.clone(),
            room_id: room_id.to_string(),
            offset,
            length: length.min(CHUNK as u32),
        },
    )
    .await;
    if !sent {
        pending().lock().remove(&request_id);
        return Err("The host connection is closed".into());
    }

    match tokio::time::timeout(READ_TIMEOUT, receiver).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => {
            pending().lock().remove(&request_id);
            Err("The host stopped the stream".into())
        }
        Err(_) => {
            pending().lock().remove(&request_id);
            Err("The host took too long to answer".into())
        }
    }
}

/// The loopback URL the guest's player and downloader use for this room's film.
pub fn room_stream_url(inner: &Arc<Inner>, room_id: &str) -> Result<String, String> {
    let host_id = {
        let rooms = inner.rooms.read();
        let room = rooms
            .get(room_id)
            .ok_or_else(|| "That room is no longer open".to_string())?;
        if room.media.is_none() {
            return Err("The host has not chosen a film yet".into());
        }
        room.host_id.clone()
    };
    if !supports(inner, &host_id) {
        return Err(
            "The host is running an older SeekPlay. Ask them to update so you can stream or download this film over the internet."
                .into(),
        );
    }
    let port = inner
        .media_port
        .read()
        .ok_or_else(|| "The local media server is not running".to_string())?;
    let token = inner.media_token.read().clone();
    Ok(format!("http://127.0.0.1:{port}/r/{token}/{room_id}"))
}

/// HTTP entry point for the guest's own player and downloader.
pub async fn serve(room_id: &str, method: Method, headers: HeaderMap, download: bool) -> Response {
    let Some(inner) = INNER.get() else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Not ready").into_response();
    };
    serve_inner(inner.clone(), room_id, method, headers, download).await
}

async fn serve_inner(
    inner: Arc<Inner>,
    room_id: &str,
    method: Method,
    headers: HeaderMap,
    download: bool,
) -> Response {
    let (host_id, total, file_name) = {
        let rooms = inner.rooms.read();
        let Some(room) = rooms.get(room_id) else {
            return (StatusCode::NOT_FOUND, "That room is no longer open").into_response();
        };
        let Some(media) = room.media.clone() else {
            return (StatusCode::NOT_FOUND, "The host has not chosen a film").into_response();
        };
        (room.host_id.clone(), media.size_bytes, media.file_name)
    };
    if !supports(&inner, &host_id) {
        return (
            StatusCode::CONFLICT,
            "The host needs the latest SeekPlay to stream this film",
        )
            .into_response();
    }
    if total == 0 {
        return (StatusCode::NOT_FOUND, "The host's film is empty").into_response();
    }

    let range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| crate::media::parse_range(value, total));
    let (status, start, length) = match range {
        Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, end - start + 1),
        None => (StatusCode::OK, 0, total),
    };
    let mime = mime_guess::from_path(&file_name)
        .first_or_octet_stream()
        .to_string();

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, length.to_string())
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Range, Accept-Ranges, Content-Length",
        );
    if download {
        builder = builder.header(
            header::CONTENT_DISPOSITION,
            format!(
                "attachment; filename=\"{}\"",
                crate::media::sanitize_file_name(&file_name)
            ),
        );
    }
    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{}/{total}", start + length - 1),
        );
    }
    if method == Method::HEAD {
        return builder
            .body(Body::empty())
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    let end = start + length;
    let state = (inner, host_id, room_id.to_string(), start);
    let stream = try_unfold(state, move |(inner, host_id, room_id, offset)| async move {
        if offset >= end {
            return Ok(None);
        }
        let want = ((end - offset).min(CHUNK)) as u32;
        match read(&inner, &host_id, &room_id, offset, want).await {
            Ok((bytes, _)) => {
                let next = offset + bytes.len() as u64;
                Ok(Some((Bytes::from(bytes), (inner, host_id, room_id, next))))
            }
            Err(error) => Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                error,
            )),
        }
    });

    builder
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

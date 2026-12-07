use std::sync::Arc;

use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::Deserialize;
use serde_json::json;
use tokio::net::TcpListener;

use crate::media;
use crate::model::MediaItem;
use crate::state::Inner;

/// The local library server exposes the indexed library over a small loopback HTTP API and serves
/// range requests for playback and downloads. Room streaming runs on a separate LAN listener with
/// per-room tokens.
#[derive(Clone)]
struct ApiState {
    inner: Arc<Inner>,
    token: String,
    port: u16,
}

#[derive(Clone)]
struct LiveState {
    inner: Arc<Inner>,
}

#[derive(Deserialize)]
struct AuthQuery {
    #[serde(default)]
    token: Option<String>,
    #[serde(default)]
    q: Option<String>,
    #[serde(default)]
    limit: Option<usize>,
}

pub struct LibraryServer {
    pub live_port: u16,
}

pub async fn start(inner: Arc<Inner>) -> Result<LibraryServer, String> {
    let token = crate::crypto::random_token(24);

    let api_listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|error| format!("Could not start the local library API: {error}"))?;
    let api_port = api_listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let api = Router::new()
        .route("/v1/health", get(health))
        .route("/v1/catalog", get(catalog))
        .route("/v1/movies/:id", get(movie))
        .route("/v1/movies/:id/stream", get(stream).head(stream))
        .route("/v1/movies/:id/download", get(download).head(download))
        .with_state(ApiState {
            inner: inner.clone(),
            token: token.clone(),
            port: api_port,
        });
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(api_listener, api).await;
    });

    let live_listener = TcpListener::bind(("0.0.0.0", 0))
        .await
        .map_err(|error| format!("Could not start room streaming: {error}"))?;
    let live_port = live_listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let live = Router::new()
        .route("/live/:token/:file", get(live_file).head(live_file))
        .route("/live/:token/:file/download", get(live_download))
        .with_state(LiveState { inner });

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(live_listener, live).await;
    });

    Ok(LibraryServer { live_port })
}

fn cors(response: Response) -> Response {
    let mut response = response;
    let headers = response.headers_mut();
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        "GET, HEAD, OPTIONS".parse().unwrap(),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        "Range, Authorization".parse().unwrap(),
    );
    response
}

fn authorized(state: &ApiState, headers: &HeaderMap, query: &AuthQuery) -> bool {
    if query.token.as_deref() == Some(state.token.as_str()) {
        return true;
    }
    headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(|value| value.trim() == state.token)
        .unwrap_or(false)
}

async fn health(State(state): State<ApiState>) -> Response {
    let titles = state.inner.library.read().len();
    cors(
        Json(json!({
            "engine": "local",
            "status": "ok",
            "mode": "on-device",
            "titles": titles,
        }))
        .into_response(),
    )
}

fn quality_label(item: &MediaItem) -> String {
    match item.height {
        Some(2160) => "2160p".into(),
        Some(1440) => "1440p".into(),
        Some(1080) => "1080p".into(),
        Some(720) => "720p".into(),
        Some(480) => "480p".into(),
        Some(height) => format!("{height}p"),
        None => item.format.clone(),
    }
}

fn movie_json(state: &ApiState, item: &MediaItem) -> serde_json::Value {
    let quality = quality_label(item);
    let stream = format!(
        "http://127.0.0.1:{}/v1/movies/{}/stream?token={}",
        state.port, item.id, state.token
    );
    let download = format!(
        "http://127.0.0.1:{}/v1/movies/{}/download?token={}",
        state.port, item.id, state.token
    );
    json!({
        "id": item.id,
        "title": item.title,
        "fileName": item.path.rsplit(['\\', '/']).next().unwrap_or(&item.path),
        "format": item.format,
        "durationSec": item.duration_sec,
        "sizeBytes": item.size_bytes,
        "favorite": item.favorite,
        "finished": item.finished,
        "progressSec": item.progress_sec,
        "missing": item.missing,
        "artworkPath": item.artwork_path,
        "streamUrl": stream,
        "downloadUrl": download,
        "sources": [{
            "url": stream,
            "label": quality,
            "kind": "local",
            "mediaId": item.id,
        }],
    })
}

async fn catalog(
    State(state): State<ApiState>,
    Query(query): Query<AuthQuery>,
    headers: HeaderMap,
) -> Response {
    if !authorized(&state, &headers, &query) {
        return cors((StatusCode::UNAUTHORIZED, "Missing or invalid API token").into_response());
    }
    let term = query
        .q
        .as_deref()
        .map(|value| value.trim().to_lowercase())
        .unwrap_or_default();
    let limit = query.limit.unwrap_or(200).clamp(1, 500);
    let library = state.inner.library.read();
    let movies: Vec<serde_json::Value> = library
        .iter()
        .filter(|item| !item.missing)
        .filter(|item| {
            term.is_empty()
                || item.title.to_lowercase().contains(&term)
                || item.path.to_lowercase().contains(&term)
        })
        .take(limit)
        .map(|item| movie_json(&state, item))
        .collect();
    cors(
        Json(json!({
            "engine": "local",
            "titles": library.len(),
            "returned": movies.len(),
            "movies": movies,
        }))
        .into_response(),
    )
}

async fn movie(
    State(state): State<ApiState>,
    AxumPath(id): AxumPath<String>,
    Query(query): Query<AuthQuery>,
    headers: HeaderMap,
) -> Response {
    if !authorized(&state, &headers, &query) {
        return cors((StatusCode::UNAUTHORIZED, "Missing or invalid API token").into_response());
    }
    if let Some(item) = state.inner.library.read().iter().find(|item| item.id == id) {
        cors(Json(movie_json(&state, item)).into_response())
    } else {
        cors((StatusCode::NOT_FOUND, "Unknown film").into_response())
    }
}

async fn stream(
    State(state): State<ApiState>,
    AxumPath(id): AxumPath<String>,
    Query(query): Query<AuthQuery>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !authorized(&state, &headers, &query) {
        return cors((StatusCode::UNAUTHORIZED, "Missing or invalid API token").into_response());
    }
    let path = state
        .inner
        .library
        .read()
        .iter()
        .find(|item| item.id == id)
        .map(|item| item.path.clone());
    let Some(path) = path else {
        return cors((StatusCode::NOT_FOUND, "Unknown film").into_response());
    };
    cors(media::serve_path(std::path::Path::new(&path), method, headers, None).await)
}

async fn download(
    State(state): State<ApiState>,
    AxumPath(id): AxumPath<String>,
    Query(query): Query<AuthQuery>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !authorized(&state, &headers, &query) {
        return cors((StatusCode::UNAUTHORIZED, "Missing or invalid API token").into_response());
    }
    let item = state
        .inner
        .library
        .read()
        .iter()
        .find(|item| item.id == id)
        .cloned();
    let Some(item) = item else {
        return cors((StatusCode::NOT_FOUND, "Unknown film").into_response());
    };
    let name = std::path::Path::new(&item.path)
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| format!("{}.mp4", item.title));
    cors(
        media::serve_path(
            std::path::Path::new(&item.path),
            method,
            headers,
            Some(&name),
        )
        .await,
    )
}

fn room_has_token(inner: &Inner, token: &str) -> bool {
    inner.rooms.read().values().any(|room| {
        room.invite
            .as_ref()
            .map(|invite| invite.token == token)
            .unwrap_or(false)
    })
}

fn decode_path(file: &str) -> Option<String> {
    let bytes = URL_SAFE_NO_PAD.decode(file.as_bytes()).ok()?;
    String::from_utf8(bytes).ok()
}

async fn live_file(
    State(state): State<LiveState>,
    AxumPath((token, file)): AxumPath<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !room_has_token(&state.inner, &token) {
        return cors((StatusCode::FORBIDDEN, "Forbidden").into_response());
    }
    let Some(path) = decode_path(&file) else {
        return cors((StatusCode::BAD_REQUEST, "Bad path").into_response());
    };
    cors(media::serve_path(std::path::Path::new(&path), method, headers, None).await)
}

async fn live_download(
    State(state): State<LiveState>,
    AxumPath((token, file)): AxumPath<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !room_has_token(&state.inner, &token) {
        return cors((StatusCode::FORBIDDEN, "Forbidden").into_response());
    }
    let Some(path) = decode_path(&file) else {
        return cors((StatusCode::BAD_REQUEST, "Bad path").into_response());
    };
    let name = std::path::Path::new(&path)
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "film.mp4".into());
    cors(media::serve_path(std::path::Path::new(&path), method, headers, Some(&name)).await)
}

/// Build the URL a guest can use to watch the host's copy while the room is open.
pub fn live_url(inner: &Inner, room_id: &str, path: &str) -> Option<String> {
    let runtime = inner.library_server.read();
    if runtime.live_port == 0 {
        return None;
    }
    let rooms = inner.rooms.read();
    let room = rooms.get(room_id)?;
    let invite = room.invite.as_ref()?;
    let address = if invite.host_address.trim().is_empty() {
        "127.0.0.1"
    } else {
        invite.host_address.as_str()
    };
    Some(format!(
        "http://{address}:{}/live/{}/{}",
        runtime.live_port,
        invite.token,
        URL_SAFE_NO_PAD.encode(path.as_bytes())
    ))
}

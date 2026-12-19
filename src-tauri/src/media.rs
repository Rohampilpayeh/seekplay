use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path as AxumPath, State};
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use futures_util::StreamExt;
use tauri::Manager;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;
use walkdir::WalkDir;

use crate::model::{MediaItem, RoomMedia};
use crate::state::{now, Inner};

pub const VIDEO_EXTENSIONS: &[&str] = &[
    "mp4", "mkv", "webm", "mov", "m4v", "avi", "wmv", "flv", "ts", "m2ts", "mts", "m2t", "mpg",
    "mpeg", "vob", "ogv", "3gp", "3g2", "divx", "rm", "rmvb",
];

const SUBTITLE_EXTENSIONS: &[&str] = &[
    "srt", "vtt", "ass", "ssa", "sup", "mks", "dvb", "idx", "sub",
];

#[derive(Clone)]
struct MediaServerState {
    token: String,
}

pub struct MediaServer {
    pub port: u16,
    pub token: String,
}

pub async fn start_media_server() -> Result<MediaServer, String> {
    let token = crate::crypto::random_token(24);
    let state = MediaServerState {
        token: token.clone(),
    };
    let app = Router::new()
        .route(
            "/f/:token/:file",
            get(serve_file).head(serve_file).options(preflight),
        )
        .route(
            "/r/:token/:room",
            get(serve_room).head(serve_room).options(preflight),
        )
        .route(
            "/r/:token/:room/download",
            get(download_room).head(download_room).options(preflight),
        )
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|error| format!("Could not start the local media server: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    Ok(MediaServer { port, token })
}

async fn preflight() -> Response {
    (
        StatusCode::NO_CONTENT,
        [
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            (header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS"),
            (header::ACCESS_CONTROL_ALLOW_HEADERS, "Range"),
            (header::ACCESS_CONTROL_MAX_AGE, "86400"),
        ],
    )
        .into_response()
}

async fn serve_file(
    State(state): State<MediaServerState>,
    AxumPath((token, file)): AxumPath<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if token != state.token {
        return (StatusCode::FORBIDDEN, "Forbidden").into_response();
    }
    let Ok(bytes) = URL_SAFE_NO_PAD.decode(file.as_bytes()) else {
        return (StatusCode::BAD_REQUEST, "Bad path").into_response();
    };
    let Ok(path) = String::from_utf8(bytes) else {
        return (StatusCode::BAD_REQUEST, "Bad path").into_response();
    };
    serve_path(Path::new(&path), method, headers, None).await
}

/// Serve the room's film to a guest who has no local copy. Bytes are pulled from
/// the host over the encrypted peer channel, not from this device's disk.
async fn serve_room(
    State(state): State<MediaServerState>,
    AxumPath((token, room)): AxumPath<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if token != state.token {
        return (StatusCode::FORBIDDEN, "Forbidden").into_response();
    }
    crate::remote_media::serve(&room, method, headers, false).await
}

async fn download_room(
    State(state): State<MediaServerState>,
    AxumPath((token, room)): AxumPath<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if token != state.token {
        return (StatusCode::FORBIDDEN, "Forbidden").into_response();
    }
    crate::remote_media::serve(&room, method, headers, true).await
}

/// Range-aware file response shared by the local player, library API and room streaming.
pub async fn serve_path(
    path: &Path,
    method: Method,
    headers: HeaderMap,
    download_name: Option<&str>,
) -> Response {
    let Ok(metadata) = tokio::fs::metadata(path).await else {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    };
    if !metadata.is_file() {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    }
    let total = metadata.len();
    let mime = mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string();

    let mut file = match tokio::fs::File::open(path).await {
        Ok(file) => file,
        Err(_) => return (StatusCode::NOT_FOUND, "Not found").into_response(),
    };

    let range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| parse_range(value, total));

    let (status, start, length) = match range {
        Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, end - start + 1),
        None => (StatusCode::OK, 0, total),
    };

    if start > 0 && file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Could not read file").into_response();
    }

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

    if let Some(name) = download_name {
        builder = builder.header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{}\"", sanitize_file_name(name)),
        );
    }

    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{}/{total}", start + length - 1),
        );
    }

    if method == Method::HEAD {
        return builder.body(Body::empty()).unwrap_or_else(|_| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not build response",
            )
                .into_response()
        });
    }

    let stream = ReaderStream::new(file.take(length));
    builder.body(Body::from_stream(stream)).unwrap_or_else(|_| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not build response",
        )
            .into_response()
    })
}

pub(crate) fn parse_range(value: &str, total: u64) -> Option<(u64, u64)> {
    let value = value.trim().strip_prefix("bytes=")?;
    let (start, end) = value.split_once('-')?;
    if total == 0 {
        return None;
    }
    if start.is_empty() {
        let suffix: u64 = end.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let suffix = suffix.min(total);
        return Some((total - suffix, total - 1));
    }
    let start: u64 = start.parse().ok()?;
    if start >= total {
        return None;
    }
    let end: u64 = if end.is_empty() {
        total - 1
    } else {
        end.parse::<u64>().ok()?.min(total - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

pub fn media_url(port: u16, token: &str, path: &str) -> String {
    format!(
        "http://127.0.0.1:{port}/f/{token}/{}",
        URL_SAFE_NO_PAD.encode(path.as_bytes())
    )
}

pub fn clean_title(file_name: &str) -> String {
    let stem = Path::new(file_name)
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.to_string());
    let mut title = stem.replace(['.', '_'], " ");
    for token in [
        "1080p",
        "720p",
        "2160p",
        "480p",
        "4k",
        "uhd",
        "hdr",
        "hdr10",
        "dv",
        "x264",
        "x265",
        "h264",
        "h265",
        "hevc",
        "av1",
        "aac",
        "dts",
        "bluray",
        "brrip",
        "webrip",
        "web-dl",
        "webdl",
        "remux",
        "proper",
        "repack",
        "extended",
        "directors",
        "cut",
    ] {
        let lower = title.to_lowercase();
        if let Some(index) = lower.find(token) {
            if index > 0 && lower.as_bytes()[index - 1] == b' ' {
                title.truncate(index);
            }
        }
    }
    title
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string()
}

fn normalized_words(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_alphanumeric() {
                character.to_lowercase().next().unwrap_or(character)
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn episode_key(value: &str) -> Option<(u32, u32)> {
    let lower = value.to_lowercase();
    let bytes = lower.as_bytes();
    for start in 0..bytes.len() {
        if bytes[start] != b's' {
            continue;
        }
        let mut cursor = start + 1;
        let season_start = cursor;
        while cursor < bytes.len() && bytes[cursor].is_ascii_digit() {
            cursor += 1;
        }
        if cursor == season_start || cursor >= bytes.len() || bytes[cursor] != b'e' {
            continue;
        }
        let season = lower.get(season_start..cursor)?.parse::<u32>().ok()?;
        cursor += 1;
        let episode_start = cursor;
        while cursor < bytes.len() && bytes[cursor].is_ascii_digit() {
            cursor += 1;
        }
        if cursor == episode_start {
            continue;
        }
        let episode = lower.get(episode_start..cursor)?.parse::<u32>().ok()?;
        return Some((season, episode));
    }
    None
}

fn subtitle_name_matches(video_stem: &str, subtitle_stem: &str) -> bool {
    let video = normalized_words(video_stem);
    let subtitle = normalized_words(subtitle_stem);
    let title_match = subtitle == video
        || subtitle
            .strip_prefix(&video)
            .map(|rest| rest.starts_with(' '))
            .unwrap_or(false);
    if title_match {
        return true;
    }
    let same_episode = episode_key(video_stem)
        .zip(episode_key(subtitle_stem))
        .is_some_and(|(video_episode, subtitle_episode)| video_episode == subtitle_episode);
    if !same_episode {
        return false;
    }
    let significant = |words: &str| {
        words
            .split(' ')
            .filter(|word| !matches!(*word, "the" | "a" | "an" | "of"))
            .filter(|word| episode_key(word).is_none())
            .map(str::to_string)
            .collect::<BTreeSet<_>>()
    };
    let video_words = significant(&video);
    let subtitle_words = significant(&subtitle);
    let shared = video_words.intersection(&subtitle_words).count();
    shared >= 2 || (video_words.len() == 1 && shared == 1)
}

pub fn sidecar_subtitles(path: &Path) -> Vec<String> {
    let Some(parent) = path.parent() else {
        return Vec::new();
    };
    let Some(stem) = path.file_stem().map(|value| value.to_string_lossy()) else {
        return Vec::new();
    };
    let mut found = BTreeSet::new();
    let video_count = std::fs::read_dir(parent)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| {
            entry.path().is_file()
                && entry
                    .path()
                    .extension()
                    .map(|value| value.to_string_lossy().to_lowercase())
                    .map(|extension| VIDEO_EXTENSIONS.contains(&extension.as_str()))
                    .unwrap_or(false)
        })
        .count();
    let directories = [
        (parent.to_path_buf(), false),
        (parent.join("Subs"), video_count == 1),
        (parent.join("Subtitles"), video_count == 1),
    ];
    for (directory, allow_generic_names) in directories {
        let Ok(entries) = std::fs::read_dir(directory) else {
            continue;
        };
        for entry in entries.flatten() {
            let candidate = entry.path();
            if !candidate.is_file() {
                continue;
            }
            let Some(extension) = candidate
                .extension()
                .map(|value| value.to_string_lossy().to_lowercase())
            else {
                continue;
            };
            if !SUBTITLE_EXTENSIONS.contains(&extension.as_str()) {
                continue;
            }
            // A VobSub pair is represented by its .idx file; the renderer reads the sibling .sub.
            if extension == "sub"
                || (extension == "idx" && !candidate.with_extension("sub").is_file())
            {
                continue;
            }
            let Some(candidate_stem) = candidate.file_stem().map(|value| value.to_string_lossy())
            else {
                continue;
            };
            if allow_generic_names || subtitle_name_matches(&stem, &candidate_stem) {
                found.insert(candidate.to_string_lossy().to_string());
            }
        }
    }
    found.into_iter().collect()
}

#[derive(Debug, Default)]
struct Probe {
    duration: Option<f64>,
    width: Option<u32>,
    height: Option<u32>,
}

async fn probe(inner: &Inner, path: &Path) -> Option<Probe> {
    let ffprobe = crate::media_tools::find(inner, "ffprobe")?;
    let mut command = tokio::process::Command::new(ffprobe);
    crate::media_tools::hide_console(&mut command);
    command
        .kill_on_drop(true)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(path);
    let output = tokio::time::timeout(Duration::from_secs(6), command.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let value: serde_json::Value = serde_json::from_slice(&output.stdout).ok()?;
    let duration = value
        .get("format")
        .and_then(|format| format.get("duration"))
        .and_then(|duration| duration.as_str())
        .and_then(|duration| duration.parse::<f64>().ok());
    let mut width = None;
    let mut height = None;
    if let Some(streams) = value.get("streams").and_then(|streams| streams.as_array()) {
        for stream in streams {
            if stream.get("codec_type").and_then(|kind| kind.as_str()) == Some("video") {
                width = stream
                    .get("width")
                    .and_then(|value| value.as_u64())
                    .map(|value| value as u32);
                height = stream
                    .get("height")
                    .and_then(|value| value.as_u64())
                    .map(|value| value as u32);
                break;
            }
        }
    }
    Some(Probe {
        duration,
        width,
        height,
    })
}

pub async fn scan_library(inner: &Arc<Inner>) -> Result<(), String> {
    let folders = inner.settings.read().media_folders.clone();
    let existing: HashMap<String, MediaItem> = inner
        .library
        .read()
        .iter()
        .map(|item| (item.path.to_lowercase(), item.clone()))
        .collect();

    let mut discovered: Vec<PathBuf> = Vec::new();
    for folder in &folders {
        let folder_path = PathBuf::from(folder);
        if !folder_path.exists() {
            inner.log("warn", format!("Media folder is missing: {folder}"));
            continue;
        }
        for entry in WalkDir::new(&folder_path)
            .max_depth(8)
            .follow_links(false)
            .into_iter()
            .filter_map(Result::ok)
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let extension = entry
                .path()
                .extension()
                .map(|value| value.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            if VIDEO_EXTENSIONS.contains(&extension.as_str()) {
                discovered.push(entry.path().to_path_buf());
            }
        }
    }

    let mut items: Vec<MediaItem> = Vec::new();
    let mut probed = 0usize;
    let mut probe_stream = futures_util::stream::iter(
        discovered
            .iter()
            .filter(|path| {
                existing
                    .get(&path.to_string_lossy().to_lowercase())
                    .map(|item| item.duration_sec.is_none())
                    .unwrap_or(true)
            })
            .cloned()
            .collect::<Vec<_>>(),
    )
    .map(|path| async move {
        let result = probe(inner, &path).await;
        (path, result)
    })
    .buffer_unordered(4);

    let mut probes: HashMap<String, Probe> = HashMap::new();
    while let Some((path, result)) = probe_stream.next().await {
        if let Some(probe) = result {
            probed += 1;
            probes.insert(path.to_string_lossy().to_string(), probe);
        }
        if probed >= 200 {
            break;
        }
    }

    for path in discovered {
        let path_string = path.to_string_lossy().to_string();
        let key = path_string.to_lowercase();
        let meta = std::fs::metadata(&path).ok();
        let size = meta.map(|meta| meta.len()).unwrap_or(0);
        let file_name = path
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| path_string.clone());
        let folder = path
            .parent()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default();
        let format = path
            .extension()
            .map(|value| value.to_string_lossy().to_uppercase())
            .unwrap_or_else(|| "VIDEO".into());
        let probe = probes.get(&path_string);
        let prior = existing.get(&key);
        let id = prior
            .map(|item| item.id.clone())
            .unwrap_or_else(|| format!("media_{}", uuid::Uuid::new_v4().simple()));
        items.push(MediaItem {
            id,
            path: path_string,
            title: clean_title(&file_name),
            folder,
            size_bytes: size,
            added_at: prior.map(|item| item.added_at.clone()).unwrap_or_else(now),
            duration_sec: probe
                .and_then(|probe| probe.duration)
                .or_else(|| prior.and_then(|item| item.duration_sec)),
            width: probe
                .and_then(|probe| probe.width)
                .or_else(|| prior.and_then(|item| item.width)),
            height: probe
                .and_then(|probe| probe.height)
                .or_else(|| prior.and_then(|item| item.height)),
            format,
            favorite: prior.map(|item| item.favorite).unwrap_or(false),
            artwork_path: prior.and_then(|item| item.artwork_path.clone()),
            last_played_at: prior.and_then(|item| item.last_played_at.clone()),
            progress_sec: prior.map(|item| item.progress_sec).unwrap_or(0.0),
            finished: prior.map(|item| item.finished).unwrap_or(false),
            subtitles: sidecar_subtitles(&path),
            missing: false,
        });
    }

    for item in existing.values() {
        if !items.iter().any(|entry| entry.id == item.id) {
            let mut missing = item.clone();
            missing.missing = true;
            items.push(missing);
        }
    }

    items.sort_by(|a, b| b.added_at.cmp(&a.added_at));
    *inner.library.write() = items;
    inner.persist_library();
    inner.log(
        "info",
        format!(
            "Library scan finished: {} titles from {} folder(s)",
            inner.library.read().len(),
            folders.len()
        ),
    );
    Ok(())
}

pub fn room_media_for(inner: &Inner, path: &str) -> RoomMedia {
    if let Some(item) = inner.find_media(path) {
        RoomMedia {
            media_id: Some(item.id),
            title: item.title,
            file_name: Path::new(&item.path)
                .file_name()
                .map(|value| value.to_string_lossy().to_string())
                .unwrap_or_else(|| item.path.clone()),
            size_bytes: item.size_bytes,
            duration_sec: item.duration_sec,
            poster_url: item.artwork_path.clone(),
            local_path: Some(item.path),
            stream_url: None,
        }
    } else {
        let name = Path::new(path)
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| path.to_string());
        RoomMedia {
            media_id: None,
            title: clean_title(&name),
            file_name: name,
            size_bytes: std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0),
            duration_sec: None,
            poster_url: None,
            local_path: Some(path.to_string()),
            stream_url: None,
        }
    }
}

/// Indexes a completed room download against the host's media identity. The room UI can then
/// replace the live stream with this exact local file and resynchronize without user setup.
pub fn register_room_download(inner: &Arc<Inner>, path: &str, room_id: &str) -> Result<(), String> {
    let media = inner
        .rooms
        .read()
        .get(room_id)
        .and_then(|room| room.media.clone())
        .ok_or_else(|| "This room no longer has a film selected".to_string())?;
    let path = PathBuf::from(path);
    if !path.is_file() {
        return Err("The downloaded film is no longer available".into());
    }
    let extension = path
        .extension()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !VIDEO_EXTENSIONS.contains(&extension.as_str()) {
        return Err("The downloaded file is not a supported video".into());
    }
    let size = std::fs::metadata(&path)
        .map_err(|error| format!("Could not inspect the downloaded film: {error}"))?
        .len();
    if media.size_bytes > 0 && size != media.size_bytes {
        return Err("The downloaded film does not match the host's file size".into());
    }
    let path_string = path.to_string_lossy().to_string();
    let prior = inner
        .library
        .read()
        .iter()
        .find(|item| {
            item.path.eq_ignore_ascii_case(&path_string)
                || media
                    .media_id
                    .as_ref()
                    .map(|id| id == &item.id)
                    .unwrap_or(false)
        })
        .cloned();
    let folder = path
        .parent()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let id = media
        .media_id
        .or_else(|| prior.as_ref().map(|item| item.id.clone()))
        .unwrap_or_else(|| format!("media_{}", uuid::Uuid::new_v4().simple()));
    let item = MediaItem {
        id,
        path: path_string.clone(),
        title: media.title,
        folder: folder.clone(),
        size_bytes: size,
        added_at: prior
            .as_ref()
            .map(|item| item.added_at.clone())
            .unwrap_or_else(now),
        duration_sec: media
            .duration_sec
            .or_else(|| prior.as_ref().and_then(|item| item.duration_sec)),
        width: prior.as_ref().and_then(|item| item.width),
        height: prior.as_ref().and_then(|item| item.height),
        format: extension.to_uppercase(),
        favorite: prior.as_ref().map(|item| item.favorite).unwrap_or(false),
        artwork_path: prior.as_ref().and_then(|item| item.artwork_path.clone()),
        last_played_at: prior.as_ref().and_then(|item| item.last_played_at.clone()),
        progress_sec: prior.as_ref().map(|item| item.progress_sec).unwrap_or(0.0),
        finished: prior.as_ref().map(|item| item.finished).unwrap_or(false),
        subtitles: sidecar_subtitles(&path),
        missing: false,
    };
    {
        let mut library = inner.library.write();
        library
            .retain(|entry| entry.id != item.id && !entry.path.eq_ignore_ascii_case(&path_string));
        library.push(item);
        library.sort_by(|a, b| b.added_at.cmp(&a.added_at));
    }
    if !folder.is_empty() {
        let folder_added = {
            let mut settings = inner.settings.write();
            if settings
                .media_folders
                .iter()
                .any(|entry| entry.eq_ignore_ascii_case(&folder))
            {
                false
            } else {
                settings.media_folders.push(folder);
                true
            }
        };
        if folder_added {
            inner.persist_settings();
        }
    }
    inner.persist_library();
    Ok(())
}

pub fn decode_base64_image(input: &str) -> Result<Vec<u8>, String> {
    let data = if let Some((_, data)) = input.split_once(",") {
        data
    } else {
        input
    };
    use base64::engine::general_purpose::STANDARD;
    STANDARD
        .decode(data.trim())
        .map_err(|_| "Image data is not valid base64".to_string())
}

pub fn save_screenshot(inner: &Inner, base64: &str, file_name: &str) -> Result<String, String> {
    let bytes = decode_base64_image(base64)?;
    let dir = inner
        .app
        .path()
        .picture_dir()
        .unwrap_or_else(|_| inner.data_dir.join("screenshots"))
        .join("SeekPlay");
    std::fs::create_dir_all(&dir).map_err(|error| format!("Could not create folder: {error}"))?;
    let safe = sanitize_file_name(file_name);
    let path = crate::state::unique_suffix(&dir.join(safe));
    std::fs::write(&path, bytes).map_err(|error| format!("Could not save screenshot: {error}"))?;
    inner.log("info", format!("Screenshot saved to {}", path.display()));
    Ok(path.to_string_lossy().to_string())
}

/// Captures a frame directly from the source when a WebView canvas cannot read the video (for
/// example because a remote stream did not grant canvas access).
pub async fn save_video_screenshot(
    inner: &Inner,
    source: &Path,
    position_sec: f64,
    file_name: &str,
) -> Result<String, String> {
    if !crate::media_tools::is_media_file(source) {
        return Err("The source video is no longer available".into());
    }
    let ffmpeg = crate::media_tools::require(inner, "ffmpeg")?;
    let dir = inner
        .app
        .path()
        .picture_dir()
        .unwrap_or_else(|_| inner.data_dir.join("screenshots"))
        .join("SeekPlay");
    std::fs::create_dir_all(&dir).map_err(|error| format!("Could not create folder: {error}"))?;
    let path = crate::state::unique_suffix(&dir.join(sanitize_file_name(file_name)));
    let mut command = tokio::process::Command::new(ffmpeg);
    crate::media_tools::hide_console(&mut command);
    command
        .kill_on_drop(true)
        .args(["-hide_banner", "-loglevel", "error", "-y", "-ss"])
        .arg(format!("{position_sec:.3}"))
        .arg("-i")
        .arg(source)
        .args(["-map", "0:v:0", "-frames:v", "1", "-an", "-sn", "-dn"])
        .arg(&path);
    let output = tokio::time::timeout(Duration::from_secs(25), command.output())
        .await
        .map_err(|_| "Capturing the video frame timed out".to_string())?
        .map_err(|error| format!("Could not start the frame capture tool: {error}"))?;
    if !output.status.success() || !path.is_file() {
        let _ = std::fs::remove_file(&path);
        return Err(format!(
            "The video frame could not be captured: {}",
            crate::media_tools::stderr(&output)
        ));
    }
    inner.log("info", format!("Screenshot saved to {}", path.display()));
    Ok(path.to_string_lossy().to_string())
}

pub fn save_pasted_image(inner: &Inner, name: &str, base64: &str) -> Result<String, String> {
    let bytes = decode_base64_image(base64)?;
    let dir = inner.data_dir.join("chat").join("attachments");
    std::fs::create_dir_all(&dir).map_err(|error| format!("Could not create folder: {error}"))?;
    let safe = sanitize_file_name(name);
    let stamped = format!("{}-{}", chrono::Utc::now().format("%Y%m%d-%H%M%S"), safe);
    let path = crate::state::unique_suffix(&dir.join(stamped));
    std::fs::write(&path, bytes).map_err(|error| format!("Could not save image: {error}"))?;
    Ok(path.to_string_lossy().to_string())
}

pub fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|character| match character {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0' => '_',
            other => other,
        })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() {
        "attachment".into()
    } else {
        cleaned.chars().take(180).collect()
    }
}

pub fn open_path(path: &str) -> Result<(), String> {
    let path = Path::new(path);
    if !path.exists() {
        return Err("That path no longer exists".into());
    }
    open::that(path).map_err(|error| format!("Could not open path: {error}"))
}

/// Opens an http(s) URL in the system browser. Used for host-served downloads.
#[cfg(desktop)]
pub fn open_url(url: &str) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http and https links can be opened".into());
    }
    open::that(url).map_err(|error| format!("Could not open the link: {error}"))
}

pub fn reveal_path(path: &str) -> Result<(), String> {
    let path = Path::new(path);
    if !path.exists() {
        return Err("That path no longer exists".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|error| format!("Could not reveal file: {error}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let parent = path.parent().unwrap_or(path);
        open::that(parent).map_err(|error| format!("Could not open folder: {error}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_byte_ranges() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=0-5000", 1000), Some((0, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("bytes=500-100", 1000), None);
        assert_eq!(parse_range("bytes=-0", 1000), None);
        assert_eq!(parse_range("items=0-1", 1000), None);
    }

    #[test]
    fn media_urls_are_loopback_only_and_encoded() {
        let url = media_url(4321, "secret", r"C:\Movies\A Film.mkv");
        assert!(url.starts_with("http://127.0.0.1:4321/f/secret/"));
        assert!(!url.contains('\\'));
        assert!(!url.contains(' '));
    }

    #[test]
    fn file_names_are_sanitized() {
        assert_eq!(sanitize_file_name(r"..\evil:name?.mkv"), "_evil_name_.mkv");
        assert_eq!(sanitize_file_name("   "), "attachment");
    }

    #[test]
    fn titles_are_cleaned() {
        assert_eq!(clean_title("The.Movie.2024.1080p.mkv"), "The Movie 2024");
    }

    #[test]
    fn subtitle_names_match_case_punctuation_and_episode() {
        assert!(subtitle_name_matches(
            "The.Walking.Dead.S01E01.1080p",
            "the walking dead s01e01.eng"
        ));
        assert!(subtitle_name_matches(
            "The.Walking.Dead.S01E01.1080p",
            "Walking Dead S01E01 WEBRip"
        ));
        assert!(!subtitle_name_matches(
            "The.Walking.Dead.S01E01.1080p",
            "Unrelated.Show.S01E01"
        ));
        assert!(!subtitle_name_matches("Movie", "Movie2"));
    }

    #[test]
    fn discovers_sidecars_and_subtitle_folders() {
        let root = std::env::temp_dir().join(format!(
            "seekplay-subtitles-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(root.join("Subs")).expect("create subtitle fixture folder");
        std::fs::create_dir_all(root.join("Subtitles")).expect("create subtitle fixture folder");
        std::fs::write(root.join("The.Walking.Dead.S01E01.mkv"), b"video")
            .expect("create video fixture");
        std::fs::write(root.join("the walking dead s01e01.eng.srt"), b"1")
            .expect("create subtitle fixture");
        std::fs::write(root.join("Subs").join("English.ass"), b"2")
            .expect("create nested subtitle fixture");
        std::fs::write(root.join("Subtitles").join("Walking Dead S01E01.vtt"), b"3")
            .expect("create alternate subtitle fixture");
        std::fs::write(root.join("Unrelated.Show.S01E01.srt"), b"4")
            .expect("create unrelated subtitle fixture");

        let found = sidecar_subtitles(&root.join("The.Walking.Dead.S01E01.mkv"));
        assert_eq!(found.len(), 3);
        assert!(found.iter().any(|path| path.ends_with(".srt")));
        assert!(found.iter().any(|path| path.ends_with(".ass")));
        assert!(found.iter().any(|path| path.ends_with(".vtt")));
        std::fs::remove_dir_all(root).expect("remove subtitle fixtures");
    }
}

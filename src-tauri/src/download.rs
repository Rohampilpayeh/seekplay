use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

use crate::state::{AppState, Inner};

const EVENT: &str = "seekplay://download";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadEvent {
    id: String,
    file_name: String,
    state: String,
    received_bytes: u64,
    total_bytes: u64,
    speed_bps: u64,
    destination: Option<String>,
    error: Option<String>,
}

fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().to_string();
    if trimmed.is_empty() {
        "download.bin".to_string()
    } else {
        trimmed
    }
}

fn unique_destination(dir: &Path, file_name: &str) -> PathBuf {
    let base = dir.join(file_name);
    if !base.exists() {
        return base;
    }
    let stem = PathBuf::from(file_name)
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "download".to_string());
    let ext = PathBuf::from(file_name)
        .extension()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    for index in 1..10_000u32 {
        let candidate = if ext.is_empty() {
            dir.join(format!("{stem} ({index})"))
        } else {
            dir.join(format!("{stem} ({index}).{ext}"))
        };
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{}-{}.bin", uuid::Uuid::new_v4(), stem))
}

fn downloads_dir(inner: &Arc<Inner>) -> PathBuf {
    if let Some(dir) = inner.settings.read().chat.download_dir.clone() {
        let dir = PathBuf::from(dir);
        if std::fs::create_dir_all(&dir).is_ok() {
            return dir;
        }
    }
    // Prefer the user's real Downloads folder on Windows; fall back to app data.
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        let dir = PathBuf::from(profile).join("Downloads").join("SeekPlay");
        if std::fs::create_dir_all(&dir).is_ok() {
            return dir;
        }
    }
    let dir = inner.data_dir.join("downloads");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn emit(app: &AppHandle, event: &DownloadEvent) {
    let _ = app.emit(EVENT, event);
}

#[tauri::command]
pub async fn download_stream(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    file_name: String,
) -> Result<String, String> {
    let inner = state.inner.clone();
    let id = uuid::Uuid::new_v4().to_string();
    let dir = downloads_dir(&inner);
    let safe_name = sanitize_file_name(&file_name);
    let destination = unique_destination(&dir, &safe_name);
    let token = CancellationToken::new();

    inner.download_jobs.lock().insert(id.clone(), token.clone());

    let task_id = id.clone();
    let task_destination = destination.clone();
    let task_name = safe_name.clone();
    tauri::async_runtime::spawn(async move {
        run_download(app, inner, task_id, url, task_name, task_destination, token).await;
    });

    Ok(id)
}

#[tauri::command]
pub async fn cancel_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    if let Some(token) = state.inner.download_jobs.lock().remove(&id) {
        token.cancel();
    }
    Ok(())
}

async fn run_download(
    app: AppHandle,
    inner: Arc<Inner>,
    id: String,
    url: String,
    file_name: String,
    destination: PathBuf,
    token: CancellationToken,
) {
    let finish = |state: &str, received: u64, total: u64, speed: u64, error: Option<String>| {
        emit(
            &app,
            &DownloadEvent {
                id: id.clone(),
                file_name: file_name.clone(),
                state: state.to_string(),
                received_bytes: received,
                total_bytes: total,
                speed_bps: speed,
                destination: Some(destination.to_string_lossy().to_string()),
                error,
            },
        );
        inner.download_jobs.lock().remove(&id);
    };

    let client = match reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) SeekPlay/1.0")
        .connect_timeout(Duration::from_secs(20))
        .build()
    {
        Ok(client) => client,
        Err(error) => {
            finish("failed", 0, 0, 0, Some(error.to_string()));
            return;
        }
    };

    let response = match client.get(&url).send().await {
        Ok(response) => response,
        Err(error) => {
            finish("failed", 0, 0, 0, Some(error.to_string()));
            return;
        }
    };

    if !response.status().is_success() {
        finish(
            "failed",
            0,
            0,
            0,
            Some(format!("Server returned {}", response.status())),
        );
        return;
    }

    let total = response.content_length().unwrap_or(0);
    let mut stream = response.bytes_stream();
    let mut file = match tokio::fs::File::create(&destination).await {
        Ok(file) => file,
        Err(error) => {
            finish("failed", 0, total, 0, Some(error.to_string()));
            return;
        }
    };

    let received = Arc::new(AtomicU64::new(0));
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let mut last_bytes = 0u64;

    loop {
        tokio::select! {
            _ = token.cancelled() => {
                drop(file);
                let _ = tokio::fs::remove_file(&destination).await;
                finish("cancelled", 0, total, 0, None);
                return;
            }
            chunk = stream.next() => {
                let Some(chunk) = chunk else { break };
                let chunk = match chunk {
                    Ok(chunk) => chunk,
                    Err(error) => {
                        drop(file);
                        let _ = tokio::fs::remove_file(&destination).await;
                        finish("failed", last_bytes, total, 0, Some(error.to_string()));
                        return;
                    }
                };
                if let Err(error) = file.write_all(&chunk).await {
                    drop(file);
                    let _ = tokio::fs::remove_file(&destination).await;
                    finish("failed", last_bytes, total, 0, Some(error.to_string()));
                    return;
                }
                let now_bytes = received.fetch_add(chunk.len() as u64, Ordering::Relaxed) + chunk.len() as u64;
                last_bytes = now_bytes;
                // Progress at most ~4x/sec keeps the UI smooth without flooding events.
                if last_emit.elapsed() >= Duration::from_millis(250) {
                    let elapsed = started.elapsed().as_secs_f64().max(0.001);
                    let speed = (now_bytes as f64 / elapsed) as u64;
                    last_emit = Instant::now();
                    emit(
                        &app,
                        &DownloadEvent {
                            id: id.clone(),
                            file_name: file_name.clone(),
                            state: "active".to_string(),
                            received_bytes: now_bytes,
                            total_bytes: total,
                            speed_bps: speed,
                            destination: Some(destination.to_string_lossy().to_string()),
                            error: None,
                        },
                    );
                }
            }
        }
    }

    if let Err(error) = file.flush().await {
        finish("failed", last_bytes, total, 0, Some(error.to_string()));
        return;
    }
    finish("completed", last_bytes, total, 0, None);
}

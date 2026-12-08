use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use tauri::Emitter;
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::model::UpdateInfo;
use crate::state::Inner;

fn info_from(update: &Update) -> UpdateInfo {
    UpdateInfo {
        available: true,
        version: Some(update.version.clone()),
        notes: update.body.clone(),
        date: update.date.map(|value| value.to_string()),
        downloading: false,
        progress: 0.0,
        ready: false,
        error: None,
    }
}

const STABLE_ENDPOINT: &str =
    "https://github.com/Rohampilpayeh/seekplay/releases/latest/download/latest.json";
const BETA_ENDPOINT: &str =
    "https://github.com/Rohampilpayeh/seekplay/releases/download/beta/latest.json";

/// Resolves the update manifest URL. Environment variables are useful for development and forks;
/// an optional custom endpoint in Settings lets a hosted update site replace GitHub Releases.
/// A custom value can be a complete `latest.json` URL or a base URL such as
/// `https://updates.example.com/seekplay`, which gets `/latest.json` (or `/beta/latest.json`)
/// appended. The manifest and signed package format stays the same on either host.
fn endpoint_for(channel: &str, custom_endpoint: &str) -> String {
    let beta = channel.eq_ignore_ascii_case("beta");
    let key = if beta {
        "SEEKPLAY_UPDATE_ENDPOINT_BETA"
    } else {
        "SEEKPLAY_UPDATE_ENDPOINT"
    };
    if let Ok(value) = std::env::var(key) {
        let value = value.trim();
        if !value.is_empty() {
            return value.to_string();
        }
    }
    if let Ok(base) = std::env::var("SEEKPLAY_UPDATE_BASE") {
        let base = base.trim().trim_end_matches('/');
        if !base.is_empty() {
            return if beta {
                format!("{base}/beta/latest.json")
            } else {
                format!("{base}/latest.json")
            };
        }
    }
    let custom = custom_endpoint.trim().trim_end_matches('/');
    if !custom.is_empty() {
        if custom.ends_with(".json") {
            return custom.to_string();
        }
        return if beta {
            format!("{custom}/beta/latest.json")
        } else {
            format!("{custom}/latest.json")
        };
    }
    if beta {
        BETA_ENDPOINT.to_string()
    } else {
        STABLE_ENDPOINT.to_string()
    }
}

pub async fn check(inner: Arc<Inner>, channel: Option<String>) -> Result<UpdateInfo, String> {
    let channel = channel
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| inner.settings.read().updates.channel.clone());
    let custom_endpoint = inner.settings.read().updates.custom_endpoint.clone();
    let endpoint = endpoint_for(&channel, &custom_endpoint);
    if !endpoint.starts_with("https://") && !endpoint.starts_with("http://") {
        return Err("The update endpoint must start with https:// or http://".into());
    }
    let url = endpoint
        .parse()
        .map_err(|error| format!("The update endpoint is invalid: {error}"))?;
    let updater = inner
        .app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| format!("The updater is not configured: {error}"))?
        .build()
        .map_err(|error| format!("The updater is not configured: {error}"))?;
    inner.log(
        "info",
        format!("Checking the {channel} update channel at {endpoint}"),
    );
    match updater.check().await {
        Ok(Some(update)) => {
            let info = info_from(&update);
            inner.log(
                "info",
                format!(
                    "Update {} is available (installed {})",
                    update.version, update.current_version
                ),
            );
            *inner.pending_update.lock() = Some(update);
            *inner.downloaded_update.lock() = None;
            Ok(info)
        }
        Ok(None) => {
            *inner.pending_update.lock() = None;
            *inner.downloaded_update.lock() = None;
            Ok(UpdateInfo::default())
        }
        Err(error) => {
            inner.log("warn", format!("Update check failed: {error}"));
            Ok(UpdateInfo {
                error: Some(error.to_string()),
                ..UpdateInfo::default()
            })
        }
    }
}

pub async fn download(inner: Arc<Inner>) -> Result<UpdateInfo, String> {
    let update = inner.pending_update.lock().clone();
    let Some(update) = update else {
        return Ok(UpdateInfo {
            error: Some("Check for an update before downloading".into()),
            ..UpdateInfo::default()
        });
    };

    let app = inner.app.clone();
    let total = Arc::new(AtomicU64::new(0));
    let received = Arc::new(AtomicU64::new(0));
    let chunk_total = total.clone();
    let chunk_received = received.clone();

    let result = update
        .download(
            move |chunk, content_length| {
                if let Some(length) = content_length {
                    chunk_total.store(length, Ordering::Relaxed);
                }
                let current =
                    chunk_received.fetch_add(chunk as u64, Ordering::Relaxed) + chunk as u64;
                let total = chunk_total.load(Ordering::Relaxed);
                let progress = if total > 0 {
                    (current as f64 / total as f64 * 100.0).clamp(0.0, 100.0)
                } else {
                    0.0
                };
                let _ = app.emit(
                    "seekplay://update",
                    serde_json::json!({
                        "downloading": true,
                        "progress": progress,
                    }),
                );
            },
            || {},
        )
        .await;

    match result {
        Ok(bytes) => {
            *inner.downloaded_update.lock() = Some(bytes);
            inner.log("info", "Update package downloaded and verified");
            let _ = inner.app.emit(
                "seekplay://update",
                serde_json::json!({ "downloading": false, "progress": 100.0, "ready": true }),
            );
            Ok(UpdateInfo {
                available: true,
                version: Some(update.version.clone()),
                notes: update.body.clone(),
                date: update.date.map(|value| value.to_string()),
                downloading: false,
                progress: 100.0,
                ready: true,
                error: None,
            })
        }
        Err(error) => {
            inner.log("warn", format!("Update download failed: {error}"));
            Ok(UpdateInfo {
                available: true,
                version: Some(update.version.clone()),
                notes: update.body.clone(),
                date: update.date.map(|value| value.to_string()),
                downloading: false,
                progress: 0.0,
                ready: false,
                error: Some(error.to_string()),
            })
        }
    }
}

pub async fn install(inner: Arc<Inner>) -> Result<(), String> {
    let update = inner
        .pending_update
        .lock()
        .clone()
        .ok_or_else(|| "No update has been checked yet".to_string())?;
    let bytes = inner
        .downloaded_update
        .lock()
        .take()
        .ok_or_else(|| "Download the update before installing it".to_string())?;
    update
        .verify(&bytes)
        .map_err(|error| format!("The update package did not verify: {error}"))?;
    inner.log(
        "info",
        format!("Installing verified update {}", update.version),
    );
    update
        .install(bytes)
        .map_err(|error| format!("The update could not be installed: {error}"))?;

    #[cfg(target_os = "windows")]
    {
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        inner.app.restart();
    }
}

#[cfg(test)]
mod tests {
    use super::{endpoint_for, BETA_ENDPOINT, STABLE_ENDPOINT};

    #[test]
    fn github_is_the_default_host() {
        assert_eq!(endpoint_for("stable", ""), STABLE_ENDPOINT);
        assert_eq!(endpoint_for("beta", ""), BETA_ENDPOINT);
    }

    #[test]
    fn custom_base_url_appends_channel_manifest() {
        assert_eq!(
            endpoint_for("stable", "https://updates.example.com/seekplay/"),
            "https://updates.example.com/seekplay/latest.json"
        );
        assert_eq!(
            endpoint_for("beta", "https://updates.example.com/seekplay"),
            "https://updates.example.com/seekplay/beta/latest.json"
        );
    }

    #[test]
    fn custom_full_manifest_url_is_used_verbatim() {
        let url = "https://updates.example.com/manifests/stable.json";
        assert_eq!(endpoint_for("stable", url), url);
        assert_eq!(endpoint_for("beta", url), url);
    }
}

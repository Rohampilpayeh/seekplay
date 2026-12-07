use std::path::Path;
use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::state::{AppState, Inner};

const MAX_GIF_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GifResult {
    pub id: String,
    pub title: String,
    pub preview_url: String,
    pub download_url: String,
    pub width: u32,
    pub height: u32,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("SeekPlay/1.0")
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|_| "Could not initialize GIF search".into())
}

fn api_key(inner: &Inner) -> Result<String, String> {
    let key = inner.settings.read().chat.gif_api_key.trim().to_string();
    if key.is_empty() {
        return Err("Add your GIPHY API key in Settings → Chat before searching for GIFs".into());
    }
    Ok(key)
}

fn text<'a>(value: &'a Value, path: &[&str]) -> Option<&'a str> {
    let mut current = value;
    for segment in path {
        current = current.get(segment)?;
    }
    current.as_str().filter(|value| !value.is_empty())
}

fn number(value: &Value, path: &[&str]) -> u32 {
    text(value, path)
        .and_then(|value| value.parse().ok())
        .unwrap_or(0)
}

fn parse_results(value: Value) -> Vec<GifResult> {
    value
        .get("data")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let id = text(item, &["id"])?.to_string();
            let download_url = text(item, &["images", "fixed_width", "url"])
                .or_else(|| text(item, &["images", "original", "url"]))?
                .to_string();
            let preview_url = text(item, &["images", "fixed_width_small", "url"])
                .unwrap_or(&download_url)
                .to_string();
            Some(GifResult {
                id,
                title: text(item, &["title"]).unwrap_or("Shared GIF").to_string(),
                preview_url,
                download_url,
                width: number(item, &["images", "fixed_width", "width"]),
                height: number(item, &["images", "fixed_width", "height"]),
            })
        })
        .collect()
}

#[tauri::command]
pub async fn search_gifs(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<GifResult>, String> {
    let inner = &state.inner;
    let key = api_key(inner)?;
    let query = query.trim().to_string();
    let endpoint = if query.is_empty() {
        "trending"
    } else {
        "search"
    };
    let url = format!("https://api.giphy.com/v1/gifs/{endpoint}");
    let mut request = client()?.get(url).query(&[
        ("api_key", key.as_str()),
        ("limit", "30"),
        ("rating", "pg-13"),
    ]);
    if !query.is_empty() {
        request = request.query(&[("q", query.as_str())]);
    }
    let response = request
        .send()
        .await
        .map_err(|_| "Could not reach GIPHY. Check your internet connection".to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => "GIPHY rejected that API key. Check it in Settings → Chat".into(),
            429 => "GIPHY's rate limit was reached. Try again shortly".into(),
            _ => format!("GIPHY could not answer right now ({status})"),
        });
    }
    let value = response
        .json::<Value>()
        .await
        .map_err(|_| "GIPHY returned an unreadable response".to_string())?;
    Ok(parse_results(value))
}

fn valid_media_url(url: &str) -> bool {
    reqwest::Url::parse(url)
        .ok()
        .map(|url| {
            url.scheme() == "https"
                && url
                    .host_str()
                    .map(|host| host == "giphy.com" || host.ends_with(".giphy.com"))
                    == Some(true)
        })
        .unwrap_or(false)
}

/// Saves a selected GIF as a normal peer-to-peer image attachment. Recipients never call GIPHY.
#[tauri::command]
pub async fn download_gif(
    state: State<'_, AppState>,
    url: String,
    title: String,
) -> Result<String, String> {
    if !valid_media_url(&url) {
        return Err("That GIF address is not valid".into());
    }
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|error| format!("Could not download the GIF: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("GIPHY returned {}", response.status()));
    }
    if response
        .content_length()
        .map(|length| length > MAX_GIF_BYTES as u64)
        .unwrap_or(false)
    {
        return Err("Choose a GIF smaller than 16 MB".into());
    }
    let mut bytes = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| format!("The GIF download was interrupted: {error}"))?;
        if bytes.len().saturating_add(chunk.len()) > MAX_GIF_BYTES {
            return Err("Choose a GIF smaller than 16 MB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    if !bytes.starts_with(b"GIF87a") && !bytes.starts_with(b"GIF89a") {
        return Err("GIPHY did not return a valid GIF image".into());
    }

    let inner = &state.inner;
    let dir = inner.data_dir.join("chat").join("attachments");
    std::fs::create_dir_all(&dir).map_err(|error| format!("Could not save the GIF: {error}"))?;
    let clean_title = crate::media::sanitize_file_name(&title)
        .trim_end_matches(".gif")
        .to_string();
    let stem = Path::new(&clean_title)
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "shared-gif".into());
    let path = dir.join(format!("{}-{}.gif", uuid::Uuid::new_v4().simple(), stem));
    std::fs::write(&path, bytes).map_err(|error| format!("Could not save the GIF: {error}"))?;
    Ok(path.to_string_lossy().to_string())
}

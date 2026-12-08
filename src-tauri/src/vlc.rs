use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::Value;

use crate::model::{ExternalStatus, PlayerCommand};
use crate::state::{Inner, VlcState};

fn executable(inner: &Inner) -> String {
    let configured = inner.settings.read().player.vlc_path.trim().to_string();
    if configured.is_empty() {
        crate::players::find_vlc()
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_else(|| "vlc".into())
    } else {
        configured
    }
}

fn free_port() -> Option<u16> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).ok()?;
    listener.local_addr().ok().map(|address| address.port())
}

fn http(port: u16, password: &str, query: &str) -> Result<String, String> {
    let address = ("127.0.0.1", port)
        .to_socket_addrs()
        .map_err(|error| format!("VLC address is invalid: {error}"))?
        .next()
        .ok_or_else(|| "VLC address is invalid".to_string())?;
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(900))
        .map_err(|error| format!("VLC is not responding: {error}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(900)));
    let auth = STANDARD.encode(format!(":{password}"));
    let request = format!(
        "GET /requests/status.json{query} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Basic {auth}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("Could not talk to VLC: {error}"))?;
    let mut response = String::new();
    stream
        .read_to_string(&mut response)
        .map_err(|error| format!("Could not read VLC response: {error}"))?;
    let (_, body) = response
        .split_once("\r\n\r\n")
        .ok_or_else(|| "VLC returned an empty response".to_string())?;
    Ok(body.to_string())
}

fn status_json(port: u16, password: &str) -> Result<Value, String> {
    let body = http(port, password, "")?;
    serde_json::from_str(&body).map_err(|error| format!("VLC returned invalid status: {error}"))
}

fn running(state: &mut VlcState) -> bool {
    let Some(child) = state.child.as_mut() else {
        return false;
    };
    match child.try_wait() {
        Ok(None) => true,
        _ => {
            state.child = None;
            state.port = None;
            state.password = None;
            state.loaded_path = None;
            false
        }
    }
}

pub fn is_running(inner: &Inner) -> bool {
    let mut state = inner.vlc.lock();
    running(&mut state)
}

fn wait_ready(port: u16, password: &str) -> Result<(), String> {
    for _ in 0..60 {
        if status_json(port, password).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("VLC started but its HTTP interface did not become ready".into())
}

pub fn start(inner: &Arc<Inner>, path: &str, start_sec: f64) -> Result<ExternalStatus, String> {
    if !Path::new(path).is_file() {
        return Err("That file is no longer available".into());
    }
    {
        let mut state = inner.vlc.lock();
        if running(&mut state) {
            let port = state.port.ok_or_else(|| "VLC is not ready".to_string())?;
            let password = state.password.clone().unwrap_or_default();
            let load = format!(
                "?command=in_play&input=file:///{}",
                urlencoding::encode(&path.replace('\\', "/"))
            );
            http(port, &password, &load)?;
            if start_sec > 0.5 {
                let seek = format!("?command=seek&val={}", start_sec.max(0.0).round() as i64);
                let _ = http(port, &password, &seek);
            }
            let _ = http(port, &password, "?command=pl_forceresume");
            state.loaded_path = Some(path.to_string());
            drop(state);
            std::thread::sleep(Duration::from_millis(350));
            return status(inner);
        }
    }

    let port = free_port().ok_or_else(|| "No free port for VLC".to_string())?;
    let password = crate::crypto::random_token(12);
    let executable = executable(inner);
    let mut command = std::process::Command::new(&executable);
    command.args([
        "--no-video-title-show",
        // Start from the file's own aspect ratio and 1:1 zoom. VLC's `A` hotkey can
        // otherwise leave a previous session forcing a square (1:1) picture.
        "--aspect-ratio=",
        "--zoom=1",
        "--fullscreen",
        "--extraintf",
        "http",
        "--http-host",
        "127.0.0.1",
        "--http-port",
        &port.to_string(),
        "--http-password",
        &password,
        &format!("--start-time={}", start_sec.max(0.0).round() as i64),
        path,
    ]);
    crate::media_tools::hide_console_sync(&mut command);
    let child = command.spawn().map_err(|error| {
        format!(
            "VLC could not be started from “{executable}”: {error}. Choose the VLC executable in Settings → Player."
        )
    })?;
    {
        let mut state = inner.vlc.lock();
        state.child = Some(child);
        state.port = Some(port);
        state.password = Some(password.clone());
        state.loaded_path = Some(path.to_string());
    }
    wait_ready(port, &password)?;
    std::thread::sleep(Duration::from_millis(300));
    status(inner)
}

pub fn status(inner: &Inner) -> Result<ExternalStatus, String> {
    let (port, password, path) = {
        let mut state = inner.vlc.lock();
        if !running(&mut state) {
            return Ok(ExternalStatus::default());
        }
        (
            state.port,
            state.password.clone().unwrap_or_default(),
            state.loaded_path.clone(),
        )
    };
    let Some(port) = port else {
        return Ok(ExternalStatus::default());
    };
    let value = status_json(port, &password)?;
    let position = value.get("time").and_then(Value::as_f64);
    let duration = value.get("length").and_then(Value::as_f64);
    let state = value
        .get("state")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    Ok(ExternalStatus {
        active: true,
        engine: "vlc".into(),
        position_sec: position,
        duration_sec: duration,
        paused: Some(state != "playing"),
        path,
    })
}

pub fn command(inner: &Arc<Inner>, command: PlayerCommand) -> Result<ExternalStatus, String> {
    if command.action == "load" {
        let path = command
            .path
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| "No file was provided for VLC".to_string())?;
        return start(inner, &path, command.position_sec.unwrap_or(0.0));
    }
    let (port, password) = {
        let mut state = inner.vlc.lock();
        if !running(&mut state) {
            return Err("VLC is not open".into());
        }
        (
            state.port.ok_or_else(|| "VLC is not ready".to_string())?,
            state.password.clone().unwrap_or_default(),
        )
    };
    let query = match command.action.as_str() {
        "play" => "?command=pl_forceresume".to_string(),
        "pause" => "?command=pl_forcepause".to_string(),
        "seek" => format!(
            "?command=seek&val={}",
            command.position_sec.unwrap_or(0.0).max(0.0).round() as i64
        ),
        "volume" => format!(
            "?command=volume&val={}",
            (command.volume.unwrap_or(1.0).clamp(0.0, 1.0) * 256.0).round() as i32
        ),
        "rate" => format!(
            "?command=rate&val={}",
            command.rate.unwrap_or(1.0).clamp(0.25, 4.0)
        ),
        "stop" => "?command=pl_stop".to_string(),
        other => return Err(format!("VLC does not support the “{other}” command")),
    };
    http(port, &password, &query)?;
    std::thread::sleep(Duration::from_millis(120));
    status(inner)
}

pub fn stop(inner: &Arc<Inner>) {
    let mut state = inner.vlc.lock();
    if let (Some(port), Some(password)) = (state.port, state.password.clone()) {
        let _ = status_json(port, &password);
    }
    if let Some(mut child) = state.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    state.port = None;
    state.password = None;
    state.loaded_path = None;
}

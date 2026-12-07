use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde_json::json;

use crate::model::ExternalStatus;
use crate::model::PlayerCommand;
use crate::model::PlayerResult;
use crate::state::Inner;

fn pipe_name() -> String {
    #[cfg(windows)]
    {
        format!(r"\\.\pipe\seekplay-mpv-{}", std::process::id())
    }
    #[cfg(not(windows))]
    {
        let dir = std::env::temp_dir();
        dir.join(format!("seekplay-mpv-{}.sock", std::process::id()))
            .to_string_lossy()
            .to_string()
    }
}

fn executable(inner: &Inner) -> String {
    let configured = inner.settings.read().player.mpv_path.trim().to_string();
    if configured.is_empty() {
        crate::players::find_mpv()
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_else(|| "mpv".into())
    } else {
        configured
    }
}

fn send_raw(pipe: &str, value: &serde_json::Value) -> Result<(), String> {
    use std::io::Write;
    let line = format!("{value}\n");
    #[cfg(windows)]
    {
        let mut stream = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(pipe)
            .map_err(|error| format!("mpv control pipe is not available: {error}"))?;
        stream
            .write_all(line.as_bytes())
            .map_err(|error| format!("Could not talk to mpv: {error}"))?;
        stream
            .flush()
            .map_err(|error| format!("Could not talk to mpv: {error}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let mut stream = std::os::unix::net::UnixStream::connect(pipe)
            .map_err(|error| format!("mpv control socket is not available: {error}"))?;
        stream
            .write_all(line.as_bytes())
            .map_err(|error| format!("Could not talk to mpv: {error}"))?;
        stream
            .flush()
            .map_err(|error| format!("Could not talk to mpv: {error}"))?;
        Ok(())
    }
}

fn running(state: &mut crate::state::MpvState) -> Option<String> {
    let child = state.child.as_mut()?;
    match child.try_wait() {
        Ok(None) => state.pipe.clone(),
        _ => {
            state.child = None;
            state.pipe = None;
            state.loaded_path = None;
            None
        }
    }
}

fn ensure_started(inner: &Arc<Inner>) -> Result<String, String> {
    let mut state = inner.mpv.lock();
    if let Some(pipe) = running(&mut state) {
        return Ok(pipe);
    }

    let settings = inner.settings.read().clone();
    let executable = executable(inner);
    let pipe = pipe_name();
    let mut command = std::process::Command::new(&executable);
    command.args([
        "--idle=yes",
        "--force-window=yes",
        "--no-terminal",
        "--really-quiet",
        &format!("--input-ipc-server={pipe}"),
        &format!(
            "--volume={}",
            (settings.player.default_volume.clamp(0.0, 1.0) * 100.0).round() as i32
        ),
    ]);
    crate::media_tools::hide_console_sync(&mut command);
    let child = command.spawn().map_err(|error| {
        format!("mpv could not be started from “{executable}”: {error}. Choose the mpv executable in Settings → Player.")
    })?;

    state.child = Some(child);
    state.pipe = Some(pipe.clone());
    state.loaded_path = None;
    drop(state);

    let probe = json!({ "command": ["get_property", "mpv-version"] });
    for _ in 0..40 {
        if send_raw(&pipe, &probe).is_ok() {
            return Ok(pipe);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("mpv started but its control channel did not become ready".into())
}

pub fn is_running(inner: &Inner) -> bool {
    let mut state = inner.mpv.lock();
    running(&mut state).is_some()
}

fn query_status(pipe: &str) -> Option<(Option<f64>, Option<f64>, Option<bool>)> {
    use std::io::{BufRead, BufReader, Write};
    use std::sync::mpsc;

    let line = [
        json!({ "command": ["get_property", "time-pos"], "request_id": 1 }).to_string(),
        json!({ "command": ["get_property", "duration"], "request_id": 2 }).to_string(),
        json!({ "command": ["get_property", "pause"], "request_id": 3 }).to_string(),
    ]
    .join("\n")
        + "\n";
    let pipe = pipe.to_string();
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut stream = match std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&pipe)
        {
            Ok(stream) => stream,
            Err(_) => {
                let _ = tx.send(None);
                return;
            }
        };
        if stream.write_all(line.as_bytes()).is_err() || stream.flush().is_err() {
            let _ = tx.send(None);
            return;
        }
        let reader = BufReader::new(stream);
        let mut time = None;
        let mut duration = None;
        let mut paused = None;
        for line in reader.lines().take(6).flatten() {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&line) {
                let id = value.get("request_id").and_then(|value| value.as_i64());
                let data = value.get("data");
                match id {
                    Some(1) => time = data.and_then(|value| value.as_f64()),
                    Some(2) => duration = data.and_then(|value| value.as_f64()),
                    Some(3) => paused = data.and_then(|value| value.as_bool()),
                    _ => {}
                }
            }
        }
        let _ = tx.send(Some((time, duration, paused)));
    });
    rx.recv_timeout(Duration::from_millis(400)).ok().flatten()
}

pub fn status(inner: &Inner) -> Result<ExternalStatus, String> {
    let (pipe, path) = {
        let mut state = inner.mpv.lock();
        let Some(pipe) = running(&mut state) else {
            return Ok(ExternalStatus::default());
        };
        (pipe, state.loaded_path.clone())
    };
    let Some((position, duration, paused)) = query_status(&pipe) else {
        return Err("mpv did not answer the status request".into());
    };
    Ok(ExternalStatus {
        active: true,
        engine: "mpv".into(),
        position_sec: position,
        duration_sec: duration,
        paused,
        path,
    })
}

pub fn start(inner: &Arc<Inner>, path: &str, start_sec: f64) -> Result<ExternalStatus, String> {
    if !PathBuf::from(path).is_file() {
        return Err("That file is no longer available".into());
    }
    let pipe = ensure_started(inner)?;
    {
        let mut state = inner.mpv.lock();
        state.loaded_path = Some(path.to_string());
    }
    send_raw(&pipe, &json!({ "command": ["loadfile", path, "replace"] }))?;
    std::thread::sleep(Duration::from_millis(220));
    if start_sec > 0.5 {
        send_raw(
            &pipe,
            &json!({ "command": ["seek", start_sec.max(0.0), "absolute"] }),
        )?;
    }
    send_raw(&pipe, &json!({ "command": ["set", "pause", false] }))?;
    std::thread::sleep(Duration::from_millis(220));
    status(inner)
}

pub fn control(inner: &Arc<Inner>, command: PlayerCommand) -> Result<ExternalStatus, String> {
    if command.action == "load" {
        let path = command
            .path
            .filter(|value| !value.trim().is_empty())
            .ok_or_else(|| "No file was provided for mpv".to_string())?;
        return start(inner, &path, command.position_sec.unwrap_or(0.0));
    }
    command_result(inner, command)?;
    status(inner)
}

pub fn command(inner: &Arc<Inner>, command: PlayerCommand) -> Result<PlayerResult, String> {
    command_result(inner, command)
}

fn command_result(inner: &Arc<Inner>, command: PlayerCommand) -> Result<PlayerResult, String> {
    let pipe = ensure_started(inner)?;
    let mut state = inner.mpv.lock();
    match command.action.as_str() {
        "load" => {
            let path = command
                .path
                .filter(|value| !value.trim().is_empty())
                .ok_or_else(|| "No file was provided for mpv".to_string())?;
            if !PathBuf::from(&path).is_file() {
                return Err("That file is no longer available".into());
            }
            state.loaded_path = Some(path.clone());
            send_raw(&pipe, &json!({ "command": ["loadfile", path] }))?;
        }
        "play" => {
            send_raw(&pipe, &json!({ "command": ["set", "pause", false] }))?;
        }
        "pause" => {
            send_raw(&pipe, &json!({ "command": ["set", "pause", true] }))?;
        }
        "seek" => {
            let position = command
                .position_sec
                .ok_or_else(|| "No seek position was provided".to_string())?;
            send_raw(
                &pipe,
                &json!({ "command": ["seek", position.max(0.0), "absolute"] }),
            )?;
        }
        "volume" => {
            let volume = command
                .volume
                .ok_or_else(|| "No volume was provided".to_string())?;
            send_raw(
                &pipe,
                &json!({ "command": ["set", "volume", (volume.clamp(0.0, 1.0) * 100.0).round()] }),
            )?;
        }
        "mute" => {
            send_raw(&pipe, &json!({ "command": ["cycle", "mute"] }))?;
        }
        "rate" => {
            let rate = command
                .rate
                .ok_or_else(|| "No playback rate was provided".to_string())?;
            send_raw(
                &pipe,
                &json!({ "command": ["set", "speed", rate.clamp(0.25, 4.0)] }),
            )?;
        }
        "subtitle" => {
            let index = command
                .track_index
                .ok_or_else(|| "No subtitle track was provided".to_string())?;
            let value = if index == 0 {
                serde_json::Value::String("no".into())
            } else {
                serde_json::Value::from(index)
            };
            send_raw(&pipe, &json!({ "command": ["set", "sid", value] }))?;
        }
        "audio" => {
            let index = command
                .track_index
                .ok_or_else(|| "No audio track was provided".to_string())?;
            let value = if index == 0 {
                serde_json::Value::String("no".into())
            } else {
                serde_json::Value::from(index)
            };
            send_raw(&pipe, &json!({ "command": ["set", "aid", value] }))?;
        }
        "stop" => {
            send_raw(&pipe, &json!({ "command": ["stop"] }))?;
            state.loaded_path = None;
        }
        other => return Err(format!("mpv does not support the “{other}” command")),
    }

    Ok(PlayerResult {
        active: true,
        engine: "mpv".into(),
        position_sec: None,
    })
}

pub fn stop(inner: &Arc<Inner>) {
    let mut state = inner.mpv.lock();
    if let Some(pipe) = state.pipe.clone() {
        let _ = send_raw(&pipe, &json!({ "command": ["quit"] }));
    }
    if let Some(mut child) = state.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    state.pipe = None;
    state.loaded_path = None;
}
